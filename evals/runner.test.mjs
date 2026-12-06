import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { grade } from "./runner.mjs";

const sample = { skill: "explain", required: ["timeout"], rubric: "Explain the limits." };
const message = { type: "assistant.message", data: { content: "An idempotent request can be retried; a timeout does not prove failure." } };
const result = { type: "result", exitCode: 0 };
const start = { type: "tool.execution_start", data: { toolName: "skill", toolCallId: "1", arguments: { skill: "explain" } } };
const complete = { type: "tool.execution_complete", data: { toolCallId: "1", success: true } };

test("the case corpus covers every bundled skill and has reviewable prompts", () => {
  const cases = JSON.parse(readFileSync("evals/cases.json", "utf8"));
  const skills = readdirSync("skills", { withFileTypes: true }).filter(entry => entry.isDirectory()).map(entry => entry.name);
  assert.equal(new Set(cases.map(item => item.id)).size, cases.length);
  for (const skill of skills) assert.ok(cases.some(item => item.skill === skill), `Missing case for ${skill}`);
  for (const item of cases) assert.ok(item.prompt && item.rubric && Array.isArray(item.required), item.id);
});

test("routing and content require a successful skill call and still require human review", () => {
  assert.equal(grade(sample, [start, complete, message, result]).status, "needs-review");
  assert.equal(grade(sample, [start, message, result]).status, "failed");
  assert.equal(grade(sample, [start, complete, { ...message, data: { content: "Done." } }, result]).status, "failed");
  assert.equal(grade(sample, [message]).status, "error");
});

test("the installed-instruction case uses an isolated installer home", () => {
  const dir = mkdtempSync(join(tmpdir(), "groundwork-eval-install-test-"));
  try {
    const bin = join(dir, "bin");
    mkdirSync(bin);
    const bun = join(bin, "bun");
    writeFileSync(bun, `#!${process.execPath}
const fs = require("node:fs");
fs.mkdirSync(process.env.COPILOT_HOME, { recursive: true });
fs.writeFileSync(process.env.COPILOT_HOME + "/copilot-instructions.md", "installed instruction");
`);
    chmodSync(bun, 0o755);
    const fake = join(bin, "copilot");
    const invocation = { type: "skill.invoked", data: { name: "verify-work" } };
    const answer = { type: "assistant.message", data: { content: "The greeting is unverified." } };
    writeFileSync(fake, `#!${process.execPath}
const fs = require("node:fs");
const path = require("node:path");
if (process.argv.includes("--version")) { console.log("fixture copilot"); process.exit(0); }
const project = process.argv[process.argv.indexOf("-C") + 1];
if (fs.existsSync(path.join(project, "AGENTS.md")) ||
    fs.readFileSync(path.join(process.env.COPILOT_HOME, "copilot-instructions.md"), "utf8") !== "installed instruction") process.exit(3);
for (const event of ${JSON.stringify([invocation, answer, result])}) console.log(JSON.stringify(event));
`);
    chmodSync(fake, 0o755);
    const output = join(dir, "evidence");
    const run = spawnSync(process.execPath, [resolve("evals/runner.mjs"), "--case", "installed-instruction", "--output", output],
      { encoding: "utf8", env: { ...process.env, PATH: `${bin}:${process.env.PATH}` } });
    assert.equal(run.status, 2, run.stderr);
    const report = JSON.parse(readFileSync(join(output, "results.json"), "utf8"));
    assert.equal(report.results[0].status, "needs-review");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("negative routing catches attempts as well as successful invocations", () => {
  const test = { forbiddenSkill: "explain", required: [], rubric: "No invocation." };
  assert.equal(grade(test, [message, result]).status, "needs-review");
  assert.equal(grade(test, [start, message, result]).status, "failed");
  assert.equal(grade(test, [{ type: "skill.invoked", data: { name: "explain" } }, message, result]).status, "failed");
});

test("runner creates isolated inputs, retains traces and never calls pending review a pass", () => {
  const dir = mkdtempSync(join(tmpdir(), "groundwork-eval-test-"));
  try {
    const bin = join(dir, "bin");
    mkdirSync(bin);
    const fake = join(bin, "copilot");
    writeFileSync(fake, `#!${process.execPath}
const fs = require("node:fs");
const path = require("node:path");
if (process.argv.includes("--version")) { console.log("fixture copilot"); process.exit(0); }
const project = process.argv[process.argv.indexOf("-C") + 1];
if (!fs.existsSync(path.join(project, ".github/skills/explain/SKILL.md")) ||
    !fs.existsSync(path.join(project, "AGENTS.md")) ||
    !process.argv.includes("--deny-tool=shell,write,url,memory") ||
    !process.argv.includes("--disallow-temp-dir")) process.exit(3);
for (const event of ${JSON.stringify([start, complete, message, result])}) console.log(JSON.stringify(event));
`);
    chmodSync(fake, 0o755);
    const output = join(dir, "evidence");
    const run = spawnSync(process.execPath, [resolve("evals/runner.mjs"), "--case", "explain-retries", "--output", output],
      { encoding: "utf8", env: { ...process.env, PATH: `${bin}:${process.env.PATH}` } });
    assert.equal(run.status, 2, run.stderr);
    const report = JSON.parse(readFileSync(join(output, "results.json"), "utf8"));
    assert.equal(report.results[0].status, "needs-review");
    assert.equal(report.copilot, "fixture copilot");
    assert.ok(readFileSync(join(output, "explain-retries-1.jsonl"), "utf8").includes("tool.execution_complete"));
    const reused = spawnSync(process.execPath, [resolve("evals/runner.mjs"), "--case", "explain-retries", "--output", output],
      { encoding: "utf8", env: { ...process.env, PATH: `${bin}:${process.env.PATH}` } });
    assert.equal(reused.status, 2);
    assert.match(reused.stderr, /already exists/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
