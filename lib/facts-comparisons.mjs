import { isDeepStrictEqual as equal } from "node:util";
import { caseStatus, factAssertions, matchesAssertion } from "./facts-input.mjs";
import { passedSameObservation, statusOf } from "./model.mjs";

// Runner identity alone cannot identify the operation or its input.
function hasWorkload(context) {
  return Object.entries(context ?? {}).some(([key, value]) => key !== "runnerPlatform" && key !== "runnerArchitecture" &&
    value !== null && (typeof value !== "string" || value.trim().length > 0));
}

function trialPairs(check) {
  const indexed = items => new Map((items ?? []).map((item, i) => [item.index ?? i + 1, item]));
  const candidates = indexed(check.trials);
  const baseline = indexed(check.baseline);
  return [...new Set([...candidates.keys(), ...baseline.keys()])].map(trial => {
    const before = baseline.get(trial);
    const after = candidates.get(trial);
    const context = before?.context ?? check.context;
    const sameContext = hasWorkload(context) && equal(context, after?.context ?? check.context);
    return { check: check.name, trial, before, after, sameContext };
  });
}

function difference(before, after, sameContext) {
  if (!sameContext) return "The workload context changed or was not recorded.";
  if (!equal(before.input, after.input)) return "The input changed.";
  if (!equal(before.expected, after.expected)) return "The expected result changed.";
}

function caseRow(pair, before, after, reason) {
  const { check, trial } = pair;
  const { id, label, input, expected } = after ?? before;
  const row = { check, trial, id, label, input, expected, changed: null, status: "inconclusive", kind: "untested" };
  if (before && Object.hasOwn(before, "actual")) row.before = before.actual;
  if (after && Object.hasOwn(after, "actual")) row.after = after.actual;
  if (!Object.hasOwn(row, "after")) return { ...row, reason: reason ?? "No candidate result was recorded." };
  row.status = caseStatus(after);
  if (row.status === "failed") row.kind = "unexpected";
  if (!Object.hasOwn(row, "before")) {
    return { ...row, reason: reason ?? "No baseline result was recorded." };
  }
  row.changed = !equal(row.before, row.after);
  if (row.status === "failed") return row;
  if (!row.changed) row.kind = "preserved";
  else row.kind = pair.before.status === "failed" ? "fixed" : "changed";
  return row;
}

function compareCases(pair) {
  const prior = new Map((pair.before?.facts?.cases ?? []).map(item => [item.id, item]));
  const rows = [];
  for (const after of pair.after?.facts?.cases ?? []) {
    const before = prior.get(after.id);
    prior.delete(after.id);
    const reason = before && difference(before, after, pair.sameContext);
    if (reason) {
      rows.push(caseRow(pair, null, after, reason), caseRow(pair, before, null, reason));
    } else {
      rows.push(caseRow(pair, before, after));
    }
  }
  for (const before of prior.values()) rows.push(caseRow(pair, before, null));
  return rows;
}

// Align the longest common sequence so filtering either side restores the execution order.
function alignSteps({ before, after, sameContext }) {
  const left = before?.facts?.steps ?? [];
  const right = after?.facts?.steps ?? [];
  const matches = (a, b) => sameContext && a.id === b.id && a.action === b.action && a.request === b.request;
  const lengths = Array.from({ length: left.length + 1 }, () => new Uint32Array(right.length + 1));
  for (let i = left.length - 1; i >= 0; i--) {
    for (let j = right.length - 1; j >= 0; j--) {
      lengths[i][j] = matches(left[i], right[j]) ? 1 + lengths[i + 1][j + 1] : Math.max(lengths[i + 1][j], lengths[i][j + 1]);
    }
  }
  const steps = [];
  const reason = before && after && !sameContext ? "The workload context changed or was not recorded." : "No matching step was recorded.";
  let i = 0, j = 0;
  while (i < left.length || j < right.length) {
    const a = left[i], b = right[j];
    if (a && b && matches(a, b)) {
      steps.push({ id: a.id, before: a, after: b });
      i++;
      j++;
    } else if (!b || (a && lengths[i + 1][j] >= lengths[i][j + 1])) {
      steps.push({ id: a.id, before: a, reason });
      i++;
    } else {
      steps.push({ id: b.id, after: b, reason });
      j++;
    }
  }
  return steps;
}

function regressionCheck(check) {
  const mode = check.compare ?? check.comparison?.mode;
  if (mode) return mode === "regression";
  // Older records omitted the mode. A measurement comparison can also have no samples.
  return /^(Failure reproduced on the baseline|The expected assertion failure was not reproduced)/.test(check.comparison?.reason);
}

function correctedFailures(pair, observations) {
  const failures = factAssertions(pair.before.facts).filter(item => item.status === "failed");
  const candidate = factAssertions(pair.after.facts);
  if (!failures.every(failure => candidate.some(item => matchesAssertion(failure, item)))) return false;

  const baseline = pair.before.observations ?? [];
  const failed = baseline.filter(item => item.status === "failed");
  if (!failures.length && !failed.some(item => item.idSource !== "case")) return false;
  const results = pair.after.observations?.length ? pair.after.observations :
    observations.filter(item => item.check === pair.check && item.trial === pair.trial);
  return failed.every(item => passedSameObservation(item, baseline, results));
}

function regression(check, pairs, cases, observations) {
  const result = { check: check.name };
  if (check.baseline?.length) result.before = statusOf(check.baseline.map(item => item.status));
  if (check.trials?.length) result.after = statusOf(check.trials.map(item => item.status));
  const unknown = reason => ({ ...result, kind: "unconfirmed", reason });
  if (check.status === "failed" || result.after === "failed" || cases.some(item => item.status === "failed")) {
    return { ...result, kind: "failed", reason: "The candidate failed verification." };
  }
  if (!result.before || result.after !== "passed" || pairs.some(pair => !pair.before || !pair.after)) {
    return unknown("Both revisions need a result for each trial.");
  }
  if (pairs.some(pair => !pair.sameContext)) {
    return unknown("The workload context changed or was not recorded.");
  }
  if (result.before === "passed") return unknown("The baseline passed. It did not reproduce the failure.");
  if (check.status !== "passed" || result.before !== "failed" || (check.comparison && check.comparison.status !== "passed")) {
    return unknown("The comparison did not establish a usable failure and a passing candidate.");
  }
  for (const pair of pairs) {
    if (pair.before.status === "passed") continue;
    if (pair.before.status !== "failed" || !correctedFailures(pair, observations)) {
      return unknown("Each failed baseline case, step and assertion must pass on the candidate.");
    }
  }
  const fixed = cases.filter(item => item.kind === "fixed");
  if (fixed.length) result.cases = [...new Set(fixed.map(item => item.id))];
  return { ...result, kind: "fixed", reason: "The same assertion failed on the baseline and passed on the candidate." };
}

function measurementWarning(check, { name, unit, baseline, candidate, status, regressionPercent }) {
  const measured = Number.isFinite(baseline) && Number.isFinite(candidate);
  const lostRows = measured && (/^rows?$/i.test(unit) || /\brows?\b/i.test(name)) && candidate < baseline;
  if (status !== "failed" && !(regressionPercent > 0) && !lostRows) return;
  const change = measured ? `${baseline} → ${candidate} ${unit ?? ""}`.trim() : status;
  return `${check}: ${name}: ${change}.`;
}

function measurementWarnings(check, issues) {
  const comparisons = check.comparison?.measurements ?? [];
  for (const item of comparisons) {
    const warning = measurementWarning(check.name, item);
    if (warning) issues.add(warning);
  }
  // A failed candidate can stop the runner before it computes the median comparison.
  for (const { before, after, sameContext } of trialPairs(check)) {
    if (!before || !after || !sameContext) continue;
    for (const { name, unit, value } of after.measurements ?? []) {
      const matches = item => item.name === name && item.unit === unit;
      if (comparisons.some(item => matches(item) && Number.isFinite(item.baseline))) continue;
      const baseline = before.measurements?.find(matches)?.value;
      const warning = measurementWarning(check.name, { name, unit, baseline, candidate: value });
      if (warning) issues.add(warning);
    }
  }
}

// Look beyond the selected chart. An omitted output comparison can contradict the claim.
function warnings({ record, publication }, cases) {
  const issues = new Set();
  const failures = new Set();
  const reportedCases = new Set();
  for (const item of cases) {
    if (item.status !== "failed") continue;
    issues.add(`${item.check}: ${item.label} failed. Expected ${JSON.stringify(item.expected)}. Got ${JSON.stringify(item.after)}.`);
    reportedCases.add(`driver.${item.check}.${item.trial}.case.${item.id}`);
  }
  const observation = (item, check) => {
    if (item.status !== "failed" || (item.idSource === "case" && reportedCases.has(item.id))) return;
    const outcome = item.observed ?? item.actual ?? item.summary ?? item.reason ?? item.name;
    if (outcome) issues.add(`${check}: ${outcome}`);
    else failures.add(`Check ${check} failed.`);
  };
  for (const check of record.checks ?? []) {
    measurementWarnings(check, issues);
    if (check.status === "failed" || check.comparison?.status === "failed") failures.add(`Check ${check.name} failed.`);
    for (const trial of check.trials ?? []) {
      if (trial.status === "failed") failures.add(`Check ${check.name} failed.`);
      for (const item of [...(trial.observations ?? []), ...(trial.metrics ?? []), ...(trial.facts?.steps ?? []), ...(trial.facts?.signals ?? [])]) {
        observation(item, check.name);
      }
    }
  }
  for (const item of record.observations ?? []) observation(item, item.check ?? item.id);
  for (const stage of record.stages ?? []) {
    if (stage.status === "failed") failures.add(`${stage.name}: ${stage.reason ?? stage.status}`);
  }
  for (const item of [...(record.coverage ?? []), ...(publication?.assessment?.coverage ?? [])]) {
    if (item.status === "failed") failures.add(`Requirement ${item.id} failed.`);
  }
  for (const failure of failures) issues.add(failure);
  if (!issues.size && [record.status, publication?.status, publication?.assessment?.status].includes("failed")) issues.add("Verification failed.");
  return issues;
}

function metricContext(metric) {
  const context = { ...metric.context };
  delete context["Recorded metric comparison"];
  delete context["Recorded check comparison"];
  return context;
}

function metricTrials(record, check, metric) {
  const context = metricContext(metric);
  const pairs = trialPairs(check).filter(({ after }) => {
    if (!after) return false;
    if (after.measurements?.length && !after.measurements.some(item => item.name === metric.name && item.unit === metric.unit)) return false;
    return !metric.context || equal(context, { ...record.run?.context, ...check.context, ...after.context });
  });
  if (pairs.some(pair => !equal(pair.after.context, pairs[0].after.context))) return [];
  return pairs;
}

function matchingOutputs(pair) {
  const { before, after, sameContext } = pair;
  if (!sameContext || before?.status !== "passed" || after?.status !== "passed") return false;
  const baseline = factAssertions(before.facts);
  const candidate = factAssertions(after.facts);
  if (baseline.length !== candidate.length) return false;
  const unchanged = baseline.every(assertion => assertion.status === "passed" && candidate.some(result =>
    matchesAssertion(assertion, result) && equal(assertion.item.actual, result.item.actual)));
  if (!unchanged) return false;
  const prior = before.observations ?? [];
  const results = after.observations ?? [];
  const assertions = prior.filter(item => item.kind === "assertion");
  if (!baseline.length && !assertions.length) return false;
  return assertions.every(item => item.status === "passed" && item.observed &&
    passedSameObservation(item, prior, results) && results.find(result => result.id === item.id).observed === item.observed);
}

function checkConditions({ record, publication }, metric, conditions, workload, require, reasons) {
  const linkedChecks = new Set(conditions.flatMap(item => item.checks ?? []));
  const requirements = [...(metric.requires ?? []), ...conditions.flatMap(item => item.requirements ?? [])];
  for (const id of new Set(requirements)) {
    for (const coverage of [record.coverage ?? [], publication?.assessment?.coverage]) {
      if (!coverage) continue;
      const item = coverage.find(entry => entry.id === id);
      const status = item?.status === "verified" ? "passed" : item?.status;
      require(`Requirement ${id}`, status);
      for (const name of item?.checks ?? []) linkedChecks.add(name);
    }
  }
  let confirmedOutputs = linkedChecks.size > 0;
  for (const name of linkedChecks) {
    const check = record.checks?.find(item => item.name === name);
    require(`Check ${name}`, check?.status);
    if (!check) continue;
    const attempts = check.trials?.length ? check.trials : [check];
    for (const attempt of attempts) {
      require(`Check ${name}`, attempt.status);
      const context = { ...record.run?.context, ...check.context, ...attempt.context };
      if (!hasWorkload(context) || !equal(workload, context)) {
        reasons.add(`Check ${name} did not establish the same workload context.`);
      }
    }
    if (!check.trials?.length || !trialPairs(check).every(matchingOutputs)) confirmedOutputs = false;
  }
  return confirmedOutputs;
}

function outputSummary(rows) {
  if (rows.length < 2) return;
  let original = 0, returned = 0;
  for (const row of rows) {
    if (!Array.isArray(row?.before) || !Array.isArray(row.after) || !equal(row.before, row.expected)) return;
    original += row.before.length;
    returned += row.after.length;
    if (!row.changed) continue;
    // Each occurrence can match once, and only within its own input.
    const remaining = [...row.before];
    for (const item of row.after) {
      const index = remaining.findIndex(value => equal(value, item));
      if (index < 0) return;
      remaining.splice(index, 1);
    }
  }
  if (original === returned) {
    if (rows.some(row => row.changed)) return;
    if (!original) return `All ${rows.length} cases returned empty arrays on both revisions.`;
    if (original === 1) return `Both revisions returned the same single item across ${rows.length} cases.`;
    return `All ${original} items stayed in the same order across ${rows.length} cases.`;
  }
  const missing = original - returned;
  const loss = missing === 1 ? "1 item is missing." : `${missing} items are missing.`;
  return `The ${rows.length} cases returned ${returned} of the original ${original} ${original === 1 ? "item" : "items"}. ${loss}`;
}

function guardMetric(metric, options, cases, issues) {
  const { record, publication } = options;
  const owner = record.checks?.find(item => item.name === metric.check);
  const trials = owner ? metricTrials(record, owner, metric) : [];
  const conditions = trials.flatMap(({ after }) => after.facts?.conditions ?? []).filter(item => item.metric === metric.name);
  const links = new Set();
  const reasons = new Set(issues);
  const outcomes = [];
  const require = (label, status) => {
    links.add(label);
    outcomes.push(status);
    // The run-wide warnings already include failures and the observed case values.
    if (status !== "passed" && status !== "failed") reasons.add(`${label}: ${status ?? "not recorded"}.`);
  };
  const workload = { ...record.run?.context, ...owner?.context, ...trials[0]?.after.context, ...metricContext(metric) };
  const confirmedOutputs = checkConditions(options, metric, conditions, workload, require, reasons);
  const caseIds = new Set(conditions.flatMap(item => item.cases ?? []));
  const comparing = Number.isFinite(metric.before);
  const rows = [];
  for (const id of caseIds) {
    for (const { trial } of trials) {
      const row = cases.find(item => item.check === metric.check && item.trial === trial && item.id === id);
      rows.push(row);
      const incomplete = comparing && row?.status === "passed" && row.changed !== false;
      const status = incomplete ? "inconclusive" : row?.status;
      require(`Case ${id}`, status);
    }
  }
  if (!links.size) reasons.add("No correctness condition was declared for this measurement.");
  else if (comparing && !caseIds.size && !confirmedOutputs) reasons.add("The checks did not confirm matching outputs on both revisions.");
  const checkStatuses = [owner?.status, ...trials.map(pair => pair.after.status)];
  if (checkStatuses.some(status => status !== "passed" && status !== "failed")) reasons.add("The measurement check did not pass.");
  if (!hasWorkload(workload) || (owner?.trials?.length && !trials.length) || trials.some(pair => pair.before && !pair.sameContext)) {
    reasons.add("The measurement has no matching workload context.");
  }
  if (owner?.baseline?.length && trials.some(pair => pair.before?.status !== "passed")) {
    reasons.add("A matching baseline trial is missing or did not pass.");
  }
  if (publication?.sourceMatches === false || publication?.assessment?.problems?.length ||
      [record.status, publication?.status, publication?.assessment?.status].includes("inconclusive")) {
    reasons.add("The current assessment does not confirm the recorded evidence.");
  }
  if (reasons.size) outcomes.push("inconclusive");
  const guard = { status: statusOf(outcomes), reasons: [...reasons], links: [...links] };
  if (trials.length === 1 && (guard.status === "passed" || rows.some(row => row?.changed))) {
    const summary = outputSummary(rows);
    if (summary) guard.summary = summary;
  }
  return guard;
}

export function compareEvidence(options) {
  const { record, brief, metrics = [] } = options;
  const result = { cases: [], journeys: [], mutations: [], signals: [], events: [], metrics: [], regressions: [], reliability: [] };
  for (const check of record.checks ?? []) {
    const pairs = trialPairs(check);
    const cases = pairs.flatMap(compareCases);
    const events = new Set();
    result.cases.push(...cases);
    for (const pair of pairs) {
      const where = { check: check.name, trial: pair.trial };
      const steps = alignSteps(pair);
      if (steps.length) result.journeys.push({ ...where, steps });
      const facts = pair.after?.facts;
      for (const item of facts?.mutations ?? []) result.mutations.push({ ...item, ...where });
      for (const item of facts?.signals ?? []) result.signals.push({ ...item, ...where });
      for (const item of facts?.events ?? []) {
        const key = JSON.stringify([item.at, item.kind, item.summary, item.by, item.requirement]);
        if (events.has(key)) continue;
        events.add(key);
        result.events.push({ ...item, source: "driver", check: check.name });
      }
    }
    if (regressionCheck(check)) result.regressions.push(regression(check, pairs, cases, record.observations ?? []));
    const attempts = (check.trials ?? []).map(trial => trial.status);
    if (attempts.length > 1 || check.trialSummary?.total > 1) {
      const intermittent = attempts.includes("failed") && attempts.includes("passed");
      result.reliability.push({ check: check.name, attempts, intermittent });
    }
  }
  for (const item of brief?.milestones ?? []) result.events.push({ ...item, source: "author" });
  result.events.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  if (metrics.length) {
    const issues = warnings(options, result.cases);
    result.metrics = metrics.map(metric => ({ ...metric, guard: guardMetric(metric, options, result.cases, issues) }));
  }
  return result;
}
