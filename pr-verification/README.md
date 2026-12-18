# PR verification

A final verification pass for GitHub pull requests. Each run records the required outcomes, project checks, observations, and remaining gaps. The workflow shares that record as an artifact when available, otherwise a comment. Local run history remains available.

The workflow runs and reports in the **repository that imports it**. It supports PR branches within that repository.

## Create or deliver a PR

Use the bundled [deliver-pr skill](../skills/deliver-pr/SKILL.md). The agent selects [review evidence](../skills/groundwork-facts/references/review-evidence.md) and inspects the saved run. For creation or an authorized description update, it writes a [version-1 delivery brief](../skills/deliver-pr/references/delivery.md). Preserve human intent in `intent`, sourced decisions in `milestones`, and output requirement IDs in `metrics[].requires`.

```text
groundwork facts --run <id> [--since <prior-run-id>] [--base <ref> --delivery <file>]
groundwork create pr --run <id> --delivery <file> --facts [--peers] [--base branch] [--draft]
groundwork publish pr [number-or-url] --run <id> --facts [--peers] [--delivery <file>]
groundwork view pr [number-or-url]
```

Preview offline before publication. `--since` compares local runs only. For review history, confirm the reviewed commit and its matching evidence. Publish once with the invocation's own explicit run ID. Omit the PR reference to use the current branch. Omit `--delivery` on updates to preserve the body. For standard delivery with a brief, omit `--facts` and `--peers`. Standard delivery contains:

- One canonical HTML or Markdown verification report.
- A Markdown code walkthrough with concise chapters, visible base/head commits, pinned changed-file comparison links, and relevant current screenshots.
- An interactive HTML slider for selected before/current-after image pairs.
- Charts only for relevant measurements recorded by the run.

Select screenshots explicitly from the run's retained, hash-validated evidence. Identify baseline and viewport provenance in captions/alt text. Use the best current after image early in the short PR description and link the full visual artifact. Use optional metric selectors to omit unrelated data or pair retained before/after scalars; `[]` omits charts. The run supplies all measurements and context. Write human-facing text in Simplified Technical English (STE). Keep chapters focused on the code changes. Do not copy the full verification report into the description or invent a performance chart from command runtime.

Groundwork replaces stable artifacts within the authenticated publisher and project scope. Omitted `reportFormat` inherits the existing managed type. A new report defaults to Markdown, or HTML with Facts. An explicit incompatible format fails before uploads or deletion. A new PR uses the brief title and a marked initial description. Updates preserve the existing title and text outside the managed section. Full brief updates prune explicitly omitted owned slots only after the requested artifacts and description succeed. Stable updates preserve API version history and local run history. The agent must read back the description and artifacts, inspect rendered evidence, and compare replacement numbers with previous receipts. Generated documents and publication receipts stay in the external run store. The delivery commands do not silently commit, push, or rerun checks.

## Share a verification record

Ordinary verification always retains a local record, independently of GitHub. Report-only publication remains available:

```text
groundwork publish pr [number-or-url] --run <id>
```

This preserves the report type, companion artifacts, and PR body. It uses an artifact when available, otherwise a comment with readable Markdown and hidden, versioned JSON. A comment fallback does not satisfy a request for official artifacts. Local-only tasks stay local. Follow the user's existing permissions and approval rules.

Publication reassesses the saved run and target source while preserving the original snapshot. A dirty run can support identical content later committed and pushed; coverage and review obligations still apply. Publication does not supply missing proof.

The read-only `view pr` command also accepts a URL outside an adopted project. It shows recorded outcomes and current-head matching, with retained history still visible; it does not reassess the local environment. The newest current-head record and latest `groundwork/verification` status determine exit `0` (passed), `1` (failed), or `2` (incomplete or absent). A pending/error status returns `2`; a failure status returns `1` even if an older record passed.

Published reports provide review context, not automatic local receipt reuse. Full evidence archives are optional attachments; retain the observations and any UI evidence required for the claim. See the [record contract](../skills/verify-work/references/verification.md#local-records-and-pr-publication).

## Use in a repository

Add this caller workflow as `.github/workflows/verify.yml` in a project. [GitHub Actions requires that discovery location](https://docs.github.com/en/actions/concepts/workflows-and-actions/workflows); Groundwork's project configuration and helpers live under `.groundwork/`:

```yaml
name: Final verification

on:
  pull_request:
    types: [opened, synchronize, reopened, ready_for_review, edited]

permissions:
  contents: write
  pull-requests: write
  statuses: write

concurrency:
  group: final-verification-${{ github.event.pull_request.number }}
  cancel-in-progress: true

jobs:
  verify:
    uses: darylcecile/groundwork/.github/workflows/verify.yml@main
    with:
      setup: bun install --frozen-lockfile
      checks: |
        bun run lint
        bun test
        bun run build
      artifacts: |
        test-results
    secrets:
      COPILOT_TOKEN: ${{ secrets.COPILOT_TOKEN }}
```

Replace the setup/check commands with the project's real commands. Include only artifact paths those commands or the agent will actually produce; omit `artifacts` for projects that need only command logs and agent-captured evidence.

Create the repository or organization secret **`COPILOT_TOKEN`** using a fine-grained personal access token with **Copilot Requests** permission and **Contents: read** access to `darylcecile/groundwork`. It authenticates the agent and checks out Groundwork's private helper code. The importing repository's ordinary `GITHUB_TOKEN` handles checkout and publication. The caller grants `contents: write`, `pull-requests: write`, and `statuses: write` as shown above. The verification job uses read-only contents access; the reporting job holds write permissions for artifacts, attachments, the PR, and status. The agent uses the Copilot CLI's default model.

GitHub supports sharing this private personal repository's workflow with other private repositories owned by `darylcecile`. Enable that access in Groundwork's **Settings → Actions → General → Access** when configuring a caller.

### Inputs

- **`checks`** — shell commands overriding ordinary change-based selection. Required, plan-bound and active invariant checks remain included; unrelated path matches do not add checks. A failed command stops this block and remains a failure in the final result. When omitted, the workflow selects changed areas from the merged `.groundwork/verify.d/*.json` catalogue. Older metadata is converted automatically before configuration and source capture.
- **`plan`** — optional project-relative JSON plan. Otherwise the agent prepares a plan from the PR, project guidance and available checks. Plan bindings schedule their checks and behaviour checks. A requirement can set `review: true` to require an evidence-backed `kind: "review"` observation explicitly covering its ID; already-valid review evidence can satisfy it without another agent pass.
- **`facts`** — defaults to `false`. Set `facts: true` under `jobs.verify.with` to publish [Groundwork Facts](../skills/groundwork-facts/SKILL.md) on the PR. The reporting job must download the matching run. Missing or altered evidence blocks Facts publication. Use `facts` alone to keep the PR body intact.
- **`facts-peers`** — defaults to `false`. Set `facts-peers: true` with `facts: true` to compare files with a sample of other open PRs. The CLI equivalent is `--facts --peers`. Overlap alone cannot establish a conflict or a successful merge.
- **`delivery`** — optional project-relative [version-1 JSON brief](../skills/deliver-pr/references/delivery.md), available when verification finishes. Only this input authorizes a PR description update, with or without Facts. The runner stages a copy with the evidence. A staging failure fails requested delivery separately from the verification verdict. The reporting job downloads the exact uploaded verification artifact ID, including on report-job retries, and uses Groundwork's shared delivery path. Image paths are relative to that run's evidence directory. Requested delivery remains incomplete when its brief or required evidence is unavailable.
- **`compare-base`** — opt into running source-aware, comparison-enabled drivers against the PR base. Defaults to `false`.
- **`setup`** — optional commands to install dependencies and prepare the project.
- **`artifacts`** — optional newline-separated files or directories relative to the project directory. Paths are copied into the evidence bundle; glob patterns are not used.
- **`working-directory`** — project directory within the importing checkout; defaults to `.`.
- **`verifier-ref`** — Groundwork's ref; defaults to `main`. When pinning the workflow to a tag or SHA, set this input to the same ref so its helper code matches.

Commands run in Bash on an Ubuntu GitHub-hosted runner. Bun and Copilot CLI are installed by the workflow; use `setup` to prepare other toolchains or project dependencies. Setup/check commands should finish; let the test runner or agent manage application startup and cleanup. Commands and the agent receive **`PR_VERIFY_OUTPUT`**, an absolute evidence directory outside the source checkout. The whole job has a 30-minute limit.

For local invocation, the runner defaults to a fresh `pr-<id>` run in the external evidence store: `GROUNDWORK_STATE_HOME`, otherwise `$XDG_STATE_HOME/groundwork`, defaulting to `~/.local/state/groundwork`. `PR_VERIFY_DIRECTORY` selects the project, including nested projects. An explicit `PR_VERIFY_OUTPUT` still places the evidence bundle in that fresh directory, either under the selected project's `.groundwork/runs/` or outside the checkout. The hosted workflow continues to use runner temporary storage for its uploaded evidence bundle.

## What it verifies

1. Check out the importing PR's proposed merge revision, prepare project metadata, then capture its context and source. Preparation preserves older configuration and guide content in active fragments and guides before verification begins.
2. Load the supplied plan or have the agent identify the required outcomes. The runner freezes the plan and adds active project invariants.
3. Run setup and selected checks/drivers, reusing eligible deterministic receipts when their inputs and evidence match. Required, plan-bound and active invariant checks remain included. Local and PR verification use the same driver and evidence contract.
4. Assess remaining verification gaps, including unsatisfied review obligations. Skip the verification agent when all requirements already have valid evidence and the assessment passes. Otherwise have it inspect the results and exercise remaining requirements through relevant UI/API/CLI entry points. Observations name the plan requirements they establish.
5. Validate observations and retained evidence, then account for every requirement. An omitted outcome remains unverified. The agent cannot remove requirements by rewriting the plan.
6. Publish the verification report and status, with an evidence archive when available. A reporting job holds publication and commit-status permissions. It checks the current PR head, title, description, and newer attempts after slow work, before managed mutations, and before final status. An exact same-run generated request can resume on retry; human edits still require fresh verification. A skipped requested delivery is reported with its reason.

These checks stop detected supersession. GitHub does not provide an atomic transaction for multiple artifacts and the PR body. Partial-delivery receipts remain available for readback and retry. Attachment grants and their actual query-encoded values are masked before upload logging.

The result is **passed**, **failed**, or **inconclusive**. Failed configured checks remain failures even if the agent reports positive observations. Missing required reports, unavailable observations, missing evidence and source changes prevent a passing result. The verification job fails for both failed and inconclusive outcomes.

## PR report and assets

The verification artifact or fallback comment includes the PR commit and tested checkout, requirement coverage, setup/check results, behaviour observations, comparison and trial summaries, verification context, and gaps. A **Download evidence** link appears when an archive is available. Archive availability alone does not determine verification status; the assertions, observations, source match, and coverage do.

With Facts enabled, an existing Markdown `groundwork-report` keeps its type and shows a short provenance record. The separate **PR outcome** HTML overview avoids repeating the proof in Markdown. Check the assessment against the original plan, observed results, and any changed rules. Show the exact source tested. Keep failed checks, missing evidence, and publication errors separate. Use public fixture data. Never write secrets to logs or evidence.

The archive includes `plan.json`, `result.json`, stage logs, retained driver evidence, any agent report, captured evidence under `agent/`, and declared artifacts under `project/`. With Facts enabled, `agent-trace.json` and phase logs record the fixed tool category, phase, duration when available, and completion status. The workflow omits raw Copilot output and session exports in this mode. Standard logging and session exports remain unchanged when Facts is off. A skipped agent phase needs no agent report. Retention follows the importing repository's artifact settings.

The workflow uses the importing project's existing tests and application-control tools, along with project verification guidance when available. Its planning and verification agents produce evidence for the frozen requirements. Full delivery uses the separate brief through the optional `delivery` input or local Groundwork commands above. The reporting job retains generated delivery documents and publication receipts in a separate Actions artifact. The verification agent does not rewrite the PR or turn its own report into proof.

See the [verification reference](../skills/verify-work/references/verification.md) for plans, catalogue metadata, driver results, and comparisons. Bind requirements only to checks that genuinely assert them; a generic build command does not establish an application's user behaviour.

## Development

See [CONTRIBUTING.md](../CONTRIBUTING.md#pr-verification) for tests and local verification.

References: [reusable workflows](https://docs.github.com/en/actions/how-tos/reuse-automations/reuse-workflows), [Copilot automation](https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-programmatic-reference), and [artifact links](https://github.com/actions/upload-artifact#outputs).
