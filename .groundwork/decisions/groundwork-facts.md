# Groundwork Facts from saved evidence

- **Status:** Accepted
- **Date:** 2026-12-17
- **Extends:** [PR artifact delivery](pr-artifact-delivery.md) for opt-in Facts reports. The [local record and evidence rules](local-first-verification.md) still apply.

## Decision

Use one preparation and rendering path for offline previews, explicit PR publication, and the reusable workflow. Keep one canonical `groundwork-report` with the versioned record. New Facts reports default to HTML. Preserve the existing type on updates. For Markdown, show a short provenance record and publish the HTML overview as **PR outcome** to avoid repeating the proof. Only an explicit delivery brief authorizes a PR body update.

## Reason

Reviewers need to move from a result to the specific change and its evidence. [GitHub's examples](https://github.com/github/pr-artifacts-getting-started) connect code tours to review questions. [SigNoz #13981](https://github.com/SigNoz/signoz/pull/13981) explains a build change with measured costs and limits. [comark-ui #570](https://github.com/onmax/comark-ui/pull/570) pairs a visible change with its source. These questions need different evidence. Separate views let reviewers inspect the relevant detail while keeping the outcome easy to find.

Repeating the generated status can hide a change in scope. A reviewer needs to know if a search made fewer calls because it returned fewer results.

## Consequences

- State the observed outcome, code change, and limits once each. Preserve contrary evidence. Compare equivalent work before claiming a speedup.
- GitHub blocks normal comparison link navigation in the hosted iframe. Show small text diffs inline in the overview and code tour. Use Git with `--base` offline and GitHub patches for PRs. Show a pinned comparison URL field only when the patch is unavailable or too large and a link exists. Check fallback URLs separately. Exercise published controls in an authorized, signed-in browser when available.
- A preview uses the saved run and its current assessment. It needs no GitHub access. Publication still checks the target source and publisher ownership. A comment cannot satisfy a request for Facts artifacts.
- A chapter can explain a before/after process. The author must check each step against the code. The flow supplies no execution evidence. Only retained measurements and selected, hash-validated image pairs support their respective comparisons.
- CI must download the matching run. Missing or altered evidence blocks Facts publication.
- With Facts enabled, `agent-trace.json` and phase logs record the fixed tool category, phase, duration when available, and completion status. Omit raw Copilot output and session exports. Leave standard logging unchanged. A trace cannot satisfy a requirement.
- Keep standard delivery and PR creation available. Preserve the canonical type and history on updates. See the [verification journey](../guides/verification-records.md#preview-and-publish-groundwork-facts).
