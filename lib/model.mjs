import { createHash } from "node:crypto";
import { readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { caseStatus, factAssertions, matchesAssertion, validateFacts } from "./facts-input.mjs";

export const statuses = ["passed", "failed", "inconclusive"];
export const object = value => value !== null && typeof value === "object" && !Array.isArray(value);
export const text = value => typeof value === "string" && value.trim().length > 0;
export const strings = value => Array.isArray(value) && value.every(text);

export function ensure(condition, message) {
  if (!condition) throw new Error(message);
}

export function safePath(value) {
  return text(value) && !isAbsolute(value) && !value.includes("\\") &&
    value.split("/").every(part => part && part !== "." && part !== "..");
}

export function readJSON(path) {
  try { return JSON.parse(readFileSync(path, "utf8")); }
  catch (error) { throw new Error(`Cannot read ${path}: ${error.message}`); }
}

export function writeJSON(path, value) {
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
}

export function within(root, path) {
  const base = realpathSync(root);
  const resolved = realpathSync(path);
  ensure(resolved === base || resolved.startsWith(`${base}${sep}`), `Path leaves its evidence directory: ${path}`);
  return resolved;
}

export function context(value = {}) {
  ensure(object(value) && Object.entries(value).every(([key, item]) => text(key) &&
    (item === null || typeof item === "string" || typeof item === "boolean" || (typeof item === "number" && Number.isFinite(item)))), "Context must contain named scalar values.");
  return { ...value };
}

export function validatePlan(value) {
  ensure(object(value) && Object.keys(value).every(key => ["goal", "requirements", "decisions"].includes(key)) && text(value.goal) &&
    Array.isArray(value.requirements) && value.requirements.length > 0, "A verification plan needs a goal and at least one requirement.");
  // Optional documentation references; these do not supply requirements or evidence.
  if (value.decisions !== undefined) ensure(strings(value.decisions) && value.decisions.every(path =>
    safePath(path) && /\.md$/i.test(path) && !/[:#?\u0000-\u001f\u007f]/.test(path)),
  "Plan decisions must be project-relative Markdown file paths without URLs, traversal, or anchors.");
  const ids = new Set();
  const requirements = value.requirements.map(item => {
    ensure(object(item) && Object.keys(item).every(key => ["id", "expect", "checks", "behaviours", "review"].includes(key)) &&
      text(item.id) && /^[a-zA-Z0-9][a-zA-Z0-9._:-]*$/.test(item.id) && text(item.expect) &&
      (item.checks === undefined || strings(item.checks)) && (item.behaviours === undefined || strings(item.behaviours)) &&
      (item.review === undefined || typeof item.review === "boolean"), "Invalid verification requirement; use id, expect, and optional checks/behaviours/review.");
    ensure(!ids.has(item.id), `Duplicate requirement: ${item.id}`);
    ids.add(item.id);
    return Object.freeze({ id: item.id, expect: item.expect,
      checks: Object.freeze([...(item.checks || [])]), behaviours: Object.freeze([...(item.behaviours || [])]),
      ...(item.review === undefined ? {} : { review: item.review }) });
  });
  return Object.freeze({ goal: value.goal, requirements: Object.freeze(requirements),
    ...(value.decisions === undefined ? {} : { decisions: Object.freeze([...value.decisions]) }) });
}

export function withInvariants(plan, config, ids) {
  if (!ids.length) return plan;
  const requirements = [...(plan?.requirements || [])];
  for (const id of ids) {
    const rule = config.invariants[id];
    const requirementId = `invariant:${id}`;
    ensure(!requirements.some(item => item.id === requirementId), `Requirement ID is reserved for the project invariant: ${requirementId}`);
    requirements.push({ id: requirementId, expect: rule.description, checks: rule.checks, behaviours: [id] });
  }
  return validatePlan({ goal: plan?.goal || "Preserve project invariants", requirements,
    ...(plan?.decisions === undefined ? {} : { decisions: plan.decisions }) });
}

function evidenceBytes(root, path, boundary) {
  ensure(safePath(path), `Invalid evidence path: ${path}`);
  const file = within(boundary, resolve(root, path));
  const metadata = statSync(file);
  ensure(metadata.isFile() && metadata.size > 0, `Evidence is missing or empty: ${path}`);
  return readFileSync(file);
}

function artifact(path, bytes) {
  return { path, sha256: createHash("sha256").update(bytes).digest("hex") };
}

export function capture(root, path, boundary = root) {
  return artifact(path, evidenceBytes(root, path, boundary));
}

export function inspectObservations(values, root, { prefix = "", producer = "driver", covers = [], forbidden = [], check = null, trial = null, boundary = root } = {}) {
  ensure(Array.isArray(values), "Observations must be an array.");
  const observations = [];
  const problems = [];
  for (const [index, value] of values.entries()) {
    ensure(object(value) && Object.keys(value).every(key => ["id", "covers", "status", "observed", "evidence", "kind"].includes(key)) &&
      (value.id === undefined || text(value.id)) && (value.covers === undefined || strings(value.covers)) &&
      statuses.includes(value.status) && text(value.observed) && strings(value.evidence) && value.evidence.every(safePath) &&
      (value.kind === undefined || ["assertion", "review", "measurement"].includes(value.kind)), "Invalid observation; supply status, observed, evidence, and optional id/covers/kind.");
    const evidence = [];
    let valid = value.evidence.length > 0;
    for (const item of value.evidence) {
      const path = prefix ? `${prefix}/${item}` : item;
      try {
        ensure(!forbidden.includes(path), "A report cannot serve as evidence for its own claims.");
        const file = within(boundary, resolve(root, path));
        const selfReference = forbidden.some(forbiddenPath => {
          try { return realpathSync(resolve(root, forbiddenPath)) === file; } catch { return false; }
        });
        ensure(!selfReference, "A report cannot serve as evidence for its own claims.");
        evidence.push(capture(root, path, boundary));
      } catch (error) {
        valid = false;
        problems.push(error.message);
      }
    }
    if (!valid && value.status !== "inconclusive" && !value.evidence.length) problems.push(`No evidence supplied for observation ${value.id || index + 1}.`);
    const idSource = value.id === undefined ? "position" : "driver";
    observations.push({ id: `${producer}.${check || "check"}.${trial || 1}.${value.id || index + 1}`,
      ...(producer === "driver" ? { idSource } : {}),
      covers: [...(value.covers || covers)], status: valid ? value.status : "inconclusive", observed: value.observed,
      kind: value.kind ?? (producer === "agent" ? "review" : "assertion"), producer, check, trial, evidence });
  }
  return { observations, problems };
}

function raster(bytes) {
  return bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) ||
    (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) || /^GIF8[79]a/.test(bytes.subarray(0, 6).toString()) ||
    (bytes.subarray(0, 4).toString() === "RIFF" && bytes.subarray(8, 12).toString() === "WEBP");
}

function caseValue(value) {
  const json = JSON.stringify(value);
  return json.length > 200 ? `${json.slice(0, 199)}…` : json;
}

function caseObservation(item) {
  const status = caseStatus(item);
  if (status === "inconclusive") return { status, observed: "Untested. The driver did not report an actual result." };
  const actual = `Actual: ${caseValue(item.actual)}`;
  const observed = status === "failed" ? `${actual}. Expected: ${caseValue(item.expected)}` : actual;
  return { status, observed };
}

function inspectFacts(value, root, result, { prefix = "", boundary = root, check, trial = 1 }) {
  const driver = realpathSync(resolve(root, result.path));
  const artifacts = new Map([[result.path, result]]);
  const facts = validateFacts(value, (item, kind) => {
    const name = prefix ? `${prefix}/${item}` : item;
    ensure(realpathSync(resolve(root, name)) !== driver, "A report cannot serve as its own screenshot or mutation log.");
    if (artifacts.has(name)) return name;
    const bytes = evidenceBytes(root, name, boundary);
    if (kind === "screenshot") ensure(raster(bytes), "A step screenshot must be a PNG, JPEG, GIF or WebP image.");
    artifacts.set(name, artifact(name, bytes));
    return name;
  });
  const observations = (facts.cases || []).filter(item => item.covers?.length).map(item => ({
    id: `driver.${check}.${trial}.case.${item.id}`, idSource: "case", covers: item.covers, ...caseObservation(item),
    kind: "assertion", producer: "driver", check, trial, evidence: [result],
  }));
  return { facts, result, artifacts: [...artifacts.values()], observations };
}

export function inspectDriver(path, root, options = {}) {
  const name = relative(root, path).split(sep).join("/");
  const bytes = evidenceBytes(root, name, options.boundary || root);
  const value = JSON.parse(bytes.toString("utf8"));
  ensure(object(value) && Object.keys(value).every(key => ["observations", "measurements", "context", "facts"].includes(key)), "Invalid driver result. Use observations, measurements, context or facts.");
  const result = inspectObservations(value.observations || [], root, options);
  const measurements = [];
  ensure(value.measurements === undefined || Array.isArray(value.measurements), "Measurements must be an array.");
  const names = new Set();
  for (const metric of value.measurements || []) {
    ensure(object(metric) && Object.keys(metric).every(key => ["name", "value", "unit"].includes(key)) &&
      text(metric.name) && Number.isFinite(metric.value) && text(metric.unit) && !names.has(metric.name), "Each measurement needs a unique name, finite value, and unit.");
    names.add(metric.name);
    measurements.push({ name: metric.name, value: metric.value, unit: metric.unit });
  }
  if (value.facts !== undefined) {
    const details = inspectFacts(value.facts, root, artifact(name, bytes), options);
    if (!result.observations.length && !measurements.length && !details.facts.cases?.length && !details.facts.steps?.length) {
      result.problems.push("A structured result needs an observation, measurement, case or step.");
    }
    return { ...details, observations: [...result.observations, ...details.observations], problems: result.problems,
      measurements, context: context(value.context) };
  }
  ensure(result.observations.length > 0 || measurements.length > 0, "A structured result needs an observation or measurement.");
  return { ...result, measurements, context: context(value.context) };
}

export function statusOf(values, problems = []) {
  if (values.includes("failed")) return "failed";
  if (!values.length || problems.length || values.some(status => status !== "passed")) return "inconclusive";
  return "passed";
}

export function measureBudgets(measurements, budgets) {
  const results = [];
  for (const [name, budget] of Object.entries(budgets)) {
    const metric = measurements.find(item => item.name === name);
    if (!metric || metric.unit !== budget.unit) {
      results.push({ name, status: "inconclusive", reason: `Missing ${name} measurement in ${budget.unit}.` });
      continue;
    }
    const failed = (budget.min !== undefined && metric.value < budget.min) || (budget.max !== undefined && metric.value > budget.max);
    results.push({ ...metric, min: budget.min, max: budget.max, direction: budget.direction,
      status: failed ? "failed" : "passed", reason: failed ? `${name} is outside its configured budget.` : null });
  }
  return results;
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function namedObservation(item) {
  if (!text(item.id)) return false;
  if (item.idSource) return item.idSource !== "position";
  // Older observations did not distinguish numeric IDs from generated positions.
  return !/^(?:driver\..+\.\d+\.)?\d+$/.test(item.id);
}

export function passedSameObservation(failure, before, after) {
  if (failure.kind !== "assertion" || !namedObservation(failure)) return false;
  const sameId = item => item.id === failure.id;
  const matches = after.filter(sameId);
  if (before.filter(sameId).length !== 1 || matches.length !== 1) return false;
  const match = matches[0];
  return namedObservation(match) && match.status === "passed" && match.kind === failure.kind &&
    match.idSource === failure.idSource && isDeepStrictEqual(match.covers, failure.covers) &&
    isDeepStrictEqual(match.expected, failure.expected) && isDeepStrictEqual(match.input, failure.input);
}

function regressionComparison(baseline, candidate) {
  const unknown = reason => ({ status: "inconclusive", reason, measurements: [] });
  const identified = [...baseline, ...candidate].some(trial => trial.facts?.cases?.length || trial.facts?.steps?.length ||
    trial.observations.some(item => item.kind === "assertion" && namedObservation(item)));
  const missing = "The expected assertion failure was not reproduced on the baseline.";
  if (!baseline.some(trial => trial.status === "failed")) return unknown(missing);
  for (const [index, before] of baseline.entries()) {
    if (before.status !== "failed") continue;
    const after = candidate[index];
    const failures = factAssertions(before.facts).filter(item => item.status === "failed");
    const observations = before.observations.filter(item => item.status === "failed");
    const failedAssertion = observations.some(item => item.kind === "assertion" && item.idSource !== "case");
    if (!after || before.assertionFailed === false || (!failures.length && !failedAssertion)) return unknown(missing);
    const assertions = factAssertions(after.facts);
    if (failures.some(failure => !assertions.some(item => matchesAssertion(failure, item)))) {
      return unknown("The candidate did not pass the same case or step that failed on the baseline.");
    }
    if (identified && observations.some(item => !passedSameObservation(item, before.observations, after.observations))) {
      return unknown("The candidate must pass each failed baseline assertion with the same ID and bindings.");
    }
  }
  const reason = identified ? "Failure reproduced on the baseline; the candidate passes." : "The baseline failed. The candidate passed.";
  return { status: "passed", reason, measurements: [] };
}

export function compareTrials(mode, baseline, candidate, budgets) {
  const results = [];
  const baseStatus = statusOf(baseline.map(item => item.status));
  const headStatus = statusOf(candidate.map(item => item.status));
  const uncertain = [...baseline, ...candidate].some(item => item.status === "inconclusive" || item.problems.length ||
    item.observations.some(observation => observation.status === "inconclusive") || item.metrics.some(metric => metric.status === "inconclusive") ||
    factAssertions(item.facts).some(assertion => assertion.status === "inconclusive") ||
    item.stages.some(stage => stage.phase !== "exercise" && stage.status !== "passed"));
  if (headStatus === "failed") return { status: "failed", reason: "The candidate failed verification.", measurements: results };
  if (uncertain || headStatus !== "passed" || baseStatus === "inconclusive") return { status: "inconclusive", reason: "Both revisions need a usable verification environment and retained evidence.", measurements: results };
  const contexts = [...baseline, ...candidate].map(item => JSON.stringify(Object.entries(item.context).sort(([a], [b]) => a.localeCompare(b))));
  if (new Set(contexts).size > 1) return { status: "inconclusive", reason: "Baseline and candidate workload context differs.", measurements: results };
  if (mode === "regression") return regressionComparison(baseline, candidate);
  if (baseStatus !== "passed") return { status: "inconclusive", reason: "The baseline must complete successfully for a measurement comparison.", measurements: results };
  for (const [name, budget] of Object.entries(budgets)) {
    if (budget.maxRegressionPercent === undefined) continue;
    const samples = trials => trials.map(trial => trial.measurements.find(item => item.name === name && item.unit === budget.unit)?.value);
    const before = samples(baseline);
    const after = samples(candidate);
    if (![...before, ...after].every(Number.isFinite)) {
      results.push({ name, status: "inconclusive", reason: "Both revisions must produce the configured measurement and unit." });
      continue;
    }
    const base = median(before);
    const head = median(after);
    if (base === 0 && head !== 0) {
      results.push({ name, status: "inconclusive", reason: "A relative comparison needs a non-zero baseline." });
      continue;
    }
    const change = base === 0 ? 0 : ((head - base) / Math.abs(base)) * 100 * (budget.direction === "higher" ? -1 : 1);
    results.push({ name, unit: budget.unit, baseline: base, candidate: head, baselineSamples: before, candidateSamples: after,
      aggregation: "median", direction: budget.direction ?? "lower", regressionPercent: change, maxRegressionPercent: budget.maxRegressionPercent,
      status: change > budget.maxRegressionPercent ? "failed" : "passed" });
  }
  return { status: statusOf(results.map(item => item.status)), reason: "Compare median measurements under the same declared workload.", measurements: results };
}

export function coverage(plan, checks, observations) {
  if (!plan) return [];
  return plan.requirements.map(requirement => {
    const targets = new Set([requirement.id, ...requirement.behaviours]);
    const linked = checks.filter(check => requirement.checks.includes(check.name) || (check.covers || []).some(id => targets.has(id)));
    const recorded = observations.filter(observation => observation.covers.some(id => targets.has(id)));
    const missing = requirement.checks.filter(name => !checks.some(check => check.name === name));
    const missingBehaviours = recorded.some(observation => observation.covers.includes(requirement.id)) ? []
      : requirement.behaviours.filter(id => !linked.some(check => (check.covers || []).includes(id)) && !recorded.some(observation => observation.covers.includes(id)));
    const missingReview = requirement.review && !recorded.some(observation => observation.covers.includes(requirement.id) &&
      observation.kind === "review" && observation.evidence.length > 0);
    const values = [...linked.map(check => check.status), ...recorded.map(observation => observation.status)];
    const evidence = [...new Set([...linked.flatMap(check => [check.log, ...check.artifacts.map(item => item.path)]), ...recorded.flatMap(observation => observation.evidence.map(item => item.path))])];
    const status = statusOf(values, [...missing, ...missingBehaviours, ...(missingReview ? ["review"] : [])]);
    return { id: requirement.id, expect: requirement.expect,
      status: status === "passed" ? "verified" : status === "failed" ? "failed" : "unverified",
      checks: linked.map(check => check.name), observations: recorded.map(observation => observation.id), evidence,
      reason: missing.length ? `Planned checks did not run: ${missing.join(", ")}` : missingBehaviours.length ? `Behaviours were not verified: ${missingBehaviours.join(", ")}` : missingReview ? "An evidence-backed review observation explicitly covering this requirement is required." : !values.length ? "No executed check or evidence-backed observation covers this requirement." : null };
  });
}

export function assess({ plan = null, checks = [], observations = [], problems = [], context: values = {} }) {
  const requirements = coverage(plan, checks, observations);
  const outcomes = [...checks.map(check => check.status), ...observations.map(observation => observation.status),
    ...requirements.map(item => item.status === "verified" ? "passed" : item.status === "failed" ? "failed" : "inconclusive")];
  return { plan, checks, observations, coverage: requirements, problems, context: context(values), status: statusOf(outcomes, problems) };
}

export function validateArtifact(value) {
  ensure(object(value) && safePath(value.path) && typeof value.sha256 === "string" && /^[a-f0-9]{64}$/.test(value.sha256), "Invalid saved evidence reference.");
}

export function trialDirectory(name, phase, index, repeat) {
  const prefix = phase === "baseline" ? `${name}/baseline` : name;
  return repeat > 1 ? `${prefix}/trial-${index}` : prefix;
}

function trialPrefix(check, trial) {
  return `${trialDirectory(check.name, trial.phase, trial.index, check.trialSummary?.total)}/artifacts`;
}

function validateTrialFacts(check, trial) {
  const prefix = trialPrefix(check, trial);
  validateArtifact(trial.result);
  ensure(Object.keys(trial.result).length === 2 && Array.isArray(trial.artifacts) && trial.result.path.startsWith(`${prefix}/`), "Invalid saved Facts result.");
  for (const item of trial.artifacts) validateArtifact(item);
  const retained = new Map(check.artifacts.map(item => [item.path, item.sha256]));
  const trialFiles = new Map(trial.artifacts.map(item => [item.path, item.sha256]));
  ensure(retained.get(trial.result.path) === trial.result.sha256 && trialFiles.get(trial.result.path) === trial.result.sha256,
    "The Facts result must match the retained driver result.");
  validateFacts(trial.facts, path => {
    ensure(path.startsWith(`${prefix}/`) && path !== trial.result.path && retained.has(path) && retained.get(path) === trialFiles.get(path),
      "Facts evidence must match a retained file in this trial.");
    return path;
  });
  const assertions = factAssertions(trial.facts);
  if (trial.status === "passed") {
    ensure(assertions.length || trial.observations?.length || trial.measurements?.length, "Facts metadata alone cannot establish a passing check.");
    ensure(assertions.every(item => item.status === "passed"), "A passing trial needs all cases and steps to pass.");
  }
}

function validIdSource(item) {
  return object(item) && (item.idSource === undefined || ["position", "case", "driver"].includes(item.idSource));
}

function validateTrials(check, trials, phase) {
  ensure(Array.isArray(trials), "Invalid saved trials.");
  for (const [index, trial] of trials.entries()) {
    ensure(object(trial) && statuses.includes(trial.status) && (trial.assertionFailed === undefined || typeof trial.assertionFailed === "boolean"),
      "Invalid saved trial results.");
    if (trial.source !== undefined) {
      const sha = trial.source?.revision;
      ensure(object(trial.source) && ((phase === "candidate" && sha === null) || (text(sha) && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(sha))),
        "Invalid saved trial revision.");
    }
    for (const metric of trial.metrics || []) {
      if (metric.direction !== undefined) ensure(["lower", "higher"].includes(metric.direction), "Invalid saved metric direction.");
    }
    if (trial.observations !== undefined) ensure(Array.isArray(trial.observations) && trial.observations.every(validIdSource), "Invalid saved trial observations.");
    if (trial.facts !== undefined || trial.result !== undefined) {
      ensure(trial.phase === phase && trial.index === index + 1, "Invalid Facts trial identity.");
      validateTrialFacts(check, trial);
    }
  }
}

export function validateCheck(value) {
  ensure(object(value) && text(value.name) && text(value.command) && text(value.expect) && statuses.includes(value.status) &&
    safePath(value.log) && (value.exitCode === null || Number.isInteger(value.exitCode)) && Number.isFinite(value.durationMs) && value.durationMs >= 0 &&
    Array.isArray(value.artifacts) && (value.covers === undefined || strings(value.covers)), "Invalid check in saved verification report.");
  for (const artifact of value.artifacts) validateArtifact(artifact);
  if (value.logHash !== undefined) ensure(typeof value.logHash === "string" && /^[a-f0-9]{64}$/.test(value.logHash), "Invalid saved log hash.");
  if (value.compare !== undefined) ensure(["regression", "measurement"].includes(value.compare), "Invalid saved comparison mode.");
  ensure(value.status !== "passed" || value.exitCode === 0, "A saved passing check must have exit code 0.");
  if (value.baseline !== undefined) validateTrials(value, value.baseline, "baseline");
  if (value.trials !== undefined) {
    validateTrials(value, value.trials, "candidate");
    ensure(value.status !== "passed" || (value.trials.length > 0 && value.trials.every(trial => trial.status === "passed")), "A passing check needs successful trials.");
  }
  if (value.trialSummary !== undefined) {
    const summary = value.trialSummary;
    ensure(object(summary) && [summary.total, summary.passed, summary.failed, summary.inconclusive].every(count => Number.isSafeInteger(count) && count >= 0) &&
      summary.total === summary.passed + summary.failed + summary.inconclusive, "Invalid trial summary.");
    ensure(value.status !== "passed" || (summary.total > 0 && summary.passed === summary.total), "A passing check needs all requested trials to pass.");
  }
  if (value.comparison !== undefined && value.comparison !== null) {
    const comparison = value.comparison;
    ensure(object(comparison) && statuses.includes(comparison.status) && text(comparison.reason) && Array.isArray(comparison.measurements), "Invalid saved comparison.");
    ensure(value.status !== "passed" || comparison.status === "passed", "An incomplete comparison cannot establish a passing check.");
    for (const metric of comparison.measurements) {
      ensure(object(metric) && text(metric.name) && statuses.includes(metric.status), "Invalid saved comparison measurement.");
      if (metric.direction !== undefined) ensure(["lower", "higher"].includes(metric.direction), "Invalid saved metric direction.");
      if (metric.baseline !== undefined) ensure(Number.isFinite(metric.baseline) && Number.isFinite(metric.candidate) && Number.isFinite(metric.regressionPercent) && text(metric.unit), "Invalid baseline or candidate measurement.");
    }
  }
}

export function validateAssessment(value) {
  ensure(object(value) && (value.plan === null || object(value.plan)) && Array.isArray(value.checks) && Array.isArray(value.observations) &&
    strings(value.problems) && statuses.includes(value.status), "Invalid saved verification result.");
  if (value.plan) validatePlan(value.plan);
  context(value.context);
  for (const check of value.checks) validateCheck(check);
  for (const observation of value.observations) {
    ensure(object(observation) && text(observation.id) && validIdSource(observation) && strings(observation.covers) && statuses.includes(observation.status) && text(observation.observed) &&
      ["assertion", "review", "measurement"].includes(observation.kind) && Array.isArray(observation.evidence), "Invalid saved observation.");
    for (const artifact of observation.evidence) validateArtifact(artifact);
    ensure(observation.status === "inconclusive" || observation.evidence.length > 0, "A verified observation needs evidence.");
  }
  return value;
}

// Recheck the trial boundary even if a replacement symlink points at identical bytes elsewhere in the run.
export function verifyFactEvidence(root, check, trial) {
  const prefix = trialPrefix(check, trial);
  const boundary = within(root, resolve(root, prefix));
  ensure(boundary === resolve(realpathSync(root), prefix), `The Facts evidence directory was replaced: ${prefix}`);
  const path = within(boundary, resolve(root, trial.result.path));
  const saved = validateFacts(readJSON(path).facts, name => {
    const file = within(boundary, resolve(boundary, name));
    ensure(file !== path, "A report cannot serve as its own screenshot or mutation log.");
    return `${prefix}/${name}`;
  });
  ensure(isDeepStrictEqual(saved, trial.facts), `Saved Facts differ from the retained result: ${trial.result.path}`);
}

export function refreshEvidence(root, checks, observations = []) {
  const problems = new Set();
  const cached = new Map();
  const available = artifact => {
    if (!cached.has(artifact.path)) {
      try { cached.set(artifact.path, capture(root, artifact.path)); } catch { cached.set(artifact.path, null); }
    }
    const actual = cached.get(artifact.path);
    const issue = !actual ? `Evidence is missing or empty: ${artifact.path}`
      : artifact.sha256 && artifact.sha256 !== actual.sha256 ? `evidence changed: ${artifact.path}` : null;
    if (issue) problems.add(issue);
    return !issue;
  };
  const invalidResults = new Set();
  const checked = checks.map(check => {
    const trials = [...(check.trials || []), ...(check.baseline || [])].filter(trial => trial.facts);
    if (!trials.length && !["passed", "failed"].includes(check.status)) return check;
    let valid = [{ path: check.log, sha256: check.logHash }, ...check.artifacts].map(available).every(Boolean);
    for (const trial of trials) {
      try { verifyFactEvidence(root, check, trial); }
      catch (error) {
        problems.add(error.message);
        valid = false;
        invalidResults.add(trial.result.path);
      }
    }
    return !valid && check.status === "passed" ? { ...check, status: "inconclusive" } : check;
  });
  const inspected = observations.map(observation => {
    const valid = observation.evidence.map(available).every(Boolean) && !observation.evidence.some(item => invalidResults.has(item.path));
    return !valid ? { ...observation, status: "inconclusive" } : observation;
  });
  return { checks: checked, observations: inspected, problems: [...problems] };
}

export const exitCode = status => status === "passed" ? 0 : status === "failed" ? 1 : 2;
