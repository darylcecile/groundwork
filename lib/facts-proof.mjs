// Proof for Groundwork Facts. Each claim holds its own checks, observations and evidence, so every record has one home.
import { duration, escape, icon, plural, statusIcon, tone } from "./facts-ui.mjs";

const rank = { bad: 0, open: 1, ok: 2 };
const byTone = items => [...items].sort((a, b) => rank[a.tone] - rank[b.tone]);
const capital = text => `${text[0].toUpperCase()}${text.slice(1)}`;
const dot = '<span class="dot">·</span>';
// Two decimals, or three significant digits when that shows more, so 0.001 does not round to 0.
const number = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2, maximumSignificantDigits: 3, roundingPriority: "morePrecision" });
const exact = new Intl.NumberFormat("en-US", { maximumSignificantDigits: 17 });
const share = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1, maximumSignificantDigits: 2, roundingPriority: "morePrecision" });
// Longer evidence lists show the first file, usually the log, and fold the rest.
const inlineFiles = 3;

/** Requirements with the current assessment applied. `recorded` keeps a status that the assessment changed. */
function requirements({ record, publication }) {
  const assessed = publication?.assessment?.coverage;
  if (!assessed) return record.coverage;
  return assessed.map(item => {
    const base = record.coverage.find(entry => entry.id === item.id);
    const recorded = base && base.status !== item.status ? base.status : null;
    return { ...base, ...item, recorded, checks: item.checks ?? [], observations: item.observations ?? [], evidence: item.evidence ?? [] };
  });
}

/** Position-based anchors stay unique when names such as a.b and a-b slug alike or an observation ID repeats. */
function entries(record) {
  const entry = (kind, key, anchor, item) => ({ kind, key, anchor, item, tone: tone(item.status) });
  const checks = new Map(record.checks.map((item, i) => [item.name, { ...entry("check", item.name, `proof-check-${i + 1}`, item), observations: [] }]));
  const observations = record.observations.map((item, i) => entry("observation", item.id, `proof-obs-${i + 1}`, item));
  return { checks, observations };
}

function standalone(entry) {
  const title = entry.kind === "check" ? entry.item.expect : entry.item.observed;
  return { kind: entry.kind, anchor: entry.anchor, key: entry.key, title: title || entry.key, status: entry.item.status, tone: entry.tone, entry };
}

/** Every occurrence that the requirement names and that covers it. A repeated ID keeps each occurrence. */
function observationSteps(req, targets, observations, place) {
  const steps = [];
  for (const key of new Set(req.observations)) {
    const named = observations.filter(entry => entry.key === key);
    if (!named.length) steps.push({ kind: "observation", key, missing: true });
    const covering = named.filter(entry => entry.item.covers.some(id => targets.has(id)));
    // Coverage that names an ID without matching covers still shows each occurrence.
    const bound = covering.length ? covering : named;
    for (const entry of bound) steps.push(place(entry));
  }
  return steps;
}

/** Records that no requirement names. An observation of a recorded check supports that check; it proves no requirement. */
function unlinked(checks, observations, placed) {
  const loose = [];
  for (const entry of checks.values()) {
    if (!placed.has(entry)) loose.push(standalone(entry));
  }
  for (const entry of observations) {
    if (placed.has(entry)) continue;
    const owner = checks.get(entry.item.check);
    if (owner) owner.observations.push(entry);
    else loose.push(standalone(entry));
  }
  return loose;
}

/**
 * The claims a reviewer decides on, failures first: plan requirements, then any check or observation that no
 * requirement names. A run without a plan has one claim per check and observation. A record that supports several
 * requirements shows its detail under the first one and a link under the others.
 */
export function claimsOf(options) {
  const { checks, observations } = entries(options.record);
  const behaviours = new Map((options.record.plan?.requirements ?? []).map(req => [req.id, req.behaviours ?? []]));
  const placed = new Set();
  const place = entry => {
    const shared = placed.has(entry);
    placed.add(entry);
    return { kind: entry.kind, key: entry.key, entry, shared };
  };
  const checkStep = key => checks.has(key) ? place(checks.get(key)) : { kind: "check", key, missing: true };
  const reqs = byTone(requirements(options).map((req, i) => ({ ...req, anchor: `proof-req-${i + 1}`, tone: tone(req.status) })));
  const claims = reqs.map(req => {
    const targets = new Set([req.id, ...(behaviours.get(req.id) ?? [])]);
    const steps = [...req.checks.map(checkStep), ...observationSteps(req, targets, observations, place)];
    return { kind: "requirement", anchor: req.anchor, key: req.id, title: req.expect, status: req.status, tone: req.tone,
      recorded: req.recorded, note: req.reason, steps };
  });
  return [...claims, ...byTone(unlinked(checks, observations, placed))];
}

/* ---------- What was observed ---------- */

const measured = metric => Number.isFinite(metric.baseline) && Number.isFinite(metric.candidate);

/** "13 → 11 rows". Adds digits when rounding would hide a difference. */
function change(metric) {
  let before = number.format(metric.baseline);
  let after = number.format(metric.candidate);
  if (before === after && metric.baseline !== metric.candidate) {
    before = exact.format(metric.baseline);
    after = exact.format(metric.candidate);
  }
  return metric.unit ? `${before} → ${after} ${metric.unit}` : `${before} → ${after}`;
}

/** A failed metric names its measured change and limit, not the comparison method. */
function measuredFailures(check) {
  const lines = [];
  for (const metric of check.comparison?.measurements ?? []) {
    if (metric.status !== "failed" || !measured(metric)) continue;
    const parts = [`${metric.name}: ${change(metric)}.`];
    if (Number.isFinite(metric.regressionPercent)) parts.push(`${share.format(metric.regressionPercent)}% worse.`);
    if (Number.isFinite(metric.maxRegressionPercent)) parts.push(`The limit is ${share.format(metric.maxRegressionPercent)}%.`);
    lines.push(parts.join(" "));
  }
  return lines;
}

/** The check's own reason and failed measurements. */
function checkLines(check) {
  const lines = measuredFailures(check);
  const method = lines.length > 0 && check.reason === check.comparison?.reason;
  if (check.reason && !method) lines.unshift(check.reason);
  return lines;
}

/** What explains a record that did not pass. A failed observation explains a check better than its exit code. */
function problemLines(entry) {
  if (entry.kind === "observation") return [entry.item.observed];
  const lines = checkLines(entry.item);
  for (const observation of entry.observations) {
    if (observation.tone !== "ok") lines.push(observation.item.observed);
  }
  if (!lines.length && entry.item.exitCode) lines.push(`The command exited with code ${entry.item.exitCode}.`);
  return lines;
}

const kindIcon = kind => icon(kind === "check" ? "check" : "review");

const source = entry => entry.kind === "check" ? `<code>${escape(entry.key)}</code>`
  : escape([capital(entry.item.kind ?? "observation"), entry.item.producer && `by ${entry.item.producer}`].filter(Boolean).join(" "));

/** Observed results that explain a claim which is not verified, each with its source. */
function findings(claim) {
  // A standalone observation's text is already its title.
  if (claim.kind === "observation") return [];
  if (claim.entry) return problemLines(claim.entry).map(text => ({ kind: "check", tone: claim.tone, by: source(claim.entry), text }));
  const found = [];
  for (const step of claim.steps) {
    if (step.missing) found.push({ kind: step.kind, tone: "open", by: `<code>${escape(step.key)}</code>`, text: "No record in this run." });
    else if (step.entry.tone !== "ok") {
      for (const text of problemLines(step.entry)) found.push({ kind: step.kind, tone: step.entry.tone, by: source(step.entry), text });
    }
  }
  if (claim.note) found.push({ kind: "note", tone: claim.tone, text: claim.note });
  return found;
}

function findingList(found) {
  if (!found.length) return "";
  const items = found.map(item => {
    const mark = item.kind === "note" ? icon(item.tone) : kindIcon(item.kind);
    const by = item.by ? `<span class="by">${item.by}</span>` : "";
    return `<li data-tone="${item.tone}">${mark}<p>${by}${escape(item.text)}</p></li>`;
  });
  return `<ul class="found">${items.join("")}</ul>`;
}

/* ---------- Detail ---------- */

function fields(rows) {
  const items = [];
  for (const [key, value] of rows) {
    if (value) items.push(`<dt>${key}</dt><dd>${value}</dd>`);
  }
  return items.length ? `<dl class="fields">${items.join("")}</dl>` : "";
}

/** Evidence paths. A long list shows the first file and folds the rest. */
function evidence(list) {
  const paths = [];
  for (const file of list) {
    const path = file?.path ?? file;
    if (path) paths.push(`<code>${escape(path)}</code>`);
  }
  if (paths.length <= inlineFiles) return paths.join(" ");
  const rest = paths.slice(1);
  return `${paths[0]}<details class="fold"><summary>${icon("chevron")}${plural(rest.length, "more file")}</summary><p>${rest.join(" ")}</p></details>`;
}

function receipt(check) {
  const { receipt: value } = check;
  if (value?.disposition === "reused") return `Reused from run ${value.run ?? "an earlier run"}`;
  if (value?.disposition === "executed") return "Fresh run";
  return "";
}

/** Why the check ran and whether it reused a receipt. Closed until the reviewer asks. */
function provenance(check) {
  const rows = [];
  if (check.receipt) rows.push(["Receipt", escape([receipt(check), check.receipt.reason].filter(Boolean).join(". "))]);
  if (check.reasons?.length) rows.push(["Selection", escape(check.reasons.join("; "))]);
  if (!rows.length) return "";
  const label = rows.map(([key]) => key.toLowerCase()).join(" and ");
  return `<details class="aside"><summary>${icon("chevron")}${capital(label)}</summary>${fields(rows)}</details>`;
}

/** Comparison results that Observed does not already show. */
function baseline(comparison, observed) {
  if (!comparison) return "";
  const lines = [];
  for (const metric of comparison.measurements) {
    if (metric.status === "failed" && measured(metric)) continue;
    const value = measured(metric) ? change(metric) : metric.reason ?? metric.status;
    lines.push(`${escape(metric.name)}: ${escape(value)}`);
  }
  if (!comparison.measurements.length && comparison.reason && !observed.includes(comparison.reason)) lines.push(escape(comparison.reason));
  return lines.length ? `<span data-tone="${tone(comparison.status)}" class="toned">${escape(comparison.status)}</span> · ${lines.join("<br>")}` : "";
}

function trialText({ passed, failed, inconclusive, total }) {
  return [`${passed} of ${total} passed`, failed && `${failed} failed`, inconclusive && `${inconclusive} inconclusive`].filter(Boolean).join(", ");
}

/** Observations that a check recorded without naming a requirement. Each opens to its evidence and ID. */
function supporting(observations) {
  if (!observations.length) return "";
  const rows = observations.map(({ anchor, item, tone: state }) => {
    const files = evidence(item.evidence ?? []);
    const where = files ? `<p class="sub">Evidence ${files}</p>` : "";
    return `<li id="${anchor}" data-tone="${state}"><details><summary>${statusIcon(item.status)}<span>${escape(item.observed)}</span></summary>
      ${where}<p class="sub">ID <code>${escape(item.id)}</code></p></details></li>`;
  });
  return `<ul class="support">${rows.join("")}</ul>`;
}

function checkFields(entry, claim) {
  const check = entry.item;
  // A passing check needs no explanation; its command and evidence follow.
  const observed = entry.tone === "ok" ? [] : checkLines(check);
  const expects = check.expect !== claim.title ? escape(check.expect) : "";
  // A single trial only repeats the status.
  const trials = check.trialSummary?.total > 1 ? escape(trialText(check.trialSummary)) : "";
  return fields([
    ["Expects", expects],
    ["Observed", observed.map(escape).join("<br>")],
    ["Command", `<code>${escape(check.command)}</code>`],
    ["Trials", trials],
    ["Baseline", baseline(check.comparison, observed)],
    ["Evidence", evidence([check.log, ...(check.artifacts ?? [])])],
    ["Observations", supporting(entry.observations)],
  ]) + provenance(check);
}

function observationFields(entry, claim) {
  const obs = entry.item;
  const observed = obs.observed !== claim.title ? escape(obs.observed) : "";
  const check = obs.check ? `<code>${escape(obs.check)}</code>` : "";
  return fields([
    ["Observed", observed],
    ["Check", check],
    ["Evidence", evidence(obs.evidence ?? [])],
    ["ID", `<code>${escape(obs.id)}</code>`],
  ]);
}

function meta(entry) {
  const { item } = entry;
  const parts = [`<span class="state">${escape(item.status)}</span>`];
  if (entry.kind === "check") {
    parts.push(duration(item.durationMs));
    if (item.exitCode != null) parts.push(`exit ${escape(item.exitCode)}`);
    // A fresh run is the default. A reused result is a material difference.
    if (item.receipt?.disposition === "reused") parts.push(escape(receipt(item)));
  }
  return parts.filter(Boolean).join(dot);
}

function stepItem(step, claim) {
  if (step.missing) {
    return `<li class="step" data-tone="open">${kindIcon(step.kind)}<p class="step-head"><code>${escape(step.key)}</code><span class="meta"><span class="state">No record in this run</span></span></p></li>`;
  }
  const { entry } = step;
  if (step.shared) {
    return `<li class="step shared" data-tone="${entry.tone}">${kindIcon(entry.kind)}<p class="step-head"><span class="name">${source(entry)}</span>
      <span class="meta"><span class="state">${escape(entry.item.status)}</span>${dot}<a href="#${entry.anchor}">Detail above</a></span></p></li>`;
  }
  const body = entry.kind === "check" ? checkFields(entry, claim) : observationFields(entry, claim);
  return `<li class="step" id="${entry.anchor}" data-tone="${entry.tone}">${kindIcon(entry.kind)}<p class="step-head"><span class="name">${source(entry)}</span><span class="meta">${meta(entry)}</span></p>${body}</li>`;
}

function claimBody(claim) {
  if (claim.entry) {
    const detail = claim.kind === "check" ? checkFields(claim.entry, claim) : observationFields(claim.entry, claim);
    const by = claim.kind === "check" ? "" : `${source(claim.entry)}${dot}`;
    return `<p class="meta">${by}${meta(claim.entry)}</p>${detail}`;
  }
  const note = claim.note ? `<p class="note" data-tone="${claim.tone}">${icon(claim.tone)}${escape(claim.note)}</p>` : "";
  const steps = claim.steps.map(step => stepItem(step, claim)).join("");
  return `${note}${steps ? `<ol class="trail">${steps}</ol>` : ""}`;
}

function claimTitle(claim) {
  const recorded = claim.recorded ? `<span class="recorded">Recorded: ${escape(claim.recorded)}</span>` : "";
  return `${statusIcon(claim.status)}<span class="claim-title">${escape(claim.title)}${recorded}</span>`;
}

/** One expandable claim: the expectation, then each record that proves it. Generated observation IDs stay in the detail. */
function claimItem(claim, open) {
  const key = claim.kind === "observation" ? "" : `<code class="key">${escape(claim.key)}</code>`;
  return `<li class="claim" id="${claim.anchor}" data-tone="${claim.tone}"><details${open ? " open" : ""}>
    <summary class="claim-head">${claimTitle(claim)}<span class="end">${key}${icon("chevron")}</span></summary><div class="claim-body">${claimBody(claim)}</div></details></li>`;
}

/** A claim without its detail or ID: the expectation and what was observed when it is not verified. */
export function claimSummary(claim) {
  const found = claim.tone === "ok" ? "" : findingList(findings(claim));
  return `<li class="claim" id="${claim.anchor}" data-tone="${claim.tone}"><div class="claim-head">${claimTitle(claim)}</div>${found}</li>`;
}

/** Claims by kind. With a plan, checks and observations that no requirement names form separate supplemental groups. */
export function claimGroups(claims) {
  const planned = claims.some(claim => claim.kind === "requirement");
  const groups = [];
  for (const kind of ["requirement", "check", "observation"]) {
    const members = claims.filter(claim => claim.kind === kind);
    if (!members.length) continue;
    const suffix = planned && kind !== "requirement" ? " without a requirement" : "";
    groups.push({ kind, claims: members, suffix, label: `${capital(kind)}s${suffix}` });
  }
  return groups;
}

/** Status totals in severity order, such as "1 failed" and "4 verified". */
function statusCounts(claims) {
  const counts = new Map();
  for (const claim of claims) counts.set(claim.status, (counts.get(claim.status) ?? 0) + 1);
  const sorted = [...counts].sort(([a], [b]) => rank[tone(a)] - rank[tone(b)]);
  return sorted.map(([status, count]) => `<span data-tone="${tone(status)}"><b>${count}</b> ${escape(status)}</span>`).join("");
}

const tallyLine = (label, claims) => `<p class="tally"><span>${escape(label)}</span>${statusCounts(claims)}</p>`;

/** The main group's totals, such as "6 requirements · 1 failed · 5 verified". A single claim needs no count. */
export function countLine(claims) {
  const [main] = claimGroups(claims);
  if (!main || main.claims.length < 2) return "";
  return tallyLine(plural(main.claims.length, main.kind), main.claims);
}

/** Every claim with full proof, one group per kind. Unsettled claims open, and a single claim opens so that a small report needs no click. */
export function ledger(claims) {
  const items = [];
  for (const [index, group] of claimGroups(claims).entries()) {
    if (index) items.push(`<li class="group">${tallyLine(group.label, group.claims)}</li>`);
    for (const claim of group.claims) {
      const open = claim.tone !== "ok" || claims.length === 1;
      items.push(claimItem(claim, open));
    }
  }
  return `<ol class="claims">${items.join("")}</ol>`;
}

export const proofStyles = `
.tally { display:flex; flex-wrap:wrap; align-items:baseline; gap:2px 14px; color:var(--muted); font-size:13px; line-height:20px; font-variant-numeric:tabular-nums }
.tally [data-tone] { color:var(--fg) } .tally b { color:var(--tone); font-weight:600 }
.claims > li { border-top:1px solid var(--border-muted) } .claims > li:first-child { border-top:0 }
.claims > .group { padding:8px 16px; background:var(--bg-muted); color:var(--muted); font-size:12px; line-height:18px; font-weight:600 }
.group .tally { font-size:inherit; line-height:inherit } .group .tally [data-tone] { font-weight:400 }
.claim { scroll-margin-top:12px }
.claim-head { display:grid; grid-template-columns:16px minmax(0,1fr) auto; gap:2px 10px; align-items:start; padding:11px 16px }
.claim-head > .ic { margin-top:2px }
.claim-head .end { display:flex; align-items:center; gap:10px; min-height:20px }
.claim-title { font-weight:500; text-wrap:pretty } .claim[data-tone=ok] .claim-title { font-weight:400 }
.key { padding:0; background:none; color:var(--muted); line-height:20px; white-space:nowrap }
.recorded { margin-left:8px; color:var(--muted); font-size:12px; font-weight:400 }
summary.claim-head:hover { background:var(--bg-muted) } summary.claim-head:focus-visible { outline-offset:-2px; border-radius:0 }
.claim:target { box-shadow:inset 3px 0 0 var(--accent) } .claim:target > .claim-head, .claim:target > details > .claim-head { background:var(--accent-bg) }
.claim-body { display:grid; gap:12px; padding:2px 16px 16px 42px }
.claim-body > .meta { display:flex; flex-wrap:wrap; align-items:center; gap:2px 6px; color:var(--muted); font-size:12px; line-height:18px }
.claim-body > .meta code { padding:0; background:none; color:var(--fg) }
.note { display:flex; gap:8px; align-items:flex-start; color:var(--tone); font-size:13px; line-height:20px } .note .ic { margin-top:2px }
.trail { position:relative; display:grid; gap:14px }
.trail::before { content:""; position:absolute; left:-18.75px; top:-10px; bottom:10px; border-left:1.5px solid var(--border-muted) }
.step { position:relative; display:grid; gap:4px; scroll-margin-top:12px }
.step > .ic { position:absolute; left:-26px; top:1px; color:var(--tone); background:var(--bg); box-shadow:0 0 0 3px var(--bg) }
.step-head { display:flex; flex-wrap:wrap; align-items:baseline; gap:2px 10px }
.step-head .name { font-weight:500 } .step-head code { padding:0; background:none; font-size:12.5px; color:var(--fg) }
.meta { display:inline-flex; flex-wrap:wrap; align-items:baseline; gap:0 6px; color:var(--muted); font-size:12px; line-height:18px; font-variant-numeric:tabular-nums }
.meta .state, .toned { color:var(--tone); font-weight:500 } .dot { color:var(--border) }
.step.shared .step-head .name { color:var(--muted); font-weight:400 }
.step:target { border-radius:6px; box-shadow:0 0 0 6px var(--accent-bg); background:var(--accent-bg) } .step:target > .ic { background:var(--accent-bg); box-shadow:0 0 0 3px var(--accent-bg) }
.fold > summary, .aside > summary { display:inline-flex; align-items:center; gap:4px; color:var(--muted); font-size:12px; line-height:18px; border-radius:4px }
.fold > summary:hover, .aside > summary:hover { color:var(--accent) } .fold .ic-chevron, .aside .ic-chevron { width:12px; height:12px }
.fold > p { margin-top:2px } .aside { margin-top:2px } .aside > .fields { margin-top:4px }
.support { display:grid; gap:2px }
.support summary { display:grid; grid-template-columns:14px minmax(0,1fr); gap:6px; align-items:start; border-radius:4px }
.support summary:hover > span { color:var(--accent) } .support summary .ic { width:14px; height:14px; margin-top:2px }
.support .sub { margin:2px 0 4px 20px; color:var(--muted) } .support .sub > code { padding:0; background:none; color:var(--fg) }
.support li:target { border-radius:4px; background:var(--accent-bg) }
.found { display:grid; gap:6px; padding:0 16px 13px 42px }
.found li { display:grid; grid-template-columns:16px minmax(0,1fr); gap:8px; align-items:start; font-size:13px; line-height:20px }
.found .ic { margin-top:2px; color:var(--tone) }
.found .by { margin-right:8px; color:var(--muted) } .found .by code { padding:0; background:none; color:var(--fg); font-size:12px }
@media (max-width:600px) {
  .claim-head { padding:11px 12px; gap:2px 8px } .claim-head .end { display:contents }
  .claim-head .key { grid-column:2; grid-row:2; line-height:18px } .claim-head .ic-chevron { grid-column:3; grid-row:1; margin-top:2px }
  .claim-body { padding:2px 12px 14px 36px } .found { padding:0 12px 12px 36px }
  .trail::before { left:-12.75px } .step > .ic { left:-20px }
}
`;
