// Work from the supplied diff only. Context can identify a rule, but is never itself a change.
function* hunks({ integrityPatch: patch, hunks }) {
  if (hunks?.length) {
    for (const hunk of hunks) {
      const sides = { add: "+", delete: "-", context: " " };
      yield hunk.lines.filter(line => sides[line.kind]).map(line => ({ side: sides[line.kind], text: line.text }));
    }
    return;
  }
  if (typeof patch !== "string") return;
  let rows = [];
  for (const line of patch.split(/\r?\n/)) {
    if (line.startsWith("@@ ")) {
      if (rows.length) yield rows;
      rows = [];
    } else if (/^[ +\-]/.test(line) && !/^(?:---|\+\+\+) /.test(line)) {
      rows.push({ side: line[0], text: line.slice(1) });
    }
  }
  if (rows.length) yield rows;
}

function* edits(rows) {
  let before = [], after = [];
  for (const { side, text } of rows) {
    if (side === "-") before.push(text.trim());
    else if (side === "+") after.push(text.trim());
    else if (before.length || after.length) {
      yield { before, after };
      before = [];
      after = [];
    }
  }
  if (before.length || after.length) yield { before, after };
}

function values(before, after) {
  const result = {};
  for (const [key, text] of Object.entries({ before, after })) {
    if (!text || /password|secret|token|authorization|api[_-]?key|:\/\/[^/ ]+@/i.test(text)) continue;
    result[key] = text.length > 200 ? `${text.slice(0, 199)}…` : text;
  }
  return result;
}

const assertion = /^(?:await\s+)?(?:expect\s*\(|(?:self\.)?assert(?:\b|[A-Z_])|[\w.]+\.should\()/;
const skip = /^(?:@?(?:(?:it|test|describe|suite)\.(?:skip|todo|only|fixme)|x(?:it|test|describe)|pytest\.mark\.skip(?:if)?|unittest\.skip|t\.skip)|@Disabled)\b/;
const mock = /\b(?:(?:jest|vi|mock|sinon)\.(?:mock|mocked|doMock|spyOn|stub|module|fn)|mock(?:Implementation|ReturnValue|ResolvedValue)?|patch)\s*\(/;

function testEdits(rows, flag) {
  for (const { before, after } of edits(rows)) {
    const priorLines = new Set(before);
    const nextLines = new Set(after);
    const removed = before.filter(line => assertion.test(line) && !nextLines.has(line));
    const added = after.filter(line => assertion.test(line) && !priorLines.has(line));
    if (removed.length) {
      const weaker = added.some(line => /\.(?:toBeTruthy|toBeDefined|toBeFalsy|toContain|ok)\s*\(|^assert\(/.test(line));
      let summary = "The assertion changed. Check the original expectation.";
      if (!added.length) summary = "The patch removes an assertion. Check for equivalent coverage.";
      else if (weaker) summary = "The new assertion may allow more results. Compare the expectations.";
      flag("assertion", summary, "review", removed.join("\n"), added.join("\n"));
    }
    for (const line of after) {
      if (priorLines.has(line) || /^(?:\/\/|# |[+-])/.test(line)) continue;
      const prior = before.length === 1 && after.length === 1 ? before[0] : undefined;
      if (skip.test(line)) flag("skip", "Check which tests the runner can still execute.", "review", prior, line);
      if (mock.test(line) && !assertion.test(line)) flag("mock", "Check which implementation the test now uses.", "review", prior, line);
      if (/\.toMatchInlineSnapshot\(/.test(line)) flag("snapshot", "The inline snapshot changed.", "observed", prior, line);
    }
  }
}

// A patch rarely contains a complete JSON document. Track only keys visible on each side of this hunk.
function properties(rows, side, includeContext = false) {
  const result = new Map();
  const stack = [];
  let key;
  for (const row of rows) {
    if (row.side !== side && row.side !== " ") continue;
    for (const [token, name] of row.text.matchAll(/"((?:[^"\\]|\\.)*)"\s*:?|[{}[\]]|true|false|null|-?\d+(?:\.\d+)?(?:[Ee][+-]?\d+)?/g)) {
      if (token.endsWith(":")) {
        key = name;
        continue;
      }
      if (token === "}" || token === "]") {
        stack.pop();
        continue;
      }
      if ((row.side === side || includeContext) && stack.length <= 12 && (key !== undefined || stack.length)) {
        const keys = [...stack, key].filter(part => part !== undefined);
        const id = JSON.stringify(keys);
        if (!result.has(id)) result.set(id, { keys, values: [] });
        if (token !== "{" && token !== "[") result.get(id).values.push(name ?? token);
      }
      if (token === "{" || token === "[") stack.push(key);
      key = undefined;
    }
  }
  return result;
}

function* changedProperties(rows) {
  const old = properties(rows, "-");
  const current = properties(rows, "+");
  for (const [id, { keys }] of new Map([...old, ...current])) {
    const before = old.get(id)?.values.join(", ");
    const after = current.get(id)?.values.join(", ");
    if (before !== after) yield { keys, key: keys.at(-1), before, after };
  }
}

const ruleGroups = new Map([["checks", "check"], ["invariants", "invariant"], ["behaviours", "configuration"]]);

function ruleEdits(rows, flag, plan, added) {
  const changes = [...changedProperties(rows)];
  const definitions = new Map();
  for (const { keys, before } of changes) {
    const [group, name] = keys;
    if (plan || keys.length !== 2 || !ruleGroups.has(group) || before !== undefined) continue;
    if (!definitions.has(group)) definitions.set(group, new Set());
    definitions.get(group).add(name);
  }
  for (const [group, names] of definitions) {
    flag(ruleGroups.get(group), `Added ${group}: ${[...names].join(", ")}.`, "observed", undefined, undefined, { added: true });
  }
  if (added) return;
  for (const { keys, key, before, after } of changes) {
    if (definitions.get(keys[0])?.has(keys[1])) continue;
    const parent = keys.at(-2);
    if (parent === "checks" && !plan) {
      if (after === undefined) flag("check", `The patch removes the check definition for ${key}. Check for a replacement.`, "review", key);
    } else if (key === "command" && before && after) {
      const name = parent ? `The command for ${parent}` : "The check command";
      flag("check", `${name} changed. Check which tests it runs.`, "observed");
    } else if (key === "required" && before === "true" && (after === "false" || after === undefined)) {
      const name = parent ? `Check ${parent}` : "The check";
      if (after === "false") flag("required", `${name} is now marked optional. Check when it runs.`, "observed", before, after);
      else flag("required", `${name} lost its required setting. Check if it still runs.`, "review", before);
    } else if (["min", "max", "maxRegressionPercent"].includes(key)) {
      const relaxed = key === "min" ? Number(after) < Number(before) : Number(after) > Number(before);
      const label = parent ? `${parent}.${key}` : key;
      const summary = relaxed ? `The ${label} budget may be less strict. Check the unit and workload.` : `The ${label} budget changed.`;
      flag("budget", summary, "review", before, after);
    } else if (["expect", "review", "covers", "checks", "description", "paths"].includes(key) && (before || after)) {
      let kind = "check";
      if (plan) kind = "plan";
      else if (keys.includes("invariants")) kind = "invariant";
      else if (keys.includes("behaviours")) kind = "configuration";
      const label = parent ? `${parent}.${key}` : key;
      flag(kind, `The ${label} field changed.`, "observed", before, after);
    } else if (parent === "invariants") {
      flag("invariant", `The invariant definition for ${key} changed.`, "observed");
    }
  }
}

function dependency(signal, name, before, after, relationship) {
  const action = !before ? "added" : !after ? "removed" : "updated";
  signal("dependency", name, `The manifest ${action} this dependency.`, before, after, { relationship });
}

const dependencyGroups = new Set(["dependencies", "devDependencies", "optionalDependencies", "peerDependencies", "require", "require-dev"]);

function manifestEdits(rows, signal) {
  for (const { keys, key, before, after } of changedProperties(rows)) {
    if (keys.length === 2 && dependencyGroups.has(keys[0])) {
      dependency(signal, key, before, after, "Direct");
    } else if (keys.length === 1 && (key === "license" || key === "licence")) {
      signal("dependency", "Licence", "The declared licence changed.", before, after);
    }
  }
}

const packageFields = new Map([
  ["license", "licence"], ["licence", "licence"], ["size", "size"], ["sizeBytes", "size (bytes)"],
  ["unpackedSize", "unpacked size (bytes)"], ["dist.unpackedSize", "dist.unpackedSize (bytes)"],
]);

function dependencyChains(packages, direct) {
  const chains = new Map();
  for (const name of direct) {
    const location = `node_modules/${name}`;
    if (packages.has(location)) chains.set(location, [name]);
  }
  // Use the nearest visible installation for each declared link. Hoisting alone cannot prove a link.
  for (const [location, chain] of chains) {
    for (const name of packages.get(location).dependencies) {
      const child = `node_modules/${name}`;
      let prefix = `${location}/`;
      while (prefix && !packages.has(prefix + child)) prefix = prefix.slice(0, prefix.lastIndexOf("node_modules/"));
      const target = prefix + child;
      if (packages.has(target) && !chains.has(target)) chains.set(target, [...chain, name]);
    }
  }
  return chains;
}

// Keep the two revisions separate. A removed declaration cannot explain a new locked version.
function lockPackages(file, manifest, side) {
  const packages = new Map();
  const direct = new Set();
  if (manifest) {
    for (const rows of hunks(manifest)) {
      for (const { keys } of properties(rows, side, true).values()) {
        if (keys.length === 2 && dependencyGroups.has(keys[0])) direct.add(keys[1]);
      }
    }
  }
  for (const rows of hunks(file)) {
    for (const { keys, values } of properties(rows, side, true).values()) {
      const [location, ...fields] = keys[0] === "packages" ? keys.slice(1) : keys;
      if (location === "" && fields.length === 2 && dependencyGroups.has(fields[0])) direct.add(fields[1]);
      if (!location?.startsWith("node_modules/")) continue;
      if (!packages.has(location)) packages.set(location, { dependencies: new Set(), metadata: new Map() });
      const item = packages.get(location);
      if (fields.length === 2 && ["dependencies", "optionalDependencies"].includes(fields[0])) item.dependencies.add(fields[1]);
      const field = fields.join(".");
      if (values.length !== 1) continue;
      if (field === "version") item.version = values[0];
      if (packageFields.has(field)) item.metadata.set(packageFields.get(field), values[0]);
    }
  }
  return { packages, chains: dependencyChains(packages, direct) };
}

function lockEdits(file, manifest, signal) {
  const old = lockPackages(file, manifest, "-");
  const current = lockPackages(file, manifest, "+");
  for (const location of new Set([...old.packages.keys(), ...current.packages.keys()])) {
    const before = old.packages.get(location);
    const after = current.packages.get(location);
    const chain = after ? current.chains.get(location) : old.chains.get(location);
    const details = { relationship: "Unresolved" };
    if (chain) details.relationship = chain.length === 1 ? "Direct" : "Transitive";
    if (chain?.length > 1) details.chain = chain.join(" → ");
    const versionChanged = before?.version !== after?.version;
    let changed = versionChanged;
    for (const field of new Set([...(before?.metadata.keys() ?? []), ...(after?.metadata.keys() ?? [])])) {
      const prior = before?.metadata.get(field);
      const next = after?.metadata.get(field);
      if (prior !== next) changed = true;
      const text = values(prior, next);
      if (text.before && text.after) details[field] = prior === next ? text.before : `${text.before} → ${text.after}`;
      else if (text.before) details[field] = `Before: ${text.before}`;
      else if (text.after) details[field] = `After: ${text.after}`;
    }
    if (!changed) continue;
    const name = location.split("node_modules/").at(-1);
    let summary = "The locked package metadata changed.";
    if (!before) summary = "The lock file added this package.";
    else if (!after) summary = "The lock file removed this package.";
    else if (versionChanged) summary = "The locked package version changed.";
    if (versionChanged) signal("dependency", name, summary, before?.version, after?.version, details);
    else signal("dependency", name, summary, undefined, undefined, details);
  }
}

function versionEdits(path, rows, signal) {
  const versions = new Map();
  let dependencies = false;
  for (const { side, text } of rows) {
    const line = text.trim();
    if (line.startsWith("[")) dependencies = /^\[(?:[\w.-]+\.)?(?:dev-|build-)?dependencies\]$/.test(line);
    if (side === " ") continue;
    let match;
    if (path.endsWith(".txt")) match = /^([\w.-]+(?:\[[\w,.-]+\])?)\s*([~=!<>]+[\d\w.,!<>=*-]+)/.exec(line);
    else if (path.endsWith("go.mod")) match = /^(?:require\s+)?([\w./-]+)\s+(v\d[\w.+-]*)/.exec(line);
    else if (dependencies) match = /^([\w.-]+)\s*=\s*['"]([^'"]+)['"]/.exec(line);
    if (!match) continue;
    const [, name, version] = match;
    if (!versions.has(name)) versions.set(name, {});
    const item = versions.get(name);
    item[side] = version;
    item.relationship = dependencies ? "Direct" : "Declared in the manifest";
    if (path.endsWith("go.mod") && /\/\/\s*indirect\b/.test(line)) item.relationship = "Indirect";
  }
  for (const [name, { "-": before, "+": after, relationship }] of versions) {
    if (before !== after) dependency(signal, name, before, after, relationship);
  }
}

function attributes(lines) {
  const attribute = /\b(?:aria-[\w-]+|tabindex|accessibility(?:Label|Hint|Role|Value)|role)\s*=\s*(?:"[^"]*"|'[^']*'|\{[^}]*\})|\.accessibilityLabel\([^)]*\)/gi;
  return lines.flatMap(line => line.match(attribute) ?? []).join("\n");
}

function specialistEdits(path, rows, signal) {
  const contract = /(?:^|\/)(?:openapi|swagger|api[-.]schema|[^/]+\.(?:graphqls?|gql|proto))(?:[./-]|$)/i.test(path);
  const permissions = /(?:^|\/)(?:permissions?|roles?|policies|rbac|acl)(?:[./-]|$)/i.test(path);
  const flags = /(?:^|\/)(?:feature[-_.]?)?flags?(?:[./-]|$)/i.test(path);
  for (const { before, after } of edits(rows)) {
    const change = (kind, summary, pattern) => {
      const prior = before.filter(line => pattern.test(line)).join("\n");
      const next = after.filter(line => pattern.test(line)).join("\n");
      if (prior !== next) signal(kind, path, summary, prior, next);
    };
    if (contract) change("api", "The API contract changed. Check affected consumers.", /^[\w/"'-][^;]*:|^(?:type|input|enum|rpc|message)\s+|^\w+\s+\w+\s*=\s*\d+;/);
    else change("api", "An endpoint declaration changed. Check affected consumers.", /^(?:(?:app|router|server)\.(?:get|put|patch|post|delete)\(\s*["'`]\/|@(?:Get|Post|Put|Patch|Delete)\()/i);
    if (path.startsWith(".github/workflows/")) change("permission", "Check the workflow permissions.", /^(?:permissions:|[\w-]+:\s*(?:read|write|none)\b)/);
    else if (permissions) change("permission", "Check allowed and denied actions for the affected roles.", /\b(?:permissions?|allow|deny|roles?|read|write|admin|none)\b/i);
    else change("permission", "Check allowed and denied actions for the affected roles.", /\b(?:requireRole|hasPermission|requirePermission|authorizeRole)\(/);
    if (flags) change("release", "Check the rollout and rollback settings.", /[:=]\s*(?:true|false|\d+|["'](?:enabled|disabled)["'])/i);
    else change("release", "A feature flag reference changed. Check the rollout.", /\b(?:featureFlags?\.|isFeatureEnabled\(|featureFlag\(|FLAG_[A-Z_]+)/);
    if (/\.(?:[jt]sx?|html?|vue|svelte|swift|kt)$/i.test(path)) {
      const prior = attributes(before);
      const next = attributes(after);
      if (prior !== next) signal("accessibility", path, "Check the affected interaction with assistive technology.", prior, next);
    }
  }
}

function schemaEdits(file, signal) {
  const statements = [];
  const ddl = /^\s*(?:(?:create|alter|drop|truncate)\s+(?:table|index|type|column)|(?:add|drop|rename)\s+column|model\s+)/i;
  for (const rows of hunks(file)) {
    statements.push(...rows.filter(row => row.side !== " " && ddl.test(row.text)));
  }
  const migration = /(?:^|\/)(?:migrations?\/|schema\.(?:sql|prisma)$)/i.test(file.path);
  if (!migration && !statements.length) return;
  const sql = side => statements.filter(row => row.side === side).map(row => row.text.trim()).join("\n");
  signal("data", file.path, "The schema or migration changed. The change alone cannot verify data preservation or rollback.", sql("-"), sql("+"));
}

function inspectFile(file, flag, signal, manifests) {
  const { path, status } = file;
  const snapshot = /(?:^|\/)__snapshots__\/|\.snap$/i.test(path);
  const test = /(?:^|\/)(?:__tests__|tests?|specs?|checks?|e2e)\/|(?:^|[./_-])(?:test|spec)[._-]|^\.groundwork\/scripts\//i.test(path);
  const plan = /(?:^|\/)\.groundwork\/plans\/.*\.json$/.test(path);
  const config = /(?:^|\/)(?:\.groundwork\/|\.verify\/)?verify(?:\.d\/[^/]+)?\.json$/.test(path);
  const manifest = /(?:^|\/)(?:package|composer)\.json$/.test(path);
  const versions = /(?:^|\/)(?:requirements[^/]*\.txt|go\.mod|Cargo\.toml|pyproject\.toml)$/.test(path);
  const action = status === "added" ? "added" : status === "removed" ? "removed" : "modified";
  if (snapshot) {
    flag("snapshot", `The snapshot was ${action}. Check the expected output.`, "observed");
    return;
  }
  if (plan) {
    if (status === "added") {
      const ids = [];
      for (const rows of hunks(file)) {
        for (const { keys, values } of properties(rows, "+").values()) {
          if (keys[0] === "requirements" && keys[1] === "id") ids.push(...values);
        }
      }
      flag("plan", "The verification plan was added.", "observed", undefined, ids.join(", "));
      return;
    }
    flag("plan", `The verification plan was ${action}.`, "observed");
  } else if (config) flag("configuration", `The verification configuration was ${action}.`, "observed");
  else if (test) flag("test", `The test file was ${action}.`, "observed");
  else if (/(?:^|\/)package-lock\.json$/.test(path)) return lockEdits(file, manifests.get(path.replace(/-lock\.json$/, ".json")), signal);
  else if (/\.(?:sql|prisma)$|(?:^|\/)migrations?\/.*\.(?:[cm]?[jt]s|py|rb|php|cs|java)$/i.test(path)) return schemaEdits(file, signal);
  else if (!versions && !/\.(?:[cm]?[jt]sx?|py|rb|java|kt|swift|go|rs|php|html?|vue|svelte|graphqls?|gql|proto|json|ya?ml|toml)$/i.test(path)) return;

  for (const rows of hunks(file)) {
    if (plan || config) ruleEdits(rows, flag, plan, status === "added");
    else if (test) testEdits(rows, flag);
    else if (manifest) manifestEdits(rows, signal);
    else if (versions) versionEdits(path, rows, signal);
    else specialistEdits(path, rows, signal);
  }
}

export function inspectChanges(files) {
  const integrity = [], signals = [];
  const manifests = new Map(files.filter(file => /(?:^|\/)package\.json$/.test(file.path)).map(file => [file.path, file]));
  for (const file of files) {
    const path = file.path;
    function flag(kind, summary, certainty, before, after, details) {
      integrity.push({ path, kind, summary, certainty, ...values(before, after), ...details });
    }
    function signal(kind, subject, summary, before, after, details) {
      signals.push({ kind, subject, summary, status: "inconclusive", source: "change", ...values(before, after), details: { path, ...details } });
    }
    inspectFile(file, flag, signal, manifests);
  }
  return { integrity, signals };
}
