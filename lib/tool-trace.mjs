import { createHash } from "node:crypto";
import { appendFileSync, constants, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, unlinkSync } from "node:fs";
import { basename, dirname, join, sep } from "node:path";
import { ensure, object, statuses, text } from "./model.mjs";
import { evidenceStore } from "./store.mjs";

const categories = new Map([
  ["view", "File read"], ["create", "File change"], ["edit", "File change"], ["apply_patch", "File change"],
  ["grep", "Search"], ["glob", "Search"], ["bash", "Shell"], ["powershell", "Shell"],
  ["web_fetch", "Web"], ["web_search", "Web"], ["task", "Agent"],
]);
const labels = new Set([...categories.values(), "Other tool"]);
const aliases = new Map([
  ["read", "view"], ["write", "create"], ["patch", "apply_patch"], ["multiedit", "edit"],
  ["shell", "bash"], ["exec_command", "bash"], ["webfetch", "web_fetch"], ["websearch", "web_search"],
  ["agent", "task"], ["subagent", "task"], ["spawn_agent", "task"],
]);

export function toolLabel(name) {
  return categories.get(name) || "Other tool";
}

export function validToolStep({ label, status, durationMs }) {
  return labels.has(label) && statuses.includes(status) &&
    (durationMs === null || (Number.isSafeInteger(durationMs) && durationMs >= 0));
}

const harnesses = ["opencode", "claude", "codex", "copilot"];
const digest = (...parts) => createHash("sha256").update(JSON.stringify(parts)).digest("hex").slice(0, 24);
const validId = id => typeof id === "string" && /^[a-f0-9]{24}$/.test(id);

export function traceId(harness, session) {
  ensure(harnesses.includes(harness) && text(session), "Invalid tool session.");
  return digest(harness, session);
}

export function savedTrace(value = []) {
  ensure(Array.isArray(value), "Invalid implementation trace.");
  return value.map(entry => {
    ensure(entry?.phase === "implementation" && harnesses.includes(entry.harness) && validToolStep(entry),
      "Invalid implementation trace entry.");
    const { phase, harness, label, durationMs, status } = entry;
    return { phase, harness, label, durationMs, status };
  });
}

function outcome(harness, event, response) {
  if (event === "start") return null;
  if (event === "failure") return "failed";
  if (harness !== "codex") return "passed";
  // Codex PostToolUse also fires for nonzero exits. Never interpret model-facing text.
  const exit = response?.exit_code ?? response?.exitCode;
  if (Number.isSafeInteger(exit)) return exit === 0 ? "passed" : "failed";
  if (typeof response?.isError === "boolean") return response.isError ? "failed" : "passed";
  if (typeof response?.success === "boolean") return response.success ? "passed" : "failed";
  return "inconclusive";
}

function fields(harness, payload) {
  if (harness === "opencode") return [payload.sessionID, payload.id, payload.tool];
  if (harness === "copilot") return [payload.sessionId, null, payload.toolName];
  return [payload.session_id, payload.tool_use_id, payload.tool_name];
}

// File-system and JSON errors can contain paths or input fragments. Keep those local to this boundary.
function storage(root, message, action, { create = false } = {}) {
  try {
    const directory = join(dirname(evidenceStore(root).latest), "traces");
    const checkout = realpathSync(root);
    ensure(!directory.startsWith(`${checkout}${sep}`), message);
    if (create) mkdirSync(directory, { recursive: true, mode: 0o700 });
    if (existsSync(directory)) {
      ensure(lstatSync(directory).isDirectory() && !realpathSync(directory).startsWith(`${checkout}${sep}`), message);
    }
    return action(directory);
  } catch { throw new Error(message); }
}

export function recordHook(root, harness, event, payload) {
  const at = Date.now();
  ensure(harnesses.includes(harness) && ["start", "success", "failure"].includes(event) && object(payload), "Invalid tool hook.");
  const [session, call, tool] = fields(harness, payload);
  const paired = harness !== "copilot";
  ensure(text(tool) && (paired ? text(call) : event !== "start"), "Invalid tool hook fields.");
  const id = traceId(harness, session);
  const name = tool.toLowerCase();
  const label = toolLabel(aliases.get(name) || name);
  const status = outcome(harness, event, payload.tool_response);
  const row = { at, harness, call: paired ? digest(id, call) : null, label, status };
  storage(root, "Cannot record the tool hook.", directory => {
    const flag = constants.O_APPEND | constants.O_CREAT | constants.O_WRONLY | constants.O_NOFOLLOW;
    appendFileSync(join(directory, `${id}.jsonl`), `${JSON.stringify(row)}\n`, { flag, mode: 0o600 });
  }, { create: true });
  return id;
}

function readTrace(directory, id) {
  const path = join(directory, `${id}.jsonl`);
  ensure(lstatSync(path).isFile(), "Invalid trace file.");
  const calls = new Map();
  let harness;
  for (const line of readFileSync(path, "utf8").trimEnd().split("\n")) {
    const row = JSON.parse(line);
    harness ??= row.harness;
    ensure(harnesses.includes(harness) && row.harness === harness && Number.isSafeInteger(row.at) && row.at >= 0 && labels.has(row.label) &&
      (row.status === null || statuses.includes(row.status)) &&
      (harness === "copilot" ? row.call === null && row.status !== null : validId(row.call)), "Invalid trace event.");
    // Copilot has no call identifier. Each completion represents a distinct untimed call.
    const key = row.call ?? calls.size;
    const call = calls.get(key) || { label: row.label, status: "inconclusive" };
    if (row.status === null) call.start ??= row.at;
    else {
      call.end = row.at;
      call.status = row.status;
    }
    calls.set(key, call);
  }
  const time = call => call.start ?? call.end;
  const ordered = [...calls.values()].sort((a, b) => time(a) - time(b));
  const startedAt = new Date(time(ordered[0])).toISOString();
  const trace = ordered.map(({ label, start, end, status }) => {
    const durationMs = end >= start ? end - start : null;
    return { phase: "implementation", harness, label, durationMs, status };
  });
  return { startedAt, harness, trace };
}

export function listTraces(root) {
  return storage(root, "Cannot list local tool traces.", directory => {
    if (!existsSync(directory)) return [];
    const traces = [];
    for (const name of readdirSync(directory)) {
      const id = basename(name, ".jsonl");
      if (!name.endsWith(".jsonl") || !validId(id)) continue;
      const { startedAt, harness, trace } = readTrace(directory, id);
      traces.push({ id, harness, count: trace.length, startedAt });
    }
    return traces.sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  });
}

export function snapshotTrace(root, id, { optional = false } = {}) {
  ensure(validId(id), "Invalid tool trace ID.");
  return storage(root, "Cannot read the selected tool trace.", directory => {
    if (optional && !existsSync(join(directory, `${id}.jsonl`))) return [];
    return readTrace(directory, id).trace;
  });
}

export function clearTrace(root, id) {
  ensure(validId(id), "Invalid tool trace ID.");
  storage(root, "Cannot clear the selected tool trace.", directory => unlinkSync(join(directory, `${id}.jsonl`)));
}
