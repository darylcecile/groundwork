import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { renderMetricsHTML, renderVisualHTML, renderWalkthrough } from "./artifact-views.mjs";
import { renderFacts } from "./facts.mjs";
import { renderVisualChanges } from "./facts-chapters.mjs";
import { diffPreviews } from "./facts-diff.mjs";
import { validateMilestones } from "./facts-input.mjs";
import { requestGitHub } from "./github.mjs";
import { ensure, object, readJSON, safePath, strings, text, within, writeJSON } from "./model.mjs";
import { renderProvenance, renderRecordPayload } from "./report.mjs";

const digest = value => createHash("sha256").update(value).digest("hex");
const prose = value => text(value) && value.trim().length >= 3 && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value);
const markdown = value => String(value).replace(/\s+/g, " ").replace(/[\\`*_{}\[\]()<>#+.!|]/g, "\\$&").replace(/@/g, "@\u200b");

function validateMetricSelection(selection) {
  if (selection === undefined) return;
  ensure(Array.isArray(selection), "Delivery metrics must be a list of retained check and name references.");
  for (const metric of selection) {
    ensure(object(metric) && text(metric.check) && text(metric.name) &&
      Object.keys(metric).every(key => ["check", "name", "label", "before", "requires"].includes(key)) &&
      (metric.label === undefined || text(metric.label)), "Each delivery metric needs check and name, with optional label, before and requires.");
    if (metric.requires !== undefined) ensure(strings(metric.requires) && metric.requires.every(id => /^[a-zA-Z0-9][a-zA-Z0-9._:-]*$/.test(id)),
      "Metric requires must be a list of requirement IDs.");
    if (metric.before !== undefined) ensure(object(metric.before) && text(metric.before.check) && text(metric.before.name) &&
      Object.keys(metric.before).every(key => ["check", "name"].includes(key)), "A metric before reference needs only check and name.");
  }
}

function validateIntent(intent) {
  ensure(object(intent) && Object.keys(intent).every(key => ["request", "constraints", "paths"].includes(key)) && prose(intent.request),
    "Delivery intent needs a request, with optional constraints and paths.");
  if (intent.constraints !== undefined) ensure(Array.isArray(intent.constraints) && intent.constraints.every(prose),
    "Delivery intent constraints must contain useful text.");
  if (intent.paths !== undefined) ensure(strings(intent.paths) && intent.paths.every(path => safePath(path) && !/[\u0000-\u001f\u007f]/.test(path)),
    "Delivery intent paths must be project-relative globs.");
}

export function validateDelivery(value, changedPaths) {
  ensure(object(value) && value.version === 1 && Object.keys(value).every(key =>
    ["version", "title", "summary", "why", "changes", "limitations", "reportFormat", "visuals", "chapters", "hero", "metrics", "intent", "milestones"].includes(key)),
  "Use a version 1 delivery brief with title, summary, why, changes, limitations, visuals, and chapters.");
  for (const key of ["title", "summary", "why"]) ensure(prose(value[key]), `Delivery ${key} needs useful text.`);
  ensure(value.title.length <= 256 && !/[\r\n]/.test(value.title), "Delivery title must fit one PR title line.");
  for (const key of ["changes", "limitations"]) ensure(Array.isArray(value[key]) && value[key].every(prose), `Delivery ${key} must contain useful text.`);
  ensure(value.changes.length > 0, "Delivery changes must describe the change.");
  ensure(value.reportFormat === undefined || ["markdown", "html"].includes(value.reportFormat), "Choose one reportFormat: markdown or html.");
  if (value.intent !== undefined) validateIntent(value.intent);
  validateMetricSelection(value.metrics);
  ensure(Array.isArray(value.visuals) && Array.isArray(value.chapters) && value.chapters.length > 0,
    "Delivery needs visuals and at least one changes chapter.");
  const changed = new Set(changedPaths);
  const files = values => {
    ensure(Array.isArray(values) && values.length > 0 && values.every(path => safePath(path) && !/[\u0000-\u001f\u007f]/.test(path) && changed.has(path)),
      "Delivery files must select changed project-relative paths.");
  };
  const ids = new Set();
  for (const visual of value.visuals) {
    ensure(object(visual) && text(visual.id) && /^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(visual.id) && !ids.has(visual.id) && prose(visual.title) && prose(visual.summary),
      "Each visual needs a unique id, title, and summary.");
    ids.add(visual.id);
    files(visual.files);
    for (const side of ["before", "after"]) ensure(object(visual[side]) && safePath(visual[side].path) && prose(visual[side].alt),
      `Each visual ${side} needs an evidence path and useful alt text.`);
  }
  ensure(value.visuals.length ? ids.has(value.hero) : value.hero === undefined, "Select a current visual id as hero when visuals are supplied.");
  for (const chapter of value.chapters) {
    ensure(object(chapter) && prose(chapter.title) && prose(chapter.summary) && Array.isArray(chapter.visuals) &&
      chapter.visuals.every(id => ids.has(id)), "Each chapter needs title, summary, files, and declared visual ids.");
    files(chapter.files);
  }
  const brief = structuredClone(value);
  if (value.milestones !== undefined) brief.milestones = validateMilestones(value.milestones);
  return brief;
}

function stepScreenshots(record) {
  const paths = new Set();
  for (const check of record.checks) {
    for (const trial of [...(check.baseline ?? []), ...(check.trials ?? [])]) {
      for (const step of trial.facts?.steps ?? []) {
        if (step.screenshot !== undefined) paths.add(step.screenshot);
      }
    }
  }
  return paths;
}

function retainedImages(record, directory, brief, steps = []) {
  const paths = new Set(steps);
  for (const visual of brief?.visuals ?? []) {
    paths.add(visual.before.path);
    paths.add(visual.after.path);
  }
  const images = new Map();
  if (!paths.size) return images;
  const retained = new Map([...record.checks.flatMap(check => check.artifacts),
    ...record.observations.flatMap(observation => observation.evidence)].map(item => [item.path, item.sha256]));
  for (const path of paths) {
    const sha256 = retained.get(path);
    ensure(safePath(path) && sha256, `Screenshot is not retained evidence in run ${record.run.id}: ${path}`);
    const file = within(directory, join(directory, path));
    ensure(statSync(file).isFile(), `Screenshot must be a file: ${path}`);
    const bytes = readFileSync(file);
    ensure(digest(bytes) === sha256, `Screenshot evidence changed: ${path}`);
    let contentType;
    if (bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) contentType = "image/png";
    else if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) contentType = "image/jpeg";
    else if (/^GIF8[79]a/.test(bytes.subarray(0, 6).toString())) contentType = "image/gif";
    else if (bytes.subarray(0, 4).toString() === "RIFF" && bytes.subarray(8, 12).toString() === "WEBP") contentType = "image/webp";
    ensure(contentType, `Screenshot must be a PNG, JPEG, GIF, or WebP image: ${path}`);
    images.set(path, { path, sha256, bytes, contentType, src: `data:${contentType};base64,${bytes.toString("base64")}` });
  }
  return images;
}

const median = values => {
  const ordered = [...values].sort((a, b) => a - b);
  const middle = Math.floor(ordered.length / 2);
  return ordered.length % 2 ? ordered[middle] : (ordered[middle - 1] + ordered[middle]) / 2;
};

const contextKey = context => JSON.stringify(Object.entries(context).sort(([a], [b]) => a.localeCompare(b)));

function measurementGroups(record, check) {
  const groups = new Map();
  const trials = check.trials?.length ? check.trials : [{ measurements: check.measurements || [] }];
  for (const trial of trials) {
    for (const metric of trial.measurements || []) {
      ensure(text(metric.name) && text(metric.unit) && Number.isFinite(metric.value), "Invalid retained operation measurement.");
      const context = { ...record.run.context, ...check.context, ...trial.context };
      const key = JSON.stringify([metric.name, metric.unit, contextKey(context)]);
      if (!groups.has(key)) groups.set(key, { check: check.name, name: metric.name, unit: metric.unit, context, samples: [] });
      groups.get(key).samples.push(metric.value);
    }
  }
  return [...groups.values()].map(group => ({ ...group, after: median(group.samples) }));
}

// A failed assertion can stop compareTrials before it records the measured pair.
function rawBaseline(check, group) {
  const { trials, baseline, trialSummary } = check;
  if (!trials?.length || !Array.isArray(baseline) || baseline.length !== trials.length || group.samples?.length !== trials.length ||
      (trialSummary && trialSummary.total !== trials.length)) return;
  const context = trials[0].context ?? check.context;
  const { runnerPlatform, runnerArchitecture, ...workload } = context ?? {};
  if (!object(context) || !Object.values(workload).some(value => text(value) || Number.isFinite(value) || typeof value === "boolean")) return;

  function sample(trial, index) {
    if (trial?.index !== index + 1 || !["passed", "failed"].includes(trial.status) || trial.problems?.length ||
        !isDeepStrictEqual(trial.context ?? check.context, context) || !Array.isArray(trial.measurements)) return;
    const matches = trial.measurements.filter(item => item?.name === group.name);
    if (matches.length === 1 && matches[0].unit === group.unit) return matches[0].value;
  }

  const samples = baseline.map(sample);
  if (!samples.every(Number.isFinite) || !trials.every((trial, index) => sample(trial, index) === group.samples[index])) return;
  const before = median(samples);
  if (Number.isFinite(before) && Number.isFinite(group.after)) return { before, baselineSamples: samples };
}

function retainedMetricGroups(record, check) {
  const groups = measurementGroups(record, check);
  const comparisons = check.comparison?.measurements || [];
  if (!groups.length) {
    for (const comparison of comparisons) {
      if (!Number.isFinite(comparison.candidate) || !Number.isFinite(comparison.baseline) || !text(comparison.unit)) continue;
      groups.push({ check: check.name, name: comparison.name, unit: comparison.unit, after: comparison.candidate,
        samples: comparison.candidateSamples, context: { ...record.run.context, ...check.context } });
    }
  }
  return groups.map(group => {
    const matches = comparisons.filter(item => item.name === group.name && (item.unit === undefined || item.unit === group.unit));
    const compatible = groups.filter(item => item.name === group.name && item.unit === group.unit).length === 1;
    const comparison = matches.length === 1 && compatible ? matches[0] : undefined;
    const projected = { ...group };
    if (comparison?.status) projected.recordedComparison = { label: "Recorded metric comparison", status: comparison.status };
    else if (check.comparison) projected.recordedComparison = { label: "Recorded check comparison", status: check.comparison.status };
    if (Number.isFinite(comparison?.baseline) && comparison.candidate === group.after) {
      projected.before = comparison.baseline;
      projected.baselineSamples = comparison.baselineSamples;
      if (comparison.direction) projected.direction = comparison.direction;
    } else Object.assign(projected, rawBaseline(check, group));
    return projected;
  });
}

function resolveMetric(groups, reference) {
  const matches = groups.filter(group => group.check === reference.check && group.name === reference.name);
  const identity = `${reference.check}: ${reference.name}`;
  ensure(matches.length, `Retained metric was not found: ${identity}`);
  ensure(matches.length === 1, `Retained metric is ambiguous across units or workload contexts: ${identity}`);
  return matches[0];
}

function selectedMetric(groups, selection) {
  const metric = resolveMetric(groups, selection);
  const options = { label: selection.label };
  if (selection.requires !== undefined) options.requires = [...selection.requires];
  if (!selection.before) return { ...metric, ...options };
  const baseline = resolveMetric(groups, selection.before);
  ensure(metric.unit === baseline.unit, "Paired metrics must have the same unit.");
  ensure(contextKey(metric.context) === contextKey(baseline.context), "Paired metrics must have the same workload context.");
  ensure([metric.samples, baseline.samples].every(samples => Array.isArray(samples) && samples.length > 0 && samples.every(Number.isFinite)),
    "Paired metrics need retained raw samples for both references.");
  const { before, baselineSamples, direction, ...candidate } = metric;
  return { ...candidate, ...options, before: median(baseline.samples), after: median(metric.samples), baselineSamples: baseline.samples };
}

function metricView(metric) {
  const { recordedComparison, ...view } = metric;
  view.label = metric.label ?? `${metric.check}: ${metric.name}`;
  if (recordedComparison) view.context = { ...metric.context, [recordedComparison.label]: recordedComparison.status };
  return view;
}

/** Use retained operation measurements only. Selection never supplies numeric values. */
export function deliveryMetrics(record, selection) {
  validateMetricSelection(selection);
  if (selection?.length === 0) return [];
  const groups = record.checks.flatMap(check => retainedMetricGroups(record, check));
  let selected = groups;
  if (selection !== undefined) selected = selection.map(item => selectedMetric(groups, item));
  return selected.map(metricView);
}

export function renderDescription(brief, { record, publication, heroUrl, artifacts = [] } = {}) {
  const lines = [markdown(brief.summary), "", "## Why", "", markdown(brief.why), "", "## Changes", "",
    ...brief.changes.map(change => `- ${markdown(change)}`)];
  if (heroUrl) {
    const hero = brief.visuals.find(visual => visual.id === brief.hero);
    lines.push("", `![${markdown(hero.after.alt)}](${heroUrl})`);
  }
  if (brief.limitations.length) lines.push("", "## Limitations", "", ...brief.limitations.map(item => `- ${markdown(item)}`));
  const status = publication?.status || record.status;
  lines.push("", "## Verification", "", `Run: ${markdown(record.run.id)}. Result: **${status}**.`);
  if (publication && publication.status !== record.status) lines.push(`The original recorded result was **${record.status}**.`);
  for (const artifact of artifacts) lines.push(`- [${markdown(artifact.label)}](${artifact.url})`);
  return `${lines.join("\n")}\n`;
}

function deliveryFiles(directory, record, brief) {
  const destination = join(directory, "delivery", `${new Date().toISOString().replace(/[:.]/g, "-")}_${randomUUID().slice(0, 8)}`);
  mkdirSync(destination, { recursive: true });
  if (brief) writeJSON(join(destination, "brief.json"), brief);
  const generated = [];
  const retain = (name, body) => {
    writeFileSync(join(destination, name), body);
    generated.push(name);
  };
  return {
    brief, reportFormat: brief?.reportFormat, directory: destination,
    initialDescription: brief && renderDescription(brief, { record }),
    retain,
    save(receipt) { writeJSON(join(destination, "publication.json"), { runId: record.run.id, generated, ...receipt }); },
  };
}

function checkUploadURL(url) {
  const parsed = new URL(url);
  ensure(parsed.protocol === "https:" && !parsed.username && !parsed.password && !/[\s()<>]/.test(url), "GitHub returned an unsafe screenshot URL.");
}

async function uploadImages({ api, target, pull, directory, images, brief, ids }) {
  const uploads = new Map();
  const uploadDirectory = join(directory, "delivery", "uploads");
  if (ids.size) mkdirSync(uploadDirectory, { recursive: true });
  let repositoryId = pull.base?.repo?.id;
  if (ids.size && !repositoryId) repositoryId = (await requestGitHub(api, "GET", `/repos/${target.owner}/${target.repo}`)).data.id;
  for (const id of ids) {
    const visual = brief.visuals.find(item => item.id === id);
    const image = images.get(visual.after.path);
    const key = digest(`${target.host || "github.com"}/${target.owner}/${target.repo}/${image.sha256}`);
    const receiptPath = join(uploadDirectory, `${key}.json`);
    let url = uploads.get(image.sha256);
    if (!url && existsSync(receiptPath)) {
      const receipt = readJSON(receiptPath);
      ensure(receipt.sha256 === image.sha256, "The saved screenshot upload does not match the retained file.");
      url = receipt.url;
    }
    if (!url) {
      ensure(typeof api.uploadAsset === "function", "The GitHub client cannot upload screenshot evidence.");
      url = await api.uploadAsset({ target, repositoryId, name: basename(image.path), bytes: image.bytes, contentType: image.contentType });
      checkUploadURL(url);
      writeFileSync(receiptPath, `${JSON.stringify({ path: image.path, sha256: image.sha256, url })}\n`, { flag: "wx" });
    } else checkUploadURL(url);
    uploads.set(image.sha256, url);
  }
  return id => uploads.get(images.get(brief.visuals.find(visual => visual.id === id).after.path).sha256);
}

const visualComparisons = (brief, images) => brief.visuals.map(visual => ({ id: visual.id, title: visual.title, summary: visual.summary,
  before: { src: images.get(visual.before.path).src, alt: visual.before.alt }, after: { src: images.get(visual.after.path).src, alt: visual.after.alt } }));

function visualHTML(common, brief, images) {
  return renderVisualHTML({ ...common, comparisons: visualComparisons(brief, images) });
}

const repositoryURL = target => `https://${target.host || "github.com"}/${target.owner}/${target.repo}`;
const diffURL = (target, baseSha, path) => `${repositoryURL(target)}/compare/${baseSha}...${target.headSha}#diff-${digest(path)}`;

/** Validate before creating a PR; render and upload only after publication preflight. */
export function prepareDelivery({ brief: input, record, directory, changedPaths }) {
  const brief = validateDelivery(input, changedPaths);
  const images = retainedImages(record, directory, brief);
  const metrics = deliveryMetrics(record, brief.metrics);
  const output = deliveryFiles(directory, record, brief);
  return {
    ...output,
    async build({ api, target, pull, publication }) {
      ensure(text(pull.base?.sha), "Delivery requires the PR base commit SHA.");
      const repositoryUrl = repositoryURL(target);
      const ids = new Set([brief.hero, ...brief.chapters.flatMap(chapter => chapter.visuals)].filter(Boolean));
      const imageURL = await uploadImages({ api, target, pull, directory, images, brief, ids });
      const common = { title: brief.title, runId: record.run.id, commit: target.headSha };
      const artifacts = [];
      if (brief.visuals.length) artifacts.push({ name: "groundwork-visual", type: "embedded_html", label: "UI comparisons",
        body: visualHTML(common, brief, images) });
      if (metrics.length) artifacts.push({ name: "groundwork-metrics", type: "embedded_html", label: "Measured metrics",
        body: renderMetricsHTML({ ...common, metrics: metrics.map(metric => ({ ...metric, name: metric.label })) }) });
      const provenance = `Delivered commit: [${markdown(target.headSha.slice(0, 12))}](${repositoryUrl}/commit/${target.headSha}). Base commit: [${markdown(pull.base.sha.slice(0, 12))}](${repositoryUrl}/commit/${pull.base.sha}).`;
      const walkthrough = renderWalkthrough({ title: brief.title,
        chapters: brief.chapters.map(chapter => ({ title: chapter.title, summary: chapter.summary,
          files: chapter.files.map(path => {
            const repositoryPath = [record.run.projectPath, path].filter(Boolean).join("/");
            return { path, url: diffURL(target, pull.base.sha, repositoryPath) };
          }),
          screenshots: chapter.visuals.map(id => {
            const visual = brief.visuals.find(item => item.id === id);
            return { alt: visual.after.alt, url: imageURL(id) };
          }) })) });
      artifacts.push({ name: "groundwork-walkthrough", type: "generic", label: "Changes walkthrough", body: `${provenance}\n\n${walkthrough}` });
      for (const artifact of artifacts) output.retain(`${artifact.name}.${artifact.type === "generic" ? "md" : "html"}`, artifact.body);
      const heroUrl = brief.hero && imageURL(brief.hero);
      return { artifacts, description: published => renderDescription(brief, { record, publication, heroUrl, artifacts: published }) };
    },
  };
}

function projectFiles(files, projectPath = "", preview) {
  const prefix = projectPath ? `${projectPath}/` : "";
  const scopedFiles = [];
  for (const source of files) {
    const { filename, previous_filename: previous, status, additions, deletions } = source;
    const wasInProject = safePath(previous) && previous.startsWith(prefix);
    if (!safePath(filename) || !filename.startsWith(prefix)) {
      if (preview && status === "renamed" && wasInProject) {
        scopedFiles.push({ path: previous.slice(prefix.length), status: "removed", movedOut: true });
      }
      continue;
    }
    // Cross-project patches and counts describe both sides of the move.
    if (prefix && (previous != null || status === "renamed" || status === "copied") && !wasInProject) {
      scopedFiles.push({ path: filename.slice(prefix.length), status: "added" });
      continue;
    }
    const file = { path: filename.slice(prefix.length), status };
    if (Number.isSafeInteger(additions) && additions >= 0) file.additions = additions;
    if (Number.isSafeInteger(deletions) && deletions >= 0) file.deletions = deletions;
    if (preview) Object.assign(file, preview(source, file.path));
    scopedFiles.push(file);
  }
  return scopedFiles;
}

export function projectChangedPaths(files, projectPath) {
  return projectFiles(files, projectPath).map(file => file.path);
}

function validateFlow(flow) {
  if (flow === undefined) return;
  const steps = values => Array.isArray(values) && values.length >= 2 && values.length <= 6 &&
    values.every(step => text(step) && step.length <= 80 && !/[\u0000-\u001f\u007f]/.test(step));
  ensure(object(flow) && Object.keys(flow).length === 2 && steps(flow.before) && steps(flow.after),
    "Each chapter flow needs 2 to 6 steps for before and after. Use 1 to 80 characters per step.");
}

const outcomeSlot = "PR outcome";
const visualSlot = "Visual changes";
const factsSlots = [outcomeSlot, "Behaviour", "Test proof", "Impact", "Code tour", "Agent trace", "Measurements", visualSlot,
  "Execution walkthrough", "Since review"];

/** Render the same self-contained documents for a local preview and for the PR. */
export function prepareFacts({ record, directory, files = [], brief: input, trace = [], refreshFiles = false,
  catalogue, previous: localPrevious, revision: localRevision, peers: localPeers, includePeers = false }) {
  const initial = projectFiles(files, record.run.projectPath, diffPreviews());
  const brief = input === undefined ? undefined : validateDelivery(input, initial.map(file => file.path));
  for (const chapter of brief?.chapters || []) validateFlow(chapter.flow);
  const screenshots = stepScreenshots(record);
  const images = retainedImages(record, directory, brief, screenshots);
  const stepImages = new Map([...screenshots].map(path => [path, images.get(path).src]));
  const metrics = deliveryMetrics(record, brief?.metrics);
  const output = deliveryFiles(directory, record, brief);

  function documents({ publication, links = {}, baseSha, headSha, target, title, format = "html", suffix = "", displayRecord = record,
    changed = initial, previous = localPrevious, revision = localRevision, peers = localPeers }) {
    const files = changed.map(file => {
      if (!target || !baseSha || file.movedOut) return file;
      const path = [record.run.projectPath, file.path].filter(Boolean).join("/");
      return { ...file, url: diffURL(target, baseSha, path) };
    });
    const { overview, artifacts } = renderFacts({ record: displayRecord, publication, links, title: brief?.title || title, brief, files, metrics,
      trace, baseSha, headSha, preview: !target, images: stepImages, catalogue, previous, revision, peers, includePeers });
    for (const artifact of artifacts) ensure(factsSlots.includes(artifact.name), `Unknown Facts artifact: ${artifact.name}`);
    if (brief?.visuals.length) {
      const body = renderVisualChanges({ record, publication, baseSha, headSha, title: brief.title, comparisons: visualComparisons(brief, images) });
      artifacts.push({ name: visualSlot, label: visualSlot, type: "embedded_html", body });
    }
    if (format === "markdown") {
      artifacts.unshift({ name: outcomeSlot, label: outcomeSlot, type: "embedded_html", body: overview });
      const report = renderProvenance(record, { publication, links, outcome: `${outcomeSlot}${suffix}` });
      return { report, artifacts };
    }
    return { report: `${overview}\n${renderRecordPayload(record, publication)}`, artifacts };
  }

  return {
    ...output, factsSlots, includePeers,
    preview({ publication, baseSha, headSha, assessment } = {}) {
      const displayRecord = structuredClone(record);
      if (assessment) {
        // refreshEvidence preserves the order of both lists. Keep the recorded verdict and coverage.
        for (const key of ["checks", "observations"]) {
          for (const [index, item] of displayRecord[key].entries()) item.status = assessment[key][index].status;
        }
      }
      const { report, artifacts } = documents({ publication, baseSha, headSha, displayRecord });
      const destination = mkdtempSync(resolve(output.directory, "preview-"));
      return [{ name: "groundwork-report", body: report }, ...artifacts].map(({ name, body }) => {
        const path = join(destination, `${name}.html`);
        writeFileSync(path, body);
        return path;
      });
    },
    async build({ api, target, pull, publication, links, format, suffix, previous, revision, peers }) {
      let changed = initial;
      if (refreshFiles) {
        // A new PR only had local paths for preflight. GitHub now supplies the same renames and patches as an update.
        const files = await api.paginate(`/repos/${target.owner}/${target.repo}/pulls/${target.number}/files?per_page=100`);
        changed = projectFiles(files, record.run.projectPath, diffPreviews());
        if (brief) validateDelivery(brief, changed.map(file => file.path));
      }
      const bundle = documents({ publication, links, target, title: pull.title, baseSha: pull.base?.sha, headSha: target.headSha,
        format, suffix, changed, previous, revision, peers });
      output.retain(`groundwork-report.${format === "markdown" ? "md" : "html"}`, bundle.report);
      for (const artifact of bundle.artifacts) output.retain(`${artifact.name}.html`, artifact.body);
      if (!brief) return bundle;
      let heroUrl;
      if (brief.hero) {
        const imageURL = await uploadImages({ api, target, pull, directory, images, brief, ids: new Set([brief.hero]) });
        heroUrl = imageURL(brief.hero);
      }
      return { ...bundle, description: published => renderDescription(brief, { record, publication, heroUrl, artifacts: published }) };
    },
  };
}
