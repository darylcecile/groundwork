---
name: deliver-pr
description: Use when asked to open, update, or deliver a pull request (PR), including a push to an existing PR. Verify locally and deliver authorized review evidence even without CI.
---

# Deliver a pull request with Groundwork

In projects that use Groundwork, load the local `verify-work` and `groundwork-facts` skills even if the request does not name them. Run the commands yourself. Never ask the user to run them or copy IDs.

Respect permissions for commits, pushes, and PR delivery separately. A push alone does not authorize PR creation or artifact publication. Read [the delivery brief contract](references/delivery.md) before writing a brief.

Use Simplified Technical English (ASD-STE100) for text intended for people. Write short, direct sentences in active voice. Use consistent terms. Preserve exact identifiers, commands, paths, quoted evidence, schemas, statuses, and machine values. Agent-only content and files under `.groundwork/` are excluded.

## Prepare the result

1. Compare the original human request and frozen plan with the diff and evidence. Identify later additions, approvals, and changes to the checks themselves. Lead with contradictions. Close every requirement as **verified**, **failed**, or **unverified**. Link each claim to its source and observation. Never assign a trust score.
2. Read applicable project guidance and decisions. Review the diff for correctness, fit with existing patterns, and unnecessary complexity. Address relevant review feedback. Check the target branch, conflict status, and pushed revision.
3. For new work, run `groundwork trace status` before implementation and again before verification. Use `groundwork trace install current` from any folder only with explicit permission to record this user's activity for the current harness in all Groundwork-enabled projects on this machine. Leave project settings intact. If this exact session is active, use `groundwork verify ... --trace current`. Never choose the latest trace. Use an explicit trace ID only with a trusted link to this session. Otherwise verify normally and note missing activity only if expected.
4. Before pushing, run `groundwork verify` with the affected checks and plan. Use the returned ID for `groundwork view report <id>`. Inspect the assertions and retained evidence. Rerun affected checks only for a change, failure, stale evidence, or missing coverage.
5. For UI work, plan the before capture while the original state is available. Capture the relevant before state and current after state with matching viewport, fixture, and UI state. Inspect both images and the affected interactions. Retain the selected files as evidence in the run. Use the actual application, not generated images or mock screenshots. Preserve the user's running application and data.
6. For a measurement claim, use authoritative measurements or comparisons from that run. Measure the affected operation under a declared workload. Select relevant check/name identities with `metrics`; use `[]` when no chart is relevant. Command duration is not a product-performance metric.

## Write the delivery brief

For creation or an authorized description update, save a version-1 JSON brief, for example `.groundwork/tmp/pr-delivery.json`. Otherwise skip to the preview. The brief describes the change; it does not change the frozen plan, results, or evidence.

- State what changed and why. Use `intent` for the original request and constraints. Use `milestones` for sourced decisions and feedback. Separate planned steps from observed results. Exclude secrets, private transcripts, and raw tool data.
- Use one canonical report format. Omit `reportFormat` to inherit the existing managed type. A first report defaults to Markdown, or HTML with Facts. An explicit incompatible format fails before uploads or deletion and identifies the matching format to use.
- Select only the before/after image pairs that explain the current change. Evidence paths are relative to the selected run directory and must match its retained, hash-validated evidence. State the baseline revision and viewport in the caption and useful alt text. Do not collect every screenshot in a directory or reuse old review captures as current evidence.
- Choose the most useful current **after** image as `hero`. It appears early in the PR description with a link to the full visual comparison. Use no hero when the change has no relevant UI image.
- Write a concise Markdown walkthrough in chapters. Each chapter explains an important code change, names actual changed files, and references relevant selected visuals. Groundwork pins file comparisons to the base and delivered head commits, including removed files, and states those commits. Explain implementation intent and reviewer concerns, rather than listing verification steps.
- Select relevant metrics and link output requirements with `metrics[].requires`. Report incorrect results beside the measurement. The brief supplies no manual measurements or budgets. See the [brief contract](references/delivery.md#select-measurements).
- When a requested capture or measurement is unavailable, state the gap. Do not fabricate a comparison, hide a failed result, or call an old image current.

Groundwork produces one canonical verification report, the Markdown code walkthrough, an interactive HTML before/after slider when selected visuals exist, and charts only for relevant recorded measurements. It generates a short PR description with **What**, **Why**, **Changes**, **Verification**, and **Limitations** as needed. Link detailed artifacts instead of copying full reports into the description. Groundwork renders all artifact HTML. To change how artifacts look, follow [Artifact presentation](references/delivery.md#artifact-presentation).

## Preview and publish once

Preview offline with `groundwork facts --run <id> --base <ref>` using the actual base. Add `--delivery <file>` when using a brief. Open the printed HTML files. Check the outcome, gaps, tour, and available activity against the diff and saved evidence. If the base is unavailable, preview with `groundwork facts --run <id>` and state the limit.

Use `--since <prior-run-id>` for a local comparison. Confirm the reviewed commit and its matching evidence separately. Report missing history and unresolved feedback. For authorized comparisons with other open PRs, add `--peers` to a PR command with `--facts`. Shared files alone cannot establish a merge result.

After the authorized push, confirm that the saved run matches the clean checkout and pushed head. Check for an existing PR on this branch. If CI publishes the requested artifacts for this head, inspect that publication and skip the local upload. Otherwise publish once locally:

- **Existing PR:** `groundwork publish pr [number-or-url] --run <id> --facts` preserves the description. Add `--delivery <file>` to the same command only for an authorized description update. Omit the PR reference to use the current branch.
- **New PR:** `groundwork create pr --run <id> --delivery <file> --facts [--base branch] [--draft]` creates or reuses the pushed branch's PR and publishes Facts in the same operation. Do not publish a second report.
- **Requested standard delivery:** Omit `--facts`. Use `groundwork create pr --run <id> --delivery <file>` or, with permission to update the description, `groundwork publish pr [number-or-url] --run <id> --delivery <file>`.

Groundwork uses the brief title for a new PR. On updates, it preserves the existing title and manual text outside its marked body section. Groundwork does not silently commit, push, or rerun verification. Generated documents and publication receipts belong in the external run store.

The saved result remains authoritative. Publication reassesses source and evidence against the target head without rewriting the original snapshot. Content verified while dirty can match after the same content is committed and pushed. Missing requirements, stale evidence, and failed checks remain visible.

For report-only sharing, `groundwork publish pr [number-or-url] --run <id>` preserves the existing report type, companions, and PR body. A full brief update removes explicitly omitted owned slots only after the requested artifacts and description succeed. A fallback comment can share the record if artifacts are unavailable. A comment alone does not complete a request for official PR artifacts; report the delivery gap.

## Inspect the published result

1. Run `groundwork view pr [number-or-url]`. Read back the PR description and each published artifact through authenticated GitHub access. Compare their head, run identity, content, and links with the selected run and brief. A successful upload alone does not establish a correct delivery.
2. Inspect the rendered report, walkthrough, and relevant images. Exercise the before/after slider. Check that the hero is the most useful current after image and the chapter links point to actual changed files at the published head. Check chart values, units, and comparison context against the recorded measurements.
3. On an update, confirm that Groundwork replaced its own stable artifacts. Compare artifact IDs or numbers with the previous receipt. Do not create run-named copies or edit another author's artifacts. API version history and local run history still remain.
4. State the PR URL, run ID, requirement outcomes, and remaining gaps. Include relevant review or conflict status. Keep publication failures separate from verification results. Do not call delivery complete until the requested description and artifacts have been read back and inspected.

Use an existing authenticated API or CLI for private PRs. When rendered inspection is blocked, retain the readable evidence and state the specific gap rather than assuming success.
