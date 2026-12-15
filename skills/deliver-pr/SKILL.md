---
name: deliver-pr
description: Use when creating, updating, or delivering a pull request with Groundwork. Turn an inspected verification run into a short PR description and official PR artifacts, including a code walkthrough, relevant UI comparisons, and recorded metrics.
---

# Deliver a pull request with Groundwork

AI agents operate Groundwork; the human supplies the request and reviews the result. Maintain the project's `.groundwork/` files, write the delivery brief, select inspected evidence, invoke the CLI, and inspect published artifacts. Do not ask the human to author JSON or maintain this folder as the normal workflow. Groundwork renders the documents, publishes the artifacts, and writes the PR description.

Follow the user's existing permissions for commits, pushes, and PR delivery. Use the bundled `verify-work` skill for verification. Read [the delivery brief contract](references/delivery.md) before writing a brief.

Use Simplified Technical English (ASD-STE100) for text intended for people. Write short, direct sentences in active voice. Use consistent terms. Preserve exact identifiers, commands, paths, quoted evidence, schemas, statuses, and machine values. Agent-only content and files under `.groundwork/` are excluded.

## Prepare the result

1. Reconcile the complete original request with the diff and evidence. Close every requirement as **verified**, **failed**, or **unverified**. Keep unfinished requirements visible. Do not narrow the request to match the work already done.
2. Read applicable project guidance and decisions. Review the diff for correctness, fit with existing patterns, and unnecessary complexity. Address relevant review feedback. Check the target branch, conflict status, and pushed revision.
3. Finish the implementation batch before final verification. Submit the affected checks and plan together through Groundwork. Inspect their assertions and retained evidence. Keep that invocation's explicit run ID. Rerun affected checks only for a change, failure, stale evidence, or missing coverage.
4. For UI work, plan the before capture while the original state is available. Capture and inspect the current after state and affected interactions. Capture a genuine before state with matching viewport, fixture, and UI state when available. Retain the selected files as evidence in the run. If a requested comparison lacks a before image, publish useful current images and keep that comparison unverified. Use the actual application, not generated images or mock screenshots. Preserve the user's running application and data.
5. For a measurement claim, use authoritative measurements or comparisons from that run. Measure the affected operation under a declared workload. Select relevant check/name identities with `metrics`; use `[]` when no chart is relevant. Command duration is not a product-performance metric.

## Write the delivery brief

Save a version-1 JSON brief, for example `.groundwork/tmp/pr-delivery.json`. This file describes the change; it does not change the frozen plan, results, or evidence.

- State what changed and why. Use concrete change summaries and explicit limitations.
- Use one canonical report format. Omit `reportFormat` to inherit the existing managed type; a first report defaults to HTML. Explicit Markdown remains supported. An explicit incompatible format fails before uploads or deletion and identifies the matching format to use.
- Select current `after` images that explain the change. Add `before` only for a genuine comparison; otherwise Groundwork labels the screenshot current-only. Evidence paths are relative to the selected run directory and must match its retained, hash-validated evidence. State source and viewport context in captions and useful alt text. Do not duplicate an after image as a baseline or reuse old review captures as current evidence.
- Full delivery rejects empty `visuals` when the run retains PNG, JPEG, GIF, or WebP evidence. Select an inspected current image. Runs without images can have text-only deliveries. Local screenshot and Playwright HTML paths are not public attachments; Groundwork publishes selected images, not all retained files.
- Choose the most useful current **after** image as `hero`. Its visual ID works with or without a before image. It appears early in the PR description with a link to the full visual artifact. Omit the hero when `visuals` is empty.
- Write a concise Markdown walkthrough in chapters. Each chapter explains an important code change, names actual changed files, and references relevant selected visuals. Groundwork pins file comparisons to the base and delivered head commits, including removed files, and states those commits. Explain implementation intent and reviewer concerns, rather than listing verification steps.
- Use optional metric selectors to omit unrelated measurements or pair retained before/after scalars. Keep all values, samples, units, and context in the saved run. The brief supplies no manual measurements or budgets. See the [brief contract](references/delivery.md#select-measurements).
- When a requested capture, comparison, or measurement is unavailable, state the gap and leave that requirement open. A limitation does not make the original request complete. Do not fabricate a comparison, hide a failed result, or call an old image current.

Groundwork produces one canonical verification report, the Markdown code walkthrough, an HTML visual artifact with current screenshots and sliders for genuine pairs, and charts only for relevant recorded measurements. It generates a short PR description with **What**, **Why**, **Changes**, **Verification**, and **Limitations** as needed. Link detailed artifacts instead of copying full reports into the description. Groundwork renders all artifact HTML. To change how artifacts look, follow [Artifact presentation](references/delivery.md#artifact-presentation).

## Create or update the PR

Commit and push the intended content under the user's existing instructions. Then choose the command for the requested delivery:

```text
groundwork create pr --run <id> --delivery .groundwork/tmp/pr-delivery.json [--base branch] [--draft]
groundwork publish pr [number-or-url] --run <id> --delivery .groundwork/tmp/pr-delivery.json
```

`create pr` creates or reuses the pushed branch's PR. `publish pr` updates an existing PR; omit the PR reference to use the current branch. Both use the explicit saved run and brief. Groundwork uses the brief title for a new PR. On updates, it preserves the existing title and manual text outside its marked body section. Groundwork does not silently commit, push, or rerun verification. Generated documents and publication receipts belong in the external run store.

The saved result remains authoritative. Publication reassesses source and evidence against the target head without rewriting the original snapshot. Content verified while dirty can match after the same content is committed and pushed. Missing requirements, stale evidence, and failed checks remain visible.

For report-only sharing, `groundwork publish pr [number-or-url] --run <id>` preserves the existing report type, companions, and PR body. A full brief update removes explicitly omitted owned slots only after the requested artifacts and description succeed. A fallback comment can share the record if artifacts are unavailable. A comment alone does not complete a request for official PR artifacts; report the delivery gap.

## Inspect the published result

1. Run `groundwork view pr [number-or-url]`. Read back the PR description and each published artifact through authenticated GitHub access. Compare their head, run identity, content, and links with the selected run and brief. A successful upload alone does not establish a correct delivery.
2. Inspect the rendered report, walkthrough, and selected images in the actual published content. Check current-only labels and exercise any before/after slider. Check that the hero is the most useful current after image and the chapter links point to actual changed files at the published head. Check chart values, units, and comparison context against the recorded measurements.
3. On an update, confirm that Groundwork replaced its own stable artifacts. Compare artifact IDs or numbers with the previous receipt. Do not create run-named copies or edit another author's artifacts. API version history and local run history still remain.
4. State the PR URL, run ID, requirement outcomes, and remaining gaps. Include relevant review or conflict status. Keep publication failures separate from verification results. Do not call delivery complete until the requested description and artifacts have been read back and inspected.

Use an existing authenticated API or CLI for private PRs. When rendered inspection is blocked, retain the readable evidence and state the specific gap rather than assuming success.
