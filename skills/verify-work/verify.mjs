#!/usr/bin/env bun
import { randomUUID } from "node:crypto";
import {
  existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync,
} from "node:fs";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { homedir } from "node:os";
import { catalogue, catalogueIssues, hasConfig, loadConfig, selectChecks } from "../../lib/config.mjs";
import { installSkills, updatePackage } from "../../lib/distribution.mjs";
import { factsCatalogue } from "../../lib/facts-catalogue.mjs";
import { localFiles } from "../../lib/facts-diff.mjs";
import { githubAPI, requestGitHub, resolvePullRequest, resolveRepository } from "../../lib/github.mjs";
import { existing, groundworkPath, previousSharedInstruction, projectInstruction as globalInstruction } from "../../lib/layout.mjs";
import { renderMap } from "../../lib/map.mjs";
import { prepareProject } from "../../lib/migration.mjs";
import { ensurePortal } from "../../lib/portal.mjs";
import { listRecords, publishRecord } from "../../lib/pr-records.mjs";
import { prepareDelivery, prepareFacts, projectChangedPaths } from "../../lib/pr-delivery.mjs";
import { createDescription } from "../../lib/pr-description.mjs";
import { assess, ensure, exitCode, readJSON, statusOf, text, validatePlan, withInvariants, writeJSON } from "../../lib/model.mjs";
import { makeRecord, reassessRun, renderRecord, validateLocalRun } from "../../lib/report.mjs";
import { changedFiles, git, pendingCheck, runChecks, source, sourceMatches } from "../../lib/runner.mjs";
import { evidenceStore, prepareEvidenceStore } from "../../lib/store.mjs";
import { clearTrace, listTraces, recordHook, savedTrace, snapshotTrace, traceId } from "../../lib/tool-trace.mjs";
import { installTrace, traceInstalled, uninstallTrace } from "../../lib/trace-install.mjs";

const skillDirectory = dirname(fileURLToPath(import.meta.url));
const packageRoot = resolve(skillDirectory, "../..");
const oldGlobalInstruction = "## Verification workflow\n\nUse the `verify-work` skill for implementation tasks. Follow its workflow in normal chat, using the project's `VERIFY.md` and `verify.json` when present. Set up project verification files when I ask to adopt the framework.\n";
const previousGlobalInstruction = "## Verification workflow\n\nUse the `verify-work` skill for implementation tasks. Follow its workflow in normal chat, using the project's `.groundwork/VERIFY.md` and `.groundwork/verify.d/` when present. The agent maintains project guides and checks and automatically migrates older metadata.\n";
const help = `groundwork — checks and evidence

  groundwork install              Register all bundled skills and shared instructions
  groundwork update               Update the package and register its bundled skills
  groundwork init [directory]     Prepare project guides and checks, migrating older metadata
  groundwork verify [name ...]    Run checks and active project invariants
    --plan <file>                  Verify every requirement in a saved task plan
    --changed <ref>                Select checks for changed areas since a Git ref
    --base <ref>                   Compare source-aware drivers with a baseline
    --fresh                        Execute checks instead of reusing saved receipts
    --trace current|<id>|none      Save the selected activity for Facts. Default: none.
  groundwork trace status         Check user hooks and capture for the current session
  groundwork trace install|uninstall <current|opencode|claude|codex|copilot>
                                    Manage user hooks for this harness on this machine.
                                    Installation requires permission to record in all
                                    adopted Groundwork projects.
  groundwork trace list           Show available implementation traces and IDs
  groundwork trace clear <id>     Delete a trace. Saved runs keep their copies.
  groundwork view report [id]     Show results, coverage, measurements, and evidence
  groundwork mutate <spec.json>   Run a mutation sample inside a verification driver
  groundwork facts --run <id> [--since <prior-run-id>] [--base <ref>] [--delivery <file>]
                                    Preview Groundwork Facts offline from a saved run
    --since <prior-run-id>          Compare with an earlier local run. This does not establish review.
    --base <ref>                    Include local changes since this Git ref. Use it when the brief selects files.
  groundwork publish pr [number-or-url] --run <id> [--facts [--peers]] [--delivery <file>]
                                    Publish a saved run to a PR, defaulting to the current branch
    --facts                         Publish Groundwork Facts. Without a brief, keep the PR body.
    --peers                         Compare changed files with other open PRs. Requires --facts.
    --delivery <file>               Generate the PR description and delivery artifacts from a brief
  groundwork create pr --run <id> --delivery <file> [--facts [--peers]] [--base branch] [--draft]
                                    Create or reuse a PR for the clean pushed branch
  groundwork view pr [number-or-url]  Read published verification history for a PR
  groundwork view guide [query]   Find behaviours, invariants, and their checks
  groundwork map [feature]        Show recorded feature dependencies and pointers

Exit codes: 0 passed, 1 failed, 2 inconclusive or invalid setup.
`;

function instructionUpdate(path, content, ...legacy) {
  const previous = existsSync(path) ? readFileSync(path, "utf8") : "";
  let next = legacy.reduce((value, instruction) => value.replaceAll(instruction, content), previous);
  const sections = next.split(content);
  if (sections.length > 1) next = sections[0] + content + sections.slice(1).join("");
  else if (!/^## Verification workflow\s*$/m.test(previous)) {
    next += `${previous && !previous.endsWith("\n") ? "\n" : ""}${previous ? "\n" : ""}${content}`;
  }
  return () => {
    if (next === previous) return;
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, next);
    console.log(`Updated ${path}`);
  };
}

function install() {
  const home = homedir();
  const skills = installSkills(packageRoot);
  for (const path of [
    join(process.env.COPILOT_HOME || join(home, ".copilot"), "copilot-instructions.md"),
    join(process.env.XDG_CONFIG_HOME || join(home, ".config"), "opencode", "AGENTS.md"),
  ]) {
    instructionUpdate(path, globalInstruction, previousSharedInstruction, previousGlobalInstruction, oldGlobalInstruction,
      oldGlobalInstruction.replace("`VERIFY.md` and `verify.json`", "`.groundwork/VERIFY.md` and `.groundwork/verify.json`"))();
  }
  console.log(`Groundwork skills installed: ${skills.join(", ")}. Start a new Copilot session and reload OpenCode's configuration.`);
}

function init(directory) {
  const root = resolve(directory || process.cwd());
  ensure(existsSync(root) && statSync(root).isDirectory(), `Project directory does not exist: ${root}`);
  prepareProject(root, { initialize: true });
  return root;
}

function projectRoot() {
  const parts = process.cwd().split(sep);
  const namespace = Math.max(parts.lastIndexOf(".groundwork"), parts.lastIndexOf(".verify"));
  let directory = namespace < 0 ? process.cwd() : parts.slice(0, namespace).join(sep) || sep;
  while (true) {
    if (hasConfig(directory) || ["VERIFY.md", ".groundwork/VERIFY.md", ".groundwork/latest", ".verify"]
      .some(path => existsSync(join(directory, path)))) return directory;
    const parent = dirname(directory);
    if (parent === directory || existsSync(join(directory, ".git"))) break;
    directory = parent;
  }
  throw new Error("No Groundwork project metadata found. The agent can prepare this project with groundwork init.");
}

// A user hook can run anywhere. Stop at the nearest project, even if it has no checks.
function traceRoot() {
  for (let root = process.cwd(); root !== dirname(root); root = dirname(root)) {
    const metadata = existing(groundworkPath(root));
    if (metadata) {
      if (!metadata.isDirectory()) return;
      if (existing(groundworkPath(root, "verify.json"))?.isFile()) return root;
      const fragments = groundworkPath(root, "verify.d");
      if (existing(fragments)?.isDirectory() && readdirSync(fragments, { withFileTypes: true })
        .some(file => file.isFile() && file.name.endsWith(".json"))) return root;
      return;
    }
    if (existing(join(root, ".git"))) return;
    if (basename(root) !== ".groundwork" && [".verify", "verify.json", "VERIFY.md"].some(name => existing(join(root, name)))) return;
  }
}

function traceHook(harness, event) {
  try {
    if (process.env.GROUNDWORK_AGENT_PHASE || process.stdin.isTTY) return;
    const root = traceRoot();
    if (!root || !traceInstalled(harness)) return;
    recordHook(root, harness, event, JSON.parse(readFileSync(0, "utf8")));
  } catch { /* A hook must never interrupt the tool or expose its input. */ }
}

function currentSession() {
  const sessions = Object.entries({
    opencode: process.env.OPENCODE_SESSION_ID,
    claude: process.env.CLAUDE_CODE_SESSION_ID,
    codex: process.env.CODEX_THREAD_ID,
    copilot: process.env.COPILOT_AGENT_SESSION_ID,
  }).filter(([, session]) => text(session));
  if (!sessions.length) return { problem: "No agent session detected in this shell." };
  if (sessions.length > 1) return { problem: "Multiple agent sessions detected. The current session is ambiguous." };
  const [[harness, session]] = sessions;
  return { harness, id: traceId(harness, session) };
}

function currentTrace(root) {
  const { harness, id, problem } = currentSession();
  const installed = harness && traceInstalled(harness);
  const status = problem || `${harness}: User hooks ${installed ? "installed" : "not installed"}.`;
  if (!root) return { message: `${status} Capture is inactive outside an adopted Groundwork project.` };
  if (problem) return { message: problem };
  if (!installed) {
    return { message: `${status} Run groundwork trace install current only with permission to record in all adopted Groundwork projects on this machine.` };
  }
  const trace = snapshotTrace(root, id, { optional: true });
  if (!trace.length) {
    return { message: `${status} No activity for this session in this project.` };
  }
  ensure(trace[0].harness === harness, "The trace does not match the current harness.");
  return { trace, message: `${status} Current session: ${trace.length} tool ${trace.length === 1 ? "call" : "calls"}. Use --trace current.` };
}

function selectedTrace(root, selection) {
  if (!selection || selection === "none") return;
  if (selection !== "current") return snapshotTrace(root, selection);
  const { trace, message } = currentTrace(root);
  ensure(trace, message);
  return trace;
}

function trace(args) {
  const [action, target, name, event] = args;
  if (action === "hook") {
    if (target === "--user" && args.length === 4) traceHook(name, event);
    return;
  }
  if ((action === "install" || action === "uninstall") && args.length === 2) {
    const { harness, problem } = target === "current" ? currentSession() : { harness: target };
    ensure(harness, problem);
    const installing = action === "install";
    const path = installing ? installTrace(harness) : uninstallTrace(harness);
    console.log(`${installing ? "Installed" : "Removed"} ${harness} user hooks: ${path}`);
    if (installing) console.log("Hooks record in all adopted Groundwork projects on this machine. Reload the harness if necessary. After a tool call, run groundwork trace status.");
    return;
  }
  const root = traceRoot();
  if (action === "status" && args.length === 1) {
    console.log(currentTrace(root).message);
    return;
  }
  ensure(root, "No adopted Groundwork project found.");
  if (action === "list" && args.length === 1) {
    const traces = listTraces(root);
    if (!traces.length) console.log("No implementation traces in this project.");
    for (const { id, harness, count, startedAt } of traces) {
      console.log(`${id}  ${harness}  ${count} tool ${count === 1 ? "call" : "calls"}  ${startedAt}`);
    }
  } else if (action === "clear" && args.length === 2) {
    clearTrace(root, target);
    console.log(`Cleared trace ${target}. Saved runs keep their copies.`);
  } else {
    throw new Error("Use groundwork trace status, trace install|uninstall <current|opencode|claude|codex|copilot>, trace list, or trace clear <id>.");
  }
}

function localRecord(result) {
  const assessment = assess(result);
  return makeRecord({ run: {
    kind: "local", id: result.id, startedAt: result.startedAt, finishedAt: result.finishedAt,
    source: result.source, selection: result.selection || null, omitted: result.omitted,
    context: result.context || {}, runner: result.runner || null, projectPath: result.projectPath || "",
  }, assessment, status: result.status || assessment.status });
}

function publicationOptions(command, args) {
  const create = command === "create";
  const preview = command === "facts";
  let facts = false;
  let includePeers = false;
  let reference;
  const runs = {};
  let delivery;
  let base;
  let draft = false;
  for (let index = 0; index < args.length; index++) {
    const arg = args[index];
    const next = args[index + 1];
    if (arg === "--run" || (preview && arg === "--since")) {
      const key = arg.slice(2);
      ensure(!runs[key] && text(next) && !next.startsWith("--") && /^[a-zA-Z0-9_-]+$/.test(next), `${arg} needs one run identifier.`);
      runs[key] = args[++index];
    } else if (arg === "--delivery") {
      ensure(!delivery && text(next) && !next.startsWith("-"), "--delivery needs one JSON brief file.");
      delivery = args[++index];
    } else if (arg === "--base" && (create || preview)) {
      const usage = preview ? "--base needs one Git ref." : "--base needs one branch.";
      ensure(!base && text(next) && !next.startsWith("-"), usage);
      base = args[++index];
    } else if (arg === "--draft" && create) {
      draft = true;
    } else if (arg === "--facts" && !preview && !facts) {
      facts = true;
    } else if (arg === "--peers" && !preview && !includePeers) {
      includePeers = true;
    } else {
      ensure(!preview, "Use groundwork facts --run <id> [--since <prior-run-id>] [--base <ref>] [--delivery <file>].");
      ensure(!create, "Use groundwork create pr --run <id> --delivery <file> [--facts [--peers]] [--base branch] [--draft].");
      ensure(!arg.startsWith("-") && reference === undefined, "Use groundwork publish pr [number-or-url] --run <id> [--facts [--peers]] [--delivery <file>].");
      reference = arg;
    }
  }
  ensure(runs.run, "Specify an explicit --run <id>. Use the run ID from groundwork verify.");
  ensure(!includePeers || facts, "--peers requires --facts.");
  ensure(runs.since !== runs.run, "--since needs an earlier run ID.");
  ensure(!create || delivery, "Creating a PR requires --delivery <file>.");
  return { reference, id: runs.run, since: runs.since, delivery, base, draft, create, facts, includePeers };
}

function decisionLinks(target, record, revision) {
  return Object.fromEntries((record.plan?.decisions || []).map(path => [path,
    `https://${target.host}/${target.owner}/${target.repo}/blob/${encodeURIComponent(revision)}/${[record.run.projectPath, path]
      .filter(Boolean).join("/").split("/").map(encodeURIComponent).join("/")}`]));
}

function preparePRDelivery(root, requested, { record, directory, result }, files, refreshFiles = false) {
  const brief = requested.delivery ? readJSON(resolve(root, requested.delivery)) : undefined;
  if (requested.facts) return prepareFacts({ record, directory, files, brief, refreshFiles, catalogue: result.factsCatalogue,
    includePeers: requested.includePeers, trace: savedTrace(result.agentTrace) });
  return prepareDelivery({ brief, record, directory, changedPaths: projectChangedPaths(files, record.run.projectPath) });
}

async function createTarget(root, requested, saved) {
  const { record, current } = saved;
  const repository = resolveRepository({ cwd: root });
  const api = githubAPI(repository, { cwd: root });
  const path = `/repos/${repository.owner}/${repository.repo}`;
  const branch = git(root, ["symbolic-ref", "--quiet", "--short", "HEAD"]).toString().trim();
  ensure(branch, "Create a PR from a named, pushed branch.");
  const remote = (await requestGitHub(api, "GET", `${path}/branches/${encodeURIComponent(branch)}`)).data;
  ensure(remote.commit?.sha === current.currentSource.revision, "Push the verified branch before creating its PR.");
  const query = new URLSearchParams({ state: "open", head: `${repository.owner}:${branch}`, per_page: "100" });
  if (requested.base) query.set("base", requested.base);
  const existing = await api.paginate(`${path}/pulls?${query}`);
  ensure(existing.length <= 1, "More than one open PR matches this branch. Use publish pr with an explicit PR.");
  let pull = existing[0];
  let files;
  if (pull) files = await api.paginate(`${path}/pulls/${pull.number}/files?per_page=100`);
  else {
    const base = requested.base || repository.defaultBranch;
    ensure(base !== branch, "The PR base and head must be different branches.");
    const remoteBase = (await requestGitHub(api, "GET", `${path}/branches/${encodeURIComponent(base)}`)).data;
    const mergeBase = git(root, ["merge-base", "HEAD", remoteBase.commit.sha]).toString().trim();
    files = changedFiles(root, mergeBase).map(name => ({ filename: [record.run.projectPath, name].filter(Boolean).join("/") }));
  }
  const delivery = preparePRDelivery(root, requested, saved, files, !pull);
  if (!pull) pull = (await requestGitHub(api, "POST", `${path}/pulls`, { head: branch, base: requested.base || repository.defaultBranch,
    title: delivery.brief.title, body: createDescription(delivery.initialDescription), draft: requested.draft })).data;
  ensure(pull.head?.sha === remote.commit.sha && text(pull.html_url), `The PR head changed during creation. PR: ${pull.html_url || "URL unavailable"}. Retry publication for the current PR.`);
  return { api, delivery, target: { ...repository, number: pull.number, headSha: pull.head.sha, url: pull.html_url } };
}

function storedRun(root, id) {
  const directory = join(evidenceStore(root).runs, id);
  const result = validateLocalRun(readJSON(join(directory, "result.json")), id);
  return { directory, result, record: localRecord(result) };
}

function savedRun(root, id, config) {
  const { directory, result, record } = storedRun(root, id);
  const current = reassessRun({ root, directory, source: result.source, finishedAt: result.finishedAt,
    assessment: result, config });
  return { directory, result, record, current };
}

function savedCommit({ revision, dirty }) {
  return !dirty && /^[a-f0-9]{40}(?:[a-f0-9]{24})?$/.test(revision) ? revision : null;
}

function previousFacts(root, record, since) {
  const { record: previous } = storedRun(root, since);
  ensure(previous.run.projectPath === record.run.projectPath, "The previous run belongs to a different project.");
  ensure(Date.parse(previous.run.startedAt) <= Date.parse(record.run.startedAt), "--since needs an earlier run ID.");
  const fromSha = savedCommit(previous.run.source);
  const toSha = savedCommit(record.run.source);
  const revision = { fromSha, toSha, reviewed: false };
  // Use only the two snapshots. The current checkout may contain unrelated edits.
  if (fromSha && toSha) {
    const diff = git(root, ["diff", "--relative", "--no-renames", "--no-ext-diff", "--no-textconv", "--name-only", "-z",
      fromSha, toSha, "--", "."], true);
    if (diff) revision.files = diff.toString().split("\0").filter(Boolean);
  }
  return { previous, revision };
}

async function previewFacts(root, { id, base, delivery, since }) {
  const { directory, result, record, current } = savedRun(root, id);
  const matches = sourceMatches(record.run.source, current.currentSource);
  ensure(!base || matches, "The current source does not match the selected run. Restore the verified source before you use --base.");
  const brief = delivery ? readJSON(resolve(root, delivery)) : undefined;
  ensure(base || !(brief?.chapters?.length || brief?.visuals?.length), "Use --base <ref> when the delivery brief selects files.");
  const baseSha = base ? git(root, ["rev-parse", "--verify", "--end-of-options", `${base}^{commit}`]).toString().trim() : undefined;
  const files = baseSha ? localFiles(root, baseSha, record.run.projectPath) : [];
  const history = since ? previousFacts(root, record, since) : {};
  const facts = prepareFacts({ record, directory, files, brief, catalogue: result.factsCatalogue,
    ...history, trace: savedTrace(result.agentTrace) });
  const { coverage, problems } = current.assessment;
  const status = statusOf([record.status, current.assessment.status], problems);
  const publication = { status, assessment: { status, coverage, problems } };
  const preview = { publication, baseSha, assessment: current.assessment };
  const { dirty, revision } = current.currentSource;
  // Reassessment covers only the project. A commit identifies the whole worktree.
  if (matches && revision && !dirty && !git(root, ["--no-optional-locks", "status", "--porcelain", "--untracked-files=normal"]).length) {
    preview.headSha = revision;
  }
  const paths = await facts.preview(preview);
  console.log(`${status.toUpperCase()} — Groundwork Facts for run ${id}`);
  for (const path of paths) console.log(path);
  for (const problem of problems) console.log(`  ${problem}`);
  return exitCode(status);
}

async function publishPR(root, requested) {
  const { reference, id } = requested;
  const saved = savedRun(root, id, loadConfig(root));
  const { directory, result, record, current } = saved;
  const needsDelivery = requested.delivery || requested.facts;
  if (needsDelivery) {
    const repositoryRoot = git(root, ["rev-parse", "--show-toplevel"]).toString().trim();
    ensure(sourceMatches(result.source, current.currentSource) && !source(repositoryRoot).dirty && result.finishedAt,
      "PR delivery requires a completed run and matching clean source. Commit and push the verified content first.");
    if (requested.facts && !current.applicability) {
      throw new Error(`Cannot publish Groundwork Facts for this run. ${current.problems.join(" ")}`);
    }
  }
  let target;
  let api;
  let delivery;
  if (requested.create) ({ target, api, delivery } = await createTarget(root, requested, saved));
  else {
    target = resolvePullRequest(reference, { cwd: root });
    api = githubAPI(target, { cwd: root });
    if (needsDelivery) {
      const files = await api.paginate(`/repos/${target.owner}/${target.repo}/pulls/${target.number}/files?per_page=100`);
      delivery = preparePRDelivery(root, requested, saved, files);
    }
  }
  const matches = sourceMatches(result.source, current.currentSource) && !current.currentSource.dirty &&
    current.currentSource.revision === target.headSha;
  const receipts = join(directory, "publications");
  mkdirSync(receipts, { recursive: true });
  const receiptPath = join(receipts, `${randomUUID()}.json`);
  let published;
  try {
    published = await publishRecord({ api, target, record, delivery,
      assessment: current.assessment, status: current.assessment.status, sourceMatches: matches,
      links: { decisions: decisionLinks(target, record, target.headSha) } });
    writeJSON(receiptPath, published);
  } catch (error) {
    writeJSON(receiptPath, { status: "error", runId: id, pullUrl: target.url, error: error.message });
    let options = requested.facts ? " --facts" : "";
    if (requested.includePeers) options += " --peers";
    if (requested.delivery) options += ` --delivery ${JSON.stringify(requested.delivery)}`;
    throw new Error(`PR: ${target.url}\nPublication failed: ${error.message}\nRetry: groundwork publish pr ${target.url} --run ${id}${options}`, { cause: error });
  }
  if (published.skipped) {
    console.log(`INCONCLUSIVE — ${published.skipped}`);
    console.log(`PR: ${target.url}`);
    return 2;
  }
  console.log(`${published.publication.status.toUpperCase()} — published run ${id} to ${target.url}`);
  console.log(`Record (${published.transport}): ${published.url}`);
  for (const artifact of published.artifacts.slice(1)) console.log(`${artifact.label}: ${artifact.url}`);
  for (const problem of published.publication.assessment.problems) console.log(`  ${problem}`);
  if (published.superseded) console.log("A newer verification attempt determines the PR commit status.");
  return exitCode(published.publication.status);
}

function terminalStyle(stream = process.stdout) {
  const enabled = !("NO_COLOR" in process.env) &&
    (process.env.FORCE_COLOR ? process.env.FORCE_COLOR !== "0" : Boolean(stream.isTTY));
  const code = open => value => enabled ? `\x1b[${open}m${value}\x1b[0m` : String(value);
  const statusColor = { passed: code(32), failed: code(31), inconclusive: code(33) };
  return {
    bold: code(1), dim: code(2), link: code(36), heading: code(34),
    status: (value, label = value) => (statusColor[value] || statusColor.inconclusive)(label.toUpperCase()),
  };
}

const coverageStatus = { verified: "passed", failed: "failed", unverified: "inconclusive" };

const shortSha = value => value ? value.slice(0, 12) : "no commit recorded";
const statusFromState = { success: "passed", failure: "failed" };

async function viewPR(reference) {
  const target = resolvePullRequest(reference);
  const { pull, records, diagnostics, commitStatus } = await listRecords({ api: githubAPI(target), target });
  const style = terminalStyle();
  const latest = records.find(item => item.current);
  let status = latest?.status || "inconclusive";
  if (latest && commitStatus && commitStatus.state !== "success") status = commitStatus.state === "failure" ? "failed" : "inconclusive";
  const revision = record => `${shortSha(record.run.testedSha || record.run.source?.revision)}${record.run.source?.dirty ? " + local changes" : ""}`;
  console.log(`${style.bold(style.status(status))} — ${latest ? "latest published attempt for this PR head"
    : "No published verification record for the current PR head."}`);
  console.log(`${style.bold(`${target.owner}/${target.repo}#${pull.number || target.number}`)} ${style.dim(`· head ${shortSha(pull.head.sha)}`)} ${style.link(pull.html_url || target.url)}`);
  if (commitStatus && commitStatus.state !== "success") {
    const description = (commitStatus.description || "").replace(/\s*\[gw:[^\]]*\]/g, "").trim();
    console.log(`Latest publication status: ${style.status(statusFromState[commitStatus.state] || "inconclusive")} (${commitStatus.state})${description ? ` — ${description}` : ""}`);
  }
  for (const diagnostic of diagnostics) console.log(`  ${/^PR artifacts are unavailable .*reading comments\.$/.test(diagnostic) ? style.dim(diagnostic) : diagnostic}`);
  if (latest) {
    const { record, publication } = latest;
    console.log(`\n${style.heading("Current PR head record")} ${style.dim(`· tested ${revision(record)} · ${record.run.startedAt || "time unavailable"}`)}`);
    console.log(`  Record: ${style.link(latest.source.url)}`);
    if (publication?.sourceMatches === false) console.log(`  ${style.bold("Source mismatch:")} the tested source did not match the published PR head.`);
    if (record.plan) console.log(`  Goal: ${record.plan.goal}`);
    const passing = record.checks.filter(check => check.status === "passed");
    console.log(`  Checks: ${passing.length}/${record.checks.length} passed`);
    const shown = [...record.checks.filter(check => check.status !== "passed"), ...passing.slice(0, 8)];
    for (const check of shown) {
      const label = check.receipt ? style.dim(` (${check.receipt.disposition})`) : "";
      console.log(`    ${style.status(check.status)} ${check.name}${label}`);
      if (check.status !== "passed") {
        console.log(`      ${check.expect}`);
        if (check.receipt?.reason) console.log(`      ${check.receipt.reason}`);
      }
    }
    if (passing.length > 8) console.log(style.dim(`    … ${passing.length - 8} more passed checks in the record`));
    const coverage = publication?.assessment?.coverage || record.coverage;
    if (coverage.length) {
      const counts = Object.entries(Object.groupBy(coverage, item => item.status)).map(([key, items]) => `${items.length} ${key}`);
      console.log(`  Coverage: ${counts.join(", ")}`);
      for (const item of coverage.filter(entry => entry.status !== "verified")) {
        console.log(`    ${style.status(coverageStatus[item.status] || "inconclusive", item.status)} ${item.id}: ${item.expect}${item.reason ? ` — ${item.reason}` : ""}`);
      }
    }
    for (const gap of new Set([...record.gaps, ...(publication?.assessment?.problems || []), ...latest.diagnostics])) console.log(`  ${style.bold("Gap:")} ${gap}`);
    for (const [path, url] of Object.entries(decisionLinks(target, record, publication?.headSha || pull.head.sha))) {
      console.log(`  Decision: ${path} ${style.link(url)}`);
    }
  }
  const history = records.filter(item => item !== latest);
  if (history.length) console.log(`\n${style.heading("Earlier published records")}`);
  for (const item of history) {
    const failing = item.record.checks.filter(check => check.status !== "passed").length;
    console.log(`  ${item.current ? "CURRENT PR HEAD" : "HISTORICAL"} · ${style.status(item.status)} · ${style.dim(`tested ${revision(item.record)} · ${item.record.run.startedAt || "time unavailable"}`)}` +
      `${failing ? ` · ${failing} not passed` : ""} ${style.link(item.source.url)}`);
  }
  return exitCode(status);
}

function report(root, requestedId) {
  const storage = prepareEvidenceStore(root);
  const id = requestedId || readFileSync(storage.latest, "utf8").trim();
  ensure(/^[a-zA-Z0-9_-]+$/.test(id), "Invalid run identifier.");
  const directory = join(storage.runs, id);
  const result = validateLocalRun(readJSON(join(directory, "result.json")), id);
  const { assessment: evaluated, problems: issues } = reassessRun({ root, directory, source: result.source,
    finishedAt: result.finishedAt, assessment: result });
  const { status } = evaluated;
  console.log(`\n${status.toUpperCase()} — checks from ${result.startedAt}`);
  console.log(`Run: ${id}`);
  console.log(`Source: ${result.source.revision?.slice(0, 12) || "no commit yet"}${result.source.dirty ? " + local changes" : ""} · ${result.source.fingerprint.slice(0, 12)}`);
  for (const check of evaluated.checks) {
    console.log(`  ${check.status.toUpperCase()} ${check.name}: ${check.expect}`);
    if (check.receipt) console.log(`    ${check.receipt.disposition.toUpperCase()}: ${check.receipt.reason}${check.receipt.id ? ` (receipt ${check.receipt.id})` : ""}`);
    if (check.reason) console.log(`    ${check.reason}`);
    console.log(`    Log: ${relative(root, join(directory, check.log))}`);
    for (const artifact of check.artifacts) console.log(`    Evidence: ${relative(root, join(directory, artifact.path))}`);
    if (check.trials?.length > 1) console.log(`    Trials: ${check.trials.filter(trial => trial.status === "passed").length}/${check.trials.length} passed`);
    if (check.comparison) console.log(`    Comparison: ${check.comparison.status} — ${check.comparison.reason}`);
    for (const metric of check.comparison?.measurements || []) {
      if (metric.baseline !== undefined) console.log(`    ${metric.name}: ${metric.baseline} → ${metric.candidate} ${metric.unit} (${metric.regressionPercent.toFixed(2)}% regression)`);
    }
  }
  if (result.plan) {
    console.log(`Goal: ${result.plan.goal}`);
    for (const item of evaluated.coverage) console.log(`  ${item.status.toUpperCase()} ${item.id}: ${item.expect}${item.reason ? ` — ${item.reason}` : ""}`);
  }
  if (result.context && Object.keys(result.context).length) console.log(`Context: ${JSON.stringify(result.context)}`);
  for (const issue of issues) console.log(`  ${issue}`);
  if (result.selection?.unmappedPaths?.length) console.log(`Unmapped changed paths: ${result.selection.unmappedPaths.join(", ")}`);
  if (result.selection?.uncoveredBehaviours?.length) console.log(`Behaviours without mapped checks: ${result.selection.uncoveredBehaviours.join(", ")}`);
  if (result.omitted.length) console.log(`Not selected: ${result.omitted.join(", ")}`);
  console.log(`Report: ${relative(root, join(directory, "result.json"))}`);
  if (existsSync(join(directory, "report.md"))) console.log(`Record: ${relative(root, join(directory, "report.md"))}`);
  return exitCode(status);
}

function options(args) {
  const value = { names: [], plan: null, changed: null, base: null, trace: null, fresh: false };
  for (let index = 0; index < args.length; index++) {
    const arg = args[index];
    if (["--plan", "--changed", "--base", "--trace"].includes(arg)) {
      const key = arg.slice(2);
      ensure(!value[key] && text(args[index + 1]) && !args[index + 1].startsWith("--"), `${arg} needs one value.`);
      value[key] = args[++index];
    } else if (arg === "--fresh") {
      value.fresh = true;
    } else {
      ensure(!arg.startsWith("--"), `Unknown option: ${arg}`);
      value.names.push(arg);
    }
  }
  return value;
}

function guide(root, query) {
  const config = loadConfig(root);
  const entries = catalogue(config, query);
  for (const item of entries) {
    console.log(`${item.id} (${item.type}) — ${item.description}`);
    if (item.entry) console.log(`  Entry: ${item.entry}`);
    if (item.guide) console.log(`  Guide: ${item.guide}`);
    console.log(`  Paths: ${item.paths.join(", ") || "all"}\n  Checks: ${item.checks.join(", ") || "not mapped yet"}`);
  }
  if (!entries.length) console.log("No matching catalogue entries. The agent records behaviours and invariants in .groundwork/verify.d/<feature>.json.");
  const issues = catalogueIssues(config, root, entries.map(item => item.id));
  for (const issue of issues) console.log(`  ${issue}`);
  return issues.length ? 2 : 0;
}

function map(root, args) {
  for (const arg of args) ensure(!arg.startsWith("-"), `Unknown option: ${arg}`);
  const config = loadConfig(root);
  const rendered = renderMap(config, args.join(" "));
  console.log(rendered.text);
  const issues = catalogueIssues(config, root, rendered.ids);
  for (const issue of issues) console.log(`  ${issue.replace(/\s+/g, " ").trim()}`);
  return issues.length ? 2 : 0;
}

async function run(root, requested, planInput) {
  const config = loadConfig(root);
  const task = requested.plan ? validatePlan(planInput) : null;
  const agentTrace = selectedTrace(root, requested.trace);
  const changes = requested.changed ? changedFiles(root, requested.changed) : null;
  const selection = selectChecks(config, { names: requested.names, changedPaths: changes, plan: task });
  ensure(selection.names.length > 0, "No checks selected. The agent must record a real check in .groundwork/verify.d/<feature>.json or choose a mapped behaviour.");
  const plan = withInvariants(task, config, selection.invariants);
  const ids = [...new Set([...selection.names.flatMap(name => config.checks[name].covers), ...selection.invariants])];
  const id = `${new Date().toISOString().replace(/[:.]/g, "-")}_${randomUUID().slice(0, 8)}`;
  const storage = prepareEvidenceStore(root);
  const result = {
    version: 2, id, kind: "local", startedAt: new Date().toISOString(), finishedAt: null, source: source(root),
    projectPath: relative(git(root, ["rev-parse", "--show-toplevel"]).toString().trim(), root).split(sep).join("/"),
    runner: { runtime: process.versions.bun ? "bun" : "node", version: process.versions.bun || process.version,
      platform: process.platform, architecture: process.arch },
    selection, omitted: selection.omitted, agentTrace, factsCatalogue: factsCatalogue(config),
    ...assess({ plan, checks: selection.names.map(name => pendingCheck(name, config.checks[name])), problems: catalogueIssues(config, root, ids),
      context: { ...config.context, runnerPlatform: process.platform, runnerArchitecture: process.arch } }),
  };
  const directory = join(storage.runs, id);
  mkdirSync(directory, { recursive: true });
  const path = join(directory, "result.json");
  const save = () => {
    Object.assign(result, assess(result));
    if (!result.finishedAt && result.status === "passed") result.status = "inconclusive";
    writeJSON(path, result);
    writeFileSync(join(directory, "report.md"), renderRecord(localRecord(result)));
  };
  save();
  writeFileSync(storage.latest, `${id}\n`);
  const controller = new AbortController();
  const interrupt = () => controller.abort();
  process.once("SIGINT", interrupt);
  process.once("SIGTERM", interrupt);
  try {
    const execution = await runChecks({ root, directory, checks: config.checks, names: selection.names, plan,
      base: requested.base, fresh: requested.fresh, context: result.context, signal: controller.signal,
      onUpdate(checks, observations) { result.checks = checks; result.observations = observations; save(); } });
    result.checks = execution.checks;
    result.observations = execution.observations;
    result.problems.push(...execution.problems);
    if (!controller.signal.aborted) result.finishedAt = new Date().toISOString();
  } catch (error) {
    result.problems.push(error.message);
  } finally {
    process.removeListener("SIGINT", interrupt);
    process.removeListener("SIGTERM", interrupt);
    save();
  }
  return report(root, id);
}

async function main() {
  const [command, ...args] = process.argv.slice(2);
  if (command === "trace") return trace(args);
  if (command === "mutate") {
    ensure(args.length === 1 && text(args[0]) && !args[0].startsWith("-"), "Use groundwork mutate <spec.json>.");
    ensure(text(process.env.GROUNDWORK_EVIDENCE_DIR) && text(process.env.GROUNDWORK_SOURCE_DIR),
      "Run groundwork mutate inside a Groundwork verification driver.");
    const { runMutations } = await import("../../lib/mutations.mjs");
    await runMutations(projectRoot(), args[0]);
    return;
  }
  if (command === "view" && args[0] === "pr") {
    ensure(args.length <= 2, "Use groundwork view pr [number-or-url].");
    process.exitCode = await viewPR(args[1]);
    return;
  }
  if (command === "facts") {
    const requested = publicationOptions(command, args);
    process.exitCode = await previewFacts(projectRoot(), requested);
    return;
  }
  if (["publish", "create"].includes(command) && args[0] === "pr") {
    const requested = publicationOptions(command, args.slice(1));
    process.exitCode = await publishPR(projectRoot(), requested);
    return;
  }
  const requested = command === "verify" ? options(args) : null;
  const planInput = requested?.plan ? readJSON(resolve(requested.plan)) : null;
  let portalRoot = process.cwd();
  if (command === "init" && args.length <= 1) portalRoot = init(args[0]);
  else if (command === "verify" || command === "map" ||
    (command === "view" && (args[0] === "guide" || (args[0] === "report" && args.length <= 2)))) {
    portalRoot = projectRoot();
    prepareProject(portalRoot);
  } else { try { portalRoot = projectRoot(); } catch { /* An unadopted directory has an empty portal. */ } }
  await ensurePortal(portalRoot);
  if (!command || ["help", "--help", "-h"].includes(command)) {
    console.log(help);
  } else if (command === "install" && args.length === 0) {
    install();
  } else if (command === "update" && args.length === 0) {
    process.env.GROUNDWORK_PORTAL = "0"; // The nested installer runs from home; keep this invocation's project portal.
    updatePackage(packageRoot);
  } else if (command === "init" && args.length <= 1) {
    console.log("Project metadata is ready. The agent maintains feature guides and checks in .groundwork/guides/ and .groundwork/verify.d/.");
  } else if (command === "verify") {
    process.exitCode = await run(portalRoot, requested, planInput);
  } else if (command === "view" && args.length <= 2 && args[0] === "report") {
    process.exitCode = report(portalRoot, args[1]);
  } else if (command === "view" && args[0] === "guide") {
    process.exitCode = guide(portalRoot, args.slice(1).join(" "));
  } else if (command === "map") {
    process.exitCode = map(portalRoot, args);
  } else {
    throw new Error(`Unknown command or arguments.\n${help}`);
  }
}

try { await main(); } catch (error) {
  console.error(`INCONCLUSIVE — ${error.message}`);
  process.exitCode = 2;
}
