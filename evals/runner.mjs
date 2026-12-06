#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const cases = JSON.parse(readFileSync(join(root, "evals/cases.json"), "utf8"));

export function grade(test, events) {
  const result = events.findLast(event => event.type === "result");
  if (!result || result.exitCode !== 0) return { status: "error", reason: "Agent did not complete successfully." };
  const messages = events.filter(event => event.type === "assistant.message" && typeof event.data?.content === "string");
  if (!messages.length) return { status: "error", reason: "No final assistant message in the event stream." };
  const answer = messages.at(-1).data.content;
  const calls = events.filter(event => event.type === "tool.execution_start" && event.data?.toolName === "skill");
  const attempted = calls.map(event => event.data?.arguments?.skill).filter(name => typeof name === "string");
  const completed = new Set(events.filter(event => event.type === "tool.execution_complete" && event.data?.success === true)
    .map(event => event.data.toolCallId));
  const successful = calls.filter(event => completed.has(event.data.toolCallId))
    .map(event => event.data?.arguments?.skill).filter(name => typeof name === "string");
  const invoked = events.filter(event => event.type === "skill.invoked")
    .map(event => event.data?.name || event.data?.skill).filter(name => typeof name === "string");
  const skills = [...new Set([...successful, ...invoked])];
  const failures = [];
  if (test.skill && !skills.includes(test.skill)) failures.push(`Expected skill ${test.skill} was not observed.`);
  if (test.forbiddenSkill && [...skills, ...attempted].includes(test.forbiddenSkill)) failures.push(`Unexpected skill ${test.forbiddenSkill} was observed.`);
  for (const word of test.required) {
    if (!answer.toLowerCase().includes(word.toLowerCase())) failures.push(`Answer did not contain "${word}".`);
  }
  return { status: failures.length ? "failed" : "needs-review", failures, skills, attempted, answer, rubric: test.rubric };
}

function options(args) {
  const result = { repeat: 1, mode: "enabled" };
  for (let i = 0; i < args.length; i++) {
    const key = args[i];
    if (key === "--list") { result.list = true; continue; }
    if (!["--case", "--repeat", "--model", "--mode", "--output"].includes(key) || !args[i + 1]) throw new Error(`Unknown or incomplete option: ${key}`);
    result[key.slice(2)] = args[++i];
  }
  result.repeat = Number(result.repeat);
  if (!Number.isSafeInteger(result.repeat) || result.repeat < 1 || result.repeat > 20) throw new Error("--repeat must be an integer from 1 to 20.");
  if (!["enabled", "baseline"].includes(result.mode)) throw new Error("--mode must be enabled or baseline.");
  if (result.case && !cases.some(test => test.id === result.case)) throw new Error(`Unknown case: ${result.case}`);
  return result;
}

function setup(dir, mode, test) {
  const project = join(dir, "project");
  const home = join(dir, "home");
  mkdirSync(project, { recursive: true });
  mkdirSync(home);
  writeFileSync(join(project, "app.mjs"), "import { greeting } from './greeting.mjs';\nconsole.log(greeting(process.argv[2] || 'friend'));\n");
  writeFileSync(join(project, "greeting.mjs"), "export function greeting(name) { return `Hello, ${name}!`; }\n");
  writeFileSync(join(project, "greeting.test.mjs"), "import { test } from 'node:test';\nimport assert from 'node:assert/strict';\nimport { greeting } from './greeting.mjs';\ntest('trim names', () => assert.equal(greeting(' Ada '), 'Hello, Ada!'));\n");
  if (mode === "enabled") {
    mkdirSync(join(project, ".github"), { recursive: true });
    cpSync(join(root, "skills"), join(project, ".github/skills"), { recursive: true });
    if (test.instructionSource === "global") {
      const installerHome = join(dir, "installer-home");
      const installerConfig = join(installerHome, ".copilot");
      mkdirSync(installerHome);
      const install = spawnSync("bun", [join(root, "skills/verify-work/verify.mjs"), "install"], {
        cwd: project, encoding: "utf8", timeout: 30000,
        env: { ...process.env, HOME: installerHome, COPILOT_HOME: installerConfig,
          XDG_CONFIG_HOME: join(installerHome, ".config") },
      });
      if (install.error || install.status !== 0) throw new Error(`Isolated installer failed: ${install.error?.message || install.stderr || install.stdout}`);
      mkdirSync(join(home, ".copilot"));
      cpSync(join(installerConfig, "copilot-instructions.md"), join(home, ".copilot/copilot-instructions.md"));
    } else cpSync(join(root, "AGENTS.md"), join(project, "AGENTS.md"));
    mkdirSync(join(project, ".groundwork"));
    cpSync(join(root, ".groundwork/VERIFY.md"), join(project, ".groundwork/VERIFY.md"));
    mkdirSync(join(project, ".groundwork/guides"));
    writeFileSync(join(project, ".groundwork/guides/project.md"),
      "# Fixture project\n\nThe greeting CLI is `node app.mjs NAME`. Run `node --test greeting.test.mjs` to check trimmed names.\n");
    mkdirSync(join(project, ".groundwork/verify.d"));
    writeFileSync(join(project, ".groundwork/verify.d/greeting.json"), JSON.stringify({ checks: {
      greeting: { command: "node --test greeting.test.mjs", expect: "Names are trimmed in greetings" },
    } }, null, 2));
  }
  return { project, home };
}

function trial(test, opts, output, number) {
  const scratch = mkdtempSync(join(tmpdir(), "groundwork-eval-"));
  const prefix = `${test.id}-${number}`;
  const started = Date.now();
  try {
    const { project, home } = setup(scratch, opts.mode, test);
    const args = ["-C", project, "-p", test.prompt, "--no-ask-user", "--disable-builtin-mcps", "--no-auto-update",
      "--no-color", "--output-format", "json", "--disallow-temp-dir", "--deny-tool=shell,write,url,memory",
      "--secret-env-vars=GH_TOKEN,GITHUB_TOKEN,COPILOT_GITHUB_TOKEN"];
    if (opts.model) args.push("--model", opts.model);
    const run = spawnSync("copilot", args, { encoding: "utf8", timeout: 180000, maxBuffer: 20 * 1024 * 1024,
      env: { ...process.env, HOME: home, COPILOT_HOME: join(home, ".copilot") } });
    writeFileSync(join(output, `${prefix}.jsonl`), run.stdout || "");
    writeFileSync(join(output, `${prefix}.stderr`), run.stderr || "");
    let events;
    try { events = (run.stdout || "").split("\n").filter(Boolean).map(line => JSON.parse(line)); }
    catch (error) { return { id: test.id, trial: number, status: "error", reason: `Invalid event stream: ${error.message}` }; }
    if (run.error || run.status !== 0) return { id: test.id, trial: number, status: "error",
      reason: run.error?.message || `Copilot exited ${run.status}; see ${prefix}.stderr.` };
    const expectation = opts.mode === "baseline" ? { ...test, skill: undefined, forbiddenSkill: undefined } : test;
    return { id: test.id, trial: number, durationMs: Date.now() - started, ...grade(expectation, events) };
  } catch (error) {
    return { id: test.id, trial: number, durationMs: Date.now() - started, status: "error", reason: error.message };
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

function main() {
  const opts = options(process.argv.slice(2));
  if (opts.list) {
    for (const test of cases) console.log(`${test.id}\t${test.skill || `not ${test.forbiddenSkill}`}`);
    return;
  }
  const output = resolve(opts.output || join(root, ".groundwork/tmp/evals", new Date().toISOString().replaceAll(":", "-")));
  if (existsSync(output)) throw new Error("Output directory already exists; choose a fresh directory.");
  mkdirSync(output, { recursive: true });
  const version = spawnSync("copilot", ["--version"], { encoding: "utf8" });
  const revision = spawnSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" });
  const dirty = spawnSync("git", ["status", "--porcelain"], { cwd: root, encoding: "utf8" });
  const results = [];
  const selected = cases.filter(test => !opts.case || test.id === opts.case);
  for (const test of selected) for (let number = 1; number <= opts.repeat; number++) {
    const result = trial(test, opts, output, number);
    results.push(result);
    console.log(`${result.id} #${number}: ${result.status}${result.reason ? ` — ${result.reason}` : ""}`);
  }
  function files(directory) {
    return readdirSync(join(root, directory), { withFileTypes: true }).flatMap(entry => {
      const path = `${directory}/${entry.name}`;
      return entry.isDirectory() ? files(path) : entry.isFile() ? [path] : [];
    });
  }
  const inputs = ["AGENTS.md", ".groundwork/VERIFY.md", "evals/cases.json", "evals/runner.mjs",
    ...files("skills").sort(), ...files("lib").sort()];
  const hashes = Object.fromEntries(inputs.map(path => [path, createHash("sha256").update(readFileSync(join(root, path))).digest("hex")]));
  const report = { mode: opts.mode, model: opts.model || "auto", copilot: version.stdout?.trim() || "unavailable",
    revision: revision.stdout?.trim() || "unknown", dirty: Boolean(dirty.stdout?.trim()), hashes, results };
  writeFileSync(join(output, "results.json"), `${JSON.stringify(report, null, 2)}\n`);
  console.log(`Evidence: ${output}`);
  if (results.some(result => result.status === "failed" || result.status === "error")) process.exitCode = 1;
  else process.exitCode = 2;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(); } catch (error) { console.error(error.message); process.exitCode = 2; }
}
