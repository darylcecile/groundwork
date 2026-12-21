import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, renameSync, rmdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, parse, sep } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { directory, pathExists, regularFile } from "./layout.mjs";
import { ensure, object } from "./model.mjs";

const integrations = {
  opencode: { variable: "XDG_CONFIG_HOME", fallback: ".config", path: "opencode/plugins/groundwork-trace/index.js" },
  claude: {
    variable: "CLAUDE_CONFIG_DIR", fallback: ".claude", path: "settings.json",
    events: { PreToolUse: "start", PostToolUse: "success", PostToolUseFailure: "failure" },
  },
  codex: {
    variable: "CODEX_HOME", fallback: ".codex", path: "hooks.json",
    events: { PreToolUse: "start", PostToolUse: "success" },
  },
  copilot: {
    variable: "COPILOT_HOME", fallback: ".copilot", path: "hooks/groundwork-trace.json",
    events: { postToolUse: "success", postToolUseFailure: "failure" },
  },
};

function handler(harness, phase) {
  const command = `groundwork trace hook --user ${harness} ${phase} >/dev/null 2>&1 || true`;
  if (harness === "copilot") return { type: "command", bash: command, timeoutSec: 2 };
  return { type: "command", command, timeout: 2 };
}

function updateEntries(entries, harness, phase, install) {
  const target = handler(harness, phase);
  const matches = item => isDeepStrictEqual(item, target);
  const flat = harness === "copilot";
  if (install) {
    const found = flat ? entries.some(matches) : entries.some(group => group.hooks.some(matches));
    if (found) return entries;
    const entry = flat ? target : { hooks: [target] };
    return [...entries, entry];
  }
  if (flat) return entries.filter(item => !matches(item));
  return entries.flatMap(group => {
    const hooks = group.hooks.filter(item => !matches(item));
    if (hooks.length === group.hooks.length) return [group];
    return hooks.length ? [{ ...group, hooks }] : [];
  });
}

function updateSettings(path, source, harness, install) {
  const { events } = integrations[harness];
  const copilot = harness === "copilot";
  const empty = copilot ? { version: 1 } : {};
  let settings;
  try { settings = source === null ? { ...empty } : JSON.parse(source); }
  catch { throw new Error(`Invalid JSON in ${path}.`); }
  ensure(object(settings) && (!copilot || settings.version === 1), `Invalid hook configuration in ${path}.`);
  if (settings.hooks === undefined) settings.hooks = {};
  ensure(object(settings.hooks), `Expected a hooks object in ${path}.`);
  const validEntry = copilot ? object : group => Array.isArray(group?.hooks) && group.hooks.every(object);
  let changed = false;
  for (const [event, phase] of Object.entries(events)) {
    const entries = settings.hooks[event] === undefined ? [] : settings.hooks[event];
    ensure(Array.isArray(entries) && entries.every(validEntry), `Invalid ${event} hooks in ${path}.`);
    const updated = updateEntries(entries, harness, phase, install);
    if (isDeepStrictEqual(entries, updated)) continue;
    changed = true;
    if (updated.length) settings.hooks[event] = updated;
    else delete settings.hooks[event];
  }
  if (!changed) return source;
  if (!Object.keys(settings.hooks).length) delete settings.hooks;
  if (!install && isDeepStrictEqual(settings, empty)) return null;
  return `${JSON.stringify(settings, null, 2)}\n`;
}

function pluginSource() {
  return readFileSync(new URL("./templates/opencode-trace.js", import.meta.url), "utf8");
}

function updatePlugin(file, source, install) {
  const plugin = pluginSource();
  ensure(source === null || source === plugin, `A different plugin already exists at ${file}.`);
  if (install && source === null && directory(dirname(file))) {
    ensure(!readdirSync(dirname(file)).length, `The plugin directory is not empty: ${dirname(file)}`);
  }
  return install ? plugin : null;
}

function userFile(harness, env) {
  ensure(typeof harness === "string" && Object.hasOwn(integrations, harness), "Use opencode, claude, codex or copilot for tool tracing.");
  const { variable, fallback, path } = integrations[harness];
  if (env[variable]) {
    ensure(isAbsolute(env[variable]), `${variable} must be an absolute path.`);
    return join(env[variable], path);
  }
  const home = env.HOME || (env === process.env && homedir());
  ensure(home && isAbsolute(home), "HOME must be an absolute path.");
  return join(home, fallback, path);
}

function traceConfig(harness, env, { forWrite = false } = {}) {
  const file = userFile(harness, env);
  const { root } = parse(file);
  let parent = root;
  for (const part of file.slice(root.length).split(sep).slice(0, -1)) {
    parent = join(parent, part);
    directory(parent);
    if (forWrite) ensure(!pathExists(join(parent, ".git")), `User trace hooks must be outside a Git checkout: ${file}`);
  }
  const info = regularFile(file);
  const source = info ? readFileSync(file, "utf8") : null;
  return { parent, file, info, source };
}

export function traceInstalled(harness, env = process.env) {
  const { file, source } = traceConfig(harness, env);
  if (source === null) return false;
  if (harness === "opencode") return source === pluginSource();
  return updateSettings(file, source, harness, true) === source;
}

function updateTrace(harness, env, install) {
  const { parent, file, info, source } = traceConfig(harness, env, { forWrite: true });
  if (!info && !install) return file;
  const updated = harness === "opencode" ? updatePlugin(file, source, install) : updateSettings(file, source, harness, install);
  if (updated === source) return file;
  if (updated === null) {
    ensure(readFileSync(file, "utf8") === source, `${file} changed during the update. Try again.`);
    rmSync(file);
    if (harness === "opencode" && !readdirSync(parent).length) rmdirSync(parent);
  } else if (!info) {
    mkdirSync(parent, { recursive: true });
    writeFileSync(file, updated, { flag: "wx", mode: 0o600 });
  } else {
    // Replace shared settings only after the complete file is ready.
    const temporary = `${file}.${randomUUID()}.tmp`;
    try {
      writeFileSync(temporary, updated, { flag: "wx", mode: info.mode & 0o777 });
      ensure(readFileSync(file, "utf8") === source, `${file} changed during the update. Try again.`);
      renameSync(temporary, file);
    } finally {
      rmSync(temporary, { force: true });
    }
  }
  return file;
}

export function installTrace(harness, env = process.env) {
  return updateTrace(harness, env, true);
}

export function uninstallTrace(harness, env = process.env) {
  return updateTrace(harness, env, false);
}
