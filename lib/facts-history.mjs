import { safePath, text } from "./model.mjs";

const sorted = values => [...new Set(values)].sort();

function requirements(record, publication) {
  const plan = new Map(record.plan?.requirements.map(item => [item.id, item]));
  const coverage = publication?.assessment?.coverage ?? record.coverage;
  return new Map(coverage.map(item => {
    const rule = plan.get(item.id);
    const bindings = {
      checks: sorted(rule?.checks ?? item.checks),
      behaviours: sorted(rule?.behaviours),
      review: rule?.review ?? item.review ?? false,
      linked: sorted(item.checks),
    };
    return [item.id, { status: item.status, expect: rule?.expect ?? item.expect, bindings }];
  }));
}

function bindingText({ checks, behaviours, review, linked }) {
  const lines = [];
  if (checks.length) lines.push(`Required checks: ${checks.join(", ")}.`);
  if (behaviours.length) lines.push(`Behaviours: ${behaviours.join(", ")}.`);
  if (review) lines.push("Review required.");
  if (JSON.stringify(checks) !== JSON.stringify(linked)) lines.push(`Linked checks: ${linked.join(", ") || "none"}.`);
  return lines.join(" ");
}

function compareRequirements(result, before, after) {
  for (const id of new Set([...before.keys(), ...after.keys()])) {
    const old = before.get(id);
    const current = after.get(id);
    const changedBindings = old && current && JSON.stringify(old.bindings) !== JSON.stringify(current.bindings);
    if (old?.status === current?.status && old?.expect === current?.expect && !changedBindings) {
      result.unchanged++;
      continue;
    }
    const row = { id };
    if (changedBindings) row.bindingsChanged = true;
    if (old) {
      row.before = old.status;
      row.beforeText = changedBindings ? `${old.expect} ${bindingText(old.bindings)}`.trim() : old.expect;
    }
    if (current) {
      row.after = current.status;
      row.afterText = changedBindings ? `${current.expect} ${bindingText(current.bindings)}`.trim() : current.expect;
    }
    result.requirements.push(row);
  }
}

function compareCheckRule(row, old, current) {
  const changes = [];
  if (old.expect !== current.expect) {
    changes.push("The expected result changed.");
    if (text(old.expect)) row.beforeExpect = old.expect;
    if (text(current.expect)) row.afterExpect = current.expect;
  }
  if (old.command !== current.command) changes.push("The check command changed.");
  const before = sorted(old.covers);
  const after = sorted(current.covers);
  if (JSON.stringify(before) !== JSON.stringify(after)) {
    changes.push(`Declared coverage changed from ${before.join(", ") || "none"} to ${after.join(", ") || "none"}.`);
  }
  if (changes.length) row.ruleChange = changes.join(" ");
}

function checkChanges(previous, record) {
  const before = new Map(previous.checks.map(check => [check.name, check]));
  const after = new Map(record.checks.map(check => [check.name, check]));
  const planned = record.plan?.requirements.flatMap(item => item.checks ?? []) ?? [];
  const changes = [];
  for (const name of new Set([...before.keys(), ...after.keys(), ...planned])) {
    const row = { name };
    const old = before.get(name);
    if (old) row.before = old.status;
    const check = after.get(name);
    if (!check) row.disposition = "missing";
    else {
      row.after = check.status;
      if (old) compareCheckRule(row, old, check);
      if (check.receipt) row.disposition = check.receipt.disposition;
      else if (check.exitCode === null && !check.trials?.length) row.disposition = "missing";
    }
    changes.push(row);
  }
  return changes;
}

const revisionOf = run => run?.headSha ?? (run?.source?.dirty ? null : run?.source?.revision ?? null);

/** Compare only the two named snapshots. A PR base or the current checkout cannot fill a gap. */
export function reviewChanges({ previous, revision, record, publication }) {
  const reviewed = revision?.reviewed === true && text(revision.fromSha);
  if (!previous && !reviewed) return null;
  const fromSha = revision ? revision.fromSha : revisionOf(previous.run);
  const toSha = revision ? revision.toSha : publication?.headSha ?? revisionOf(record.run);
  if (fromSha && fromSha === toSha) return null;
  if (!reviewed && previous.run.id === record.run.id) return null;

  const result = { fromSha, toSha, reviewed, requirements: [], checks: [], unchanged: 0 };
  if (revision?.files) result.files = revision.files.filter(safePath);
  if (reviewed && revision.feedback) result.feedback = revision.feedback.map(({ summary, status }) => ({ summary, status }));

  const current = publication?.headSha ?? revisionOf(record.run);
  const prior = revisionOf(previous?.run);
  if (publication?.sourceMatches === false || (current && toSha && current !== toSha)) {
    result.gap = "The current evidence does not match the selected revision.";
  } else if (!previous || previous.run.id === record.run.id || (previous.run.projectPath || "") !== (record.run.projectPath || "") ||
    (fromSha && prior !== fromSha)) {
    result.gap = reviewed ? "No matching verification record is available for the reviewed commit."
      : "The previous evidence does not match the selected revision.";
  } else {
    compareRequirements(result, requirements(previous), requirements(record, publication));
    result.checks = checkChanges(previous, record);
    if (!fromSha || !toSha) result.gap = "The saved runs do not identify two clean commits. File changes are unavailable.";
  }
  return result;
}
