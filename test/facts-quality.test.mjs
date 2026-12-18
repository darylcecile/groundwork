import { expect, test } from "bun:test";
import { reviewProof } from "../lib/facts-quality.mjs";

const tests = ["discount applies at £60", "no discount below £50", "voucher applies once", "basket total rounds to pence"];
const all = status => tests.map(name => ({ test: name, status }));
const fault = (id, title, extra = {}) => ({ id, title, path: "src/price.mjs", check: "pricing", trial: 1, results: all("missed"), ...extra });
const row = (html, title) => {
  const item = html.split('<li class="fq-fault"').find(part => part.includes(`<b>${title}</b>`));
  return item.slice(0, item.indexOf("</details></li>"));
};
const visible = html => html.replace(/<style>[\s\S]*?<\/style>/, "");

test("the double discount survives all four tests and shows the missing case", () => {
  const missingCase = "Start at £55. Subtract £5 once. The eligible amount is £50, exactly at the threshold. The fault gives £45.";
  const html = reviewProof({ evidence: { mutations: [
    fault("m1", "Skip the threshold check", { results: [
      { test: tests[0], status: "missed" },
      { test: tests[1], status: "detected", evidence: "mutants/m1/below.log", diagnostic: "Expected total < 50. Received 55." },
      ...all("uncovered").slice(2),
    ] }),
    fault("m2", "Apply the discount twice", { missingCase }),
  ] } });

  const survived = row(html, "Apply the discount twice");
  expect(survived).toContain('data-outcome="survived"');
  expect(survived).toContain("<details open>");
  expect(survived).toContain("4 tests passed with this fault");
  expect(survived).toContain(missingCase);
  expect(survived.match(/class="fq-cell" data-d="missed"/g)).toHaveLength(4);

  const detected = row(html, "Skip the threshold check");
  expect(detected).toContain('data-outcome="detected"');
  expect(detected).not.toContain("<details open>");
  expect(detected).toContain("mutants/m1/below.log");
  expect(detected).toContain("Expected total &lt; 50. Received 55.");
  expect(html.indexOf("Apply the discount twice")).toBeLessThan(html.indexOf("Skip the threshold check"));
  expect(visible(html)).not.toMatch(/score|%/i);
});

test("equivalent, uncovered, invalid and unrun faults stay distinct from a surviving fault", () => {
  const html = reviewProof({ evidence: { mutations: [
    fault("e1", "Round the total before the discount", { equivalent: true }),
    fault("e2", "Swap two equal limits", { equivalent: true, results: [{ test: tests[0], status: "detected" }, { test: tests[1], status: "missed" }] }),
    fault("u1", "Change the currency label", { results: all("uncovered") }),
    fault("i1", "Remove the price import", { results: [{ test: tests[0], status: "error", evidence: "mutants/i1/error.log" }, { test: tests[1], status: "uncovered" }] }),
    fault("n1", "Raise the voucher limit", { results: all("not-run") }),
    fault("p1", "Drop the pence", { results: [...all("missed").slice(0, 2), { test: tests[2], status: "error" }, { test: tests[3], status: "not-run" }] }),
    fault("p2", "Skip the voucher", { equivalent: true, results: [{ test: tests[0], status: "missed" }, { test: tests[1], status: "error" }] }),
    fault("p3", "Negate the limit", { equivalent: true, results: [{ test: tests[0], status: "error" }] }),
    fault("d1", "Clamp the total", { results: [{ test: tests[0], status: "detected" }, { test: tests[1], status: "not-run" }] }),
  ] } });

  expect(row(html, "Round the total before the discount")).toContain('data-outcome="equivalent"');
  expect(row(html, "Swap two equal limits")).toContain('data-outcome="detected"');
  expect(row(html, "Change the currency label")).toContain('data-outcome="uncovered"');
  expect(row(html, "Remove the price import")).toContain('data-outcome="invalid"');
  expect(row(html, "Remove the price import")).toContain("mutants/i1/error.log");
  expect(row(html, "Raise the voucher limit")).toContain('data-outcome="not-run"');
  expect(row(html, "Drop the pence")).toContain('data-outcome="incomplete"');
  expect(row(html, "Drop the pence")).toContain("2 tests without a valid result");
  expect(row(html, "Skip the voucher")).toContain('data-outcome="incomplete"');
  expect(row(html, "Negate the limit")).toContain('data-outcome="invalid"');
  expect(row(html, "Clamp the total")).toContain('data-outcome="detected"');
  expect(row(html, "Clamp the total")).toContain("3 tests without a valid result");
  expect(html).not.toContain('data-outcome="survived"');
  expect(html).toContain("<b>1</b> possibly equivalent");
});

test("each test in the key selects its column with a native radio input and can be reset", () => {
  const html = reviewProof({ evidence: { mutations: [fault("m1", "Apply the discount twice")] } });
  expect(html).toContain('<input type="radio" name="fq-t0" id="fq-t0-0" value="0" checked>All tests');
  expect(html).toContain('<legend>Select a test</legend>');
  expect(html).toContain('<label class="fq-cell fq-num" for="fq-t0-3" data-col="3">3</label>');
  expect(html.match(/class="fq-cell" data-d="missed" data-col="2"/g)).toHaveLength(1);
  expect(html).toContain('.fq-box:has(.fq-testkey [value="4"]:checked) [data-col="4"]');

  const many = Array.from({ length: 12 }, (_, index) => ({ test: `case ${index + 1}`, status: "missed" }));
  const wide = reviewProof({ evidence: { mutations: [fault("w1", "Wide fault", { results: many })] } });
  expect(wide).toContain('<details class="fq-more-tests">');
  expect(wide).toContain('id="fq-t0-12"');
  expect(wide).not.toContain('class="fq-cell fq-num"');
});

test("regression proof keeps preserved checks apart, and rule changes keep the old expectation and every attempt", () => {
  const html = reviewProof({
    evidence: {
      regressions: [
        { check: "totals", kind: "preserved", reason: "Both revisions passed. The baseline did not reproduce the failure.", before: "passed", after: "passed" },
        { check: "discount", kind: "fixed", reason: "The same assertion failed on the baseline and passed on the candidate.", before: "failed", after: "passed", cases: ["at-threshold"] },
        { check: "voucher", kind: "unconfirmed", reason: "The workload context changed.", before: "failed", after: "passed" },
      ],
      reliability: [
        { check: "checkout", attempts: ["failed", "passed", "passed"], intermittent: true },
        { check: "search", attempts: ["passed", "passed"], intermittent: false },
      ],
    },
    impact: { omitted: ["visual"], integrity: [{ path: "test/price.test.mjs", kind: "assertion", certainty: "review",
      summary: "The patch removes an assertion. Check for equivalent coverage.", before: "expect(total(55)).toBe(50)" }] },
  });

  const fix = html.slice(html.indexOf('id="fq-h-fix"'), html.indexOf('id="fq-h-rules"'));
  expect(fix.indexOf("<code>voucher</code>")).toBeLessThan(fix.indexOf("<code>discount</code>"));
  expect(fix.indexOf("<code>discount</code>")).toBeLessThan(fix.indexOf("Preserved:"));
  expect(fix.indexOf("Preserved:")).toBeLessThan(fix.indexOf("<code>totals</code>"));
  expect(fix).toContain("The workload context changed.");
  expect(fix).not.toContain("The same assertion failed on the baseline");
  expect(html).toContain("<pre>expect(total(55)).toBe(50)</pre>");
  expect(html).toContain("does not identify who made these edits");
  expect(html).toContain("<code>visual</code>");
  expect(html.match(/title="Attempt \d: \w+"/g)).toEqual(['title="Attempt 1: failed"', 'title="Attempt 2: passed"', 'title="Attempt 3: passed"']);
  expect(html).not.toContain("<code>search</code>");
});

test("a sparse run adds only a closed reproducibility record that separates reused and agent evidence", () => {
  expect(reviewProof({})).toBe("");
  const record = {
    run: { id: "r2", kind: "local", startedAt: "2026-12-18T10:00:00Z", finishedAt: "2026-12-18T10:00:42Z", runner: { runtime: "bun" },
      source: { revision: "1e2a46c9f0b7", fingerprint: "a".repeat(64), dirty: true }, context: { fixture: "basket-55", runnerPlatform: "darwin" } },
    checks: [{ name: "unit", exitCode: 0, baseline: [{ status: "failed", source: { revision: "9f".repeat(20) } }] }, { name: "visual", receipt: { disposition: "reused", reason: "Inputs match.", run: "r1" } },
      { name: "lint", exitCode: null }],
    observations: [{ id: "agent.review.1", producer: "agent", status: "passed" }],
  };
  const html = reviewProof({ record, evidence: { mutations: [], regressions: [], reliability: [] }, impact: { integrity: [], omitted: [] } });

  expect(html.match(/<section/g)).toHaveLength(1);
  expect(html).toContain('<details class="fq-repro">');
  expect(html).toContain("1 reused result · 1 check without an execution record · 1 agent observation · Uncommitted changes");
  expect(html).toContain("<dt>Ran in this run</dt><dd><code>unit</code></dd>");
  expect(html).toContain(`<dt>Baseline</dt><dd><code>unit</code>: <code title="${"9f".repeat(20)}">`);
  expect(html).toContain("basket-55");
  expect(html).not.toContain("runnerPlatform");
  expect(html).toContain("<dt>Reused</dt><dd><code>visual</code> from run <code>r1</code></dd>");
  expect(html).toContain("Project checks: 3. Agent observations: 1.");
  expect(html).not.toMatch(/independent/i);
});
