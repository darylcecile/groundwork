import { expect, test } from "bun:test";
import { renderMeasurements, renderTrace } from "../lib/facts-chapters.mjs";
import { assess } from "../lib/model.mjs";
import { makeRecord } from "../lib/report.mjs";

const run = { kind: "local", id: "20261218_100004_5c1e2a90", startedAt: "2026-12-18T10:00:04Z", finishedAt: "2026-12-18T10:03:41Z",
  source: { revision: "a14bf935".repeat(5), fingerprint: "b".repeat(64), dirty: false } };
const check = (name, status, extra = {}) => ({ name, status, expect: `${name} works`, command: `bun run ${name}`, log: `${name}.log`,
  artifacts: [], durationMs: 900, exitCode: status === "passed" ? 0 : 1, ...extra });
const trial = (index, status) => ({ phase: "candidate", index, status, problems: [], observations: [], metrics: [], artifacts: [] });
const text = html => html.replace(/<style>[\s\S]*?<\/style>/, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

const record = makeRecord({ run, assessment: assess({ plan: null, checks: [
  check("retry", "failed", { reason: "Batch 1 was sent again.", trials: [1, 2, 3].map(index => trial(index, index === 2 ? "failed" : "passed")) }),
  check("batch-size", "passed", { receipt: { disposition: "reused", reason: "Matching receipt.", run: "20261217_162011_77ab01c2", recordedAt: "2026-12-17T16:21:40Z" } }),
  check("track-order", "passed"),
] }) });

const events = [
  { at: "2026-12-18T11:15:00Z", kind: "approval", summary: "Merge after the retry fix.", by: "human", source: "author" },
  { at: "2026-12-18T10:02:05Z", kind: "retry", summary: "Batch 2 timed out.", by: "driver", source: "driver", check: "retry", trial: 2 },
  { at: "2026-12-17T15:02:00Z", kind: "decision", summary: "Load tracks in batches of 50.", by: "human", source: "author", requirement: "batch-size" },
  { at: "2026-12-18T09:20:00Z", kind: "approval", summary: "The plan is ready.", by: "agent", source: "author" },
  { at: "2026-12-18T09:30:00Z", kind: "review", summary: "No actor is named.", source: "author" },
];

test("the timeline orders reported events around the recorded run and names a human approval only when recorded", () => {
  const html = renderTrace({ record, title: "Batches", trace: [], evidence: { events } });
  const page = text(html);
  const order = ["Load tracks in batches of 50.", "The plan is ready.", "No actor is named.", "Local verification run", "Batch 2 timed out.", "Merge after the retry fix."];
  const positions = order.map(summary => page.indexOf(summary));
  expect(positions.every(position => position >= 0)).toBe(true);
  expect(positions).toEqual([...positions].sort((a, b) => a - b));

  expect(page.match(/Human approval/g)).toHaveLength(1);
  expect(page).toContain("Approval The plan is ready. Author brief · Actor: agent");
  expect(page).toContain("Review No actor is named. Author brief · No actor recorded");
  expect(page).toContain("Groundwork does not confirm them or their actors.");

  const outcome = html.match(/<li id="(outcome-\d+)">[^]*?<code>retry<\/code>/)[1];
  expect(html).toContain(`Driver result for <a href="#${outcome}"><code>retry</code></a>, trial 2`);
  expect(page).toContain("1 of 3 attempts did not pass");
  expect(page).toContain("Result reused from run 20261217_162011_77ab01c2 , recorded 17 Dec 16:21");
  expect(page).toContain("1 other check passed with no failed attempts.");
  expect(page).not.toContain("tool call");
});

test("tool activity alone keeps the tool view, and events add the timeline before it", () => {
  const trace = [{ label: "Shell", phase: "implementation", harness: "opencode", status: "failed", durationMs: 225 }];
  const tools = renderTrace({ record, title: "Batches", trace });
  expect(tools).not.toContain("Decisions and interventions");
  expect(text(tools)).toMatch(/1 tool call .*Shell .*Failed/);

  const both = text(renderTrace({ record, title: "Batches", trace, evidence: { events } }));
  expect(both.indexOf("Decisions and interventions")).toBeLessThan(both.indexOf("Tool calls"));
  expect(both).toMatch(/1 tool call .*Shell .*Failed/);
});

test("a changed result withholds the better verdict, shows one line of evidence in the row and keeps the other reasons on demand", () => {
  const reasons = ["Check filter failed.", "Requirement search-keeps-matches failed.",
    ...Array.from({ length: 15 }, (_, index) => `lookups: case ${index + 1} failed. Expected 2 rows. Got 1.`), "The measurement check did not pass."];
  const lookups = { check: "lookup-cost", name: "lookups", label: "Lookups", unit: "lookups", direction: "lower", before: 19, after: 14,
    guard: { status: "failed", summary: "The 5 cases returned 14 of 19 items. 5 items are missing.", reasons, links: ["visible-rows"] }, context: { playlist: "200 tracks" } };
  const html = renderMeasurements({ title: "Lookups", metrics: [lookups] });
  const summary = text(html.match(/<summary>([^]*?)<\/summary>/)[1]);
  expect(summary).toContain("Lookups Result changed");
  expect(summary).toContain("19 lookups");
  expect(summary).toContain("−5 lookups");
  expect(summary).toContain("The 5 cases returned 14 of 19 items. 5 items are missing.");
  expect(summary).toContain("18 more reasons in details");
  expect(summary).not.toContain("case 1 failed");
  expect(text(html.match(/<div class="mbody">([^]*?)<\/details>/)[1])).toContain("lookups: case 15 failed. Expected 2 rows. Got 1.");
  expect(html).toContain('data-verdict="withheld"');
  expect(html).not.toContain('class="guards"');
  expect(text(html)).not.toContain("Lower is better");
  expect(text(html)).toContain("No row measures time, so the values do not show speed.");

  const linkedOnly = text(renderMeasurements({ title: "Lookups", metrics: [{ ...lookups, guard: { status: "failed", reasons, links: [] } }] }));
  expect(linkedOnly).toContain("Result check failed");
  expect(linkedOnly).not.toContain("Result changed");
  expect(linkedOnly).toContain("lookups: case 1 failed. Expected 2 rows. Got 1. 17 more reasons in details");

  const confirmed = renderMeasurements({ title: "Lookups", metrics: [{ ...lookups, after: 5,
    guard: { status: "passed", summary: "All 19 items stayed in the same order across 5 cases.", reasons: [], links: [] } }] });
  expect(confirmed).toContain('data-verdict="better"');
  const confirmedRow = text(confirmed.match(/<summary>([^]*?)<\/summary>/)[1]);
  expect(confirmedRow).toContain("Same result");
  expect(confirmedRow).toContain("All 19 items stayed in the same order across 5 cases.");
  expect(text(confirmed)).toContain("Lower is better.");
  expect(confirmed).not.toContain('class="guards"');

  const unguarded = renderMeasurements({ title: "Load", metrics: [{ ...lookups, label: "Load time", unit: "ms", guard: undefined }] });
  expect(unguarded).toContain('data-verdict="withheld"');
  expect(text(unguarded)).toContain("No result check");
  expect(text(unguarded)).not.toContain("do not show speed");

  const two = text(renderMeasurements({ title: "Both", metrics: [lookups, { ...lookups, label: "Rows", guard: { status: "failed", reasons, links: [] } }] }));
  expect(two).toContain("Lookups : the measured operation returned a different result.");
  expect(two).toContain("Rows : the result check failed.");
});
