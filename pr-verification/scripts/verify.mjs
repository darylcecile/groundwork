import { randomUUID } from "node:crypto";
import { appendFileSync, cpSync, mkdirSync, readFileSync,
  readdirSync, realpathSync, writeFileSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { catalogue, catalogueIssues, hasConfig, loadConfig, parseConfig, selectChecks } from "../../lib/config.mjs";
import { factsCatalogue } from "../../lib/facts-catalogue.mjs";
import { groundworkPath } from "../../lib/layout.mjs";
import { prepareProject } from "../../lib/migration.mjs";
import { assess, capture, ensure, readJSON, refreshEvidence, safePath, validatePlan, withInvariants, within, writeJSON } from "../../lib/model.mjs";
import { renderRecord } from "../../lib/report.mjs";
import { changedFiles, executeCommand, git, runChecks, source } from "../../lib/runner.mjs";
import { prepareEvidenceStore } from "../../lib/store.mjs";
import { phaseLog, toolEvents } from "./agent-trace.mjs";
import { inspectAgent, makePRRecord, verdict, verificationFrontier } from "./report.mjs";

const repository = resolve(process.env.PR_VERIFY_REPOSITORY || process.cwd());
const projectDirectory = resolve(repository, process.env.PR_VERIFY_DIRECTORY || ".");
const id = `pr-${randomUUID()}`;
const facts = process.env.PR_VERIFY_FACTS === "true";
const trace = [];
let output;
let initialized = false;
const pending = log => ({ status: "inconclusive", exitCode: null, durationMs: 0, log });
const result = {
  version: 2, id, kind: "pr", startedAt: new Date().toISOString(), finishedAt: null,
  runner: { runtime: process.versions.bun ? "bun" : "node", version: process.versions.bun || process.version,
    platform: process.platform, architecture: process.arch, workflowRun: process.env.GITHUB_RUN_ID || null,
    workflowAttempt: process.env.GITHUB_RUN_ATTEMPT || null },
  repository: process.env.GITHUB_REPOSITORY || "unknown", pullRequest: 0, headSha: "unknown", testedSha: null,
  projectPath: relative(repository, projectDirectory).split(sep).join("/"),
  planning: pending("planning.log"), verification: assess({ problems: ["A verification plan is not available."] }),
  status: "inconclusive", setup: pending("setup.log"), checks: pending("checks.log"),
  agent: { execution: pending("agent.log"), summary: "Behaviour verification has not completed.", checks: [], gaps: [] },
  ...(process.env.PR_VERIFY_DELIVERY ? { deliveryStaging: { status: "pending" } } : {}),
  problems: [],
};

function save() {
  result.status = verdict(result);
  if (!result.finishedAt && result.status === "passed") result.status = "inconclusive";
  writeJSON(join(output, "result.json"), result);
  const record = makePRRecord(result);
  writeFileSync(join(output, "report.md"), renderRecord(record));
  if (!process.env.GITHUB_OUTPUT) return;
  // Facts publication requires the downloaded result. Keep the job output small.
  for (const check of record.checks) {
    for (const trial of [...(check.trials || []), ...(check.baseline || [])]) {
      delete trial.facts;
      delete trial.result;
    }
  }
  const compact = { ...result, factsCatalogue: undefined, verification: { ...result.verification, checks: record.checks } };
  appendFileSync(process.env.GITHUB_OUTPUT, `result=${JSON.stringify(compact)}\n`);
}

async function agent(phase, prompt, cwd) {
  console.log(`\nStarting ${phase}`);
  const events = facts ? toolEvents(phase) : null;
  const flags = facts ? ["--output-format", "json"] : ["--silent", "--share", join(output, `${phase}-session.md`)];
  const execution = await executeCommand({ command: "copilot", args: [
    "--prompt", prompt, ...flags, "--no-ask-user", "--allow-all-tools", "--allow-all-urls",
    "--add-dir", output, "--disable-builtin-mcps", "--no-auto-update",
    "--secret-env-vars=COPILOT_GITHUB_TOKEN",
  ], cwd, directory: output, log: `${phase}.log`, phase: "tool", onPrivateStdoutLine: events?.line,
  env: { ...process.env, GITHUB_OUTPUT: "", PR_VERIFY_OUTPUT: output, GROUNDWORK_AGENT_PHASE: phase,
    GROUNDWORK_PLAN: join(output, "plan.json"), GROUNDWORK_EVIDENCE_DIR: join(output, "agent") } });
  if (!events) return execution;
  const steps = events.trace();
  trace.push(...steps);
  const { log, reason } = phaseLog(phase, steps, execution);
  writeFileSync(join(output, execution.log), log);
  return { ...execution, reason, logHash: capture(output, execution.log).sha256 };
}

try {
  const cwd = within(repository, projectDirectory);
  let planInput;
  let planInputError;
  if (process.env.PR_VERIFY_PLAN) {
    try {
      ensure(safePath(process.env.PR_VERIFY_PLAN), "The plan input must be a relative file within the project.");
      planInput = readJSON(within(cwd, resolve(cwd, process.env.PR_VERIFY_PLAN)));
    } catch (error) { planInputError = error; }
  }
  if (!planInputError) prepareProject(cwd);
  const storage = prepareEvidenceStore(cwd);
  output = resolve(process.env.PR_VERIFY_OUTPUT || join(storage.runs, id));
  mkdirSync(output, { recursive: true });
  const actualOutput = realpathSync(output);
  const actualRepository = realpathSync(repository);
  const localRuns = groundworkPath(cwd, "runs");
  const outsideRepository = actualOutput !== actualRepository && !actualOutput.startsWith(`${actualRepository}${sep}`);
  ensure(outsideRepository || actualOutput.startsWith(`${localRuns}${sep}`),
    "Keep evidence in a fresh .groundwork/runs/ subdirectory or outside the repository checkout.");
  ensure(readdirSync(output).length === 0, "Use an empty evidence directory for each verification run.");
  initialized = true;
  mkdirSync(join(output, "agent"));
  save();
  const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, "utf8"));
  const pull = event.pull_request;
  ensure(pull && Number.isInteger(pull.number) && typeof pull.head?.sha === "string", "Call this workflow from a pull_request event.");
  result.pullRequest = pull.number;
  result.headSha = pull.head.sha;
  ensure(pull.head.repo?.full_name === result.repository, "This version verifies PR branches within the importing repository.");
  if (planInputError) throw planInputError;
  const commands = { setup: process.env.PR_VERIFY_SETUP || "", checks: process.env.PR_VERIFY_CHECKS || "" };
  const config = hasConfig(cwd) ? loadConfig(cwd) : parseConfig({ checks: {} });
  ensure(commands.checks.trim() || Object.keys(config.checks).length, "Provide workflow checks or have the agent configure project checks in .groundwork/verify.d/.");
  const artifacts = (process.env.PR_VERIFY_ARTIFACTS || "").split(/\r?\n/).map(path => path.trim().replace(/\/+$/, "")).filter(Boolean);
  ensure(artifacts.every(safePath), "Artifact paths must name files or directories within the project; globs and parent paths are not supported.");
  const excluded = artifacts.map(path => relative(actualRepository, resolve(cwd, path)));
  result.testedSha = git(repository, ["rev-parse", "HEAD"]).toString().trim();
  const before = source(repository, excluded);
  result.source = before;
  const comparisonSha = git(repository, ["rev-parse", "HEAD^1"], true)?.toString().trim() || null;
  const changes = comparisonSha ? changedFiles(cwd, comparisonSha) : null;
  let configuredName = "configured-checks";
  while (Object.hasOwn(config.checks, configuredName)) configuredName += "-workflow";
  if (commands.checks.trim()) {
    const matching = Object.entries(config.checks).find(([, check]) => check.command === commands.checks);
    if (matching) configuredName = matching[0];
    else config.checks[configuredName] = parseConfig({ checks: {
      [configuredName]: { command: commands.checks, expect: "The configured project verification commands pass" },
    } }).checks[configuredName];
  }
  result.factsCatalogue = factsCatalogue(config);
  const suggested = selectChecks(config, { changedPaths: changes });
  const contextPath = join(output, "context.json");
  const context = {
    repository: result.repository, pullRequest: pull.number, title: pull.title || "", description: pull.body || "",
    headSha: pull.head.sha, testedSha: result.testedSha,
    comparisonSha, changedPaths: changes, workingDirectory: cwd, commands, artifacts,
    catalogue: catalogue(config), availableChecks: config.checks, suggested,
    environment: { ...config.context, runnerPlatform: process.platform, runnerArchitecture: process.arch },
  };
  writeJSON(contextPath, context);
  const planPath = join(output, "plan.json");
  let taskPlan = null;
  if (process.env.PR_VERIFY_PLAN) {
    taskPlan = validatePlan(planInput);
    writeFileSync(join(output, "planning.log"), "Using the supplied verification plan.\n");
    result.planning = { status: "passed", exitCode: 0, durationMs: 0, log: "planning.log" };
  } else if (process.env.GITHUB_ACTIONS === "true" && !process.env.COPILOT_GITHUB_TOKEN) {
    result.agent.gaps.push("COPILOT_TOKEN is unavailable. Configure a Copilot credential in the importing repository.");
  } else {
    const prompt = `${readFileSync(new URL("../prompts/plan.md", import.meta.url), "utf8")}\n\nPR context: ${contextPath}\nWrite plan: ${planPath}\n`;
    result.planning = await agent("planning", prompt, cwd);
    if (result.planning.status === "passed") {
      try { taskPlan = validatePlan(readJSON(planPath)); }
      catch (error) { result.problems.push(`The verification plan is invalid: ${error.message}`); }
    }
  }
  if (!taskPlan) result.problems.push("A complete verification plan is unavailable.");
  const selectionConfig = commands.checks.trim() ? { ...config,
    invariants: Object.fromEntries(suggested.invariants.map(id => [id, config.invariants[id]])),
  } : config;
  const selected = selectChecks(selectionConfig, {
    names: commands.checks.trim() ? [configuredName] : [],
    changedPaths: commands.checks.trim() ? null : changes, plan: taskPlan,
  });
  const selection = { ...suggested, names: selected.names, omitted: selected.omitted, reasons: selected.reasons };
  const { names } = selection;
  const plan = taskPlan ? withInvariants(taskPlan, config, selection.invariants) : null;
  if (plan) writeJSON(planPath, plan);
  const originalPlan = plan ? readFileSync(planPath, "utf8") : null;
  result.selection = selection;
  result.problems.push(...catalogueIssues(config, cwd, [...new Set([...names.flatMap(name => config.checks[name].covers), ...selection.invariants])]));
  result.verification = assess({ plan, problems: result.problems, context: context.environment });
  save();
  const commandEnv = { ...process.env, PR_VERIFY_OUTPUT: output };
  delete commandEnv.COPILOT_GITHUB_TOKEN;
  delete commandEnv.GITHUB_OUTPUT;
  result.setup = commands.setup.trim() ? await executeCommand({ command: "bash",
    args: ["--noprofile", "--norc", "-eo", "pipefail", "-c", commands.setup], cwd, env: commandEnv,
    directory: output, log: "setup.log", phase: "setup" }) : { status: "passed", exitCode: 0, durationMs: 0, log: "setup.log" };
  if (!commands.setup.trim()) writeFileSync(join(output, "setup.log"), "No setup command requested.\n");
  let configured = { checks: [], observations: [], problems: [] };
  if (result.setup.status === "passed") {
    const base = process.env.PR_VERIFY_COMPARE_BASE === "true" ? comparisonSha : null;
    if (process.env.PR_VERIFY_COMPARE_BASE === "true" && !base) result.problems.push("The baseline revision is unavailable.");
    configured = await runChecks({ root: cwd, directory: output, checks: config.checks, names, plan,
      base, context: context.environment, env: commandEnv, excluded: artifacts,
      onUpdate(checks, observations) {
        result.verification = assess({ plan, checks, observations, problems: result.problems, context: context.environment });
        save();
      } });
    const checked = assess({ checks: configured.checks, observations: configured.observations, problems: configured.problems });
    result.checks = { status: checked.status, exitCode: checked.status === "passed" ? 0 : checked.status === "failed" ? 1 : 2,
      durationMs: configured.checks.reduce((total, check) => total + check.durationMs, 0), log: "checks.log" };
    writeFileSync(join(output, "checks.log"), configured.checks.map(check => `${check.name}: ${check.status}\n${readFileSync(join(output, check.log), "utf8")}`).join("\n"));
  } else result.problems.push("Project setup failed; the configured checks could not run.");
  result.problems.push(...configured.problems);
  result.verification = assess({ plan, ...configured, problems: result.problems, context: context.environment });
  save();
  const frontier = verificationFrontier(result.verification);
  writeJSON(contextPath, { ...context, selection, setup: result.setup, checks: result.checks, verification: result.verification, frontier });
  if (frontier.complete) {
    const reason = "All planned requirements are verified by completed checks and evidence; no further agent verification is required.";
    result.agent.execution = { status: "passed", exitCode: 0, durationMs: 0, log: "agent.log", skipped: "complete", reason };
    result.agent.summary = reason;
    writeFileSync(join(output, "agent.log"), `${reason}\n`);
  } else if (plan && !(process.env.GITHUB_ACTIONS === "true" && !process.env.COPILOT_GITHUB_TOKEN)) {
    const prompt = `${readFileSync(new URL("../prompts/verify.md", import.meta.url), "utf8")}\n\nPR context: ${contextPath}\nFrozen verification plan: ${planPath}\nEvidence directory: ${output}\nWrite report: ${join(output, "agent.json")}\n`;
    result.agent.execution = await agent("agent", prompt, cwd);
  } else if (plan) {
    result.agent.gaps.push("COPILOT_TOKEN is unavailable. Configure a Copilot credential in the importing repository.");
  }
  for (const path of artifacts) {
    try {
      const source = within(cwd, resolve(cwd, path));
      ensure(source !== actualOutput && !actualOutput.startsWith(`${source}${sep}`) && !source.startsWith(`${actualOutput}${sep}`),
        "Artifact path overlaps the evidence directory.");
      cpSync(source, join(output, "project", path), {
        recursive: true, dereference: true,
        filter: file => { within(cwd, file); return true; },
      });
    } catch (error) {
      result.problems.push(`Could not collect ${path}: ${error.message}`);
    }
  }
  if (result.agent.execution.status === "passed" && !result.agent.execution.skipped) {
    try { Object.assign(result.agent, inspectAgent(join(output, "agent.json"), output)); }
    catch (error) { result.agent.gaps.push(`The agent report is unavailable or invalid: ${error.message}`); }
  } else if (result.agent.execution.status !== "passed" && !result.agent.gaps.length) {
    const gap = facts ? result.agent.execution.reason || "The verification agent did not start. Check the verification plan."
      : "The agent did not finish successfully; inspect agent.log.";
    result.agent.gaps.push(gap);
  }
  if (plan) {
    let currentPlan;
    try { currentPlan = readFileSync(planPath, "utf8"); } catch { currentPlan = null; }
    if (currentPlan !== originalPlan) {
      result.problems.push("The verification plan was changed during execution; its original requirements were retained.");
      writeJSON(planPath, plan);
    }
  }
  const after = source(repository, excluded);
  if (after.fingerprint !== before.fingerprint || after.revision !== before.revision) result.problems.push("The checked-out source changed during verification. These observations do not verify the original proposed change.");
  const retained = refreshEvidence(output, configured.checks, [...configured.observations, ...(result.agent.observations || [])]);
  result.problems.push(...retained.problems);
  result.verification = assess({ plan, ...retained,
    problems: [...result.problems, ...result.agent.gaps], context: context.environment });
  result.finishedAt = new Date().toISOString();
  if (facts) {
    try { writeJSON(join(output, "agent-trace.json"), { runId: id, trace }); }
    catch { console.warn("Could not save tool activity for Groundwork Facts."); }
  }
  if (process.env.PR_VERIFY_DELIVERY) {
    try {
      ensure(safePath(process.env.PR_VERIFY_DELIVERY), "The delivery brief must be a project-relative JSON file.");
      const brief = readJSON(within(cwd, resolve(cwd, process.env.PR_VERIFY_DELIVERY)));
      writeJSON(join(output, "delivery-brief.json"), brief);
      result.deliveryStaging = { status: "staged" };
    } catch (error) {
      result.deliveryStaging = { status: "error", error: `Could not stage the requested delivery brief: ${error.message}` };
      console.error(result.deliveryStaging.error);
    }
  }
  save();
} catch (error) {
  result.problems.push(error.message);
  console.error(error.message);
  if (initialized) save();
}
console.log(`\nFinal verification: ${result.status}. Evidence: ${output}`);
process.exitCode = result.status === "passed" ? 0 : result.status === "failed" ? 1 : 2;
