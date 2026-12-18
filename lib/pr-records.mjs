import { createHash } from "node:crypto";
import { assess, ensure, safePath, statusOf, text, validateAssessment } from "./model.mjs";
import { parseRecord, renderRecord, validateRecord } from "./report.mjs";
import { renderReportHTML } from "./artifact-views.mjs";
import { requestGitHub as request } from "./github.mjs";
import { matchesDescriptionRequest, updateDescription } from "./pr-description.mjs";

export const statusContext = "groundwork/verification";
const stateOf = status => status === "passed" ? "success" : status === "failed" ? "failure" : "error";
const identity = author => author?.id ?? author?.node_id;
const sameAuthor = (left, right) => identity(left) !== undefined && identity(left) === identity(right);
const scope = record => record.run.projectPath ? `-${runKey(record.run.projectPath).slice(0, 8)}` : "";
const commentMarker = (record, author) => `<!-- groundwork-publication:${identity(author)}${scope(record)} -->`;
const runTime = (record, publication) => Date.parse(record.run.startedAt || record.run.finishedAt || publication?.publishedAt || "") || 0;
const runKey = id => createHash("sha256").update(id).digest("hex").slice(0, 16);

function statusHistory(statuses) {
  const attempts = new Map();
  for (const status of statuses) {
    if (status.context !== statusContext) continue;
    const match = status.description?.match(/\[gw:([a-f0-9]{16}):(\d+)\]$/);
    if (!match) continue;
    const attempt = { key: match[1], time: Number(match[2]) };
    const previous = attempts.get(attempt.key);
    if (previous) previous.attempt.time = Math.min(previous.attempt.time, attempt.time);
    else attempts.set(attempt.key, { status, attempt });
  }
  return [...attempts.values()];
}

function paths(target) {
  ensure(typeof target.owner === "string" && typeof target.repo === "string" && Number.isSafeInteger(target.number) && target.number > 0,
    "A PR target needs owner, repo, and number.");
  const repository = `/repos/${encodeURIComponent(target.owner)}/${encodeURIComponent(target.repo)}`;
  return { repository, pull: `${repository}/pulls/${target.number}`, comments: `${repository}/issues/${target.number}/comments` };
}

function unavailable(error) {
  const status = error.status ?? error.response?.status;
  const headers = error.headers ?? error.response?.headers ?? {};
  const message = error.data?.message ?? error.response?.data?.message ?? error.message ?? "";
  const unsupported = [404, 405, 501].includes(status) || (status === 403 && /preview.*(unavailable|disabled)|not enabled|not supported/i.test(message));
  return unsupported && headers["x-ratelimit-remaining"] !== "0" && !headers["retry-after"] &&
    !/rate limit|abuse|bad credentials|authentication/i.test(message);
}

function unavailableWrite(error) {
  const status = error.status ?? error.response?.status;
  const message = error.data?.message ?? error.response?.data?.message ?? error.message ?? "";
  return unavailable(error) && ([405, 501].includes(status) || /preview.*(unavailable|disabled)|not enabled|not supported/i.test(message));
}

function itemUrl(item, pull) {
  if (Number.isSafeInteger(item.number)) return `${pull.html_url}/artifacts/${item.number}`;
  return item.html_url || item.permalink || pull.html_url;
}

async function readRecords(api, target, pull, withHistory = false) {
  const path = paths(target);
  let artifactsAvailable = true;
  const diagnostics = [];
  const [artifacts, comments] = await Promise.all([
    api.paginate(`${path.pull}/artifacts?commit_oid=all&per_page=100`).catch(error => {
      if (!unavailable(error)) throw error;
      artifactsAvailable = false;
      diagnostics.push(`PR artifacts are unavailable (HTTP ${error.status ?? error.response?.status}); reading comments.`);
      return [];
    }),
    api.paginate(`${path.comments}?per_page=100`),
  ]);
  const retainedArtifacts = [...artifacts];
  if (withHistory) {
    for (const artifact of artifacts) {
      if (!Number.isSafeInteger(artifact.number) || !parseRecord(artifact.body || "")) continue;
      let page = 1;
      let hasNext = true;
      while (hasNext) {
        const { data } = await request(api, "GET", `${path.pull}/artifacts/${artifact.number}?per_page=100&page=${page}`);
        ensure(Array.isArray(data.versions), "GitHub did not return retained artifact versions.");
        for (const version of data.versions) retainedArtifacts.push({ ...artifact, ...version,
          updated_at: version.created_at, creator: artifact.creator });
        hasNext = data.has_next_page === true;
        page++;
      }
    }
  }
  const records = [];
  for (const [type, items] of [["artifact", retainedArtifacts], ["comment", comments]]) {
    for (const item of items) {
      const parsed = parseRecord(item.body || "");
      if (!parsed) {
        if (item.body?.includes("<!-- groundwork-record:")) diagnostics.push(`Malformed Groundwork record in ${type} ${item.id}.`);
        continue;
      }
      const { record, publication } = parsed;
      const author = type === "artifact" ? item.creator : item.user;
      const source = { type, id: item.id, number: item.number, version: item.version, name: item.name, url: itemUrl(item, pull), author,
        ...(item.commit_oid ? { commitOid: item.commit_oid } : {}),
        updatedAt: item.updated_at || item.created_at || null };
      const matchingTarget = publication?.repository === `${target.owner}/${target.repo}` && publication?.pullRequest === target.number;
      const current = matchingTarget && publication.headSha === pull.head.sha;
      const problems = [];
      if (!matchingTarget) problems.push("This record is not bound to this PR.");
      else if (!current) problems.push(`Historical record: PR head is now ${pull.head.sha}.`);
      if (publication?.sourceMatches === false) problems.push("The published assessment does not establish a match to the pushed PR source.");
      const status = statusOf([record.status, publication?.status],
        publication?.sourceMatches === true && record.run.finishedAt ? [] : ["Unverified source or incomplete run"]);
      const entry = { record, publication, source, current, status, diagnostics: problems };
      const previousIndex = records.findIndex(item => sameAuthor(item.source.author, author) && item.record.run.id === record.run.id);
      if (previousIndex < 0) records.push(entry);
      else {
        const previous = records[previousIndex];
        const updated = Date.parse(source.updatedAt || "") || 0;
        const previousUpdated = Date.parse(previous.source.updatedAt || "") || 0;
        const newerVersion = source.version !== undefined && previous.source.version !== undefined && source.version > previous.source.version;
        if (type !== previous.source.type ? type === "comment" : updated > previousUpdated || (updated === previousUpdated && newerVersion)) records[previousIndex] = entry;
      }
    }
  }
  records.sort((left, right) => runTime(right.record, right.publication) - runTime(left.record, left.publication));
  return { records, diagnostics, artifactsAvailable, artifacts, comments };
}

export async function listRecords({ api, target }) {
  const path = paths(target);
  const pull = (await request(api, "GET", path.pull)).data;
  const [{ records, diagnostics }, statuses] = await Promise.all([
    readRecords(api, target, pull, true),
    api.paginate(`${path.repository}/commits/${encodeURIComponent(pull.head.sha)}/statuses?per_page=100`),
  ]);
  const commitStatus = statuses.find(item => item.context === statusContext) || null;
  return { pull, records, diagnostics, commitStatus };
}

function newerAttempt(existing, history, record, attempt) {
  const newerRecord = existing.records.find(item => item.current && item.record.run.id !== record.run.id &&
    runTime(item.record, item.publication) > attempt.time);
  const newerStatus = history.filter(item => item.attempt.key !== attempt.key && item.attempt.time > attempt.time)
    .sort((left, right) => right.attempt.time - left.attempt.time)[0];
  if (newerStatus && (!newerRecord || newerStatus.attempt.time >= runTime(newerRecord.record, newerRecord.publication))) {
    return { state: newerStatus.status.state, url: newerStatus.status.target_url, attempt: newerStatus.attempt };
  }
  if (newerRecord) return { state: stateOf(newerRecord.status), url: newerRecord.source.url,
    attempt: { key: runKey(newerRecord.record.run.id), time: runTime(newerRecord.record, newerRecord.publication) } };
  return null;
}

const artifactMarker = record => `<!-- groundwork-artifact:v1 ${JSON.stringify({ projectPath: record.run.projectPath || "", runId: record.run.id }).replaceAll("<", "\\u003c")} -->`;
function managed(item, record) {
  const parsed = parseRecord(item.body || "");
  if (parsed) return (parsed.record.run.projectPath || "") === (record.run.projectPath || "");
  const marker = item.body?.match(/<!-- groundwork-artifact:v1 (.+) -->/);
  if (!marker) return false;
  try { return JSON.parse(marker[1]).projectPath === (record.run.projectPath || ""); } catch { return false; }
}

class PublicationStopped extends Error {
  constructor(result) {
    super(result.skipped);
    this.result = result;
  }
}

async function currentPublication({ api, target, pull, record, attempt, expectedRequest }) {
  const path = paths(target);
  if (pull.head.sha !== target.headSha) {
    throw new PublicationStopped({ skipped: "The PR has a newer head commit.", pullUrl: pull.html_url });
  }
  if (expectedRequest && !matchesDescriptionRequest(pull, expectedRequest, { runId: record.run.id, headSha: target.headSha })) {
    throw new PublicationStopped({ skipped: "The PR request changed after this verification run.", pullUrl: pull.html_url });
  }
  const history = statusHistory(await api.paginate(`${path.repository}/commits/${encodeURIComponent(target.headSha)}/statuses?per_page=100`));
  if (!runTime(record)) attempt.time = history.find(item => item.attempt.key === attempt.key)?.attempt.time || attempt.time;
  let newer = newerAttempt({ records: [] }, history, record, attempt);
  let existing;
  if (!newer) {
    existing = await readRecords(api, target, pull);
    newer = newerAttempt(existing, history, record, attempt);
  }
  if (newer) {
    throw new PublicationStopped({ skipped: "A newer verification attempt already exists. Publication stopped.",
      superseded: true, status: newer.state, url: newer.url, pullUrl: pull.html_url });
  }
  return existing;
}

function ownedArtifact(existing, name, principal, record) {
  const previous = existing.artifacts.find(item => item.name === name && sameAuthor(item.creator, principal));
  ensure(!previous || managed(previous, record), `The caller-owned slot ${name} is used by another document.`);
  return previous;
}

function reportSlot(existing, name, principal, record, requestedFormat, defaultFormat = "markdown") {
  const previous = ownedArtifact(existing, name, principal, record);
  const existingFormat = previous?.type === "embedded_html" ? "html" : "markdown";
  const format = requestedFormat ?? (previous ? existingFormat : defaultFormat);
  ensure(!previous || format === existingFormat,
    `The existing report is ${existingFormat}. Use reportFormat: "${existingFormat}" to update it and retain its identity and history.`);
  return { previous, format, type: format === "html" ? "embedded_html" : "generic" };
}

// Only the optional context reads use this boundary. Publication still requires independent freshness and ownership checks.
async function supplemental(api, path, query) {
  const method = query ? "POST" : "GET";
  const response = await request(api, method, path, query).catch(() => null);
  if (query && response?.data?.errors?.length) return null;
  return response;
}

function humanReview(review, author) {
  const user = review?.user;
  if (user?.type !== "User" || (!identity(user) && !text(user.login))) return false;
  if (review.is_copilot_code_review || review.performed_via_github_app || /\[bot\]$/i.test(user.login)) return false;
  if (sameAuthor(user, author) || (user.node_id && user.node_id === author?.node_id)) return false;
  if (text(user.login) && user.login.toLowerCase() === author?.login?.toLowerCase()) return false;
  return Boolean(review.submitted_at) && ["APPROVED", "COMMENTED", "CHANGES_REQUESTED"].includes(review.state);
}

async function lastReview(api, pullPath, author) {
  // REST orders reviews from oldest to newest. Inspect at most two recent pages, including a possible tail of bot comments.
  const path = `${pullPath}/reviews?per_page=100`;
  const first = await supplemental(api, path);
  const last = Number(first?.headers?.link?.match(/[?&]page=(\d+)[^>]*>;\s*rel="last"/)?.[1] ?? 1);
  if (!Number.isSafeInteger(last) || last < 1) return;
  for (let page = last; page >= Math.max(1, last - 1); page--) {
    const response = page === 1 ? first : await supplemental(api, `${path}&page=${page}`);
    if (!Array.isArray(response?.data) || (page === last && /rel="next"/.test(response.headers?.link))) return;
    const reviews = response.data.filter(item => humanReview(item, author));
    if (!reviews.length) continue;
    const sha = reviews.at(-1).commit_id;
    if (!text(sha)) return;
    const ids = new Set(reviews.filter(item => item.commit_id === sha && text(item.node_id)).map(item => item.node_id));
    return { sha, ids };
  }
}

function matchesHistory(entry, record, publication, reviewedSha) {
  const prior = entry?.publication;
  if (prior?.sourceMatches !== true || !text(prior.headSha) || prior.headSha === publication.headSha) return false;
  if (reviewedSha && prior.headSha !== reviewedSha) return false;
  if (prior.repository !== publication.repository || prior.pullRequest !== publication.pullRequest || !sameAuthor(prior.publisher, publication.publisher)) return false;
  const { run } = entry.record;
  if (run.id === record.run.id || !run.finishedAt || !run.source || (run.projectPath || "") !== (record.run.projectPath || "")) return false;
  return (!run.headSha || run.headSha === prior.headSha) && (!run.repository || run.repository === prior.repository) &&
    (!run.pullRequest || run.pullRequest === prior.pullRequest) && (!prior.testedSha || prior.testedSha === run.source.revision);
}

async function retainedBaseline({ api, path, existing, report, record, publication }, reviewedSha) {
  const matches = entry => matchesHistory(entry, record, publication, reviewedSha);
  const candidates = existing.records.filter(item => sameAuthor(item.source.author, publication.publisher) && matches(item) &&
    (!item.source.commitOid || item.source.commitOid === item.publication.headSha));
  // Retries replace the current slot. A report for another head can also hide the one the reviewer saw.
  if (Number.isSafeInteger(report?.number) && !candidates.some(item => item.source.number === report.number)) {
    const response = await supplemental(api, `${path.pull}/artifacts/${report.number}?per_page=100&page=1`);
    const data = response?.data;
    if (data?.artifact && (data.artifact.number !== report.number || !sameAuthor(data.artifact.creator, publication.publisher))) return;
    for (const version of data?.versions ?? []) {
      const entry = parseRecord(version.body);
      if (!matches(entry) || (version.commit_oid && version.commit_oid !== entry.publication.headSha)) continue;
      candidates.push({ ...entry, source: { updatedAt: version.created_at } });
      break; // Retained versions are newest first.
    }
    // A busy PR can retain many retries. Ask for the reviewed commit instead of walking older pages.
    if (!candidates.length && reviewedSha && data?.has_next_page) {
      const result = await supplemental(api, `${path.pull}/artifacts?commit_oid=${encodeURIComponent(reviewedSha)}&per_page=100`);
      const artifact = result?.data?.find(item => item.number === report.number && item.commit_oid === reviewedSha &&
        sameAuthor(item.creator, publication.publisher));
      const entry = parseRecord(artifact?.body);
      if (matches(entry)) return entry;
    }
  }
  const date = item => Date.parse(item.source.updatedAt || item.publication.publishedAt) || 0;
  return candidates.sort((left, right) => date(right) - date(left))[0];
}

function relativePath(path, project) {
  const prefix = project ? `${project}/` : "";
  if (safePath(path) && !/[\u0000-\u001f\u007f]/.test(path) && path.startsWith(prefix)) return path.slice(prefix.length);
}

async function changedFiles(api, repository, project, fromSha, toSha) {
  const response = await supplemental(api, `${repository}/compare/${encodeURIComponent(fromSha)}...${encodeURIComponent(toSha)}?per_page=1`);
  const diff = response?.data;
  // GitHub returns the merge-base diff and at most 300 files. Do not present a partial or rebased diff as exact.
  if (!Array.isArray(diff?.files) || diff.files.length >= 300 || diff.merge_base_commit?.sha !== fromSha) return;
  return [...new Set(diff.files.flatMap(file => [file.filename, file.previous_filename])
    .map(path => relativePath(path, project)).filter(Boolean))];
}

function threadFeedback(threads, project, ids) {
  const feedback = [];
  for (const thread of threads?.nodes ?? []) {
    const review = thread?.comments?.nodes?.[0]?.pullRequestReview;
    const path = relativePath(thread?.path, project);
    if (!path || !ids.has(review?.id)) continue;
    const location = thread.originalLine ? `${path}:${thread.originalLine}` : path;
    let status = "unknown";
    let summary = `Review thread on ${location}.`;
    if (thread.isResolved === false) status = "open";
    if (thread.isResolved === true) {
      if (thread.resolutionReason === "ADDRESSED") status = "addressed";
      else if (thread.resolutionReason === "WONT_FIX") summary += " The requested change was declined.";
      else if (thread.resolutionReason === "INVALID") summary += " The thread was marked as invalid.";
      else summary += " The thread was resolved without a recorded reason.";
    }
    feedback.push({ summary, status });
  }
  if (!ids.size || !threads?.nodes || threads.pageInfo?.hasPreviousPage) feedback.push({ summary: "Some review threads are unavailable.", status: "unknown" });
  return feedback;
}

function peerOverlap(repository, target, project) {
  if (!repository?.pullRequest?.files?.nodes || !repository.pullRequests?.nodes) return;
  const paths = pull => (pull?.files?.nodes ?? []).map(file => relativePath(file?.path, project)).filter(Boolean);
  const current = new Set(paths(repository.pullRequest));
  const peers = [];
  for (const peer of repository.pullRequests.nodes) {
    if (!Number.isSafeInteger(peer?.number) || peer.number <= 0 || peer.number === target.number || !text(peer.title)) continue;
    const files = paths(peer).filter(path => current.has(path));
    if (files.length) peers.push({ number: peer.number, title: peer.title, files });
  }
  return peers;
}

async function discussions({ api, target, pull, record, includePeers }, revision, reviewIds) {
  const threads = revision?.reviewed && pull.review_comments > 0;
  if (!threads && !includePeers) return;
  const query = `query($owner:String!, $repo:String!, $number:Int!) {
    repository(owner:$owner, name:$repo) {
      pullRequest(number:$number) {
        headRefOid
        ${threads ? `reviewThreads(last:50) { pageInfo { hasPreviousPage } nodes {
          path originalLine isResolved resolutionReason
          comments(first:1) { nodes { pullRequestReview { id } } }
        } }` : ""}
        ${includePeers ? "files(first:100) { nodes { path } }" : ""}
      }
      ${includePeers ? `pullRequests(states:[OPEN], first:10, orderBy:{field:UPDATED_AT,direction:DESC}) {
        nodes { number title files(first:100) { nodes { path } } }
      }` : ""}
    }
  }`;
  const { owner, repo, number } = target;
  const response = await supplemental(api, "/graphql", { query, variables: { owner, repo, number } });
  const repository = response?.data?.data?.repository;
  const current = repository?.pullRequest?.headRefOid === target.headSha;
  const project = record.run.projectPath;
  if (threads) revision.feedback = threadFeedback(current && repository.pullRequest.reviewThreads, project, reviewIds);
  if (includePeers && current) return peerOverlap(repository, target, project);
}

async function revisionHistory(options) {
  const { api, path, existing, pull, record, publication } = options;
  // A complete PR response includes review_comments, even when there are only approvals.
  if (!Number.isInteger(pull.review_comments) && !pull.node_id && !existing.records.some(item => matchesHistory(item, record, publication))) return {};
  const review = await lastReview(api, path.pull, pull.user);
  const reviewedSha = review?.sha;
  const toSha = publication.headSha;
  if (reviewedSha === toSha) return {};
  const prior = await retainedBaseline(options, reviewedSha);
  const fromSha = reviewedSha || prior?.publication.headSha;
  if (!fromSha) return {};
  const revision = { fromSha, toSha, reviewed: Boolean(reviewedSha) };
  const files = await changedFiles(api, path.repository, record.run.projectPath, fromSha, toSha);
  if (files) revision.files = files;
  if (!prior) return { revision, reviewIds: review?.ids };
  let previous = prior.record;
  // A matching local run can predate the commit that published the same content.
  if (!previous.run.headSha && (previous.run.source.dirty || previous.run.source.revision !== fromSha)) {
    previous = { ...previous, run: { ...previous.run, headSha: fromSha } };
  }
  return { previous, revision, reviewIds: review?.ids };
}

async function factsHistory(options) {
  const { reviewIds, ...context } = await revisionHistory(options);
  const peers = await discussions(options, context.revision, reviewIds);
  if (peers) context.peers = peers;
  return context;
}

const deliverySlots = ["groundwork-visual", "groundwork-metrics", "groundwork-walkthrough"];

async function publicationBundle(delivery, record, options) {
  const { format, links, publication, artifactsAvailable } = options;
  if (delivery?.factsSlots && artifactsAvailable) return delivery.build(options);
  const render = format === "html" ? renderReportHTML : renderRecord;
  const report = render(record, { publication, links });
  delivery?.retain(`groundwork-report.${format === "html" ? "html" : "md"}`, report);
  const bundle = delivery && artifactsAvailable ? await delivery.build(options) : { artifacts: [] };
  return { ...bundle, report };
}

export async function publishRecord({ api, target, record, assessment, status = assessment?.status, sourceMatches, links = {}, expectedRequest = null,
  delivery = null, deliveryError = null }) {
  validateRecord(record);
  const evaluated = assess(validateAssessment(assessment));
  ensure(["passed", "failed", "inconclusive"].includes(status), "Publication needs an authoritative verification verdict.");
  ensure(typeof target.headSha === "string" && target.headSha.length > 0, "Publication needs the expected PR head SHA.");
  const path = paths(target);
  const statusPath = `${path.repository}/statuses/${encodeURIComponent(target.headSha)}`;
  let pull;
  let existing;
  const published = [];
  const attempt = { key: runKey(record.run.id), time: runTime(record) || Date.now() };
  const setStatus = (state, description, url = pull?.html_url || target.url) => request(api, "POST", statusPath,
    { state, context: statusContext, description: `${description} [gw:${attempt.key}:${attempt.time}]`, ...(url ? { target_url: url } : {}) });
  // These checks stop detected supersession. The API has no atomic read/write transaction.
  const refresh = async () => {
    pull = (await request(api, "GET", path.pull)).data;
    expectedRequest ||= { title: pull.title || "", body: pull.body || "" };
    existing = await currentPublication({ api, target, pull, record, attempt, expectedRequest });
  };
  const stopped = (error, failure) => {
    const result = { ...error.result, artifacts: published };
    if (failure) result.error = failure.message;
    delivery?.save(result);
    return result;
  };
  try {
    await refresh();
    const pending = await setStatus("pending", "Publishing verification record");
    const principal = pending.data.creator;
    ensure(identity(principal) !== undefined, "The pending commit status did not identify its publishing principal.");
    if (deliveryError) throw deliveryError;
    if (delivery) ensure(sourceMatches === true && record.run.finishedAt,
      "PR delivery requires a completed run that matches the clean pushed PR source.");
    const problems = [...evaluated.problems];
    if (sourceMatches !== true) problems.push("The verified source does not match the clean pushed PR source.");
    if (!record.run.finishedAt) problems.push("The verification run did not finish.");
    const outcome = statusOf([record.status, status, evaluated.status], problems);
    const previousRecord = existing.records.find(item => sameAuthor(item.source.author, principal) && item.record.run.id === record.run.id);
    const publication = {
      repository: `${target.owner}/${target.repo}`, pullRequest: target.number,
      headSha: target.headSha, testedSha: record.run.testedSha || record.run.source?.revision || null,
      publishedAt: previousRecord?.publication?.publishedAt || new Date(runTime(record) ? Date.now() : attempt.time).toISOString(),
      publisher: { id: identity(principal), login: principal.login },
      status: outcome, sourceMatches: sourceMatches === true,
      assessment: { status: outcome, coverage: evaluated.coverage, problems },
    };
    attempt.time = runTime(record, publication);
    const suffix = scope(record);
    const name = `groundwork-report${suffix}`;
    const defaultFormat = delivery?.factsSlots ? "html" : "markdown";
    const { format, type, previous: report } = reportSlot(existing, name, principal, record, delivery?.reportFormat, defaultFormat);
    const { artifactsAvailable } = existing;
    const options = { api, target, pull, publication, links, format, suffix, artifactsAvailable };
    if (delivery?.factsSlots && artifactsAvailable) {
      const history = await factsHistory({ ...options, path, existing, report, record, includePeers: delivery.includePeers === true });
      Object.assign(options, history);
    }
    const bundle = await publicationBundle(delivery, record, options);
    const marker = commentMarker(record, principal);
    const ownComments = () => existing.comments.filter(comment => sameAuthor(comment.user, principal) &&
      comment.body?.startsWith("<!-- groundwork-publication:") && managed(comment, record));
    await refresh();
    const { previous } = reportSlot(existing, name, principal, record, format);
    let transport;
    let saved;
    if (existing.artifactsAvailable && (!delivery || artifactsAvailable)) {
      try {
        saved = await request(api, "PUT", `${path.pull}/artifacts/${encodeURIComponent(name)}`, { type, body: bundle.report, commit_oid: target.headSha });
        transport = "artifact";
      } catch (error) {
        if (previous || !unavailableWrite(error)) throw error;
      }
    }
    if (!saved) {
      await refresh();
      const comments = ownComments();
      const previousComment = comments.find(comment => comment.body.startsWith(marker)) || comments.at(-1);
      transport = "comment";
      const fallbackBody = `${marker}\n${renderRecord(record, { publication, links })}`;
      if (previousComment) saved = await request(api, "PATCH", `${path.repository}/issues/comments/${previousComment.id}`, { body: fallbackBody });
      else saved = await request(api, "POST", path.comments, { body: fallbackBody });
    }
    const url = itemUrl(saved.data, pull);
    published.push({ name, label: "Verification report", type, transport, url });
    ensure(transport === "artifact" || !delivery,
      "PR artifacts are unavailable. The report comment was saved, but delivery artifacts are still pending. Retry publication when the preview is available.");
    for (const artifact of bundle.artifacts) {
      await refresh();
      const slot = `${artifact.name}${suffix}`;
      const previous = ownedArtifact(existing, slot, principal, record);
      ensure(!previous || previous.type === artifact.type, `The existing ${slot} artifact has a different type.`);
      const saved = await request(api, "PUT", `${path.pull}/artifacts/${encodeURIComponent(slot)}`, { type: artifact.type,
        body: `${artifact.body}\n${artifactMarker(record)}\n`, commit_oid: target.headSha });
      published.push({ name: slot, label: artifact.label, type: artifact.type, transport: "artifact", url: itemUrl(saved.data, pull) });
    }
    if (bundle.description) {
      await refresh();
      const description = updateDescription(pull, bundle.description(published), { expectedRequest, runId: record.run.id, headSha: target.headSha });
      delivery.retain("description.md", description);
      await request(api, "PATCH", path.pull, { body: description });
    }
    // Cleanup only after every requested representation and the description succeeded.
    await refresh();
    const active = new Set(published.map(item => item.name));
    const slots = [...(delivery?.factsSlots || [])];
    if (delivery?.brief) slots.push(...deliverySlots);
    const managedSlots = new Set(slots.map(slot => `${slot}${suffix}`));
    const obsolete = artifact => {
      const legacy = /^groundwork-[a-f0-9]{24}$/.test(artifact.name);
      return sameAuthor(artifact.creator, principal) && managed(artifact, record) && (legacy || managedSlots.has(artifact.name)) && !active.has(artifact.name);
    };
    for (const candidate of existing.artifacts.filter(obsolete)) {
      await refresh();
      const artifact = existing.artifacts.find(item => item.number === candidate.number);
      if (artifact && obsolete(artifact)) await request(api, "DELETE", `${path.pull}/artifacts/${artifact.number}`);
    }
    for (const candidate of ownComments()) {
      if (transport === "comment" && candidate.id === saved.data.id) continue;
      await refresh();
      if (ownComments().some(comment => comment.id === candidate.id)) await request(api, "DELETE", `${path.repository}/issues/comments/${candidate.id}`);
    }
    const state = stateOf(outcome);
    await refresh();
    await setStatus(state, `Verification ${outcome}`, url);
    const result = { record, publication, transport, url, pullUrl: pull.html_url, artifacts: published, status: state, superseded: false };
    delivery?.save(result);
    return result;
  } catch (error) {
    if (error instanceof PublicationStopped) return stopped(error);
    try { await refresh(); }
    catch (freshnessError) {
      if (freshnessError instanceof PublicationStopped) return stopped(freshnessError, error);
      const detail = `${error.message}; could not confirm current publication: ${freshnessError.message}`;
      delivery?.save({ status: "error", error: detail, pullUrl: pull?.html_url || target.url, artifacts: published });
      throw new Error(detail, { cause: error });
    }
    delivery?.save({ status: "error", error: error.message, pullUrl: pull?.html_url || target.url, artifacts: published });
    try { await setStatus("error", "Verification record publication failed"); }
    catch (statusError) { throw new Error(`${error.message}; could not mark publication failure: ${statusError.message}`, { cause: error }); }
    throw error;
  }
}
