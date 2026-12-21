// Behaviour and Execution walkthrough views for Groundwork Facts. Native radios and disclosures, no scripts or external resources.
import { isDeepStrictEqual as equal } from "node:util";
import { duration, escape, icon, page, plural, tone } from "./facts-ui.mjs";

const present = (item, key) => item != null && Object.hasOwn(item, key) && item[key] !== undefined;
const dot = '<span class="dot">·</span>';
// Compact values longer than this clamp in the table. The case detail then shows them in full.
const INLINE = 24;
// Inputs longer than this show as formatted JSON.
const BLOCK = 60;

/* ---------- Behaviour ---------- */

const FILTERS = [
  ["changed", "Changed", "The candidate result differs from the baseline and matches the expectation. For a fixed case, the baseline trial also failed."],
  ["preserved", "Preserved", "Both revisions give the expected result."],
  ["unexpected", "Unexpected", "The candidate result does not match the expectation. Regressed: the baseline result was correct. Still wrong: the baseline result was also wrong."],
  ["untested", "Untested", "One revision has no comparable result."],
];
const COUNT_TONE = { unexpected: "bad", untested: "open" };

function groupOf(kind) {
  if (kind === "fixed" || kind === "changed") return "changed";
  return kind === "preserved" || kind === "unexpected" ? kind : "untested";
}

function unexpectedTag(row) {
  if (!present(row, "before")) return "Wrong";
  return equal(row.before, row.expected) ? "Regressed" : "Still wrong";
}

/** The row's outcome word and tone. Without any baseline, the page note explains every row once. */
function tagOf(row, baseline) {
  if (row.kind === "fixed") return ["Fixed", "ok"];
  if (row.kind === "changed") return ["Changed", "info"];
  if (row.kind === "preserved") return ["Preserved", ""];
  if (row.kind === "unexpected") return [unexpectedTag(row), "bad"];
  if (baseline || !present(row, "after")) return ["Not compared", "open"];
  return ["", ""];
}

// A wrong value is red. A corrected candidate value is green. Other values stay neutral.
const beforeTone = row => present(row, "expected") && !equal(row.before, row.expected) ? "bad" : "";

function afterTone(row) {
  if (row.status === "failed") return "bad";
  return groupOf(row.kind) === "changed" ? "ok" : "";
}

const toneAttr = state => state ? ` data-tone="${state}"` : "";

function literal(value, state) {
  const text = JSON.stringify(value);
  const long = text.length > INLINE ? " long" : "";
  return `<code class="val${long}"${toneAttr(state)}>${escape(text)}</code>`;
}

const isRecord = value => value !== null && typeof value === "object" && !Array.isArray(value);
// Object fields shown in the table. Changed fields come first; the case detail shows every field.
const SHOWN_FIELDS = 3;

/** Field order for object results: fields that differ between columns first, then the rest in source order. */
function fieldOrder(row) {
  const values = ["expected", "before", "after"].filter(key => present(row, key)).map(key => row[key]);
  if (!values.length || !values.every(isRecord)) return null;
  const keys = [...new Set(values.flatMap(Object.keys))];
  const differs = key => values.some(value => Object.hasOwn(value, key) !== Object.hasOwn(values[0], key) || !equal(value[key], values[0][key]));
  const changed = keys.filter(differs);
  return { keys: [...changed, ...keys.filter(key => !changed.includes(key))], changed: new Set(changed) };
}

function recordView(value, state, order) {
  const own = order ?? { keys: Object.keys(value), changed: new Set() };
  const shown = own.keys.slice(0, Math.max(SHOWN_FIELDS, own.changed.size));
  const fields = shown.map(key => {
    const body = Object.hasOwn(value, key)
      ? `<code class="val"${toneAttr(own.changed.has(key) ? state : "")}>${escape(JSON.stringify(value[key]))}</code>`
      : '<span class="absent">absent</span>';
    return `<span class="kv"><span class="k">${escape(key)}</span>${body}</span>`;
  });
  const rest = own.keys.length - shown.length;
  const more = rest > 0 ? `<span class="more">+${plural(rest, "more field")}</span>` : "";
  return `<span class="rec">${fields.join("")}${more}</span>`;
}

function arrayView(value, state) {
  const items = value.map(item => escape(JSON.stringify(item))).join(", ");
  return `<span class="arr"><span class="more">${plural(value.length, "item")}</span><code class="val long"${toneAttr(state)}>${items}</code></span>`;
}

function resultValue(value, state, order) {
  if (isRecord(value) && Object.keys(value).length) return recordView(value, state, order);
  if (Array.isArray(value) && JSON.stringify(value).length > INLINE) return arrayView(value, state);
  return literal(value, state);
}

const absent = text => `<span class="absent">${escape(text || "Not recorded")}</span>`;

/** The column that holds the reason: the side without a result, or null when both sides have one. */
function reasonSide(row) {
  if (!present(row, "after")) return "after";
  return present(row, "before") ? null : "before";
}

function valueCells(row, ctx, side) {
  const order = fieldOrder(row);
  const value = (key, state) => {
    if (present(row, key)) return resultValue(row[key], state(row), order);
    const reason = side === key ? row.reason : "";
    return absent(reason);
  };
  const cells = [["expected", "Expected", value("expected", () => "")]];
  if (ctx.baseline) cells.push(["before", "Before", value("before", beforeTone)]);
  cells.push(["after", ctx.afterLabel, value("after", afterTone)]);
  return cells.map(([column, label, body]) =>
    `<span class="cv" data-col="${column}"><span class="vl">${label}<span class="sr">:</span> </span>${body}</span>`).join("");
}

function jsonBlock(value) {
  const text = JSON.stringify(value);
  if (text.length <= BLOCK) return `<code>${escape(text)}</code>`;
  return `<pre><code>${escape(JSON.stringify(value, null, 2))}</code></pre>`;
}

/** Full results, only when the table clamps one of them. */
function fullValues(row, ctx) {
  const columns = [["expected", "Expected", () => ""], ["after", ctx.afterLabel, afterTone]];
  if (ctx.baseline) columns.splice(1, 0, ["before", "Before", beforeTone]);
  const shown = columns.filter(([key]) => present(row, key));
  if (!shown.some(([key]) => JSON.stringify(row[key]).length > INLINE)) return "";
  const figures = shown.map(([key, label, state]) =>
    `<figure><figcaption>${label}</figcaption><pre${toneAttr(state(row))}><code>${escape(JSON.stringify(row[key], null, 2))}</code></pre></figure>`);
  return `<div class="full">${figures.join("")}</div>`;
}

function source(row) {
  const parts = [];
  if (row.check != null) parts.push(`<code>${escape(row.check)}</code>`);
  if (row.trial != null) parts.push(`Attempt ${escape(row.trial)}`);
  if (row.id != null) parts.push(`Case <code>${escape(row.id)}</code>`);
  return parts.join(dot);
}

function caseDetail(row, ctx, side) {
  const input = present(row, "input") ? jsonBlock(row.input) : absent();
  const rows = [["Input", input]];
  const full = fullValues(row, ctx);
  if (full) rows.push(["Results", full]);
  rows.push(["Source", source(row)]);
  if (row.reason && !side) rows.push(["Note", escape(row.reason)]);
  return `<dl class="fields">${rows.map(([key, value]) => `<dt>${key}</dt><dd>${value}</dd>`).join("")}</dl>`;
}

function caseRow(row, ctx) {
  const side = reasonSide(row);
  const [word, state] = tagOf(row, ctx.baseline);
  const name = escape(row.label ?? row.id ?? "Case");
  const summary = `<span class="cname">${name}</span><span class="cvals">${valueCells(row, ctx, side)}</span>`
    + `<span class="tag"${toneAttr(state)}>${word}</span>${icon("chevron")}`;
  return `<details class="case" data-group="${groupOf(row.kind)}" data-kind="${escape(row.kind)}"><summary>${summary}</summary>`
    + `<div class="cbody">${caseDetail(row, ctx, side)}</div></details>`;
}

function filterBar(rows) {
  const counts = Object.fromEntries(FILTERS.map(([key]) => [key, 0]));
  for (const row of rows) counts[groupOf(row.kind)]++;
  const chip = (value, label, count, state, extra) =>
    `<label class="chip"${toneAttr(state)}><input class="sr" type="radio" name="case-filter" value="${value}"${extra}><span>${label}</span><b class="num">${count}</b></label>`;
  const chips = [chip("all", "All", rows.length, "", " checked")];
  for (const [key, label] of FILTERS) {
    const count = counts[key];
    const state = count ? COUNT_TONE[key] : "";
    const extra = count ? "" : " disabled";
    chips.push(chip(key, label, count, state, extra));
  }
  return `<fieldset class="filters"><legend class="sr">Show cases</legend>${chips.join("")}</fieldset>`;
}

function filterRules() {
  const hide = FILTERS.map(([key]) => `.behaviour:has([value=${key}]:checked) .case:not([data-group=${key}])`);
  const hint = FILTERS.map(([key]) => `.behaviour:has([value=${key}]:checked) .hint[data-for=${key}]`);
  return `${hide.join(",\n")} { display:none }\n${hint.join(",\n")} { display:block }\n`;
}

const BEHAVIOUR_CSS = `
[data-tone=info] { --tone:var(--accent); --tone-bg:var(--accent-bg) }
.dot { color:var(--border) }
.b-empty { margin-top:6px; color:var(--muted) }
.bhead { display:flex; flex-wrap:wrap; align-items:center; gap:8px 16px; margin:24px 0 10px }
.filters { display:flex; flex-wrap:wrap; gap:6px; min-width:0; margin:0; padding:0; border:0 }
.chip { position:relative; display:inline-flex; align-items:center; gap:6px; padding:2px 10px; border:1px solid var(--border); border-radius:2em; font-size:12px; line-height:20px; cursor:pointer; -webkit-user-select:none; user-select:none }
.chip b { color:var(--muted); font-weight:600 } .chip[data-tone] b { color:var(--tone) }
.chip:hover { background:var(--bg-muted) }
.chip:has(:checked) { border-color:var(--accent); background:var(--accent-bg); color:var(--accent) }
.chip:has(:focus-visible) { outline:2px solid var(--accent); outline-offset:2px }
.chip:has(:disabled) { border-style:dashed; background:none; color:var(--subtle); cursor:default } .chip:has(:disabled) b { color:inherit }
.bnote { display:flex; gap:8px; align-items:flex-start; margin-bottom:10px; padding:10px 12px; border:1px solid var(--tone); border-radius:8px; background:var(--tone-bg); font-size:13px; line-height:20px }
.bnote .ic { margin-top:2px }
.ctable { --vals:3; border:1px solid var(--border); border-radius:10px; overflow:hidden } .ctable.nobase { --vals:2 }
.chead, .case > summary { display:grid; grid-template-columns:minmax(0,1.5fr) repeat(var(--vals),minmax(0,1fr)) 96px 16px; gap:4px 16px; align-items:start; padding:10px 16px }
.chead { padding-block:8px; background:var(--bg-muted); color:var(--muted); font-size:12px; line-height:18px; font-weight:600 }
.hint { display:none; padding:8px 16px; border-bottom:1px solid var(--border-muted); color:var(--muted); font-size:12px; line-height:18px }
.case { border-top:1px solid var(--border-muted) }
.case > summary:hover, .case[open] > summary { background:var(--bg-muted) }
.case > summary:focus-visible { outline-offset:-2px; border-radius:0 }
.case > summary > .ic-chevron { margin-top:2px }
.cname { font-weight:500; line-height:20px; text-wrap:pretty }
.cvals { display:contents }
.cv { min-width:0; line-height:20px }
.cv .vl { position:absolute; width:1px; height:1px; overflow:hidden; clip-path:inset(50%); white-space:nowrap }
.val { display:inline-block; max-width:100%; margin-top:1px; vertical-align:top; white-space:pre-wrap; overflow-wrap:break-word }
.val.long { display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:2; overflow:hidden }
.rec, .arr { display:grid; justify-items:start; gap:2px; min-width:0 }
.kv { display:flex; align-items:baseline; gap:6px; justify-self:stretch; max-width:100%; min-width:0 }
.kv .k { flex:0 0 auto; max-width:max(55%, min(8ch, 100% - 6ch)); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--muted); font:12px/20px var(--mono) }
.kv .val { min-width:0; margin-top:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap }
.more { color:var(--muted); font-size:12px; line-height:18px }
.val[data-tone] { background:var(--tone-bg); color:var(--tone) }
.absent { display:inline-block; margin-top:1px; color:var(--muted); font-size:12px; line-height:18px }
.tag { justify-self:start; padding:0 8px; border:1px solid var(--border); border-radius:2em; color:var(--muted); font-size:12px; line-height:18px; font-weight:500; white-space:nowrap }
.tag[data-tone] { border-color:transparent; background:var(--tone-bg); color:var(--tone) } .tag:empty { visibility:hidden }
.cbody { padding:4px 16px 14px }
.cbody .fields { gap:6px 16px }
.full { display:grid; grid-template-columns:repeat(auto-fit,minmax(160px,1fr)); gap:8px }
.full figure { min-width:0 } .full figcaption { margin-bottom:2px; color:var(--muted) }
.full pre[data-tone] { box-shadow:inset 3px 0 0 var(--tone) }
${filterRules()}
@media (max-width:600px) {
  .chead { display:none }
  .case > summary { grid-template-columns:minmax(0,1fr) auto 16px; gap:8px 10px; padding:10px 12px }
  .cname { grid-column:1; grid-row:1 } .tag { grid-column:2; grid-row:1; justify-self:end } .case > summary > .ic-chevron { grid-column:3; grid-row:1 }
  .cvals { display:grid; grid-column:1 / -1; grid-row:2; grid-template-columns:repeat(var(--vals),minmax(0,1fr)); gap:8px }
  .cv .vl { position:static; display:block; width:auto; height:auto; overflow:visible; clip-path:none; color:var(--muted); font-size:11px; line-height:16px; white-space:normal }
  .hint { padding:8px 12px } .cbody { padding:4px 12px 12px }
}
`;

/** Comparable cases with filters for changed, preserved, unexpected and untested results. Rows keep the evidence order. */
export function renderBehaviour(options) {
  const rows = Array.isArray(options.evidence?.cases) ? options.evidence.cases : [];
  if (!rows.length) return page(options, "Behaviour", '<p class="b-empty">The run has no recorded cases.</p>', BEHAVIOUR_CSS);
  const baseline = rows.some(row => present(row, "before"));
  const ctx = { baseline, afterLabel: baseline ? "After" : "Actual" };
  const note = baseline ? ""
    : `<p class="bnote" data-tone="open">${icon("open")}<span>The run has no baseline results. No case can show a change.</span></p>`;
  const hints = FILTERS.map(([key, , text]) => `<p class="hint" data-for="${key}">${text}</p>`).join("");
  const head = `<div class="chead" aria-hidden="true"><span>Case</span><span>Expected</span>${baseline ? "<span>Before</span>" : ""}<span>${ctx.afterLabel}</span></div>`;
  const table = `<div class="ctable${baseline ? "" : " nobase"}">${hints}${head}${rows.map(row => caseRow(row, ctx)).join("")}</div>`;
  const content = `<section class="behaviour" aria-labelledby="cases-title"><div class="bhead"><h2 id="cases-title">Cases</h2>${filterBar(rows)}</div>${note}${table}</section>`;
  return page(options, "Behaviour", content, BEHAVIOUR_CSS);
}

/* ---------- Execution walkthrough ---------- */

const STATUSES = new Set(["passed", "failed", "inconclusive"]);
const DATA_IMAGE = /^data:image\/(?:png|jpeg|gif|webp);base64,/;
const ARROW = '<svg class="link" viewBox="0 0 24 10" aria-hidden="true"><path d="M1 5h20M17 1.5 21 5l-4 3.5"/></svg>';
const statusOf = step => STATUSES.has(step?.status) ? step.status : "inconclusive";
const timed = ms => Number.isFinite(ms) && ms >= 0;
const filled = value => value != null && value !== "" && !(Array.isArray(value) && !value.length);
const actionOf = step => (step.after ?? step.before)?.action || step.id || "Step";

/** The first step that needs attention: a candidate step that did not pass, then a status that changed. */
function focusIndex(steps) {
  const failing = steps.findIndex(step => step.after && statusOf(step.after) !== "passed");
  if (failing >= 0) return failing;
  return Math.max(0, steps.findIndex(step => step.before && step.after && statusOf(step.before) !== statusOf(step.after)));
}

function sideText(side, step) {
  const prefix = side ? `${side}: ` : "";
  if (!step) return `${prefix}no step.`;
  const time = timed(step.durationMs) ? `, ${duration(step.durationMs)}` : "";
  return `${prefix}${statusOf(step)}${time}.`;
}

/** One status lane. Bar length shows the step time on a scale shared by the journey. An untimed step shows its status word instead of a bar. */
function lane(step, max) {
  if (!step) return '<span class="lane none" aria-hidden="true"><span class="track"></span></span>';
  const status = statusOf(step);
  if (!timed(step.durationMs)) {
    return `<span class="lane untimed" data-tone="${tone(status)}" aria-hidden="true">${icon(tone(status))}<span class="lw">${status}</span></span>`;
  }
  const fill = `<i style="width:${Math.max(4, step.durationMs / max * 100).toFixed(1)}%"></i>`;
  return `<span class="lane s-${status}" aria-hidden="true"><span class="track">${fill}</span>${icon(tone(status))}</span>`;
}

/** Words that every step action starts with. The strip hides them so each label shows what differs. */
function sharedLead(steps) {
  const actions = steps.map(actionOf);
  if (actions.length < 2) return "";
  let lead = actions[0];
  for (const action of actions) while (!action.startsWith(lead)) lead = lead.slice(0, -1);
  lead = lead.slice(0, lead.lastIndexOf(" ") + 1);
  return actions.every(action => action.length > lead.length) ? lead : "";
}

function stripItem(step, index, journey) {
  const { name, total, twoSided, max, focus, lead } = journey;
  const lanes = twoSided ? lane(step.before, max) + lane(step.after, max) : lane(step.after, max);
  const spoken = twoSided ? `${sideText("Before", step.before)} ${sideText("After", step.after)}` : sideText("", step.after);
  const checked = index === focus ? " checked" : "";
  const action = actionOf(step);
  return `<li>${index ? ARROW : ""}<label class="sc"><input class="sr" type="radio" name="${name}"${checked}>`
    + `<span class="sn"><b aria-hidden="true">${index + 1}</b><span class="sr">Step ${index + 1} of ${total}: ${escape(lead)}</span>${escape(action.slice(lead.length))}</span>`
    + `${lanes}<span class="sr">${escape(spoken)}</span></label></li>`;
}

function resultView({ status, ms }) {
  const time = ms === null ? "" : `${dot}<span class="num">${duration(ms)}</span>`;
  return `<span class="result" data-tone="${tone(status)}">${icon(tone(status))}<span class="state">${status}</span>${time}</span>`;
}

const textView = value => escape(value);

function ioView(value, where) {
  const text = String(value);
  const long = text.length > 600 || text.split("\n").length > 10;
  const label = [where.side, where.field.toLowerCase(), `of step ${where.step}`].filter(Boolean).join(" ");
  const scroll = long ? ` tabindex="0" role="region" aria-label="${escape(label)}"` : "";
  return `<pre class="io"${scroll}>${escape(text)}</pre>`;
}

function listView(value, kind) {
  const mark = kind === "errors" ? icon("bad") : icon("review");
  const items = [].concat(value).map(item => `<li>${mark}<span>${escape(item)}</span></li>`);
  return `<ul class="notes" data-kind="${kind}">${items.join("")}</ul>`;
}

/** A retained screenshot opens over the page. A path without a verified image stays visible as text. */
function shotView(path, where) {
  const uri = where.images.get(path);
  if (typeof uri !== "string" || !DATA_IMAGE.test(uri)) return `<span class="absent">Not in this report: <code>${escape(path)}</code></span>`;
  const label = `${where.side ? `${where.side} screenshot` : "Screenshot"} of step ${where.step}. Select to enlarge or reduce.`;
  return `<details class="shot"><summary aria-label="${escape(label)}"><img src="${escape(uri)}" alt=""></summary></details>`;
}

const FIELDS = [
  ["Result", step => ({ status: statusOf(step), ms: timed(step.durationMs) ? step.durationMs : null }), resultView],
  ["Expected", step => step.expected, textView],
  ["Actual", step => step.actual, textView],
  ["Screenshot", step => step.screenshot, shotView],
  ["Request", step => step.request, ioView],
  ["Response", step => step.response, ioView],
  ["Errors", step => step.errors, value => listView(value, "errors")],
  ["Accessibility", step => step.accessibility, value => listView(value, "accessibility")],
];

/** Values that match on both sides span both columns once. */
function fieldCells(values, sides, view, where) {
  if (sides.length === 2 && values.every(filled) && equal(values[0], values[1])) {
    return `<dd class="both"><span class="side">Both</span>${view(values[0], { ...where, side: "" })}</dd>`;
  }
  return sides.map(([side], i) => {
    const body = filled(values[i]) ? view(values[i], { ...where, side }) : '<span class="absent">None</span>';
    return `<dd><span class="side">${side}</span>${body}</dd>`;
  }).join("");
}

function comparison(sides, where) {
  const rows = [];
  for (const [field, pick, view] of FIELDS) {
    const values = sides.map(([, step]) => pick(step));
    if (values.some(filled)) rows.push(`<div><dt>${field}</dt>${fieldCells(values, sides, view, { ...where, field })}</div>`);
  }
  const count = sides.length === 2 ? "" : " one";
  const named = sides.some(([side]) => side);
  const head = named ? `<div class="cmp-head${count}" aria-hidden="true"><span></span>${sides.map(([side]) => `<span>${side}</span>`).join("")}</div>` : "";
  return `${head}<dl class="cmp${count}">${rows.join("")}</dl>`;
}

function stepSides(step, twoSided) {
  if (!twoSided) return step.after ? [["", step.after]] : [];
  return [["Before", step.before], ["After", step.after]].filter(([, item]) => item);
}

function stepNote(step, twoSided) {
  const missing = [];
  if (twoSided && !step.before) missing.push("Before");
  if (!step.after) missing.push("After");
  if (!missing.length && !step.reason) return "";
  const prefix = missing.length ? `${missing.join(" and ")}: ` : "";
  return `<p class="pnote">${icon("open")}<span>${prefix}${escape(step.reason || "No step was recorded.")}</span></p>`;
}

function panel(step, index, twoSided, images) {
  const action = actionOf(step);
  const key = step.id && step.id !== action ? `<code class="key">${escape(step.id)}</code>` : "";
  const sides = stepSides(step, twoSided);
  const body = sides.length ? comparison(sides, { step: index + 1, images }) : "";
  return `<li class="panel"><div class="phead"><h3>Step ${index + 1}: ${escape(action)}</h3>${key}</div>${stepNote(step, twoSided)}${body}</li>`;
}

function journeyHead(journey, id, steps, twoSided, repeated) {
  const attempt = repeated.has(journey.check) && journey.trial != null ? `<span class="attempt">Attempt ${escape(journey.trial)}</span>` : "";
  const failed = side => steps.filter(step => step[side] && statusOf(step[side]) === "failed").length;
  const parts = [`<span>${plural(steps.length, "step")}</span>`];
  const counts = twoSided ? [["before", " failed before"], ["after", " failed after"]] : [["after", " failed"]];
  for (const [side, words] of counts) {
    const count = failed(side);
    if (count) parts.push(`<span data-tone="bad"><b>${count}</b>${words}</span>`);
  }
  return `<div class="jhead"><h2 id="${id}-title"><code>${escape(journey.check ?? "Driver")}</code>${attempt}</h2><p class="tally">${parts.join("")}</p></div>`;
}

function journeySection(journey, index, repeated, images) {
  const { steps } = journey;
  const twoSided = steps.some(step => step.before);
  const times = steps.flatMap(step => [step.before?.durationMs, step.after?.durationMs]).filter(timed);
  const id = `journey-${index + 1}`;
  const shape = { name: id, total: steps.length, twoSided, max: Math.max(1, ...times), focus: focusIndex(steps), lead: sharedLead(steps) };
  const items = steps.map((step, i) => stripItem(step, i, shape)).join("");
  const panels = steps.map((step, i) => panel(step, i, twoSided, images)).join("");
  const key = twoSided ? '<div class="lanes-key" aria-hidden="true"><span>Before</span><span>After</span></div>' : "";
  return `<section class="journey" aria-labelledby="${id}-title">${journeyHead(journey, id, steps, twoSided, repeated)}`
    + `<fieldset class="steps${twoSided ? " two" : ""}"><legend class="sr">Steps</legend>${key}<ol class="strip">${items}</ol></fieldset>`
    + `<ol class="panels">${panels}</ol></section>`;
}

/** Show the panel of the selected step. A browser without :has() shows every panel instead. */
function panelRules(count) {
  const selectors = [];
  for (let n = 1; n <= count; n++) selectors.push(`.journey:has(.strip > li:nth-child(${n}) :checked) .panels > li:nth-child(${n})`);
  return `${selectors.join(",\n")} { display:block }\n@supports not selector(:has(*)) { .panels > li { display:block } .panels > li + li { margin-top:12px } }\n`;
}

const WALK_CSS = `
.dot { color:var(--border) }
.wt-intro { margin-top:6px; color:var(--muted); max-width:72ch }
.journey { margin-top:24px }
.jhead { display:flex; flex-wrap:wrap; align-items:baseline; gap:4px 16px; margin-bottom:8px }
.jhead h2 { display:flex; align-items:baseline; gap:8px } .jhead h2 code { padding:0; background:none; font-size:14px; line-height:22px; font-weight:600 }
.attempt { color:var(--muted); font-size:13px; font-weight:400 }
.tally { display:flex; flex-wrap:wrap; gap:2px 14px; color:var(--muted); font-size:13px; line-height:20px; font-variant-numeric:tabular-nums }
.tally b { color:var(--tone); font-weight:600 }
.steps { display:grid; grid-template-columns:minmax(0,1fr); min-width:0; margin:0; padding:0; border:0 }
.steps.two { grid-template-columns:max-content minmax(0,1fr); column-gap:12px }
.lanes-key { display:grid; grid-auto-rows:14px; align-content:start; gap:6px; padding-top:55px; color:var(--muted); font-size:12px; line-height:14px }
.strip { display:flex; gap:20px; overflow-x:auto; padding:4px 4px 10px; scroll-snap-type:x proximity; scroll-padding-inline:4px }
.strip > li { position:relative; flex:1 0 132px; max-width:220px; scroll-snap-align:start }
.strip .link { position:absolute; left:-20px; top:50%; width:20px; height:10px; margin-top:-5px; padding:0 2px; fill:none; stroke:var(--muted); stroke-width:1.5; stroke-linecap:round; stroke-linejoin:round }
.sc { position:relative; display:grid; gap:6px; padding:8px 10px; border:1px solid var(--border); border-radius:8px; background:var(--bg); cursor:pointer }
.sc:hover { background:var(--bg-muted) }
.sc:has(:checked) { border-color:var(--accent); background:var(--accent-bg); box-shadow:inset 0 0 0 1px var(--accent) }
.sc:has(:focus-visible) { outline:2px solid var(--accent); outline-offset:2px }
.sn { display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:2; height:36px; overflow:hidden; font-size:12px; line-height:18px }
.sn b { margin-right:6px; color:var(--muted); font:600 11px/18px var(--mono) } .sc:has(:checked) .sn b { color:var(--accent) }
.lane { display:grid; grid-template-columns:minmax(0,1fr) 14px; align-items:center; gap:6px; height:14px } .lane .ic { width:14px; height:14px }
.track { height:6px; border-radius:3px; background:color-mix(in srgb, var(--border) 45%, transparent) }
.track i { display:block; height:100%; border-radius:3px; background:color-mix(in srgb, var(--accent) 62%, var(--bg)) }
.s-failed .track i { background:var(--danger) } .s-inconclusive .track i { background:var(--attention) }
.lane.untimed { grid-template-columns:14px minmax(0,1fr); justify-items:start } .lw { color:var(--tone); font-size:12px; line-height:14px; font-weight:500 }
.lane.none .track { height:0; background:none; border-top:1.5px dotted var(--border) }
.panels { margin-top:4px }
.panels > li { display:none; padding:14px 16px 16px; border:1px solid var(--border); border-radius:10px }
.phead { display:flex; flex-wrap:wrap; align-items:baseline; justify-content:space-between; gap:2px 12px }
.phead h3 { font-size:15px; line-height:22px } .key { padding:0; background:none; color:var(--muted) }
.pnote { display:flex; gap:8px; align-items:flex-start; margin-top:6px; color:var(--attention); font-size:13px; line-height:20px } .pnote .ic { margin-top:2px }
.cmp-head, .cmp > div { display:grid; grid-template-columns:104px repeat(2,minmax(0,1fr)); gap:4px 16px }
.cmp-head.one, .cmp.one > div { grid-template-columns:104px minmax(0,1fr) }
.cmp-head { margin-top:12px; padding-bottom:6px; color:var(--muted); font-size:12px; line-height:18px; font-weight:600 }
.cmp-head + .cmp { margin-top:0 } .cmp { margin-top:12px }
.cmp > div { padding:8px 0; border-top:1px solid var(--border-muted) }
.cmp dt { color:var(--muted); font-size:12px; line-height:20px }
.cmp dd { min-width:0; font-size:13px; line-height:20px; text-wrap:pretty } .cmp dd.both { grid-column:2 / -1 }
.side { position:absolute; width:1px; height:1px; overflow:hidden; clip-path:inset(50%); white-space:nowrap }
.both > .side { position:static; width:auto; height:auto; overflow:visible; clip-path:none; margin-right:8px; color:var(--muted); font-size:12px }
.result { display:inline-flex; align-items:center; gap:6px } .result .state { color:var(--tone); font-weight:500 }
.absent { color:var(--muted); font-size:12px } .absent code { font-size:11.5px }
.io { max-height:220px; overflow:auto }
.notes { display:grid; gap:4px } .notes li { display:grid; grid-template-columns:16px minmax(0,1fr); gap:6px; align-items:start } .notes .ic { margin-top:2px }
.notes[data-kind=errors] { color:var(--danger) } .notes .ic-review { color:var(--muted) }
.shot > summary { display:block; width:fit-content; max-width:100%; border-radius:6px; cursor:zoom-in }
.shot img { display:block; max-width:100%; height:auto; max-height:300px; border:1px solid var(--border); border-radius:6px; background:var(--bg-muted) }
.shot[open] > summary { position:fixed; inset:0; z-index:10; display:grid; place-items:center; width:auto; max-width:none; padding:24px; border-radius:0; background:color-mix(in srgb, var(--bg) 92%, transparent); cursor:zoom-out }
.shot[open] img { max-height:calc(100vh - 48px); box-shadow:0 8px 24px #1f232833 }
@media (max-width:600px) {
  .strip > li { flex-basis:120px } .panels > li { padding:12px }
  .cmp-head { display:none } .cmp > div, .cmp.one > div { grid-template-columns:minmax(0,1fr); gap:4px } .cmp dd.both { grid-column:auto }
  .side { position:static; display:block; width:auto; height:auto; overflow:visible; clip-path:none; color:var(--muted); font-size:12px; line-height:18px } .side:empty { display:none }
  .both > .side { display:inline }
}
`;

/** Driver steps in execution order. Each step aligns the baseline and the candidate and shows the selected step's evidence. */
export function renderWalkthrough(options) {
  const all = Array.isArray(options.evidence?.journeys) ? options.evidence.journeys : [];
  const journeys = all.filter(journey => Array.isArray(journey.steps) && journey.steps.length);
  if (!journeys.length) return page(options, "Execution walkthrough", '<p class="wt-intro">The run has no recorded driver steps.</p>', WALK_CSS);
  const images = options.images instanceof Map ? options.images : new Map();
  const seen = new Map();
  for (const { check } of journeys) seen.set(check, (seen.get(check) ?? 0) + 1);
  const repeated = new Set([...seen].filter(([, count]) => count > 1).map(([check]) => check));
  const sections = journeys.map((journey, i) => journeySection(journey, i, repeated, images)).join("");
  const intro = '<p class="wt-intro">The driver recorded these steps in execution order. Select a step to see its evidence.</p>';
  const longest = Math.max(...journeys.map(journey => journey.steps.length));
  return page(options, "Execution walkthrough", `${intro}${sections}`, `${WALK_CSS}${panelRules(longest)}`);
}
