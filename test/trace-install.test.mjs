import { afterEach, expect, test } from "bun:test";
import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { runInNewContext } from "node:vm";
import { installTrace, traceInstalled, uninstallTrace } from "../lib/trace-install.mjs";

const roots = [];
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });

function fixture() {
  const root = realpathSync(mkdtempSync(join(process.env.VERIFY_TEST_TMPDIR || tmpdir(), "groundwork-hooks-")));
  roots.push(root);
  return root;
}

function write(file, contents) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, contents);
}

test.each([
  ["opencode", "XDG_CONFIG_HOME", ".config", "opencode/plugins/groundwork-trace/index.js"],
  ["claude", "CLAUDE_CONFIG_DIR", ".claude", "settings.json"],
  ["codex", "CODEX_HOME", ".codex", "hooks.json"],
  ["copilot", "COPILOT_HOME", ".copilot", "hooks/groundwork-trace.json"],
])("%s uses only its user directory, with or without an override", (harness, variable, fallback, path) => {
  const HOME = fixture();
  const override = fixture();
  for (const [env, file] of [
    [{ HOME }, join(HOME, fallback, path)],
    [{ HOME, [variable]: override }, join(override, path)],
  ]) {
    expect(traceInstalled(harness, env)).toBe(false);
    expect(installTrace(harness, env)).toBe(file);
    const installed = readFileSync(file, "utf8");
    if (harness === "copilot") expect(JSON.parse(installed).version).toBe(1);
    expect(traceInstalled(harness, env)).toBe(true);
    expect(installTrace(harness, env)).toBe(file);
    expect(readFileSync(file, "utf8")).toBe(installed);
    expect(uninstallTrace(harness, env)).toBe(file);
    expect(traceInstalled(harness, env)).toBe(false);
    expect(uninstallTrace(harness, env)).toBe(file);
    expect(existsSync(file)).toBe(false);
  }
  const relativePath = relative(process.cwd(), override);
  for (const action of [installTrace, traceInstalled, uninstallTrace]) {
    expect(() => action(harness, { HOME, [variable]: relativePath })).toThrow(`${variable} must be an absolute path`);
    expect(() => action(harness, { HOME: relativePath })).toThrow("HOME must be an absolute path");
  }

  const checkout = fixture();
  const config = join(checkout, fallback);
  const env = { HOME, [variable]: config };
  if (harness === "codex") write(join(checkout, ".git"), "gitdir: ../main/.git/worktrees/linked\n");
  else mkdirSync(join(checkout, ".git"));
  expect(() => installTrace(harness, env)).toThrow("outside a Git checkout");
  expect(existsSync(config)).toBe(false);
  if (harness === "codex") {
    const installed = readFileSync(installTrace(harness, { HOME }), "utf8");
    write(join(config, path), installed.replaceAll("hook --user codex", "hook codex"));
    expect(traceInstalled(harness, env)).toBe(false);
  }
  expect(() => uninstallTrace(harness, env)).toThrow("outside a Git checkout");
});

test.each([
  ["claude", ".claude/settings.json", { PreToolUse: "start", PostToolUse: "success", PostToolUseFailure: "failure" }],
  ["codex", ".codex/hooks.json", { PreToolUse: "start", PostToolUse: "success" }],
  ["copilot", ".copilot/hooks/groundwork-trace.json", { postToolUse: "success", postToolUseFailure: "failure" }],
])("%s adds only silent user handlers and preserves other commands", (harness, path, events) => {
  const env = { HOME: fixture() };
  const file = join(env.HOME, path);
  const copilot = harness === "copilot";
  const existing = copilot ? { type: "command", bash: "other" } : { matcher: "Bash", hooks: [{ type: "command", command: "other" }] };
  const original = { claude: { permissions: { allow: ["Read"] } }, codex: { description: "Keep this setting" }, copilot: { version: 1 } }[harness];
  const first = Object.keys(events)[0];
  original.hooks = { [first]: [existing] };
  write(file, JSON.stringify(original));
  expect(traceInstalled(harness, env)).toBe(false);
  expect(installTrace(harness, env)).toBe(file);
  const installed = readFileSync(file, "utf8");
  expect(installTrace(harness, env)).toBe(file);
  expect(readFileSync(file, "utf8")).toBe(installed);
  const { hooks } = JSON.parse(installed);
  expect(Object.keys(hooks).sort()).toEqual(Object.keys(events).sort());
  expect(hooks[first][0]).toEqual(existing);
  for (const [event, phase] of Object.entries(events)) {
    const count = event === first ? 2 : 1;
    expect(hooks[event]).toHaveLength(count);
    const entry = hooks[event].at(-1);
    const command = `groundwork trace hook --user ${harness} ${phase} >/dev/null 2>&1 || true`;
    if (copilot) expect(entry).toEqual({ type: "command", bash: command, timeoutSec: 2 });
    else expect(entry).toEqual({ hooks: [{ type: "command", command, timeout: 2 }] });
  }
  expect(uninstallTrace(harness, env)).toBe(file);
  expect(uninstallTrace(harness, env)).toBe(file);
  expect(JSON.parse(readFileSync(file, "utf8"))).toEqual(original);
});

test("uninstall retains commands added to a generated group", () => {
  const env = { HOME: fixture() };
  const claude = installTrace("claude", env);
  const settings = JSON.parse(readFileSync(claude, "utf8"));
  const other = { type: "command", command: "custom" };
  settings.hooks.PreToolUse[0].hooks.push(other);
  write(claude, JSON.stringify(settings));
  installTrace("claude", env);
  expect(JSON.parse(readFileSync(claude, "utf8"))).toEqual(settings);
  uninstallTrace("claude", env);
  expect(JSON.parse(readFileSync(claude, "utf8"))).toEqual({ hooks: { PreToolUse: [{ hooks: [other] }] } });
});

test("OpenCode 2 callbacks send only tool metadata from the project and tolerate recorder failures", async () => {
  const file = installTrace("opencode", { HOME: fixture() });
  const project = fixture();
  const calls = [];
  function spawn(program, args, options) {
    const child = new EventEmitter();
    child.stdin = new EventEmitter();
    child.stdin.end = input => {
      calls.push({ program, args, options, input: JSON.parse(input) });
      if (calls.length === 1) child.emit("error", new Error("missing recorder"));
      else child.emit("close", 2);
    };
    return child;
  }
  // Inject both dependencies so the fixture cannot load a harness or start a process.
  const source = readFileSync(file, "utf8").replace(/^import .*$/gm, "").replace("export default ", "");
  const plugin = runInNewContext(source, { Plugin: { define: plugin => plugin }, spawn });
  expect(plugin.id).toBe("groundwork-user-trace");
  const hooks = {};
  await plugin.setup({ location: { directory: project }, tool: {
    async hook(name, callback) { hooks[name] = callback; },
  } });
  const metadata = { sessionID: "session", id: "call", tool: "read" };
  const event = { ...metadata, input: { path: "private" } };
  await hooks["execute.before"](event);
  await hooks["execute.after"]({ ...event, status: "completed", result: "private result" });
  await hooks["execute.after"]({ ...event, status: "error", error: "private error" });
  expect(calls).toEqual(["start", "success", "failure"].map(phase => ({
    program: "groundwork", args: ["trace", "hook", "--user", "opencode", phase], input: metadata,
    options: { cwd: project, stdio: ["pipe", "ignore", "ignore"], timeout: 2000, killSignal: "SIGKILL" },
  })));
});

test("conflicting plugins and invalid user settings stay untouched", () => {
  const env = { HOME: fixture() };
  const plugin = join(env.HOME, ".config/opencode/plugins/groundwork-trace/index.js");
  const settings = join(env.HOME, ".claude/settings.json");
  const codex = join(env.HOME, ".codex/hooks.json");
  const copilot = join(env.HOME, ".copilot/hooks/groundwork-trace.json");
  write(plugin, "// custom plugin");
  write(settings, '{"hooks":{"PostToolUse":false}}');
  write(codex, "{invalid");
  write(copilot, '{"version":2}');
  for (const update of [installTrace, uninstallTrace]) {
    expect(() => update("opencode", env)).toThrow("different plugin");
    expect(() => update("claude", env)).toThrow("PostToolUse");
    expect(() => update("codex", env)).toThrow("Invalid JSON");
    expect(() => update("copilot", env)).toThrow("Invalid hook configuration");
  }
  expect(readFileSync(plugin, "utf8")).toBe("// custom plugin");
  expect(readFileSync(settings, "utf8")).toBe('{"hooks":{"PostToolUse":false}}');
  expect(readFileSync(codex, "utf8")).toBe("{invalid");
  expect(readFileSync(copilot, "utf8")).toBe('{"version":2}');
});

test("user paths reject linked directories and files, including ancestors of overrides", () => {
  const HOME = fixture();
  const outside = fixture();
  const target = join(outside, "settings.json");
  write(target, "{}");
  mkdirSync(join(HOME, ".claude"));
  symlinkSync(target, join(HOME, ".claude/settings.json"));
  symlinkSync(outside, join(HOME, ".codex"), "dir");
  const env = { HOME, XDG_CONFIG_HOME: join(HOME, ".codex/config") };
  for (const action of [installTrace, traceInstalled, uninstallTrace]) {
    for (const harness of ["opencode", "claude", "codex"]) {
      expect(() => action(harness, env)).toThrow("symbolic link");
    }
  }
  expect(readdirSync(outside)).toEqual(["settings.json"]);
  expect(readFileSync(target, "utf8")).toBe("{}");
});
