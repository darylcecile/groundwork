# Review evidence in Groundwork Facts

- **Status:** Accepted design, before implementation
- **Date:** 2026-12-18
- **Extends:** [Groundwork Facts from saved evidence](groundwork-facts.md). Keep its publication rules and the [user trace consent and privacy rules](user-trace-hooks.md).

## Reason

A passing suite can miss a boundary case. A change can also make a check easier to pass or reduce the work that a measurement covers. Reviewers need to see the inputs, actual results, changed rules and remaining gaps together. They also need to know which decisions came from a person and which changes an agent proposed.

## Decision

Make evidence collection and preparation part of the default agent workflow. Use Simplified Technical English. Start with the **Assessment**: what the person requested, what changed, what failed and what remains unverified. Lead with any evidence that contradicts the claim. Let the reviewer follow each conclusion to its source. Do not calculate a trust score.

Use **Behaviour**, **Test proof**, **Impact**, **Code tour** and **Agent trace** in that order when relevant. Keep small reviews on one page. Give specialist Facts, measurements or visuals a separate view only when the detail helps the reviewer. State each fact once. Omit irrelevant sections. Keep missing evidence for a relevant requirement visible in the assessment.

### Questions the report must answer

**A. Which behaviours changed?** Run each case with identical input, starting state and workload on both revisions. Show the input, expected result and actual before and after results together. Let reviewers filter by changed, preserved, unexpected and untested cases. A preserved result can still be wrong. Identify missing observations and mismatched inputs. Never fill an actual result from the expectation.

**B. Which errors would the tests detect?** Target plausible faults in changed behaviour. Bound the number of mutations and the execution time. Run the original tests on the unchanged candidate first. Apply one fault at a time in isolation. Let reviewers select a fault or test in an interactive detection matrix and inspect the failing assertion or surviving error. Show the missing case when known. Distinguish a surviving fault from uncovered code, a potentially equivalent change, an invalid run or a test that did not run. State the limits of the sample.

In the discount example, four existing tests missed a fault that applied the discount twice. The missing case starts at £55. Subtract £5 once. The eligible amount is £50, exactly at the threshold. The fault gives £45. Keep the original four results separate from any later test of this case.

**C. Did the verification rules change?** Compare the rules, tests and checks in the base and candidate alongside the product change. Show old and new expectations. Flag removed or weaker assertions, skipped tests, replaced snapshots, relaxed budgets, required checks made optional, changed invariants, substituted mocks and plan edits. Show what each change stops checking when the evidence establishes it. Keep the original obligation visible. A pass under a changed rule alone cannot prove the old requirement. Separate existing checks from new and modified checks. Attribute edits only when the source identifies the author. Leave unknown authorship explicit.

**D. Who else can this affect?** Follow the mapped dependencies from the changed behaviour to its consumers. Show which paths the run exercised, which outcomes it checked and which consumers remain unverified. A dependency map alone establishes only possible reach.

**E. Did the fix address the reported failure?** Require the intended assertion to fail before the fix and the same check to pass after it under matching conditions. Show preserved cases separately. Mark the fix unconfirmed if the baseline passed, failed for another reason, changed the assertion or lacks comparable evidence.

**F. Did the work stay within scope?** Compare the human request and constraints with the frozen plan and actual changes. Identify later additions, their source, explicit approvals, missing work and unexpected changes to other parts of the product. Keep agent proposals distinct from human requirements. Preserve the original plan when the scope changes.

**G. Did the operation still return the correct result?** Compare the same operation, workload, units and output checks. Put the correctness result next to each measurement. In PR #2, lookups fell from 19 to 5 and the row count stayed the same. In PR #3, lookups fell from 19 to 14 because five rows disappeared. Show the lost rows as a regression. Neither lookup count measures speed. Require comparable correct results and measured operation time for a speed claim.

**H. What actually ran?** Show UI and API actions in execution order. For each step, pair the expected and observed results with the recorded timing. Attach the relevant screenshot, request and response, error and accessibility evidence when available. Align matching steps before and after the change. Keep a source explanation in the code tour separate from an observed execution.

**I. Why did the approach change?** Build a timeline from explicit records of approach changes, human feedback, reviews, reverts, retries and approvals. Identify the source and actor when known. Link recorded checks and their outcomes separately. Keep local implementation activity distinct from CI activity. Keep private tool inputs, output, transcripts and reasoning out of the report. Never infer a decision, approval or successful check from tool activity.

**J. What changed since the last review?** Identify the reviewed revision and its evidence. Compare it with the current revision. Show changed code, verification rules, requirements, outcomes, responses to feedback and remaining issues. Identify checks that ran again, reused results and checks still due. If the reviewed baseline is unavailable, state the gap. Do not substitute the PR base or an unrelated recent run.

### Conditional specialist Facts

Use the change and the request to select the relevant questions. Show the underlying evidence and the limits of each answer.

| Area | Evidence to show |
| --- | --- |
| API | Contract changes and compatibility results for affected consumers. |
| Dependencies | Added, removed and updated packages, direct or transitive relationships, dependency chains, versions, installed and download sizes, and licence changes. |
| Permissions | Expected and observed allowed and denied actions for each affected role. |
| Data | Schema changes, migration results, data preservation checks and rollback results. |
| Accessibility | Affected interactions, checks performed, findings and untested states. |
| Reliability | All attempts, intermittent failures and retries, including failures before a pass. |
| Other PRs | Overlapping changes and the exact base, head or combined merge state tested. |
| Reproducibility | Source identity, fixture, runner, check and receipt provenance, including reuse. |
| Release | Flags, rollout, monitoring and rollback. Distinguish planned steps from observed results. |

## Consequences

- Use the selected run and its retained evidence for preview and authorized publication. Keep per-PR records outside shared project files. Preserve the original observations, including failed attempts, across reruns and reviews.
- The agent must collect comparable evidence while both revisions are available. A missing baseline limits the conclusion. An example in this decision supplies no evidence for another change.
- Keep publication and trace installation subject to their existing permissions. The default workflow must work without private traces. A trace cannot change coverage or the verdict.

## Research and examples

- [Plausible Is Not Enough: Trust and Evidence in AI-Authored Pull Request Review](https://arxiv.org/abs/2610.21144) and [Investigating Test Overfitting on SWE-bench](https://doi.org/10.1145/3803437.3805574) frame the review and test quality questions.
- [State of Mutation Testing at Google](https://research.google/pubs/state-of-mutation-testing-at-google/) describes how to focus mutation testing on a change.
- [GitLab unit test reports](https://docs.gitlab.com/ci/testing/unit_test_reports/) compare test outcomes across revisions. [Playwright Trace Viewer](https://playwright.dev/docs/trace-viewer) connects actions with timing, snapshots and requests.
