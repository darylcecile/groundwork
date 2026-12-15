import { expect, test } from "bun:test";
import { renderMetricsHTML, renderReportHTML, renderVisualHTML, renderWalkthrough } from "../lib/artifact-views.mjs";
import { assess } from "../lib/model.mjs";
import { makeRecord, parseRecord } from "../lib/report.mjs";

test("the published assessment and original run survive one HTML report", () => {
  const run = { kind: "local", id: "run-2", startedAt: "2026-12-10T09:00:00Z", finishedAt: "2026-12-10T09:01:00Z",
    source: { revision: "abc", fingerprint: "a".repeat(64), dirty: true } };
  const check = { name: "search", expect: "Find a result", status: "passed", command: "echo '<!-- groundwork-record:v1\n-->'",
    log: "search/output.log", artifacts: [], durationMs: 5, exitCode: 0,
    receipt: { disposition: "reused", run: "run-1", reason: "The inputs match." } };
  const record = makeRecord({ run, assessment: assess({ checks: [check] }) });
  const publication = { status: "inconclusive", sourceMatches: false, assessment: { problems: ["Source changed since this run."] } };
  const html = renderReportHTML(record, { publication });

  expect(parseRecord(html)).toEqual({ record, publication });
  expect(html).toMatch(/Publication.*>inconclusive<.*Recorded run: passed/);
  expect(html).toContain("Reused from run-1");
  expect(html).toContain("Source changed since this run.");
  const linked = renderReportHTML(record, { publication, links: { run: "https://example.org/run", evidence: "" } });
  expect(linked).toContain('href="https://example.org/run"');
  expect(linked).not.toContain("Retained evidence");
  expect(() => renderReportHTML(record, { publication, links: { evidence: "http://example.org" } })).toThrow("HTTPS");
});

test("each comparison has its own labelled slider and escaped screenshot text", () => {
  const before = { src: "https://example.org/before.png", alt: 'List with "open" items' };
  const after = { src: "https://example.org/after.png", alt: "List with <all> items" };
  const comparisons = ["Desktop", "Mobile"].map(title => ({ id: title, title, summary: "Show all items.", before, after }));
  const html = renderVisualHTML({ title: "List", runId: "run-1", comparisons });

  expect(html.match(/<input type="range"[^>]*aria-label="[^"]+"[^>]*oninput="[^"]+"/g)).toHaveLength(2);
  expect(html.match(/<img src="https:\/\/example\.org\/after\.png"[^>]*onload="[^"]*interactive[^"]*"/g)).toHaveLength(2);
  expect(html).toContain('alt="List with &quot;open&quot; items"');
  expect(html).toContain('alt="List with &lt;all&gt; items"');
});

test("a visual without a before image shows one labelled current image beside paired comparisons", () => {
  const before = { src: "https://example.org/before.png", alt: "Old list" };
  const after = { src: "https://example.org/after.png", alt: "New list" };
  const html = renderVisualHTML({ title: "List", runId: "run-1", comparisons: [
    { id: "new", title: "New screen", summary: "Added.", after },
    { id: "changed", title: "Changed screen", summary: "Updated.", before, after }] });

  const [current, paired] = html.split('id="changed"');
  expect(current).toMatch(/<div class="pair current"><b>Current<\/b><img src="https:\/\/example\.org\/after\.png" alt="New list"><\/div><\/figure>/);
  expect(paired.match(/<input type="range"/g)).toHaveLength(1);
});

test("signed changes use the measured unit and distinguish zero, equal and missing baselines", () => {
  const html = renderMetricsHTML({ title: "Layout", runId: "run-1", metrics: [
    { name: "Offset", unit: "px", before: 0, after: -2.25 },
    { name: "Shift", unit: "px", before: -4, after: 2 },
    { name: "Rows", unit: "rows", before: 0, after: 0 },
    { name: "Paint", unit: "ms", after: 17.54, samples: [17.54] },
  ] });

  expect(html).toContain("Change: -2.25 px");
  expect(html).toContain("Change: +6 px");
  expect(html).toContain("No change");
  expect(html).toMatch(/No baseline[\s\S]*17\.54 ms/);
});

test("walkthrough links preserve literal labels and URL delimiters", () => {
  const markdown = renderWalkthrough({ title: "List", chapters: [{ title: "Filters", summary: "Select [all].",
    files: [{ path: "ui/[id].ts", url: "https://example.org/files#diff-123" }],
    screenshots: [{ alt: "All items", url: "https://example.org/list (all).png" }] }] });

  expect(markdown).toContain("## 1. Filters");
  expect(markdown).toContain("[ui/\\[id\\].ts](https://example.org/files#diff-123)");
  expect(markdown).toContain("![All items](https://example.org/list%20%28all%29.png)");
});
