# Choose review evidence

Before editing, freeze the human request, constraints, and agreed scope. Save the original plan with stable requirement IDs. If scope changes, keep that file and save a revision. Record the source of each proposal, correction, and approval. Never infer approval from an agent proposal.

## Choose the questions that apply

Start the **Assessment** with any contradiction. State what the person requested, what changed, what failed, and what remains unverified. Link each conclusion to the source revision, check, assertion, and retained result. Give each fact once. Omit irrelevant sections. Never assign a trust score.

| Question | Evidence to inspect |
| --- | --- |
| A. Did behaviour change? | Compare inputs, expectations, and actual results for each case. Separate changed, preserved, unexpected, and untested cases. Both revisions can preserve the same error. |
| B. Which faults do tests detect? | For a plausible fault, inspect the control run and the test matrix. Select a fault or test. Read the assertion or identify the missing case. State the sample limits. |
| C. Did the rules change? | Compare old and new tests, assertions, skips, mocks, snapshots, budgets, required checks, invariants, and plan bindings. Separate existing, new, and edited checks. State which obligation lost coverage. A weaker check cannot establish the old rule. |
| D. Who else can this affect? | Follow mapped consumers. Separate possible impact, paths exercised, outcomes asserted, and consumers still unverified. |
| E. Did the fix work? | Match the failed baseline case, step, or assertion to a passing candidate result by stable ID. A registered source check without assertion identity cannot prove that it reproduced the reported failure. A changed expectation or passing baseline leaves the fix unconfirmed. |
| F. Did the work stay in scope? | Compare the original request, frozen plan, and actual diff. Identify missing work, extra paths, later additions, and their approvals. Leave unknown authorship explicit. |
| G. Did the operation still return the right output? | Show correctness beside each measurement. Match the operation, workload, units, and output assertions. Measure the operation itself for a speed claim. |
| H. What ran? | Align recorded UI or API steps in execution order. Inspect expected and actual results, timing, images, requests, responses, errors, and accessibility findings. Keep source explanations in the code tour. |
| I. Why did the approach change? | Use dated decisions, feedback, retries, reverts, and approvals. Cite the source and known actor. Show local and CI activity separately. A tool call proves neither approval nor success. |
| J. What changed since review? | Identify the reviewed commit and matching record. Compare files, rules, requirements, outcomes, feedback, and unresolved issues. Identify fresh, reused, and outstanding checks. If the record is missing, show the gap. Never substitute the PR base or latest run. |

Use specialist Facts only for affected areas. Support each summary with a check or observation:

- **API:** changed contract and compatibility for each consumer.
- **Dependencies:** trace each added, removed, or updated package in the lockfile. Put versions in `before` and `after`. For a `dependency` signal, use `details` such as `{"relationship":"Transitive","chain":"table → render → escape","installed size":"32 KiB","download size":"9 KiB","licence":"MIT → ISC"}`. Use `Direct` for a declared dependency. Cite measured sizes and licence records. Leave unknown values explicit.
- **Permissions:** repeat the same edit by role. For each `permission` signal, compare expected and observed access. Example: an editor saves the change; a viewer receives 403 and the data stays unchanged.
- **Data:** migrate a disposable fixture. Compare IDs and values before and after migration. Roll back and repeat the comparison. Record preservation and rollback separately in `data` signals.
- **Accessibility:** interactions checked, findings, and untested states. **Reliability:** every attempt, including failures before a pass.
- **Other PRs:** shared files and the exact base, head, or combined merge state exercised. Overlap alone establishes no conflict or compatibility.
- **Reproducibility:** source, runner, fixture, check, and receipt provenance. **Release:** flags, rollout, monitoring, and rollback. Label planned steps separately from observed results.

## Collect comparable results

Use a project check with `result: "result.json"` and `compare: "regression"` for a fix. Use `compare: "measurement"` with the project's metric budgets for a measurement comparison. Run `groundwork verify <check> --plan <file> --base <ref> --fresh`. Add `--trace current` only for a confirmed active session. The candidate driver runs from the candidate directory in both phases. Start the product from `GROUNDWORK_SOURCE_DIR` each time. Reset the fixture between trials. Keep the same case IDs, input, expected output, step actions, requests, and workload context.

Write the structured result under `GROUNDWORK_EVIDENCE_DIR`. All six `facts` arrays are optional. In this example the `board` check ran five searches. The baseline used 19 lookups and returned 19 rows. The candidate lost five rows. Replace all examples with observations from the actual trial.

```json
{
  "context": {"fixture":"departures","searches":5},
  "observations": [{"id":"results","covers":["keep-rows"],"status":"failed","observed":"Five departures were missing.","evidence":["departures.json"]}],
  "measurements": [{"name":"route-lookups","value":14,"unit":"lookups"}],
  "facts": {
    "cases": [{"id":"rows","label":"Matching departures","input":["","Harbour","AP","City","Bay"],"expected":19,"actual":14,"covers":["keep-rows"]}],
    "steps": [{
      "id":"bay","action":"Search for Bay","expected":"Five rows","actual":"No rows","status":"failed",
      "durationMs":82,"screenshot":"bay.png","request":"GET /departures?q=Bay","response":"200, no rows",
      "errors":[],"accessibility":["The live region announced zero results."]
    }],
    "events": [{"at":"2026-12-18T10:15:00Z","kind":"retry","summary":"Repeated the five queries with the same fixture.","by":"driver","requirement":"keep-rows"}],
    "signals": [{"kind":"api","subject":"GET /departures?q=Bay","summary":"The response omitted five rows.","status":"failed","before":"Five rows","after":"No rows","details":{"consumer":"Departure board"}}],
    "conditions": [{"metric":"route-lookups","checks":["board"],"requirements":["keep-rows"],"cases":["rows"]}]
  }
}
```

**19 → 14 lookups:** lead with the lost rows. Compare row IDs and content as well as counts when the requirement concerns the result set. Even 19 → 5 lookups with all results intact would establish only a change in call count. Neither comparison measures speed. Never use check runtime for this claim.

- **Cases:** `input`, `expected`, and `actual` are JSON values. Omit `actual` when untested. `null` is an observed value. Never copy the expectation into the result. Optional `covers` names only IDs the case asserts.
- **Steps:** supply `id`, `action`, `expected`, `actual`, and `status`. Timing, screenshot, request, response, errors, and accessibility notes are optional. Use concise text for request and response. Screenshot paths point to retained PNG, JPEG, GIF, or WebP files relative to the trial evidence directory.
- **Events:** use an ISO timestamp with time zone. Choose `decision`, `correction`, `review`, `revert`, `retry`, `approval`, `exception`, or `blocker`. Optional `by` is `human`, `agent`, or `driver`. Optional `requirement` names a plan ID. Cite a decision or review reference in `summary` when relevant.
- **Signals:** choose `api`, `dependency`, `permission`, `data`, `accessibility`, `reliability`, `cross-pr`, `release`, or `integrity`. `before` and `after` are optional text. Optional `details` maps names to strings. Steps and signals use `passed`, `failed`, or `inconclusive`.
- **Conditions:** name the measured `metric`. Link applicable check, requirement, and case IDs. Inspect the underlying assertions even if the measurement meets its budget.

Keep IDs unique within each list. Keep `facts` within 256 KiB and each list within 200 entries. Use public fixture data. Remove secrets and personal data **before** writing logs, images, or reports. Exclude raw tool inputs, outputs, transcripts, and private reasoning. Inspect the saved files before sharing.

Case and step failures affect verification. Missing actual results leave gaps. Signals, events, and mutation rows alone cannot establish coverage. Preserve fresh assertions and their evidence, including failed attempts. Inspect the trial result, images, and logs by run ID.

## Sample a plausible fault

Use mutation testing only with explicit project opt-in. Review every command. Use trusted, self-contained tests and disposable fixtures. Temporary copies do not sandbox shell commands. Do not use live services, secrets, or the user's data. A full `groundwork verify` selects every configured check. Register this candidate-only check in `.groundwork/verify.d/` only when that is intended:

```json
{
  "checks": {
    "discount-faults": {
      "command": "groundwork mutate .groundwork/config/discount.json",
      "expect": "The discount tests detect a second subtraction.",
      "result": "result.json"
    }
  }
}
```

Example `.groundwork/config/discount.json`:

```json
{
  "tests": [{"id":"original-four","command":"bun test test/discount.test.mjs"}],
  "mutations": [{
    "id":"twice","title":"Apply the discount twice","path":"src/discount.mjs",
    "find":"total - discount","replace":"total - discount - discount",
    "missingCase":"Subtract £5 once from £55. The result qualifies at £50.","equivalent":false
  }],
  "timeoutMs":5000,"budgetMs":30000
}
```

Use unique IDs and one exact `find` match per mutation. `missingCase` and `equivalent` are optional. Use up to 32 test commands and 16 faults. Optional `timeoutMs` limits each test (default 10000, maximum 60000). Optional `budgetMs` limits the sample (default 60000, maximum 300000). Use separate commands for individual test results.

Run `groundwork verify discount-faults --fresh`. The project driver `groundwork mutate <spec.json>` runs controls on the unchanged candidate first. Only after they pass does it apply one fault at a time in fresh copies. It writes observations and `facts.mutations` to `GROUNDWORK_EVIDENCE_DIR/result.json`.

Example fragment inside `facts`:

```json
{
  "mutations": [{
    "id":"twice","title":"Apply the discount twice","path":"src/discount.mjs",
    "results":[{"test":"original-four","status":"missed","evidence":"mutation-1-1.log"}],
    "missingCase":"Subtract £5 once from £55. The result qualifies at £50.","equivalent":false
  }]
}
```

`evidence` is an optional trial-relative log path. A `detected` result can include a public-safe `diagnostic` string of up to 512 characters. The built-in driver reports only bounded scalar equality diagnostics, such as `Expected 50, received 45.` Inspect the failing assertion.

A passing test means `missed`. Use `uncovered` only with external coverage evidence. Keep `error` and `not-run` distinct. An undetected fault marked `equivalent: true` is inconclusive. Document why it might be equivalent.

Here the four tests missed a real fault. £55 less £5 qualifies for free delivery at exactly £50. The second subtraction gives £45 and adds a fee. Keep the original four results separate from a later run that detects the fault.
