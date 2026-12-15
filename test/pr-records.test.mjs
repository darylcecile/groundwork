import { afterEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assess, capture } from "../lib/model.mjs";
import { prepareDelivery } from "../lib/pr-delivery.mjs";
import { createDescription } from "../lib/pr-description.mjs";
import { makeRecord, parseRecord, renderRecord } from "../lib/report.mjs";
import { listRecords, publishRecord, statusContext } from "../lib/pr-records.mjs";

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
  expect(artifact.artifacts[0].type).toBe("embedded_html");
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

test.each(["paired", "current-only"])("delivery defaults to HTML and publishes %s screenshots in stable slots and the description", async mode => {
  const value = server();
  const fixture = deliveryFixture();
  delete fixture.brief.reportFormat;
  if (mode === "current-only") delete fixture.brief.visuals[0].before;
  const delivery = fixture.prepare();
  const published = await publishRecord({ api: value.api, target, ...fixture.input, delivery });
  expect(value.artifacts.map(item => [item.name, item.type, item.commit_oid])).toEqual([
    ["groundwork-report", "embedded_html", target.headSha], ["groundwork-visual", "embedded_html", target.headSha],
    ["groundwork-walkthrough", "generic", target.headSha],
  ]);
  expect(parseRecord(value.artifacts[0].body).record).toEqual(fixture.input.record);
  expect(value.artifacts[1].body).toContain("data:image/png;base64,");
  expect(value.artifacts[1].body).toContain('alt="Current interface"');
  const imageCount = mode === "paired" ? 2 : 1;
  expect(value.artifacts[1].body.match(/<img\b/g)).toHaveLength(imageCount);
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

test.each(["html", "markdown"])("report-only updates retain the %s report number, history, companions and description links", async reportFormat => {
  const value = server();
  const fixture = deliveryFixture(reportFormat);
  await publishRecord({ api: value.api, target, ...fixture.input, delivery: fixture.prepare() });
  const report = structuredClone(value.artifacts[0]);
  const companions = structuredClone(value.artifacts.slice(1));
  const description = value.pull.body;
  const uploads = value.uploads.length;
  value.calls.length = 0;
  await publishRecord({ api: value.api, target, ...run("report-refresh", "failed", "2026-11-16T13:00:00Z") });
  expect(value.artifacts[0]).toMatchObject({ number: report.number, type: report.type, commit_oid: target.headSha });
  expect(parseRecord(value.artifacts[0].body).record.run.id).toBe("report-refresh");
  expect(value.versions.get(report.number)).toHaveLength(2);
  expect(value.artifacts.slice(1)).toEqual(companions);
  expect(value.pull.body).toBe(description);
  expect(value.uploads).toHaveLength(uploads);
  expect(value.calls.some(call => call.method === "DELETE" || call.method === "PATCH")).toBe(false);
  for (const artifact of value.artifacts) expect(description).toContain(`${value.pull.html_url}/artifacts/${artifact.number}`);
});

test.each(["html", "markdown"])("a text-only brief inherits %s and prunes only omitted owned companions", async reportFormat => {
  const value = server();
  const fixture = deliveryFixture(reportFormat);
  await publishRecord({ api: value.api, target, ...fixture.input, delivery: fixture.prepare() });
  const report = structuredClone(value.artifacts[0]);
  const visual = value.artifacts.find(item => item.name === "groundwork-visual");
  const foreign = { ...visual, id: 9000, number: 90, creator: other };
  value.artifacts.push(foreign);
  delete fixture.brief.reportFormat;
  delete fixture.brief.hero;
  fixture.brief.visuals = [];
  fixture.brief.chapters[0].visuals = [];
  const input = run("text-only", "passed", "2026-11-16T13:00:00Z");
  const delivery = prepareDelivery({ brief: fixture.brief, record: input.record, directory: fixture.directory, changedPaths: ["src/view.ts"] });
  expect(delivery.reportFormat).toBeUndefined();
  const published = await publishRecord({ api: value.api, target, ...input, delivery });
  expect(published.status).toBe("success");
  expect(value.artifacts[0]).toMatchObject({ number: report.number, type: report.type });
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

test.each(["before", "after"])("delivery validates changed files and retained %s image hashes and content before publication", side => {
  const fixture = deliveryFixture();
  if (side === "after") delete fixture.brief.visuals[0].before;
  fixture.brief.chapters[0].files = ["src/unchanged.ts"];
  expect(fixture.prepare).toThrow("changed project-relative paths");
  fixture.brief.chapters[0].files = ["src/view.ts"];
  fixture.brief.chapters[0].visuals = [];
  expect(fixture.prepare).toThrow("Reference a selected visual in at least one walkthrough chapter.");
  fixture.brief.chapters[0].visuals = ["interface"];
  const imagePath = fixture.brief.visuals[0][side].path;
  writeFileSync(join(fixture.directory, imagePath), "changed screenshot");
  expect(fixture.prepare).toThrow("Screenshot evidence changed");
  Object.assign(fixture.input.record.checks[0].artifacts.find(item => item.path === imagePath), capture(fixture.directory, imagePath));
  expect(fixture.prepare).toThrow("Screenshot must be a PNG, JPEG, GIF, or WebP image");
});
