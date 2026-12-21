import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { evidenceStore } from "../lib/store.mjs";
import { clearTrace, listTraces, recordHook, savedTrace, snapshotTrace } from "../lib/tool-trace.mjs";

let directory, root, previousHome;
beforeEach(() => {
  directory = realpathSync(mkdtempSync(join(process.env.VERIFY_TEST_TMPDIR || tmpdir(), "groundwork-traces-")));
  root = join(directory, "checkout");
  mkdirSync(root);
  previousHome = process.env.GROUNDWORK_STATE_HOME;
  process.env.GROUNDWORK_STATE_HOME = join(directory, "state");
});

afterEach(() => {
  if (previousHome === undefined) delete process.env.GROUNDWORK_STATE_HOME;
  else process.env.GROUNDWORK_STATE_HOME = previousHome;
  rmSync(directory, { recursive: true, force: true });
});

test("OpenCode pairs overlapping calls by ID and reports incomplete calls in receipt order", () => {
  const startedAt = "2026-12-18T09:00:00.000Z";
  const clock = spyOn(Date, "now");
  function hook(ms, event, id, tool) {
    clock.mockReturnValue(Date.parse(startedAt) + ms);
    recordHook(root, "opencode", event, { sessionID: "one", id, tool });
  }
  try {
    hook(0, "start", "a", "shell");
    hook(3, "start", "b", "shell");
    hook(6, "failure", "b", "shell");
    hook(8, "start", "c", "patch");
    hook(30, "success", "a", "shell");
    hook(40, "success", "d", "read");
  } finally { clock.mockRestore(); }
  const traces = listTraces(root);
  const { id } = traces[0];
  expect(traces).toEqual([{ id, harness: "opencode", count: 4, startedAt }]);
  expect(snapshotTrace(root, id)).toEqual([
    { phase: "implementation", harness: "opencode", label: "Shell", status: "passed", durationMs: 30 },
    { phase: "implementation", harness: "opencode", label: "Shell", status: "failed", durationMs: 3 },
    { phase: "implementation", harness: "opencode", label: "File change", status: "inconclusive", durationMs: null },
    { phase: "implementation", harness: "opencode", label: "File read", status: "passed", durationMs: null },
  ]);
});

test("Claude and Codex keep separate outcomes for the same session and call IDs", () => {
  const hook = (harness, tool_use_id, tool_name, tool_response, event = "success") =>
    recordHook(root, harness, event, { session_id: "one", tool_use_id, tool_name, tool_response });
  hook("claude", "a", "Read");
  hook("claude", "b", "Edit");
  hook("claude", "c", "Bash", undefined, "failure");
  hook("claude", "d", "Agent");
  hook("codex", "a", "Bash", "Exit code: 0");
  hook("codex", "b", "Bash", { exit_code: 2 });
  hook("codex", "c", "Bash", { exit_code: 0 });
  hook("codex", "d", "apply_patch", { output: "Done" });
  hook("codex", "e", "mcp__unknown", { isError: true });
  const traces = listTraces(root);
  function outcomes(harness) {
    const { id } = traces.find(trace => trace.harness === harness);
    return snapshotTrace(root, id).map(({ label, status }) => [label, status]);
  }
  expect(outcomes("claude")).toEqual([
    ["File read", "passed"], ["File change", "passed"], ["Shell", "failed"], ["Agent", "passed"],
  ]);
  expect(outcomes("codex")).toEqual([
    ["Shell", "inconclusive"], ["Shell", "failed"], ["Shell", "passed"], ["File change", "inconclusive"], ["Other tool", "failed"],
  ]);
});

test("private scratch files omit sensitive fields and Copilot completions stay untimed", () => {
  const payload = { sessionId: "private-session", timestamp: 123, toolName: "view", cwd: "/private-directory",
    toolArgs: { path: "/private-path" }, toolResult: { textResultForLlm: "private-output" }, error: "private-error" };
  recordHook(root, "copilot", "success", payload);
  recordHook(root, "copilot", "failure", payload);
  recordHook(root, "opencode", "start", { sessionID: "private-session", id: "private-call", tool: "private-tool", input: "private-input" });
  recordHook(root, "claude", "failure", { session_id: "private-session", tool_use_id: "private-call", tool_name: "Bash",
    tool_input: { command: "private-command" }, transcript_path: "private-transcript", prompt: "private-prompt", error: "private-error" });
  recordHook(root, "codex", "success", { session_id: "private-session", tool_use_id: "private-call", tool_name: "apply_patch",
    tool_response: { output: "private-output", success: true } });
  const traces = listTraces(root);
  expect(traces).toHaveLength(4);
  const { id } = traces.find(trace => trace.harness === "copilot");
  expect(snapshotTrace(root, id)).toEqual([
    { phase: "implementation", harness: "copilot", label: "File read", status: "passed", durationMs: null },
    { phase: "implementation", harness: "copilot", label: "File read", status: "failed", durationMs: null },
  ]);
  expect(readdirSync(root)).toEqual([]);
  const workspace = dirname(evidenceStore(root).latest);
  for (const name of readdirSync(workspace, { recursive: true })) {
    const path = join(workspace, name);
    const stat = statSync(path);
    expect(stat.mode & 0o077).toBe(0);
    expect(name).not.toContain("private-");
    if (stat.isFile()) expect(readFileSync(path, "utf8")).not.toContain("private-");
  }
});

test("clearing one checkout leaves the other worktree, other sessions and saved copies intact", () => {
  const other = join(directory, "other");
  const git = (...args) => execFileSync("git", args, { cwd: root });
  git("init", "--quiet");
  git("-c", "user.name=Trace Test", "-c", "user.email=trace@example.test", "commit", "--allow-empty", "-qm", "Fixture");
  git("worktree", "add", "--quiet", "--detach", other);
  const payload = { sessionId: "one", toolName: "grep", timestamp: 10 };
  recordHook(root, "copilot", "success", payload);
  const [{ id }] = listTraces(root);
  const frozen = snapshotTrace(root, id);
  expect(listTraces(other)).toEqual([]);
  recordHook(other, "copilot", "failure", payload);
  recordHook(root, "copilot", "failure", { ...payload, sessionId: "two" });
  recordHook(root, "copilot", "failure", payload);
  expect(snapshotTrace(root, id)).toHaveLength(2);
  const runs = evidenceStore(root).runs;
  mkdirSync(join(runs, id), { recursive: true });
  const path = join(runs, id, "result.json");
  writeFileSync(path, JSON.stringify({ agentTrace: frozen }));
  expect(() => clearTrace(root, "../private-run")).toThrow("Invalid tool trace ID.");
  clearTrace(root, id);
  expect(() => snapshotTrace(root, id)).toThrow("Cannot read the selected tool trace.");
  expect(listTraces(root)).toHaveLength(1);
  expect(listTraces(other)).toHaveLength(1);
  expect(savedTrace(JSON.parse(readFileSync(path, "utf8")).agentTrace)).toEqual([
    { phase: "implementation", harness: "copilot", label: "Search", status: "passed", durationMs: null },
  ]);
});

test("saved implementation traces project only allowed fields and reject untrusted values", () => {
  const step = { phase: "implementation", harness: "claude", label: "Web", durationMs: 0, status: "passed" };
  expect(savedTrace(undefined)).toEqual([]);
  expect(savedTrace([{ ...step, prompt: "private-prompt", command: "private-command" }])).toEqual([step]);
  for (const invalid of [{ label: "private-name" }, { phase: "agent" }, { durationMs: -1 }, { harness: "private-id" }]) {
    expect(() => savedTrace([{ ...step, ...invalid }])).toThrow("Invalid implementation trace entry.");
  }
});
