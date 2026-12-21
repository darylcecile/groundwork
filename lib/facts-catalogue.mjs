import { catalogue } from "./config.mjs";

// Keep the run's mappings without commands, local paths to config files or driver settings.
export function factsCatalogue(config) {
  const behaviours = [];
  const invariants = [];
  for (const { type, id, description, paths, dependsOn, checks } of catalogue(config)) {
    if (type === "behaviour") behaviours.push({ id, description, paths, dependsOn: [...dependsOn], checks });
    else invariants.push({ id, description, paths, checks });
  }
  const checks = Object.entries(config.checks).map(([name, { expect, paths }]) => ({ name, expect, paths: [...paths] }));
  return { behaviours, checks, invariants };
}
