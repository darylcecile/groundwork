import { matchesGlob } from "node:path";
import { inspectChanges } from "./facts-integrity.mjs";
import { statusOf } from "./model.mjs";

const matches = (path, patterns) => patterns.some(pattern => matchesGlob(path, pattern));

function evidence(id, record, applicable) {
  const covers = item => item.covers?.includes(id);
  const checks = (record.checks ?? []).filter(covers);
  const observations = (record.observations ?? []).filter(covers);
  const owners = new Set(observations.map(item => item.check));
  const reused = (record.checks ?? []).filter(check => check.receipt?.disposition === "reused" &&
    (covers(check) || owners.has(check.name))).map(check => check.name);
  const outcome = statusOf([...checks, ...observations].map(item => item.status));
  let basis = "mapping";
  if (observations.some(item => item.status === outcome)) basis = "observation";
  else if (checks.length) basis = "check";
  return {
    checks: checks.map(check => check.name), observations: observations.map(observation => observation.id), reused, basis,
    status: outcome === "failed" ? "failed" : applicable && outcome === "passed" ? "verified" : "unverified",
  };
}

function affected(behaviours, paths, record, publication) {
  const applicable = publication?.sourceMatches !== false && !publication?.assessment?.problems?.length;
  const consumers = new Map();
  const reached = new Map();
  for (const behaviour of behaviours) {
    const changed = paths.filter(path => matches(path, behaviour.paths));
    if (changed.length) reached.set(behaviour.id, { behaviour, changed });
    for (const dependency of behaviour.dependsOn) {
      if (!consumers.has(dependency)) consumers.set(dependency, []);
      consumers.get(dependency).push(behaviour);
    }
  }
  // Map iteration visits newly added consumers once, even when a dependency cycle returns to a seed.
  for (const id of reached.keys()) {
    for (const behaviour of consumers.get(id) ?? []) {
      if (!reached.has(behaviour.id)) reached.set(behaviour.id, { behaviour, changed: [] });
    }
  }
  return [...reached.values()].map(({ behaviour: { id, description, dependsOn }, changed }) => ({
    id, description, direct: changed.length > 0, paths: changed,
    dependsOn: dependsOn.filter(dependency => reached.has(dependency)), ...evidence(id, record, applicable),
  }));
}

export function inspectImpact({ catalogue, files = [], record = {}, peers = [], brief, publication } = {}) {
  const changed = new Set(files.map(file => file.path));
  const paths = [...changed];
  const selection = record.run?.selection;
  const scope = brief?.intent?.paths;
  const outside = scope?.length ? paths.filter(path => !matches(path, scope)) : [];
  // A legacy run without a catalogue can only identify paths explicitly reported by selection.
  const mappings = [...(catalogue?.behaviours ?? []), ...(catalogue?.checks ?? []), ...(catalogue?.invariants ?? [])];
  const unmapped = catalogue ? paths.filter(path => !mappings.some(item => matches(path, item.paths)))
    : paths.filter(path => selection?.unmappedPaths?.includes(path));
  const overlaps = peers.flatMap(({ number, title, files }) => {
    const shared = [...new Set(files.filter(path => changed.has(path)))];
    return shared.length ? [{ number, title, files: shared }] : [];
  });
  return {
    nodes: affected(catalogue?.behaviours ?? [], paths, record, publication), unmapped, outside, peers: overlaps,
    omitted: [...(selection?.omitted ?? [])], ...inspectChanges(files),
  };
}
