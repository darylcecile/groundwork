import { expect, test } from "bun:test";
import { compareEvidence } from "../lib/facts-comparisons.mjs";

const context = { searches: 5 };
const rows = { id: "rows", label: "Matching departures", input: ["", "Harbour", "AP", "City", "Bay"], expected: 19, actual: 19 };
const condition = { metric: "route-lookups", cases: ["rows"] };
const trial = (facts, extra = {}) => ({ index: 1, status: "passed", context, facts, ...extra });
const metric = { check: "board", name: "route-lookups", label: "Route lookups", unit: "lookups", before: 19, after: 5,
  context: { ...context, "Recorded metric comparison": "passed" }, baselineSamples: [19], samples: [5] };

function board(before, after, extra = {}) {
  return { name: "board", status: "passed", baseline: [before], trials: [after], ...extra };
}

function regression(before, after) {
  const check = board(before, after, { compare: "regression" });
  return compareEvidence({ record: { checks: [check] } }).regressions[0];
}

test("PR #2: five searches use 19 then 5 lookups and keep all 19 rows", () => {
  const check = board(trial({ cases: [rows] }), trial({ cases: [rows], conditions: [condition] }));
  const options = { record: { checks: [check], status: "passed" }, metrics: [metric] };
  const original = structuredClone(options);
  const result = compareEvidence(options);
  expect(result.cases).toEqual([{ check: "board", trial: 1, id: "rows", label: rows.label, input: rows.input,
    expected: 19, before: 19, after: 19, changed: false, status: "passed", kind: "preserved" }]);
  expect(result.metrics).toEqual([{ ...metric, guard: { status: "passed", reasons: [], links: ["Case rows"] } }]);
  expect(options).toEqual(original);
});

test("PR #3: five searches use 19 then 14 lookups but lose five rows", () => {
  const after = trial({ cases: [{ ...rows, actual: 14 }], conditions: [condition] }, { status: "failed" });
  const check = board(trial({ cases: [rows] }), after, { status: "failed" });
  const selected = { ...metric, after: 14, samples: [14] };
  const result = compareEvidence({ record: { checks: [check], status: "failed" }, metrics: [selected] });
  expect(result.cases[0]).toMatchObject({ before: 19, after: 14, changed: true, status: "failed", kind: "unexpected" });
  expect(result.metrics[0]).toMatchObject({ before: 19, after: 14, guard: { status: "failed" } });
  expect(result.metrics[0].guard.reasons.join(" ")).toContain("Expected 19. Got 14.");
});

const arrayCases = values => values.map((expected, i) => ({ id: `query-${i}`, label: `Query ${i}`, input: { index: i }, expected, actual: expected }));

function arrayGuard(before, after, extra = {}) {
  const cases = arrayCases(before);
  const conditions = [{ metric: metric.name, cases: cases.map(item => item.id) }];
  const results = cases.map((item, i) => ({ ...item, actual: after[i] }));
  const check = board(trial({ cases }), trial({ cases: results, conditions }), extra);
  return compareEvidence({ record: { checks: [check] }, metrics: [metric] }).metrics[0].guard;
}

test("a guard counts the declared outputs for each input independently of the lookup count", () => {
  const all = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  const original = [all, [1, 5, 8], [3, 7], [4, 9], [2, 10]];
  expect(arrayGuard(original, original).summary).toBe("All 19 items stayed in the same order across 5 cases.");
  const guard = arrayGuard(original, [all, [1], [3], [4], [2]], { status: "failed" });
  expect(guard.summary).toBe("The 5 cases returned 14 of the original 19 items. 5 items are missing.");
  expect(guard.status).toBe("failed");
});

test("an unrelated failed condition does not imply that matching outputs changed", () => {
  const cases = arrayCases([[1], [2]]);
  const conditions = [{ metric: metric.name, cases: cases.map(item => item.id), checks: ["filter"] }];
  const check = board(trial({ cases }), trial({ cases, conditions }));
  const record = { checks: [check, { name: "filter", status: "failed", context }] };
  const { guard } = compareEvidence({ record, metrics: [metric] }).metrics[0];
  expect(guard.status).toBe("failed");
  expect(guard.summary).toBeUndefined();
});

test("a shorter output must be a multiset subset within each case to prove a loss", () => {
  const original = [[{ a: 1, b: 2 }, "x", "x"], ["y"]];
  expect(arrayGuard(original, [[{ b: 2, a: 1 }, "x"], ["y"]]).summary).toBe("The 2 cases returned 3 of the original 4 items. 1 item is missing.");
  expect(arrayGuard(original, [["x", "x", "x"], []]).summary).toBeUndefined();
  expect(arrayGuard(original, [["x", "y"], []]).summary).toBeUndefined();
  expect(arrayGuard([[1, 2], [3]], [[2, 1], [3]]).summary).toBeUndefined();
});

test("output summaries need one trial with matching inputs and correct recorded baselines", () => {
  const values = [[1], [2]];
  const cases = arrayCases(values);
  const summary = baseline => arrayGuard(values, values, { baseline: [trial({ cases: baseline })] }).summary;
  expect(summary(cases)).toBe("All 2 items stayed in the same order across 2 cases.");
  expect(summary(cases.slice(1))).toBeUndefined();
  expect(summary([{ ...cases[0], input: { index: 3 } }, cases[1]])).toBeUndefined();
  expect(summary([{ ...cases[0], actual: [1, 3] }, cases[1]])).toBeUndefined();
  const conditions = [{ metric: metric.name, cases: cases.map(item => item.id) }];
  const attempts = [trial({ cases, conditions }), trial({ cases, conditions }, { index: 2 })];
  expect(arrayGuard(values, values, { baseline: attempts, trials: attempts }).summary).toBeUndefined();
});

test("guard reasons lead with specific losses and report each failure once", () => {
  const observation = { id: "driver.board.1.case.rows", idSource: "case", check: "board", observed: rows.label, status: "failed" };
  const step = { id: "show", action: "Enter a query.", status: "failed", expected: "19 visible", actual: "14 visible" };
  const after = trial({ cases: [{ ...rows, actual: 14 }], steps: [step], conditions: [{ ...condition, checks: ["board"] }] },
    { status: "failed", observations: [observation] });
  const check = board(trial({ cases: [rows] }), after, { status: "failed" });
  const record = { checks: [check], observations: [observation, { check: "board", status: "failed", observed: step.actual }] };
  const { guard } = compareEvidence({ record, metrics: [metric] }).metrics[0];
  expect(guard.reasons).toEqual(["board: Matching departures failed. Expected 19. Got 14.", "board: 14 visible", "Check board failed."]);
});

test("missing conditions, a failed observation and an unselected row comparison limit older reports", () => {
  const observation = { id: "driver.board.1.results", kind: "assertion", status: "passed", observed: "19 departures." };
  const sample = value => trial(undefined, { measurements: [{ name: metric.name, unit: metric.unit, value }], observations: [observation] });
  const check = board(sample(19), sample(14));
  const record = { checks: [check], status: "passed", coverage: [{ id: "results", status: "verified", checks: ["board"] }] };
  const selected = { ...metric, after: 14, samples: [14] };
  const { guard } = compareEvidence({ record, metrics: [selected] }).metrics[0];
  expect(guard.status).toBe("inconclusive");
  expect(guard.reasons.join(" ")).toContain("No correctness condition");

  const metrics = [{ ...selected, requires: ["results"] }];
  expect(compareEvidence({ record, metrics }).metrics[0].guard.status).toBe("passed");
  const withoutOutput = { ...check, baseline: [{ ...sample(19), observations: [] }] };
  expect(compareEvidence({ record: { ...record, checks: [withoutOutput] }, metrics }).metrics[0].guard.status).toBe("inconclusive");
  const visual = { name: "visual", status: "passed", comparison: { measurements: [
    { name: "visible-rows", unit: "rows", baseline: 13, candidate: 11, status: "passed" },
  ] } };
  const limited = compareEvidence({ record: { ...record, checks: [check, visual] }, metrics });
  expect(limited.metrics).toHaveLength(1);
  expect(limited.metrics[0].guard.status).toBe("inconclusive");
  expect(limited.metrics[0].guard.reasons.join(" ")).toContain("visual: visible-rows: 13 → 11 rows");
  const observations = [{ id: "filter", status: "failed", observed: "Missing departures." }];
  const warned = compareEvidence({ record: { ...record, observations }, metrics });
  expect(warned.metrics[0].guard.status).toBe("inconclusive");
  expect(warned.metrics[0].guard.reasons.join(" ")).toContain("Missing departures.");
});

test("raw measurements can show lost rows only for the same workload and unit", () => {
  const sample = (value, workload = context, unit = "rows") => trial(undefined, { context: workload,
    measurements: [{ name: "results", unit, value }, { name: metric.name, unit: metric.unit, value }] });
  const compare = before => compareEvidence({ record: { checks: [board(before, sample(14))] },
    metrics: [{ ...metric, after: 14, samples: [14] }] }).metrics[0].guard.reasons.join(" ");
  expect(compare(sample(19))).toContain("19 → 14 rows");
  expect(compare(sample(19, { searches: 7 }))).not.toContain("19 → 14 rows");
  expect(compare(sample(19, context, "pages"))).not.toContain("19 → 14 rows");
});

test("guards use the measured workload, all repeats, linked checks and the current assessment", () => {
  const sample = (value, facts, extra) => trial(facts, { measurements: [{ name: metric.name, unit: metric.unit, value }], ...extra });
  const first = sample(5, { cases: [rows], conditions: [{ ...condition, checks: ["filter"] }] });
  const second = { index: 2, context: { searches: 2 } };
  const other = sample(2, { conditions: [{ metric: condition.metric, checks: ["unrelated"] }] }, second);
  const check = { name: "board", status: "passed", trials: [first, other], baseline: [sample(19, { cases: [rows] }), sample(7, {}, second)] };
  const filter = { name: "filter", status: "passed", context };
  const record = { checks: [check, filter], coverage: [{ id: "search", status: "verified" }] };
  const metrics = [{ ...metric, requires: ["search"] }];
  const guard = (source, publication) => compareEvidence({ record: source, publication, metrics }).metrics[0].guard;
  expect(guard(record).status).toBe("passed");
  const candidateOnly = { ...check, baseline: [] };
  expect(guard({ ...record, checks: [candidateOnly, filter] }).status).toBe("inconclusive");
  const missing = { ...check, trials: [first, sample(5, {}, { index: 2 })],
    baseline: [check.baseline[0], sample(19, { cases: [rows] }, { index: 2 })] };
  expect(guard({ ...record, checks: [missing, filter] }).status).toBe("inconclusive");
  expect(guard({ ...record, checks: [check, { ...filter, context: { searches: 2 } }] }).status).toBe("inconclusive");
  expect(guard({ ...record, checks: [check, { ...filter, context: { fixture: "other" } }] }).status).toBe("inconclusive");
  expect(guard({ ...record, checks: [check, { ...filter, status: "failed" }] }).status).toBe("failed");
  expect(guard(record, { assessment: { coverage: [{ id: "search", status: "unverified" }] } }).status).toBe("inconclusive");
  expect(guard(record, { assessment: { problems: ["The retained evidence changed."] } }).status).toBe("inconclusive");
  expect(guard(record, { sourceMatches: false }).status).toBe("inconclusive");
});

test("case identity includes trial, context, deep input and expectation; null is an actual result", () => {
  const item = { ...rows, input: { query: ["Harbour"], count: 1 }, expected: null, actual: null };
  const before = trial({ cases: [item] });
  const after = trial({ cases: [{ ...item, input: { count: 1, query: ["Harbour"] } }] });
  const compare = candidate => compareEvidence({ record: { checks: [board(before, candidate)] } }).cases;
  expect(compare(after)[0]).toMatchObject({ before: null, after: null, kind: "preserved" });
  const { actual, ...untested } = item;
  const [missing] = compare(trial({ cases: [untested] }));
  expect(missing).toMatchObject({ before: null, kind: "untested", changed: null, status: "inconclusive" });
  expect(Object.hasOwn(missing, "after")).toBe(false);
  for (const [candidate, reason] of [
    [{ ...after, context: { searches: 1 } }, "context"],
    [trial({ cases: [{ ...item, input: { query: ["AP"], count: 1 } }] }), "input"],
    [trial({ cases: [{ ...item, expected: false, actual: false }] }), "expected"],
  ]) {
    const cases = compare(candidate);
    expect(cases).toHaveLength(2);
    expect(cases.every(row => row.changed === null && row.reason.includes(reason))).toBe(true);
    expect(cases.some(row => "before" in row && "after" in row)).toBe(false);
  }
  expect(compare({ ...after, index: 2 }).map(row => [row.trial, "before" in row, "after" in row]))
    .toEqual([[2, false, true], [1, true, false]]);
});

test("a regression needs the same failed case or an explicit assertion on the same workload", () => {
  const before = trial({ cases: [{ ...rows, actual: 14 }] }, { status: "failed" });
  const after = trial({ cases: [rows] });
  expect(regression(before, after)).toMatchObject({ kind: "fixed", cases: ["rows"], before: "failed", after: "passed" });
  expect(regression(after, after).kind).toBe("unconfirmed");
  expect(regression(before, before).kind).toBe("failed");
  expect(regression(before, { ...after, context: { searches: 2 } }).kind).toBe("unconfirmed");
  expect(regression({ ...before, context: {} }, { ...after, context: {} }).kind).toBe("unconfirmed");
  expect(regression(before, trial({ cases: [{ ...rows, expected: 14, actual: 14 }] })).kind).toBe("unconfirmed");
  expect(regression(trial(undefined, { status: "failed", exitCode: 1 }), after).kind).toBe("unconfirmed");
  const assertion = (name, status, idSource) => trial(undefined, { status, observations: [{ id: `driver.board.1.${name}`, idSource, kind: "assertion", status }] });
  expect(regression(assertion("rows", "failed"), assertion("rows", "passed")).kind).toBe("fixed");
  expect(regression(assertion("rows", "failed"), assertion("other", "passed")).kind).toBe("unconfirmed");
  expect(regression(assertion("1", "failed"), assertion("1", "passed")).kind).toBe("unconfirmed");
  expect(regression(assertion("1", "failed", "position"), assertion("1", "passed", "position")).kind).toBe("unconfirmed");
  expect(regression(assertion("1", "failed", "driver"), assertion("1", "passed", "driver")).kind).toBe("fixed");
  expect(regression(assertion("case.rows", "failed", "driver"), assertion("case.rows", "passed", "case")).kind).toBe("unconfirmed");
});

const search = { id: "search", action: "Search departures", request: "GET /board?q=Harbour", expected: "3 rows", actual: "3 rows", status: "passed" };
const failedSearch = { ...search, actual: "1 row", status: "failed" };

test("the same failed step can establish a fix without a case or observation", () => {
  const before = trial({ steps: [failedSearch] }, { status: "failed" });
  expect(regression(before, trial({ steps: [search] })).kind).toBe("fixed");
  const differentRequest = { ...search, request: "GET /board?q=City" };
  expect(regression(before, trial({ steps: [differentRequest] })).kind).toBe("unconfirmed");
});

test("a fix must account for every failed case, step and named assertion together", () => {
  const order = { id: "driver.board.1.order", kind: "assertion", status: "passed", observed: "Departures are in time order." };
  const before = trial({ cases: [{ ...rows, actual: 14 }], steps: [failedSearch] },
    { status: "failed", observations: [{ ...order, status: "failed", observed: "Departures are out of order." }] });
  const after = trial({ cases: [rows], steps: [search] }, { observations: [order] });
  expect(regression(before, after).kind).toBe("fixed");
  expect(regression(before, { ...after, observations: [] }).kind).toBe("unconfirmed");
  expect(regression(before, { ...after, facts: { cases: [rows] } }).kind).toBe("unconfirmed");
  expect(regression(before, { ...after, facts: { steps: [search] } }).kind).toBe("unconfirmed");
});

test("journeys preserve both execution orders and the source of each event and finding", () => {
  const step = id => ({ id, action: id, expected: "OK", actual: "OK", status: "passed" });
  const left = ["open", "search", "select"].map(step);
  const right = ["open", "filter", "select"].map(step);
  const mutation = { id: "drop", path: "board.js", title: "Drop a row", results: [{ test: "filter", status: "missed" }] };
  const signal = { kind: "api", status: "passed", subject: "GET /board", summary: "OK" };
  const driver = { at: "2026-12-18T10:05:00Z", kind: "retry", summary: "Retry search." };
  const author = { at: "2026-12-18T10:00:00Z", kind: "decision", by: "human", summary: "Keep each departure." };
  const before = trial({ steps: left, signals: [signal] });
  const after = trial({ steps: right, events: [driver], mutations: [mutation], signals: [signal] });
  const repeated = board(before, after, { trials: [after, trial({ events: [driver] }, { index: 2 })] });
  const result = compareEvidence({ record: { checks: [repeated] }, brief: { milestones: [author] } });
  const [{ steps }] = result.journeys;
  expect(steps.map(row => row.before).filter(Boolean)).toEqual(left);
  expect(steps.map(row => row.after).filter(Boolean)).toEqual(right);
  expect(steps.filter(row => row.before && row.after).map(row => row.id)).toEqual(["open", "select"]);
  expect(result.events).toEqual([{ ...author, source: "author" }, { ...driver, source: "driver", check: "board" }]);
  expect(result.mutations).toEqual([{ ...mutation, check: "board", trial: 1 }]);
  expect(result.signals).toEqual([{ ...signal, check: "board", trial: 1 }]);
  const check = board(before, { ...after, context: { searches: 2 } });
  expect(compareEvidence({ record: { checks: [check] } }).journeys[0].steps.every(row => !row.before || !row.after)).toBe(true);
});

test("a later pass retains all earlier attempts, even without Facts", () => {
  const attempts = ["failed", "inconclusive", "passed"];
  const check = { name: "search", status: "failed", trials: attempts.map(status => ({ status })) };
  expect(compareEvidence({ record: { checks: [check] } })).toEqual({ cases: [], journeys: [], mutations: [], signals: [],
    events: [], metrics: [], regressions: [], reliability: [{ check: "search", attempts, intermittent: true }] });
});
