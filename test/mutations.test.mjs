import { afterEach, beforeEach, expect, test } from "bun:test";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { inspectDriver } from "../lib/model.mjs";

const cli = fileURLToPath(new URL("../skills/verify-work/verify.mjs", import.meta.url));
const delivery = `export function fee(total, discount, express) {
  if (express) return 8;
  const eligible = total - discount;
  return eligible >= 50 ? 0 : 4;
}`;
const boundary = { id: "boundary", title: "Exclude £50", path: "delivery.mjs", find: ">=", replace: ">" };
const twice = { id: "twice", title: "Apply the discount twice", path: "delivery.mjs", find: "total - discount",
  replace: "total - discount - discount", missingCase: "£55 less £5 qualifies for free delivery." };
const check = (id, args) => ({ id, command: `"${process.execPath}" check.mjs ${args}` });
const original = [check("below", "49.99 0 0 4"), check("at", "50 0 0 0"), check("discount", "54 5 0 4"), check("express", "60 0 1 8")];
let temp, root;

beforeEach(() => {
  temp = realpathSync(mkdtempSync(join(process.env.VERIFY_TEST_TMPDIR || tmpdir(), "groundwork-delivery-")));
  root = join(temp, "project");
  mkdirSync(join(root, ".groundwork"), { recursive: true });
  execFileSync("git", ["init", "-q"], { cwd: root });
  writeFileSync(join(root, ".groundwork/VERIFY.md"), "Delivery");
  writeFileSync(join(root, "delivery.mjs"), "throw Error('stale index');");
  execFileSync("git", ["add", "delivery.mjs"], { cwd: root });
  writeFileSync(join(root, "delivery.mjs"), delivery);
  writeFileSync(join(root, ".gitignore"), "ignored\n");
  writeFileSync(join(root, "ignored"), "local");
  writeFileSync(join(root, ".env"), "PRIVATE_FIXTURE=private");
  writeFileSync(join(root, "check.mjs"), `
    import { strictEqual } from 'node:assert';
    import { existsSync, writeFileSync } from 'node:fs';
    import { fee } from './delivery.mjs';
    if (['.git', 'ignored', '.env'].some(existsSync) || process.env.PRIVATE_FIXTURE) process.exit(2);
    writeFileSync('scratch', 'test', {flag: 'wx'});
    const [total, discount, express, expected] = process.argv.slice(2).map(Number);
    strictEqual(fee(total, discount, express), expected, 'Delivery fee');
  `);
});
afterEach(() => rmSync(temp, { recursive: true, force: true }));

function run(spec) {
  const evidence = mkdtempSync(join(temp, "evidence-"));
  writeFileSync(join(root, "spec.json"), JSON.stringify(spec));
  const result = spawnSync(process.execPath, [cli, "mutate", "spec.json"], { cwd: root, encoding: "utf8", timeout: 4000,
    env: { ...process.env, GROUNDWORK_SOURCE_DIR: root, GROUNDWORK_EVIDENCE_DIR: evidence, TMPDIR: temp, PRIVATE_FIXTURE: "private" } });
  const read = path => readFileSync(join(evidence, path), "utf8");
  if (!existsSync(join(evidence, "result.json"))) throw result.error || new Error(result.stderr);
  const { observations, facts, problems } = inspectDriver(join(evidence, "result.json"), evidence);
  expect(problems).toEqual([]);
  return { code: result.status, observations, mutations: facts.mutations, read };
}

test("the original four cases miss a double discount; £55 less £5 detects it in a separate run", () => {
  const first = run({ tests: original, mutations: [boundary, twice] });
  expect(first.code).toBe(1);
  expect(first.observations.map(item => item.status)).toEqual(["passed", "passed", "failed"]);
  expect(first.mutations[0].results.map(cell => cell.status)).toEqual(["missed", "detected", "missed", "missed"]);
  expect(first.mutations[0].results[1].diagnostic).toBe("Expected 0, received 4.");
  expect(first.read(first.mutations[0].results[1].evidence)).toContain("Delivery fee");
  expect(first.mutations[1].results.map(cell => cell.status)).toEqual(Array(4).fill("missed"));
  expect(first.mutations[1].results.every(cell => !Object.hasOwn(cell, "diagnostic"))).toBe(true);
  expect(first.observations[2].observed).toContain(twice.missingCase);
  const later = run({ tests: [check("discount-at", "55 5 0 0")], mutations: [twice,
    { ...boundary, replace: ">= ", equivalent: true }] });
  expect(later.code).toBe(2);
  expect(later.observations.map(item => item.status)).toEqual(["passed", "passed", "inconclusive"]);
  expect(later.mutations[0].results[0].status).toBe("detected");
  expect(later.mutations[0].results[0].diagnostic).toBe("Expected 0, received 4.");
  expect(later.observations[2].observed).toContain("potentially equivalent");
  expect(readFileSync(join(root, "delivery.mjs"), "utf8")).toBe(delivery);
  expect(existsSync(join(root, "scratch"))).toBe(false);
});

test("a detected fault keeps the local log without publishing string values or paths", () => {
  const result = run({ tests: [original[1]], mutations: [
    { ...boundary, id: "path", find: "? 0 : 4", replace: "? '/private/cart' : 4" },
  ] });
  const [cell] = result.mutations[0].results;
  expect(result.code).toBe(0);
  expect(cell.status).toBe("detected");
  expect(cell).not.toHaveProperty("diagnostic");
  expect(result.read(cell.evidence)).toContain("Delivery fee");
});

test("a failed control blocks every mutation and keeps the assertion failure", () => {
  const result = run({ tests: [check("wrong", "50 0 0 4"), { id: "setup", command: "exit 2" }], mutations: [boundary] });
  expect(result.code).toBe(1);
  expect(result.observations[0].status).toBe("failed");
  expect(result.mutations[0].results.map(cell => cell.status)).toEqual(["not-run", "not-run"]);
});

test("a spec cannot escape the project or exceed the mutation limit", () => {
  const tests = [{ id: "unused", command: "exit 0" }];
  for (const mutations of [[{ ...boundary, path: "../outside" }], Array.from({ length: 17 }, (_, i) => ({ ...boundary, id: `m${i}` }))]) {
    const result = run({ tests, mutations });
    expect(result.code).toBe(2);
    expect(result.observations[0].status).toBe("inconclusive");
    expect(result.mutations).toHaveLength(0);
  }
});

test("ambiguous and invalid edits, setup errors and timeouts cannot count as detection", () => {
  const result = run({ tests: [original[1]], timeoutMs: 300, mutations: [
    { ...boundary, id: "ambiguous", find: "total" }, { ...boundary, id: "syntax", replace: ")" },
    { ...boundary, id: "setup", replace: "&& process.exit(1) &&" },
    { ...boundary, id: "timeout", replace: "&& Bun.sleepSync(5000) &&" },
  ] });
  expect(result.code).toBe(2);
  expect(result.mutations.map(item => item.results[0].status)).toEqual(Array(4).fill("error"));
  expect(result.read(result.mutations[3].results[0].evidence)).toContain("timed out");
  expect(readdirSync(temp).some(path => path.startsWith("groundwork-mutations-"))).toBe(false);
});

test("the total budget stops a slow command and leaves pending tests untested", () => {
  const result = run({ budgetMs: 350, tests: [{ id: "slow", command: "grep -q '>=' delivery.mjs || sleep 5" }], mutations: [boundary, twice] });
  expect(result.code).toBe(2);
  expect(result.observations[0].status).toBe("passed");
  expect(result.mutations.map(item => item.results[0].status)).toEqual(["error", "not-run"]);
});
