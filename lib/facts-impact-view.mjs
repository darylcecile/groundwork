// Impact and Since review views for Groundwork Facts. They show the evidence they receive and keep each gap visible.
import { escape, fileList, icon, page, plural, short, statusIcon, tone } from "./facts-ui.mjs";

const rank = { bad: 0, open: 1, ok: 2 };
const list = value => Array.isArray(value) ? value : [];
const capital = text => text ? `${text[0].toUpperCase()}${text.slice(1)}` : "";
const bySeverity = (items, statusOf = item => item.status) => [...items].sort((a, b) => rank[tone(statusOf(a))] - rank[tone(statusOf(b))]);
const code = value => `<code>${escape(value)}</code>`;
const sha = value => `<code title="${escape(value)}">${escape(short(value))}</code>`;
const none = text => `<span class="none">${text}</span>`;
const gap = text => `<span class="gap">${icon("open")}${text}</span>`;
const section = (id, title, body) => `<section class="isec" aria-labelledby="${id}"><h2 id="${id}">${escape(title)}</h2>${body}</section>`;

function pathList(paths, state = "") {
  if (!paths.length) return "";
  const mark = state ? ` data-tone="${state}"` : "";
  return `<ul class="paths"${mark}>${paths.map(path => `<li>${code(path)}</li>`).join("")}</ul>`;
}

function fields(rows) {
  const items = [];
  for (const [key, value] of rows) {
    if (value) items.push(`<dt>${key}</dt><dd>${value}</dd>`);
  }
  return items.length ? `<dl class="fields">${items.join("")}</dl>` : "";
}

const definitions = rows => `<dl class="facts-dl">${rows.map(([key, value]) => `<dt>${key}</dt><dd>${value}</dd>`).join("")}</dl>`;

/** A comparison table. On a narrow screen each row becomes a card and each cell shows its column name. */
function table(label, head, rows) {
  const columns = head.map(name => `<th scope="col">${escape(name)}</th>`).join("");
  const body = rows.map(({ state, cells: [first, ...rest] }) => {
    const mark = state ? ` data-tone="${state}"` : "";
    const data = rest.map((cell, index) => `<td data-label="${escape(head[index + 1])}">${cell}</td>`).join("");
    return `<tr${mark}><th scope="row">${first}</th>${data}</tr>`;
  });
  return `<div class="twrap" role="region" aria-label="${escape(label)}" tabindex="0"><table class="ftable"><thead><tr>${columns}</tr></thead>`
    + `<tbody>${body.join("")}</tbody></table></div>`;
}

const SHARED_CSS = `
.isec { margin-top:28px } .isec > h2 + * { margin-top:8px }
.note { color:var(--muted); font-size:12px; line-height:18px; max-width:80ch }
.none { color:var(--muted) }
.gap { display:inline-flex; align-items:center; gap:5px; color:var(--attention); font-weight:500 }
.state { display:inline-flex; align-items:center; gap:5px; font-weight:500 } .state[data-tone] { color:var(--tone) }
.tag { display:inline-block; padding:0 7px; border:1px solid var(--border); border-radius:2em; color:var(--muted); font-size:11px; line-height:18px; font-weight:500; white-space:nowrap }
.paths { display:flex; flex-wrap:wrap; gap:4px 6px } .paths[data-tone=open] code { background:var(--attention-bg) }
.facts-dl { display:grid; grid-template-columns:160px minmax(0,1fr); border-top:1px solid var(--border-muted) }
.facts-dl > dt, .facts-dl > dd { padding:10px 0; border-bottom:1px solid var(--border-muted) }
.facts-dl > dt { color:var(--muted); font-size:13px } .facts-dl > dd { display:grid; gap:6px; min-width:0 }
.bullets { display:grid; gap:2px } .bullets li { position:relative; padding-left:14px } .bullets li::before { content:"–"; position:absolute; left:0; color:var(--muted) }
.twrap { margin-top:8px; border:1px solid var(--border); border-radius:10px; overflow-x:auto }
.ftable { width:100%; border-collapse:collapse; font-size:13px; line-height:20px; overflow-wrap:break-word } .ftable code { overflow-wrap:anywhere }
.fields .state, .ftable .state { margin-right:6px }
.ftable th, .ftable td { padding:9px 12px; text-align:left; vertical-align:top; border-top:1px solid var(--border-muted) }
.ftable thead th { border-top:0; background:var(--bg-muted); color:var(--muted); font-size:12px; line-height:18px; font-weight:600; white-space:nowrap }
.ftable tbody th { min-width:180px; font-weight:400 } .ftable tbody th > code:first-child { font-weight:600 }
.ftable tr[data-tone=bad] > th { box-shadow:inset 3px 0 0 var(--danger) } .ftable tr[data-tone=open] > th { box-shadow:inset 3px 0 0 var(--attention) }
.subj { display:block; font-weight:600 } .summ { color:var(--muted) }
.block { display:block; max-width:40ch; padding:4px 8px; white-space:pre-wrap; overflow-wrap:anywhere }
.delta { display:inline-flex; flex-wrap:wrap; align-items:baseline; gap:2px 6px } .delta .was { color:var(--muted) } .delta .now { font-weight:600 }
.delta > [aria-hidden] { color:var(--muted) } .delta-line { margin-top:2px; font-size:12px }
.kv { display:grid; grid-template-columns:max-content minmax(0,1fr); gap:2px 10px; margin-top:4px; font-size:12px; line-height:18px } .kv dt { color:var(--muted) } .kv dd { min-width:0 }
.val { display:inline-flex; align-items:center; gap:4px } .val .ic { width:14px; height:14px }
.res { display:inline-flex; align-items:center; gap:6px; color:var(--tone); font-weight:600; white-space:nowrap }
.by { display:block; margin-top:2px; color:var(--muted); font-size:12px; line-height:18px } .by code { padding:0; background:none; color:var(--fg) }
@media (max-width:720px) {
  .facts-dl { grid-template-columns:minmax(0,1fr) } .facts-dl > dt { padding-bottom:0; border:0 } .facts-dl > dd { padding-top:2px }
  .twrap { overflow:visible; border:0; border-radius:0 }
  .ftable, .ftable tbody, .ftable tr, .ftable th, .ftable td { display:block } .ftable thead { display:none }
  .ftable tbody tr { border:1px solid var(--border); border-radius:10px; overflow:hidden } .ftable tbody tr + tr { margin-top:8px }
  .ftable tr[data-tone=bad] { box-shadow:inset 3px 0 0 var(--danger) } .ftable tr[data-tone=open] { box-shadow:inset 3px 0 0 var(--attention) }
  .ftable tbody th, .ftable td { min-width:0; padding:4px 12px; border-top:0 } .ftable tbody th { padding-top:10px } .ftable td:last-child { padding-bottom:10px }
  .ftable tr[data-tone] > th { box-shadow:none }
  .ftable td::before { content:attr(data-label); display:block; color:var(--muted); font-size:12px; line-height:18px; font-weight:600 }
  .block { max-width:none }
}
`;

/* ---------- Impact: dependency reach ---------- */

const COLUMN_NAMES = ["Changed", "Direct consumers", "Indirect consumers"];
const BASIS = {
  observation: ["Observed", "An observation covers it."],
  check: ["Declared check", "A check that declares it has a result. This does not show which code paths ran."],
  mapping: ["Map only", "The dependency map links it. No check or observation covers it."],
};
const CHECK_OUTCOME = { verified: "passed", failed: "failed" };

/** Nodes with their links and the distance from the nearest changed behaviour. Keys number the nodes for anchors and CSS. */
function impactGraph(nodes) {
  const items = nodes.map((node, index) => ({ ...node, key: index + 1, deps: [], consumers: [], depth: null }));
  const byId = new Map(items.map(item => [item.id, item]));
  for (const item of items) {
    for (const id of new Set(list(item.dependsOn))) {
      const dependency = byId.get(id);
      if (!dependency || dependency === item) continue;
      item.deps.push(dependency);
      dependency.consumers.push(item);
    }
  }
  const queue = items.filter(item => item.direct);
  for (const item of queue) item.depth = 0;
  // The queue grows while it is read, so each consumer gets the depth of its nearest changed behaviour.
  for (const item of queue) {
    for (const consumer of item.consumers) {
      if (consumer.depth !== null) continue;
      consumer.depth = item.depth + 1;
      queue.push(consumer);
    }
  }
  return items;
}

function columnOf(item) {
  if (item.direct) return 0;
  return item.depth === 1 ? 1 : 2;
}

function basisWord(item) {
  const [word] = Object.hasOwn(BASIS, item.basis) ? BASIS[item.basis] : BASIS.mapping;
  return list(item.reused).length ? `${word} · reused` : word;
}

function basisNote(item) {
  const reused = list(item.reused).length > 0;
  const earlier = reused ? " A reused result comes from an earlier run." : "";
  if (item.basis === "observation") return reused ? `An observation covers it.${earlier}` : "An observation in this run covers it.";
  if (item.basis === "check") {
    const outcome = Object.hasOwn(CHECK_OUTCOME, item.status) ? CHECK_OUTCOME[item.status] : "has no conclusive result";
    return `A check that declares this behaviour ${outcome}. This does not show which code paths ran.${earlier}`;
  }
  return "Only the dependency map links it to the change. No check or observation covers it.";
}

function linkHint(item) {
  if (item.direct) return plural(list(item.paths).length, "changed file");
  if (!item.deps.length) return "";
  const names = item.deps.slice(0, 2).map(dep => code(dep.id)).join(", ");
  const more = item.deps.length > 2 ? ` and ${item.deps.length - 2} more` : "";
  return `Uses ${names}${more}`;
}

function card(item, selected) {
  const checked = item === selected ? " checked" : "";
  const title = item.description ? ` title="${escape(item.description)}"` : "";
  return `<label class="node n-${item.key}" data-tone="${tone(item.status)}"${title}><input type="radio" name="impact-node" id="pick-${item.key}"${checked}>`
    + `<span class="node-top">${statusIcon(item.status)}<code>${escape(item.id)}</code><span class="rels" aria-hidden="true">`
    + `<span class="rel rel-up">Dependency</span><span class="rel rel-down">Consumer</span></span></span>`
    + `<span class="node-foot"><span class="basis">${escape(basisWord(item))}</span><span>${linkHint(item)}</span></span></label>`;
}

function columns(items, selected) {
  const groups = COLUMN_NAMES.map(() => []);
  for (const item of bySeverity(items)) groups[columnOf(item)].push(item);
  const html = [];
  for (const [index, group] of groups.entries()) {
    if (!group.length) continue;
    const arrow = html.length ? icon("arrow") : "";
    html.push(`<div class="col"><p class="col-head">${arrow}<span>${COLUMN_NAMES[index]}</span><span class="num">${group.length}</span></p>`
      + `${group.map(item => card(item, selected)).join("")}</div>`);
  }
  return html;
}

/** Labels select another node, so a reviewer can follow a relationship without a script. */
function chips(items) {
  if (!items.length) return "";
  const links = items.map(item => `<label class="chip" for="pick-${item.key}">${icon(tone(item.status))}${code(item.id)}`
    + `<span class="sr"> (${escape(item.status)})</span></label>`);
  return `<span class="chips">${links.join("")}</span>`;
}

function checkList(item) {
  const reused = new Set(list(item.reused));
  const names = [...new Set([...list(item.checks), ...reused])];
  return names.map(name => {
    const tag = reused.has(name) ? '<span class="tag">Reused result</span>' : "";
    return `<span class="chk">${code(name)}${tag}</span>`;
  }).join("");
}

/** Long lists scroll inside their own box, so the result and checks above them stay in view. */
const scroller = (html, label) => html && `<div class="scroll" role="region" aria-label="${label}" tabindex="0">${html}</div>`;

function nodeDetail(item) {
  const state = tone(item.status);
  const role = item.direct ? "Changed" : "Consumer";
  const description = item.description ? `<span class="ddesc">${escape(item.description)}</span>` : "";
  const outcome = `<span class="state" data-tone="${state}">${icon(state)}${escape(capital(item.status))}</span> ${escape(basisNote(item))}`;
  const rows = [
    ["Result", outcome],
    ["Checks", checkList(item)],
    ["Depends on", chips(item.deps)],
    ["Used by", chips(item.consumers)],
    ["Changed files", scroller(pathList(list(item.paths)), "Changed files")],
    ["Observations", scroller(list(item.observations).map(code).join(" "), "Observations")],
  ];
  return `<div class="detail d-${item.key}"><p class="detail-head"><span class="tag">${role}</span>${code(item.id)}${description}</p>${fields(rows)}</div>`;
}

function defaultSelection(items) {
  return items.find(item => tone(item.status) === "bad") ?? items.find(item => !item.direct && tone(item.status) === "open") ?? items[0];
}

function legend(items) {
  const bases = Object.entries(BASIS).filter(([basis]) => items.some(item => item.basis === basis));
  // With one basis every detail already explains it, so a key would only repeat that text.
  const keys = bases.length > 1 ? bases.map(([, [word, meaning]]) => `<li><b>${word}</b> ${meaning}</li>`) : [];
  if (items.some(item => list(item.reused).length)) keys.push("<li><b>Reused</b> The result comes from an earlier run.</li>");
  const hint = items.length > 1 ? "Select a behaviour to see what it uses and what uses it. " : "";
  const key = keys.length ? `<ul class="keys">${keys.join("")}</ul>` : "";
  return `<div class="graph-foot">${key}<p>${hint}The map shows possible reach. Only checks and observations show an effect.</p></div>`;
}

function diagram(items) {
  const selected = defaultSelection(items);
  return `<section class="impact" aria-labelledby="reach"><h2 id="reach" class="sr">Dependency reach</h2>`
    + `<fieldset><legend class="sr">Behaviours that the change can reach</legend><div class="graph">${columns(items, selected).join("")}</div></fieldset>`
    + `${legend(items)}<div class="details" aria-live="polite">${items.map(nodeDetail).join("")}</div></section>`;
}

/** Highlights the selected node's dependencies and consumers, and shows only its detail. Browsers without :has() show every detail. */
function relationCss(items) {
  if (!items.length) return "";
  const rules = items.map(item => {
    const at = `.impact:has(#pick-${item.key}:checked)`;
    const keep = [item, ...item.deps, ...item.consumers].map(other => `.n-${other.key}`).join(",");
    const lines = [`${at} .d-${item.key} { display:grid }`, `${at} .node:not(${keep}):not([data-tone=bad]) { background:transparent }`];
    if (item.deps.length) lines.push(`${at} :is(${item.deps.map(dep => `.n-${dep.key}`).join(",")}) .rel-up { display:inline-block }`);
    if (item.consumers.length) lines.push(`${at} :is(${item.consumers.map(consumer => `.n-${consumer.key}`).join(",")}) .rel-down { display:inline-block }`);
    return lines.join("\n");
  });
  return `\n@supports not selector(:has(*)) {\n.detail + .detail { border-top:1px solid var(--border-muted) }\n}\n@supports selector(:has(*)) {\n.detail { display:none }\n${rules.join("\n")}\n}\n`;
}

function unverifiedText(open) {
  const names = open.slice(0, 4).map(item => code(item.id)).join(", ");
  const more = open.length > 4 ? ` and ${open.length - 4} more` : "";
  const verb = open.length === 1 ? "is" : "are";
  return `<b>${plural(open.length, "consumer")} ${verb} unverified:</b> ${names}${more}.`;
}

function impactLead(items, recorded, impact) {
  if (!recorded) return "This run has no impact record.";
  if (!items.length) return list(impact.unmapped).length ? "No mapped behaviour matches the changed files." : "";
  const direct = items.filter(item => item.direct).length;
  const consumers = items.length - direct;
  const pronoun = direct === 1 ? "it" : "them";
  const parts = [`The changed files match ${plural(direct, "behaviour")}.`];
  if (consumers) parts.push(`${plural(consumers, "consumer")} ${consumers === 1 ? "depends" : "depend"} on ${pronoun} in the dependency map.`);
  else parts.push(`No mapped consumer depends on ${pronoun}.`);
  const open = items.filter(item => !item.direct && tone(item.status) === "open");
  if (open.length) parts.push(unverifiedText(open));
  return parts.join(" ");
}

function counts(items) {
  const part = (state, word) => {
    const count = items.filter(item => tone(item.status) === state).length;
    const mark = count ? ` data-tone="${state}"` : "";
    return `<span${mark}><b>${count}</b> ${word}</span>`;
  };
  const total = `<span><b>${items.length}</b> ${items.length === 1 ? "behaviour" : "behaviours"}</span>`;
  return `<p class="counts">${total}${part("bad", "failed")}${part("open", "unverified")}${part("ok", "verified")}</p>`;
}

/* ---------- Impact: scope and other pull requests ---------- */

function scopeSection(intent, impact) {
  const globs = list(intent?.paths);
  const constraints = list(intent?.constraints);
  const outside = list(impact.outside);
  const unmapped = list(impact.unmapped);
  const rows = [];
  if (intent?.request) rows.push(["Request", `<p>${escape(intent.request)}</p>`]);
  if (constraints.length) rows.push(["Constraints", `<ul class="bullets">${constraints.map(item => `<li>${escape(item)}</li>`).join("")}</ul>`]);
  if (globs.length) rows.push(["Expected paths", pathList(globs)]);
  if (outside.length) rows.push(["Outside expected paths", `${pathList(outside, "open")}<p class="note">These changed files match no expected path.</p>`]);
  else if (globs.length) rows.push(["Outside expected paths", `<span class="state" data-tone="ok">${icon("ok")}None</span>`]);
  if (unmapped.length) {
    rows.push(["Not in the map", `${pathList(unmapped, "open")}<p class="note">No behaviour, check or invariant maps these files. Path mapping does not select a check for them.</p>`]);
  }
  if (!rows.length) return "";
  const source = intent?.request || globs.length || constraints.length
    ? '<p class="note">The delivery brief supplies the request, constraints and expected paths.</p>' : "";
  return section("scope", "Scope", `${source}${definitions(rows)}`);
}

function testedState({ record, publication, headSha, baseSha }) {
  const tested = publication?.testedSha ?? record?.run?.source?.revision;
  if (!tested) return "The record does not identify the tested source.";
  if (record?.run?.kind === "pr") {
    const head = headSha ?? publication?.headSha;
    const parent = head ? ` of PR head ${sha(head)}` : "";
    return `This run tested merge commit ${sha(tested)}${parent} with the base branch.`;
  }
  const dirty = record?.run?.source?.dirty ? " with uncommitted changes" : "";
  const base = baseSha ? ` The diff base is ${sha(baseSha)}.` : "";
  return `This run tested commit ${sha(tested)}${dirty}.${base}`;
}

function peersSection(options, peers, combined) {
  if (!peers.length && !combined.length) return "";
  const rows = [["Tested state", `<p>${testedState(options)}</p>`]];
  if (peers.length) {
    const items = peers.map(peer => `<li><p><b>#${escape(peer.number)}</b> ${escape(peer.title)}</p>${pathList(list(peer.files), "open")}</li>`);
    const note = combined.length ? "" : '<p class="note">No evidence in this run tests these changes together.</p>';
    rows.push(["Same files", `<ul class="peers">${items.join("")}</ul>${note}`]);
  }
  const evidence = combined.length ? specialist("cross-pr", combined) : "";
  return section("peers", "Other pull requests", `${definitions(rows)}${evidence}`);
}

/* ---------- Impact: specialist evidence ---------- */

const WORDS = { passed: "Passed", failed: "Failed", inconclusive: "Not confirmed" };
const RELEASE_WORDS = { ...WORDS, inconclusive: "Not observed" };
const STATUS_VALUES = new Map([["passed", "passed"], ["pass", "passed"], ["verified", "passed"], ["failed", "failed"], ["fail", "failed"],
  ["error", "failed"], ["inconclusive", "inconclusive"], ["unverified", "inconclusive"], ["skipped", "inconclusive"]]);
const LICENCE = /licen[cs]e/i;
const ROLLBACK = /roll ?back|revert|\bdown\b/i;
const PRESERVED = /preserv|\brows?\b|\brecords?\b|\bcounts?\b|checksum/i;
const UNTESTED = /untested|not tested/i;
const ALLOWED = /^(allow|allowed|permit|permitted|granted|yes)$/i;
const DENIED = /^(deny|denied|forbidden|blocked|refused|no)$/i;
// More distinct actions than this list under each role instead of in matrix columns.
const matrixLimit = 6;
const SPECIALIST_ORDER = ["api", "dependency", "permission", "data", "accessibility", "reliability", "release", "integrity"];

const detailsOf = signal => Object.entries(signal.details ?? {}).filter(([, value]) => typeof value === "string");
const keyed = pattern => ([key]) => pattern.test(key);
const attemptStatus = value => STATUS_VALUES.get(value.trim().toLowerCase());
const plain = value => value === undefined ? none("None") : escape(value);
const block = value => value === undefined ? none("None") : `<code class="block">${escape(value)}</code>`;
const side = (value, kind) => value === undefined ? none("None") : `<span class="${kind}">${escape(value)}</span>`;
const row = (signal, cells) => ({ state: tone(signal.status), cells });

function split(entries, test) {
  const matched = [];
  const rest = [];
  for (const entry of entries) {
    if (test(entry)) matched.push(entry);
    else rest.push(entry);
  }
  return [matched, rest];
}

function valueText(value) {
  const status = attemptStatus(value);
  if (!status) return escape(value);
  return `<span class="val">${icon(tone(status))}${escape(value)}</span>`;
}

const pairs = entries => entries.length
  ? `<dl class="kv">${entries.map(([key, value]) => `<dt>${escape(key)}</dt><dd>${valueText(value)}</dd>`).join("")}</dl>` : "";

function change(before, after) {
  if (before === undefined && after === undefined) return none("Not recorded");
  return `<span class="delta">${side(before, "was")}<span aria-hidden="true">→</span><span class="sr"> to </span>${side(after, "now")}</span>`;
}

function changeLine(signal) {
  if (signal.before === undefined && signal.after === undefined) return "";
  return `<p class="delta-line">${change(signal.before, signal.after)}</p>`;
}

const subject = (signal, rest = []) => `<span class="subj">${escape(signal.subject)}</span><p class="summ">${escape(signal.summary)}</p>${pairs(rest)}`;

function trialText(trial) {
  const index = typeof trial === "object" && trial !== null ? trial.index : trial;
  if (!Number.isSafeInteger(index) || index < 1) return "";
  const phase = trial?.phase === "baseline" ? "baseline " : "";
  return `, ${phase}trial ${index}`;
}

/** Who supplied the result: a driver in a named check and trial, or Groundwork from the diff. */
function origin(signal) {
  if (signal.source === "change") return "Found in the diff";
  if (!signal.check) return "Source not recorded";
  return `Check ${code(signal.check)}${trialText(signal.trial)}`;
}

function result(signal, words = WORDS) {
  const state = tone(signal.status);
  const word = Object.hasOwn(words, signal.status) ? words[signal.status] : words.inconclusive;
  return `<span class="res" data-tone="${state}">${icon(state)}${word}</span><span class="by">${origin(signal)}</span>`;
}

function packageChange({ before, after }) {
  if (before === undefined && after === undefined) return none("Not recorded");
  if (before === undefined) return "Added";
  if (after === undefined) return "Removed";
  if (before === after) return "Same version";
  // Only bare versions show that the package stayed the same.
  return [before, after].every(value => /^v?\d/.test(value.trim())) ? "Updated" : "Changed";
}

function attempts(runs, signal) {
  const index = typeof signal.trial === "object" && signal.trial !== null ? signal.trial.index : signal.trial;
  if (!runs.length && Number.isSafeInteger(index) && index > 0 && STATUS_VALUES.has(signal.status)) runs = [[`Attempt ${index}`, signal.status]];
  if (!runs.length) return gap("No attempts recorded");
  const items = runs.map(([key, value]) => {
    const state = tone(attemptStatus(value));
    return `<li data-tone="${state}">${icon(state)}<span>${escape(key)}</span><span class="sr">: ${escape(value)}</span></li>`;
  });
  const failed = runs.filter(([, value]) => attemptStatus(value) === "failed").length;
  const note = failed ? `<p class="flaky">${failed} of ${plural(runs.length, "attempt")} failed.</p>` : "";
  return `<ol class="attempts">${items.join("")}</ol>${note}`;
}

function accessCell(value) {
  if (value === undefined) return none("Not recorded");
  if (ALLOWED.test(value.trim())) return '<span class="perm" data-access="allow"><span aria-hidden="true">✓</span>Allowed</span>';
  if (DENIED.test(value.trim())) return '<span class="perm" data-access="deny"><span aria-hidden="true">✕</span>Denied</span>';
  return escape(value);
}

const CHECK_KEYS = new Set(["role", "action", "expected", "observed"]);

/** Role checks that each supply a role, action, expected and observed access. The summary repeats these values, so it is left out. */
function permissionChecks(signals, checks) {
  const rows = signals.map((signal, index) => {
    const details = checks[index];
    const rest = detailsOf(signal).filter(([key]) => !CHECK_KEYS.has(key.toLowerCase()));
    const role = `<span class="subj">${escape(details.get("role") ?? signal.subject)}</span>${pairs(rest)}`;
    return row(signal, [role, escape(details.get("action")), accessCell(details.get("expected")), accessCell(details.get("observed")), result(signal)]);
  });
  return table("Role permissions", ["Role", "Action", "Expected", "Observed", "Result"], rows);
}

/** Drops a middle column that has no recorded value in any row. */
function sparseTable(label, head, rows) {
  const empty = none("Not recorded");
  const keep = head.map((_, index) => index === 0 || index === head.length - 1 || rows.some(({ cells }) => cells[index] !== empty));
  const pick = items => items.filter((_, index) => keep[index]);
  return table(label, pick(head), rows.map(({ state, cells }) => ({ state, cells: pick(cells) })));
}

/** One row per role and one column per action. Many distinct actions list under each role instead. */
function permissionTable(signals) {
  const checks = signals.map(signal => new Map(detailsOf(signal).map(([key, value]) => [key.toLowerCase(), value])));
  if (checks.every(details => details.has("action") && (details.has("expected") || details.has("observed")))) return permissionChecks(signals, checks);
  const actions = [...new Set(signals.flatMap(signal => detailsOf(signal).map(([key]) => key)))];
  if (!actions.length || actions.length > matrixLimit) {
    const rows = signals.map(signal => row(signal, [subject(signal, detailsOf(signal)), plain(signal.before), plain(signal.after), result(signal)]));
    return table("Role permissions", ["Role", "Before", "After", "Result"], rows);
  }
  const rows = signals.map(signal => {
    const access = new Map(detailsOf(signal));
    return row(signal, [subject(signal) + changeLine(signal), ...actions.map(action => accessCell(access.get(action))), result(signal)]);
  });
  return table("Role permissions", ["Role", ...actions, "Result"], rows);
}

const SPECIALISTS = new Map([
  ["api", {
    title: "API compatibility", intro: "Contract changes and the results for affected consumers.",
    head: ["Contract", "Before", "After", "Consumers", "Result"],
    cells: signal => [subject(signal), block(signal.before), block(signal.after), pairs(detailsOf(signal)) || gap("No consumer result"), result(signal)],
  }],
  ["dependency", {
    title: "Dependencies", intro: "Added, removed and updated packages with their versions and licences.",
    head: ["Package", "Change", "Version", "Licence", "Result"],
    cells: signal => {
      const [licence, rest] = split(detailsOf(signal), keyed(LICENCE));
      return [subject(signal, rest), packageChange(signal), change(signal.before, signal.after), pairs(licence) || none("Not recorded"), result(signal)];
    },
  }],
  ["permission", { title: "Role permissions", intro: "Allowed and denied actions for each affected role.", table: permissionTable }],
  ["data", {
    title: "Data and schema", intro: "Schema changes, data preservation and rollback. A missing result is a gap.",
    head: ["Data", "Schema", "Preservation", "Rollback", "Result"],
    cells: signal => {
      const [rollback, other] = split(detailsOf(signal), keyed(ROLLBACK));
      const [kept, rest] = split(other, keyed(PRESERVED));
      return [subject(signal, rest), change(signal.before, signal.after), pairs(kept) || gap("No evidence"), pairs(rollback) || gap("No evidence"), result(signal)];
    },
  }],
  ["accessibility", {
    title: "Accessibility", intro: "Affected interactions, checks performed, findings and untested states.",
    head: ["Interaction and findings", "Untested states", "Result"],
    cells: signal => {
      const [untested, rest] = split(detailsOf(signal), keyed(UNTESTED));
      return [subject(signal, rest) + changeLine(signal), pairs(untested) || none("Not recorded"), result(signal)];
    },
  }],
  ["reliability", {
    title: "Reliability", intro: "Every recorded attempt, including failures before a pass.",
    head: ["Check", "Attempts", "Result"],
    cells: signal => {
      const [runs, rest] = split(detailsOf(signal), ([, value]) => Boolean(attemptStatus(value)));
      return [subject(signal, rest) + changeLine(signal), attempts(runs, signal), result(signal)];
    },
  }],
  ["release", {
    title: "Release", intro: "Flags, rollout, monitoring and rollback. A step without an observed result is only a plan.",
    head: ["Step", "Change", "Observed result"],
    cells: signal => [subject(signal, detailsOf(signal)), change(signal.before, signal.after), result(signal, RELEASE_WORDS)],
  }],
  ["integrity", {
    title: "Integrity", intro: "Source, fixture, runner and receipt facts that limit the evidence.",
    head: ["Item", "Before", "After", "Result"],
    cells: signal => [subject(signal, detailsOf(signal)), plain(signal.before), plain(signal.after), result(signal)],
  }],
  ["cross-pr", {
    title: "Combined states", intro: "Results for this change together with other pull requests.",
    head: ["Tested combination", "Result"],
    cells: signal => [subject(signal, detailsOf(signal)) + changeLine(signal), result(signal)],
  }],
]);

function signalCount(signals) {
  const parts = [`<span>${plural(signals.length, "result")}</span>`];
  const failed = signals.filter(signal => tone(signal.status) === "bad").length;
  const open = signals.filter(signal => tone(signal.status) === "open").length;
  if (failed) parts.push(`<span data-tone="bad">${failed} failed</span>`);
  if (open) parts.push(`<span data-tone="open">${open} not confirmed</span>`);
  return `<p class="sig-count">${parts.join("")}</p>`;
}

function specialist(kind, signals) {
  const spec = SPECIALISTS.get(kind);
  const sorted = bySeverity(signals);
  let body;
  if (spec.table) body = spec.table(sorted);
  else body = sparseTable(spec.title, spec.head, sorted.map(signal => row(signal, spec.cells(signal))));
  return `<section class="sig" aria-labelledby="sig-${kind}"><div class="sig-head"><h3 id="sig-${kind}">${spec.title}</h3>${signalCount(sorted)}</div>`
    + `<p class="note">${spec.intro}</p>${body}</section>`;
}

function specialistSection(signals) {
  const groups = [];
  for (const kind of SPECIALIST_ORDER) {
    const members = signals.filter(signal => signal.kind === kind);
    if (members.length) groups.push(specialist(kind, members));
  }
  if (!groups.length) return "";
  return section("specialist", "Specialist evidence", `<p class="note">Drivers and the diff supply these results. Each result names its source.</p>${groups.join("")}`);
}

const IMPACT_CSS = `${SHARED_CSS}
.lead { margin-top:8px } .lead code { font-size:13px } .lead b { color:var(--fg); font-weight:600 }
.counts { display:flex; flex-wrap:wrap; align-items:baseline; gap:4px 20px; margin-top:16px; color:var(--muted); font-size:13px; font-variant-numeric:tabular-nums }
.counts b { margin-right:5px; color:var(--fg); font-size:20px; line-height:24px; font-weight:600; letter-spacing:-.01em } .counts [data-tone] b { color:var(--tone) }
.impact { display:grid; grid-template-columns:minmax(200px,260px) minmax(0,1fr); margin-top:12px; border:1px solid var(--border); border-radius:10px; overflow:clip }
.impact fieldset { min-width:0; margin:0; padding:0; border:0; background:var(--bg-muted) }
.graph { position:sticky; top:0; max-height:100vh; overflow:auto; display:grid; background:var(--bg-muted) }
.col { display:grid; align-content:start; gap:6px; min-width:0; padding:12px } .col + .col { border-top:1px solid var(--border-muted) }
.col-head { display:flex; align-items:center; gap:6px; color:var(--muted); font-size:12px; line-height:18px; font-weight:600 } .col-head .num { margin-left:auto; font-weight:400 }
.col-head .ic-arrow { transform:rotate(90deg) }
.node { position:relative; display:grid; gap:1px; padding:6px 10px; border:1px solid var(--border); border-radius:8px; background:var(--bg); cursor:pointer;
  transition:background-color .15s ease, border-color .15s ease, box-shadow .15s ease }
.node input { position:absolute; width:1px; height:1px; margin:0; opacity:0; pointer-events:none }
.node:hover { border-color:var(--accent) }
.node[data-tone=bad] { border-color:var(--danger); background:var(--danger-bg) } .node[data-tone=open] { border-style:dashed; border-color:var(--attention) }
.node:has(input:checked) { border-style:solid; border-color:var(--accent); box-shadow:0 0 0 1px var(--accent) }
.node:has(input:focus-visible) { outline:2px solid var(--accent); outline-offset:2px }
.node-top { display:flex; align-items:center; gap:6px; min-width:0 }
.node-top code { padding:0; background:none; color:var(--fg); font-size:12.5px; font-weight:600 }
.rels { display:flex; gap:4px; margin-left:auto }
.rel { display:none; padding:0 6px; border:1px solid var(--accent); border-radius:2em; background:var(--accent-bg); color:var(--accent); font-size:11px; line-height:16px; font-weight:600; white-space:nowrap }
.node-foot { display:flex; flex-wrap:wrap; gap:0 8px; color:var(--muted); font-size:12px; line-height:18px } .node-foot code { padding:0; background:none; color:var(--muted); font-size:12px }
.basis { font-weight:600 } .node[data-tone=open] .basis { color:var(--attention) } .node[data-tone=bad] .basis { color:var(--danger) }
.graph-foot { grid-column:1 / -1; grid-row:2; display:grid; gap:4px; padding:10px 14px; border-top:1px solid var(--border); color:var(--muted); font-size:12px; line-height:18px }
.keys { display:flex; flex-wrap:wrap; gap:2px 16px } .keys b { color:var(--fg); font-weight:600 }
/* The column stretches so its divider runs the full height; the selected detail stays in view beside a long list. */
.details { min-width:0; border-left:1px solid var(--border) }
.detail { position:sticky; top:0; display:grid; align-content:start; gap:10px; padding:14px 16px 16px }
.scroll { max-height:30vh; overflow:auto; overscroll-behavior:contain; padding-bottom:2px; border-radius:6px }
.scroll:focus-visible { outline:2px solid var(--accent); outline-offset:2px }
.detail-head { display:flex; flex-wrap:wrap; align-items:baseline; gap:4px 10px } .detail-head code { padding:0; background:none; font-size:13px; font-weight:600 } .ddesc { color:var(--muted) }
.chips { display:flex; flex-wrap:wrap; gap:6px }
.chip { display:inline-flex; align-items:center; gap:5px; padding:1px 9px 1px 6px; border:1px solid var(--border); border-radius:2em; cursor:pointer }
.chip code { padding:0; background:none } .chip:hover { border-color:var(--accent) } .chip:hover code { color:var(--accent) } .chip .ic { width:14px; height:14px }
.chk { display:inline-flex; align-items:center; gap:6px; margin-right:10px }
.peers { display:grid; gap:8px } .peers li { display:grid; gap:4px }
.sig { margin-top:20px } .sig-head { display:flex; flex-wrap:wrap; align-items:baseline; gap:2px 12px }
.sig-count { display:flex; gap:10px; color:var(--muted); font-size:12px; line-height:18px } .sig-count [data-tone] { color:var(--tone); font-weight:500 }
.perm { display:inline-flex; align-items:baseline; gap:5px; white-space:nowrap } .perm[data-access=deny] { color:var(--muted) }
.attempts { display:flex; flex-wrap:wrap; gap:4px }
.attempts li { display:inline-flex; align-items:center; gap:4px; padding:0 8px 0 5px; border:1px solid var(--border); border-radius:2em; font-size:12px; line-height:20px }
.attempts li[data-tone=bad] { border-color:var(--danger); background:var(--danger-bg) } .attempts .ic { width:14px; height:14px }
.flaky { margin-top:4px; color:var(--attention); font-size:12px; line-height:18px; font-weight:500 }
@media (max-width:600px) {
  .impact { grid-template-columns:minmax(0,1fr) }
  /* A compact picker of wrapped id chips, capped so a large map cannot take over the screen. */
  .impact fieldset { max-height:34vh; overflow:auto; border-bottom:1px solid var(--border) }
  .graph { position:static; max-height:none; overflow:visible }
  .col { display:flex; flex-wrap:wrap; gap:6px; padding:10px 12px } .col-head { flex-basis:100% }
  .node { padding:3px 10px 3px 7px; border-radius:2em } .node-foot { display:none } .node-top { gap:5px } .node-top .ic { width:14px; height:14px } .node .rels { display:none }
  .details { border-left:0 } .detail { position:static; padding:12px } .scroll { max-height:16vh } .graph-foot { grid-row:3; padding:10px 12px }
}
`;

export function renderImpact(options) {
  const impact = options.impact ?? {};
  const items = impactGraph(list(impact.nodes));
  const signals = [...list(options.evidence?.signals), ...list(impact.signals)];
  const combined = signals.filter(signal => signal.kind === "cross-pr");
  const lead = impactLead(items, Boolean(options.impact), impact);
  const parts = [lead ? `<p class="lead">${lead}</p>` : ""];
  if (items.length) parts.push(counts(items), diagram(items));
  parts.push(scopeSection(options.brief?.intent, impact), peersSection(options, list(impact.peers), combined), specialistSection(signals));
  return page(options, "Impact", parts.join(""), `${IMPACT_CSS}${relationCss(items)}`);
}

/* ---------- Since review ---------- */

const DISPOSITIONS = { executed: "Fresh run", reused: "Reused result", missing: "Still due" };
const FEEDBACK = { addressed: ["Marked addressed", ""], open: ["Open", "open"], unknown: ["Status unknown", "open"] };
const FEEDBACK_ORDER = { open: 0, unknown: 1, addressed: 2 };

/** A human review and a prior run are different anchors. A local run without a PR has only a prior run. */
function anchorWords(history) {
  if (history.reviewed) return { label: "Reviewed", column: "At review", since: "the review" };
  return { label: "Prior run", column: "Prior run", since: "the prior run" };
}

function statusText(value) {
  if (!value) return none("No result");
  const state = tone(value);
  return `<span class="state" data-tone="${state}">${icon(state)}${escape(capital(value))}</span>`;
}

function wording(before, after) {
  if (before && after && before !== after) {
    return `<p class="was-now"><span>Was</span><del>${escape(before)}</del></p><p class="was-now"><span>Now</span><ins>${escape(after)}</ins></p>`;
  }
  const text = after ?? before;
  return text ? `<p class="desc">${escape(text)}</p>` : "";
}

function tile(count, one, many, state = "") {
  const mark = state && count ? ` data-tone="${state}"` : "";
  return `<li${mark}><b>${count}</b><span>${count === 1 ? one : many}</span></li>`;
}

function stats(history) {
  const requirements = list(history.requirements);
  const checks = list(history.checks);
  const feedback = list(history.feedback);
  const count = (items, test) => items.filter(test).length;
  const tiles = [];
  if (requirements.length && !history.gap) {
    const failing = requirements.some(req => req.after && tone(req.after) === "bad");
    const state = failing ? "bad" : "";
    tiles.push(tile(count(requirements, req => req.before !== req.after), "requirement result changed", "requirement results changed", state));
  }
  if (checks.length) {
    tiles.push(tile(count(checks, check => check.disposition === "executed"), "fresh run", "fresh runs"));
    tiles.push(tile(count(checks, check => check.disposition === "reused"), "reused result", "reused results"));
    tiles.push(tile(count(checks, check => check.disposition === "missing"), "check still due", "checks still due", "open"));
  }
  if (feedback.length) {
    const unresolved = count(feedback, item => item.status !== "addressed");
    tiles.push(tile(unresolved, "feedback item open or unknown", "feedback items open or unknown", "open"));
  }
  return tiles.length ? `<ul class="stats">${tiles.join("")}</ul>` : "";
}

function anchorNote(history) {
  if (history.reviewed) return "A person reviewed the earlier revision.";
  return "No human review is recorded. The earlier revision is a prior run, not a review.";
}

function anchor(history, words) {
  const from = history.fromSha ? sha(history.fromSha) : none("Unavailable");
  const to = history.toSha ? sha(history.toSha) : none("Unavailable");
  const revisions = `<div class="revs"><p class="rev"><span class="rev-lbl">${words.label}</span>${from}</p>${icon("arrow")}`
    + `<p class="rev"><span class="rev-lbl">Current</span>${to}</p></div>`;
  const missing = history.gap
    ? `<p class="gapnote">${icon("open")}<span><b>No comparison.</b> ${escape(history.gap)} This view does not use the PR base or another run in its place.</span></p>` : "";
  return `<section class="anchor" aria-label="Compared revisions">${revisions}<p class="anchor-note">${anchorNote(history)}</p>${missing}${stats(history)}</section>`;
}

function requirementChange({ before, after, beforeText, afterText, bindingsChanged }) {
  if (!before && !after) return ["No result", "open"];
  if (!before) return ["New requirement", ""];
  if (!after) return ["Removed", "open"];
  if (before !== after) return [`Now ${after}`, tone(after)];
  if (bindingsChanged) return ["Coverage changed", "open"];
  if (beforeText && afterText && beforeText !== afterText) return ["Wording changed", "open"];
  return ["Same result", ""];
}

function requirementSection(history, words) {
  const requirements = bySeverity(list(history.requirements), req => req.after);
  if (!requirements.length) return "";
  const rows = requirements.map(req => {
    const [word, state] = requirementChange(req);
    const mark = state ? ` data-tone="${state}"` : "";
    const name = `${code(req.id)}${wording(req.beforeText, req.afterText)}`;
    return { state, cells: [name, statusText(req.before), statusText(req.after), `<span class="state"${mark}>${word}</span>`] };
  });
  return section("requirements", "Requirements", table("Requirement results", ["Requirement", words.column, "Now", "Change"], rows));
}

function checkTone(check) {
  if (check.after && tone(check.after) === "bad") return "bad";
  const expectChanged = check.beforeExpect && check.afterExpect && check.beforeExpect !== check.afterExpect;
  if (check.disposition === "missing" || check.ruleChange || expectChanged) return "open";
  return "";
}

function disposition(value) {
  if (!Object.hasOwn(DISPOSITIONS, value ?? "")) return none("Not recorded");
  const mark = value === "missing" ? ' data-tone="open"' : "";
  return `<span class="state"${mark}>${DISPOSITIONS[value]}</span>`;
}

function checkName(check) {
  const rule = check.ruleChange ? `<p class="rule">${icon("open")}<span><b>Rule changed.</b> ${escape(check.ruleChange)}</span></p>` : "";
  return `${code(check.name)}${wording(check.beforeExpect, check.afterExpect)}${rule}`;
}

function checkSection(history, words) {
  const checks = bySeverity(list(history.checks), check => check.after);
  if (!checks.length) return "";
  const rows = checks.map(check => ({ state: checkTone(check), cells: [checkName(check), statusText(check.before), statusText(check.after), disposition(check.disposition)] }));
  return section("checks", "Checks", table("Check results", ["Check", words.column, "Now", "This run"], rows));
}

function unchangedNote(history) {
  if (Number.isSafeInteger(history.unchanged) && history.unchanged > 0) return `<p class="note unchanged">Results that did not change: ${history.unchanged}.</p>`;
  if (history.gap || list(history.requirements).length || list(history.checks).length) return "";
  return '<p class="note unchanged">No requirement or check result changed.</p>';
}

function feedbackItem(item) {
  const [word, state] = Object.hasOwn(FEEDBACK, item.status ?? "") ? FEEDBACK[item.status] : FEEDBACK.unknown;
  const mark = state ? ` data-tone="${state}"` : "";
  const glyph = item.status === "addressed" ? icon("ok") : icon("open");
  return `<li${mark}><span class="fb-status">${glyph}${word}</span><p>${escape(item.summary)}</p></li>`;
}

function feedbackSection(history) {
  const items = list(history.feedback);
  if (!items.length) {
    if (!history.reviewed || history.gap) return "";
    return section("feedback", "Review feedback", '<p class="note">No review feedback is recorded.</p>');
  }
  const order = item => Object.hasOwn(FEEDBACK_ORDER, item.status ?? "") ? FEEDBACK_ORDER[item.status] : FEEDBACK_ORDER.unknown;
  const sorted = [...items].sort((a, b) => order(a) - order(b));
  const note = '<p class="note">The record supplies each status. Groundwork does not confirm that a change resolves the feedback.</p>';
  return section("feedback", "Review feedback", `<ul class="feedback">${sorted.map(feedbackItem).join("")}</ul>${note}`);
}

function filesSection(history, words) {
  const files = list(history.files);
  if (!files.length) return "";
  return section("since-files", `${plural(files.length, "file")} changed since ${words.since}`, fileList(files.map(path => ({ path }))));
}

const REVISION_CSS = `${SHARED_CSS}
.anchor { margin-top:20px; border:1px solid var(--border); border-radius:10px; overflow:hidden }
.revs { display:flex; flex-wrap:wrap; align-items:flex-end; gap:8px 18px; padding:16px 16px 6px }
.rev { display:grid } .rev-lbl { color:var(--muted); font-size:12px; line-height:18px; font-weight:600 }
.rev code { padding:0; background:none; color:var(--fg); font-size:18px; line-height:26px; font-weight:600 }
.revs > .ic-arrow { width:20px; height:20px; margin-bottom:3px; color:var(--muted) }
.anchor-note { padding:0 16px 14px; color:var(--muted); font-size:13px; line-height:20px }
.gapnote { display:flex; gap:10px; align-items:flex-start; margin:0 16px 14px; padding:10px 12px; border:1px solid var(--attention); border-radius:8px; background:var(--attention-bg); font-size:13px; line-height:20px }
.gapnote .ic { margin-top:2px; color:var(--attention) }
.stats { display:flex; flex-wrap:wrap; overflow:hidden; border-top:1px solid var(--border) }
.stats li { display:grid; flex:1 1 120px; padding:12px 16px; box-shadow:-1px 0 0 var(--border-muted), 0 -1px 0 var(--border-muted) }
.stats b { font-size:22px; line-height:28px; font-weight:600; font-variant-numeric:tabular-nums } .stats [data-tone] b { color:var(--tone) }
.stats span { color:var(--muted); font-size:12px; line-height:18px }
.desc { margin-top:2px; color:var(--muted) }
.was-now { display:grid; grid-template-columns:34px minmax(0,1fr); gap:6px; margin-top:2px } .was-now > span { color:var(--muted); font-size:12px }
.was-now del { color:var(--muted); text-decoration-color:var(--danger) } .was-now ins { text-decoration:none }
.rule { display:flex; gap:6px; align-items:flex-start; margin-top:4px; font-size:12px; line-height:18px } .rule .ic { width:14px; height:14px; margin-top:2px; color:var(--attention) }
.rule b { color:var(--attention); font-weight:600 }
.unchanged { margin-top:10px }
.feedback { border:1px solid var(--border); border-radius:10px; overflow:hidden }
.feedback li { display:grid; grid-template-columns:150px minmax(0,1fr); gap:4px 14px; padding:10px 14px } .feedback li + li { border-top:1px solid var(--border-muted) }
.fb-status { display:inline-flex; align-items:center; gap:6px; font-size:13px; font-weight:500 } .feedback [data-tone] .fb-status { color:var(--tone) }
.feedback li:not([data-tone]) .ic { color:var(--muted) }
.feedback + .note { margin-top:6px }
@media (max-width:600px) {
  .revs { padding:14px 12px 6px } .anchor-note { padding:0 12px 12px } .gapnote { margin:0 12px 12px } .stats li { padding:10px 12px }
  .feedback li { grid-template-columns:minmax(0,1fr) }
}
`;

/** A reviewed revision anchors the comparison. Otherwise the crumb names the previous run or publication, matching the view's label. */
function revisionCrumb({ history, preview }) {
  if (!history || history.reviewed) return "Since review";
  return preview ? "Changes since previous run" : "Changes since publication";
}

export function renderRevision(options) {
  const history = options.history;
  const crumb = revisionCrumb(options);
  if (!history) return page(options, crumb, '<p class="lead">No earlier review or prior run is recorded for this change.</p>', REVISION_CSS);
  const words = anchorWords(history);
  const content = [anchor(history, words), requirementSection(history, words), checkSection(history, words), unchangedNote(history),
    feedbackSection(history), filesSection(history, words)].join("");
  return page(options, crumb, content, REVISION_CSS);
}
