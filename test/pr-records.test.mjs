import { afterEach, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { localFiles } from "../lib/facts-diff.mjs";
import { assess, capture, compareTrials, inspectDriver } from "../lib/model.mjs";
import { deliveryMetrics, prepareDelivery, prepareFacts, validateDelivery } from "../lib/pr-delivery.mjs";
import { createDescription } from "../lib/pr-description.mjs";
import { makeRecord, parseRecord, renderRecord } from "../lib/report.mjs";
import { listRecords, publishRecord, statusContext } from "../lib/pr-records.mjs";
import { git } from "../lib/runner.mjs";

const target = { owner: "consumer", repo: "project", number: 42, headSha: "head-commit" };
const base = "/repos/consumer/project";
const pullPath = `${base}/pulls/42`;
const commentPath = `${base}/issues/42/comments`;
const author = { id: 17, login: "verification[bot]", type: "Bot" };
const other = { id: 18, login: "another[bot]", type: "Bot" };
const httpError = (status, message = `HTTP ${status}`, headers = {}) => Object.assign(new Error(message), { status, headers });
const directories = [];
afterEach(() => { for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true }); });

function run(id = "run-1", status = "passed", startedAt = "2026-11-16T12:00:00Z") {
  const assessment = assess({
    plan: { goal: "Exercise the application", requirements: [{ id: "app", expect: "The application works", checks: ["app"], behaviours: [] }] },
    checks: [{ name: "app", command: "bun check", expect: "The application works", covers: ["app"], status,
      exitCode: status === "passed" ? 0 : 1, durationMs: 1, log: "app/output.log", artifacts: [] }],
  });
  const record = makeRecord({ assessment, run: { kind: "local", id, startedAt, finishedAt: startedAt,
    source: { identityVersion: 2, revision: target.headSha, fingerprint: "a".repeat(64), dirty: false } } });
  return { record, assessment, sourceMatches: true };
}

function server({ unavailable = null, writeError = null, commentError = null } = {}) {
  const artifacts = [];
  const comments = [];
  const calls = [];
  const states = [];
  const versions = new Map();
  const uploads = [];
  const pull = { number: 42, head: { sha: target.headSha }, base: { sha: "base-commit", repo: { id: 125 } },
    html_url: "https://github.com/consumer/project/pull/42" };
  let nextId = 1;
  const api = {
    async paginate(path) {
      calls.push({ method: "paginate", path });
      if (path === `${pullPath}/artifacts?commit_oid=all&per_page=100`) {
        if (unavailable) throw unavailable;
        return structuredClone(artifacts.flat());
      }
      if (path === `${commentPath}?per_page=100`) return structuredClone(comments.flat());
      if (path === `${base}/commits/${pull.head.sha}/statuses?per_page=100`) return states.slice().reverse();
      throw new Error(`Unexpected pagination: ${path}`);
    },
    async request(method, path, body) {
      calls.push({ method, path, body });
      if (method === "GET" && path === pullPath) return { status: 200, data: structuredClone(pull) };
      if (method === "GET" && path === base) return { status: 200, data: { id: 125 } };
      if (method === "GET" && path.startsWith(`${pullPath}/artifacts/`)) {
        const number = Number(path.split("/").at(-1).split("?")[0]);
        return { status: 200, data: { versions: versions.get(number) || [], has_next_page: false } };
      }
      if (method === "PATCH" && path === pullPath) { Object.assign(pull, body); return { status: 200, data: pull }; }
      if (method === "POST" && path === `${base}/statuses/${target.headSha}`) {
        states.push(body);
        return { status: 201, data: { creator: author, ...body } };
      }
      if (method === "PUT" && path.startsWith(`${pullPath}/artifacts/`)) {
        if (typeof writeError === "function") writeError(path, body);
        else if (writeError) throw writeError;
        const name = decodeURIComponent(path.split("/").at(-1));
        let item = artifacts.flat().find(item => item.name === name && item.creator.id === author.id);
        if (!item) { const number = nextId++; item = { id: number + 1000, number, name, creator: author }; artifacts.push(item); }
        if (item.type && item.type !== body.type) throw httpError(409, "Artifact type is immutable");
        Object.assign(item, body);
        const previous = versions.get(item.number) || [];
        versions.set(item.number, [{ ...body, name, version: previous.length + 1, created_at: new Date().toISOString() }, ...previous]);
        return { status: 200, data: item };
      }
      if (method === "DELETE" && path.startsWith(`${pullPath}/artifacts/`)) {
        const index = artifacts.findIndex(item => item.number === Number(path.split("/").at(-1)));
        if (index < 0) throw httpError(404);
        artifacts.splice(index, 1);
        return { status: 204, data: null };
      }
      if (method === "DELETE" && path.startsWith(`${base}/issues/comments/`)) {
        const index = comments.findIndex(item => item.id === Number(path.split("/").at(-1)));
        if (index < 0) throw httpError(404);
        comments.splice(index, 1);
        return { status: 204, data: null };
      }
      if (method === "POST" && path === commentPath) {
        if (commentError) throw commentError;
        const id = nextId++;
        const item = { id, user: author, html_url: `${pull.html_url}#issuecomment-${id}`, ...body };
        comments.push(item);
        return { status: 201, data: item };
      }
      if (method === "PATCH" && path.startsWith(`${base}/issues/comments/`)) {
        if (commentError) throw commentError;
        const item = comments.flat().find(item => item.id === Number(path.split("/").at(-1)));
        Object.assign(item, body);
        return { status: 200, data: item };
      }
      throw new Error(`Unexpected request: ${method} ${path}`);
    },
    async uploadAsset(asset) { uploads.push(asset); return `https://github.com/user-attachments/assets/image-${uploads.length}`; },
  };
  return { api, artifacts, comments, calls, states, pull, versions, uploads, enableArtifacts: () => { unavailable = null; },
    failWrites: error => { writeError = error; }, failComments: error => { commentError = error; } };
}

test("artifact and fallback publish the same frozen record and current assessment without requiring an archive", async () => {
  const input = run();
  const artifact = server();
  const fallback = server({ unavailable: httpError(404) });
  const first = await publishRecord({ api: artifact.api, target, ...input });
  const second = await publishRecord({ api: fallback.api, target, ...input });
  const artifactPayload = parseRecord(artifact.artifacts[0].body);
  const commentPayload = parseRecord(fallback.comments[0].body);
  expect(artifactPayload.record).toEqual(input.record);
  expect(commentPayload.record).toEqual(artifactPayload.record);
  expect(commentPayload.publication.assessment).toEqual(artifactPayload.publication.assessment);
  expect(first).toMatchObject({ transport: "artifact", status: "success", url: `${artifact.pull.html_url}/artifacts/1` });
  expect(second).toMatchObject({ transport: "comment", status: "success", url: fallback.comments[0].html_url });
  expect(artifact.states.map(item => item.state)).toEqual(["pending", "success"]);
  expect(artifact.states.every(item => item.context === statusContext)).toBe(true);
  const writes = artifact.calls.filter(item => ["POST", "PUT", "PATCH"].includes(item.method));
  expect(writes.map(item => item.method)).toEqual(["POST", "PUT", "POST"]);
  expect(artifactPayload.publication.publisher.id).toBe(author.id);
});

test.each([403, 404])("an unavailable artifact write (HTTP %s) uses the owned comment transport", async status => {
  const value = server({ writeError: httpError(status, "Artifact preview is unavailable") });
  const result = await publishRecord({ api: value.api, target, ...run() });
  expect(result.transport).toBe("comment");
  expect(parseRecord(value.comments[0].body).record.run.id).toBe("run-1");
  expect(value.states.at(-1).state).toBe("success");
});

test("same-run artifact retries update their own identity, and new runs retain prior history", async () => {
  const value = server();
  const input = run();
  await publishRecord({ api: value.api, target, ...input });
  const first = structuredClone(value.artifacts[0]);
  const foreign = { ...first, id: 99, number: 99, creator: other };
  value.artifacts.unshift(foreign);
  await publishRecord({ api: value.api, target, ...input });
  expect(value.artifacts).toHaveLength(2);
  expect(value.artifacts[1].id).toBe(first.id);
  expect(foreign).toEqual({ ...first, id: 99, number: 99, creator: other });
  await publishRecord({ api: value.api, target, ...run("run-2", "failed", "2026-11-16T13:00:00Z") });
  expect(value.artifacts).toHaveLength(2);
  expect(value.states.at(-1).state).toBe("failure");
  const retry = await publishRecord({ api: value.api, target, ...input });
  expect(retry).toMatchObject({ superseded: true, status: "failure" });
  expect(parseRecord(value.artifacts[1].body).record.status).toBe("failed");
  expect((await listRecords({ api: value.api, target })).records.some(item => item.record.run.id === "run-1")).toBe(true);
});

test("comment retries use payload run identity and server author across all pages", async () => {
  const value = server({ unavailable: httpError(404) });
  const input = run();
  await publishRecord({ api: value.api, target, ...input });
  const own = value.comments.pop();
  const foreign = { ...own, id: 99, user: other };
  const foreignBody = foreign.body;
  value.comments.push([foreign], [own]);
  await publishRecord({ api: value.api, target, ...input });
  expect(value.calls.filter(item => item.method === "PATCH").at(-1).path).toBe(`${base}/issues/comments/${own.id}`);
  expect(value.comments.flat()).toHaveLength(2);
  expect(foreign.body).toBe(foreignBody);
  await publishRecord({ api: value.api, target, ...run("run-2", "failed", "2026-11-16T13:00:00Z") });
  const retry = await publishRecord({ api: value.api, target, ...input });
  expect(retry).toMatchObject({ superseded: true, status: "failure" });
  expect(value.comments.flat()).toHaveLength(2);
});

test("a refreshed assessment is published separately from the original passing record", async () => {
  const input = run();
  const value = server();
  const assessment = assess({ ...input.assessment, problems: ["Saved evidence changed."] });
  const result = await publishRecord({ api: value.api, target, ...input, assessment, sourceMatches: false });
  const parsed = parseRecord(value.artifacts[0].body);
  expect(parsed.record).toEqual(input.record);
  expect(parsed.record.status).toBe("passed");
  expect(parsed.publication.status).toBe("inconclusive");
  expect(parsed.publication.assessment.problems).toContain("Saved evidence changed.");
  expect(result.status).toBe("error");
  expect(value.states.map(item => item.state)).toEqual(["pending", "error"]);
});

test("an incomplete result without run timestamps supersedes an earlier pass and keeps its ordering on retry", async () => {
  const value = server();
  await publishRecord({ api: value.api, target, ...run("completed", "passed", "2000-01-01T00:00:00Z") });
  const input = run("incomplete");
  input.record = makeRecord({ run: { ...input.record.run, startedAt: null, finishedAt: null }, assessment: input.assessment });
  const first = await publishRecord({ api: value.api, target, ...input });
  expect(first).toMatchObject({ status: "error", superseded: false });
  await publishRecord({ api: value.api, target, ...run("newer", "failed", new Date(Date.now() + 1000).toISOString()) });
  const retry = await publishRecord({ api: value.api, target, ...input });
  expect(retry).toMatchObject({ status: "failure", superseded: true });
  expect(retry.skipped).toContain("newer verification attempt");
});

test.each([
  httpError(401), httpError(403, "Resource not accessible by integration"), httpError(404, "Not Found"), httpError(429), httpError(403, "API rate limit exceeded"),
  httpError(503), new Error("Connection reset after write"),
])("authentication, throttling and uncertain artifact writes remain explicit failures: %s", async error => {
  const value = server({ writeError: error });
  await expect(publishRecord({ api: value.api, target, ...run() })).rejects.toThrow(error.message);
  expect(value.states.map(item => item.state)).toEqual(["pending", "error"]);
  expect(value.comments).toHaveLength(0);
});

test("a failed freshness read leaves pending in place instead of replacing an unknown winner", async () => {
  const value = server();
  const paginate = value.api.paginate;
  value.api.paginate = async path => {
    if (value.states.at(-1)?.state === "pending" && path.includes("/artifacts?")) throw httpError(401, "Bad credentials");
    return paginate(path);
  };
  value.states.push({ state: "success" });
  await expect(publishRecord({ api: value.api, target, ...run() })).rejects.toThrow("Bad credentials");
  expect(value.states.map(item => item.state)).toEqual(["success", "pending"]);
  expect(value.comments).toHaveLength(0);
  expect(value.artifacts).toHaveLength(0);
});

test("discovery exposes a failed publication even when its only retained record is an older pass", async () => {
  const value = server();
  await publishRecord({ api: value.api, target, ...run() });
  value.failWrites(new Error("Publication connection failed"));
  await expect(publishRecord({ api: value.api, target, ...run("newer", "failed", "2026-11-16T13:00:00Z") }))
    .rejects.toThrow("Publication connection failed");
  value.states.push({ context: "unrelated-check", state: "success" });
  value.calls.length = 0;
  const result = await listRecords({ api: value.api, target });
  expect(result.records).toHaveLength(1);
  expect(result.records[0]).toMatchObject({ status: "passed", current: true });
  expect(result.commitStatus).toMatchObject({ state: "error", context: statusContext });
  expect(value.calls.every(call => ["GET", "paginate"].includes(call.method))).toBe(true);
});

test.each(["artifact", "comment"])("an older retry preserves a newer unpublished failure in %s transport until a new verified run", async transport => {
  const value = server(transport === "comment" ? { unavailable: httpError(404) } : {});
  const fail = transport === "comment" ? value.failComments : value.failWrites;
  const original = run("original", "passed", "2026-11-16T12:00:00Z");
  await publishRecord({ api: value.api, target, ...original });
  fail(new Error("New run publication failed"));
  await expect(publishRecord({ api: value.api, target, ...run("unpublished", "failed", "2026-11-16T13:00:00Z") }))
    .rejects.toThrow("New run publication failed");
  fail(null);
  const retried = await publishRecord({ api: value.api, target, ...original });
  expect(retried).toMatchObject({ status: "error", superseded: true });
  const discovered = await listRecords({ api: value.api, target });
  expect(discovered.records).toHaveLength(1);
  expect(discovered.records[0].record.run.id).toBe("original");
  expect(discovered.commitStatus.state).toBe("error");
  const next = await publishRecord({ api: value.api, target, ...run("new-verified", "passed", "2026-11-16T14:00:00Z") });
  expect(next).toMatchObject({ status: "success", superseded: false });
  expect(value.states.at(-1).state).toBe("success");
});

test("fallback comments use one owned slot and migrate to an artifact when the preview becomes available", async () => {
  const value = server({ unavailable: httpError(404) });
  const older = run("older", "passed", "2026-11-16T11:00:00Z");
  const current = run("current", "passed", "2026-11-16T12:00:00Z");
  await publishRecord({ api: value.api, target, ...older });
  await publishRecord({ api: value.api, target, ...current });
  expect(value.comments).toHaveLength(1);
  const foreign = { ...value.comments[0], id: 99, user: other };
  value.comments.push(foreign);
  value.enableArtifacts();
  await publishRecord({ api: value.api, target, ...current });
  expect(value.artifacts).toHaveLength(1);
  expect(value.comments).toEqual([foreign]);
  expect(parseRecord(value.artifacts[0].body).record.run.id).toBe("current");
  const retry = await publishRecord({ api: value.api, target, ...older });
  expect(retry).toMatchObject({ status: "success", superseded: true });
});

test("a failed initial PR lookup reports the error without writing a status when freshness remains unknown", async () => {
  const value = server();
  await publishRecord({ api: value.api, target, ...run() });
  const states = structuredClone(value.states);
  const request = value.api.request;
  value.api.request = (method, path, body) => method === "GET" && path === pullPath
    ? Promise.reject(new Error("PR lookup failed")) : request(method, path, body);
  await expect(publishRecord({ api: value.api, target, ...run("new-failed", "failed", "2026-11-16T13:00:00Z") }))
    .rejects.toThrow("PR lookup failed");
  expect(value.states).toEqual(states);
  expect(value.artifacts).toHaveLength(1);
});

test("preflight failure reports when its failure status cannot be written", async () => {
  const value = server();
  await publishRecord({ api: value.api, target, ...run() });
  const request = value.api.request;
  let first = true;
  value.api.request = async (method, path, body) => {
    if (first) { first = false; throw new Error("PR lookup failed"); }
    if (method === "POST") throw new Error("Status write unavailable");
    return request(method, path, body);
  };
  await expect(publishRecord({ api: value.api, target, ...run("new-failed", "failed", "2026-11-16T13:00:00Z") }))
    .rejects.toThrow("PR lookup failed; could not mark publication failure: Status write unavailable");
  expect(value.artifacts).toHaveLength(1);
});

test("read-only discovery retains all pages, source authors, historical labels and malformed diagnostics", async () => {
  const value = server();
  await publishRecord({ api: value.api, target, ...run("old") });
  const old = value.artifacts.pop();
  value.artifacts.push([{ id: 200, body: "An unrelated document", creator: other }], [old]);
  value.pull.head.sha = "new-head";
  const current = run("current", "failed", "2026-11-16T13:00:00Z").record;
  value.comments.push([{ id: 201, user: other, body: "<!-- groundwork-record:v1\n{bad json}\n-->" }], [{
    id: 202, user: author, html_url: `${value.pull.html_url}#issuecomment-202`,
    body: renderRecord(current, { publication: { repository: "consumer/project", pullRequest: 42,
      headSha: "new-head", sourceMatches: true, status: "failed" } }),
  }]);
  value.calls.length = 0;
  const result = await listRecords({ api: value.api, target });
  expect(result.records.map(item => [item.record.run.id, item.current])).toEqual([["current", true], ["old", false]]);
  expect(result.records[0].source).toMatchObject({ type: "comment", id: 202, author });
  expect(result.records[1].diagnostics.join(" ")).toContain("Historical record");
  expect(result.diagnostics).toContain("Malformed Groundwork record in comment 201.");
  expect(value.calls.every(item => ["GET", "paginate"].includes(item.method))).toBe(true);
});

test("a moved PR head is detected before a record or status is written", async () => {
  const value = server();
  value.pull.head.sha = "new-head";
  const result = await publishRecord({ api: value.api, target, ...run() });
  expect(result.skipped).toContain("newer head");
  expect(value.calls.map(item => item.method)).toEqual(["GET"]);
});

function deliveryFixture(reportFormat = "markdown") {
  const directory = mkdtempSync(join(process.env.VERIFY_TEST_TMPDIR || tmpdir(), "groundwork-delivery-"));
  directories.push(directory);
  mkdirSync(join(directory, "ui"));
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=", "base64");
  for (const path of ["ui/before.png", "ui/current.png", "ui/replaced.png"]) writeFileSync(join(directory, path), png);
  const input = run();
  const artifacts = ["ui/before.png", "ui/current.png", "ui/replaced.png"].map(path => capture(directory, path));
  input.record.checks[0].artifacts = artifacts;
  input.assessment.checks[0].artifacts = artifacts;
  const brief = { version: 1, title: "Deliver current UI evidence", summary: "Show the current verified interface.", why: "Reviewers need the current evidence.",
    changes: ["Publish the current screenshot."], limitations: [], reportFormat, hero: "interface",
    visuals: [{ id: "interface", title: "Current interface", summary: "Compare the retained states.", files: ["src/view.ts"],
      before: { path: "ui/before.png", alt: "Previous interface" }, after: { path: "ui/current.png", alt: "Current interface" } }],
    chapters: [{ title: "Read the view", summary: "Review the updated view and its current screenshot.", files: ["src/view.ts"], visuals: ["interface"] }] };
  const prepare = () => prepareDelivery({ brief, record: input.record, directory, changedPaths: ["src/view.ts"] });
  return { input, brief, directory, prepare };
}

test("delivery publishes documented stable slots, one current screenshot upload, and a generated description", async () => {
  const value = server();
  const fixture = deliveryFixture("html");
  const delivery = fixture.prepare();
  const published = await publishRecord({ api: value.api, target, ...fixture.input, delivery });
  expect(value.artifacts.map(item => [item.name, item.type, item.commit_oid])).toEqual([
    ["groundwork-report", "embedded_html", target.headSha], ["groundwork-visual", "embedded_html", target.headSha],
    ["groundwork-walkthrough", "generic", target.headSha],
  ]);
  expect(parseRecord(value.artifacts[0].body).record).toEqual(fixture.input.record);
  expect(value.artifacts[1].body).toContain("data:image/png;base64,");
  expect(value.artifacts[2].body).toContain(`https://github.com/consumer/project/compare/base-commit...${target.headSha}#diff-`);
  expect(value.artifacts[2].body).toContain("https://github.com/user-attachments/assets/image-1");
  expect(value.uploads.map(item => item.name)).toEqual(["current.png"]);
  expect(value.pull.body).toContain("![Current interface](https://github.com/user-attachments/assets/image-1)");
  expect(published.artifacts.map(item => item.url)).toEqual([1, 2, 3].map(number => `${value.pull.html_url}/artifacts/${number}`));
  expect(JSON.parse(readFileSync(join(delivery.directory, "publication.json"), "utf8")).status).toBe("success");
});

test("partial delivery retains its receipt and reuses uploads and stable slots on retry", async () => {
  const value = server({ writeError: path => { if (path.endsWith("groundwork-visual")) throw httpError(429, "Retry later"); } });
  const fixture = deliveryFixture();
  const first = fixture.prepare();
  await expect(publishRecord({ api: value.api, target, ...fixture.input, delivery: first })).rejects.toThrow("Retry later");
  const receipt = JSON.parse(readFileSync(join(first.directory, "publication.json"), "utf8"));
  expect(receipt).toMatchObject({ status: "error", pullUrl: value.pull.html_url });
  expect(receipt.artifacts.map(item => item.name)).toEqual(["groundwork-report"]);
  const originalNumber = value.artifacts[0].number;
  value.failWrites(null);
  await publishRecord({ api: value.api, target, ...fixture.input, delivery: fixture.prepare() });
  expect(value.uploads).toHaveLength(1);
  expect(value.artifacts[0].number).toBe(originalNumber);
  expect(value.artifacts).toHaveLength(3);
});

test("an explicit incompatible report format fails before uploads or document changes", async () => {
  const value = server();
  const fixture = deliveryFixture();
  await publishRecord({ api: value.api, target, ...fixture.input, delivery: fixture.prepare() });
  const original = structuredClone(value.artifacts[0]);
  value.artifacts.push({ ...original, id: 9000, number: 90, creator: other });
  const artifacts = structuredClone(value.artifacts);
  const body = value.pull.body;
  const versions = structuredClone(value.versions);
  fixture.brief.reportFormat = "html";
  value.calls.length = 0;
  const uploads = value.uploads.length;
  const delivery = fixture.prepare();
  let builds = 0;
  delivery.build = async () => { builds++; throw new Error("Must reject before delivery preparation"); };
  await expect(publishRecord({ api: value.api, target, ...fixture.input, delivery })).rejects.toThrow('Use reportFormat: "markdown"');
  expect(builds).toBe(0);
  expect(value.uploads).toHaveLength(uploads);
  expect(value.calls.filter(call => ["DELETE", "PUT", "PATCH"].includes(call.method))).toEqual([]);
  expect(value.artifacts).toEqual(artifacts);
  expect(value.versions).toEqual(versions);
  expect(value.pull.body).toBe(body);
  expect(value.states.at(-1).state).toBe("error");
});

test("report-only updates retain an HTML report number, history, companion artifacts and description links", async () => {
  const value = server();
  const fixture = deliveryFixture("html");
  await publishRecord({ api: value.api, target, ...fixture.input, delivery: fixture.prepare() });
  const report = structuredClone(value.artifacts[0]);
  const companions = structuredClone(value.artifacts.slice(1));
  const description = value.pull.body;
  const uploads = value.uploads.length;
  value.calls.length = 0;
  await publishRecord({ api: value.api, target, ...run("report-refresh", "failed", "2026-11-16T13:00:00Z") });
  expect(value.artifacts[0]).toMatchObject({ number: report.number, type: "embedded_html", commit_oid: target.headSha });
  expect(parseRecord(value.artifacts[0].body).record.run.id).toBe("report-refresh");
  expect(value.versions.get(report.number)).toHaveLength(2);
  expect(value.artifacts.slice(1)).toEqual(companions);
  expect(value.pull.body).toBe(description);
  expect(value.uploads).toHaveLength(uploads);
  expect(value.calls.some(call => call.method === "DELETE" || call.method === "PATCH")).toBe(false);
  for (const artifact of value.artifacts) expect(description).toContain(`${value.pull.html_url}/artifacts/${artifact.number}`);
});

test("a brief with no format inherits HTML and full delivery prunes only omitted owned companions", async () => {
  const value = server();
  const fixture = deliveryFixture("html");
  await publishRecord({ api: value.api, target, ...fixture.input, delivery: fixture.prepare() });
  const report = structuredClone(value.artifacts[0]);
  const visual = value.artifacts.find(item => item.name === "groundwork-visual");
  const foreign = { ...visual, id: 9000, number: 90, creator: other };
  value.artifacts.push(foreign);
  delete fixture.brief.reportFormat;
  delete fixture.brief.hero;
  fixture.brief.visuals = [];
  fixture.brief.chapters[0].visuals = [];
  const delivery = fixture.prepare();
  expect(delivery.reportFormat).toBeUndefined();
  await publishRecord({ api: value.api, target, ...fixture.input, delivery });
  expect(value.artifacts[0]).toMatchObject({ number: report.number, type: "embedded_html" });
  expect(value.versions.get(report.number)).toHaveLength(2);
  expect(value.artifacts.some(item => item.number === visual.number)).toBe(false);
  expect(value.artifacts.find(item => item.number === 90)).toEqual(foreign);
  expect(value.pull.body).not.toContain(`${value.pull.html_url}/artifacts/${visual.number}`);
});

test("delivery appends one owned section and preserves a reused PR title and text on both sides", async () => {
  const value = server();
  const fixture = deliveryFixture();
  value.pull.title = "Keep the maintainer's title";
  const prefix = "Closes #123.\n\nKeep this release instruction.\n";
  const suffix = "\n\nReviewer instruction: keep the migration order.\n";
  value.pull.body = prefix;
  await publishRecord({ api: value.api, target, ...fixture.input, delivery: fixture.prepare() });
  value.pull.body += suffix;
  fixture.brief.summary = "Show the revised delivery explanation.";
  await publishRecord({ api: value.api, target, ...fixture.input, delivery: fixture.prepare() });
  expect(value.pull.title).toBe("Keep the maintainer's title");
  expect(value.pull.body.startsWith(`${prefix}\n\n<!-- groundwork-description:start -->`)).toBe(true);
  expect(value.pull.body.endsWith(suffix)).toBe(true);
  expect(value.pull.body.match(/<!-- groundwork-description:start -->/g)).toHaveLength(1);
  expect(value.pull.body).toContain("Show the revised delivery explanation");
  expect(value.calls.filter(call => call.method === "PATCH" && call.path === pullPath).every(call => Object.keys(call.body).join() === "body")).toBe(true);
});

test("the initial creation helper uses the same section that publication replaces", async () => {
  const value = server();
  const fixture = deliveryFixture();
  const delivery = fixture.prepare();
  value.pull.title = fixture.brief.title;
  value.pull.body = createDescription(delivery.initialDescription);
  await publishRecord({ api: value.api, target, ...fixture.input, delivery });
  expect(value.pull.body.match(/<!-- groundwork-description:start -->/g)).toHaveLength(1);
  expect(value.pull.body.match(/## Verification/g)).toHaveLength(1);
  expect(value.pull.body).toContain(`${value.pull.html_url}/artifacts/1`);
});

test.each([false, true])("a paused older build preserves the newer failed winner when resumed (build failure: %s)", async fail => {
  const value = server();
  const fixture = deliveryFixture();
  const delivery = fixture.prepare();
  const build = delivery.build;
  const paused = Promise.withResolvers();
  const resume = Promise.withResolvers();
  delivery.build = async options => {
    const bundle = await build(options);
    paused.resolve();
    await resume.promise;
    if (fail) throw new Error("Older build failed after upload");
    return bundle;
  };
  const older = publishRecord({ api: value.api, target, ...fixture.input, delivery });
  await paused.promise;
  await publishRecord({ api: value.api, target, ...run("newer-failed", "failed", "2026-11-16T13:00:00Z") });
  const artifacts = structuredClone(value.artifacts);
  const states = structuredClone(value.states);
  value.calls.length = 0;
  resume.resolve();
  expect(await older).toMatchObject({ superseded: true, status: "failure" });
  expect(value.artifacts).toEqual(artifacts);
  expect(value.states).toEqual(states);
  expect(value.calls.every(call => ["GET", "paginate"].includes(call.method))).toBe(true);
  const receipt = JSON.parse(readFileSync(join(delivery.directory, "publication.json"), "utf8"));
  expect(receipt).toMatchObject({ superseded: true, status: "failure", artifacts: [] });
  if (fail) expect(receipt.error).toContain("Older build failed after upload");
});

test.each(["body", "head"])("CLI publication rechecks the initial %s after delivery preparation", async field => {
  const value = server();
  const fixture = deliveryFixture();
  value.pull.body = "The original request.";
  const delivery = fixture.prepare();
  const build = delivery.build;
  delivery.build = async options => {
    const bundle = await build(options);
    if (field === "body") value.pull.body = "The maintainer changed the request.";
    else value.pull.head.sha = "new-head";
    return bundle;
  };
  const result = await publishRecord({ api: value.api, target, ...fixture.input, delivery });
  expect(result.skipped).toContain(field === "body" ? "request changed" : "newer head");
  expect(value.artifacts).toHaveLength(0);
  expect(value.states.map(item => item.state)).toEqual(["pending"]);
});

test.each(["cleanup", "status"])("a same-run event retries after a body PATCH and %s failure without local delivery receipts", async stage => {
  const value = server();
  const fixture = deliveryFixture();
  value.pull.title = "Manual title";
  value.pull.body = `Manual introduction.\n\n${createDescription("Initial generated text.\n")}\n\nCloses #123.\n`;
  const expectedRequest = { title: value.pull.title, body: value.pull.body };
  value.artifacts.push({ id: 1099, number: 99, name: `groundwork-${"a".repeat(24)}`, type: "generic", creator: author,
    body: renderRecord(fixture.input.record) });
  const request = value.api.request;
  let failing = true;
  value.api.request = async (method, path, body) => {
    if (failing && ((stage === "cleanup" && method === "DELETE") || (stage === "status" && method === "POST" && body.state === "success"))) {
      throw new Error(`Failed ${stage} after body PATCH`);
    }
    return request(method, path, body);
  };
  const first = fixture.prepare();
  await expect(publishRecord({ api: value.api, target, ...fixture.input, expectedRequest, delivery: first })).rejects.toThrow(`Failed ${stage}`);
  expect(value.pull.body).not.toBe(expectedRequest.body);
  expect(value.pull.title).toBe(expectedRequest.title);
  expect(value.states.at(-1).state).toBe("error");
  expect(JSON.parse(readFileSync(join(first.directory, "publication.json"), "utf8")).artifacts).toHaveLength(3);
  const numbers = value.artifacts.filter(item => item.number !== 99).map(item => item.number);
  rmSync(join(fixture.directory, "delivery"), { recursive: true, force: true });
  failing = false;
  const result = await publishRecord({ api: value.api, target, ...fixture.input, expectedRequest, delivery: fixture.prepare() });
  expect(result).toMatchObject({ status: "success", superseded: false });
  expect(value.artifacts.map(item => item.number)).toEqual(numbers);
  expect(value.pull.body.startsWith("Manual introduction.\n\n")).toBe(true);
  expect(value.pull.body.endsWith("\n\nCloses #123.\n")).toBe(true);
  expect(value.pull.body.match(/<!-- groundwork-description:start -->/g)).toHaveLength(1);

  const generated = value.pull.body;
  const states = structuredClone(value.states);
  for (const edited of [generated + "A human added a release instruction.", generated.replace("## Why", "## Revised request")]) {
    value.pull.body = edited;
    value.calls.length = 0;
    const skipped = await publishRecord({ api: value.api, target, ...fixture.input, expectedRequest, delivery: fixture.prepare() });
    expect(skipped.skipped).toContain("request changed");
    expect(value.pull.body).toBe(edited);
    expect(value.states).toEqual(states);
    expect(value.calls.every(call => ["GET", "paginate"].includes(call.method))).toBe(true);
  }
});

test("delivery validates declared changed files and exact retained image hashes before publication", () => {
  const fixture = deliveryFixture();
  fixture.brief.chapters[0].files = ["src/unchanged.ts"];
  expect(fixture.prepare).toThrow("changed project-relative paths");
  fixture.brief.chapters[0].files = ["src/view.ts"];
  writeFileSync(join(fixture.directory, "ui/current.png"), "changed screenshot");
  expect(fixture.prepare).toThrow("Screenshot evidence changed");
});

test("delivery keeps the request, milestones and correctness requirements for selected measurements", () => {
  const { brief, input } = deliveryFixture();
  const validate = fields => validateDelivery({ ...brief, ...fields }, ["src/view.ts"]);
  const intent = { request: "Reduce lookups.", constraints: ["Keep all rows."], paths: ["src/**/*.ts"] };
  const milestones = [{ at: "2026-11-16T11:00:00Z", kind: "review", summary: "Check all rows.", by: "human", requirement: "app" }];
  const metric = { check: "app", name: "lookups", requires: ["app"] };
  const selected = validate({ intent, milestones, metrics: [metric, { ...metric, before: { check: "app", name: "original" } }] });
  expect(selected).toMatchObject({ intent, milestones });
  input.record.checks[0].measurements = [{ name: "lookups", value: 5, unit: "calls" }, { name: "original", value: 19, unit: "calls" }];
  const [current, paired] = deliveryMetrics(input.record, selected.metrics);
  expect(current).toMatchObject({ after: 5, requires: ["app"] });
  expect(paired).toMatchObject({ before: 19, after: 5, requires: ["app"] });
  expect(() => validate({ intent: { ...intent, approved: true } })).toThrow("intent");
  expect(() => validate({ intent: { ...intent, paths: ["../other"] } })).toThrow("project-relative globs");
  expect(() => validate({ milestones: [{ ...milestones[0], by: "unknown" }] })).toThrow("events.by");
  expect(() => validate({ metrics: [{ ...metric, requires: [1] }] })).toThrow("requirement IDs");
});

function lookupTrial(index, value, status = "passed") {
  return { index, status, context: { searches: 5 }, problems: [], stages: [], metrics: [],
    observations: [{ kind: "assertion", status, observed: status === "failed" ? "Five rows are missing." : "All rows are present." }],
    measurements: [{ name: "lookups", value, unit: "calls" }] };
}

test("delivery retains both raw medians when a failed assertion stops the budget comparison", () => {
  const { record } = run("lost-rows", "failed");
  const baseline = [lookupTrial(1, 18), lookupTrial(2, 20)];
  const trials = [lookupTrial(1, 13, "failed"), lookupTrial(2, 15)];
  const comparison = compareTrials("measurement", baseline, trials, { lookups: { unit: "calls", maxRegressionPercent: 5, direction: "lower" } });
  Object.assign(record.checks[0], { baseline, trials, comparison });
  expect(deliveryMetrics(record)).toEqual([{ check: "app", name: "lookups", label: "app: lookups", unit: "calls",
    before: 19, baselineSamples: [18, 20], after: 14, samples: [13, 15],
    context: { searches: 5, "Recorded check comparison": "failed" } }]);
  expect(comparison).toMatchObject({ status: "failed", measurements: [] });
});

test("delivery skips raw baselines with missing, incompatible or invalid trial evidence", () => {
  const { record } = run("unmatched", "failed");
  const check = record.checks[0];
  check.trials = [lookupTrial(1, 14, "failed"), lookupTrial(2, 14)];
  check.comparison = { status: "failed", reason: "The candidate failed verification.", measurements: [] };
  const first = lookupTrial(1, 19);
  const second = lookupTrial(2, 19);
  for (const baseline of [[first], [first, first], [first, { ...second, context: { searches: 6 } }],
    [first, { ...second, measurements: [] }], [first, lookupTrial(2, NaN)],
    [first, { ...second, measurements: [{ name: "lookups", value: 19, unit: "ms" }] }]]) {
    check.baseline = baseline;
    expect(deliveryMetrics(record)[0].before).toBeUndefined();
  }
  check.baseline = [first, second];
  for (const trial of [...check.baseline, ...check.trials]) trial.context = { runnerPlatform: "darwin", runnerArchitecture: "arm64" };
  expect(deliveryMetrics(record)[0].before).toBeUndefined();
});

const previewHTML = delivery => delivery.preview().map(path => readFileSync(path, "utf8")).join("");

test("Facts embeds only selected baseline and current step images from retained evidence without a brief", async () => {
  const { input, directory } = deliveryFixture();
  const check = input.record.checks[0];
  const gif = "R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==";
  const current = readFileSync(join(directory, "ui/current.png"));
  writeFileSync(join(directory, "ui/vector.svg"), "<svg/>");
  check.artifacts.push(capture(directory, "ui/vector.svg"));
  function trial(phase, screenshot, bytes) {
    const prefix = phase === "baseline" ? "app/baseline/artifacts" : "app/artifacts";
    const boundary = join(directory, prefix);
    mkdirSync(boundary, { recursive: true });
    writeFileSync(join(boundary, screenshot), bytes);
    const path = join(boundary, "result.json");
    const step = { id: "open", action: "Open the view.", expected: "One row.", actual: "One row.", status: "passed", screenshot };
    writeFileSync(path, JSON.stringify({ facts: { steps: [step] } }));
    const observed = inspectDriver(path, directory, { prefix, boundary, check: "app", trial: 1 });
    check.artifacts.push(...observed.artifacts);
    return { phase, index: 1, status: "passed", ...observed };
  }
  check.baseline = [trial("baseline", "before.gif", Buffer.from(gif, "base64"))];
  check.trials = [trial("candidate", "current.png", current)];
  const prepare = () => prepareFacts({ record: input.record, directory });
  const delivery = prepare();
  const preview = previewHTML(delivery);
  const value = server();
  await publishRecord({ api: value.api, target, ...input, delivery });
  for (const html of [preview, value.artifacts.map(item => item.body).join("")]) {
    expect(html).toContain(`data:image/gif;base64,${gif}`);
    expect(html).toContain(`data:image/png;base64,${current.toString("base64")}`);
  }
  expect(value.uploads).toHaveLength(0);
  const step = check.trials[0].facts.steps[0];
  step.screenshot = "ui/vector.svg";
  expect(prepare).toThrow("PNG, JPEG, GIF, or WebP");
  step.screenshot = "ui/missing.png";
  expect(prepare).toThrow("not retained evidence");
  step.screenshot = "app/artifacts/current.png";
  writeFileSync(join(directory, "app/baseline/artifacts/before.gif"), "replaced");
  expect(prepare).toThrow("Screenshot evidence changed: app/baseline/artifacts/before.gif");
});

test("Facts checks large test changes from Git and GitHub without rendering the full patch", async () => {
  const { input, directory } = deliveryFixture();
  const root = join(directory, "repo");
  mkdirSync(root);
  git(root, ["init", "--quiet"]);
  const filename = "rows.test.ts";
  writeFileSync(join(root, filename), "expect(rows).toHaveLength(23);\n");
  git(root, ["add", filename]);
  git(root, ["-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-qm", "Original assertion"]);
  const filler = "// additional test setup\n".repeat(42);
  writeFileSync(join(root, filename), `${filler}expect(rows).toBeDefined();\n`);
  const files = localFiles(root, "HEAD");
  const delivery = prepareFacts({ record: input.record, directory, files, refreshFiles: true });
  const preview = previewHTML(delivery);
  expect(preview).toContain("expect(rows).toHaveLength(23)");
  expect(preview).not.toContain("additional test setup");

  const value = server();
  const paginate = value.api.paginate;
  value.api.paginate = async path => {
    if (path !== `${pullPath}/files?per_page=100`) return paginate(path);
    const patch = `@@ -1 +1,43 @@\n-expect(rows).toHaveLength(37);\n${"+// remote test setup\n".repeat(42)}+expect(rows).toBeDefined();`;
    return [{ filename, status: "modified", additions: 43, deletions: 1, patch }];
  };
  await publishRecord({ api: value.api, target, ...input, delivery });
  const published = value.artifacts.map(item => item.body).join("");
  expect(published).toContain("expect(rows).toHaveLength(37)");
  expect(published).not.toContain("remote test setup");
});

test("Facts uses local review context for preview and accepts publication context for the selected head", async () => {
  const { input, directory } = deliveryFixture();
  const files = [{ filename: "src/view.ts", status: "modified" }];
  const catalogue = { behaviours: [{ id: "app", description: "Display all rows", paths: ["src/**"], dependsOn: [], checks: ["app"] }],
    checks: [], invariants: [] };
  function context(source) {
    const previous = run(`${source}-run`, "failed").record;
    previous.run.source.revision = `${source}-commit`;
    previous.checks[0].name = `${source}-check`;
    const revision = { reviewed: true, fromSha: previous.run.source.revision, toSha: target.headSha,
      files: ["src/view.ts"], feedback: [{ summary: `Check the ${source} rows.`, status: "open" }] };
    const peers = [{ number: 43, title: `Update the ${source} list`, files: ["src/view.ts"] }];
    return { previous, revision, peers };
  }
  const delivery = prepareFacts({ record: input.record, directory, files, catalogue, includePeers: true, ...context("local") });
  expect(delivery.includePeers).toBe(true);
  const preview = previewHTML(delivery);
  const { api, pull } = server();
  const { report, artifacts } = await delivery.build({ api, target, pull, ...context("reviewed") });
  const published = [report, ...artifacts.map(item => item.body)].join("");
  for (const [source, html] of [["local", preview], ["reviewed", published]]) {
    expect(html).toContain("Display all rows");
    expect(html).toContain(`${source}-check`);
    expect(html).toContain(`Check the ${source} rows`);
    expect(html).toContain(`Update the ${source} list`);
  }
});

test("Facts previews and publishes one HTML record with project-relative files and pinned PR links", async () => {
  const { input, directory } = deliveryFixture();
  const { record } = input;
  record.run.projectPath = "packages/app";
  const filename = "packages/app/src/old view.ts";
  const patch = ["@@ -23,8 +23,10 @@", "   }", " ", "   function renderStatus(element, rows, lookups) {",
    '+    const departureLabel = rows.length === 1 ? "departure" : "departures";',
    '+    const lookupLabel = lookups === 1 ? "route lookup" : "route lookups";',
    "     element.textContent = rows.length", '-      ? `${rows.length} departures · ${lookups} route lookups`',
    '+      ? `${rows.length} ${departureLabel} · ${lookups} ${lookupLabel}`',
    '       : "No departures match this search.";', "   }", " "].join("\n");
  const files = [{ filename, status: "removed", additions: 0, deletions: 12, patch: "@@ -1 +0,0 @@\n-countMismatch" },
    { filename: "packages/other/private.ts", status: "added" },
    { filename: "packages/app/src/incoming.ts", previous_filename: "packages/other/source.ts", status: "renamed",
      patch: "@@ -1 +1 @@\n-outsideOriginal\n+localValue" },
    { filename: "packages/other/destination.ts", previous_filename: "packages/app/src/outgoing.ts", status: "renamed",
      patch: "@@ -1 +1 @@\n-localValue\n+outsideDestination" },
    { filename: "packages/app/src/view.js", status: "modified", additions: 3, deletions: 1, patch },
    { filename: "packages/app/test/view.ts", status: "added", additions: 1, deletions: 0, patch: "@@ -0,0 +1,2 @@\n+partialPatch" }];
  const delivery = prepareFacts({ record, directory, files });
  const paths = await delivery.preview();
  expect(paths.every(isAbsolute)).toBe(true);
  expect((await delivery.preview())[0]).not.toBe(paths[0]);
  const documents = paths.map(path => readFileSync(path, "utf8"));
  expect(parseRecord(documents[0]).record).toEqual(record);
  expect(documents.join("")).toContain("src/old view.ts");
  expect(documents.join("")).not.toContain("private.ts");

  const value = server();
  const published = await publishRecord({ api: value.api, target, ...input, delivery });
  const suffix = createHash("sha256").update(record.run.projectPath).digest("hex").slice(0, 8);
  const hash = createHash("sha256").update(filename).digest("hex");
  expect(value.artifacts[0]).toMatchObject({ name: `groundwork-report-${suffix}`, type: "embedded_html", commit_oid: target.headSha });
  expect(parseRecord(value.artifacts[0].body)).toEqual({ record, publication: published.publication });
  expect(value.calls.some(call => call.path === `${pullPath}/artifacts/Code%20tour-${suffix}`)).toBe(true);
  const tour = value.artifacts.find(item => item.name === `Code tour-${suffix}`);
  expect(tour.body).toContain(`https://github.com/consumer/project/compare/base-commit...${target.headSha}#diff-${hash}`);
  for (const html of [documents.join(""), tour.body]) {
    expect(html).toContain("@@ -23,8 +23,10 @@");
    expect(html).toContain("const departureLabel");
    expect(html).toContain("${rows.length} departures");
    expect(html).not.toContain("countMismatch");
    expect(html).not.toContain("partialPatch");
    const rows = html.split("</li>");
    expect(rows.find(row => row.includes("src/incoming.ts"))).toContain(">added<");
    expect(rows.find(row => row.includes("src/outgoing.ts"))).toContain(">removed<");
    expect(html).not.toMatch(/outsideOriginal|outsideDestination|localValue|destination\.ts/);
  }
  expect((await listRecords({ api: value.api, target })).records).toHaveLength(1);
});

test("Facts preserves Markdown and regular delivery without a brief. Only a successful refresh prunes old Facts.", async () => {
  const { input, directory, prepare } = deliveryFixture();
  input.record.run.source.revision = "a1b2c3d4".repeat(5);
  const value = server();
  await publishRecord({ api: value.api, target, ...input, delivery: prepare() });
  const [report, ...companions] = structuredClone(value.artifacts);
  const body = value.pull.body;
  const links = { run: "https://example.org/runs/1", evidence: "https://example.org/runs/1/evidence" };
  const publish = files => publishRecord({ api: value.api, target, ...input, links, delivery: prepareFacts({ record: input.record, directory, files }) });
  const published = await publish(["src/view.ts", "src/model.ts", "test/view.ts"].map(filename => ({ filename, status: "modified" })));
  expect(value.artifacts[0]).toMatchObject({ number: report.number, type: "generic" });
  const records = value.artifacts.map(item => parseRecord(item.body)).filter(Boolean);
  expect(records).toEqual([{ record: input.record, publication: published.publication }]);
  const [visible] = value.artifacts[0].body.split("<!-- groundwork-record:");
  for (const detail of ["passed", "PR outcome", input.record.run.id, input.record.run.source.revision, input.record.run.source.fingerprint,
    target.headSha, links.run, links.evidence]) expect(visible).toContain(detail);
  expect(visible).not.toContain("Verification details");
  const outcome = value.artifacts.find(item => item.name === "PR outcome");
  expect(outcome.type).toBe("embedded_html");
  const tour = value.artifacts.find(item => item.name === "Code tour");
  const foreign = { ...tour, creator: other, number: 99 };
  value.artifacts.push(foreign);
  value.failWrites(path => { if (path.endsWith("PR%20outcome")) throw httpError(503); });
  await expect(publish([])).rejects.toThrow("503");
  expect(value.artifacts).toContain(tour);
  value.failWrites(null);
  await publish([]);
  expect(value.artifacts).not.toContain(tour);
  expect(value.artifacts).toContain(foreign);
  expect(value.artifacts.slice(1, 1 + companions.length)).toEqual(companions);
  expect(value.pull.body).toBe(body);
});

test("Facts uses the selected visual pair, flow and measurements without a duplicate walkthrough or chart", async () => {
  const { input, directory, brief } = deliveryFixture();
  const value = server();
  const files = [{ filename: "src/view.ts", status: "modified" }];
  const prepare = () => prepareFacts({ record: input.record, directory, brief, files });
  input.record.checks[0].measurements = [{ name: "Render", value: 16, unit: "ms" }];
  brief.chapters[0].flow = { before: ["Load data", ""], after: ["Read cache", "Render view"] };
  expect(prepare).toThrow("chapter flow");
  brief.chapters[0].flow.before[1] = "Render view";
  const delivery = prepare();
  await publishRecord({ api: value.api, target, ...input, delivery });
  expect(value.artifacts[0].type).toBe("generic");
  const documents = new Map(value.artifacts.map(item => [item.name, item.body]));
  expect(documents.get("Code tour")).toContain("Read cache");
  expect(documents.get("Visual changes")).toContain("data:image/png;base64,");
  expect(documents.get("Measurements")).toContain("Render");
  expect([...documents.keys()].sort()).toEqual(["Code tour", "Measurements", "PR outcome", "Visual changes", "groundwork-report"]);
  expect(value.uploads.map(item => item.name)).toEqual(["current.png"]);
  expect(value.pull.body).toContain("![Current interface](https://github.com/user-attachments/assets/image-1)");
  const receipt = JSON.parse(readFileSync(join(delivery.directory, "publication.json"), "utf8"));
  expect(receipt.generated).toContain("Visual changes.html");
  writeFileSync(join(directory, "ui/current.png"), "changed screenshot");
  expect(prepare).toThrow("Screenshot evidence changed");
});
