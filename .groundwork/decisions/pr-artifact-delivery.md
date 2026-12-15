# Groundwork-led PR artifact delivery

- **Status:** Accepted; first-report format and visual selection amended by [Complete agent delivery](#amendment-complete-agent-delivery).
- **Date:** 2026-12-15
- **Supersedes:** the remote per-run artifact naming and minimal PR-delivery policy in [Local-first verification records](local-first-verification.md). Its frozen local record, evidence, assessment, and receipt boundaries remain in force.

## Original decision

Use Groundwork to create or reuse the pushed branch's PR and to update its delivery. The agent supplies a versioned brief, explanatory text, and explicit inspected evidence selections. Groundwork renders the documents, publishes official PR artifacts, and owns a marked project-scoped section of the PR body. A new PR uses the brief title and a marked initial description. Updates preserve the existing title and text outside the managed section; an unmarked existing body receives an appended section. Generated documents and publication receipts stay with the selected run in the external store. Delivery does not silently commit, push, or rerun verification.

Publish one canonical verification report, in HTML or Markdown, plus a chaptered Markdown code walkthrough. For relevant UI changes, publish selected current before/after screenshots in an interactive HTML slider and use the best current after screenshot in the PR description. Captions and alt text identify baseline and viewport provenance using the existing brief fields. Walkthrough chapters state the base/head commits and link actual changed files through `/compare/<base SHA>...<head SHA>#diff-<SHA256(repository-relative path)>`, including removed files and multi-commit changes. Generate charts only from authoritative, relevant recorded measurements or comparisons. Optional check/name selectors can omit unrelated metrics or pair retained before/after scalars; omission preserves automatic projection and `[]` omits charts. Resolve identities unambiguously and reject incompatible units/context. The brief supplies no manual measurements or budgets.

Use stable artifact names per purpose, authenticated publisher, and project scope. Update the caller's existing artifact instead of appending run-named copies. Use the public-preview `PUT .../pulls/{pull_number}/artifacts/{name}` contract with explicit `type`, `body`, and target `commit_oid`. Markdown uses `generic`; HTML uses `embedded_html` on every write. When optional `reportFormat` is omitted, inherit the existing managed type, including with a brief; default to Markdown only on first creation. Reject an explicit incompatible format before uploads or deletion with an error naming the matching format. Do not delete/recreate the report or add a force flag. Never modify another author's artifact as part of replacement. GitHub's retained version history and the local run history remain available.

Report-only publication preserves companions and the PR body. A full brief update prunes explicitly omitted owned slots only after the requested artifacts and description succeed. The readable comment fallback remains available when artifacts are unavailable, but does not complete a request for official artifacts. Delivery failures remain separate from verification outcomes. The agent reads back the published PR and artifacts and checks replacement IDs before claiming completion.

Recheck the live head, request, newer attempts, and managed ownership after slow work and before mutations and final status, including failure paths. Recognize only the exact same-run generated request on retry; keep the guards against human edits, changed heads, and newer attempts. These bounded checks stop detected supersession. GitHub does not offer an atomic multi-artifact/body transaction, so a read/write window remains.

In CI, authorize rich delivery only through the explicit workflow `delivery` input. Keep brief-staging errors separate from the verification verdict and visible as delivery failures. Report-job retries download the exact uploaded verification artifact ID. Mask attachment grants and their actual query-encoded values before request logging.

## Reason

The [public preview](https://blog.github.com/changelog/2026-12-15-pull-request-artifacts-public-preview/) gives interactive evidence a dedicated PR location. The [REST contract](https://docs.github.com/en/rest/pulls/artifacts?apiVersion=2026-03-10) updates named author-owned artifacts, binds versions to commits, retains versions, and fixes the artifact type. Stable names use that model without filling a PR with obsolete report copies.

A short description and code-focused walkthrough help a reviewer understand intent and locate the changed implementation. Explicit image selection prevents historical screenshots from being presented as the current result. Groundwork-owned rendering and publication give the CLI and skills a single delivery contract instead of leaving each agent to build a separate publishing script.

## Consequences

- Keep `result.json`, the frozen plan, original `report.md`, and evidence authoritative. A delivery brief cannot rewrite them, discharge missing coverage, erase failures, or turn a remote report into a local reusable receipt.
- Reassess the explicit saved run against the pushed PR source. Identical source content committed after a dirty run may match; original provenance remains visible.
- Capture and inspect required UI evidence during verification. Delivery only accepts explicit run-relative paths backed by retained, hash-validated evidence. Missing observations remain gaps.
- Write human-facing descriptions and artifacts in concise Simplified Technical English. Keep the report detailed enough to inspect; keep the description short and link the details.
- Refresh the delivery through the same stable artifacts and canonical type. Verify replacement through remote readback and publication receipts, not an upload exit code alone.
- Keep the workflow proportionate. No metrics chart is required without relevant measurements, and no new standing committee or project-wide lint setup is required for delivery.

## Amendment: complete agent delivery

- **Status:** Accepted, 2026-12-15. Supersedes only the original Markdown-first default and paired-only visual contract above.
- **Reason:** a full delivery could publish two Markdown artifacts while omitting retained screenshots. Requiring a before image also prevented useful current evidence from reaching the reviewer.
- **Decision:** default a new canonical report to HTML when no format is supplied. Preserve existing report types, explicit Markdown, immutable-type guards, and history. Require `after` for each visual and make `before` optional. Shared HTML labels current-only screenshots; genuine pairs retain their slider. The same visual ID supplies the hero and walkthrough image. Full-delivery preflight rejects empty visuals when the saved run retains PNG/JPEG/GIF/WebP evidence and asks the agent to select an inspected current image. Runs without images remain valid text-only deliveries; `metrics: []` remains valid.
- **Consequences:** the agent maintains `.groundwork/`, writes the brief, selects evidence, and inspects the published content. Groundwork does not upload every retained file. A requested comparison without a genuine before capture remains unverified even when useful current screenshots are published. Never fabricate a baseline or treat a stated limitation as completion. No new required-artifact or expected-output schema is introduced.

## Related guidance

- [Delivery skill](../../skills/deliver-pr/SKILL.md) and [brief contract](../../skills/deliver-pr/references/delivery.md)
- [Verification record journey](../guides/verification-records.md)
- [Workflow](../../WORKFLOW.md#pr-delivery)
