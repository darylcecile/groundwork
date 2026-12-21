import { expect, test } from "bun:test";
import { renderImpact, renderRevision } from "../lib/facts-impact-view.mjs";

const node = (id, extra = {}) => ({ id, description: `${id} behaviour`, direct: false, paths: [], dependsOn: [], checks: [], observations: [],
  status: "unverified", basis: "mapping", ...extra });
const localRun = { run: { kind: "local", id: "run-local", source: { revision: "a".repeat(40), dirty: true } } };

test("impact separates changed behaviours, checked consumers and unverified consumers", () => {
  const impact = { unmapped: ["docs/notes.md"], outside: ["app/billing.js"], peers: [], signals: [], integrity: [], omitted: [], nodes: [
    node("board", { direct: true, paths: ["app/board.js"], checks: ["board"], observations: ["obs.board"], status: "verified", basis: "observation" }),
    node("search", { dependsOn: ["board"], checks: ["filter"], status: "failed", basis: "check" }),
    node("printout", { dependsOn: ["board"] }),
    node("kiosk", { dependsOn: ["printout"], checks: ["kiosk"], reused: ["kiosk"], status: "verified", basis: "check" }),
  ] };
  const html = renderImpact({ title: "Batch route lookups", impact, brief: { intent: { request: "Batch the route lookups.", paths: ["app/board.js"] } } });

  expect(html).toMatch(/<span>Changed<\/span>.*<span>Direct consumers<\/span>.*<span>Indirect consumers<\/span>.*class="node n-4"/s);
  expect(html).toContain('id="pick-2" checked');
  expect(html).toContain("<b>1 consumer is unverified:</b> <code>printout</code>.");
  expect(html).toContain("A check that declares this behaviour failed. This does not show which code paths ran.");
  expect(html).toContain('<label class="chip" for="pick-1">');
  expect(html).toContain(".impact:has(#pick-2:checked) .d-2 { display:grid }");
  expect(html).toContain("Declared check · reused");
  expect(html).toContain('<code>kiosk</code><span class="tag">Reused result</span>');
  expect(html).toContain('<ul class="paths" data-tone="open"><li><code>app/billing.js</code></li></ul>');
  expect(html).toContain('<ul class="paths" data-tone="open"><li><code>docs/notes.md</code></li></ul>');
});

test("specialist evidence uses a labelled comparison for each supplied kind and names its source", () => {
  const evidence = { signals: [
    { kind: "api", subject: "GET /routes/:id", summary: "Adds stops to the response.", status: "passed", before: "{ code, name }", after: "{ code, name, stops }",
      details: { "Kiosk app 4.2": "passed", "Partner feed": "inconclusive" }, check: "contract", trial: 1 },
    { kind: "permission", subject: "Editor", summary: "Editors can change boards.", status: "passed",
      details: { "Read board": "allowed", "Edit board": "allowed" }, check: "roles", trial: 2 },
    { kind: "permission", subject: "Viewer", summary: "Viewers can only read boards.", status: "failed",
      details: { "Read board": "allowed", "Edit board": "allowed", "Delete board": "denied" }, check: "roles", trial: 2 },
    { kind: "data", subject: "departures table", summary: "Adds a calling_points column.", status: "inconclusive", before: "8 columns", after: "9 columns",
      details: { "Rows kept": "1204 of 1204" }, check: "migrate" },
    { kind: "reliability", subject: "board-e2e", summary: "Timed out once.", status: "passed", details: { "Attempt 1": "failed", "Attempt 2": "passed" }, check: "board-e2e" },
    { kind: "release", subject: "Flag calling-points", summary: "Enable for 10% of stations.", status: "inconclusive", before: "off", after: "10%" },
  ] };
  const dependency = { kind: "dependency", subject: "date-fns", summary: "Major update.", status: "passed", before: "2.30.0", after: "3.6.0",
    details: { licence: "MIT" }, source: "change" };
  const html = renderImpact({ title: "Show calling points", evidence, impact: { nodes: [], unmapped: [], outside: [], peers: [], signals: [dependency] } });

  expect([...html.matchAll(/<h3 id="sig-([a-z-]+)">/g)].map(match => match[1])).toEqual(["api", "dependency", "permission", "data", "reliability", "release"]);
  expect(html).toContain("Check <code>contract</code>, trial 1");
  expect(html).toContain("Found in the diff");
  expect(html).toContain("<dt>Partner feed</dt>");
  expect(html).toContain('<td data-label="Change">Updated</td>');
  expect(html).toContain('<th scope="col">Delete board</th>');
  expect(html.indexOf("Viewers can only read boards.")).toBeLessThan(html.indexOf("Editors can change boards."));
  expect(html).toContain('<td data-label="Rollback"><span class="gap">');
  expect(html).toContain("<dd>1204 of 1204</dd>");
  expect(html).toContain("1 of 2 attempts failed.");
  expect(html).toContain("Not observed");
});

test("role checks use dedicated columns and trial attempts come from the trial and status", () => {
  const evidence = { signals: [
    { kind: "permission", subject: "billing: members.export", summary: "Expected: denied. Observed: allowed.", status: "failed",
      details: { role: "billing", action: "members.export", expected: "denied", observed: "allowed" }, check: "roles", trial: 1 },
    { kind: "reliability", subject: "export-job", summary: "Attempt 2 finished.", status: "passed", check: "export-job", trial: 2 },
  ] };
  const html = renderImpact({ title: "Export", evidence, impact: { nodes: [], unmapped: [], outside: [], peers: [], signals: [] } });

  expect([...html.matchAll(/<th scope="col">([^<]+)<\/th>/g)].map(match => match[1]).slice(0, 5)).toEqual(["Role", "Action", "Expected", "Observed", "Result"]);
  expect(html).not.toContain("Expected: denied. Observed: allowed.");
  expect(html).toContain("<span>Attempt 2</span>");
  expect(html).not.toContain("No attempts recorded");
  expect(html).not.toContain("No mapped behaviour matches");
});

test("overlapping pull requests stay separate from the local state that the run tested", () => {
  const peers = [{ number: 14, title: "Rename stops", files: ["app/board.js"] }];
  const html = renderImpact({ title: "Batch route lookups", record: localRun, impact: { nodes: [], unmapped: [], outside: [], signals: [], peers } });

  expect(html).toContain("<b>#14</b> Rename stops");
  expect(html).toContain(`This run tested commit <code title="${"a".repeat(40)}">aaaaaaa</code> with uncommitted changes.`);
  expect(html).toContain("No evidence in this run tests these changes together.");
});

test("a local prior run is not a review, and feedback keeps its recorded status", () => {
  const history = { fromSha: "c".repeat(40), toSha: "d".repeat(40), reviewed: false, files: ["app/board.js"], unchanged: 3,
    feedback: [{ summary: "Keep the <b> tag out.", status: "addressed" }, { summary: "Handle an empty board.", status: "unknown" }],
    requirements: [
      { id: "empty-board", before: "verified", after: "failed", beforeText: "Show no rows.", afterText: "Show a message." },
      { id: "legacy-order", before: "verified", beforeText: "Keep the old order." },
      { id: "linked", before: "verified", after: "verified", beforeText: "Same.", afterText: "Same.", bindingsChanged: true },
    ],
    checks: [
      { name: "board", before: "passed", after: "passed", disposition: "reused", ruleChange: "Command is now <bun test --bail>.", beforeExpect: "Rows render", afterExpect: "Rows render once" },
      { name: "visual", before: "passed", disposition: "missing" },
    ] };
  const html = renderRevision({ title: "Show calling points", record: localRun, history });

  expect(html).toContain("<b>Changes since publication</b>");
  expect(html).toContain('<span class="rev-lbl">Prior run</span>');
  expect(html).toContain("No human review is recorded. The earlier revision is a prior run, not a review.");
  expect(html).toContain('<th scope="col">Prior run</th>');
  expect(html).toContain("Now failed");
  expect(html).toContain("Removed");
  expect(html).toContain("Coverage changed");
  expect(html).toContain("<del>Show no rows.</del>");
  expect(html).toContain("<b>Rule changed.</b> Command is now &lt;bun test --bail&gt;.");
  expect(html).toContain("Reused result");
  expect(html).toContain("Still due");
  expect(html).toContain("Results that did not change: 3.");
  expect(html).toContain("Marked addressed");
  expect(html).toContain("Status unknown");
  expect(html).toContain("Keep the &lt;b&gt; tag out.");
  expect(html).toContain("1 file changed since the prior run");
});

test("an unavailable reviewed baseline states the gap", () => {
  const history = { toSha: "d".repeat(40), reviewed: true, gap: "The reviewed commit is not in the repository.", requirements: [], checks: [], unchanged: 0 };
  const html = renderRevision({ title: "Show calling points", baseSha: "e".repeat(40), history });

  expect(html).toContain('<span class="rev-lbl">Reviewed</span><span class="none">Unavailable</span>');
  expect(html).toContain("<b>No comparison.</b> The reviewed commit is not in the repository. This view does not use the PR base or another run in its place.");
});
