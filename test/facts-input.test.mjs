import { afterEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseConfig } from "../lib/config.mjs";
import { validateFacts, validateMilestones } from "../lib/facts-input.mjs";
import { assess, capture, compareTrials, inspectDriver, refreshEvidence, validatePlan, writeJSON } from "../lib/model.mjs";
import { makeRecord, parseRecord, renderRecord, validateRecord } from "../lib/report.mjs";
import { git, runChecks, source } from "../lib/runner.mjs";

const directories = [];
afterEach(() => { for (const path of directories.splice(0)) rmSync(path, { recursive: true, force: true }); });

function project() {
  const parent = realpathSync(mkdtempSync(join(process.env.VERIFY_TEST_TMPDIR || tmpdir(), "groundwork-facts-")));
  directories.push(parent);
  const root = join(parent, "project");
  mkdirSync(root);
  git(root, ["init", "--quiet"]);
  return { root, async run(definitions, options = {}) {
    const checks = parseConfig({ checks: definitions }).checks;
    const directory = mkdtempSync(join(parent, "run-"));
    const result = await runChecks({ root, directory, checks, names: Object.keys(checks), stream: false, ...options });
    const assessment = assess({ ...result, plan: options.plan });
    const now = new Date().toISOString();
    const record = makeRecord({ run: { kind: "local", id: "facts", source: source(root), startedAt: now, finishedAt: now }, assessment });
    return { ...result, record, directory };
  } };
}

const step = { id: "cart", action: "Open cart", expected: "One item", actual: "One item", status: "passed" };
const event = { at: "2026-12-18T12:00:00Z", kind: "review", summary: "Check the threshold.", by: "human", requirement: "threshold" };
const mutation = { id: "double", title: "Apply the discount twice", path: "price.mjs",
  results: [{ test: "threshold", status: "detected", evidence: "test.log", diagnostic: "Expected 50, received 45." }] };
const signal = { kind: "api", subject: "GET /cart", status: "passed", summary: "One item returned.", details: { version: "2" } };

test("source-aware cases retain both revisions, require a matching failure and cover only explicit requirements", async () => {
  const { root, run } = project();
  writeFileSync(join(root, "price.mjs"), "export const price = (total, discount) => total - discount * 2;");
  const samples = value => writeJSON(join(root, "rate.json"), { measurements: [{ name: "rate", unit: "items/s", value }] });
  samples(10);
  git(root, ["add", "price.mjs", "rate.json"]);
  git(root, ["-c", "user.name=Facts Test", "-c", "user.email=facts@example.test", "commit", "-qm", "Baseline"]);
  const revision = source(root).revision;
  samples(15);
  writeFileSync(join(root, "price.mjs"), "export const price = (total, discount) => total - discount;");
  writeFileSync(join(root, "driver.mjs"), `import {writeFileSync} from "node:fs";
    const {price} = await import(process.env.GROUNDWORK_SOURCE_DIR + "/price.mjs");
    const amount = process.argv[2] && process.env.GROUNDWORK_PHASE === "baseline" ? 56 : 55;
    const cases = [{id: "discount", label: "Apply one discount", input: [amount, 5], expected: {price: 50, items: [1]},
      actual: {items: [1], price: price(amount, 5)}, covers: ["threshold"]},
      {id: "empty", label: "No code", input: {}, expected: null, actual: null},
      {id: "disabled", label: "No additional discount", input: {}, expected: false, actual: false}];
    writeFileSync(process.env.GROUNDWORK_EVIDENCE_DIR + "/result.json", JSON.stringify({facts: {cases}}));`);
  const check = { command: `${JSON.stringify(process.execPath)} driver.mjs`, expect: "Apply one discount", result: "result.json", compare: "regression" };
  const rate = { command: 'cp "$GROUNDWORK_SOURCE_DIR/rate.json" "$GROUNDWORK_EVIDENCE_DIR/"', result: "rate.json", compare: "measurement",
    expect: "Preserve throughput", metrics: { rate: { unit: "items/s", direction: "higher", maxRegressionPercent: 0 } } };
  const plan = validatePlan({ goal: "Apply discounts", requirements: [{ id: "threshold", expect: "Return £50" }] });
  const { record, checks } = await run({ price: check, mismatch: { ...check, command: `${check.command} change-input` }, rate }, { base: "HEAD", plan });
  const [price, mismatch, throughput] = parseRecord(renderRecord(record)).record.checks;
  expect(price).toMatchObject({ compare: "regression", status: "passed", comparison: { status: "passed" } });
  expect(price.baseline[0]).toMatchObject({ source: { revision }, assertionFailed: true, status: "failed" });
  expect(price.baseline[0].facts.cases[0].actual.price).toBe(45);
  expect(mismatch.comparison.status).toBe("inconclusive");
  expect(throughput.comparison.measurements[0]).toMatchObject({ direction: "higher", regressionPercent: -50, status: "passed" });
  expect(record.observations.map(item => item.id)).toEqual(["driver.price.1.case.discount", "driver.mismatch.1.case.discount"]);
  expect(record.coverage[0]).toMatchObject({ status: "verified", evidence: ["price/artifacts/result.json", "mismatch/artifacts/result.json"] });
  checks[0].trials[0].facts.cases[0].actual.price = 99;
  expect(record.checks[0].trials[0].facts.cases[0].actual.price).toBe(50);
});

test("retained step images, mutation logs and results stay bound to the trial and their original hashes", async () => {
  const { root, run } = project();
  const facts = { steps: [{ ...step, durationMs: 0, screenshot: "cart.png", request: "GET /cart", response: "200 OK" }],
    mutations: [mutation], events: [event], signals: [signal], conditions: [{ metric: "items", checks: ["cart"] }] };
  writeJSON(join(root, "driver.json"), { facts });
  writeFileSync(join(root, "cart.png"), Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=", "base64"));
  writeFileSync(join(root, "test.log"), "Expected 50. Received 45.");
  const { directory, record } = await run({ cart: { command: 'cp driver.json cart.png test.log "$GROUNDWORK_EVIDENCE_DIR/"',
    result: "driver.json", expect: "Open the cart", repeat: 2 } });
  expect(record.status).toBe("passed");
  expect(record.observations).toEqual([]);
  const check = record.checks[0];
  const trial = check.trials[0];
  const prefix = "cart/trial-1/artifacts";
  expect(trial.result).toEqual(capture(directory, `${prefix}/driver.json`));
  expect(trial.facts.steps[0]).toMatchObject({ screenshot: `${prefix}/cart.png`, response: "200 OK", durationMs: 0 });
  expect(trial.facts.mutations[0].results[0]).toMatchObject({ evidence: `${prefix}/test.log`, diagnostic: "Expected 50, received 45." });
  expect(refreshEvidence(directory, [check]).problems).toEqual([]);
  const changed = structuredClone(record);
  changed.checks[0].trials[1].facts.steps[0].screenshot = `${prefix}/cart.png`;
  expect(() => validateRecord(changed)).toThrow("in this trial");
  rmSync(join(directory, prefix, "cart.png"));
  symlinkSync(join(directory, "cart/trial-2/artifacts/cart.png"), join(directory, prefix, "cart.png"));
  writeFileSync(join(directory, prefix, "test.log"), "Changed log");
  const refreshed = refreshEvidence(directory, [check]);
  expect(refreshed.checks[0].status).toBe("inconclusive");
  expect(refreshed.problems.join(" ")).toContain("leaves its evidence directory");
  expect(refreshed.problems.join(" ")).toContain(`evidence changed: ${prefix}/test.log`);
});

test("covered cases report bounded actual results and distinguish missing values from false and null", () => {
  const { root } = project();
  const path = join(root, "driver.json");
  const discount = { label: "The discount applies", input: 55, expected: true, covers: ["threshold"] };
  writeJSON(path, { facts: { cases: [
    { ...discount, id: "disabled", actual: false },
    { ...discount, id: "empty", actual: null },
    { ...discount, id: "missing" },
    { ...discount, id: "long", actual: { reason: "x".repeat(1000) }, expected: "y".repeat(1000) },
  ] } });
  const { observations } = inspectDriver(path, root, { check: "discount" });
  expect(observations[0]).toMatchObject({ status: "failed", observed: "Actual: false. Expected: true" });
  expect(observations[1]).toMatchObject({ status: "failed", observed: "Actual: null. Expected: true" });
  expect(observations[2]).toMatchObject({ status: "inconclusive", observed: expect.stringContaining("Untested") });
  expect(observations[3].observed).toMatch(/^Actual: \{"reason":"x+…\. Expected: "y+…$/);
  expect(observations[3].observed.length).toBeLessThan(512);
});

test("case and step outcomes gate successful commands; supplemental claims and invalid images cannot pass", async () => {
  const { root, run } = project();
  const missing = { id: "total", label: "Discounted total", input: 55, expected: 50, covers: ["threshold"] };
  const values = {
    missing: { cases: [missing] }, wrong: { cases: [{ ...missing, actual: 45 }] },
    step: { steps: [{ ...step, status: "failed", actual: "No items" }] },
    partial: { steps: [{ ...step, status: "inconclusive" }] },
    claims: { events: [event], signals: [signal], mutations: [{ ...mutation, results: [{ test: "threshold", status: "missed" }] }] },
    invalid: { steps: [{ ...step, screenshot: "cart.png" }] },
  };
  writeFileSync(join(root, "cart.png"), "Not an image");
  const definitions = {};
  for (const [name, facts] of Object.entries(values)) {
    writeJSON(join(root, `${name}.json`), { facts });
    definitions[name] = { command: `cp ${name}.json cart.png "$GROUNDWORK_EVIDENCE_DIR/"`, expect: "Check the cart", result: `${name}.json` };
  }
  const plan = validatePlan({ goal: "Review discounts", requirements: [{ id: "threshold", expect: "Return £50" }, { id: "other", expect: "Confirm another result" }] });
  const { record } = await run(definitions, { plan });
  expect(record.checks.map(check => check.status)).toEqual(["inconclusive", "failed", "failed", "inconclusive", "inconclusive", "inconclusive"]);
  expect(record.checks.at(-1).reason).toContain("screenshot");
  expect(record.coverage.map(item => item.status)).toEqual(["failed", "unverified"]);
  expect(record.observations.map(item => item.status)).toEqual(["inconclusive", "failed"]);
});

test("Facts and delivery milestones reject unknown fields, invalid enums, unsafe paths and oversized public data", () => {
  expect(validateMilestones([event])).toEqual([event]);
  expect(() => validateMilestones([{ ...event, by: "system" }])).toThrow("events.by");
  expect(() => validateMilestones([{ ...event, at: "2026-02-31T10:30:00Z" }])).toThrow("events.at");
  for (const facts of [
    { steps: [{ ...step, headers: {} }] }, { steps: [step, step] }, { signals: [{ ...signal, status: "success" }] },
    { mutations: [{ ...mutation, path: "../price.mjs" }] }, { mutations: [{ ...mutation, results: [{ test: "total", status: "passed" }] }] },
    { mutations: [{ ...mutation, results: [{ ...mutation.results[0], status: "missed" }] }] },
    { mutations: [{ ...mutation, results: [{ ...mutation.results[0], diagnostic: "x".repeat(513) }] }] },
    { steps: [{ ...step, screenshot: "file:///cart.png" }] }, { steps: [{ ...step, durationMs: -1 }] },
    { signals: Array(65).fill({ ...signal, summary: "x".repeat(4096) }) },
  ]) expect(() => validateFacts(facts)).toThrow("Facts");
});

test("a fixed case cannot hide another failed assertion with missing, replaced or changed bindings", () => {
  const trial = (status, actual, observations) => ({ status, observations, metrics: [], stages: [], problems: [], context: {},
    facts: { cases: [{ id: "discount", input: [55, 5], expected: 50, actual }] } });
  const failure = { id: "driver.cart.1.tax", kind: "assertion", status: "failed", covers: ["tax"] };
  const passed = { ...failure, status: "passed" };
  const baseline = trial("failed", 45, [failure]);
  const compare = observations => compareTrials("regression", [baseline], [trial("passed", 50, observations)], {});
  expect(compare([passed]).status).toBe("passed");
  for (const observations of [[], [{ ...passed, id: "driver.cart.1.shipping" }], [{ ...passed, covers: ["shipping"] }],
    [{ ...passed, kind: "review" }], [passed, passed]]) expect(compare(observations).status).toBe("inconclusive");
});

test("only assertion failures support regression comparisons; positional results keep a limited verdict", async () => {
  const { root, run } = project();
  const write = (status, total) => {
    for (const kind of ["review", "assertion"]) writeJSON(join(root, `${kind}.json`), {
      observations: [{ kind, status, observed: `Total: ${total}`, evidence: ["total.json"] }],
    });
    writeJSON(join(root, "total.json"), { measurements: [{ name: "total", unit: "GBP", value: total }] });
  };
  write("failed", 45);
  git(root, ["add", "."]);
  git(root, ["-c", "user.name=Facts Test", "-c", "user.email=facts@example.test", "commit", "-qm", "Baseline"]);
  write("passed", 50);
  const check = { compare: "regression", expect: "Apply the discount once", command: 'cp "$GROUNDWORK_SOURCE_DIR"/*.json "$GROUNDWORK_EVIDENCE_DIR/"' };
  const { checks } = await run({
    exit: { ...check, command: 'test "$GROUNDWORK_PHASE" = candidate' },
    budget: { ...check, result: "total.json", metrics: { total: { unit: "GBP", min: 50 } } },
    review: { ...check, result: "review.json" },
    positional: { ...check, result: "assertion.json" },
  }, { base: "HEAD" });
  for (const item of checks.slice(0, 3)) {
    expect(item.baseline[0]).toMatchObject({ status: "failed", assertionFailed: false });
    expect(item.comparison.status).toBe("inconclusive");
  }
  expect(checks[3].comparison).toMatchObject({ status: "passed", reason: "The baseline failed. The candidate passed." });
});
