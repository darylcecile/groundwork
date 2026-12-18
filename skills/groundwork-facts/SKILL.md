---
name: groundwork-facts
description: Use when planning review evidence, previewing Groundwork Facts offline, opening a PR, or sharing results after a push to an existing PR. Inspect the saved run and HTML.
---

# Groundwork Facts

Start with the question a reviewer needs to answer. Use Simplified Technical English. Write short sentences in active voice. Keep identifiers, units, statuses, and quoted evidence exact.

Before editing, preserve the human request, constraints, and original plan. Keep agent proposals and later approvals separate. Use [Choose review evidence](references/review-evidence.md) to select relevant questions A–J and specialist Facts. It includes driver examples for a lost result and an optional mutation sample. Never store secrets, private reasoning, or raw conversations.

Lead the **Assessment** with any result that contradicts the claim. State the request, actual change, failures, and gaps. Give each fact once. Do not assign a trust score. In the brief, use `summary` for observed behaviour, `changes` for code changes, and `limitations` for unresolved questions. Preserve the original scope in `intent`. Use `milestones` for sourced decisions and feedback.

## Select the evidence

Run `groundwork view report <id>` with the ID from the verification command. Check the source, frozen requirements, and current assessment. Inspect the assertions and saved evidence. Distinguish new executions from reused results. Keep failures and missing observations visible. Use `verify-work` if the task requires new evidence.

Keep a small review on one page. Inspect these sections when relevant:

- **Behaviour:** Compare matching cases and ordered execution steps. For real before/after evidence, run `groundwork verify <check> --base <ref> --fresh` with a driver that exercises `GROUNDWORK_SOURCE_DIR`. Keep missing or mismatched observations visible.
- **Test proof:** Follow each claim to its assertion and evidence. Check which tests would detect the fault. Inspect changed expectations and any lost coverage. Never run mutation commands without explicit opt-in.
- **Impact:** Compare actual changes with the request and frozen plan. Check affected consumers against observations. Mapped paths alone show possible impact.
- **Code tour:** Group changed files by behaviour. Explain the decision in each chapter. Give the reviewer one concrete thing to check. For a change in architecture, trace one operation through both revisions. Use `flow` only when the source supports both paths. This is your explanation of the code. It cannot prove execution.
- **Agent trace:** Distinguish local implementation activity from CI planning and verification. Use explicit records for decisions and approvals. Tool activity cannot satisfy a requirement or change the verdict.
- **Measurements:** Select recorded operations by check and name. Link output requirements with `metrics[].requires`. Compare the same workload, result set, and unit. Fewer calls with lost results indicate a regression. Use the time for the operation itself to assess speed.
- **Visual changes:** Select inspected before and after images from the run. Match the fixture, state, and viewport. Name the baseline and the visible difference. A new calendar card in a screenshot cannot prove that its link opens the correct week. Check the interaction separately. Groundwork checks both file hashes. If one image is missing, state the gap.

## Use the current session during implementation

Run Groundwork yourself. Never ask the user to run commands or copy IDs. For an existing run, use its saved snapshot. Do not attach later activity.

1. Before implementation, run `groundwork trace status`. Never install hooks automatically. The user integration requires explicit permission to record this user's activity for one selected harness in **all Groundwork-enabled projects on this machine**. For the current harness, run `groundwork trace install current` from any folder only with that permission. Respect project trust. The harness needs `groundwork` on its `PATH`.
2. Run `groundwork trace status` again just before verification. For an active match, use `groundwork verify ... --trace current`. Groundwork uses `OPENCODE_SESSION_ID`, `CLAUDE_CODE_SESSION_ID`, `CODEX_THREAD_ID`, or `COPILOT_AGENT_SESSION_ID` to identify this session. Never choose the latest trace. Use `--trace <trace-id>` only if a trusted source links the ID to this session.
3. Without a match, verify normally. Report missing activity only if expected. Use the verification **run ID** for preview and publication. Both read the snapshot from verification start. CI does not receive local traces automatically.

Allow for skipped calls. A Codex `PostToolUse` event can follow a non-zero exit. Do not infer success from the event. Copilot CLI supplies no call ID. Its trace shows completed calls only, without duration.

The hooks record only in projects with `.groundwork/verify.d/` or `.groundwork/verify.json`. Groundwork ignores obsolete project hook commands. Leave team settings intact. Remove old project hooks manually only with separate permission.

With permission, use `groundwork trace uninstall <harness>` to remove the user integration across projects. `groundwork trace clear <trace-id>` removes only current local activity for that session in this workspace. It leaves saved runs intact.

## Example: keep the release total stable

Consider a hypothetical fix for the [Launchpad code tour](https://github.com/github/pr-artifacts-getting-started/pull/1). The `board-filter` check starts with nine tasks. Three are complete.

Use the version-1 brief in the local `deliver-pr` skill's `references/delivery.md`. Replace the example with your diff and evidence. Use project-relative paths for the brief and changed files. Image paths start at the run directory. Each side of `flow` needs 2–6 steps of 1–80 characters each.

```json
{
  "version": 1,
  "title": "Keep the release total stable when users filter tasks",
  "summary": "With Engineering and High selected, the board shows two cards. The release total stays at 3 of 9.",
  "why": "Filters changed the total even when no task changed status.",
  "changes": ["Count completed tasks before applying the card filters."],
  "limitations": ["The check did not exercise a filter with no matches."],
  "chapters": [{
    "title": "Separate the total from the card list",
    "summary": "Check that only the card list uses the filtered tasks.",
    "files": ["demo/index.html"],
    "visuals": [],
    "flow": {
      "before": ["Read tasks", "Filter tasks", "Count completed tasks in view", "Show total"],
      "after": ["Read tasks", "Count completed tasks on the board", "Show total"]
    }
  }],
  "visuals": [],
  "metrics": []
}
```

## Preview and review

```text
groundwork facts --run <id>
groundwork facts --run <id> --base main --delivery .groundwork/tmp/pr-delivery.json
groundwork facts --run <id> --since <prior-run-id>
```

The first command needs only a saved run. Use `--base` to include changed files when the checkout matches that run. Preview with a brief requires `--base` because every brief must have a chapter that names changed files. Replace `main` with the actual base ref. Preview works offline. It saves HTML with the external run and prints the paths. It runs no checks.

Use `--since` only for an earlier local run of the same project. Compare the two records. This cannot establish that a person reviewed either revision. For **Since review**, confirm the reviewed commit and its evidence. Check feedback, changed rules, reruns, reused results, and checks still due. Report a missing review baseline.

Open the printed files. Can a reviewer find the verdict, source, and gaps before opening details? Follow a claim to the saved evidence. Check each flow against the diff. Check chart values and captions against the run. Exercise the controls at wide and narrow widths. Check that labels and both images remain readable. Correct the brief and regenerate the preview if necessary. Keep the saved result intact.

Check small text diffs inline in the overview and code tour. Compare them with Git for offline previews with `--base` and with GitHub patches for published PRs. Expect a pinned comparison URL field only if a patch is unavailable or too large and a link exists.

## Deliver an authorized PR update

For PR work, load the local `verify-work` and `deliver-pr` skills. Verify before pushing. A push alone does not authorize PR creation or artifact publication. For authorized delivery, inspect the offline preview. Confirm that the completed run matches the clean checkout and pushed head. If CI publishes the requested artifacts, inspect that delivery. Otherwise publish once locally:

- **New PR:** `groundwork create pr --run <id> --delivery <file> --facts [--base branch] [--draft]` creates the PR and publishes Facts together.
- **Existing PR:** `groundwork publish pr [number-or-url] --run <id> --facts` preserves the body. Add `--delivery <file>` only when authorized to update the managed description.

To inspect file overlap with other open PRs, opt in with `--facts --peers` on creation or publication. Identify the exact revisions tested. Overlap cannot establish a merge result. In the reusable workflow, use `facts: true` and opt in separately with `facts-peers: true`. Only `delivery` permits a description update. CI must download the matching run. Missing or altered evidence blocks Facts publication.

Check `groundwork view pr [number-or-url]`. Read back the artifacts at the intended head. A new Facts report defaults to HTML. An existing Markdown `groundwork-report` keeps its type and shows a short provenance record. Review the separate **PR outcome** HTML overview and the PR body. Report the run ID, paths or URLs, evidence, and gaps. State any publication or inspection failure separately.

GitHub blocks normal navigation from comparison links in the hosted artifact iframe. If a fallback URL appears, open it separately. Check both commit SHAs and the target file. When you have access to an authorized, signed-in browser, exercise the controls in the published artifact. If you cannot do this, report the published interaction as unverified.
