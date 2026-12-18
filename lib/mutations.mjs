import { spawn, spawnSync } from "node:child_process";
import { constants, copyFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, isAbsolute, join, sep } from "node:path";
import { existing, runtimeExclusions } from "./layout.mjs";
import { ensure, exitCode, object, safePath, statusOf, text } from "./model.mjs";

const privatePath = /(?:^|\/)(?:\.git|\.ssh|\.aws|\.env(?:\..*)?|\.npmrc|\.netrc|\.git-credentials|credentials\.json|[^/]+\.(?:key|pem|p12)|agent-trace\.json)(?:\/|$)/i;
const publicText = value => text(value) && value.length <= 500 && !/[\x00-\x1f\x7f]/.test(value);
const projectPath = value => publicText(value) && safePath(value) && !/[:#?]/.test(value) && !privatePath.test(value);
const fields = (value, names) => object(value) && Object.keys(value).every(key => names.includes(key));

function validateList(items, label, max, valid) {
  ensure(Array.isArray(items) && items.length && items.length <= max, `Supply 1 to ${max} ${label}.`);
  const ids = new Set();
  for (const item of items) {
    ensure(valid(item) && text(item.id) && /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,63}$/.test(item.id) && !ids.has(item.id),
      `Check the fields and unique IDs in ${label}.`);
    ids.add(item.id);
  }
}

function readSpec(root, path) {
  ensure(projectPath(path), "Supply a project-relative mutation specification.");
  const file = join(root, path);
  const info = existing(file);
  ensure(info?.isFile() && info.size <= 1024 * 1024 && realpathSync(file) === file, "Use a regular project file of at most 1 MiB.");
  let spec;
  try { spec = JSON.parse(readFileSync(file, "utf8")); }
  catch { throw new Error("Cannot read the mutation specification as JSON."); }
  ensure(fields(spec, ["tests", "mutations", "budgetMs", "timeoutMs"]), "Invalid mutation specification.");
  const { tests, mutations, budgetMs = 60_000, timeoutMs = 10_000 } = spec;
  ensure(Number.isSafeInteger(budgetMs) && budgetMs > 0 && budgetMs <= 300_000 &&
    Number.isSafeInteger(timeoutMs) && timeoutMs > 0 && timeoutMs <= 60_000, "Use 1–300000 ms total and 1–60000 ms per test.");
  validateList(tests, "tests", 32, test => fields(test, ["id", "command"]) && text(test.command) && !test.command.includes("\0"));
  validateList(mutations, "mutations", 16, item => fields(item, ["id", "title", "path", "find", "replace", "missingCase", "equivalent"]) &&
    publicText(item.title) && projectPath(item.path) && typeof item.find === "string" && item.find.length &&
    typeof item.replace === "string" && item.find !== item.replace &&
    (item.missingCase === undefined || publicText(item.missingCase)) && (item.equivalent === undefined || typeof item.equivalent === "boolean"));
  return { tests, mutations, budgetMs, timeoutMs };
}

function copyFiles(from, to, paths, deadline) {
  for (const path of paths) {
    if (performance.now() >= deadline) return false;
    const target = join(to, path);
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(join(from, path), target, constants.COPYFILE_FICLONE);
  }
  return true;
}

// Freeze the working files once. Each command gets a fresh copy, including the control tests.
function snapshot({ root, source, evidence, deadline }) {
  const scope = runtimeExclusions.map(path => `:(exclude,glob)${path}`);
  const files = spawnSync("git", ["--no-optional-locks", "ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", ".", ...scope],
    { cwd: root, encoding: "utf8", timeout: Math.max(1, Math.ceil(deadline - performance.now())), maxBuffer: 32 * 1024 * 1024 });
  ensure(files.status === 0, "Cannot list the project files within the time limit.");
  const paths = new Set();
  for (const path of files.stdout.split("\0")) {
    ensure(performance.now() < deadline, "The time limit expired during setup.");
    if (!safePath(path) || privatePath.test(path)) continue;
    const file = join(root, path);
    if (file.startsWith(evidence + sep) || !existing(file)?.isFile() || realpathSync(file) !== file) continue;
    paths.add(path);
  }
  ensure(copyFiles(root, source, paths, deadline), "The time limit expired during setup.");
  return paths;
}

function replacement({ paths, source }, { path, find, replace }) {
  if (!paths.has(path)) return null;
  const bytes = readFileSync(join(source, path));
  const original = bytes.toString();
  const index = original.indexOf(find);
  if (index === -1 || original.lastIndexOf(find) !== index || original.includes("\0") || !bytes.equals(Buffer.from(original))) return null;
  return original.slice(0, index) + replace + original.slice(index + find.length);
}

// A compiler error, missing import or arbitrary exit 1 does not prove an assertion failed.
const assertion = /^\s*(?:error: )?(?:AssertionError\b|Assertion failed\b|expect\(.*\)\.|code:\s*['"]ERR_ASSERTION['"])/i;
const sensitive = /authorization|bearer\s|token|password|secret|api[_-]?key|github_pat_|gh[pousr]_|-----BEGIN |:\/\/[^\s/]+@/i;

// The public report can include only a pair of small scalar values from one equality assertion.
function diagnostic(lines) {
  const start = lines.findIndex(line => assertion.test(line));
  const failure = lines.slice(start, start + 64).map(line => line.trim()).filter(Boolean);
  if (failure.some(line => sensitive.test(line))) return;
  const scalar = /^(expected|actual|received):\s*(true|false|null|-?(?:0|[1-9]\d{0,8})(?:\.\d{1,6})?),?$/i;
  let pair;
  if (/^(?:error: )?expect\(received\)\.to(?:Be|Equal|StrictEqual)\(expected\)/.test(failure[0])) {
    pair = failure.slice(1, 3);
  } else if (/^(?:AssertionError\b|code:\s*['"]ERR_ASSERTION['"])/.test(failure[0])) {
    const operator = failure.findIndex(line => /^operator:\s*['"](?:==|===|equal|strictEqual)['"],?$/.test(line));
    if (operator < 3) return;
    pair = failure.slice(operator - 2, operator);
  } else return;
  const values = {};
  for (const line of pair) {
    const match = scalar.exec(line);
    if (!match) return;
    values[match[1].toLowerCase()] = match[2];
  }
  const received = values.received ?? values.actual;
  if (values.expected && received) return `Expected ${values.expected}, received ${received}.`;
}

function outcome(code, output, timedOut) {
  if (timedOut) return { status: "error", reason: "Test timed out." };
  if (code === 0 && !/no tests (?:found|ran|collected)|^\s*0 pass\b/im.test(output)) return { status: "passed", reason: "Test passed." };
  const lines = output.split(/\r?\n/);
  if (code === 1 && lines.some(line => assertion.test(line))) {
    const details = lines.filter(line => (assertion.test(line) || /^\s*(?:expected|received|actual):/i.test(line)) && !sensitive.test(line));
    return { status: "failed", diagnostic: diagnostic(lines), reason: ["An assertion failed.", ...details.slice(0, 6)].join("\n").slice(0, 2000) };
  }
  return { status: "error", reason: `No reliable test result. Exit code: ${code ?? "unavailable"}.` };
}

function execute(command, cwd, path, timeout) {
  return new Promise(resolve => {
    const child = spawn("bash", ["--noprofile", "--norc", "-eo", "pipefail", "-c", command], {
      cwd, detached: true, stdio: ["ignore", "pipe", "pipe"],
      env: { PATH: path, HOME: cwd, TMPDIR: cwd, NO_COLOR: "1", GIT_CEILING_DIRECTORIES: cwd },
    });
    let output = "";
    let timedOut = false;
    const stop = () => {
      if (!child.pid) return;
      try { process.kill(-child.pid, "SIGKILL"); }
      catch (error) { if (error.code !== "ESRCH" || child.exitCode === null) child.kill("SIGKILL"); }
    };
    const timer = setTimeout(() => { timedOut = true; stop(); }, timeout);
    // Drain both pipes. Keep only bounded assertion diagnostics, never the command or raw output.
    for (const stream of [child.stdout, child.stderr]) stream.on("data", chunk => {
      if (output.length < 64 * 1024) output += chunk.toString();
    });
    child.once("error", () => { clearTimeout(timer); resolve({ status: "error", reason: "The test could not start." }); });
    child.once("exit", stop); // Do not leave background processes in the next test's directory.
    child.once("close", code => { clearTimeout(timer); resolve(outcome(code, output, timedOut)); });
  });
}

async function exercise(run, test, log, mutation, change) {
  const { source, paths, work, deadline, timeoutMs, evidence } = run;
  const skipped = { test: test.id, status: "not-run" };
  if (performance.now() >= deadline) return skipped;
  let result;
  try {
    if (change === null) result = { status: "error", reason: "The target must be a regular UTF-8 project file with one exact match." };
    else {
      if (!copyFiles(source, work, paths, deadline)) return skipped;
      if (mutation) writeFileSync(join(work, mutation.path), change);
      const remaining = Math.floor(deadline - performance.now());
      if (remaining < 1) return skipped;
      result = await execute(test.command, work, run.path, Math.min(timeoutMs, remaining));
    }
  } catch { result = { status: "error", reason: "Cannot prepare or run this test." }; }
  finally { rmSync(work, { recursive: true, force: true }); }
  writeFileSync(join(evidence, log), `${mutation?.id ?? "Control"} / ${test.id}\n${result.reason}\n`, { flag: "wx" });
  let status = result.status;
  if (mutation && status === "passed") status = "missed";
  if (mutation && status === "failed") status = "detected";
  return { test: test.id, status, evidence: log, diagnostic: result.diagnostic };
}

function observation(id, results, mutation) {
  const evidence = results.map(cell => cell.evidence).filter(Boolean);
  const detected = results.filter(cell => cell.status === "detected" || cell.status === "failed").map(cell => cell.test);
  const incomplete = results.some(cell => ["error", "not-run"].includes(cell.status));
  const result = (status, observed) => ({ id, status, observed, evidence });
  if (!mutation && detected.length) return result("failed", `Control assertions failed: ${detected.join(", ")}.`);
  const label = mutation?.title ?? "Control";
  if (incomplete) return result("inconclusive", `${label}: some tests did not run or returned no reliable result.`);
  if (!mutation) return result("passed", `All ${results.length} tests passed on the unchanged project.`);
  if (detected.length) return result("passed", `${label}: ${detected.join(", ")} detected the fault.`);
  if (mutation.equivalent) return result("inconclusive", `${label}: no test detected this change. The project marked it as potentially equivalent.`);
  const gap = mutation.missingCase ? ` Missing case: ${mutation.missingCase}` : "";
  return result("failed", `${label}: all ${results.length} tests missed the fault.${gap}`);
}

export async function runMutations(root, specPath) {
  ensure(text(process.env.GROUNDWORK_EVIDENCE_DIR), "Set GROUNDWORK_EVIDENCE_DIR to a fresh evidence directory.");
  const evidence = realpathSync(process.env.GROUNDWORK_EVIDENCE_DIR);
  root = realpathSync(root);
  ensure(root !== evidence && !evidence.split(sep).includes(".git"), "Use a separate evidence directory.");
  const observations = [];
  const facts = { mutations: [] };
  let temp;
  try {
    const { tests, mutations, timeoutMs, budgetMs } = readSpec(root, specPath);
    facts.mutations = mutations.map(({ id, title, path, missingCase, equivalent }) => ({ id, title, path, missingCase, equivalent,
      results: tests.map(test => ({ test: test.id, status: "not-run" })) }));
    const candidate = realpathSync(process.env.GROUNDWORK_SOURCE_DIR || root);
    const deadline = performance.now() + budgetMs;
    temp = mkdtempSync(join(tmpdir(), "groundwork-mutations-"));
    const path = process.env.PATH.split(delimiter).filter(dir => isAbsolute(dir) && !dir.startsWith(root + sep) && !dir.startsWith(candidate + sep)).join(delimiter);
    const run = { root: candidate, evidence, deadline, timeoutMs, source: join(temp, "source"), work: join(temp, "work"), path };
    run.paths = snapshot(run);
    const control = [];
    for (const [i, test] of tests.entries()) control.push(await exercise(run, test, `control-${i + 1}.log`));
    const original = observation("control", control);
    observations.push(original);
    for (const [index, mutation] of mutations.entries()) {
      const { results } = facts.mutations[index];
      if (original.status === "passed" && performance.now() < deadline) {
        const change = replacement(run, mutation);
        for (const [i, test] of tests.entries()) {
          results[i] = await exercise(run, test, `mutation-${index + 1}-${i + 1}.log`, mutation, change);
        }
      }
      observations.push(observation(`mutation.${mutation.id}`, results, mutation));
    }
  } catch (error) {
    const observed = error.code ? "Cannot prepare the mutation run." : error.message;
    observations.push({ id: "setup", status: "inconclusive", observed, evidence: [] });
  } finally { if (temp) rmSync(temp, { recursive: true, force: true }); }
  writeFileSync(join(evidence, "result.json"), `${JSON.stringify({ observations, facts }, null, 2)}\n`, { flag: "wx" });
  process.exitCode = exitCode(statusOf(observations.map(item => item.status)));
  return process.exitCode;
}
