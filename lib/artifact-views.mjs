import { renderRecord } from "./report.mjs";

const escape = value => String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;")
  .replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");

function https(url) {
  if (!/^https:\/\//i.test(url) || !URL.canParse(url)) throw new Error("Expected an HTTPS artifact link.");
  return new URL(url).href;
}

const styles = `
* { box-sizing:border-box }
body { margin:0; background:#f6f7f6; color:#202822; font:14px/1.55 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif; overflow-wrap:anywhere }
main { width:min(960px,94%); margin:0 auto; padding:24px 0 56px }
header,.row,nav { display:flex; align-items:center; flex-wrap:wrap; gap:8px 16px }
header { border-bottom:1px solid #e0e4e1; padding-bottom:16px; color:#5b655d; font-size:13px }
header strong { font-size:16px; color:#202822; letter-spacing:-.03em; margin-right:auto }
h1,h2,p,figure,dl { margin:0 }
h1 { font-size:clamp(23px,4vw,30px); line-height:1.25; letter-spacing:-.03em }
h2 { font-size:17px; letter-spacing:-.015em }
.heading { margin:26px 0 12px }
section,figure { background:white; border:1px solid #e0e4e1; border-radius:12px; margin-top:20px; padding:clamp(14px,3vw,24px) }
small,dt,.note { color:#5b655d; font-size:13px }
code { font:13px/1.5 SFMono-Regular,Consolas,monospace; white-space:pre-wrap }
a { color:#247247; text-underline-offset:3px }
:focus-visible { outline:3px solid #247247; outline-offset:3px }
nav,p,dl { margin-top:8px }
dl { display:grid; grid-template-columns:minmax(0,24%) minmax(0,1fr); gap:6px 12px }
dd { margin:0 }
@media (max-width:560px) { dl { grid-template-columns:minmax(0,1fr); gap:2px 0 } dd + dt { margin-top:8px } }
.entry { border-top:1px solid #e0e4e1; padding-top:14px; margin-top:14px }
summary { cursor:pointer }
summary strong { margin:0 12px 0 4px }
.status { display:inline-block; border-radius:6px; padding:2px 8px; font-size:13px; font-weight:600; color:#81520e; background:#fff4db }
.passed,.verified { background:#e6f5ec; color:#20643f }
.failed { background:#ffefee; color:#a12e2a }
.gaps { border-left:4px solid #946119 }
ul { margin:8px 0 0; padding-left:20px }
li+li { margin-top:6px }
`;

function page({ title, runId, commit }, content, css = "", script = "") {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escape(title)} · Groundwork</title><style>${styles}${css}</style></head>
<body><main><header><strong>Groundwork</strong><span>Run <code>${escape(runId)}</code></span>
${commit ? `<span>Commit <code title="${escape(commit)}">${escape(commit.slice(0, 12))}</code></span>` : ""}</header>
<h1 class="heading">${escape(title)}</h1>${content}</main>${script}</body></html>\n`;
}

function fields(values) {
  const rows = [];
  for (const [name, value] of Object.entries(values)) {
    if (value == null || value === "") continue;
    const text = typeof value === "object" ? JSON.stringify(value) : value;
    rows.push(`<dt>${escape(name)}</dt><dd><code>${escape(text)}</code></dd>`);
  }
  return rows.length ? `<dl>${rows.join("")}</dl>` : "";
}

function status(value) {
  return `<span class="status ${escape(value)}">${escape(value)}</span>`;
}

function section(title, entries) {
  if (!entries.length) return "";
  return `<section><h2>${title}</h2>${entries.join("")}</section>`;
}

function outcome(item) {
  return `<div class="entry"><div class="row">${status(item.status)}<strong>${escape(item.id ?? item.name)}</strong>
    ${item.review ? "<small>Review required</small>" : ""}</div>
    ${item.expect || item.observed ? `<p>${escape(item.expect ?? item.observed)}</p>` : ""}
    ${item.reason ? `<p>${escape(item.reason)}</p>` : ""}
    ${fields({ Checks: item.checks?.join(", "), Observations: item.observations?.join(", "), Covers: item.covers?.join(", "),
      Evidence: item.evidence?.map(file => file.path ?? file).join(", ") })}</div>`;
}

function checkDetails(check) {
  const { receipt, trialSummary, comparison } = check;
  let origin = "";
  if (receipt?.disposition === "executed") origin = "Fresh execution";
  if (receipt?.disposition === "reused") origin = `Reused from ${receipt.run ?? "an earlier run"}`;
  const details = fields({ Command: check.command, Selection: check.reasons.join("; "), Requirements: check.requirements.join(", "),
    Receipt: receipt?.id, Reason: receipt?.reason, Recorded: receipt?.recordedAt,
    Trials: trialSummary && `${trialSummary.passed}/${trialSummary.total} passed`,
    Comparison: comparison && `${comparison.status}: ${comparison.reason}`,
    Evidence: [check.log, ...check.artifacts.map(item => item.path)].join(", ") });

  return `<details class="entry"${check.status === "passed" ? "" : " open"}>
    <summary><strong>${escape(check.name)}</strong>${status(check.status)} <small>${escape(origin)}</small></summary>
    <p>${escape(check.expect)}</p>${check.reason ? `<p>${escape(check.reason)}</p>` : ""}${details}</details>`;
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
    items.push(url ? anchor(path, url) : escape(path));
  }
  return items.length ? `<nav aria-label="References">${items.join("")}</nav>` : "";
}

function totals(label, items) {
  if (!items.length) return "";
  const counts = new Map();
  for (const { status } of items) counts.set(status, (counts.get(status) ?? 0) + 1);
  return `<span>${label}: ${Array.from(counts, ([key, count]) => `${count} ${escape(key)}`).join(", ")}</span>`;
}

export function renderReportHTML(record, { publication = null, links = {} } = {}) {
  const markdown = renderRecord(record, { publication });
  const payload = markdown.slice(markdown.lastIndexOf("<!-- groundwork-record:v1\n"));
  const { run, plan, checks, observations } = record;
  const assessment = publication?.assessment;
  const current = publication?.status ?? assessment?.status ?? record.status;
  const coverage = assessment?.coverage?.map(item => ({ ...item,
    review: plan?.requirements.find(requirement => requirement.id === item.id)?.review ?? item.review })) ?? record.coverage;
  const gaps = new Set([...(assessment?.problems ?? []), ...record.gaps]);

  const summary = [`<div class="row"><strong>${publication ? "Publication" : "Recorded run"}</strong>${status(current)}`];
  if (publication) summary.push(`<span>Recorded run: ${escape(record.status)}</span>`);
  if (publication?.sourceMatches === true) summary.push("<span>The tested source matches the PR commit.</span>");
  if (publication?.sourceMatches === false) summary.push("<span>The tested source does not match the PR commit.</span>");
  summary.push("</div>", `<p>${escape(plan?.goal ?? "This run has no verification plan.")}</p>`,
    `<p class="row note">${totals("Requirements", coverage)}${totals("Recorded checks", checks)}${totals("Recorded observations", observations)}</p>`,
    references(plan, links));
  if (gaps.size) summary.push(`<section class="gaps"><h2>Gaps</h2><ul>${Array.from(gaps, gap => `<li>${escape(gap)}</li>`).join("")}</ul></section>`);

  const source = fields({ "PR commit": publication?.headSha, "Tested checkout": publication?.testedSha ?? run.source?.revision ?? "Unavailable",
    "Source matches PR": publication?.sourceMatches, Published: publication?.publishedAt,
    "Local changes": run.source?.dirty, Fingerprint: run.source?.fingerprint, Started: run.startedAt, Finished: run.finishedAt ?? "Incomplete",
    "Not selected": run.selection?.omitted?.join(", "), Runner: run.runner });
  const content = [summary.join(""), section("Requirements", coverage.map(outcome)), section("Stages", record.stages.map(outcome)),
    section(`Recorded checks (${checks.length})`, checks.map(checkDetails)), section("Recorded observations", observations.map(outcome)),
    section("Run details", [source]), section("Context", [fields(run.context)].filter(Boolean)), payload];

  return page({ title: "Verification report", runId: run.id, commit: publication?.headSha ?? run.source?.revision }, content.join("\n"));
}

const comparisonStyles = `
.pair { margin:16px auto 0; position:relative; width:fit-content; max-width:100%; border:1px solid #d4dad5; border-radius:8px; overflow:hidden }
.pair img { display:block; max-width:100%; max-height:85vh; height:auto; width:auto; margin:auto }
.pair input,.divider,.labels,.hint { display:none }
.pair b { display:block; padding:8px 12px }
.interactive b { display:none }
.hint:has(~ figure .interactive) { display:block }
.interactive { display:grid; grid-template-columns:minmax(0,1fr); align-items:start; --split:50% }
.interactive img { grid-area:1/1; margin:0 auto; min-width:0 }
.interactive img:first-of-type { clip-path:inset(0 calc(100% - var(--split)) 0 0) }
.interactive img:last-of-type { clip-path:inset(0 0 0 var(--split)) }
.interactive input { display:block; position:absolute; inset:0; width:100%; height:100%; margin:0; opacity:0; cursor:ew-resize; touch-action:pan-y }
.pair:has(:focus-visible) { outline:3px solid #247247; outline-offset:3px }
.interactive .divider { display:block; position:absolute; inset:0 auto 0 var(--split); width:2px; background:white; box-shadow:0 0 4px #202822; pointer-events:none }
.divider::before { content:'‹  ›'; white-space:pre; position:absolute; top:50%; transform:translate(-50%,-50%); background:white; border:1px solid #d4dad5; border-radius:50%; width:40px; line-height:40px; text-align:center; font-size:20px; box-shadow:0 1px 5px #20282240 }
.labels:has(+ .interactive) { display:flex; justify-content:space-between; margin-top:12px; font-weight:600 }
`;

const sliderScript = `<script>
for (const slider of document.querySelectorAll('input[type=range]')) {
  const pair = slider.parentElement;
  pair.classList.add('interactive');
  slider.addEventListener('input', () => {
    pair.style.setProperty('--split', slider.value + '%');
    slider.setAttribute('aria-valuetext', slider.value + '% before, ' + (100 - slider.value) + '% after');
  });
}
</script>`;

function screenshot({ src, alt }) {
  const url = /^data:image\/[\w.+-]+[;,]/i.test(src) ? src : https(src);
  return `<img src="${escape(url)}" alt="${escape(alt)}">`;
}

export function renderVisualHTML({ title, runId, commit, comparisons }) {
  const figures = comparisons.map(({ id, title, summary, before, after }) => `<figure id="${escape(id)}">
    <figcaption><h2>${escape(title)}</h2><p>${escape(summary)}</p></figcaption>
    <div class="labels"><span>Before</span><span>After</span></div>
    <div class="pair"><b>Before</b>${screenshot(before)}<b>After</b>${screenshot(after)}<span class="divider" aria-hidden="true"></span>
      <input type="range" min="0" max="100" value="50" aria-label="Compare before and after: ${escape(title)}" aria-valuetext="50% before, 50% after">
    </div></figure>`);
  const hint = comparisons.length ? '<p class="hint">Drag the divider or use the arrow keys to compare each change.</p>' : "<p>No comparisons supplied.</p>";
  return page({ title, runId, commit }, hint + figures.join(""), comparisonStyles, sliderScript);
}

const chartStyles = `
.measurement { display:grid; grid-template-columns:52px minmax(0,1fr) minmax(72px,24%); align-items:center; gap:12px; margin-top:16px }
.measurement code { text-align:right; font-weight:600 }
.track { position:relative; background:#f1f3f2; height:14px; border-radius:3px }
.track::before { content:''; position:absolute; left:var(--zero); top:-4px; bottom:-4px; border-left:1px solid #5b655d }
.track span { position:absolute; height:100%; background:#929d96; border-radius:3px }
.after .track span { background:#345a73 }
.change { margin-left:auto; font-variant-numeric:tabular-nums }
`;

function metricFigure({ name, unit, before, after, samples, baselineSamples, direction, context }) {
  if (!Number.isFinite(after) || (before != null && !Number.isFinite(before))) throw new Error(`Invalid measurement for ${name}.`);
  const scale = Math.max(Math.abs(before ?? 0), Math.abs(after)) || 1;
  const low = Math.min(0, before ?? 0, after) / scale;
  const span = Math.max(0, before ?? 0, after) / scale - low || 1;
  const zero = -low / span * 100;
  const bar = (label, value, count) => {
    const width = Math.abs(value) / scale / span * 100;
    const left = value < 0 ? zero - width : zero;
    const total = Array.isArray(count) ? count.length : count;
    return `<div class="measurement ${label.toLowerCase()}"><span>${label}</span>
      <div class="track" aria-hidden="true" style="--zero:${zero}%"><span style="left:${left}%;width:${width}%"></span></div>
      <code>${value} ${escape(unit)}${total == null ? "" : `<br><small>${escape(total)} ${total === 1 ? "sample" : "samples"}</small>`}</code></div>`;
  };

  let change = "No baseline";
  if (before != null) {
    const delta = after - before;
    change = "No change";
    if (delta) change = `Change: ${delta > 0 ? "+" : ""}${Number(delta.toPrecision(12))} ${escape(unit)}`;
    if (!Number.isFinite(delta)) change = "Change exceeds numeric range";
  }
  const preference = ["higher", "lower"].includes(direction) ? `Target: ${direction}` : "";
  const details = typeof context === "string" ? `<p class="note">${escape(context)}</p>` : fields(context ?? {});
  return `<figure><figcaption><div class="row"><h2>${escape(name)}</h2><strong class="change">${change}</strong></div>
    ${preference ? `<small>${escape(preference)}</small>` : ""}</figcaption>
    ${before == null ? "" : bar("Before", before, baselineSamples)}${bar(before == null ? "Value" : "After", after, samples)}${details}</figure>`;
}

export function renderMetricsHTML({ title, runId, commit, metrics }) {
  const note = metrics.length ? "Each chart has its own scale. The vertical line marks zero." : "No measurements supplied.";
  return page({ title, runId, commit }, `<p>${note}</p>${metrics.map(metricFigure).join("")}`, chartStyles);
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
