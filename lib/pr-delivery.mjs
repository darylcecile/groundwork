import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { renderMetricsHTML, renderVisualHTML, renderWalkthrough } from "./artifact-views.mjs";
import { requestGitHub } from "./github.mjs";
import { capture, ensure, object, readJSON, safePath, text, within, writeJSON } from "./model.mjs";

const digest = value => createHash("sha256").update(value).digest("hex");
const prose = value => text(value) && value.trim().length >= 3 && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value);
const markdown = value => String(value).replace(/\s+/g, " ").replace(/[\\`*_{}\[\]()<>#+.!|]/g, "\\$&").replace(/@/g, "@\u200b");

function validateMetricSelection(selection) {
  if (selection === undefined) return;
  ensure(Array.isArray(selection), "Delivery metrics must be a list of retained check and name references.");
  for (const metric of selection) {
    ensure(object(metric) && text(metric.check) && text(metric.name) &&
      Object.keys(metric).every(key => ["check", "name", "label", "before"].includes(key)) &&
      (metric.label === undefined || text(metric.label)), "Each delivery metric needs check and name, with optional label and before reference.");
    if (metric.before !== undefined) ensure(object(metric.before) && text(metric.before.check) && text(metric.before.name) &&
      Object.keys(metric.before).every(key => ["check", "name"].includes(key)), "A metric before reference needs only check and name.");
  }
}

export function validateDelivery(value, changedPaths) {
  ensure(object(value) && value.version === 1 && Object.keys(value).every(key =>
    ["version", "title", "summary", "why", "changes", "limitations", "reportFormat", "visuals", "chapters", "hero", "metrics"].includes(key)),
  "Use a version 1 delivery brief with title, summary, why, changes, limitations, visuals, and chapters.");
  for (const key of ["title", "summary", "why"]) ensure(prose(value[key]), `Delivery ${key} needs useful text.`);
  ensure(value.title.length <= 256 && !/[\r\n]/.test(value.title), "Delivery title must fit one PR title line.");
  for (const key of ["changes", "limitations"]) ensure(Array.isArray(value[key]) && value[key].every(prose), `Delivery ${key} must contain useful text.`);
  ensure(value.changes.length > 0, "Delivery changes must describe the change.");
  ensure(value.reportFormat === undefined || ["markdown", "html"].includes(value.reportFormat), "Choose one reportFormat: markdown or html.");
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
    const sides = visual.before === undefined ? ["after"] : ["before", "after"];
    for (const side of sides) ensure(object(visual[side]) && safePath(visual[side].path) && prose(visual[side].alt),
      `Each visual ${side} needs an evidence path and useful alt text.`);
  }
  ensure(value.visuals.length ? ids.has(value.hero) : value.hero === undefined, "Select a current visual id as hero when visuals are supplied.");
  for (const chapter of value.chapters) {
    ensure(object(chapter) && prose(chapter.title) && prose(chapter.summary) && Array.isArray(chapter.visuals) &&
      chapter.visuals.every(id => ids.has(id)), "Each chapter needs title, summary, files, and declared visual ids.");
    files(chapter.files);
  }
  ensure(!value.visuals.length || value.chapters.some(chapter => chapter.visuals.length),
    "Reference a selected visual in at least one walkthrough chapter.");
  return structuredClone(value);
}

const retainedEvidence = record => [...record.checks.flatMap(check => check.artifacts),
  ...record.observations.flatMap(observation => observation.evidence)];

function retainedImages(record, directory, brief) {
  const retained = new Map(retainedEvidence(record).map(item => [item.path, item.sha256]));
  const images = new Map();
  for (const visual of brief.visuals) {
    for (const { path } of [visual.before, visual.after].filter(Boolean)) {
      if (images.has(path)) continue;
      const expected = retained.get(path);
      ensure(expected, `Screenshot is not retained evidence in run ${record.run.id}: ${path}`);
      const actual = capture(directory, path);
      ensure(actual.sha256 === expected, `Screenshot evidence changed: ${path}`);
      const bytes = readFileSync(within(directory, join(directory, path)));
      let contentType;
      if (bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) contentType = "image/png";
      else if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) contentType = "image/jpeg";
      else if (/^GIF8[79]a/.test(bytes.subarray(0, 6).toString())) contentType = "image/gif";
      else if (bytes.subarray(0, 4).toString() === "RIFF" && bytes.subarray(8, 12).toString() === "WEBP") contentType = "image/webp";
      ensure(contentType, `Screenshot must be a PNG, JPEG, GIF, or WebP image: ${path}`);
      images.set(path, { ...actual, bytes, contentType, src: `data:${contentType};base64,${bytes.toString("base64")}` });
    }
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
    }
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
  if (!selection.before) return { ...metric, label: selection.label };
  const baseline = resolveMetric(groups, selection.before);
  ensure(metric.unit === baseline.unit, "Paired metrics must have the same unit.");
  ensure(contextKey(metric.context) === contextKey(baseline.context), "Paired metrics must have the same workload context.");
  ensure([metric.samples, baseline.samples].every(samples => Array.isArray(samples) && samples.length > 0 && samples.every(Number.isFinite)),
    "Paired metrics need retained raw samples for both references.");
  const { before, baselineSamples, direction, ...candidate } = metric;
  return { ...candidate, label: selection.label, before: median(baseline.samples), after: median(metric.samples), baselineSamples: baseline.samples };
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

/** Validate before creating a PR; render and upload only after publication preflight. */
export function prepareDelivery({ brief: input, record, directory, changedPaths }) {
  const brief = validateDelivery(input, changedPaths);
  ensure(brief.visuals.length || !retainedEvidence(record).some(item => /\.(png|jpe?g|gif|webp)$/i.test(item.path)),
    "Delivery is incomplete: this run retains image evidence. Select an inspected current image in visuals and reference its id as hero and in a chapter. The before image is optional.");
  const images = retainedImages(record, directory, brief);
  const metrics = deliveryMetrics(record, brief.metrics);
  const destination = join(directory, "delivery", `${new Date().toISOString().replace(/[:.]/g, "-")}_${randomUUID().slice(0, 8)}`);
  mkdirSync(destination, { recursive: true });
  writeJSON(join(destination, "brief.json"), brief);
  const generated = [];
  const retain = (name, body) => {
    writeFileSync(join(destination, name), body);
    generated.push(name);
  };
  return {
    brief, reportFormat: brief.reportFormat, directory: destination,
    initialDescription: renderDescription(brief, { record }),
    retain,
    save(receipt) { writeJSON(join(destination, "publication.json"), { runId: record.run.id, generated, ...receipt }); },
    async build({ api, target, pull, publication }) {
      ensure(text(pull.base?.sha), "Delivery requires the PR base commit SHA.");
      const repositoryUrl = `https://${target.host || "github.com"}/${target.owner}/${target.repo}`;
      const compareUrl = `${repositoryUrl}/compare/${pull.base.sha}...${target.headSha}`;
      const uploads = new Map();
      const needed = new Set([brief.hero, ...brief.chapters.flatMap(chapter => chapter.visuals)].filter(Boolean));
      const uploadDirectory = join(directory, "delivery", "uploads");
      if (needed.size) mkdirSync(uploadDirectory, { recursive: true });
      let repositoryId = pull.base?.repo?.id;
      if (needed.size && !repositoryId) repositoryId = (await requestGitHub(api, "GET", `/repos/${target.owner}/${target.repo}`)).data.id;
      for (const id of needed) {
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
          const parsed = new URL(url);
          ensure(parsed.protocol === "https:" && !parsed.username && !parsed.password && !/[\s()<>]/.test(url), "GitHub returned an unsafe screenshot URL.");
          writeFileSync(receiptPath, `${JSON.stringify({ path: image.path, sha256: image.sha256, url })}\n`, { flag: "wx" });
        }
        const parsed = new URL(url);
        ensure(parsed.protocol === "https:" && !parsed.username && !parsed.password && !/[\s()<>]/.test(url), "GitHub returned an unsafe screenshot URL.");
        uploads.set(image.sha256, url);
      }
      const common = { title: brief.title, runId: record.run.id, commit: target.headSha };
      const artifacts = [];
      const comparisons = brief.visuals.map(visual => {
        const comparison = { id: visual.id, title: visual.title, summary: visual.summary,
          after: { src: images.get(visual.after.path).src, alt: visual.after.alt } };
        if (visual.before) comparison.before = { src: images.get(visual.before.path).src, alt: visual.before.alt };
        return comparison;
      });
      if (comparisons.length) artifacts.push({ name: "groundwork-visual", type: "embedded_html", label: "Visual evidence",
        body: renderVisualHTML({ ...common, comparisons }) });
      if (metrics.length) artifacts.push({ name: "groundwork-metrics", type: "embedded_html", label: "Measured metrics",
        body: renderMetricsHTML({ ...common, metrics: metrics.map(metric => ({ ...metric, name: metric.label })) }) });
      const provenance = `Delivered commit: [${markdown(target.headSha.slice(0, 12))}](${repositoryUrl}/commit/${target.headSha}). Base commit: [${markdown(pull.base.sha.slice(0, 12))}](${repositoryUrl}/commit/${pull.base.sha}).`;
      const walkthrough = renderWalkthrough({ title: brief.title,
        chapters: brief.chapters.map(chapter => ({ title: chapter.title, summary: chapter.summary,
          files: chapter.files.map(path => {
            const repositoryPath = [record.run.projectPath, path].filter(Boolean).join("/");
            return { path, url: `${compareUrl}#diff-${digest(repositoryPath)}` };
          }),
          screenshots: chapter.visuals.map(id => {
            const visual = brief.visuals.find(item => item.id === id);
            return { alt: visual.after.alt, url: uploads.get(images.get(visual.after.path).sha256) };
          }) })) });
      artifacts.push({ name: "groundwork-walkthrough", type: "generic", label: "Changes walkthrough", body: `${provenance}\n\n${walkthrough}` });
      for (const artifact of artifacts) retain(`${artifact.name}.${artifact.type === "generic" ? "md" : "html"}`, artifact.body);
      let heroUrl;
      if (brief.hero) heroUrl = uploads.get(images.get(brief.visuals.find(visual => visual.id === brief.hero).after.path).sha256);
      return { artifacts, description: published => renderDescription(brief, { record, publication, heroUrl, artifacts: published }) };
    },
  };
}

export function projectChangedPaths(files, projectPath = "") {
  const prefix = projectPath ? `${projectPath}/` : "";
  return files.map(file => file.filename).filter(path => path.startsWith(prefix)).map(path => path.slice(prefix.length));
}
