import { renderBehaviour, renderWalkthrough } from "./facts-behaviour.mjs";
import { renderMeasurements, renderTour, renderTrace } from "./facts-chapters.mjs";
import { compareEvidence } from "./facts-comparisons.mjs";
import { reviewChanges } from "./facts-history.mjs";
import { inspectImpact } from "./facts-impact.mjs";
import { renderImpact, renderRevision } from "./facts-impact-view.mjs";
import { claimGroups, claimSummary, claimsOf, countLine, ledger, proofStyles } from "./facts-proof.mjs";
import { faultGroups, outcomeOf, reviewProof } from "./facts-quality.mjs";
import { escape, fileList, https, icon, linkDisclosure, page, plural, short, tone } from "./facts-ui.mjs";

// More bound items than this move the proof to its own view.
const inlineProofLimit = 6;
// More passing claims than this fold behind one disclosure even when nothing is outstanding.
const visiblePassing = 8;
const plain = text => String(text ?? "").trim().replace(/[.!]+$/, "").toLowerCase();
const same = (a, b) => plain(a) === plain(b);
const capital = text => `${text[0].toUpperCase()}${text.slice(1)}`;
const code = value => `<code>${escape(value)}</code>`;
const unique = (items, key) => [...new Map(items.map(item => [key(item), item])).values()];
const textList = parts => parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : parts[0];

const verdicts = { ok: "Verification passed", bad: "Verification failed", open: "Verification inconclusive" };

/** Add the compared evidence, impact and history that the renderer derives, unless the caller already supplied them. */
function enrich(input) {
  const evidence = input.evidence ?? compareEvidence(input);
  const impact = input.impact ?? inspectImpact(input);
  const history = input.history === undefined ? reviewChanges(input) : input.history;
  return { ...input, evidence, impact, history, metrics: evidence.metrics };
}

/** Decide which views the actual evidence supports. Accepts the original render input or enriched options. */
export function factsPlan(input) {
  const { record, brief, files = [], metrics = [], trace = [], evidence, impact, history } = enrich(input);
  const proofSize = record.coverage.length + record.checks.length + record.observations.length;
  const reviewSize = evidence.regressions.length + evidence.reliability.length + impact.integrity.length;
  // One changed behaviour without consumers, specialist signals, overlapping PRs or scope changes needs no Impact view.
  const reach = impact.nodes.length > 1 || impact.outside.length > 0 || impact.peers.length > 0;
  const signals = evidence.signals.length + impact.signals.length;
  return {
    behaviour: evidence.cases.length > 0,
    // A mutation matrix is too wide to share the overview.
    separateProof: proofSize + reviewSize > inlineProofLimit || evidence.mutations.length > 0,
    impact: reach || signals > 0,
    tour: Boolean(brief?.chapters?.length) || files.length >= 3,
    trace: trace.length > 0 || evidence.events.length > 0,
    measurements: metrics.length > 0,
    visuals: Boolean(brief?.visuals?.length),
    walkthrough: evidence.journeys.length > 0,
    revision: history !== null,
  };
}

/**
 * A reviewed revision anchors the comparison. Without one, a published PR compares with its previous publication
 * and a local preview with the saved run that the author selected.
 */
function revisionLabel({ history, preview }) {
  if (history.reviewed) return "Since review";
  return preview ? "Changes since the previous run" : "Changes since publication";
}

/** Views in display order. Names stay stable for artifact slots and preview files; labels describe the comparison. */
function factsViews(options, plan, claims, quality) {
  const views = [
    ["Behaviour", plan.behaviour, () => renderBehaviour(options)],
    ["Test proof", plan.separateProof, () => proofPage(options, claims, quality)],
    ["Impact", plan.impact, () => renderImpact(options)],
    ["Code tour", plan.tour, () => renderTour(options)],
    ["Agent trace", plan.trace, () => renderTrace(options)],
    ["Measurements", plan.measurements, () => renderMeasurements(options)],
    // The delivery renders visual comparisons from the brief's retained images.
    ["Visual changes", plan.visuals, null],
    ["Execution walkthrough", plan.walkthrough, () => renderWalkthrough(options)],
    ["Since review", plan.revision, () => renderRevision(options)],
  ];
  return views.filter(([, shown]) => shown).map(([name, , render]) => {
    const label = name === "Since review" ? revisionLabel(options) : name;
    return { name, label, render };
  });
}

/* ---------- Verdict ---------- */

/** What the saved result covers: the tested source against the PR head, reused receipts and an unfinished run. */
function sourceNotes({ record, publication, headSha }) {
  const notes = [];
  const sha = value => `<code>${escape(short(value))}</code>`;
  const tested = publication?.testedSha ?? record.run.source?.revision;
  const head = headSha ?? publication?.headSha;
  const differs = tested && head && tested !== head;
  const matches = publication?.sourceMatches;
  if (matches === false && differs) {
    notes.push(["bad", `Source mismatch: tested commit ${sha(tested)} does not match PR head ${sha(head)}. This result applies only to the tested commit.`]);
  } else if (matches === false) notes.push(["bad", "Source mismatch: the tested source does not match the PR head. This result applies only to the tested source."]);
  else if (matches === true && !differs) notes.push(["ok", "The tested source matches the PR head."]);
  else if (matches === true && record.run.kind === "pr") notes.push(["ok", `Tested merge commit ${sha(tested)}. Its parents are PR head ${sha(head)} and the base branch.`]);
  else if (matches === true && record.run.source?.dirty) notes.push(["ok", `Tested commit ${sha(tested)} with local changes. Commit ${sha(head)} has the same content.`]);
  else if (matches === true) notes.push(["ok", `Tested commit ${sha(tested)}. Its source matches PR head ${sha(head)}.`]);
  else if (differs) notes.push(["open", `Tested commit ${sha(tested)}. The PR head is ${sha(head)}.`]);
  const reused = record.checks.filter(check => check.receipt?.disposition === "reused");
  if (reused.length) {
    const runs = new Set();
    for (const check of reused) {
      if (check.receipt.run) runs.add(check.receipt.run);
    }
    const from = runs.size === 1 ? ` from run <code>${escape([...runs][0])}</code>` : " from earlier runs";
    notes.push(["info", `${escape(plural(reused.length, "check"))} reused results${from}.`]);
  }
  const status = publication?.status ?? record.status;
  if (status !== record.status) notes.push(["info", `The saved run recorded ${escape(record.status)}. This is the current assessment.`]);
  if (!record.run.finishedAt) notes.push(["open", "The run did not finish."]);
  return notes;
}

function trust(notes) {
  const limits = [];
  const quiet = [];
  for (const [kind, html] of notes) {
    if (kind === "bad") limits.push(`<p class="limit" data-tone="bad">${icon("bad")}<span>${html}</span></p>`);
    else quiet.push(`<li data-tone="${kind}">${kind === "info" ? "" : icon(kind)}<span>${html}</span></li>`);
  }
  return `${limits.join("")}${quiet.length ? `<ul class="trust">${quiet.join("")}</ul>` : ""}`;
}

/** Gaps that no claim already explains, such as a failed stage or an unmapped path. */
function otherProblems({ record, publication, impact }, claims) {
  const known = new Set(["The selected run did not finish."]);
  // A failed checks stage without its own reason only repeats the failed checks.
  if (record.checks.some(check => tone(check.status) === "bad")) {
    for (const stage of record.stages ?? []) {
      if (/checks/i.test(stage.name) && stage.status === "failed" && !stage.reason) known.add(`${stage.name}: failed`);
    }
  }
  for (const claim of claims) {
    if (claim.kind === "requirement") known.add(`${claim.key}: ${claim.note || claim.status}`);
  }
  for (const item of record.coverage) known.add(`${item.id}: ${item.reason || item.status}`);
  // The assessment lists unmapped files with their paths.
  const unmapped = record.run.selection?.unmappedPaths ?? [];
  if (impact.unmapped.length && unmapped.length) known.add(`Unmapped changed paths: ${unmapped.join(", ")}`);
  // The reach rows already name each unchecked behaviour with its description.
  const uncovered = record.run.selection?.uncoveredBehaviours ?? [];
  const reached = new Set(reachedNodes(impact).map(node => node.id));
  if (uncovered.length && uncovered.every(id => reached.has(id))) known.add(`Behaviours without mapped checks: ${uncovered.join(", ")}`);
  return [...new Set([...(publication?.assessment?.problems ?? []), ...record.gaps])].filter(item => !known.has(item));
}

/* ---------- Assessment ---------- */

// Each finding is a row: a tone, an HTML title and source lines. Longer line lists fold after four.
const lineLimit = 5;
const severity = { bad: 0, open: 1, ok: 2 };
// Two decimals, or three significant digits when that shows more, as in the proof.
const number = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2, maximumSignificantDigits: 3, roundingPriority: "morePrecision" });
// The same words as the Measurements view.
const guardWords = { passed: "Same result", failed: "Result check failed", inconclusive: "Result not confirmed" };
const signalWords = { api: "API", dependency: "dependency", permission: "permission", data: "data", accessibility: "accessibility",
  reliability: "reliability", "cross-pr": "other PR", release: "release", integrity: "verification rule" };
// Rule changes that can let a weaker check pass. Notes about edited test files stay in the test proof.
const ruleKinds = new Set(["skip", "snapshot", "budget", "required", "mock", "invariant"]);

function line({ icon: mark, by, html = "" }, state) {
  const source = by ? `<span class="by">${by}</span>` : "";
  return `<li data-tone="${state}">${mark ? icon(mark) : "<span></span>"}<div>${source}${html}</div></li>`;
}

function row({ tone: state, title, lines = [] }) {
  const shown = lines.length > lineLimit ? lines.slice(0, lineLimit - 1) : lines;
  const items = shown.map(item => line(item, state));
  const rest = lines.slice(shown.length).map(item => line(item, state));
  if (rest.length) {
    items.push(line({ html: `<details class="fold"><summary>${icon("chevron")}${rest.length} more</summary><ul class="found">${rest.join("")}</ul></details>` }, state));
  }
  const found = items.length ? `<ul class="found">${items.join("")}</ul>` : "";
  return `<li class="claim" data-tone="${state}"><div class="claim-head">${icon(state)}<span class="claim-title">${title}</span></div>${found}</li>`;
}

function rowGroup(label, rows, kind = "claims") {
  if (!rows.length) return "";
  return `<ol class="${kind}"><li class="group">${escape(label)}</li>${rows.map(row).join("")}</ol>`;
}

const fileLine = path => ({ icon: "file", by: code(path) });

function names(values, limit = 3) {
  if (values.length <= limit + 1) return textList(values);
  return `${values.slice(0, limit).join(", ")} and ${values.length - limit} more`;
}

/** Guard reasons that only repeat a failure the verdict already lists. */
function restated({ record, publication }) {
  const known = new Set(["Verification failed."]);
  for (const check of record.checks) known.add(`Check ${check.name} failed.`);
  for (const item of [...record.coverage, ...(publication?.assessment?.coverage ?? [])]) known.add(`Requirement ${item.id} failed.`);
  return known;
}

function worse({ before, after, direction }) {
  if (!["lower", "higher"].includes(direction) || after === before) return false;
  return (after < before) === (direction === "higher");
}

/** A reason that names another check or observation belongs to that result, not to this measurement. */
function ownReason(metric, reason) {
  const owner = /^([^\s:]+): /.exec(reason)?.[1];
  if (!owner) return true;
  const linked = metric.guard.links.map(link => /^Check (.+)$/.exec(link)?.[1]).filter(Boolean);
  return owner === metric.check || linked.includes(owner);
}

function metricRow(metric, known, anchors, detail) {
  const { status, reasons, links, summary } = metric.guard;
  const values = [number.format(metric.after), metric.unit];
  if (Number.isFinite(metric.before)) values.unshift(`${number.format(metric.before)} →`);
  // The compact output summary is the strongest result. Without it, one or two reasons about this measurement are enough.
  const fresh = reasons.filter(reason => !known.has(reason));
  const concrete = fresh.filter(reason => ownReason(metric, reason)).slice(0, 2);
  let outcome = guardWords[status];
  if (status === "passed" && worse(metric)) outcome = "Worse with the same result";
  // A failed linked check alone does not show that the measured output changed.
  if (status === "failed" && summary) outcome = "Result changed";
  const title = `${escape(metric.label || metric.name)}: ${escape(values.filter(Boolean).join(" "))}. ${outcome}.`;
  const lines = summary ? [{ icon: status === "passed" ? "check" : "review", html: escape(summary) }]
    : concrete.map(reason => ({ icon: "review", html: escape(reason) }));
  if (!summary && fresh.length > concrete.length) lines.push({ icon: "link", html: detail });
  if (status !== "passed") return { tone: tone(status), title, lines };
  const evidence = links.map(link => anchors.has(link) ? `<a href="#${anchors.get(link)}">${escape(link)}</a>` : escape(link));
  if (!summary && evidence.length) lines.push({ icon: "link", by: "Result evidence", html: evidence.join(", ") });
  return { tone: "ok", title, lines };
}

/** A measured change counts only with the same result. A single value without a baseline is not a change. */
function addMetrics(found, metrics, known, anchors, preview) {
  const view = preview ? '<a href="Measurements.html">Measurements</a>' : "Measurements";
  const detail = `${view} shows all result check reasons.`;
  for (const metric of metrics) {
    const { status } = metric.guard;
    if (status !== "failed" && !Number.isFinite(metric.before)) continue;
    const item = metricRow(metric, known, anchors, detail);
    if (status === "failed") found.against.push(item);
    else if (status === "inconclusive") found.gaps.push(item);
    else if (worse(metric)) found.against.push({ ...item, tone: "open" });
    else found.confirmed.push(item);
  }
}

function addFixes(found, regressions) {
  for (const item of regressions) {
    const lines = [{ icon: "check", html: escape(item.reason) }];
    if (item.kind === "fixed") found.confirmed.push({ tone: "ok", title: `${code(item.check)} confirms the fix`, lines });
    else if (item.kind === "unconfirmed") found.gaps.push({ tone: "open", title: `${code(item.check)} does not confirm the fix`, lines });
  }
}

function faultLine(fault) {
  const parts = [fault.title];
  if (fault.missingCase) parts.push(`Missing case: ${fault.missingCase}`);
  return { icon: "file", by: code(fault.path), html: escape(parts.join(". ")) };
}

/** A fault that survived any trial weakens the pass. Incomplete, invalid and unrun faults stay in the test proof. */
function addFaults(found, mutations) {
  const rank = { survived: 0, uncovered: 1 };
  const score = outcome => rank[outcome] ?? 2;
  const worst = new Map();
  for (const { check, faults, tests } of faultGroups(mutations)) {
    for (const fault of faults) {
      const key = JSON.stringify([check, fault.id]);
      const outcome = outcomeOf(fault, tests);
      if (!worst.has(key) || score(outcome) < score(worst.get(key).outcome)) worst.set(key, { fault, outcome });
    }
  }
  const pick = outcome => [...worst.values()].filter(item => item.outcome === outcome).map(item => faultLine(item.fault));
  const survived = pick("survived");
  const unreached = pick("uncovered");
  if (survived.length) {
    found.against.push({ tone: "open", title: `Faults that the tests did not detect: ${survived.length} of ${worst.size}`, lines: survived });
  }
  if (unreached.length) {
    found.gaps.push({ tone: "open", title: `No test runs the code for ${plural(unreached.length, "fault")}`, lines: unreached });
  }
}

/** Failed specialist results are contrary evidence. Unchecked ones are one gap; the Impact view has the detail. */
function addSignals(found, { evidence, impact }) {
  const signals = unique([...evidence.signals, ...impact.signals], item => JSON.stringify([item.kind, item.subject, item.summary, item.status]));
  const counts = new Map();
  for (const item of signals) {
    if (item.status === "inconclusive") counts.set(item.kind, (counts.get(item.kind) ?? 0) + 1);
    if (item.status !== "failed") continue;
    const source = { icon: "review", by: escape(capital(signalWords[item.kind])), html: escape(item.subject) };
    found.against.push({ tone: "bad", title: escape(item.summary), lines: [source] });
  }
  if (!counts.size) return;
  const parts = [...counts].map(([kind, count]) => plural(count, `${signalWords[kind]} change`));
  found.gaps.push({ tone: "open", title: `No checked result for ${textList(parts)}` });
}

function addRules(found, integrity) {
  const flagged = integrity.filter(item => item.certainty === "review" || (!item.added && ruleKinds.has(item.kind)));
  if (!flagged.length) return;
  const lines = flagged.map(item => ({ icon: "file", by: code(item.path), html: escape(item.summary) }));
  found.against.push({ tone: "open", title: `${plural(flagged.length, "change")} to tests or verification rules`, lines });
}

function addAttempts(found, reliability) {
  const unsteady = reliability.filter(item => item.intermittent);
  if (!unsteady.length) return;
  const lines = unsteady.map(item => {
    const unsettled = item.attempts.filter(status => status !== "passed").length;
    return { icon: "check", by: code(item.check), html: `${unsettled} of ${item.attempts.length} attempts did not pass.` };
  });
  found.against.push({ tone: "open", title: "Repeated attempts gave different results", lines });
}

/** A passed case without its pair cannot show whether the behaviour changed. Failed cases are already failures. */
function addCases(found, cases) {
  const open = cases.filter(item => item.changed === null && item.status !== "failed");
  if (!open.length) return;
  const reasons = new Map();
  for (const item of open) {
    const key = JSON.stringify([item.check, item.reason]);
    if (!reasons.has(key)) reasons.set(key, { check: item.check, reason: item.reason, labels: new Set() });
    reasons.get(key).labels.add(item.label);
  }
  const count = new Set(open.map(item => JSON.stringify([item.check, item.id]))).size;
  const lines = [...reasons.values()].map(({ check, reason, labels }) => ({ icon: "check", by: code(check), html: `${escape(names([...labels]))}. ${escape(reason)}` }));
  found.gaps.push({ tone: "open", title: `No before and after comparison for ${plural(count, "case")}`, lines });
}

/** Unchecked behaviours that the reach rows name: every consumer and the first changed behaviour. */
function reachedNodes({ nodes }) {
  const unchecked = nodes.filter(node => !node.direct && node.status === "unverified");
  const direct = nodes.find(node => node.direct && node.status === "unverified");
  return direct ? [...unchecked, direct] : unchecked;
}

function addReach(found, impact) {
  const { nodes, unmapped, peers } = impact;
  // Requirements already show the changed behaviours. Consumers can break without a changed line.
  const unchecked = nodes.filter(node => !node.direct && node.status === "unverified");
  if (unchecked.length) {
    const lines = unchecked.map(node => ({ icon: "review", by: code(node.id), html: escape(node.description) }));
    found.gaps.push({ tone: "open", title: `No checked result for ${plural(unchecked.length, "dependent behaviour")}`, lines });
  }
  // One unchecked changed behaviour still needs a row, even when no Impact view exists.
  const direct = nodes.find(node => node.direct && node.status === "unverified");
  if (direct) {
    found.gaps.push({ tone: "open", title: "No checked result for a changed behaviour", lines: [{ icon: "review", by: code(direct.id), html: escape(direct.description) }] });
  }
  if (unmapped.length) found.gaps.push({ tone: "open", title: `No mapped check for ${plural(unmapped.length, "changed file")}`, lines: unmapped.map(fileLine) });
  if (!peers.length) return;
  const subject = peers.length === 1 ? "Another PR changes" : `${peers.length} other PRs change`;
  const lines = peers.map(peer => ({ icon: "commit", by: `#${escape(peer.number)}`, html: `${escape(peer.title)} · ${plural(peer.files.length, "shared file")}` }));
  found.gaps.push({ tone: "open", title: `${subject} the same files. This run did not test them together.`, lines });
}

function addHistory(found, options) {
  const { history } = options;
  if (!history) return;
  if (history.gap) found.gaps.push({ tone: "open", title: `${escape(revisionLabel(options))}: ${escape(history.gap)}` });
  const open = (history.feedback ?? []).filter(item => item.status === "open");
  if (open.length) found.gaps.push({ tone: "open", title: "Review feedback is still open", lines: open.map(item => ({ icon: "review", html: escape(item.summary) })) });
}

/**
 * Findings that the claims do not show: evidence against the result, changes confirmed with their result, and gaps.
 * Each names its source. Detail stays in the view that owns it.
 */
function assessment(options, claims) {
  const { evidence, impact } = options;
  const found = { against: [], confirmed: [], gaps: [] };
  const anchors = new Map(claims.map(claim => [`${capital(claim.kind)} ${claim.key}`, claim.anchor]));
  addMetrics(found, evidence.metrics, restated(options), anchors, options.preview);
  addFixes(found, evidence.regressions);
  addFaults(found, evidence.mutations);
  addSignals(found, options);
  addRules(found, impact.integrity);
  addAttempts(found, evidence.reliability);
  if (impact.outside.length) found.against.push({ tone: "open", title: "Changes outside the requested paths", lines: impact.outside.map(fileLine) });
  addCases(found, evidence.cases);
  addReach(found, impact);
  addHistory(found, options);
  found.against.sort((a, b) => severity[a.tone] - severity[b.tone]);
  return found;
}

// Longer author text folds so that the findings stay near the verdict.
const longText = 160;
const fold = (label, html) => `<details class="scope-more"><summary>${icon("chevron")}${escape(label)}</summary>${html}</details>`;

/** The plan goal when the lead shows something else, such as the author's summary. */
function planGoal({ brief, record, title }) {
  const goal = record.plan?.goal;
  if (!goal || !brief?.summary || same(goal, brief.summary) || same(goal, title || brief?.title)) return "";
  return goal;
}

/**
 * The author's reported request and limits, kept apart from the frozen plan goal. Neither repeats the lead or title.
 * When both a request and a plan goal exist, they fold as one so that the findings stay near the verdict.
 */
function request(options) {
  const { brief, title } = options;
  const intent = brief?.intent ?? {};
  const goal = planGoal(options);
  const repeats = text => same(text, brief?.summary) || same(text, title || brief?.title);
  const asked = intent.request && !repeats(intent.request) ? intent.request : "";
  const folded = Boolean(asked && goal);
  // Inside the combined fold, each row shows in full.
  const wrap = (label, html, long) => !folded && long ? fold(label, html) : html;
  const rows = [];
  if (asked) {
    const text = `<p>${escape(asked)}</p>`;
    rows.push(["Reported request", wrap("Show the request", text, asked.length > longText)]);
  }
  if (intent.constraints?.length) {
    const list = `<ul>${intent.constraints.map(item => `<li>${escape(item)}</li>`).join("")}</ul>`;
    rows.push(["Reported limits", wrap(plural(intent.constraints.length, "limit"), list, intent.constraints.length > 2)]);
  }
  if (intent.paths?.length) {
    const paths = `<p class="paths">${intent.paths.map(code).join(" ")}</p>`;
    rows.push(["Paths", wrap(plural(intent.paths.length, "path"), paths, intent.paths.length > 3)]);
  }
  if (goal) rows.push(["Plan goal", `<p>${escape(goal)}</p>`]);
  if (!rows.length) return "";
  const list = `<dl class="scope">${rows.map(([key, value]) => `<dt>${key}</dt><dd>${value}</dd>`).join("")}</dl>`;
  return folded ? `<div class="scope-fold">${fold("Request and plan", list)}</div>` : list;
}

function claimList(claims, label) {
  const head = label ? `<li class="group">${escape(label)}</li>` : "";
  return `<ol class="claims">${head}${claims.map(claimSummary).join("")}</ol>`;
}

/**
 * The overview beside a separate proof: unsettled claims, then gaps, then passing claims. Passing claims fold into one
 * disclosure per group when anything is outstanding or when they are many.
 */
function summary(claims, gaps, outstanding) {
  const lists = [];
  const folded = [];
  for (const [index, group] of claimGroups(claims).entries()) {
    const passing = group.claims.filter(claim => claim.tone === "ok");
    const fold = passing.length > 0 && (outstanding || passing.length > visiblePassing);
    const shown = fold ? group.claims.filter(claim => claim.tone !== "ok") : group.claims;
    const label = index ? group.label : "";
    if (shown.length) lists.push(claimList(shown, label));
    if (fold) {
      const count = `${plural(passing.length, `${passing[0].status} ${group.kind}`)}${group.suffix}`;
      folded.push(`<details class="more"><summary>${icon("chevron")}${escape(count)}</summary>${claimList(passing, "")}</details>`);
    }
  }
  return `${lists.join("")}${gaps}${folded.join("")}`;
}

function verdict(options, claims, inline) {
  const status = options.publication?.status ?? options.record.status;
  const state = tone(status);
  const found = assessment(options, claims);
  const gaps = [...otherProblems(options, claims).map(text => ({ tone: "open", title: escape(text) })), ...found.gaps];
  const outstanding = state !== "ok" || found.against.length > 0 || gaps.length > 0;
  const gapList = rowGroup("Other gaps", gaps, "claims gaps");
  let results = `<p class="empty">This run has no checks or observations.</p>${gapList}`;
  if (claims.length && inline) results = `${ledger(claims)}${gapList}`;
  else if (claims.length) results = summary(claims, gapList, outstanding);
  // Only failed results contradict the verdict. Weaker evidence, such as surviving faults or rule changes, needs review.
  const contrary = found.against.filter(item => item.tone === "bad");
  const flags = found.against.filter(item => item.tone !== "bad");
  const findings = `${rowGroup("Evidence against this result", contrary)}${rowGroup("Needs review", flags)}`;
  const body = `${request(options)}${findings}${rowGroup("Confirmed changes", found.confirmed)}${results}`;
  return `<section class="verdict" data-tone="${state}" aria-labelledby="verdict">
    <div class="verdict-head"><span class="badge">${icon(`badge-${state}`)}</span><div><h2 id="verdict">${verdicts[state]}</h2>${countLine(claims)}</div></div>
    ${trust(sourceNotes(options))}<div class="verdict-body">${body}</div></section>`;
}

/* ---------- Authored context and next steps ---------- */

function lead({ brief, record, title }) {
  const goal = brief?.summary ?? record.plan?.goal;
  return goal && !same(goal, title || brief?.title) ? `<p class="lead">${escape(goal)}</p>` : "";
}

function story({ brief }) {
  const list = items => `<ul>${items.map(item => `<li>${escape(item)}</li>`).join("")}</ul>`;
  const rows = [];
  if (brief?.why) rows.push(["Why", `<p>${escape(brief.why)}</p>`]);
  if (brief?.changes?.length) rows.push(["Changes", list(brief.changes)]);
  if (brief?.limitations?.length) rows.push(["Limitations", list(brief.limitations)]);
  if (!rows.length) return "";
  return `<section class="story" aria-labelledby="story"><h2 id="story">From the author</h2>
    <dl>${rows.map(([key, value]) => `<dt>${key}</dt><dd>${value}</dd>`).join("")}</dl></section>`;
}

const changedFiles = files => files.length
  ? `<section aria-labelledby="files"><h2 id="files">${escape(plural(files.length, "changed file"))}</h2>${fileList(files)}</section>` : "";

/** A local preview links its sibling files by slot name. GitHub lists hosted artifacts beside the report, so a hosted report repeats none. */
function localViews({ preview }, views) {
  if (!preview || !views.length) return "";
  const links = views.map(({ name, label }) => `<li><a href="${escape(encodeURI(`${name}.html`))}">${icon("file")}${escape(label)}</a></li>`);
  return `<nav class="views" aria-label="Other reports"><ul>${links.join("")}</ul></nav>`;
}

/** Copyable links to the CI run and its retained evidence. */
function records({ links = {} }) {
  const rows = [];
  for (const [slot, label] of [["run", "Run details"], ["evidence", "Retained evidence"]]) {
    const url = https(links[slot]);
    if (url) rows.push(`<li>${linkDisclosure(escape(label), url, `${label} link`)}</li>`);
  }
  return rows.length ? `<section class="next" aria-label="Records"><ul class="records">${rows.join("")}</ul></section>` : "";
}

const css = `${proofStyles}
.lead { margin-top:8px }
.views ul { display:flex; flex-wrap:wrap; gap:4px 20px; margin-top:12px; font-size:13px; line-height:20px }
.views a { display:inline-flex; align-items:center; gap:6px } .views .ic { color:var(--muted) }
.verdict { margin-top:22px; border:1px solid var(--border); border-radius:10px; overflow:hidden }
.verdict-head { display:flex; align-items:center; gap:14px; padding:16px 16px 14px }
.badge { display:grid; place-items:center; width:36px; height:36px; flex:none; border-radius:50%; background:var(--tone-solid); color:var(--on-solid) }
.badge .ic { width:20px; height:20px; stroke-width:2 }
.verdict h2 { font-size:17px; line-height:24px; letter-spacing:-.005em }
.limit { display:flex; gap:10px; align-items:flex-start; margin:0 16px 14px; padding:10px 12px; border:1px solid var(--tone); border-radius:8px; background:var(--tone-bg); font-size:13px; line-height:20px }
.limit .ic { margin-top:2px } .limit code { background:none; padding:0; font-weight:600 }
.trust { display:flex; flex-wrap:wrap; gap:4px 18px; padding:0 16px 14px 66px; margin-top:-6px; color:var(--muted); font-size:12px; line-height:18px }
.trust li { display:inline-flex; align-items:flex-start; gap:6px } .trust .ic { width:14px; height:14px; margin-top:2px }
.trust code { padding:0; background:none; color:var(--fg) }
.verdict-body { border-top:1px solid var(--border) } .verdict-body > * + * { border-top:1px solid var(--border-muted) }
.empty { padding:14px 16px; color:var(--muted) }
.gaps .claim-title { font-weight:400 } .claim-title code { font-size:12px }
.found .fold .found { padding:4px 0 0 }
.scope { display:grid; grid-template-columns:max-content minmax(0,1fr); gap:6px 16px; padding:12px 16px; font-size:13px; line-height:20px }
.scope dt { color:var(--muted) } .scope dd { min-width:0 } .scope dd > * { max-width:72ch }
.scope .paths { color:var(--muted); font-size:12px; line-height:18px } .scope .paths code { padding:0; background:none; color:var(--fg) }
.scope-more > summary { display:inline-flex; align-items:center; gap:6px; color:var(--muted) } .scope-more > summary:hover { color:var(--accent) }
.scope-more[open] > summary { margin-bottom:4px }
.scope-fold { padding:12px 16px; font-size:13px; line-height:20px } .scope-fold .scope { padding:8px 0 0 }
.more > summary { display:flex; align-items:center; gap:8px; padding:9px 16px; color:var(--muted); font-size:13px }
.more > summary:hover { color:var(--accent) } .more > .claims { border-top:1px solid var(--border-muted) }
.story dl { display:grid; grid-template-columns:120px minmax(0,1fr); margin-top:10px; border-top:1px solid var(--border-muted) }
.story dt, .story dd { padding:10px 0; border-bottom:1px solid var(--border-muted) } .story dt { color:var(--muted); font-size:13px }
.story dd > * { max-width:72ch } .story ul, .scope ul { display:grid; gap:4px } .story li, .scope li { position:relative; padding-left:14px }
.story li::before, .scope li::before { content:"–"; position:absolute; left:0; color:var(--muted) }
section > h2 + .filelist { margin-top:6px }
.next { padding-top:4px }
.records { display:flex; flex-wrap:wrap; gap:6px 24px; font-size:13px } .records li { flex:1 1 280px } .records summary { color:var(--accent) }
@media (max-width:600px) {
  .verdict-head { padding:14px 12px 12px; gap:12px } .badge { width:32px; height:32px } .verdict h2 { font-size:16px }
  .trust { padding:0 12px 12px } .limit { margin:0 12px 12px } .more > summary { padding:9px 12px }
  .scope { gap:4px 12px; padding:10px 12px } .scope-fold { padding:10px 12px }
  .story dl { grid-template-columns:minmax(0,1fr) } .story dt { padding-bottom:0; border:0 } .story dd { padding-top:2px }
}
`;

/** The proof stands alone, so it repeats a reassessment that changed a status or found source or evidence problems. */
function proofNote({ record, publication }, claims) {
  const status = publication?.status ?? record.status;
  const problems = publication?.assessment?.problems ?? [];
  const changed = status !== record.status;
  if (!changed && !problems.length && !claims.some(claim => claim.recorded)) return "";
  const lines = [];
  if (changed) lines.push(`Current status: <b>${escape(status)}</b>. Recorded status: ${escape(record.status)}.`);
  lines.push("Evidence paths name files from the recorded run.");
  if (problems.length) lines.push("The current assessment found these problems:");
  const list = problems.length ? `<ul>${problems.map(item => `<li>${escape(item)}</li>`).join("")}</ul>` : "";
  return `<div class="limit" data-tone="open">${icon("open")}<div><p>${lines.join(" ")}</p>${list}</div></div>`;
}

/** The test proof page: every claim with its records, then the review of test quality when it needs the space. */
function proofPage(options, claims, quality) {
  const body = claims.length ? `<div class="box">${ledger(claims)}</div>` : '<p class="muted">This run has no checks or observations.</p>';
  const content = `${proofNote(options, claims)}<section class="proof" aria-labelledby="proof"><div class="proof-head"><h2 id="proof">Proof</h2>${countLine(claims)}</div>${body}</section>${quality}`;
  return page(options, "Test proof", content, `${css}
.proof { margin-top:24px } .proof-head { display:flex; flex-wrap:wrap; align-items:baseline; gap:4px 16px; margin-bottom:10px }
.box { border:1px solid var(--border); border-radius:10px; overflow:hidden } .limit { margin:20px 0 0 }`);
}

/** Render the Facts overview and the views its evidence supports. */
export function renderFacts(input) {
  const options = enrich(input);
  const plan = factsPlan(options);
  const claims = claimsOf(options);
  // The test quality review appears once: beside a small inline proof, or in the separate proof.
  const quality = reviewProof(options);
  const views = factsViews(options, plan, claims, quality);
  const sections = [lead(options), localViews(options, views), verdict(options, claims, !plan.separateProof)];
  if (!plan.separateProof) sections.push(quality);
  sections.push(story(options));
  if (!plan.tour) sections.push(changedFiles(options.files ?? []));
  sections.push(records(options));

  const artifacts = [];
  for (const { name, label, render } of views) {
    if (render) artifacts.push({ name, label, type: "embedded_html", body: render() });
  }
  return { overview: page(options, "Facts", sections.filter(Boolean).join("\n"), css), artifacts };
}
