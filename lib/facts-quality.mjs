// Review evidence for Groundwork Facts: proof of a fix, faults the tests detect, edited verification rules, repeated
// attempts and reproducibility. Script-free; the host Facts page supplies the shared tokens and base styles.
import { duration, escape, icon, plural, short, tone } from "./facts-ui.mjs";

const dot = '<span class="fq-dot">·</span>';
const codes = items => items.map(item => `<code>${escape(item)}</code>`).join(", ");
const count = (results, status) => results.filter(result => result.status === status).length;
const when = iso => String(iso).replace("T", " ").replace(/\.\d+/, "").replace(/Z$/, " UTC");
// One column per test fits a 390 px screen up to this many tests. Larger sets show totals for each fault.
const matrixColumns = 10;
// Verification edits after this many fold behind one disclosure.
const visibleRules = 6;

const section = (id, title, body) => `<section class="fq-sec" aria-labelledby="${id}"><h2 id="${id}">${title}</h2>${body}</section>`;
const intro = text => `<p class="fq-intro">${text}</p>`;

/* ---------- Symbols ---------- */

// 16 × 16 strokes inside a tinted cell. Each result has its own shape as well as its own colour.
const shapes = {
  check: '<path d="m4.5 8.2 2.2 2.2 4.8-5"/>',
  cross: '<path d="m5 5 6 6m0-6-6 6"/>',
  dash: '<path d="M4.5 8h7"/>',
  bang: '<path d="M8 4.25v4.5"/><circle cx="8" cy="11.4" r=".95" class="fill"/>',
  ring: '<circle cx="8" cy="8" r="3.5" stroke-dasharray="1.8 1.8"/>',
  blank: "",
};

const glyph = shape => `<svg class="ic" viewBox="0 0 16 16" aria-hidden="true">${shapes[shape]}</svg>`;
const cell = (shape, attributes) => `<span class="fq-cell" ${attributes}>${glyph(shape)}</span>`;

/* ---------- Fault detection ---------- */

// One test's result with one fault applied.
const dispositions = {
  detected: { shape: "check", label: "Detected the fault" },
  missed: { shape: "cross", label: "Passed with the fault" },
  uncovered: { shape: "dash", label: "Did not reach the changed code" },
  error: { shape: "bang", label: "Invalid run" },
  "not-run": { shape: "ring", label: "Did not run" },
};
const unrecorded = { shape: "blank", label: "No result recorded" };

// Each fault's result in review order. A note explains a result that is neither a detection nor a survival.
const outcomes = {
  survived: { label: "Survived", tally: "survived", tone: "bad" },
  incomplete: { label: "Incomplete", tally: "incomplete", tone: "open",
    note: "A test passed with this fault, but other tests did not give a valid result or did not run. The record does not show that the fault survives." },
  uncovered: { label: "Uncovered", tally: "uncovered", tone: "open", note: "No test reached the changed code." },
  invalid: { label: "Invalid run", tally: "invalid", tone: "open",
    note: "The run with this fault did not give a valid result. It is not evidence for or against the tests." },
  "not-run": { label: "Not run", tally: "not run", tone: "open", note: "No test ran with this fault." },
  equivalent: { label: "Possibly equivalent", tally: "possibly equivalent", tone: "open",
    note: "This fault may not change the behaviour, so no test can detect it. A reviewer must confirm this." },
  detected: { label: "Detected", tally: "detected", tone: "ok" },
};
const outcomeRank = Object.keys(outcomes);

/** Tests in the group that have an invalid run, did not run or have no result for this fault. */
function gaps({ results }, tests) {
  const recorded = new Set(results.map(result => result.test));
  return count(results, "error") + count(results, "not-run") + tests.filter(test => !recorded.has(test)).length;
}

/**
 * One detection outranks everything else. A survival or an equivalence claim needs a pass with the fault and a valid
 * result from every test in the group.
 */
export function outcomeOf(fault, tests) {
  const statuses = new Set(fault.results.map(result => result.status));
  if (statuses.has("detected")) return "detected";
  if (statuses.has("missed")) {
    if (gaps(fault, tests)) return "incomplete";
    return fault.equivalent ? "equivalent" : "survived";
  }
  if (statuses.has("error")) return "invalid";
  if (statuses.has("uncovered")) return "uncovered";
  return "not-run";
}

function resultLine(results, missing) {
  const detected = count(results, "detected");
  const missed = count(results, "missed");
  const parts = [];
  if (!detected && missed) parts.push(`${plural(missed, "test")} passed with this fault`);
  if ((detected || missed) && missing) parts.push(`${plural(missing, "test")} without a valid result`);
  return parts.join(dot);
}

function cells(columns, results) {
  const byTest = new Map(results.map(result => [result.test, result.status]));
  const items = columns.map((test, index) => {
    const status = byTest.get(test);
    const { shape, label } = dispositions[status] ?? unrecorded;
    return cell(shape, `data-d="${status ?? "none"}" data-col="${index + 1}" title="${escape(`${index + 1}. ${test}: ${label}`)}"`);
  });
  return `<span class="fq-cells" aria-hidden="true">${items.join("")}</span>`;
}

function totals(results) {
  const parts = [];
  for (const [status, { shape, label }] of Object.entries(dispositions)) {
    const total = count(results, status);
    if (total) parts.push(`<span class="fq-count" data-d="${status}" title="${label}: ${total}">${glyph(shape)}${total}</span>`);
  }
  return `<span class="fq-cells fq-totals" aria-hidden="true">${parts.join("")}</span>`;
}

/** What the reviewer must know about a fault that no test detected. */
function findings(fault, outcome) {
  if (outcome === "detected") return "";
  const { note, tone: state } = outcomes[outcome];
  const parts = note ? [`<p class="fq-note">${note}</p>`] : [];
  if (fault.missingCase) {
    parts.push(`<div class="fq-gap" data-tone="${state}"><p class="fq-gap-label">Missing case</p><p>${escape(fault.missingCase)}</p></div>`);
  } else if (outcome === "survived") {
    parts.push('<p class="fq-note">The record does not name a missing case.</p>');
  }
  return parts.join("");
}

/** A test name with its log and the failing assertion that detected the fault, such as "Expected 0. Received 495." */
function testItem({ test, evidence, diagnostic }, numbers) {
  const n = numbers.get(test);
  const log = evidence ? `<span class="fq-log">${icon("file")}<code>${escape(evidence)}</code></span>` : "";
  const failure = diagnostic ? `<pre class="fq-diag">${escape(diagnostic)}</pre>` : "";
  return `<li data-col="${n}"><span class="fq-n">${n}</span><code>${escape(test)}</code>${log}${failure}</li>`;
}

/** Tests grouped by result. With columns, the key names each test, so one shared result without detail needs no list. */
function testResults(results, { columns, numbers }) {
  const detail = results.some(result => result.evidence || result.diagnostic);
  const uniform = new Set(results.map(result => result.status)).size === 1 && !detail;
  if (columns && uniform) return "";
  const rows = [];
  for (const [status, { shape, label }] of Object.entries(dispositions)) {
    const members = results.filter(result => result.status === status);
    if (!members.length) continue;
    const tests = members.map(result => testItem(result, numbers)).join("");
    rows.push(`<dt>${cell(shape, `data-d="${status}"`)}${label}</dt><dd><ul class="fq-tests">${tests}</ul></dd>`);
  }
  return rows.length ? `<dl class="fields fq-results">${rows.join("")}</dl>` : "";
}

/** A named row with one cell per test. It opens to the result of each test and any surviving gap. */
function faultRow({ fault, outcome }, matrix) {
  const { label, tone: state } = outcomes[outcome];
  const { columns } = matrix;
  const detected = count(fault.results, "detected");
  const status = outcome === "detected" && detected ? `Detected by ${plural(detected, "test")}` : label;
  const meta = [`<code>${escape(fault.path)}</code>`, `<span class="fq-state">${status}</span>`, resultLine(fault.results, gaps(fault, matrix.tests))];
  let strip = totals(fault.results);
  if (columns) strip = cells(columns, fault.results);
  const body = `${findings(fault, outcome)}${testResults(fault.results, matrix)}<p class="fq-id">ID <code>${escape(fault.id)}</code></p>`;
  return `<li class="fq-fault" data-outcome="${outcome}" data-tone="${state}"><details${outcome === "survived" ? " open" : ""}>`
    + `<summary class="fq-row">${icon(state)}<span class="fq-title"><b>${escape(fault.title)}</b>`
    + `<span class="fq-meta">${meta.filter(Boolean).join(dot)}</span></span>${strip}${icon("chevron")}</summary>`
    + `<div class="fq-body">${body}</div></details></li>`;
}

/** The check, its fault totals by result and the column numbers. Totals are counts, not a score. */
function groupHead(group, rated, { id, columns }) {
  const tallies = new Map();
  for (const { outcome } of rated) tallies.set(outcome, (tallies.get(outcome) ?? 0) + 1);
  const parts = [`<span>${plural(rated.length, "fault")}</span>`];
  for (const [key, { tally, tone: state }] of Object.entries(outcomes)) {
    if (tallies.has(key)) parts.push(`<span data-tone="${state}"><b>${tallies.get(key)}</b> ${tally}</span>`);
  }
  const name = group.check ? `<code>${escape(group.check)}</code>` : "";
  const trial = group.showTrial ? `<span>Trial ${escape(group.trial)}</span>` : "";
  // Pointer shortcuts to the key's inputs. Keyboard users select in the key.
  const numbers = columns
    ? `<span class="fq-cells" aria-hidden="true">${columns.map((_, index) => `<label class="fq-cell fq-num" for="${id}-${index + 1}" data-col="${index + 1}">${index + 1}</label>`).join("")}</span>` : "";
  return `<div class="fq-row fq-top"><span></span><p class="fq-cap">${name}${trial}<span class="fq-tally">${parts.join("")}</span></p>${numbers}</div>`;
}

const pick = (id, value, text, checked = "") =>
  `<li><label class="fq-pick"><input type="radio" name="${id}" id="${id}-${value}" value="${value}"${checked}>${text}</label></li>`;

/** Radio inputs that select one test. The selection highlights its column and its entries in open rows. */
function testKey({ id, tests }) {
  const items = tests.map((test, index) => pick(id, index + 1, `<span class="fq-n">${index + 1}</span><code>${escape(test)}</code>`));
  const list = `<fieldset class="fq-testkey"><legend>Select a test</legend><ol>${pick(id, 0, "All tests", " checked")}${items.join("")}</ol></fieldset>`;
  if (tests.length <= matrixColumns) return list;
  return `<details class="fq-more-tests"><summary>${icon("chevron")}${plural(tests.length, "test")}</summary>${list}</details>`;
}

function keys(faults, matrix) {
  const present = new Set(faults.flatMap(fault => fault.results.map(result => result.status)));
  const legend = [];
  for (const [status, { shape, label }] of Object.entries(dispositions)) {
    if (present.has(status)) legend.push(`<li>${cell(shape, `data-d="${status}"`)}${label}</li>`);
  }
  const names = matrix.tests.length ? testKey(matrix) : "";
  if (!names && !legend.length) return "";
  return `<div class="fq-keys">${names}<ul class="fq-legend" aria-label="Symbols">${legend.join("")}</ul></div>`;
}

function faultGroup(group, index) {
  const { tests } = group;
  const matrix = { id: `fq-t${index}`, tests, columns: tests.length <= matrixColumns ? tests : null,
    numbers: new Map(tests.map((test, n) => [test, n + 1])) };
  const rated = group.faults.map(fault => ({ fault, outcome: outcomeOf(fault, tests) }))
    .sort((a, b) => outcomeRank.indexOf(a.outcome) - outcomeRank.indexOf(b.outcome));
  const rows = rated.map(item => faultRow(item, matrix)).join("");
  return `<div class="fq-box">${groupHead(group, rated, matrix)}<ol class="fq-faults">${rows}</ol>${keys(group.faults, matrix)}</div>`;
}

/** Faults by check and trial. A check shows its trial only when faults come from more than one trial. */
export function faultGroups(mutations) {
  const groups = new Map();
  for (const fault of mutations) {
    const key = JSON.stringify([fault.check ?? null, fault.trial ?? null]);
    if (!groups.has(key)) groups.set(key, { check: fault.check, trial: fault.trial, faults: [] });
    groups.get(key).faults.push(fault);
  }
  const trials = new Map();
  for (const { check } of groups.values()) trials.set(check, (trials.get(check) ?? 0) + 1);
  return [...groups.values()].map(group => {
    const tests = [...new Set(group.faults.flatMap(fault => fault.results.map(result => result.test)))];
    return { ...group, tests, showTrial: trials.get(group.check) > 1 };
  });
}

/** Highlight rules for each column number up to the largest test count. Static CSS cannot match equal values. */
function selectionStyles(count) {
  const rules = [];
  for (let n = 1; n <= count; n++) rules.push(`.fq-box:has(.fq-testkey [value="${n}"]:checked) [data-col="${n}"]`);
  return rules.length ? `<style>${rules.join(",")} { opacity:1; outline:1.5px solid var(--accent); outline-offset:1px }</style>` : "";
}

function faultSection(mutations) {
  if (!mutations.length) return "";
  const groups = faultGroups(mutations);
  const most = Math.max(...groups.map(group => group.tests.length));
  const boxes = groups.map(faultGroup).join("");
  const limit = `Each row is one fault in the changed code. The results apply only to these ${plural(mutations.length, "fault")}.`;
  return section("fq-h-faults", "Fault detection", `${intro(limit)}${boxes}${selectionStyles(most)}`);
}

/* ---------- Regression proof ---------- */

// In review order. A preserved check passed on both revisions, so it does not prove a fix.
const fixes = {
  failed: { label: "Failed", tone: "bad" },
  unconfirmed: { label: "Unconfirmed", tone: "open" },
  fixed: { label: "Fixed", tone: "ok" },
  preserved: { label: "Preserved", tone: "ok" },
};
const fixRank = Object.keys(fixes);

function revisionResult(label, status) {
  if (!status) return `${label} <span class="muted">no result</span>`;
  return `${label} <span class="fq-word" data-tone="${tone(status)}">${escape(status)}</span>`;
}

function flow({ before, after }) {
  if (!before && !after) return "";
  return `<span class="fq-flow">${revisionResult("Before", before)} → ${revisionResult("after", after)}</span>`;
}

function fixRow(item) {
  const { label, tone: state } = fixes[item.kind];
  const cases = item.cases?.length ? `<p class="fq-sub">Cases ${codes(item.cases)}</p>` : "";
  // A success with both results shown needs no sentence that repeats them.
  const shown = state === "ok" && item.before && item.after;
  const reason = item.reason && !shown ? `<p class="fq-text">${escape(item.reason)}</p>` : "";
  return `<li data-tone="${state}">${icon(state)}<div class="fq-main"><p class="fq-head"><span class="fq-state">${label}</span>`
    + `<code>${escape(item.check)}</code>${flow(item)}</p>${reason}${cases}</div></li>`;
}

function regressionSection(regressions) {
  if (!regressions.length) return "";
  const sorted = [...regressions].sort((a, b) => fixRank.indexOf(a.kind) - fixRank.indexOf(b.kind));
  const claims = sorted.filter(item => item.kind !== "preserved").map(fixRow);
  const preserved = sorted.filter(item => item.kind === "preserved").map(fixRow);
  if (preserved.length) preserved.unshift('<li class="fq-group">Preserved: passed before and after the change</li>');
  const rule = "A fix is confirmed only when the same assertion fails before the change and passes after it.";
  const unproven = sorted.some(item => fixes[item.kind].tone !== "ok");
  return section("fq-h-fix", "Regression proof", `${unproven ? intro(rule) : ""}<ul class="fq-box fq-list">${[...claims, ...preserved].join("")}</ul>`);
}

/* ---------- Verification changes ---------- */

const ruleKinds = { assertion: "Assertion", skip: "Skipped test", mock: "Mock", snapshot: "Snapshot", check: "Check definition",
  required: "Required check", budget: "Budget", plan: "Plan", invariant: "Invariant", configuration: "Configuration", test: "Test file" };

/** The old expectation stays visible next to the new one. A missing side shows as none. */
function oldNew({ before, after }) {
  if (before === undefined && after === undefined) return "";
  const side = (label, kind, text) => {
    let value = '<span class="none">None</span>';
    if (text !== undefined) value = `<pre>${escape(text)}</pre>`;
    return `<dt>${label}</dt><dd class="${kind}">${value}</dd>`;
  };
  return `<dl class="fq-oldnew">${side("Old", "old", before)}${side("New", "new", after)}</dl>`;
}

function ruleRow(item) {
  const review = item.certainty === "review";
  let mark = icon("file");
  let state = "none";
  let certainty = "Observed in the diff";
  if (review) {
    mark = icon("review");
    state = "open";
    certainty = "Needs review";
  }
  const kind = ruleKinds[item.kind] ?? item.kind;
  return `<li data-tone="${state}">${mark}<div class="fq-main"><p class="fq-head"><span class="fq-kind">${escape(kind)}</span>`
    + `<code>${escape(item.path)}</code><span class="fq-state">${certainty}</span></p><p class="fq-text">${escape(item.summary)}</p>${oldNew(item)}</div></li>`;
}

function ruleList(integrity) {
  const sorted = [...integrity.filter(item => item.certainty === "review"), ...integrity.filter(item => item.certainty !== "review")];
  const rest = sorted.slice(visibleRules);
  const more = rest.length
    ? `<li class="fq-more"><details><summary>${icon("chevron")}${plural(rest.length, "more edit")}</summary><ul class="fq-list">${rest.map(ruleRow).join("")}</ul></details></li>` : "";
  const caveat = "A pass under a changed rule does not prove the old requirement. The record does not identify who made these edits.";
  return `${intro(caveat)}<ul class="fq-box fq-list">${sorted.slice(0, visibleRules).map(ruleRow).join("")}${more}</ul>`;
}

function ruleSection(integrity, omitted) {
  if (!integrity.length && !omitted.length) return "";
  const rules = integrity.length ? ruleList(integrity) : "";
  const skipped = omitted.length ? intro(`Not selected for this run: ${codes(omitted)}. These checks gave no evidence.`) : "";
  return section("fq-h-rules", "Verification changes", `${rules}${skipped}`);
}

/* ---------- Reliability ---------- */

const attemptShapes = { passed: "check", failed: "cross", inconclusive: "ring" };

function attemptState(attempts, intermittent) {
  if (intermittent) return { label: "Intermittent", tone: "open" };
  if (attempts.includes("failed")) return { label: "Failed", tone: "bad" };
  return { label: "Inconclusive", tone: "open" };
}

/** Every attempt in order, so a failure before a pass stays visible. */
function attemptRow({ check, attempts, intermittent }) {
  const { label, tone: state } = attemptState(attempts, intermittent);
  const marks = attempts.map((status, index) =>
    cell(attemptShapes[status], `data-tone="${tone(status)}" role="img" title="Attempt ${index + 1}: ${status}"`));
  const counts = [];
  for (const status of ["passed", "failed", "inconclusive"]) {
    const total = attempts.filter(item => item === status).length;
    if (total) counts.push(`${total} ${status}`);
  }
  return `<li data-tone="${state}">${icon(state)}<div class="fq-main"><p class="fq-head"><span class="fq-state">${label}</span><code>${escape(check)}</code></p>`
    + `<p class="fq-attempts"><span class="fq-cells">${marks.join("")}</span><span>${plural(attempts.length, "attempt")}: ${counts.join(", ")}.</span></p></div></li>`;
}

/** Checks whose repeated attempts did not all pass. The proof ledger already counts attempts that all passed. */
function reliabilitySection(reliability) {
  const unsteady = reliability.filter(item => item.attempts.some(status => status !== "passed"))
    .sort((a, b) => Number(b.intermittent) - Number(a.intermittent));
  if (!unsteady.length) return "";
  const rule = "Each attempt ran the same check. A later pass does not remove an earlier failure.";
  return section("fq-h-attempts", "Reliability", `${intro(rule)}<ul class="fq-box fq-list">${unsteady.map(attemptRow).join("")}</ul>`);
}

/* ---------- Reproducibility ---------- */

function scalars(values) {
  const parts = [];
  for (const [key, value] of Object.entries(values ?? {})) {
    if (value !== null && typeof value === "object") continue;
    parts.push(`${escape(key)} <code>${escape(String(value))}</code>`);
  }
  return parts.join(dot);
}

/** The run context without the runner values that Environment already shows. */
function runContext({ context = {}, runner }) {
  if (!runner) return context;
  return Object.fromEntries(Object.entries(context).filter(([key]) => !/^runner(?:Platform|Architecture)$/.test(key)));
}

function sourceLine(source) {
  if (!source) return "Not recorded";
  const parts = [];
  if (source.revision) parts.push(`Commit <code title="${escape(source.revision)}">${escape(short(source.revision))}</code>`);
  parts.push(`fingerprint <code title="${escape(source.fingerprint)}">${escape(source.fingerprint.slice(0, 12))}</code>`);
  if (source.dirty) parts.push("uncommitted changes");
  return parts.join(dot);
}

function runLine(run) {
  const kind = run.kind === "pr" ? "PR run" : "Local run";
  const parts = [`<code>${escape(run.id)}</code>`, kind];
  if (run.startedAt) parts.push(`started ${escape(when(run.startedAt))}`);
  if (!run.finishedAt) parts.push("did not finish");
  else {
    const elapsed = duration(Date.parse(run.finishedAt) - Date.parse(run.startedAt));
    if (elapsed) parts.push(elapsed);
  }
  return parts.join(dot);
}

/** Values that a check or its trials recorded beyond the run context, such as a fixture or viewport. */
function extraContext(check, base) {
  const values = new Map();
  for (const context of [check.context, ...(check.trials ?? []).map(trial => trial.context)]) {
    for (const [key, value] of Object.entries(context ?? {})) {
      if (base[key] === value) continue;
      if (!values.has(key)) values.set(key, new Set());
      values.get(key).add(String(value));
    }
  }
  return values;
}

function checkContexts(checks, base) {
  const lines = [];
  for (const check of checks) {
    const values = extraContext(check, base);
    if (!values.size) continue;
    const pairs = [...values].map(([key, set]) => `${escape(key)} <code>${[...set].map(escape).join(", ")}</code>`);
    lines.push(`<code>${escape(check.name)}</code>: ${pairs.join(dot)}`);
  }
  return lines.join("<br>");
}

function reusedLine({ name, receipt }) {
  const from = receipt.run ? ` from run <code>${escape(receipt.run)}</code>` : "";
  const at = receipt.startedAt ? `, started ${escape(when(receipt.startedAt))}` : "";
  return `<code>${escape(name)}</code>${from}${at}`;
}

/** Counts by producer only. The record cannot show who wrote a check, so no label claims independence. */
function evidenceLine(checks, observations, agent) {
  const parts = [];
  if (checks.length) parts.push(`Project checks: ${checks.length}.`);
  if (observations.length > agent) parts.push(`Driver observations: ${observations.length - agent}.`);
  if (agent) parts.push(`Agent observations: ${agent}.`);
  return parts.join(" ");
}

/** A check executed in this run only when it or a trial recorded an exit code. Skipped or missing results did not. */
const executed = check => check.receipt?.disposition !== "reused"
  && (Number.isInteger(check.exitCode) || (check.trials ?? []).some(trial => Number.isInteger(trial.exitCode)));

/** Commits of the baseline trials that ran, such as the revision a regression check compared against. */
function baselineLine(checks) {
  const lines = [];
  for (const check of checks) {
    const shas = [...new Set((check.baseline ?? []).map(trial => trial.source?.revision).filter(Boolean))];
    if (shas.length) lines.push(`<code>${escape(check.name)}</code>: ${shas.map(sha => `<code title="${escape(sha)}">${escape(short(sha))}</code>`).join(", ")}`);
  }
  return lines.join("<br>");
}

/** What a reviewer sees while the record stays closed: only differences from a fully executed, committed run. */
function quietSummary(run, checks, ran, reused, agent) {
  const parts = [];
  if (reused.length) parts.push(plural(reused.length, "reused result"));
  const other = checks.length - ran.length - reused.length;
  if (other) parts.push(`${plural(other, "check")} without an execution record`);
  if (agent) parts.push(plural(agent, "agent observation"));
  if (run.source?.dirty) parts.push("Uncommitted changes");
  return parts.join(" · ");
}

/** Source, run, environment, fixture context and receipt provenance. Closed until the reviewer asks. */
function reproducibility(record) {
  const run = record?.run;
  if (!run) return "";
  const checks = record.checks ?? [];
  const observations = record.observations ?? [];
  const agent = observations.filter(item => item.producer === "agent").length;
  const reused = checks.filter(check => check.receipt?.disposition === "reused");
  const ran = checks.filter(executed);
  const rows = [
    ["Source", sourceLine(run.source)],
    ["Baseline", baselineLine(checks)],
    ["Run", runLine(run)],
    ["Environment", scalars(run.runner)],
    ["Context", scalars(runContext(run))],
    ["Check context", checkContexts(checks, run.context ?? {})],
    ["Ran in this run", codes(ran.map(check => check.name))],
    ["Reused", reused.map(reusedLine).join("<br>")],
    ["Evidence", evidenceLine(checks, observations, agent)],
  ];
  const fields = rows.filter(([, value]) => value).map(([key, value]) => `<dt>${key}</dt><dd>${value}</dd>`).join("");
  const meta = quietSummary(run, checks, ran, reused, agent);
  const quiet = meta ? `<span class="fq-quiet">${escape(meta)}</span>` : "";
  return `<section class="fq-sec" aria-labelledby="fq-h-repro"><details class="fq-repro"><summary><h2 id="fq-h-repro">${icon("chevron")}Reproducibility</h2>${quiet}</summary>`
    + `<dl class="fields">${fields}</dl></details></section>`;
}

const styles = `
.fq [data-tone=none] { --tone:var(--muted); --tone-bg:var(--bg-muted) }
.fq [data-d=detected] { --tone:var(--success); --tone-bg:var(--success-bg) }
.fq [data-d=missed] { --tone:var(--danger); --tone-bg:var(--danger-bg) }
.fq [data-d=error] { --tone:var(--attention); --tone-bg:var(--attention-bg) }
.fq [data-d=uncovered], .fq [data-d=not-run], .fq [data-d=none] { --tone:var(--muted); --tone-bg:var(--bg-muted) }
.fq-sec > h2 + *, .fq-intro + *, .fq-box + * { margin-top:10px }
.fq-intro { max-width:72ch; color:var(--muted); font-size:13px; line-height:20px }
.fq-box { border:1px solid var(--border); border-radius:10px; overflow:hidden }
.fq-dot { color:var(--border) }
.fq-state, .fq-word { color:var(--tone); font-weight:500 }
.fq-row { display:grid; grid-template-columns:16px minmax(0,1fr) auto 16px; gap:2px 12px; align-items:start; padding:10px 16px }
.fq-row > .ic { margin-top:2px } .fq-row > .ic-chevron { margin-top:3px }
.fq-top { align-items:center; padding:8px 16px; background:var(--bg-muted); border-bottom:1px solid var(--border-muted) }
.fq-cap { display:flex; flex-wrap:wrap; align-items:baseline; gap:2px 12px; color:var(--muted); font-size:12px; line-height:18px }
.fq-cap > code { padding:0; background:none; color:var(--fg); font-size:12.5px; font-weight:600 }
.fq-tally { display:inline-flex; flex-wrap:wrap; gap:0 12px; font-variant-numeric:tabular-nums } .fq-tally b { color:var(--tone); font-weight:600 }
.fq-cells { display:flex; gap:3px }
.fq-cell { display:grid; place-items:center; flex:none; width:22px; height:22px; border-radius:6px; background:var(--tone-bg); color:var(--tone) }
.fq-cell .ic { width:14px; height:14px; stroke-width:1.75 }
.fq-cell[data-d=not-run] { background:none; border:1px dashed var(--border) }
.fq-cell[data-d=none] { background:none; border:1px solid var(--border-muted) }
.fq-num { background:none; color:var(--muted); font:500 11px/22px var(--mono); font-variant-numeric:tabular-nums }
.fq-totals { gap:10px } .fq-count { display:inline-flex; align-items:center; gap:3px; color:var(--tone); font:500 12px/22px var(--mono) }
.fq-count .ic { width:14px; height:14px }
.fq-faults > li + li { border-top:1px solid var(--border-muted) }
.fq-fault > details > summary:hover { background:var(--bg-muted) }
.fq-fault > details > summary:focus-visible { outline-offset:-2px; border-radius:0 }
.fq-title { display:grid; gap:2px; min-width:0 } .fq-title > b { font-weight:500; text-wrap:pretty }
.fq-fault[data-tone=ok] .fq-title > b { font-weight:400 }
.fq-meta { display:flex; flex-wrap:wrap; align-items:baseline; gap:0 6px; color:var(--muted); font-size:12px; line-height:18px }
.fq-meta code, .fq-tests code, .fq-testkey code, .fq-id code, .fq-head code, .fq-sub code { padding:0; background:none; color:var(--fg) }
.fq-body { display:grid; gap:10px; padding:2px 16px 14px 44px }
.fq-note { max-width:72ch; color:var(--muted); font-size:13px; line-height:20px }
.fq-gap { max-width:72ch; padding:8px 12px; border-radius:8px; background:var(--tone-bg); font-size:13px; line-height:20px }
.fq-gap-label { color:var(--tone); font-size:12px; line-height:18px; font-weight:600 }
.fq-results dt { display:flex; align-items:center; gap:6px }
.fq-results .fq-cell, .fq-legend .fq-cell { width:18px; height:18px; border-radius:5px }
.fq-results .fq-cell .ic, .fq-legend .fq-cell .ic { width:12px; height:12px }
.fq-tests { display:grid; gap:2px } .fq-tests li { display:flex; flex-wrap:wrap; align-items:baseline; gap:2px 8px }
.fq-n { flex:none; min-width:14px; color:var(--muted); font:500 11px/18px var(--mono); text-align:right }
.fq-log { display:inline-flex; align-items:center; gap:4px; color:var(--muted) } .fq-log .ic { width:12px; height:12px }
.fq-diag { flex-basis:100%; margin:2px 0 4px 22px; padding:4px 8px; border-radius:6px; font-size:12px; line-height:18px }
.fq-id { color:var(--muted); font-size:12px; line-height:18px }
.fq-keys { display:grid; gap:8px; padding:10px 16px 12px 44px; border-top:1px solid var(--border-muted); color:var(--muted); font-size:12px; line-height:18px }
.fq-testkey { min-width:0; margin:0; padding:0; border:0 } .fq-testkey legend { padding:0 0 4px; font-weight:600 }
.fq-testkey ol { display:grid; grid-template-columns:repeat(auto-fill,minmax(220px,1fr)); gap:2px 16px }
.fq-pick { position:relative; display:flex; align-items:baseline; gap:8px; min-width:0; margin-left:-6px; padding:1px 6px; border-radius:6px; cursor:pointer }
.fq-pick input { position:absolute; width:1px; height:1px; margin:0; opacity:0 }
.fq-pick:hover { background:var(--bg-muted) } .fq-pick:has(:checked) { background:var(--accent-bg); color:var(--fg) }
.fq-pick:has(:focus-visible) { outline:2px solid var(--accent); outline-offset:0 }
.fq-num { cursor:pointer } .fq-num:hover { color:var(--accent) }
.fq-box:has(:where(.fq-testkey input:not([value="0"])):checked) :where(.fq-faults,.fq-top) [data-col] { opacity:.3 }
.fq-tests li { border-radius:4px }
.fq-more-tests > summary { display:inline-flex; align-items:center; gap:6px; cursor:pointer } .fq-more-tests > summary:hover { color:var(--accent) }
.fq-more-tests[open] > summary { margin-bottom:6px }
.fq-legend { display:flex; flex-wrap:wrap; gap:4px 16px } .fq-legend li { display:inline-flex; align-items:center; gap:6px }
.fq-list > li { display:grid; grid-template-columns:16px minmax(0,1fr); gap:10px; padding:11px 16px }
.fq-list > li + li { border-top:1px solid var(--border-muted) }
.fq-list > li > .ic { margin-top:2px; color:var(--tone) }
.fq-list > .fq-group { display:block; padding:8px 16px; background:var(--bg-muted); color:var(--muted); font-size:12px; line-height:18px; font-weight:600 }
.fq-list > .fq-more { display:block; padding:0 }
.fq-more summary { display:flex; align-items:center; gap:8px; padding:9px 16px; color:var(--muted); font-size:13px } .fq-more summary:hover { color:var(--accent) }
.fq-more .fq-list { border-top:1px solid var(--border-muted) }
.fq-main { display:grid; gap:4px; min-width:0 }
.fq-head { display:flex; flex-wrap:wrap; align-items:baseline; gap:2px 10px; font-size:13px; line-height:20px }
.fq-head code { font-size:12.5px } .fq-kind { font-weight:600 }
.fq-flow, .fq-sub, .fq-attempts { color:var(--muted); font-size:12px; line-height:18px }
.fq-text { max-width:72ch; font-size:13px; line-height:20px; text-wrap:pretty }
.fq-oldnew { display:grid; grid-template-columns:max-content minmax(0,1fr); gap:3px 10px; font-size:12px; line-height:18px }
.fq-oldnew dt { padding-top:2px; color:var(--muted) }
.fq-oldnew pre { padding:2px 8px; border-radius:6px; font-size:12px; line-height:18px }
.fq-oldnew .old pre { background:var(--danger-bg) } .fq-oldnew .new pre { background:var(--success-bg) }
.fq-oldnew .none { display:block; padding:2px 0; color:var(--muted) }
.fq-attempts { display:flex; flex-wrap:wrap; align-items:center; gap:4px 10px }
.fq-repro > summary { display:flex; flex-wrap:wrap; align-items:baseline; gap:2px 12px; border-radius:4px }
.fq-repro > summary > h2 { display:inline-flex; align-items:center; gap:6px } .fq-repro > summary:hover > h2 { color:var(--accent) }
.fq-quiet { color:var(--muted); font-size:12px; line-height:18px }
.fq-repro > .fields { margin-top:10px; padding:12px 16px; border:1px solid var(--border); border-radius:10px }
@media (max-width:600px) {
  .fq-row { grid-template-columns:16px minmax(0,1fr) 16px; gap:6px 10px; padding:10px 12px }
  .fq-row > .fq-cells { grid-column:2; grid-row:2 } .fq-row > .ic-chevron { grid-column:3; grid-row:1 }
  .fq-top { padding:8px 12px }
  .fq-body, .fq-keys { padding-left:38px; padding-right:12px }
  .fq-list > li, .fq-list > .fq-group, .fq-more summary { padding-left:12px; padding-right:12px }
  .fq-repro > .fields { padding:10px 12px }
}
`;

/**
 * Review evidence that the proof ledger does not show: proof of a fix, faults the tests detect, edited verification
 * rules, repeated attempts and reproducibility. Returns "" when none applies. The fragment carries its own styles.
 * `evidence` is the compared Facts evidence; `impact` supplies `integrity` edits and `omitted` check names.
 */
export function reviewProof({ record, evidence = {}, impact = {} } = {}) {
  const sections = [
    regressionSection(evidence.regressions ?? []),
    faultSection(evidence.mutations ?? []),
    ruleSection(impact.integrity ?? [], impact.omitted ?? []),
    reliabilitySection(evidence.reliability ?? []),
    reproducibility(record),
  ].join("");
  return sections ? `<div class="fq"><style>${styles}</style>${sections}</div>` : "";
}
