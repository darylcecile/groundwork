import { renderRecord } from "./report.mjs";

const escape = value => String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;")
  .replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");

function https(url) {
  if (!/^https:\/\//i.test(url) || !URL.canParse(url)) throw new Error("Expected an HTTPS artifact link.");
  return new URL(url).href;
}

// Primer product UI functional tokens (light, then dark), system fonts only.
const styles = `
:root { color-scheme:light dark; --fg:#1f2328; --muted:#59636e; --bg:#ffffff; --bg-muted:#f6f8fa; --border:#d1d9e0; --border-muted:#d1d9e0b3;
  --accent:#0969da; --success:#1a7f37; --success-bg:#dafbe1; --danger:#d1242f; --danger-bg:#ffebe9; --attention:#9a6700; --attention-bg:#fff8c5;
  --data-before:#808fa3; --data-after:#006edb; --mono:ui-monospace,SFMono-Regular,"SF Mono",Menlo,Consolas,monospace }
@media (prefers-color-scheme:dark) { :root { --fg:#f0f6fc; --muted:#9198a1; --bg:#0d1117; --bg-muted:#151b23; --border:#3d444d; --border-muted:#3d444db3;
  --accent:#4493f8; --success:#3fb950; --success-bg:#2ea04326; --danger:#f85149; --danger-bg:#f851491a; --attention:#d29922; --attention-bg:#bb800926;
  --data-before:#576270; --data-after:#0576ff } }
* { box-sizing:border-box }
body { margin:0; background:var(--bg); color:var(--fg); font:14px/20px -apple-system,BlinkMacSystemFont,"Segoe UI","Noto Sans",Helvetica,Arial,sans-serif; overflow-wrap:anywhere }
main { max-width:1012px; margin:0 auto; padding:24px 16px 48px }
h1,h2,p,figure,dl,pre { margin:0 }
h1 { font-size:24px; line-height:32px; font-weight:600 }
h2 { font-size:16px; line-height:24px; font-weight:600 }
main > h2 { margin:32px 0 8px; padding-bottom:8px; border-bottom:1px solid var(--border-muted) }
p + p, .lead { margin-top:8px }
a { color:var(--accent); text-decoration:none } a:hover { text-decoration:underline }
:focus-visible { outline:2px solid var(--accent); outline-offset:2px }
code,pre { font:12px/18px var(--mono) }
code { padding:1px 4px; border-radius:6px; background:var(--bg-muted) }
pre { padding:8px 12px; border-radius:6px; background:var(--bg-muted); white-space:pre-wrap }
pre code, li code { padding:0; background:none }
.muted,small,dt { color:var(--muted) } small { font-size:12px; line-height:18px }
.context { color:var(--muted); font-size:12px; line-height:18px }
.meta { display:flex; flex-wrap:wrap; gap:4px 16px; margin-top:4px; color:var(--muted); font-size:12px }
.row { display:flex; flex-wrap:wrap; align-items:center; gap:4px 8px }
.Label { display:inline-block; padding:0 7px; border:1px solid var(--attention); border-radius:2em; color:var(--attention); font-size:12px; line-height:18px; font-weight:600; white-space:nowrap }
.Label.passed,.Label.verified { color:var(--success); border-color:var(--success) }
.Label.failed { color:var(--danger); border-color:var(--danger) }
.Box { margin-top:16px; border:1px solid var(--border); border-radius:6px; overflow:hidden }
.Box-row { padding:8px 16px; border-top:1px solid var(--border-muted) } .Box-row:first-child { border-top:0 }
.flash { margin-top:16px; padding:12px 16px; border:1px solid var(--attention); border-radius:6px; background:var(--attention-bg) }
.flash.danger { border-color:var(--danger); background:var(--danger-bg) }
.flash ul { margin:4px 0 0 }
ul { margin:4px 0 0; padding-left:20px } li + li { margin-top:2px }
nav { display:flex; flex-wrap:wrap; gap:4px 16px; margin-top:8px }
details > summary { cursor:pointer; color:var(--muted) }
details[open] > summary { margin-bottom:4px }
dl { display:grid; grid-template-columns:max-content minmax(0,1fr); gap:4px 16px; margin-top:8px }
dd { margin:0 }
@media (max-width:600px) { dl { grid-template-columns:minmax(0,1fr); gap:0 } dd + dt { margin-top:8px } }
`;

function page({ kind, title, runId, commit }, content, css = "") {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark">
<title>${escape(title)} · Groundwork</title><style>${styles}${css}</style></head>
<body><main><header><p class="context">Groundwork${kind ? ` · ${escape(kind)}` : ""}</p><h1>${escape(title)}</h1>
<p class="meta"><span>Run <code>${escape(runId)}</code></span>${commit ? `<span>Commit <code title="${escape(commit)}">${escape(commit.slice(0, 12))}</code></span>` : ""}</p></header>
${content}</main></body></html>\n`;
}

const identifier = /^(?:[0-9a-f]{12,}|[\w.@/-]+\/[\w.@/-]*)$/i;

/** Label/value pairs; values in `mono` (or long hashes and paths) use the code face, prose stays in the body font. */
function fields(values, mono = []) {
  const rows = [];
  for (const [name, value] of Object.entries(values)) {
    if (value == null || value === "") continue;
    const text = String(typeof value === "object" ? JSON.stringify(value) : value);
    const shown = mono.includes(name) || identifier.test(text) ? `<code>${escape(text)}</code>` : escape(text);
    rows.push(`<dt>${escape(name)}</dt><dd>${shown}</dd>`);
  }
  return rows.length ? `<dl>${rows.join("")}</dl>` : "";
}

function status(value) {
  return `<span class="Label ${escape(value)}">${escape(value)}</span>`;
}

const plural = (count, word) => `${count} ${count === 1 ? word : `${word}s`}`;

function pathList(label, paths) {
  if (!paths?.length) return "";
  return `<details><summary>${escape(label)}: ${plural(paths.length, "file")}</summary><ul>${paths.map(path => `<li><code>${escape(path)}</code></li>`).join("")}</ul></details>`;
}

function names(label, items) {
  return items?.length ? `<p><small>${escape(label)}: ${items.map(item => `<code>${escape(item)}</code>`).join(" ")}</small></p>` : "";
}

const reportStyles = `
table { width:100%; border-collapse:collapse }
th { padding:8px 16px; background:var(--bg-muted); color:var(--muted); font-size:12px; font-weight:600; text-align:left; border-bottom:1px solid var(--border) }
td { padding:8px 16px; vertical-align:top; border-top:1px solid var(--border-muted) } tr:first-child td { border-top:0 }
td:first-child,td:nth-child(3) { width:1% } td:first-child,td:nth-child(3) code,td summary { white-space:nowrap }
.Box > details > summary { padding:8px 16px; color:var(--fg) } summary .row { display:inline-flex; vertical-align:middle } .Box > details + details { border-top:1px solid var(--border-muted) }
.Box > details > :not(summary) { margin-left:16px; margin-right:16px } .Box > details[open] { padding-bottom:12px }
.mobile-label { display:none }
@media (max-width:600px) { thead { display:none } tr { display:block; padding:8px 16px; border-top:1px solid var(--border-muted) } tr:first-child { border-top:0 }
  td { display:block; padding:2px 0; border:0 } td:first-child,td:nth-child(3) { width:auto } .mobile-label { display:inline } }
`;

function outcome(item) {
  const text = item.expect ?? item.observed;
  return `<div class="Box-row"><div class="row">${status(item.status)}<strong>${escape(item.id ?? item.name)}</strong>
    ${item.kind ? `<small>${escape(item.kind)}</small>` : ""}${item.review ? "<small>Review required</small>" : ""}</div>
    ${text ? `<p class="lead">${escape(text)}</p>` : ""}${item.reason ? `<p>${escape(item.reason)}</p>` : ""}
    ${names("Covers", item.covers)}${pathList("Evidence", item.evidence?.map(file => file.path ?? file))}</div>`;
}

function requirementRow(item) {
  return `<tr><td>${status(item.status)}</td><td><code>${escape(item.id)}</code>${item.review ? " <small>Review required</small>" : ""}
    <p class="lead">${escape(item.expect)}</p>${item.reason ? `<p class="muted">${escape(item.reason)}</p>` : ""}
    ${names("Observations", item.observations)}</td>
    <td><small class="mobile-label">Checks: </small>${item.checks?.length ? item.checks.map(name => `<code>${escape(name)}</code>`).join(" ") : '<span class="muted">None</span>'}</td>
    <td>${pathList("Evidence", item.evidence?.map(file => file.path ?? file)) || '<span class="muted"><small class="mobile-label">Evidence: </small>None</span>'}</td></tr>`;
}

function checkDetails(check) {
  const { receipt, trialSummary, comparison } = check;
  let origin = "";
  if (receipt?.disposition === "executed") origin = "Fresh execution";
  if (receipt?.disposition === "reused") origin = `Reused from ${receipt.run ?? "an earlier run"}`;
  const details = fields({ Selection: check.reasons.join("; "), Requirements: check.requirements.join(", "),
    Receipt: receipt?.id, Reason: receipt?.reason, Recorded: receipt?.recordedAt,
    Trials: trialSummary && `${trialSummary.passed}/${trialSummary.total} passed`,
    Comparison: comparison && `${comparison.status}: ${comparison.reason}` }, ["Receipt"]);

  return `<details${check.status === "passed" ? "" : " open"}>
    <summary><span class="row">${status(check.status)}<strong>${escape(check.name)}</strong><small>${escape(origin)}</small></span></summary>
    <p>${escape(check.expect)}</p>${check.reason ? `<p>${escape(check.reason)}</p>` : ""}
    <pre><code>${escape(check.command)}</code></pre>${details}${pathList("Evidence", [check.log, ...check.artifacts.map(item => item.path)])}</details>`;
}

function references(plan, links) {
  const anchor = (label, url) => `<a href="${escape(https(url))}">${escape(label)}</a>`;
  const items = [];
  for (const [slot, label] of Object.entries({ run: "Run details", evidence: "Retained evidence", screenshots: "Screenshots", decisions: "Decisions" })) {
    if (typeof links[slot] === "string" && links[slot]) items.push(anchor(label, links[slot]));
  }
  if (links.screenshots && typeof links.screenshots === "object") {
    for (const [name, url] of Object.entries(links.screenshots)) if (url) items.push(anchor(name, url));
  }
  for (const path of plan?.decisions ?? []) {
    const url = links.decisions?.[path];
    items.push(url ? anchor(path, url) : `<code>${escape(path)}</code>`);
  }
  return items.length ? `<nav aria-label="References">${items.join("")}</nav>` : "";
}

function totals(label, items) {
  if (!items.length) return "";
  const counts = new Map();
  for (const { status } of items) counts.set(status, (counts.get(status) ?? 0) + 1);
  return `<span>${plural(items.length, label)}: ${Array.from(counts, ([key, count]) => `${count} ${escape(key)}`).join(", ")}</span>`;
}

const settled = ["passed", "verified"];
const unsettledFirst = items => [...items].sort((a, b) => settled.includes(a.status) - settled.includes(b.status));

export function renderReportHTML(record, { publication = null, links = {} } = {}) {
  const markdown = renderRecord(record, { publication });
  const payload = markdown.slice(markdown.lastIndexOf("<!-- groundwork-record:v1\n"));
  const { run, plan, checks, observations } = record;
  const assessment = publication?.assessment;
  const current = publication?.status ?? assessment?.status ?? record.status;
  const coverage = assessment?.coverage?.map(item => ({ ...item,
    review: plan?.requirements.find(requirement => requirement.id === item.id)?.review ?? item.review })) ?? record.coverage;
  const gaps = [...new Set([...(assessment?.problems ?? []), ...record.gaps])];

  const summary = [`<div class="row" style="margin-top:16px"><strong>${publication ? "Publication" : "Recorded run"}</strong>${status(current)}`];
  if (publication) summary.push(`<span class="muted">Recorded run: ${escape(record.status)}</span>`);
  if (publication?.sourceMatches === true) summary.push('<span class="muted">The tested source matches the PR commit.</span>');
  if (publication?.sourceMatches === false) summary.push('<strong>Source mismatch</strong>');
  if (!run.finishedAt) summary.push('<strong>Incomplete run</strong>');
  summary.push("</div>", `<p class="lead">${escape(plan?.goal ?? "This run has no verification plan.")}</p>`,
    `<p class="meta">${totals("requirement", coverage)}${totals("check", checks)}${totals("observation", observations)}</p>`,
    references(plan, links));
  const danger = current === "failed" || record.status === "failed";
  if (gaps.length) summary.push(`<div class="flash${danger ? " danger" : ""}" role="note"><strong>${plural(gaps.length, "gap")} to review</strong><ul>${gaps.map(gap => `<li>${escape(gap)}</li>`).join("")}</ul></div>`);

  const source = fields({ "PR commit": publication?.headSha, "Tested checkout": publication?.testedSha ?? run.source?.revision ?? "Unavailable",
    "Source matches PR": publication?.sourceMatches, Published: publication?.publishedAt,
    "Local changes": run.source?.dirty, Fingerprint: run.source?.fingerprint, Started: run.startedAt, Finished: run.finishedAt ?? "Incomplete",
    "Not selected": run.selection?.omitted?.join(", "), Runner: run.runner }, ["PR commit", "Tested checkout", "Fingerprint", "Not selected"]);
  const context = fields(run.context);
  const section = (title, body) => body ? `<h2>${title}</h2>${body}` : "";
  const content = [summary.join(""),
    section(`Requirements (${coverage.length})`, coverage.length && `<div class="Box"><table><thead><tr><th>Status</th><th>Requirement</th><th>Checks</th><th>Evidence</th></tr></thead>
      <tbody>${unsettledFirst(coverage).map(requirementRow).join("")}</tbody></table></div>`),
    section("Stages", record.stages.length && `<div class="Box">${record.stages.map(outcome).join("")}</div>`),
    section(`Checks (${checks.length})`, checks.length && `<div class="Box">${unsettledFirst(checks).map(checkDetails).join("")}</div>`),
    section(`Observations (${observations.length})`, observations.length && `<div class="Box">${unsettledFirst(observations).map(outcome).join("")}</div>`),
    `<h2>Run details</h2><details><summary>Source, timing and runner</summary>${source}</details>`,
    context && `<details><summary>Run context</summary>${context}</details>`, payload];

  return page({ title: "Verification report", runId: run.id, commit: publication?.headSha ?? run.source?.revision },
    content.filter(Boolean).join("\n"), reportStyles);
}

const comparisonStyles = `
.comparisons { display:grid; gap:16px; margin-top:16px } .comparisons > .Box { margin:0 }
figure.Box > figcaption { padding:12px 16px }
.toolbar { display:none; justify-content:space-between; gap:8px; padding:4px 16px; border-top:1px solid var(--border-muted); background:var(--bg-muted); color:var(--muted); font-size:12px }
.toolbar b { color:var(--fg); font-weight:600 }
.Box:has(.interactive) .toolbar { display:flex }
.pair { position:relative; border-top:1px solid var(--border); background:var(--bg-muted) }
.pair img { display:block; max-width:100%; max-height:min(70vh,720px); height:auto; width:auto; margin:auto }
.pair input,.divider { display:none }
.pair b { display:block; padding:8px 16px; font-weight:600 }
.pair b + img + b { border-top:1px solid var(--border-muted) }
.interactive b { display:none }
.interactive { display:grid; grid-template-columns:minmax(0,1fr); align-items:start; width:fit-content; max-width:100%; margin:auto; --split:50% }
.interactive img { grid-area:1/1; min-width:0 }
.interactive img:first-of-type { clip-path:inset(0 calc(100% - var(--split)) 0 0) }
.interactive img:last-of-type { clip-path:inset(0 0 0 var(--split)) }
.interactive input { display:block; position:absolute; inset:0; width:100%; height:100%; margin:0; opacity:0; cursor:ew-resize; touch-action:pan-y }
.pair:has(:focus-visible) { outline:2px solid var(--accent); outline-offset:-2px }
.interactive .divider { display:block; position:absolute; inset:0 auto 0 var(--split); width:2px; margin-left:-1px; background:var(--bg); box-shadow:0 0 0 1px var(--border); pointer-events:none }
.divider::before { content:''; position:absolute; top:50%; left:50%; width:12px; height:32px; transform:translate(-50%,-50%); background:var(--bg); border:1px solid var(--border); border-radius:6px; box-shadow:0 1px 3px #1f232840 }
`;

// Inline handlers, not <script>, match GitHub's visual-diff recipe; the hosted viewer did not run our script element.
const enhance = "this.parentElement.classList.add('interactive')";
const slide = "this.parentElement.style.setProperty('--split',this.value+'%');this.setAttribute('aria-valuetext',this.value+'% before, '+(100-this.value)+'% after')";

function screenshot({ src, alt }, handler = "") {
  const url = /^data:image\/[\w.+-]+[;,]/i.test(src) ? src : https(src);
  return `<img src="${escape(url)}" alt="${escape(alt)}"${handler && ` onload="${escape(handler)}"`}>`;
}

/** Comparison figures and their styles, shared by the delivery and Facts pages. */
export function renderComparisons(comparisons) {
  const figures = comparisons.map(({ id, title, summary, before, after }) => `<figure class="Box" id="${escape(id)}">
    <figcaption><h2>${escape(title)}</h2><p class="muted">${escape(summary)}</p></figcaption>
    <div class="toolbar" aria-hidden="true"><b>Before</b><span>Drag or use ← → to compare</span><b>After</b></div>
    <div class="pair"><b>Before</b>${screenshot(before)}<b>After</b>${screenshot(after, enhance)}<span class="divider" aria-hidden="true"></span>
      <input type="range" min="0" max="100" value="50" aria-label="Compare before and after: ${escape(title)}" aria-valuetext="50% before, 50% after" oninput="${escape(slide)}">
    </div></figure>`);
  const html = comparisons.length ? `<div class="comparisons">${figures.join("")}</div>` : '<p class="lead">No comparisons supplied.</p>';
  return { html, css: comparisonStyles };
}

export function renderVisualHTML({ title, runId, commit, comparisons }) {
  const { html, css } = renderComparisons(comparisons);
  return page({ kind: "Visual changes", title, runId, commit }, html, css);
}

const chartStyles = `
figure.Box { padding:12px 16px }
.readout { margin-top:4px; font-variant-numeric:tabular-nums }
.readout strong { font-weight:600 }
.measurement { display:grid; grid-template-columns:48px minmax(0,1fr) minmax(96px,auto); align-items:center; gap:12px; margin-top:8px; font-variant-numeric:tabular-nums }
.measurement > :last-child { text-align:right; white-space:nowrap }
.track { position:relative; height:12px }
.track::before { content:''; position:absolute; left:var(--zero); top:-4px; bottom:-4px; border-left:1px solid var(--border) }
.track span { position:absolute; height:100%; background:var(--data-before); border-radius:0 3px 3px 0 }
.after .track span { background:var(--data-after) }
.axis { margin-top:4px }
.axis .track { height:20px; font-size:12px; color:var(--muted) }
.axis .track::before { display:none }
.axis .track span { background:none; transform:translateX(-50%); height:auto }
figure details { margin-top:8px }
`;

const number = new Intl.NumberFormat("en-US", { maximumFractionDigits: 20 });
const signed = new Intl.NumberFormat("en-US", { maximumFractionDigits: 20, signDisplay: "exceptZero" });
const percent = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2, signDisplay: "exceptZero" });

/** Signed change readout; tiny relative changes never round to a spurious 0%. */
function change(before, after, unit) {
  if (before == null) return "No baseline";
  const delta = after - before;
  if (!Number.isFinite(delta)) return "Change exceeds numeric range";
  if (!delta) return "No change";
  const share = before ? delta / Math.abs(before) * 100 : 0;
  let relative = "";
  if (share) relative = Math.abs(share) < 0.005 ? " (under 0.01%)" : ` (${percent.format(share)}%)`;
  return `Change: ${signed.format(Number(delta.toPrecision(12)))} ${escape(unit)}${relative}`;
}

/** Before/after bars on a shared zero axis: negatives extend left of zero and a zero value draws no bar. */
function measurementBars({ unit, before, after, samples, baselineSamples }) {
  const scale = Math.max(Math.abs(before ?? 0), Math.abs(after)) || 1;
  const low = Math.min(0, before ?? 0, after) / scale;
  const span = Math.max(0, before ?? 0, after) / scale - low || 1;
  const zero = -low / span * 100;
  const bar = (label, value, count) => {
    const width = Math.abs(value) / scale / span * 100;
    const left = value < 0 ? zero - width : zero;
    const total = Array.isArray(count) ? count.length : count;
    return `<div class="measurement ${label.toLowerCase()}" data-value="${value}"><span>${label}</span>
      <div class="track" aria-hidden="true" style="--zero:${zero}%"><span style="left:${left}%;width:${width}%"></span></div>
      <span>${number.format(value)} ${escape(unit)}${total == null ? "" : ` <small>· ${plural(total, "sample")}</small>`}</span></div>`;
  };
  return `${before == null ? "" : bar("Before", before, baselineSamples)}${bar(before == null ? "Value" : "After", after, samples)}
    <div class="measurement axis" aria-hidden="true"><span></span><div class="track"><span style="left:${zero}%">0</span></div><span></span></div>`;
}

function metricFigure(metric) {
  const { name, unit, before, after, direction, context } = metric;
  if (!Number.isFinite(after) || (before != null && !Number.isFinite(before))) throw new Error(`Invalid measurement for ${name}.`);
  const preference = ["higher", "lower"].includes(direction) ? `${direction[0].toUpperCase()}${direction.slice(1)} is better` : "";
  const details = typeof context === "string" ? `<p>${escape(context)}</p>` : fields(context ?? {});
  return `<figure class="Box"><figcaption><h2>${escape(name)}</h2>
    <p class="readout"><strong>${change(before, after, unit)}</strong>${preference ? ` <small>· ${escape(preference)}</small>` : ""}</p></figcaption>
    ${measurementBars(metric)}
    ${details ? `<details><summary>Measurement context</summary>${details}</details>` : ""}</figure>`;
}

export function renderMetricsHTML({ title, runId, commit, metrics }) {
  const note = metrics.length ? "Each chart has its own scale, starting at zero." : "No measurements supplied.";
  return page({ kind: "Measurements", title, runId, commit }, `<p class="lead muted">${note}</p>${metrics.map(metricFigure).join("")}`, chartStyles);
}

const markdown = value => String(value).replace(/\s+/g, " ").trim().replace(/[\\`*_{}[\]()<>#+!|~&]/g, "\\$&")
  .replace(/^([-=])/, "\\$1").replace(/^(\d+)\./, "$1\\.").replaceAll("@", "@\u200b");

function markdownLink(label, url) {
  const target = https(url).replaceAll("(", "%28").replaceAll(")", "%29").replaceAll("&", "&amp;");
  return `[${markdown(label)}](${target})`;
}

export function renderWalkthrough({ title, chapters }) {
  const sections = [`# ${markdown(title)}`];
  for (const [index, chapter] of chapters.entries()) {
    sections.push(`## ${index + 1}. ${markdown(chapter.title)}`, markdown(chapter.summary));
    if (chapter.files?.length) sections.push(`**Files:** ${chapter.files.map(file => markdownLink(file.path, file.url)).join(" · ")}`);
    for (const image of chapter.screenshots ?? []) sections.push(`!${markdownLink(image.alt, image.url)}`);
  }
  return `${sections.join("\n\n")}\n`;
}
