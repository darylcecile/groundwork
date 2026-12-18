import { renderComparisons } from "./artifact-views.mjs";
import { churn, duration, escape, fileList, https, icon, linkDisclosure, page, plural, tone } from "./facts-ui.mjs";

const STATUSES = ["passed", "failed", "inconclusive"];
const PHASES = ["implementation", "planning", "agent"];

const sum = values => values.reduce((total, value) => total + value, 0);
const known = value => Number.isSafeInteger(value) && value >= 0;

/* ---------- Code tour ---------- */

function totalChurn(files) {
  if (!files.length || !files.every(file => known(file.additions) && known(file.deletions))) return "";
  return churn(sum(files.map(file => file.additions)), sum(files.map(file => file.deletions)));
}

/** One lane of an authored flow. A step that appears in only one lane is marked as removed or added. */
function lane(name, steps, other, change) {
  const nodes = steps.map((step, index) => {
    const kind = other.has(step) ? "same" : change;
    const arrow = index ? `<svg class="link" viewBox="0 0 24 10" aria-hidden="true"><path d="M1 5h20M17 1.5 21 5l-4 3.5"/></svg>` : "";
    const label = kind === "same" ? "" : `<span class="sr">${change === "gone" ? "Only before" : "Only after"}: </span>`;
    return `<li class="node ${kind}">${arrow}${label}${escape(step)}</li>`;
  });
  return `<div class="lane"><p class="lane-name">${name}</p><ol>${nodes.join("")}</ol></div>`;
}

function flowFigure({ before, after }) {
  const was = new Set(before);
  const now = new Set(after);
  return `<figure class="flow"><div class="lanes">${lane("Before", before, now, "gone")}${lane("After", after, was, "new")}</div>
    <figcaption><span class="key"><i class="same"></i>In both</span><span class="key"><i class="gone"></i>Only before</span><span class="key"><i class="new"></i>Only after</span>
    <span class="who">The author describes this flow. It is not execution evidence.</span></figcaption></figure>`;
}

function stop(number, { title, summary, files, flow, open }) {
  const meta = [plural(files.length, "file"), totalChurn(files)].filter(Boolean).join("");
  const note = summary ? `<span class="sum">${escape(summary)}</span>` : "";
  return `<li class="stop"><details${open ? " open" : ""}><summary><span class="node-num">${number}</span><span class="stop-text"><strong>${escape(title)}</strong>${note}</span>
    <span class="stop-meta">${meta}</span>${icon("chevron")}</summary><div class="stop-body">${flow ? flowFigure(flow) : ""}${fileList(files)}</div></details></li>`;
}

function briefStops(chapters, files) {
  const byPath = new Map(files.map(file => [file.path, file]));
  return chapters.map((chapter, index) => ({
    title: chapter.title, summary: chapter.summary, flow: chapter.flow, open: index === 0,
    files: (chapter.files || []).map(path => byPath.get(path) || { path }),
  }));
}

function groupKey(path) {
  const parts = path.split("/");
  if (parts.length === 1) return "Root files";
  return parts.length > 2 && ["lib", "src", "packages", "apps", "test", "tests"].includes(parts[0]) ? `${parts[0]}/${parts[1]}` : parts[0];
}

function statusSummary(files) {
  const counts = new Map();
  for (const { status } of files) if (status && status !== "modified") counts.set(status, (counts.get(status) ?? 0) + 1);
  return [...counts].map(([status, count]) => `${count} ${status}`).join(", ");
}

function autoStops(files) {
  const groups = new Map();
  for (const file of files) {
    const key = groupKey(file.path);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(file);
  }
  return [...groups]
    .sort(([a, left], [b, right]) => right.length - left.length || a.localeCompare(b))
    .map(([key, items], index) => ({
      title: key, summary: statusSummary(items), open: index === 0,
      files: items.sort((a, b) => a.path.localeCompare(b.path)),
    }));
}

function tourParts(files, chapters) {
  if (!chapters?.length) {
    const stops = autoStops(files);
    return { stops, note: `${plural(files.length, "changed file")} in ${plural(stops.length, "folder")}. The author supplied no tour, so the stops follow folders.` };
  }
  const stops = briefStops(chapters, files);
  const covered = new Set(stops.flatMap(item => item.files.map(file => file.path)));
  const omitted = files.filter(file => !covered.has(file.path));
  const scope = files.length ? ` through ${covered.size} of ${plural(files.length, "changed file")}` : "";
  const rest = omitted.length
    ? `<details class="rest"><summary>${icon("chevron")}${plural(omitted.length, "changed file")} not in a stop</summary>${fileList(omitted)}</details>` : "";
  return { stops, rest, note: `${plural(stops.length, "stop")} by the author${scope}.` };
}

const TOUR_CSS = `
.tour-note { margin-top:6px; color:var(--muted) }
.stops { margin-top:24px }
.stop { position:relative } .stop + .stop { margin-top:6px }
.stop:not(:last-child)::before { content:""; position:absolute; left:13px; top:34px; bottom:-12px; border-left:2px solid var(--border-muted) }
.stop > details > summary { display:grid; grid-template-columns:28px minmax(0,1fr) auto 16px; gap:4px 14px; align-items:start; padding:6px 10px 6px 0; border-radius:8px }
.stop > details > summary:hover .stop-text strong { color:var(--accent) }
.stop > details > summary:focus-visible { outline-offset:2px }
.node-num { position:relative; display:grid; place-items:center; width:28px; height:28px; border:2px solid var(--accent); border-radius:50%; background:var(--bg); color:var(--accent); font:600 12px/1 var(--mono) }
.stop > details[open] .node-num { background:var(--accent); color:var(--bg) }
.stop-text { display:grid; gap:2px; min-width:0; padding-top:3px } .stop-text strong { font-size:15px; line-height:22px; font-weight:600 }
.sum { color:var(--muted); max-width:72ch } .stop-meta { display:flex; gap:10px; padding-top:6px; color:var(--muted); font-size:12px; line-height:18px; white-space:nowrap }
.stop > details > summary > .ic-chevron { margin-top:7px }
.stop-body { display:grid; gap:16px; padding:10px 0 22px 42px }
.flow { padding:14px 16px 12px; border:1px solid var(--border); border-radius:10px; background:var(--bg-muted) }
.lanes { display:grid; gap:12px }
.lane { display:grid; grid-template-columns:52px minmax(0,1fr); align-items:center; gap:12px }
.lane-name { color:var(--muted); font-size:12px; line-height:18px; font-weight:600 }
.lane ol { display:flex; gap:24px }
.node { position:relative; flex:1 1 0; min-width:0; padding:8px 10px; border:1px solid var(--border); border-radius:8px; background:var(--bg); font-size:13px; line-height:18px; text-wrap:pretty }
.node.gone { border-color:var(--danger); background:var(--danger-bg); box-shadow:inset 3px 0 0 var(--danger) }
.node.new { border-color:var(--success); background:var(--success-bg); box-shadow:inset 3px 0 0 var(--success) }
.node .link { position:absolute; left:-24px; top:50%; width:24px; height:10px; margin-top:-5px; padding:0 2px; fill:none; stroke:var(--muted); stroke-width:1.5; stroke-linecap:round; stroke-linejoin:round }
.flow figcaption { display:flex; flex-wrap:wrap; align-items:center; gap:4px 16px; margin-top:12px; padding-top:10px; border-top:1px solid var(--border-muted); color:var(--muted); font-size:12px; line-height:18px }
.key { display:inline-flex; align-items:center; gap:6px } .key i { width:10px; height:10px; border:1px solid var(--border); border-radius:3px; background:var(--bg) }
.key .gone { border-color:var(--danger); background:var(--danger-bg) } .key .new { border-color:var(--success); background:var(--success-bg) }
.who { margin-left:auto }
.rest { margin:16px 0 0 42px } .rest > summary { display:inline-flex; align-items:center; gap:8px; color:var(--muted) } .rest > .filelist { margin-top:8px }
@media (max-width:600px) {
  .stop:not(:last-child)::before { left:11px; top:30px } .node-num { width:24px; height:24px } .stop > details > summary { grid-template-columns:24px minmax(0,1fr) 16px; gap:4px 12px }
  .stop-meta { grid-column:2; grid-row:2; padding-top:0 } .stop > details > summary > .ic-chevron { grid-column:3; grid-row:1 }
  .stop-body { padding:8px 0 20px 36px } .rest { margin-left:36px }
  .flow { padding:12px } .lanes { grid-template-columns:1fr 1fr; gap:10px } .lane { grid-template-columns:minmax(0,1fr); align-items:start; align-content:start; gap:6px }
  .lane ol { flex-direction:column; gap:18px } .node .link { left:50%; top:-18px; width:18px; margin:0 0 0 -9px; transform:rotate(90deg); transform-origin:center }
  .who { margin-left:0 }
}
`;

export function renderTour(options) {
  const files = options.files || [];
  const { stops, note, rest = "" } = tourParts(files, options.brief?.chapters);
  const body = stops.length
    ? `<ol class="stops">${stops.map((item, index) => stop(index + 1, item)).join("")}</ol>${rest}`
    : "";
  const intro = stops.length ? note : "No changed files are recorded.";
  return page(options, "Code tour", `<p class="tour-note">${escape(intro)}</p>${body}`, TOUR_CSS);
}

/* ---------- Agent trace ---------- */

const RESULT = {
  passed: { word: "Succeeded", mark: "" },
  failed: { word: "Failed", mark: "✕" },
  inconclusive: { word: "No result", mark: "?" },
};
const PHASE_NAME = { implementation: "Implementation", planning: "Planning", agent: "Verification" };
// Local harness hooks have no matching run stage, so implementation has no phase total.
const PHASE_STAGE = { implementation: null, planning: /planning/i, agent: /agent|behaviou?r/i };
const HARNESS_NAME = { opencode: "OpenCode", claude: "Claude Code", codex: "Codex", copilot: "Copilot CLI" };
const isLocal = step => step.phase === "implementation";
const stepPhase = step => isLocal(step) ? `${PHASE_NAME.implementation} · ${HARNESS_NAME[step.harness] || "Unknown harness"}` : PHASE_NAME[step.phase];
const resultWord = step => isLocal(step) && step.status === "inconclusive" ? "Unknown result" : RESULT[step.status].word;

function traceSteps(trace) {
  return (Array.isArray(trace) ? trace : []).map((step, index) => ({
    index, label: String(step.label || "Tool call"),
    phase: PHASES.includes(step.phase) ? step.phase : "agent",
    harness: Object.hasOwn(HARNESS_NAME, step.harness) ? step.harness : null,
    status: STATUSES.includes(step.status) ? step.status : "inconclusive",
    ms: Number.isFinite(step.durationMs) && step.durationMs >= 0 ? step.durationMs : null,
  }));
}

function phaseStages(record, steps) {
  const stages = Array.isArray(record?.stages) ? record.stages : [];
  return PHASES.flatMap(phase => {
    const own = steps.filter(step => step.phase === phase);
    if (!own.length) return [];
    return [{ phase, steps: own, stage: PHASE_STAGE[phase] && stages.find(stage => !stage.skipped && PHASE_STAGE[phase].test(stage.name || "")) }];
  });
}

// An inline handler, not a <script>, so the hosted viewer can open the call. Without scripts the link still scrolls to it.
const callLink = (number, label, body) =>
  `<a href="#call-${number}" aria-label="${escape(label)}" onclick="document.getElementById('call-${number}').open=true">${body}</a>`;

function stepBar(step, total, max, open) {
  const result = RESULT[step.status];
  const time = step.ms === null ? (isLocal(step) ? "hook time unknown" : "time not recorded") : `${isLocal(step) ? "hook " : ""}${duration(step.ms)}`;
  const height = step.ms === null ? "" : ` style="--h:${Math.max(2, step.ms / max * 100).toFixed(1)}%"`;
  const untimed = step.ms === null ? " untimed" : "";
  const name = `Call ${step.index + 1} of ${total}: ${stepPhase(step)}, ${step.label}, ${resultWord(step).toLowerCase()}, ${time}`;
  const readout = `<span class="ro-n">Call ${step.index + 1} of ${total}</span><b>${escape(step.label)}</b>`
    + `<span class="ro-s t-${step.status}">${result.mark ? `${result.mark} ` : ""}${resultWord(step)}</span><span class="num">${escape(time)}</span><span>${escape(stepPhase(step))}</span>`;
  return `<details id="call-${step.index + 1}" name="trace-call" class="call c-${step.status}${untimed}"${open ? " open" : ""}><summary title="${escape(name)}"><span class="sr">${escape(name)}</span><span class="col" aria-hidden="true"><i${height}></i></span><span class="mk" aria-hidden="true">${result.mark}</span></summary><p class="ro">${readout}</p></details>`;
}

function phaseLabel({ phase, stage, steps }, linked) {
  const first = steps[0].index + 1;
  const name = linked ? callLink(first, `${PHASE_NAME[phase]}: select call ${first}, the first call of this phase`, PHASE_NAME[phase]) : PHASE_NAME[phase];
  const time = stage && duration(stage.durationMs);
  const failed = stage?.status === "failed" ? '<span class="t-failed"> · failed</span>' : "";
  return `<p class="gl"><b>${name}</b><span>${plural(steps.length, "call")}${time ? ` · ${escape(time)}` : ""}</span>${failed}</p>`;
}

function skyline(steps, groups) {
  const max = Math.max(...steps.map(step => step.ms ?? 0), 1);
  const focus = steps.find(step => step.status === "failed") || steps.find(step => step.status === "inconclusive") || steps[0];
  const linked = groups.length > 1;
  const columns = groups.map(group => {
    const bars = group.steps.map(step => stepBar(step, steps.length, max, step === focus)).join("");
    return `<div class="grp" role="group" aria-label="${PHASE_NAME[group.phase]} calls" style="flex-grow:${group.steps.length}"><div class="bars">${bars}</div></div>`;
  }).join("");
  let labels = "";
  for (const group of groups) {
    if (linked || duration(group.stage?.durationMs)) labels += phaseLabel(group, linked);
  }
  const nav = labels ? `<nav class="phases" aria-label="Phases">${labels}</nav>` : "";
  const scale = steps.some(step => step.ms !== null) ? duration(max) : "No call has a recorded time";
  const size = steps.length > 48 ? " wide" : "";
  return `<figure class="sky${size}" aria-label="Tool calls in start order. Bar height shows call duration.">
    <div class="axis"><span>${escape(scale)}</span><span>Start order →</span></div>${nav}<div class="track">${columns}</div>
    ${size === " wide" ? '<p class="more" aria-hidden="true">Scroll sideways to see all calls →</p>' : ""}</figure>`;
}

function traceSummary(steps) {
  const failed = steps.filter(step => step.status === "failed");
  const unknown = steps.filter(step => step.status === "inconclusive").length;
  const parts = [`<span><b>${steps.length}</b> tool ${steps.length === 1 ? "call" : "calls"}</span>`];
  if (failed.length) {
    const links = failed.map(step => callLink(step.index + 1, `Select failed call ${step.index + 1}`, `#${step.index + 1}`));
    parts.push(`<span class="t-failed"><b>${failed.length}</b> failed</span><span class="jump">${links.join("")}</span>`);
  } else parts.push("<span><b>0</b> failed</span>");
  if (unknown) parts.push(`<span class="t-inconclusive"><b>${unknown}</b> with no result</span>`);
  return `<p class="trace-sum">${parts.join("")}</p>`;
}

const LEGEND_KEYS = [["passed", "Succeeded"], ["failed", "Failed"], ["inconclusive", "No result"]];

/** A key only for the kinds the chart shows, and only when it shows more than one kind. */
function legend(steps) {
  const keys = LEGEND_KEYS.filter(([status]) => steps.some(step => step.status === status));
  if (steps.some(step => step.ms === null)) keys.push(["untimed", "No time recorded"]);
  if (keys.length < 2) return "";
  return `<p class="legend">${keys.map(([kind, word]) => `<span><i class="k-${kind}"></i>${word}</span>`).join("")}</p>`;
}

/* A short trace is a list. Each row is one call, and its bar shares one scale with the other rows. */

const LIST_LIMIT = 10;
const wholePercent = new Intl.NumberFormat("en-US", { style: "percent", maximumFractionDigits: 0 });
const NOTE = {
  failed: "The tool reported a failure. The record does not keep the error output. A failed tool call does not always cause a failed verification.",
  inconclusive: "The record has no completion status for this call.",
};
const LOCAL_UNKNOWN = "The harness did not report a success or failure status for this call.";

/** Share of the summed call durations. Calls can overlap, so this is not a share of wall time. */
function timeShare(step, steps) {
  const timed = steps.filter(item => item.ms !== null);
  const total = sum(timed.map(item => item.ms));
  if (step.ms === null || timed.length < 2 || !total) return "";
  const part = step.ms / total;
  const amount = part > 0 && part < 0.005 ? "Less than 1%" : wholePercent.format(part);
  const scope = timed.length < steps.length ? ` for ${timed.length} timed calls` : "";
  const longest = timed.every(item => item.ms <= step.ms) && timed.some(item => item.ms < step.ms) ? " · Longest call" : "";
  return `${amount} of ${duration(total)} summed call time${scope}${longest}`;
}

function phaseFacts(step, groups) {
  const group = groups.find(item => item.phase === step.phase);
  const parts = [];
  if (groups.length > 1) parts.push(`Call ${group.steps.indexOf(step) + 1} of ${group.steps.length}`);
  const time = duration(group.stage?.durationMs);
  if (time) parts.push(`${time} total`);
  if (group.stage?.status === "failed") parts.push('<span class="t-failed">Failed</span>');
  return parts.join(" · ");
}

function callDetail(step, steps, groups) {
  const fields = [["Share of time", timeShare(step, steps)], [`${PHASE_NAME[step.phase]} phase`, phaseFacts(step, groups)]];
  let rows = "";
  for (const [name, value] of fields) if (value) rows += `<dt>${name}</dt><dd>${value}</dd>`;
  const note = isLocal(step) && step.status === "inconclusive" ? LOCAL_UNKNOWN : NOTE[step.status];
  return `${rows ? `<dl class="fields">${rows}</dl>` : ""}${note ? `<p class="cnote">${note}</p>` : ""}`;
}

const callTime = step => step.ms === null ? (isLocal(step) ? "Unknown" : "Not recorded") : duration(step.ms);
const widest = values => Math.max(...values.map(value => value.length));

function callRow(step, steps, groups, max) {
  const number = step.index + 1;
  const fill = step.ms === null ? "" : `<i style="width:${(step.ms / max * 100).toFixed(1)}%"></i>`;
  const summary = `<span class="n"><span class="sr">Call </span>${number}</span>`
    + `<span class="what"><b>${escape(step.label)}</b><span class="ph">${escape(stepPhase(step))}</span></span>`
    + `<span class="res">${icon(tone(step.status))}${resultWord(step)}</span><span class="bar" aria-hidden="true">${fill}</span>`
    + `<span class="dur num">${callTime(step)}</span>`;
  const kind = `crow c-${step.status}${step.ms === null ? " untimed" : ""}`;
  const detail = callDetail(step, steps, groups);
  if (!detail) return `<li><div id="call-${number}" class="${kind}"><div class="crow-row">${summary}</div></div></li>`;
  return `<li><details id="call-${number}" class="${kind}"${step.status === "failed" ? " open" : ""}><summary>${summary}${icon("chevron")}</summary><div class="cbody">${detail}</div></details></li>`;
}

function callList(steps, groups) {
  const max = Math.max(...steps.map(step => step.ms ?? 0), 1);
  const local = steps.some(isLocal) ? `;--pw:${widest(steps.map(stepPhase))}ch;--rw:calc(${widest(steps.map(resultWord))}ch + 22px)` : "";
  const columns = `--lw:${widest(steps.map(step => step.label))}ch;--dw:${widest(steps.map(callTime))}ch${local}`;
  const rows = steps.map(step => callRow(step, steps, groups, max)).join("");
  return `<ol class="calls" aria-label="Tool calls in start order" style="${columns}">${rows}</ol>`;
}

const TRACE_CSS = `
.trace-intro { margin-top:6px; color:var(--muted); max-width:72ch }
.trace-sum { display:flex; flex-wrap:wrap; align-items:center; gap:6px 18px; margin-top:20px; font-size:14px; font-variant-numeric:tabular-nums }
.trace-sum b { font-size:20px; line-height:24px; font-weight:600; margin-right:4px; letter-spacing:-.01em }
.jump { display:inline-flex; gap:6px; margin-left:-8px }
.jump a { padding:1px 8px; border:1px solid var(--danger); border-radius:6px; color:var(--danger); font:600 12px/20px var(--mono) }
.jump a:hover { background:var(--danger-bg); text-decoration:none }
.calls { margin-top:14px; border:1px solid var(--border); border-radius:10px; overflow:hidden }
.calls > li + li { border-top:1px solid var(--border-muted) }
.crow > summary, .crow-row { display:grid; grid-template-columns:20px clamp(4rem,var(--lw),14rem) var(--pw,5.5rem) var(--rw,6rem) minmax(48px,1fr) var(--dw) 16px;
  grid-template-areas:"n lbl ph res bar dur chev"; gap:4px 12px; align-items:center; padding:9px 14px; font-size:13px; line-height:20px }
.crow > summary:hover, .crow[open] > summary { background:var(--bg-muted) }
.crow > summary:focus-visible { outline-offset:-2px; border-radius:0 }
.crow .n { grid-area:n; color:var(--muted); font:12px/20px var(--mono); text-align:right }
.crow .what { display:contents } .crow .what b { grid-area:lbl; font-size:14px; font-weight:500 } .crow .ph { grid-area:ph; color:var(--muted) }
.crow .res { grid-area:res; display:inline-flex; align-items:center; gap:6px; color:var(--muted); white-space:nowrap }
.c-failed .res { color:var(--danger); font-weight:600 } .c-inconclusive .res { color:var(--attention) }
.crow .bar { grid-area:bar; height:8px; border-radius:2px; background:color-mix(in srgb, var(--border) 40%, transparent) }
.crow .bar i { display:block; height:100%; min-width:2px; border-radius:2px; background:color-mix(in srgb, var(--accent) 62%, var(--bg)) }
.c-failed .bar i { background:var(--danger) } .c-inconclusive .bar i { background:var(--attention) }
.c-passed > summary:hover .bar i, .c-passed[open] .bar i { background:var(--accent) }
.crow.untimed .bar { background:none; border:1px dashed var(--border) }
.crow .dur { grid-area:dur; text-align:right; white-space:nowrap } .crow.untimed .dur { color:var(--muted); font-size:12px }
.crow > summary > .ic-chevron { grid-area:chev }
.cbody { display:grid; gap:6px; padding:0 14px 12px 46px; background:var(--bg-muted) }
.cnote { color:var(--muted); font-size:12px; line-height:18px; max-width:72ch }
.sky { position:relative; margin-top:14px; padding:12px 16px 76px; border:1px solid var(--border); border-radius:10px }
.axis { display:flex; justify-content:space-between; gap:12px; font-size:12px; color:var(--muted); font-variant-numeric:tabular-nums }
.track { display:flex; gap:14px; margin-top:6px; overflow-x:auto; padding-bottom:4px }
.grp { display:grid; gap:6px; flex:1 1 0; min-width:min-content } .grp + .grp { padding-left:14px; border-left:1px dashed var(--border) }
.gl { display:flex; flex-wrap:wrap; gap:0 8px; font-size:12px; line-height:18px; color:var(--muted); white-space:nowrap } .gl b { color:var(--fg); font-weight:600 }
.gl a { color:var(--accent) }
.phases { display:flex; flex-wrap:wrap; gap:4px 20px; margin-top:6px } .phases .gl + .gl { padding-left:20px; border-left:1px dashed var(--border) }
.bars { display:flex; align-items:stretch; gap:2px; height:168px; padding-top:1px;
  background:repeating-linear-gradient(90deg, var(--border-muted) 0 4px, transparent 4px 8px) 0 0 / 100% 1px no-repeat,
    linear-gradient(var(--border), var(--border)) 0 calc(100% - 16px) / 100% 1px no-repeat }
.call { flex:1 1 0; min-width:5px }
.call summary { position:relative; display:flex; flex-direction:column; height:100%; cursor:pointer; border-radius:3px 3px 0 0 }
.call summary:focus-visible { outline:2px solid var(--fg); outline-offset:1px }
.mk { height:16px; font:700 11px/16px var(--mono); text-align:center } .c-failed .mk { color:var(--danger) } .c-inconclusive .mk { color:var(--attention) }
.col { flex:1; display:flex; align-items:flex-end; border-radius:2px 2px 0 0 }
.col i { display:block; width:100%; height:var(--h); border-radius:2px 2px 0 0; background:color-mix(in srgb, var(--accent) 62%, var(--bg)) }
.c-failed .col { background:var(--danger-bg) } .c-failed .col i { background:var(--danger) }
.c-inconclusive .col { background:var(--attention-bg) } .c-inconclusive .col i { background:var(--attention) }
.untimed .col i { height:6px; background:transparent; border:1px dashed var(--muted); border-bottom:0 }
.c-failed.untimed .col i { border-color:var(--danger) } .c-inconclusive.untimed .col i { border-color:var(--attention) }
.c-passed summary:hover .col { background:var(--bg-muted) } .c-passed summary:hover .col i { background:var(--accent) }
.c-passed[open] .col { background:var(--accent-bg) } .c-passed[open] .col i { background:var(--accent) }
.call[open] .col { box-shadow:0 0 0 1px var(--fg) }
.ro { position:absolute; left:16px; right:16px; bottom:14px; display:flex; flex-wrap:wrap; align-items:baseline; gap:4px 16px; margin:0; padding:10px 14px; border-radius:8px; background:var(--bg-muted); font-size:13px; line-height:20px }
.ro-n { color:var(--muted); font-variant-numeric:tabular-nums } .ro b { font-weight:600 } .ro-s { font-weight:600 }
.t-passed { color:var(--success) } .t-failed { color:var(--danger) } .t-inconclusive { color:var(--attention) }
.legend { display:flex; flex-wrap:wrap; gap:6px 16px; margin-top:10px; font-size:12px; color:var(--muted) }
.legend i { display:inline-block; width:10px; height:10px; margin-right:6px; border-radius:2px; vertical-align:-1px }
.k-passed { background:color-mix(in srgb, var(--accent) 62%, var(--bg)) } .k-failed { background:var(--danger) } .k-inconclusive { background:var(--attention) } .k-untimed { border:1px dashed var(--muted) }
.privacy { margin-top:24px; padding-top:12px; border-top:1px solid var(--border-muted); color:var(--muted); font-size:12px; line-height:18px; max-width:80ch }
.more { display:none; margin-top:4px; font-size:12px; color:var(--muted) }
@media (max-width:600px) {
  .crow > summary, .crow-row { grid-template-columns:16px minmax(0,1fr) max-content 16px; grid-template-areas:"n what res chev" ". bar dur ."; gap:4px 12px; padding:8px 12px; align-items:start }
  .crow .what { display:block; grid-area:what; min-width:0 } .crow .ph { display:block; margin-top:2px; font-size:12px; line-height:16px }
  .crow .res { justify-self:end } .crow .bar, .crow .dur { align-self:center }
  .cbody { padding:0 12px 12px 38px }
  .sky { padding:10px 12px 96px } .ro { left:12px; right:12px } .bars { height:140px } .phases { gap:4px 14px } .phases .gl + .gl { padding-left:0; border-left:0 }
  .wide .call { flex:0 0 7px } .wide .more { display:block }
}
`;

function toolCalls(steps, record) {
  const groups = phaseStages(record, steps);
  const list = steps.length <= LIST_LIMIT;
  const hasLocal = steps.some(isLocal);
  const hasAgent = steps.some(step => !isLocal(step));
  const origin = hasLocal && hasAgent ? "of the coding agent and the verification agent" : hasLocal ? "of the coding agent" : "of the verification agent";
  const local = hasLocal ? " Implementation times are the elapsed time between local harness hook events." : "";
  const intro = `<p class="trace-intro">Tool calls ${origin}, in start order. They show activity, not proof.${local}${list ? "" : " Select a bar to see a call."}</p>`;
  const view = list ? callList(steps, groups) : `${skyline(steps, groups)}${legend(steps)}`;
  const chart = steps.length ? `${traceSummary(steps)}${view}` : '<p class="trace-sum muted">No tool calls are recorded for this run.</p>';
  const privacy = '<p class="privacy">The record keeps only the tool category, phase, harness, result and duration of each call. It does not keep prompts, commands, file paths or output.</p>';
  return `${intro}${chart}${privacy}`;
}

/* ---------- Decisions and interventions ---------- */

const EVENT_KIND = { decision: "Decision", correction: "Correction", review: "Review", revert: "Revert", retry: "Retry",
  approval: "Approval", exception: "Exception", blocker: "Blocker" };
// Kinds that changed or stopped the work. Other kinds use the accent.
const EVENT_TONE = { correction: "open", revert: "open", retry: "open", exception: "open", blocker: "bad" };
const EVENT_SOURCE = { author: "Author brief", driver: "Driver result" };
const ACTORS = ["human", "agent", "driver"];
const RUN_KIND = { local: "Local verification run", pr: "PR verification run" };
const STATUS_WORD = { passed: "Passed", failed: "Failed", inconclusive: "Inconclusive" };
const clock = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const calendar = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "short" });
function instant(value) {
  const time = typeof value === "string" ? Date.parse(value) : NaN;
  return Number.isFinite(time) ? time : null;
}
const utcTime = time => `<time datetime="${new Date(time).toISOString()}">${clock.format(time)}</time>`;
const utcMoment = time => `${calendar.format(time)} ${utcTime(time)}`;

/** Checks that explain the run: unsettled results, failed attempts, reused receipts and checks that an event names. */
function notableChecks(record, events) {
  const named = new Set(events.map(event => event.check).filter(Boolean));
  const notable = check => check.status !== "passed" || check.receipt?.disposition === "reused" || named.has(check.name)
    || (check.trials ?? []).some(trial => trial.status !== "passed");
  return (record?.checks ?? []).filter(notable).map((check, index) => ({ check, id: `outcome-${index + 1}` }));
}

function attempts(trials = []) {
  if (trials.length < 2) return "";
  const states = trials.map(trial => STATUSES.includes(trial.status) ? trial.status : "inconclusive");
  const marks = states.map(status => `<i class="a-${status}"></i>`).join("");
  const spoken = states.map((status, index) => `attempt ${index + 1} ${status}`).join(", ");
  const unsettled = states.filter(status => status !== "passed").length;
  const text = unsettled ? `${unsettled} of ${trials.length} attempts did not pass` : `All ${trials.length} attempts passed`;
  return `<span class="att" role="img" aria-label="${escape(spoken)}">${marks}</span><span>${text}</span>`;
}

function receiptNote(receipt) {
  if (receipt?.disposition === "reused") {
    const from = receipt.run ? ` from run <code>${escape(receipt.run)}</code>` : "";
    const time = instant(receipt.recordedAt);
    return `Result reused${from}${time === null ? "" : `, recorded ${utcMoment(time)}`}`;
  }
  const started = instant(receipt?.startedAt);
  return started === null ? "" : `Started ${utcTime(started)}`;
}

function outcomeRow({ check, id }) {
  const status = STATUSES.includes(check.status) ? check.status : "inconclusive";
  const notes = [attempts(check.trials), receiptNote(check.receipt)].filter(Boolean).map(note => `<span class="oc-note">${note}</span>`);
  return `<li id="${id}">${icon(tone(status))}<code>${escape(check.name)}</code><span class="t-${status}">${STATUS_WORD[status]}</span>${notes.join("")}</li>`;
}

function outcomeList(record, notable) {
  const checks = record.checks ?? [];
  const rows = notable.map(outcomeRow);
  const quiet = checks.length - notable.length;
  const word = notable.length ? "other check" : "check";
  if (quiet) rows.push(`<li class="oc-rest">${plural(quiet, word)} passed with no failed attempts.</li>`);
  return rows.length ? `<ul class="outcomes">${rows.join("")}</ul>` : "";
}

/** The run is the only entry that Groundwork recorded itself. Its time is the recorded start. */
function runEntry(record, notable) {
  const status = STATUSES.includes(record.status) ? record.status : "inconclusive";
  const finished = instant(record.run?.finishedAt);
  const meta = ["Groundwork record", finished === null ? "The run did not finish" : `Finished ${utcMoment(finished)}`];
  const html = `<p class="ev-head"><b>${RUN_KIND[record.run?.kind] ?? "Verification run"}</b><span class="t-${status}">${STATUS_WORD[status]}</span></p>`
    + `<p class="ev-meta">${meta.join(" · ")}</p>${outcomeList(record, notable)}`;
  return { time: instant(record.run?.startedAt), marker: icon(tone(status)), html, run: true };
}

function eventSource(event, anchors) {
  let source = EVENT_SOURCE[event.source] ?? "Source not recorded";
  if (event.check) {
    const name = `<code>${escape(event.check)}</code>`;
    const anchor = anchors.get(event.check);
    source += ` for ${anchor ? `<a href="#${anchor}">${name}</a>` : name}`;
  }
  if (["number", "string"].includes(typeof event.trial)) source += `, trial ${escape(event.trial)}`;
  return source;
}

/** A human approval only when the record names a human. The actor is as reported; Groundwork does not confirm it. */
function eventEntry(event, anchors) {
  const human = event.kind === "approval" && event.by === "human";
  const meta = [eventSource(event, anchors), ACTORS.includes(event.by) ? `Actor: ${event.by}` : "No actor recorded"];
  if (event.requirement) meta.push(`Requirement <code>${escape(event.requirement)}</code>`);
  const html = `<p class="ev-head"><b>${human ? "Human approval" : EVENT_KIND[event.kind]}</b><span>${escape(event.summary)}</span></p>`
    + `<p class="ev-meta">${meta.join(" · ")}</p>`;
  return { time: event.time, tone: human ? "ok" : EVENT_TONE[event.kind], marker: '<i class="dot"></i>', html };
}

function timelineEvents(events) {
  const list = Array.isArray(events) ? events : [];
  return list.map(event => ({ ...event, time: instant(event?.at) }))
    .filter(event => event.time !== null && Object.hasOwn(EVENT_KIND, event.kind) && typeof event.summary === "string");
}

// An entry without a time, such as a run that did not start, goes last.
const sortTime = entry => entry.time ?? Infinity;

function timelineItem(entry, previous) {
  const day = entry.time === null ? "" : calendar.format(entry.time);
  const date = day && day !== previous ? `<span class="day">${day}</span>` : "";
  const when = entry.time === null ? "" : clock.format(entry.time);
  const attributes = `class="tl-item${entry.run ? " run" : ""}"${entry.tone ? ` data-tone="${entry.tone}"` : ""}`;
  return { day, html: `<li ${attributes}><span class="when"><span>${when}</span>${date}</span><span class="marker">${entry.marker}</span><div class="tl-body">${entry.html}</div></li>` };
}

/** Explicit events from the author brief and drivers, with the recorded run between them. Tool activity adds nothing here. */
function decisionTimeline(events, record) {
  const timed = timelineEvents(events);
  if (!timed.length) return "";
  const notable = notableChecks(record, timed);
  const anchors = new Map(notable.map(({ check, id }) => [check.name, id]));
  const entries = timed.map(event => eventEntry(event, anchors));
  if (record?.run) entries.push(runEntry(record, notable));
  entries.sort((a, b) => sortTime(a) - sortTime(b));
  let previous = "";
  let items = "";
  for (const entry of entries) {
    const item = timelineItem(entry, previous);
    previous = item.day || previous;
    items += item.html;
  }
  const note = "The author brief and check drivers report these events. Groundwork does not confirm them or their actors. "
    + "The verification run shows recorded results. Times are UTC.";
  return `<section class="timeline" aria-labelledby="timeline"><h2 id="timeline">Decisions and interventions</h2>
    <p class="tl-note">${note}</p><ol class="tl">${items}</ol></section>`;
}

const TIMELINE_CSS = `
.timeline { margin-top:20px }
.tl-note { margin-top:4px; color:var(--muted); max-width:72ch }
.tl { --tone:var(--accent); margin-top:16px }
.tl-item { position:relative; display:grid; grid-template-columns:48px 16px minmax(0,1fr); gap:0 12px; padding-bottom:18px }
.tl-item:last-child { padding-bottom:0 }
.tl-item:not(:last-child)::before { content:""; position:absolute; left:67px; top:22px; bottom:2px; border-left:1px solid var(--border) }
.when { display:grid; justify-items:end; align-content:start; color:var(--muted); font:12px/20px var(--mono); font-variant-numeric:tabular-nums; white-space:nowrap }
.when .day { font:11px/16px var(--sans) }
.marker { display:grid; justify-items:center; padding-top:2px }
.dot { display:block; width:10px; height:10px; margin-top:3px; border:2px solid var(--tone); border-radius:50%; background:var(--bg) }
.tl-item[data-tone] .dot { background:var(--tone) }
.ev-head { display:flex; flex-wrap:wrap; gap:0 10px; line-height:20px } .ev-head b { font-weight:600 }
.tl-item[data-tone] .ev-head b { color:var(--tone) }
.ev-meta { margin-top:2px; color:var(--muted); font-size:12px; line-height:18px }
.ev-meta code, .outcomes code { padding:0; background:none; color:var(--fg) } .ev-meta code { display:inline-block; max-width:100% }
.ev-meta a code { color:var(--accent) }
.outcomes { margin-top:10px; border:1px solid var(--border); border-radius:8px; overflow:hidden; font-size:13px; line-height:20px }
.outcomes li { display:flex; flex-wrap:wrap; align-items:center; gap:2px 10px; padding:7px 12px; scroll-margin-top:16px }
.outcomes li + li { border-top:1px solid var(--border-muted) }
.outcomes li:target { background:var(--accent-bg) }
.outcomes li > code { font-weight:600 } .oc-note { color:var(--muted); font-size:12px }
.oc-rest { color:var(--muted); font-size:12px }
.att { display:inline-flex; gap:3px; margin-right:8px; vertical-align:0 } .att i { width:8px; height:8px; border-radius:2px; background:color-mix(in srgb, var(--success) 70%, var(--bg)) }
.att .a-failed { background:var(--danger) } .att .a-inconclusive { background:var(--attention) }
.timeline + section { margin-top:32px; padding-top:20px; border-top:1px solid var(--border-muted) }
@media (max-width:600px) {
  .tl-item { grid-template-columns:40px 16px minmax(0,1fr); gap:0 10px } .tl-item:not(:last-child)::before { left:57px }
  .outcomes li { padding:7px 10px }
}
`;

export function renderTrace(options) {
  const steps = traceSteps(options.trace);
  const timeline = decisionTimeline(options.evidence?.events, options.record);
  if (!timeline) return page(options, "Agent trace", toolCalls(steps, options.record), TRACE_CSS);
  const calls = steps.length ? `<section aria-labelledby="calls"><h2 id="calls">Tool calls</h2>${toolCalls(steps, options.record)}</section>` : "";
  return page(options, "Agent trace", `${timeline}${calls}`, `${TRACE_CSS}${TIMELINE_CSS}`);
}

/* ---------- Measurements ---------- */

const number = new Intl.NumberFormat("en-US", { maximumFractionDigits: 20 });
const signed = new Intl.NumberFormat("en-US", { maximumFractionDigits: 20, signDisplay: "exceptZero" });
const percent = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1, signDisplay: "exceptZero" });
const minus = text => text.replace("-", "−");
const readable = value => typeof value === "string" ? value : JSON.stringify(value);
const validMetric = metric => Number.isFinite(metric.after) && (metric.before == null || Number.isFinite(metric.before));
const TIME_UNIT = /^(?:ns|µs|μs|us|ms|s|sec|secs|seconds?|min|mins|minutes?|h|hours?)$/i;
const metricName = metric => metric.label || metric.name;

/* A measurement is comparable only when the measured operation returned the same result on both revisions. */

const GUARD = {
  passed: { word: "Same result", tone: "ok" },
  changed: { word: "Result changed", tone: "bad" },
  failed: { word: "Result check failed", tone: "bad" },
  inconclusive: { word: "Result not confirmed", tone: "open" },
  missing: { word: "No result check", tone: "open" },
};
const textItems = value => Array.isArray(value) ? value.filter(item => typeof item === "string" && item.trim()) : [];
// Status lines only repeat the tag. A reason with observed values tells the reader more.
const GENERIC_REASON = /^(?:(?:Check|Requirement|Case) \S+:? failed\.?|The measurement check did not pass\.?)$/;

function guardOf(metric) {
  const guard = metric.guard;
  if (!STATUSES.includes(guard?.status)) {
    // A single value without a guard has no change to qualify.
    return { status: "inconclusive", kind: metric.before == null ? "none" : "missing", reasons: [], links: [], lead: "" };
  }
  const summary = typeof guard.summary === "string" ? guard.summary.trim() : "";
  const reasons = textItems(guard.reasons);
  // Only a workload summary proves the measured output changed. A failed linked check alone does not.
  const kind = guard.status === "failed" && summary ? "changed" : guard.status;
  const lead = summary || (guard.status === "passed" ? "" : reasons.find(reason => !GENERIC_REASON.test(reason)) || reasons[0] || "");
  return { status: guard.status, kind, lead, reasons: summary ? reasons : reasons.filter(reason => reason !== lead), links: textItems(guard.links) };
}

/** "Better" only with a confirmed same result. A worse change stays visible because it is contrary evidence. */
function verdictOf({ before, after, direction }, guard) {
  if (before == null || after === before || !["lower", "higher"].includes(direction)) return "even";
  if ((after < before) !== (direction === "lower")) return "worse";
  return guard.status === "passed" ? "better" : "withheld";
}

/** The signed relative change leads. The absolute change in the metric's unit follows it. */
function changeCell({ before, after, unit }) {
  if (before == null) return '<span class="mchange"><b>No baseline</b></span>';
  const delta = Number((after - before).toPrecision(12));
  if (!delta) return '<span class="mchange"><b>No change</b></span>';
  const absolute = `${minus(signed.format(delta))} ${escape(unit)}`;
  if (!before) return `<span class="mchange"><b>${absolute}</b><small>from 0</small></span>`;
  const share = delta / Math.abs(before) * 100;
  const sign = delta < 0 ? "−" : "+";
  const relative = Math.abs(share) < 0.05 ? `${sign}0.1% or less` : `${minus(percent.format(share))}%`;
  return `<span class="mchange"><b>${relative}</b><small>${absolute}</small></span>`;
}

/** Before and after bars on the metric's own scale from zero. A negative value extends left of zero. */
function pairBars({ before, after }) {
  const values = before == null ? [after] : [before, after];
  const low = Math.min(0, ...values);
  const span = Math.max(0, ...values) - low || 1;
  const zero = -low / span * 100;
  const bar = (side, value) => {
    const width = Math.abs(value) / span * 100;
    const left = value < 0 ? zero - width : zero;
    return `<span class="b ${side}"><i style="left:${left.toFixed(2)}%;width:${width.toFixed(2)}%"></i></span>`;
  };
  const bars = before == null ? bar("after", after) : bar("before", before) + bar("after", after);
  return `<span class="pair" style="--zero:${zero.toFixed(2)}%" aria-hidden="true">${bars}</span>`;
}

function valueCell({ before, after, unit }) {
  const value = (label, amount) => `<span><span class="vl ${label.toLowerCase()}">${label}<span class="sr">:</span> </span>${number.format(amount)} <small>${escape(unit)}</small></span>`;
  return `<span class="mvalues num">${before == null ? value("Value", after) : value("Before", before) + value("After", after)}</span>`;
}

/** Sample dots on one axis per metric, so the spread between runs is visible next to the median. */
function sampleStrip(metric) {
  const rows = [["Before", metric.baselineSamples], [metric.before == null ? "Value" : "After", metric.samples]]
    .filter(([, samples]) => Array.isArray(samples) && samples.length);
  if (!rows.length) return "";
  const list = samples => `<span class="mono">${escape(samples.map(value => number.format(value)).join(", "))} ${escape(metric.unit)}</span>`;
  if (rows.every(([, samples]) => samples.length === 1)) return "";
  const values = rows.flatMap(([, samples]) => samples);
  const low = Math.min(...values);
  const high = Math.max(...values);
  const at = value => high === low ? 50 : (value - low) / (high - low) * 100;
  const strip = ([label, samples]) => {
    const dots = samples.map(value => `<i style="left:${at(value).toFixed(2)}%"></i>`).join("");
    return `<div class="srow ${label.toLowerCase()}"><span>${label}</span><span class="dots" aria-hidden="true">${dots}</span>${list(samples)}</div>`;
  };
  const ends = high === low ? `<span class="one">All samples ${number.format(low)}</span>` : `<span>${number.format(low)}</span><span>${number.format(high)}</span>`;
  const scale = `<div class="srow scale" aria-hidden="true"><span></span><span class="ends">${ends}</span></div>`;
  return `<div class="samples">${rows.map(strip).join("")}${scale}</div>`;
}

function guardTag(guard) {
  const look = GUARD[guard.kind];
  return look ? `<span class="mguard" data-tone="${look.tone}">${icon(look.tone)}${look.word}</span>` : "";
}

/** One line of result evidence sits in the row, so it stays visible while the row is closed. The other reasons are in the row body. */
function guardLead(guard) {
  if (!guard.lead) return "";
  const tone = GUARD[guard.kind]?.tone ?? "open";
  const more = guard.reasons.length ? `<small>${plural(guard.reasons.length, "more reason")} in details</small>` : "";
  return `<span class="mwhy" data-tone="${tone}"><span>${escape(guard.lead)}</span>${more}</span>`;
}

function guardLink(link) {
  const url = https(link);
  return url ? linkDisclosure(escape(url.replace(/^https:\/\//, "")), url, "Result evidence link") : `<code>${escape(link)}</code>`;
}

function guardFields(guard) {
  let fields = "";
  if (guard.reasons.length) fields += `<dt>Result check</dt><dd><ul class="greasons">${guard.reasons.map(reason => `<li>${escape(reason)}</li>`).join("")}</ul></dd>`;
  if (guard.links.length) fields += `<dt>Result evidence</dt><dd class="glinks">${guard.links.map(guardLink).join("")}</dd>`;
  return fields;
}

function metricRow({ metric, index, guard }) {
  // A direction is a comparison rule. It does not apply until the same result is confirmed.
  const preference = guard.status === "passed" ? { lower: "Lower is better", higher: "Higher is better" }[metric.direction] : "";
  const notes = [...sampleNotes(metric), preference].reduce((text, note) => note ? `${text}${text ? " " : ""}${note}.` : text, "");
  const context = Object.entries(metric.context || {}).map(([key, value]) => `<dt>${escape(key)}</dt><dd>${escape(readable(value))}</dd>`).join("");
  const fields = `${guardFields(guard)}${context}`;
  const body = `${notes ? `<p class="mnote">${escape(notes)}</p>` : ""}${sampleStrip(metric)}${fields ? `<dl class="fields">${fields}</dl>` : ""}`;
  const name = `<span class="mname"><span>${escape(metricName(metric))}</span>${guardTag(guard)}</span>`;
  const row = `${name}${pairBars(metric)}${valueCell(metric)}${changeCell(metric)}${guardLead(guard)}`;
  const attributes = `id="metric-${index + 1}" class="metric" data-verdict="${verdictOf(metric, guard)}"`;
  return body
    ? `<details ${attributes}><summary>${row}${icon("chevron")}</summary><div class="mbody">${body}</div></details>`
    : `<div ${attributes}><div class="mrow">${row}</div></div>`;
}

/** States per side how many samples each value comes from. One sample is its own exact value. */
function sampleNotes(metric) {
  const sides = [["Before", metric.baselineSamples], [metric.before == null ? "The value" : "After", metric.samples]];
  const counts = sides.map(([, samples]) => Array.isArray(samples) ? samples.length : 0);
  if (counts[0] === 1 && counts[1] === 1) return ["One sample per revision"];
  if (counts[0] > 1 && counts[0] === counts[1]) return [`The values are medians of ${plural(counts[0], "sample")}`];
  const notes = [];
  for (const [index, [side]] of sides.entries()) {
    const count = counts[index];
    if (count > 1) notes.push(`${side} is the median of ${plural(count, "sample")}`);
    else if (count === 1) notes.push(`${side} is from 1 sample`);
  }
  return notes;
}

const METRIC_CSS = `
.metrics-intro { margin-top:6px; color:var(--muted); max-width:72ch }
.metrics { margin-top:20px; border:1px solid var(--border); border-radius:10px; overflow:hidden }
.mhead, .metric > summary, .mrow { display:grid; grid-template-columns:minmax(120px,1fr) minmax(160px,2fr) minmax(96px,auto) 104px 16px; gap:4px 18px; align-items:center; padding:12px 16px }
.mhead { padding-block:8px; background:var(--bg-muted); color:var(--muted); font-size:12px; line-height:18px; font-weight:600 }
.mhead .key { display:flex; gap:14px; grid-column:span 2; font-weight:400 } .mhead .key span { display:inline-flex; align-items:center; gap:6px }
.mhead .key i { width:10px; height:10px; border-radius:2px; background:var(--data-before) } .mhead .key .after i { background:var(--data-after) }
.mhead .right { text-align:right }
.metrics { --data-before:color-mix(in srgb, var(--muted) 55%, var(--bg)); --data-after:var(--accent) }
.metric { border-top:1px solid var(--border-muted); scroll-margin-top:16px }
.metric:target > summary, .metric:target > .mrow { background:var(--accent-bg) }
.metric > summary:hover { background:var(--bg-muted) } .metric > summary:focus-visible { outline-offset:-2px; border-radius:0 }
.mname { display:grid; justify-items:start; gap:2px; font-weight:500 }
.mguard { display:inline-flex; align-items:center; gap:5px; color:var(--tone); font-size:12px; line-height:16px }
.mguard[data-tone=ok] { color:var(--muted); font-weight:400 } .mguard .ic { width:14px; height:14px; vertical-align:0 }
.mwhy { grid-column:1 / 5; grid-row:2; display:grid; gap:2px; padding:1px 0 1px 10px; border-left:2px solid var(--tone); font-size:12px; line-height:18px; font-weight:400 }
.mwhy small { color:var(--muted); font-size:12px } .mwhy[data-tone=ok] { border-left-color:var(--border) }
.greasons { display:grid; gap:2px; margin:0; padding:0; list-style:none }
.guards { display:grid; gap:4px; margin-top:16px; padding:10px 14px; border:1px solid var(--tone); border-radius:8px; background:var(--tone-bg); font-size:13px; line-height:20px }
.guards p { display:flex; align-items:flex-start; gap:8px } .guards .ic { margin-top:2px }
.guards a { color:inherit; font-weight:600; text-decoration:underline; text-decoration-color:color-mix(in srgb, currentColor 40%, transparent); text-underline-offset:.2em }
.guards + .metrics { margin-top:16px }
.glinks { display:grid; gap:4px } .glinks code { justify-self:start }
.pair { display:grid; gap:4px; background:linear-gradient(var(--border), var(--border)) var(--zero) 0 / 1px 100% no-repeat; padding:2px 0 }
.b { position:relative; height:8px } .b i { position:absolute; top:0; bottom:0; border-radius:0 2px 2px 0; background:var(--data-before) } .b.after i { background:var(--data-after) }
.mvalues { display:grid; gap:0; font-size:12px; line-height:14px } .mvalues > span:last-child { color:var(--fg); font-weight:600 } .mvalues > span:first-child:not(:last-child) { color:var(--muted) }
.vl { position:absolute; width:1px; height:1px; overflow:hidden; clip-path:inset(50%); white-space:nowrap }
.vl::before { content:""; display:inline-block; width:8px; height:8px; margin-right:4px; border-radius:2px; background:var(--data-after) } .vl.before::before { background:var(--data-before) }
.mvalues small { font-size:11px; font-weight:400; color:var(--muted) }
.mchange { display:grid; justify-items:end; line-height:18px; font-variant-numeric:tabular-nums } .mchange b { font-size:14px; font-weight:600 }
.mchange small { color:var(--muted); font-size:12px }
[data-verdict=better] .mchange b { color:var(--success) } [data-verdict=worse] .mchange b { color:var(--danger) }
.mbody { display:grid; gap:10px; padding:2px 16px 16px }
.mnote { color:var(--muted); font-size:12px; line-height:18px }
.samples { display:grid; gap:6px; max-width:680px }
.srow { display:grid; grid-template-columns:52px minmax(120px,1fr) minmax(0,1.3fr); gap:12px; align-items:center; font-size:12px; line-height:18px }
.srow > span:first-child { color:var(--muted) }
.dots { position:relative; height:14px; border-bottom:1px solid var(--border-muted) }
.dots i { position:absolute; top:3px; width:8px; height:8px; margin-left:-4px; border-radius:50%; background:var(--data-after); opacity:.85 }
.before .dots i { background:var(--data-before); opacity:1 }
.mbody .fields { display:grid; grid-template-columns:max-content minmax(0,1fr); gap:4px 16px; max-width:680px; margin:4px 0 0; padding-top:10px; border-top:1px solid var(--border-muted); font-size:12px; line-height:18px }
.mbody .fields dt { color:var(--muted) } .mbody .fields dd { margin:0; min-width:0; overflow-wrap:anywhere }
.scale .one { margin-inline:auto } .scale .ends { display:flex; justify-content:space-between; color:var(--muted); font-variant-numeric:tabular-nums; margin-top:-4px }
@media (max-width:600px) {
  .mhead { display:none }
  .vl { position:static; width:auto; height:auto; overflow:visible; clip-path:none; font-weight:400; color:var(--muted) }
  .metric > summary, .mrow { grid-template-columns:minmax(0,1fr) auto 16px; gap:8px 12px; padding:12px }
  .mchange { grid-column:2; grid-row:1 } .metric > summary > .ic-chevron { grid-column:3; grid-row:1 }
  .pair { grid-column:1; grid-row:2 } .mvalues { grid-column:2 / -1; grid-row:2 } .mwhy { grid-column:1 / -1; grid-row:3 }
  .mbody { padding:2px 12px 14px } .srow { grid-template-columns:44px minmax(0,1fr) } .srow .mono { grid-column:2 }
  .mbody .fields { grid-template-columns:minmax(0,1fr); gap:0 } .mbody .fields dd + dt { margin-top:6px }
}
`;

const textList = parts => parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : parts[0];

function rowNames(rows) {
  if (rows.length > 3) return plural(rows.length, "measurement");
  return textList(rows.map(({ metric, index }) => `<a href="#metric-${index + 1}">${escape(metricName(metric))}</a>`));
}

/** With more than one row, every changed or unconfirmed result is on the first screen. Each name links to its row. A single row shows its own outcome. */
function guardSummary(rows) {
  if (rows.length < 2) return "";
  const changed = rows.filter(row => row.guard.kind === "changed");
  const failed = rows.filter(row => row.guard.kind === "failed");
  const unconfirmed = rows.filter(row => row.guard.status === "inconclusive" && row.guard.kind !== "none");
  const lines = [];
  if (changed.length) lines.push(`<p>${icon("bad")}<span>${rowNames(changed)}: the measured operation returned a different result.</span></p>`);
  if (failed.length) lines.push(`<p>${icon("bad")}<span>${rowNames(failed)}: the result check failed.</span></p>`);
  if (unconfirmed.length) lines.push(`<p>${icon("open")}<span>${rowNames(unconfirmed)}: the same result is not confirmed.</span></p>`);
  if (!lines.length) return "";
  const state = changed.length || failed.length ? "bad" : "open";
  return `<div class="guards" data-tone="${state}" role="note">${lines.join("")}</div>`;
}

/** A count is not a speed. Name the rows that measure time when others do not. */
function timeNote(metrics) {
  const timed = metrics.filter(metric => TIME_UNIT.test(String(metric.unit ?? "")));
  if (timed.length === metrics.length) return "";
  if (!timed.length) return " No row measures time, so the values do not show speed.";
  const verb = timed.length === 1 ? "measures" : "measure";
  return ` Only ${textList(timed.map(metric => escape(metricName(metric))))} ${verb} time. The other rows do not show speed.`;
}

export function renderMeasurements(options) {
  const metrics = (options.metrics || []).filter(validMetric);
  if (!metrics.length) return page(options, "Measurements", '<p class="metrics-intro">The run has no selected measurements.</p>', METRIC_CSS);
  const rows = metrics.map((metric, index) => ({ metric, index, guard: guardOf(metric) }));
  const head = `<div class="mhead" aria-hidden="true"><span>Measure</span><span class="key"><span class="before"><i></i>Before</span><span class="after"><i></i>After</span></span>
    <span class="right">Change</span><span></span></div>`;
  const rule = rows.some(row => row.guard.status !== "passed" && row.guard.kind !== "none") ? " A change is better only when the result stays the same." : "";
  const intro = `<p class="metrics-intro">Each row has its own scale from 0.${timeNote(metrics)}${rule}</p>`;
  return page(options, "Measurements", `${intro}${guardSummary(rows)}<section class="metrics">${head}${rows.map(metricRow).join("")}</section>`, METRIC_CSS);
}

/* ---------- Visual changes ---------- */

const VISUAL_CSS = `
.comparisons { gap:20px; margin-top:20px }
.comparisons > figure.Box { border:1px solid var(--border); border-radius:10px; overflow:hidden }
figure.Box > figcaption { padding:14px 16px 12px } figure.Box > figcaption h2 { font-size:15px } figure.Box > figcaption p { margin-top:2px; max-width:80ch }
.toolbar { padding:6px 16px; font-size:12px }
`;

export function renderVisualChanges(options) {
  const { html, css } = renderComparisons(options.comparisons || []);
  return page(options, "Visual changes", html, `${css}${VISUAL_CSS}`);
}
