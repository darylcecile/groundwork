# PR delivery brief

Groundwork accepts a version-1 JSON brief with `--delivery <file>`. A relative brief path is resolved from the project root. The brief supplies explanation and explicit evidence choices. The selected run supplies verification results and measurements.

## Example

```json
{
  "version": 1,
  "intent": {
    "request": "Keep the selected theme after restart.",
    "constraints": ["Keep the existing default for new users."],
    "paths": ["src/preferences.ts", "src/app.tsx", "test/theme/**"]
  },
  "milestones": [{
    "at": "2026-12-18T09:00:00Z", "kind": "decision", "by": "agent",
    "summary": "Use the existing preference store. See decisions/theme-storage.md.",
    "requirement": "persist-theme"
  }],
  "title": "Keep the selected theme after restart",
  "summary": "The application restores the saved theme when it starts.",
  "why": "Users had to select their theme after each restart.",
  "changes": [
    "Save the selected theme in preferences.",
    "Read the saved theme before rendering the application."
  ],
  "limitations": ["The rendered result was inspected in Chromium only."],
  "reportFormat": "html",
  "visuals": [
    {
      "id": "theme-after-restart",
      "title": "Theme after restart",
      "summary": "Compare baseline BASE_SHA and the current application at 1280 × 800 after restart. The application now uses the saved dark theme.",
      "before": {
        "path": "theme-persists/baseline/artifacts/theme.png",
        "alt": "Before: the restarted application uses the light theme."
      },
      "after": {
        "path": "theme-persists/artifacts/theme.png",
        "alt": "After: the restarted application uses the saved dark theme."
      },
      "files": ["src/preferences.ts", "src/app.tsx"]
    }
  ],
  "chapters": [
    {
      "title": "Restore preferences before rendering",
      "summary": "Startup reads the saved theme before the first render. This avoids a light frame before the dark theme appears.",
      "files": ["src/preferences.ts", "src/app.tsx"],
      "visuals": ["theme-after-restart"]
    }
  ],
  "hero": "theme-after-restart",
  "metrics": []
}
```

Replace the example paths, baseline, and viewport with the actual run and PR context. The example is not evidence that these files exist or that the behaviour passed.

## Fields

| Field | Content |
| --- | --- |
| `version` | `1`. |
| `intent` | Optional. Preserve the original human `request`. Optional `constraints` lists strings. Optional `paths` lists project-relative scope globs. Keep later proposals separate. Do not derive scope from the final diff. |
| `milestones` | Optional. Use the [driver event fields](https://github.com/darylcecile/groundwork/blob/main/skills/groundwork-facts/references/review-evidence.md#collect-comparable-results). Cite explicit decisions, reviews, and approvals. Omit `by` when the actor is unknown. Exclude secrets and private conversations. |
| `title` | A short title describing the change. Use one line, up to 256 characters. Groundwork uses it for a new PR and preserves an existing PR's title. |
| `summary` | What the change does. |
| `why` | The reason for the change. |
| `changes` | One or more concise change summaries as strings. |
| `limitations` | Known limits or missing observations as strings. Use an empty array when none apply. |
| `reportFormat` | Optional: `html` or `markdown`. Omission inherits the caller's existing managed report type. The first report defaults to Markdown, or HTML with Facts. An explicit incompatible format is rejected before uploads or deletion. |
| `visuals` | Selected before/after image pairs. Use an empty array for changes without relevant UI evidence. |
| `visuals[].id` | A unique identifier used by chapters and `hero`. Start with a letter or number; use letters, numbers, `_`, or `-`. |
| `visuals[].title`, `summary` | The state shown and what changed. Identify the baseline revision and viewport in the visible caption. |
| `visuals[].before`, `after` | Each has a retained evidence `path` and useful `alt` text. Include source and viewport context where needed to identify the capture. |
| `visuals[].files` | One or more project-relative files changed by this PR that explain the visual change. |
| `chapters` | One or more chapters explaining the code changes. |
| `chapters[].title`, `summary` | The chapter topic and a concise explanation of its intent and behaviour. |
| `chapters[].files` | One or more actual changed project-relative paths. Groundwork pins comparison links to the base and delivered head commits. |
| `chapters[].visuals` | IDs of selected visual pairs relevant to this chapter. Use an empty array when no screenshot adds useful information. |
| `chapters[].flow` | Optional: `{ "before": ["Read tasks", "Filter tasks", "Count results"], "after": ["Read tasks", "Count all tasks"] }`. Give 2–6 short process steps per side, up to 80 characters per step. The [Facts code tour](https://github.com/darylcecile/groundwork/blob/main/skills/groundwork-facts/SKILL.md) uses this explanation of the architecture. It supplies no test evidence. |
| `hero` | Required when visuals exist: the selected visual ID whose after image best explains the change. Omit when `visuals` is empty. |
| `metrics` | Optional selection of retained measurements. Omission keeps automatic projection. `[]` omits the metrics artifact. See [Select measurements](#select-measurements). |

Evidence paths are relative to the selected run directory, not the project or brief file. Read the actual saved evidence paths; do not infer them from the example. Images must be PNG, JPEG, GIF, or WebP files already retained and hash-validated by that run. Do not edit `result.json`, replace evidence bytes, or append files to a completed run to make a brief pass validation.

File references use project-relative paths with forward slashes. Use files in the PR diff. For nested projects, keep paths relative to that project's root. Groundwork adds the project prefix for the repository-relative path. Each link uses `/compare/<base SHA>...<head SHA>#diff-<SHA256(repository-relative path)>`, with full commit SHAs. This includes removed files and changes across multiple commits. The walkthrough also states both commits. Inspect the generated targets before delivery.

## Select measurements

The optional `metrics` field has this shape:

```text
metrics?: [{check: string, name: string, label?: string, before?: {check: string, name: string}, requires?: string[]}]
```

`check` and `name` identify a measurement in the saved run. `label` changes only its display label. `before` can select another retained measurement as the baseline. For example:

```json
"metrics": [
  {
    "check": "bundle-size",
    "name": "bytes-after",
    "label": "Browser asset size",
    "requires": ["persist-theme"],
    "before": { "check": "bundle-size", "name": "bytes-before" }
  }
]
```

Use `requires` to name frozen requirement IDs that must hold for the comparison to support a claim. For example, a smaller bundle must still restore the theme. Inspect those outcomes and the driver's `facts.conditions`. Report failed or missing correctness evidence beside the metric. The brief cannot add coverage or change the verdict.

Use the actual identities from the run. Groundwork resolves explicit identities unambiguously and rejects missing measurements, ambiguous groups, or incompatible units or workload context. All values, samples, units, and context come from the run. Native recorded comparisons remain supported. An unpaired scalar is a value, not evidence of improvement.

Use selectors to omit unrelated required-check metrics or to pair authoritative before/after scalars. Omit `metrics` to retain automatic projection; use `[]` when no chart is relevant. The brief accepts no manual measurements or budgets. Do not infer pairs from name suffixes or turn check runtime into a product-performance claim.

## Publication contract

- `groundwork create pr --run <id> --delivery <file> --facts [--base branch] [--draft]` creates or reuses the pushed branch's PR and publishes Facts in one operation.
- `groundwork publish pr [number-or-url] --run <id> --facts` publishes Facts on an existing PR. Omitting the PR uses the current branch. Add `--delivery <file>` only with permission to update the description.
- Add `--peers` only with `--facts` to opt in to file comparisons with other open PRs. Keep the exact tested revision visible.
- For standard delivery, omit `--facts` and supply the authorized brief.
- `groundwork publish pr [number-or-url] --run <id>` shares only the verification record.
- `groundwork view pr [number-or-url]` reads published verification without running checks.

Groundwork owns a marked, project-scoped section of the PR body. A new PR uses the brief title and a marked initial description. An update with a brief replaces that section, preserves text outside it, and keeps the existing title. If an existing body has no managed section, Groundwork appends one. It keeps generated documents and publication receipts in the external run store. Local `result.json`, `report.md`, and evidence remain the frozen account of verification.

Official artifacts use `PUT /repos/{owner}/{repo}/pulls/{pull_number}/artifacts/{name}` with `type`, `body`, and the target `commit_oid`. Markdown uses `generic`; HTML uses `embedded_html` on every write. Stable names belong to the authenticated publisher and project scope. Read artifacts by number to inspect their retained versions. Another author has separate ownership even when the name matches.

Keep the canonical type across updates. If an explicit format conflicts, the error identifies the matching `reportFormat` to use. Groundwork does not delete and recreate the report or provide a force flag. Report-only publication preserves companion artifacts and the PR body. A full brief update removes its explicitly omitted owned slots only after all requested artifacts and the description succeed. Stable updates retain API version history and local run history.

Groundwork checks the head, request, and newer attempts after slow work, before managed mutations, and before final status. It recognizes an exact same-run generated request on retry; human edits still fail the request guard. A detected superseded attempt stops without replacing the newer status. GitHub does not provide an atomic transaction for multiple artifacts and the PR body. Retain partial-delivery receipts and inspect remote state before claiming completion.

## Artifact presentation

[`lib/artifact-views.mjs`](https://github.com/darylcecile/groundwork/blob/main/lib/artifact-views.mjs) owns the standard report, visual, and metrics HTML. [`lib/facts.mjs`](https://github.com/darylcecile/groundwork/blob/main/lib/facts.mjs) renders Facts. Use the shared styles. Do not hand-write artifact HTML. Follow [Primer product UI](https://primer.style/product/getting-started/foundations/color-usage/): functional colors for automatic light and dark modes through `prefers-color-scheme`, system fonts, 14px body text, and 6px radii.

Describe the intended outcome in the plan goal. Put status, counts, and gaps first. Keep failures, inconclusive results, source mismatches, and incomplete runs visible. Put long paths, hashes, and context in labelled [`<details>`](https://primer.style/product/ui-patterns/progressive-disclosure/). Use the code face only for identifiers, paths, SHAs, and commands. Charts start at zero and show exact values and signed changes.

Prefer native HTML controls. Inspect the local preview. When authorized, test interactions in GitHub’s embedded viewer. State any inspection gap.

After renderer changes, compare desktop and mobile captures of the affected pages with Primer in both light and dark modes. Use real passed and failed records. Check that readers can find the result, gaps, and changes at a glance. Functional checks alone are not sufficient.

## Sources

- [Public preview announcement](https://blog.github.com/changelog/2026-12-15-pull-request-artifacts-public-preview/)
- [REST artifact contract](https://docs.github.com/en/rest/pulls/artifacts?apiVersion=2026-03-10)
- [Local verification record contract](https://github.com/darylcecile/groundwork/blob/main/skills/verify-work/references/verification.md#local-records-and-pr-publication)
