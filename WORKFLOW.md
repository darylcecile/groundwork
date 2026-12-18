# Groundwork: workflow and confidence framework

**The goal:** give an agent a task in normal chat and receive a small, suitable change with enough evidence to judge whether it meets the request.

## The working loop

1. **Understand the outcome.** Read the request, project rules, relevant decisions, code, callers, and tests. For nontrivial work, use `explore` to trace the affected behaviour, ownership, data flow, constraints, and verification paths; reuse current findings from the task. Identify the observable result and the important constraints. Ask about ambiguity only when it changes the work. For a substantial task, briefly state the acceptance conditions before editing; small tasks can keep this lightweight.
2. **Choose how to prove it.** Find the real path and existing checks; define success assertions before changing the implementation. Once the target and flow are known, batch deterministic multi-step browser, device, API, or CLI verification in an existing driver/test or the smallest script before executing—even on the first run. Keep interactive discovery bounded to unknowns and preserve sequential stateful order. For a bug, reproduce the reported failure when possible.
3. **Make the smallest suitable change.** Follow the project's established patterns. Promote meaningful durable choices from task notes into decision records before final verification. Complete a coherent batch, then check it. Resolve relevant failures autonomously and give brief updates at meaningful milestones or blockers.
4. **Verify and review.** Submit selected checks and any saved plan in one run. Groundwork adds plan-bound checks, required checks and active invariants; eligible deterministic checks may reuse matching receipts. Inspect assertions, evidence and the complete diff for missed requirements, regressions, unnecessary complexity and unrelated changes. Use `--fresh` when a new execution is needed. Stop when the requested outcome and required checks are satisfied.
5. **Hand back the result.** Keep the local verification record and state what works, the evidence, and any remaining gaps. For PR creation or delivery, use [deliver-pr](skills/deliver-pr/SKILL.md) to have Groundwork create or update the PR description and artifacts. Read back the published result. Follow existing permissions; local-only tasks stay local. Include requested delivery state: commits, pushes, PRs, or releases. Close every original requirement with its outcome and evidence, or explain its blocker.

## What confidence means

Support each **specific claim** with an observation on identified source and starting state. Lead with contradictions. Do not assign a trust score.

Before editing, preserve the human request, constraints, and original plan. Keep agent proposals, later changes, and explicit approvals separate. Record their sources. Choose [review evidence](skills/groundwork-facts/references/review-evidence.md) while the original revision is available. Check whether the diff changes assertions, budgets, or obligations. A pass under a weaker rule leaves the original requirement open.

> **Claim:** the selected theme survives restarting the app.
>
> **Observed:** selected dark theme, restarted, and read dark as the saved and rendered selection.
>
> **Evidence:** assertion output and an inspected screenshot from this run.
>
> **Source:** checked revision and local changes.
>
> **Gap:** browser coverage is limited to the browser actually exercised.

Use three outcomes:

- **Verified:** the relevant observations support the claim.
- **Failed:** an observation contradicts the expected outcome.
- **Unverified:** the necessary observation is missing or the environment blocked it.

The CLI reports execution outcomes as passed, failed, or inconclusive. The agent connects those results to the task's acceptance conditions. Keep gaps visible; an unverified requirement remains open.

### Match evidence to the claim

- **Behaviour:** exercise the user flow, API, or CLI through its real entry point. For a bug, use `groundwork verify <check> --base <ref> --fresh` with a driver that targets `GROUNDWORK_SOURCE_DIR`. Match inputs and starting state. Confirm the same assertion fails before the fix and passes after it.
- **UI:** view the rendered screen at the relevant viewport and inspect interaction and states. Check supplied references for hierarchy, alignment, spacing, and content. For PR delivery, plan before captures while the original state is available. Retain matching before/current-after screenshots and inspect both.
- **Code quality:** inspect how the diff fits the existing design, interfaces, ownership, and data flow. Use existing lint, types, and architectural checks for their enforced constraints.
- **Performance:** measure the affected operation under the same workload. Check outputs beside each measurement. Fewer calls with missing results indicate a regression.

Choose evidence proportional to the actual change. Reuse existing coverage. Add a regression test when it catches a realistic failure the current tests miss. A fresh review pass can help; a separate agent is useful only when the task warrants delegation and it is permitted.

A reusable receipt preserves an actual check result with its inputs and evidence. It applies only when source content, check/engine/runtime identity, context, plan and declared inputs match. Enable `reuse` only for deterministic checks with complete inputs; declare relevant environment variables and ignored files. A saved screenshot still needs inspection, and a receipt cannot establish a live state that has changed. Requirements marked `review: true` also need an evidence-backed `kind: "review"` observation explicitly covering their ID. The PR agent focuses on remaining gaps, including unsatisfied review obligations; already-valid review evidence needs no redundant agent pass. An agent pass never erases a check failure.

Verification keeps a local record independently of optional PR publication. Publishing makes the account readable elsewhere; it does not import proof into the local receipt store. Source/current-PR matching and coverage/review gates still apply. Full archives are optional, while evidence required for the actual claim remains required.

## The project contribution

The agent maintains project verification as part of ordinary work. Root `AGENTS.md` links to the small `.groundwork/VERIFY.md` bootstrap; shared setup, constraints and journeys live in `.groundwork/guides/` or subsystem maps. Checks, context and catalogue entries live in auto-discovered `.groundwork/verify.d/*.json`. Each journey explains:

1. What does this feature do, and where is its implementation?
2. What starting state and running services does it need?
3. How does a user reach and exercise it?
4. What must happen?
5. Which command or direct observation checks that, and where is the evidence?

The `explore` skill establishes those relationships. During adoption or an explicit mapping request, retain stable findings in `.groundwork/maps/<area>.md` and link them from the feature's catalogue entry or guide. A new feature needs no central include list or root index edit. Include source references, ownership and flow relationships, constraints, verification paths and enduring gaps. Keep task, PR and run histories in their own records. Maps guide investigation; their source-derived claims do not substitute for exercising the behaviour.

Keep durable choices in the project's existing ADR location, falling back to `.groundwork/decisions/<topic>.md`. Use one bounded file per meaningful decision with status, reason and consequences, linked from relevant guides, maps, plans or reports. Preserve superseded decisions and link their successors. The agent maintains these records during ordinary work; task notes link to the enduring rationale before they are deleted.

Use `groundwork map [feature]` to inspect the catalogue as an ASCII overview or focused relationship map. Source-backed direct dependencies live in each behaviour's optional `dependsOn` list; the CLI derives consumers from those links. Keep their rationale in the narrative map and use it to choose further investigation and verification.

Reuse the project's existing browser/device tooling, test runner, API client and development commands. For reusable journeys that lack automation, create a small project-owned driver under `.groundwork/scripts/` and register it in the feature's configuration fragment, preserving existing bindings; put supporting configs in `.groundwork/config/`. Set up missing verification with `groundwork init` and the existing runner. A tiny one-off can use a single batched tool invocation without adding a framework or integration suite.

Return to the model for decisions, failure diagnosis or evidence review. Keep per-action narration and successful step logs out of model context. Retain relevant diagnostics and artifacts. Remove secrets and private data before capture. Return concise outcomes, failed assertions and evidence paths. Keep local plans, notes and scratch files under `.groundwork/`; generated evidence goes to the external state store. Update the feature guide or bounded map whose enduring behaviour changed.

Project commands automatically convert older configuration and guide sections into active fragments and guides, preserving instructions, links, IDs, bindings and execution order. The agent resolves metadata conflicts using repository context and continues the task. Users can keep working through normal chat.

## The handoff

Keep the final response short, for example:

> Theme selection now survives restart. The persistence scenario executed and passed; required checks reused matching receipts. The restarted screen was inspected. Evidence: run `<id>` and its portal link. Firefox was not exercised. Changes are local; not pushed.

Use the invocation's own run ID with `groundwork view report <id>`, rather than assuming the latest pointer still names it. State whether supporting evidence was newly executed or reused. Publication reassesses the run against the target source without rewriting its original snapshot. In CI, link retained evidence paths or uploaded artifacts when available.

### PR delivery

For creation or an authorized description update, the agent supplies a [delivery brief](skills/deliver-pr/references/delivery.md) and selects inspected evidence from the saved run. Groundwork owns rendering, publication, and the managed PR description:

```text
groundwork create pr --run <id> --delivery <file> --facts [--base branch] [--draft]
groundwork publish pr [number-or-url] --run <id> --facts [--delivery <file>]
groundwork view pr [number-or-url]
```

Create uses the pushed branch and reuses its PR when one exists. A new PR takes the brief title and a marked initial description. Only `--delivery` updates the managed body section. Updates preserve the existing title and outside text. Neither command silently commits, pushes, or reruns verification.

Use one canonical report in HTML or Markdown. Omit `reportFormat` to inherit the existing managed type. A new report defaults to Markdown, or HTML with Facts. An explicit incompatible format fails before uploads or deletion. Add a chaptered Markdown walkthrough that states the base/head commits, links actual changed files through pinned comparisons, and shows relevant current screenshots. For UI work, use selected before/after pairs in an interactive HTML slider. Identify baseline and viewport provenance in captions/alt text. Select only relevant recorded metrics; the brief can pair retained before/after scalars or omit charts with `[]`. It supplies no manual measurements or budgets. Do not use check runtime as product performance.

Preview [Groundwork Facts](skills/groundwork-facts/SKILL.md) offline with `groundwork facts --run <id>`. Add `--base <ref> --delivery <file>` to review the brief against the diff. Use `--since <prior-run-id>` for a local comparison. Confirm a reviewed commit and its evidence separately. Inspect the printed HTML files. Trace claims to the run and architecture steps to the code. Publish once. Opt in to file overlap checks with `--facts --peers` only when relevant.

Keep the PR description short: **What**, **Why**, **Changes**, **Verification**, and **Limitations** as needed. Place the most useful current after screenshot early in the description and link the full visual artifact. Keep detailed reports in the artifacts. Write human-facing text in Simplified Technical English.

Read back the description and artifacts, inspect rendered evidence, and check links and target head. On updates, compare IDs with the previous publication receipt to confirm replacement of Groundwork's own stable artifacts. Remote version history and local run history remain. Generated documents and receipts stay in the external run store.

`groundwork publish pr [number-or-url] --run <id>` preserves the report type, companions, and PR body. Full brief updates prune explicitly omitted owned slots only after the requested artifacts and description succeed. Report-only sharing supports a comment fallback, which does not satisfy a request for official artifacts. Keep delivery gaps distinct from verification outcomes. Published accounts do not create local reusable proof.

## Improving the framework

After a concrete failure or repeated correction, put the lesson where it will be most effective:

1. Improve the code or data model when that naturally prevents the mistake.
2. Add an appropriate automated constraint or regression check.
3. Update the behaviour guide or driver when the agent lacked context or control.
4. Update the shared skill when the working method needs to change.

Keep improvements proportional to the problem. Judge the pilot by whether the agent met the outcome, demonstrated it, and reduced your interventions.

## Integration references

[OpenCode 2 skills](https://opencode.ai/v2/docs/skills), [OpenCode 2 instructions](https://opencode.ai/v2/docs/instructions), [Copilot CLI skills](https://docs.github.com/en/copilot/how-tos/copilot-cli/customize-copilot/add-skills), and [Copilot app customization](https://docs.github.com/en/copilot/how-tos/github-copilot-app/customize-github-copilot-app).
