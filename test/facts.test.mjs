import { expect, test } from "bun:test";
import { factsPlan, renderFacts } from "../lib/facts.mjs";
import { assess } from "../lib/model.mjs";
import { makeRecord } from "../lib/report.mjs";

const run = { kind: "pr", id: "20261217_131203_6c854321", startedAt: "2026-12-17T13:12:03Z", finishedAt: "2026-12-17T13:13:40Z",
  source: { revision: "1e2a46c9f0b7d3a2c4e5f60718293a4b5c6d7e8f", fingerprint: "a".repeat(64), dirty: false } };
const check = (name, status, extra = {}) => ({ name, status, expect: `${name} behaves as specified`, command: `bun run test:${name}`,
  log: `${name}/output.log`, artifacts: [], durationMs: 1200, exitCode: status === "passed" ? 0 : 1, ...extra });

function record(checks, requirements = []) {
  const plan = requirements.length ? { goal: "Load playlists in batches and keep the track order.", requirements } : null;
  return makeRecord({ run, assessment: assess({ plan, checks }) });
}

test("a failed run names each failure once with its concrete reason", () => {
  const checks = [check("batch-size", "passed"), check("retry", "failed", { reason: "Second request was not sent after HTTP 503." })];
  const requirements = [
    { id: "retry", expect: "Retry a failed batch once", checks: ["retry"], behaviours: [] },
    { id: "offline", expect: "Show cached tracks when offline", checks: [], behaviours: [] },
  ];
  const { overview, artifacts } = renderFacts({ record: record(checks, requirements), links: {}, files: [], title: "Load playlist tracks in batches" });

  expect(artifacts).toEqual([]);
  expect(overview).toContain("Second request was not sent after HTTP 503.");
  expect(overview).toContain("Show cached tracks when offline");
  expect(overview).toContain("Load playlists in batches and keep the track order.");
  expect(overview).toContain("Verification failed");
  expect(overview.match(/<span class="claim-title">Retry a failed batch once/g)).toHaveLength(1);
});

test("larger evidence, files, traces and metrics get stably named views", () => {
  const checks = ["a", "b", "c", "d"].map(name => check(name, "passed"));
  const requirements = ["R1", "R2", "R3"].map(id => ({ id, expect: `${id} holds`, checks: ["a"], behaviours: [] }));
  const publication = { status: "inconclusive", headSha: "f".repeat(40), sourceMatches: false, assessment: { problems: ["Source changed after the run."] } };
  const facts = renderFacts({ record: record(checks, requirements), publication, links: {}, title: "Search", baseSha: "0".repeat(40),
    files: ["src/a.ts", "src/b.ts", "src/c.ts"].map(path => ({ path, status: "modified", additions: 2, deletions: 1 })),
    metrics: [{ name: "load-time", label: "Load time", unit: "ms", direction: "lower", before: 420, after: 310, samples: [305, 310, 318] }],
    trace: [{ label: "bun test", phase: "agent", status: "passed", durationMs: 2400 }], preview: true });

  expect(facts.artifacts.map(item => item.label)).toEqual(["Test proof", "Code tour", "Agent trace", "Measurements"]);
  expect(facts.artifacts.every(item => item.name === item.label)).toBe(true);
  expect(facts.overview).toContain('href="Code%20tour.html"');
  expect(facts.overview).toContain("Source changed after the run.");
  expect(facts.overview).toContain("does not match PR head");
});

test("factsPlan accepts the original render input", () => {
  const plan = factsPlan({ record: record([check("a", "passed")]), links: {}, files: [] });
  expect(plan.separateProof).toBe(false);
});

test("an earlier survival counts once, while errors and missing test results stay incomplete", () => {
  const saved = record([check("price", "passed")]);
  const fault = (id, t, u) => {
    const results = [{ test: "t", status: t }];
    if (u) results.push({ test: "u", status: u });
    return { id, title: id, path: "src/price.js", results };
  };
  saved.checks[0].trials = [
    trial({ mutations: [fault("double", "missed", "missed"), fault("round", "missed", "error")] }),
    trial({ mutations: [fault("double", "detected", "missed"), fault("round", "missed", "error"), fault("tax", "missed")] }, { index: 2 }),
  ];
  const { overview, artifacts } = renderFacts({ record: saved, links: {}, files: [] });
  expect(overview).toContain("Faults that the tests did not detect: 1 of 3");
  // A surviving fault weakens the pass but does not contradict it.
  expect(overview).toContain("Needs review");
  expect(overview).not.toContain("Evidence against this result");
  expect(artifacts.find(item => item.name === "Test proof").body.match(/data-outcome="incomplete"/g)).toHaveLength(3);
});

test("agent observations or stages without tool activity add no agent view", () => {
  const base = record([check("a", "passed")]);
  const facts = renderFacts({ record: { ...base, stages: [{ name: "agent", status: "passed", skipped: false }] }, links: {}, files: [], trace: [] });
  expect(facts.artifacts).toEqual([]);
});

test("a request and plan goal fold together, and a reached behaviour is not listed again as unmapped", () => {
  const run2 = { ...run, selection: { uncoveredBehaviours: ["invoice"] } };
  const saved = makeRecord({ run: run2, assessment: assess({ plan: { goal: "Keep the invoice total.", requirements: [{ id: "R1", expect: "Total", checks: ["a"], behaviours: [] }] },
    checks: [check("a", "passed")] }) });
  const impact = { nodes: [{ id: "invoice", direct: false, status: "unverified", description: "The invoice shows the delivery charge." }],
    outside: [], peers: [], unmapped: [], signals: [], integrity: [] };
  const brief = { summary: "Free delivery over £50.", intent: { request: "Give free delivery over £50.", constraints: ["Keep VAT."] } };
  const { overview } = renderFacts({ record: saved, impact, brief, links: {}, files: [] });

  expect(overview).toContain("Request and plan");
  expect(overview).toContain("Give free delivery over £50.");
  expect(overview).toContain("Keep the invoice total.");
  expect(overview).toContain("The invoice shows the delivery charge.");
  expect(overview).not.toContain("Behaviours without mapped checks: invoice");
});

test("a measurement row does not borrow another check's failure", () => {
  const saved = record([check("lookups", "failed"),
    check("mutation", "failed", { trials: [{ index: 1, status: "failed", observations: [{ name: "sample", status: "failed", observed: "Four tests missed the fault." }] }] })]);
  const metric = { check: "lookups", name: "price-lookups", label: "Price lookups", unit: "lookups", direction: "lower", before: 19, after: 14 };
  const { overview } = renderFacts({ record: saved, links: {}, files: [], metrics: [metric] });

  expect(overview).toContain("Price lookups: 19 → 14 lookups.");
  expect(overview).not.toContain("mutation: Four tests missed the fault.");
  expect(overview).toContain("Measurements shows all result check reasons.");
});

const context = { searches: 5 };
const rows = [
  ["search-all", "All departures", "", ["d01", "d02", "d03", "d04", "d05", "d06", "d07", "d08", "d09", "d10"]],
  ["search-harbour", "Harbour Point departures", "harbour", ["d01", "d05", "d08"]],
  ["search-north", "Northgate departures", "north", ["d03", "d07"]],
  ["search-ap", "Route AP departures", "ap", ["d04", "d09"]],
  ["search-campus", "Campus departures", "campus", ["d02", "d10"]],
].map(([id, label, query, expected]) => ({ id, label, input: { query }, expected, actual: expected }));
const trial = (facts, extra = {}) => ({ index: 1, status: "passed", context, facts, ...extra });
const rowsCondition = { metric: "route-lookups", cases: rows.map(row => row.id) };

function searches(status, cases, after) {
  const saved = record([check("lookups", status)]);
  saved.checks[0].baseline = [trial({ cases: rows, conditions: [rowsCondition] })];
  saved.checks[0].trials = [trial({ cases, conditions: [rowsCondition] }, { status })];
  const metric = { check: "lookups", name: "route-lookups", label: "Route lookups", unit: "lookups", direction: "lower",
    before: 19, after, baselineSamples: [19], samples: [after] };
  return renderFacts({ record: saved, links: {}, files: [], metrics: [metric] }).overview;
}

test("PR #2 and PR #3: fewer lookups count as a change only when the search keeps every row", () => {
  const kept = searches("passed", rows, 5);
  expect(kept).toContain("Route lookups: 19 → 5 lookups. Same result.");
  expect(kept).toContain("All 19 items stayed in the same order across 5 cases.");
  expect(kept).not.toContain("Evidence against this result");

  const firstMatches = rows.map(row => row.input.query ? { ...row, actual: row.expected.slice(0, 1) } : row);
  const lost = searches("failed", firstMatches, 14);
  const against = lost.indexOf("Evidence against this result");
  expect(against).toBeGreaterThan(-1);
  expect(lost.indexOf("Route lookups: 19 → 14 lookups. Result changed.")).toBeGreaterThan(against);
  expect(lost).toContain("returned 14 of the original 19");
  expect(lost).not.toContain("Confirmed changes");
});

test("review evidence adds stably named views, and a passed case without a baseline stays a gap", () => {
  const step = { id: "search", action: "Search for Harbour", expected: "3 rows", actual: "3 rows", status: "passed" };
  const fault = { id: "double", title: "Apply the discount twice", path: "src/price.js", missingCase: "£55 less £5 gives £50",
    results: [{ test: "discount", status: "missed" }] };
  const threshold = { id: "threshold", label: "Discount at the threshold", input: 55, expected: 50, actual: 50 };
  const saved = record([check("board", "passed"), check("price", "passed")]);
  saved.checks[0].baseline = [trial({ cases: rows, steps: [step] })];
  saved.checks[0].trials = [trial({ cases: rows, steps: [step] })];
  saved.checks[1].trials = [trial({ cases: [threshold], mutations: [fault] })];
  const earlier = { ...run, id: "20261216_101500_1a2b3c4d", source: { ...run.source, revision: "a".repeat(40) } };
  const previous = makeRecord({ run: earlier, assessment: assess({ checks: [check("board", "failed")] }) });
  const brief = { intent: { request: "Show every departure for each route.", constraints: ["Keep the time order."], paths: ["src/**"] },
    milestones: [{ at: "2026-12-17T13:00:00Z", kind: "decision", by: "human", summary: "Keep every departure." }] };
  const facts = renderFacts({ record: saved, links: {}, title: "Show every departure", brief, preview: true, previous,
    revision: { fromSha: earlier.source.revision, toSha: run.source.revision, reviewed: false },
    files: [{ path: "src/board.js", status: "modified" }, { path: "docs/board.md", status: "modified" }] });

  expect(facts.artifacts.map(item => item.name)).toEqual(["Behaviour", "Test proof", "Impact", "Agent trace", "Execution walkthrough", "Since review"]);
  expect(facts.artifacts.at(-1).label).toBe("Changes since the previous run");
  expect(facts.overview).toContain('href="Since%20review.html"');
  expect(facts.overview).toContain("Show every departure for each route.");
  expect(facts.overview).toContain("Faults that the tests did not detect: 1 of 1");
  expect(facts.overview).toContain("Apply the discount twice. Missing case: £55 less £5 gives £50");
  expect(facts.overview).toContain("Changes outside the requested paths");
  expect(facts.overview).toContain("No before and after comparison for 1 case");
  expect(facts.overview).toContain("No baseline result was recorded.");
});
