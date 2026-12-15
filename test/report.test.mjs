import { afterEach, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseConfig } from "../lib/config.mjs";
import { assess, capture, validatePlan } from "../lib/model.mjs";
import { receiptRecipe } from "../lib/receipts.mjs";
import { makeRecord, parseRecord, reassessRun, renderRecord, validateLocalRun, validateRecord } from "../lib/report.mjs";
import { source } from "../lib/runner.mjs";
import { deliveryMetrics, prepareDelivery, validateDelivery } from "../lib/pr-delivery.mjs";

const directories = [];
afterEach(() => { for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true }); });
const temporary = () => {
  const directory = mkdtempSync(join(process.env.VERIFY_TEST_TMPDIR || tmpdir(), "groundwork-report-"));
  directories.push(directory);
  return directory;
};
const hash = "a".repeat(64);
const run = () => ({ kind: "local", id: "local-run", startedAt: "2026-11-16T10:00:00Z", finishedAt: "2026-11-16T10:00:01Z",
  source: { identityVersion: 2, revision: "abc123", fingerprint: hash, dirty: false },
  selection: { names: ["check"], reasons: { check: ["plan requirement: works", "required"] }, omitted: [] },
  runner: { platform: "test", architecture: "test" }, context: { fixture: "small" } });
const check = (status = "passed") => ({ name: "check", command: "printf 'ready\\n'", expect: "The behaviour works", covers: ["feature"],
  status, exitCode: status === "passed" ? 0 : status === "failed" ? 1 : null, durationMs: 1,
  log: "check/output.log", logHash: hash, artifacts: [] });
const plan = review => validatePlan({ goal: "Verify the change", requirements: [{ id: "works", expect: "The behaviour works",
  checks: ["check"], behaviours: ["feature"], ...(review ? { review: true } : {}) }], decisions: [".groundwork/decisions/design.md"] });
const observation = () => ({ id: "driver.check.1.review", covers: ["works"], status: "passed", observed: "The output was inspected.",
  kind: "review", evidence: [{ path: "check/inspection.txt", sha256: hash }], producer: "driver", check: "check", trial: 1 });

test("compact records roundtrip exact commands, bindings, review coverage, and receipt provenance", () => {
  const executed = { ...check(), command: "printf '<!-- --> & <ready>\\n'", receipt: {
    disposition: "reused", reason: "Matching completed receipt.", id: "receipt-1", key: hash,
    run: "earlier-run", startedAt: "2026-11-15T10:00:00Z", recordedAt: "2026-11-15T10:00:01Z",
    source: run().source, reusable: true, executionDurationMs: 40,
  } };
  const assessment = assess({ plan: plan(true), checks: [executed], observations: [observation()] });
  const record = makeRecord({ run: run(), assessment });
  const markdown = renderRecord(record);
  const parsed = parseRecord(markdown);
  expect(parsed).toEqual({ record, publication: null });
  expect(parsed.record.checks[0]).toMatchObject({ command: executed.command, reasons: ["plan requirement: works", "required"],
    requirements: ["works"], receipt: executed.receipt });
  expect(parsed.record.coverage[0]).toMatchObject({ id: "works", status: "verified", review: true });
  expect(markdown).toContain("Reused: Matching completed receipt");
  expect(markdown).toContain("review required");
  expect(markdown).toContain("### Decisions");
  executed.receipt.source.dirty = true;
  expect(record.checks[0].receipt.source.dirty).toBe(false);
});

test("records retain failed and incomplete outcomes and a missing review gate", () => {
  const failed = makeRecord({ run: run(), assessment: assess({ plan: plan(true), checks: [check("failed")] }) });
  expect(parseRecord(renderRecord(failed)).record.status).toBe("failed");
  expect(failed.coverage[0]).toMatchObject({ status: "failed", review: true });
  expect(failed.gaps.join(" ")).toContain("evidence-backed review");

  const passing = assess({ plan: plan(false), checks: [check()] });
  const progress = makeRecord({ run: { ...run(), finishedAt: null }, assessment: passing });
  expect(progress.status).toBe("inconclusive");
  expect(progress.gaps).toContain("The selected run did not finish.");
  const outer = makeRecord({ run: { ...run(), kind: "pr" }, assessment: passing, status: "inconclusive",
    stages: [{ name: "Setup", status: "inconclusive", reason: "Environment unavailable." }] });
  expect(outer.status).toBe("inconclusive");
  expect(outer.gaps).toContain("Setup: Environment unavailable.");
  const early = makeRecord({ run: { kind: "pr", id: "early", finishedAt: null } });
  expect(parseRecord(renderRecord(early)).record).toMatchObject({ status: "inconclusive", checks: [], run: { source: null } });
});

test("records retain measured trial samples and context for delivery charts", () => {
  const measured = { ...check(), durationMs: 9000, measurements: [{ name: "render", value: 12, unit: "ms" }],
    trials: [10, 14].map((value, index) => ({ index: index + 1, status: "passed", context: { fixture: "small", viewport: "390x844" },
      measurements: [{ name: "render", value, unit: "ms" }] })),
    comparison: { status: "passed", reason: "Compare median operation time.", measurements: [{ name: "render", unit: "ms", status: "passed",
      baseline: 20, candidate: 12, baselineSamples: [18, 22], candidateSamples: [10, 14], regressionPercent: -40 }] } };
  const record = makeRecord({ run: run(), assessment: assess({ checks: [measured] }) });
  expect(parseRecord(renderRecord(record)).record.checks[0].trials).toEqual(measured.trials);
  expect(deliveryMetrics(record)).toEqual([{ check: "check", name: "render", label: "check: render", unit: "ms", after: 12, before: 20,
    samples: [10, 14], baselineSamples: [18, 22], context: { fixture: "small", viewport: "390x844", "Recorded metric comparison": "passed" } }]);
  expect(deliveryMetrics(makeRecord({ run: run(), assessment: assess({ checks: [check()] }) }))).toEqual([]);
});

function sizeRecord() {
  const measured = { ...check(), name: "sizes", durationMs: 9000, context: { runtime: "bun" },
    measurements: [{ name: "portal-browser-bytes-after", value: 999, unit: "bytes" }],
    trials: [[100, 60], [80, 0], [120, 50]].map(([before, after], index) => ({ index: index + 1, status: "passed",
      context: { viewport: "390x844" }, measurements: [
        { name: "portal-browser-bytes-before", value: before, unit: "bytes" },
        { name: "portal-browser-bytes-after", value: after, unit: "bytes" },
      ] })) };
  const unrelated = { ...check(), name: "required", measurements: [{ name: "portal-browser-bytes-after", value: 700, unit: "bytes" }] };
  return makeRecord({ run: run(), assessment: assess({ checks: [measured, unrelated] }) });
}

const sizeSelection = () => [{ check: "sizes", name: "portal-browser-bytes-after", label: "Browser assets",
  before: { check: "sizes", name: "portal-browser-bytes-before" } }];

const deliveryBrief = () => ({ version: 1, title: "Deliver recorded evidence", summary: "Show the measured changes.", why: "Reviewers need the recorded evidence.",
  changes: ["Publish the selected measurements."], limitations: [], visuals: [],
  chapters: [{ title: "Read the change", summary: "Review the updated implementation.", files: ["src/current.ts"], visuals: [] }] });

test("metric selection pairs authoritative raw medians and keeps check identities separate from labels", () => {
  const record = sizeRecord();
  expect(deliveryMetrics(record)).toHaveLength(3);
  expect(deliveryMetrics(record, sizeSelection())).toEqual([{ check: "sizes", name: "portal-browser-bytes-after", label: "Browser assets",
    unit: "bytes", before: 100, after: 50, samples: [60, 0, 50], baselineSamples: [100, 80, 120],
    context: { fixture: "small", runtime: "bun", viewport: "390x844" } }]);
  expect(deliveryMetrics(record, [{ check: "required", name: "portal-browser-bytes-after" }])).toEqual([
    { check: "required", name: "portal-browser-bytes-after", label: "required: portal-browser-bytes-after", unit: "bytes", after: 700,
      samples: [700], context: { fixture: "small" } },
  ]);
});

test("metric references must identify one retained group", () => {
  const record = sizeRecord();
  expect(() => deliveryMetrics(record, [{ check: "missing", name: "portal-browser-bytes-after" }])).toThrow("Retained metric was not found");
  const selection = sizeSelection();
  selection[0].before.name = "missing";
  expect(() => deliveryMetrics(record, selection)).toThrow("Retained metric was not found");

  const trials = (units, fixtures) => units.map((unit, index) => ({ status: "passed", context: { fixture: fixtures[index] },
    measurements: [{ name: "render", value: index + 1, unit }] }));
  const ambiguous = makeRecord({ run: run(), assessment: assess({ checks: [
    { ...check(), name: "contexts", trials: trials(["ms", "ms"], ["small", "large"]) },
    { ...check(), name: "units", trials: trials(["ms", "s"], ["small", "small"]) },
  ] }) });
  for (const name of ["contexts", "units"]) {
    expect(() => deliveryMetrics(ambiguous, [{ check: name, name: "render" }])).toThrow("Retained metric is ambiguous");
  }
});

test("explicit metric pairs require compatible units and workload context", () => {
  const current = { ...check(), name: "current", measurements: [{ name: "size", value: 50, unit: "bytes" }] };
  const selection = [{ check: "current", name: "size", before: { check: "baseline", name: "size" } }];
  for (const [unit, context, message] of [["KiB", { fixture: "small" }, "same unit"], ["bytes", { fixture: "large" }, "same workload context"]]) {
    const baseline = { ...check(), name: "baseline", context, measurements: [{ name: "size", value: 100, unit }] };
    const record = makeRecord({ run: run(), assessment: assess({ checks: [current, baseline] }) });
    expect(() => deliveryMetrics(record, selection)).toThrow(message);
  }
});

test("delivery preserves an omitted report format and accepts only retained metric references", () => {
  const brief = deliveryBrief();
  expect(validateDelivery(brief, ["src/current.ts"])).toEqual(brief);
  for (const reportFormat of ["html", "markdown"]) {
    expect(validateDelivery({ ...brief, reportFormat }, ["src/current.ts"]).reportFormat).toBe(reportFormat);
  }
  expect(() => validateDelivery({ ...brief, reportFormat: null }, ["src/current.ts"])).toThrow("Choose one reportFormat");
  expect(() => validateDelivery({ ...brief, metrics: [{ check: "sizes", name: "size", after: 50 }] }, ["src/current.ts"]))
    .toThrow("Each delivery metric needs check and name");
  expect(() => validateDelivery({ ...brief, metrics: [{ check: "sizes", name: "size", before: { check: "sizes", name: "old-size", value: 100 } }] }, ["src/current.ts"]))
    .toThrow("A metric before reference needs only check and name");
});

test.each(["check", "observation"])("delivery with retained %s images requires an explicit current visual", source => {
  const image = { path: "ui/current.png", sha256: hash };
  const executed = check();
  const observations = [];
  if (source === "check") executed.artifacts.push(image);
  else observations.push({ ...observation(), evidence: [image] });
  const record = makeRecord({ run: run(), assessment: assess({ checks: [executed], observations }) });
  const frozen = structuredClone(record);
  const brief = { ...deliveryBrief(), limitations: ["No pre-change UI capture exists."], metrics: [] };
  expect(() => prepareDelivery({ brief, record, directory: temporary(), changedPaths: ["src/current.ts"] }))
    .toThrow(/Delivery is incomplete.*Select an inspected current image.*before image is optional/);
  expect(record).toEqual(frozen);
  expect(record.status).toBe("passed");
});

test("delivery renders only selected measurements and an empty selection omits the metrics artifact", async () => {
  const record = sizeRecord();
  const target = { host: "github.com", owner: "example", repo: "project", headSha: "b".repeat(40) };
  const pull = { base: { sha: "a".repeat(40) } };
  const prepare = metrics => prepareDelivery({ brief: { ...deliveryBrief(), metrics }, record, directory: temporary(), changedPaths: ["src/current.ts"] });
  const omitted = prepare([]);
  expect(omitted.reportFormat).toBeUndefined();
  expect((await omitted.build({ api: {}, target, pull })).artifacts.map(artifact => artifact.name)).toEqual(["groundwork-walkthrough"]);
  const selected = await prepare(sizeSelection()).build({ api: {}, target, pull });
  expect(selected.artifacts.map(artifact => artifact.name)).toEqual(["groundwork-metrics", "groundwork-walkthrough"]);
  const metrics = selected.artifacts[0].body;
  expect(metrics.match(/<figure(?:\s[^>]*)?>/g)).toHaveLength(1);
  expect(metrics).toContain("Browser assets");
  expect(metrics).toContain("100 bytes");
  expect(metrics).toContain("50 bytes");
});

test("walkthrough links pin the whole PR diff for current and deleted nested-project files", async () => {
  const record = makeRecord({ run: { ...run(), projectPath: "packages/app" }, assessment: assess({ checks: [check()] }) });
  const brief = deliveryBrief();
  brief.chapters[0].files.push("src/deleted.ts");
  const delivery = prepareDelivery({ brief, record, directory: temporary(), changedPaths: ["src/current.ts", "src/deleted.ts"] });
  const target = { host: "github.example", owner: "example", repo: "project", headSha: "b".repeat(40) };
  const pull = { base: { sha: "a".repeat(40) } };
  const { artifacts } = await delivery.build({ api: {}, target, pull });
  const walkthrough = artifacts.find(artifact => artifact.name === "groundwork-walkthrough").body;
  const repository = "https://github.example/example/project";
  for (const path of ["src/current.ts", "src/deleted.ts"]) {
    const hash = createHash("sha256").update(`packages/app/${path}`).digest("hex");
    expect(walkthrough).toContain(`[${path}](${repository}/compare/${pull.base.sha}...${target.headSha}#diff-${hash})`);
  }
  expect(walkthrough).toContain(`Delivered commit: [bbbbbbbbbbbb](${repository}/commit/${target.headSha})`);
  expect(walkthrough).toContain(`Base commit: [aaaaaaaaaaaa](${repository}/commit/${pull.base.sha})`);
  await expect(delivery.build({ api: {}, target, pull: { base: {} } })).rejects.toThrow("Delivery requires the PR base commit SHA");
});

test("rendered decision links retain filenames containing parentheses", () => {
  const decisions = ["docs/choice).md", "docs/(choice.md"];
  const record = makeRecord({ run: run(), assessment: assess({
    plan: validatePlan({ ...plan(false), decisions }), checks: [check()],
  }) });
  const body = renderRecord(record, { links: {
    decisions: Object.fromEntries(decisions.map(path => [path, `https://example.test/${path}`])),
  } });
  expect(body).toContain(String.raw`- [docs/choice\)\.md](https://example.test/docs/choice%29.md)`);
  expect(body).toContain(String.raw`- [docs/\(choice\.md](https://example.test/docs/%28choice.md)`);
});

test("publication renders current applicability separately without changing the saved run", () => {
  const record = makeRecord({ run: run(), assessment: assess({ checks: [check()] }) });
  const publication = { headSha: "new-head", testedSha: "abc123", status: "inconclusive", sourceMatches: false,
    assessment: { status: "inconclusive", coverage: [], problems: ["Receipt inputs changed for check; verify again."] } };
  const body = renderRecord(record, { publication, links: { run: "https://example.test/run/1" } });
  expect(parseRecord(body)).toEqual({ record, publication });
  expect(body).toStartWith("## Verification — Inconclusive");
  expect(body).toContain("Current publication: **inconclusive** · recorded run: **passed**");
  expect(body).toContain("PR commit: new-head");
  expect(body).toContain("Receipt inputs changed for check");
  expect(body).toContain("Source matches pushed PR: no");
  expect(record.status).toBe("passed");
});

test("the default report stays short for large runs while details and the payload keep everything", () => {
  const visible = body => body.slice(0, body.indexOf("<details>"));
  const checks = Array.from({ length: 150 }, (_, index) => ({ ...check(), name: `check-${index}`, command: `run-check ${index}` }));
  const record = makeRecord({ run: run(), assessment: assess({ checks }) });
  const body = renderRecord(record);
  expect(visible(body)).toContain("Checks: 150 passed");
  expect(visible(body).split("\n").length).toBeLessThan(10);
  expect(visible(body)).not.toContain("run-check 149");
  expect(body).toContain("<code>run-check 149</code>");
  expect(parseRecord(body)).toEqual({ record, publication: null });
  const payload = text => text.slice(text.indexOf("<!-- groundwork-record:v1"));
  expect(payload(body)).toBe(`<!-- groundwork-record:v1\n${JSON.stringify({ record, publication: null })}\n-->\n`);

  const failed = makeRecord({ run: run(), assessment: assess({ checks: [...checks.slice(1), { ...check("failed"), name: "broken" }] }) });
  expect(visible(renderRecord(failed))).toContain("149 passed, 1 failed");
  expect(visible(renderRecord(failed))).toStartWith("## Verification — Failed");

  const publication = { headSha: "f".repeat(40), testedSha: "abc123", status: "inconclusive", sourceMatches: false,
    assessment: { status: "inconclusive", coverage: [], problems: ["one", "two", "three", "four", "five"] } };
  const overlaid = renderRecord(record, { publication });
  expect(visible(overlaid)).not.toContain("150 passed");
  expect(visible(overlaid)).toContain("source does not match the pushed PR");
  expect(visible(overlaid)).toContain("2 more in the details below");
  expect(overlaid.slice(overlaid.indexOf("<details>"))).toContain("- five");
  expect(parseRecord(overlaid)).toEqual({ record, publication });

  const dirty = makeRecord({ run: { ...run(), source: { ...run().source, dirty: true } }, assessment: assess({ checks }) });
  expect(visible(renderRecord(dirty))).toContain("Tested abc123 + local changes");
  const matched = renderRecord(dirty, { publication: { headSha: "f".repeat(40), testedSha: "abc123", sourceMatches: true } });
  expect(visible(matched)).toContain(`Commit: ${"f".repeat(12)}`);
  expect(visible(matched)).not.toContain("Tested abc123");
});

test("the hidden payload safely retains long observations and cannot be closed by their content", () => {
  const observed = `${"Detail ".repeat(10000)}--> <script>unexpected</script> & \u2028\u2029`;
  const record = makeRecord({ run: run(), assessment: assess({ observations: [{ ...observation(), observed }] }) });
  const body = renderRecord(record);
  const payload = body.slice(body.indexOf("<!-- groundwork-record:v1\n") + "<!-- groundwork-record:v1\n".length, body.lastIndexOf("\n-->"));
  expect(payload).not.toContain("-->");
  expect(parseRecord(body).record.observations[0].observed).toBe(observed);
  expect(parseRecord(`${body}\n${body}`)).toBeNull();
  expect(parseRecord("A report with no machine record")).toBeNull();
  expect(parseRecord("<!-- groundwork-record:v1\n{bad json}\n-->")).toBeNull();
  const malformed = structuredClone(record);
  malformed.coverage = "verified";
  expect(() => validateRecord(malformed)).toThrow("Invalid verification record");
});

function savedNestedRun(status = "passed") {
  const repository = temporary();
  const root = join(repository, "app");
  const directory = temporary();
  mkdirSync(root);
  mkdirSync(join(root, ".fixture"));
  mkdirSync(join(directory, "check"));
  const initialized = spawnSync("git", ["init", "--quiet"], { cwd: repository, encoding: "utf8" });
  if (initialized.status !== 0) throw new Error(initialized.stderr);
  writeFileSync(join(repository, ".gitignore"), ".fixture/\n");
  writeFileSync(join(repository, "shared.txt"), "shared source");
  writeFileSync(join(root, "input.txt"), "application source");
  writeFileSync(join(root, "generated.txt"), "excluded build output");
  writeFileSync(join(root, ".fixture/value"), "ready");
  writeFileSync(join(directory, "check/output.log"), "ready\n");
  const config = parseConfig({ checks: { check: { command: check().command, expect: check().expect,
    reuse: { env: ["MODE"], files: [".fixture/value"] } } } });
  const context = { runnerPlatform: process.platform, runnerArchitecture: process.arch };
  const env = { MODE: "ready" };
  const sourceExcluded = ["app/generated.txt"];
  const checkExcluded = ["generated.txt"];
  const recipe = receiptRecipe({ root, name: "check", check: config.checks.check, source: source(root, checkExcluded), context, plan: null, env });
  const assessment = assess({ context, checks: [{ ...check(status), logHash: capture(directory, "check/output.log").sha256,
    receipt: { key: recipe.key, disposition: "executed", reason: "No matching receipt." } }] });
  return { root, directory, sourceRoot: repository, source: source(repository, sourceExcluded), sourceExcluded, checkExcluded,
    finishedAt: run().finishedAt, assessment, config, context, env };
}

test("reassessment uses nested receipt scope and original exclusions, retaining the frozen assessment", () => {
  const saved = savedNestedRun();
  const frozen = JSON.stringify(saved.assessment);
  writeFileSync(join(saved.root, "generated.txt"), "changed excluded output");
  expect(reassessRun(saved)).toMatchObject({ applicability: true, assessment: { status: "passed" }, problems: [] });
  const changedEnv = reassessRun({ ...saved, env: { MODE: "different" } });
  expect(changedEnv.applicability).toBe(false);
  expect(changedEnv.assessment.status).toBe("inconclusive");
  expect(changedEnv.problems.join(" ")).toContain("Receipt inputs changed for check");
  writeFileSync(join(saved.root, ".fixture/value"), "changed");
  expect(reassessRun(saved).problems.join(" ")).toContain("Receipt inputs changed for check");
  writeFileSync(join(saved.root, ".fixture/value"), "ready");
  writeFileSync(join(saved.sourceRoot, "shared.txt"), "changed shared source");
  expect(reassessRun(saved).problems.join(" ")).toContain("Source changed since this run");
  expect(JSON.stringify(saved.assessment)).toBe(frozen);
});

test("reassessment retains failed verdicts while exposing missing evidence and incomplete historical runs", () => {
  const saved = savedNestedRun("failed");
  expect(reassessRun(saved)).toMatchObject({ applicability: true, assessment: { status: "failed" } });
  rmSync(join(saved.directory, "check/output.log"));
  const result = reassessRun({ ...saved, finishedAt: null, source: { ...saved.source, identityVersion: undefined } });
  expect(result).toMatchObject({ applicability: false, assessment: { status: "failed" } });
  expect(result.problems.join(" ")).toContain("The selected run did not finish.");
  expect(result.problems.join(" ")).toContain("Historical source identity");
  expect(result.problems.join(" ")).toContain("Evidence is missing or empty");
  const value = { version: 2, id: "saved", startedAt: run().startedAt, finishedAt: saved.finishedAt,
    source: saved.source, omitted: [], ...saved.assessment };
  expect(validateLocalRun(value, "saved")).toBe(value);
  expect(() => validateLocalRun(value, "other")).toThrow("Invalid saved verification report");
});
