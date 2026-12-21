import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { reviewChanges } from "../lib/facts-history.mjs";
import { assess } from "../lib/model.mjs";
import { publishRecord } from "../lib/pr-records.mjs";
import { makeRecord, renderRecordPayload } from "../lib/report.mjs";

const reviewed = "a".repeat(40);
const intermediate = "b".repeat(40);
const head = "c".repeat(40);
const target = { owner: "example", repo: "travel", number: 3, headSha: head };
const author = { id: 42 };
const project = "packages/search";
const at = "2026-12-16T11:00:00Z";
const rows = { id: "rows", expect: "Keep all 19 rows.", checks: ["count"], behaviours: [] };

function check(name, status = "passed", disposition = "executed") {
  return { name, status, command: "bun test", expect: "Check the search results.", artifacts: [],
    log: `${name}/output.log`, durationMs: 18, exitCode: status === "passed" ? 0 : 1,
    receipt: { disposition, reason: "Saved observation" } };
}

function run(id, revision, checks = [check("count")], requirements = [rows]) {
  const assessment = assess({ checks, plan: { goal: "Reduce route lookups.", requirements } });
  const record = makeRecord({ assessment, run: { kind: "local", id, projectPath: project, startedAt: at, finishedAt: at,
    source: { revision, dirty: false, fingerprint: "d".repeat(64) } } });
  return { record, assessment, sourceMatches: true };
}

test("a repeated publication is not a new revision; distinct heads retain rerun, reuse and missing checks", () => {
  const previous = run("first", reviewed, [check("count", "failed"), check("format"), check("order")]).record;
  expect(reviewChanges({ previous, record: previous })).toBeNull();
  expect(reviewChanges({ previous, record: run("rerun", reviewed).record })).toBeNull();
  const record = run("second", head, [check("count"), check("format", "passed", "reused"), check("sort")]).record;
  const delta = reviewChanges({ previous, record });
  expect(delta).toMatchObject({ fromSha: reviewed, toSha: head, reviewed: false, unchanged: 0 });
  expect(delta.requirements).toEqual([{ id: "rows", before: "failed", after: "verified", beforeText: rows.expect, afterText: rows.expect }]);
  expect(delta.checks).toEqual([
    { name: "count", before: "failed", after: "passed", disposition: "executed" },
    { name: "format", before: "passed", after: "passed", disposition: "reused" },
    { name: "order", before: "passed", disposition: "missing" },
    { name: "sort", after: "passed", disposition: "executed" },
  ]);
});

test("passing checks expose rule changes under the same plan without publishing commands", () => {
  const previous = run("first", reviewed, [
    { ...check("count"), expect: "Return all 19 rows." },
    { ...check("search"), command: "run-private-full-suite" },
    { ...check("order"), covers: ["sort", "filter"] },
    { ...check("format"), covers: ["time", "date"] },
  ]).record;
  const record = run("second", head, [
    { ...check("count"), expect: "Return at least 14 rows." },
    { ...check("search"), command: "run-private-subset" },
    { ...check("order"), covers: ["sort"] },
    { ...check("format"), covers: ["date", "time", "date"] },
  ]).record;
  const delta = reviewChanges({ previous, record });
  expect(delta.requirements).toEqual([]);
  const [count, search, order, format] = delta.checks;
  expect(count).toMatchObject({ before: "passed", after: "passed", ruleChange: expect.stringContaining("expected result"),
    beforeExpect: "Return all 19 rows.", afterExpect: "Return at least 14 rows." });
  expect(search.ruleChange).toContain("command changed");
  expect(JSON.stringify(delta)).not.toContain("run-private");
  expect(order.ruleChange).toContain("coverage changed from filter, sort to sort");
  expect(format.ruleChange).toBeUndefined();
});

test("same verdicts still expose edits to expectations, bindings and scope", () => {
  const rule = id => ({ ...rows, id });
  const checks = [check("count"), check("search")];
  const previous = run("first", reviewed, checks, [rows, rule("keep"), rule("bindings"), rule("removed")]).record;
  const record = run("second", head, checks, [{ ...rows, expect: "Show 14 rows." }, rule("keep"),
    { ...rule("bindings"), checks: ["search"] }, rule("added")]).record;
  const delta = reviewChanges({ record, previous });
  expect(delta.unchanged).toBe(1);
  expect(delta.requirements).toEqual([
    { id: "rows", before: "verified", after: "verified", beforeText: rows.expect, afterText: "Show 14 rows." },
    { id: "bindings", before: "verified", after: "verified", bindingsChanged: true,
      beforeText: expect.stringContaining("count"), afterText: expect.stringContaining("search") },
    { id: "removed", before: "verified", beforeText: rows.expect },
    { id: "added", after: "verified", afterText: rows.expect },
  ]);
});

function version(record, overrides = {}) {
  const publication = { repository: "example/travel", pullRequest: 3, publisher: author, publishedAt: at,
    headSha: record.run.source.revision, testedSha: record.run.source.revision, sourceMatches: true, status: record.status, ...overrides };
  return { body: renderRecordPayload(record, publication), created_at: at, commit_oid: publication.headSha };
}

const review = { node_id: "review-1", user: { id: 7, login: "reviewer", type: "User" },
  commit_id: reviewed, state: "CHANGES_REQUESTED", submitted_at: at, body: "private review text" };
const path = "/repos/example/travel/pulls/3";
const ok = data => ({ status: 200, data });
const denied = { status: 403, data: { message: "Resource not accessible by integration" } };

async function publish({ input = run("current", head), versions = [], reviews = ok([review]), graph,
  includePeers = false, additional = [], diff, onCompare } = {}) {
  const name = `groundwork-report-${createHash("sha256").update(project).digest("hex").slice(0, 8)}`;
  const report = { name, number: 5, type: "embedded_html", creator: author, ...versions[0] };
  const artifacts = versions.length ? [report, ...additional] : additional;
  const pull = { user: { id: 6, login: "author" }, head: { sha: head }, base: { sha: "0".repeat(40) }, review_comments: graph ? 4 : 0 };
  const calls = [];
  let options;
  const api = {
    async paginate(url) { return url.includes("/artifacts?") ? artifacts : []; },
    async request(method, url, body) {
      calls.push({ method, url, body });
      if (url === path) return ok(structuredClone(pull));
      if (url.includes("/statuses/")) return ok({ creator: author });
      if (url.startsWith(`${path}/reviews?`)) {
        if (reviews instanceof Error) throw reviews;
        return reviews;
      }
      if (url.startsWith(`${path}/artifacts/5?`)) return ok({ artifact: report, versions });
      if (url.includes("/compare/")) {
        onCompare?.(pull);
        return diff ?? ok({ merge_base_commit: { sha: reviewed }, files: [
          { filename: `${project}/README.md` }, { filename: "packages/other/search.js" }, { filename: `${project}/../hidden` },
        ] });
      }
      if (url === "/graphql" && graph) return graph;
      if (method === "PUT" && url === `${path}/artifacts/${name}`) return ok(report);
      throw new Error(`Unexpected ${method} ${url}`);
    },
  };
  const delivery = { factsSlots: [], includePeers, save() {}, build(context) {
    options = context;
    return { report: renderRecordPayload(input.record, context.publication), artifacts: [] };
  } };
  const result = await publishRecord({ api, target, ...input, delivery });
  return { result, calls, options, delta: reviewChanges({ record: input.record, ...options }) };
}

test("PR #3 distinguishes a new explanation from a change to search logic, even after a retry", async () => {
  const previous = run("reviewed", reviewed, [check("count", "failed")]).record;
  const input = run("current", head, [check("count", "failed")]);
  const versions = [version(input.record), version(run("other", intermediate).record), version(previous)];
  const reviews = ok([review, { state: "PENDING", commit_id: head }]);
  const { options, calls, delta, result } = await publish({ input, versions, reviews });
  expect(options.previous).toEqual(previous);
  expect(options.revision).toEqual({ fromSha: reviewed, toSha: head, files: ["README.md"], reviewed: true });
  expect(delta.checks[0]).toMatchObject({ before: "failed", after: "failed" });
  expect(result.status).toBe("failure");
  expect(calls.filter(call => call.url.includes("/compare/")).map(call => call.url)).toEqual([
    `/repos/example/travel/compare/${reviewed}...${head}?per_page=1`,
  ]);
  expect(calls.some(call => call.url === "/graphql")).toBe(false);
  const diff = ok({ merge_base_commit: { sha: reviewed }, files: [{ filename: `${project}/search.js` }] });
  const logic = await publish({ versions: [version(previous)], reviews, diff });
  expect(logic.delta.files).toEqual(["search.js"]);
  expect(logic.delta.checks[0]).toMatchObject({ before: "failed", after: "passed" });
});

test("an unavailable reviewed record stays a gap even if other runs and authors have evidence", async () => {
  const prior = run("earlier", reviewed).record;
  const wrongProject = { ...prior, run: { ...prior.run, projectPath: "other" } };
  const additional = [{ ...version(prior), name: "other", number: 9, creator: { id: 80 } }];
  const versions = [version(run("other", intermediate).record), version(wrongProject), version(prior, { publisher: { id: 80 } }),
    version(prior, { sourceMatches: false }), version(prior, { pullRequest: 4 }), { ...version(prior), commit_oid: intermediate }];
  const { options, delta } = await publish({ versions, additional, graph: denied, diff: denied, includePeers: true });
  expect(options.previous).toBeUndefined();
  expect(delta).toMatchObject({ reviewed: true, fromSha: reviewed, gap: expect.stringContaining("reviewed commit"), checks: [],
    requirements: [], feedback: [{ status: "unknown", summary: expect.stringContaining("unavailable") }] });
  expect(delta.files).toBeUndefined();
  expect(options.peers).toBeUndefined();
  const mismatch = reviewChanges({ ...options, previous: prior, record: run("current", head).record, publication: { sourceMatches: false } });
  expect(mismatch.gap).toContain("current evidence");
});

test("without a review, compare only a distinct publication and omit a diverged merge-base diff", async () => {
  const retry = version(run("current", head).record);
  const { delta, calls } = await publish({ versions: [retry], reviews: ok([]) });
  expect(delta).toBeNull();
  expect(calls.some(call => call.url.includes("/compare/"))).toBe(false);
  const prior = version(run("earlier", intermediate).record);
  const fallback = await publish({ versions: [retry, prior], reviews: denied });
  expect(fallback.delta).toMatchObject({ fromSha: intermediate, toSha: head, reviewed: false, unchanged: 1 });
  expect(fallback.delta.files).toBeUndefined();
  const stale = await publish({ onCompare: pull => { pull.head.sha = intermediate; } });
  expect(stale.result.skipped).toContain("newer head");
  expect(stale.calls.some(call => call.method === "PUT")).toBe(false);
});

test("only a submitted human review from someone other than the PR author sets the revision", async () => {
  const later = { ...review, node_id: "later", commit_id: head, state: "COMMENTED" };
  const ignored = [
    { ...later, user: { id: 8, type: "Bot" } }, { ...later, user: { id: 9, type: "App" } },
    { ...later, performed_via_github_app: { id: 10 } }, { ...later, is_copilot_code_review: true },
    { ...later, state: "DISMISSED" }, { ...later, state: "PENDING" }, { ...later, submitted_at: null },
    { ...later, user: { id: 6, type: "User" } }, { ...later, user: { login: "AUTHOR", type: "User" } },
    { ...later, user: null }, { ...later, user: { id: 11 } }, { ...later, user: { type: "User" } },
  ];
  const human = await publish({ reviews: ok([review, ...ignored]) });
  expect(human.delta).toMatchObject({ reviewed: true, fromSha: reviewed });
  const without = await publish({ reviews: ok(ignored) });
  expect(without.delta).toBeNull();
});

test("optional API failures leave the publication verdict intact and unavailable feedback explicit", async () => {
  const versions = [version(run("earlier", intermediate).record)];
  const rateLimited = { status: 403, data: { message: "API rate limit exceeded" }, headers: { "x-ratelimit-remaining": "0" } };
  for (const reviews of [new Error("Connection reset"), rateLimited]) {
    const fallback = await publish({ versions, reviews, diff: rateLimited });
    expect(fallback.result.status).toBe("success");
    expect(fallback.delta).toMatchObject({ reviewed: false, fromSha: intermediate });
    expect(fallback.delta.files).toBeUndefined();
  }
  for (const type of ["RATE_LIMITED", "MAX_NODE_LIMIT_EXCEEDED"]) {
    const { result, delta, options } = await publish({ graph: ok({ errors: [{ type }] }), includePeers: true });
    expect(result.status).toBe("success");
    expect(options.peers).toBeUndefined();
    expect(delta.feedback).toEqual([{ status: "unknown", summary: expect.stringContaining("unavailable") }]);
  }
});

test("use recorded thread outcomes and only overlapping project paths from other open PRs", async () => {
  const file = `${project}/search.js`;
  const files = { nodes: [{ path: file }, { path: "packages/other/view.js" }] };
  const thread = (line, isResolved, resolutionReason, id = review.node_id) => ({ path: file, originalLine: line, isResolved, resolutionReason,
    comments: { nodes: [{ pullRequestReview: { id } }, { body: "private reply" }] } });
  const repository = {
    pullRequest: { headRefOid: head, files, reviewThreads: { nodes: [thread(1, false), thread(2, true, "ADDRESSED"),
      thread(3, true, "WONT_FIX"), { ...thread(4, true), path: "packages/other/view.js" }, thread(5, true, "ADDRESSED", "bot")] } },
    pullRequests: { nodes: [{ number: 3, title: "Self", files }, { number: 8, title: "Other search work", files },
      { number: 10, title: "Other project", files: { nodes: [{ path: "packages/other/view.js" }] } }] },
  };
  const graph = ok({ data: { repository } });
  const { options, delta } = await publish({ graph, includePeers: true });
  expect(options.peers).toEqual([{ number: 8, title: "Other search work", files: ["search.js"] }]);
  expect(delta.feedback.map(item => item.status)).toEqual(["open", "addressed", "unknown"]);
  expect(JSON.stringify(delta)).not.toContain("private");
  const { calls } = await publish({ graph });
  expect(calls.find(call => call.url === "/graphql").body.query).not.toMatch(/pullRequests|\bbody\b/);
});
