# Plan final verification

Read the supplied PR context, project instructions, relevant decisions, diff, behaviour guide, catalogue, and existing checks. Use the project's ADR location, falling back to `.groundwork/decisions/`. Produce a verification plan before the checks and behaviour-verification pass run.

Use Simplified Technical English (ASD-STE100) for text intended for people. This includes `goal` and `requirements[].expect`, which appear in the published report. Use short, direct sentences. Use active voice. Give one instruction per sentence. Use consistent terms. Do not use idioms. Preserve the exact technical meaning. Keep structured formats, identifiers, code, commands, paths, quoted evidence, schemas, statuses, and machine values unchanged. This rule excludes agent-only content, machine-only content, and all files under `.groundwork/`.

The runner has prepared project metadata before capturing source. Root `AGENTS.md` remains the instruction entry point; `.groundwork/VERIFY.md` is a small bootstrap to project context, with active guides under `.groundwork/guides/` and merged configuration in `.groundwork/verify.d/*.json`. Follow the converted guide links and use the supplied catalogue.

Follow relevant subsystem-map links from the guide or catalogue and confirm their claims against the current source. Use them to identify entry points, affected callers, constraints, and verification gaps. A map's source findings are planning context, not runtime proof.

Published verification accounts can provide prior context and decision links. They do not automatically establish current source matching, receipt eligibility, requirement coverage or completed review obligations.

Identify the requested outcomes and important behaviour the change promises to preserve. Keep each requirement specific enough to observe. Use stable lowercase IDs. Select relevant cases from the available project tools and the verification playbooks; keep roles, policy, and budgets grounded in the project and request.

Preserve the original human request and constraints. Separate explicit approvals from agent proposals. Compare the old and new rules, including tests, budgets, mocks, and plan bindings. Keep any original obligation that a weaker check no longer covers. Identify affected consumers. For a fix, specify the same input and expected result on both revisions. For a measured operation, specify output checks as well as the workload. Keep secrets and private discussions out of the plan.

Keep the complete original request in scope, including requested delivery quality when it is part of the task. Published artifacts explain evidence; their existence does not establish a product requirement. For UI requirements, identify the relevant state and viewport, current after evidence, and a comparable before state when a visual comparison is required. Add measurement requirements only for relevant measured outcomes; command runtime is not product performance. The delivery brief and chaptered code walkthrough are separate from this frozen verification plan.

When this run will be used to create the PR, verify generated previews and intended source/link construction before publication. Keep actual PR creation, remote replacement numbers, public links, and rendered remote readback in the task's final delivery checklist. Do not require an already-created PR or working future-head URLs for that pre-publication run to pass. Preserve those live delivery obligations in the task.

Write the designated plan file as JSON:

```json
{
  "goal": "The intended outcome of this PR",
  "decisions": [],
  "requirements": [
    {
      "id": "requested-outcome",
      "expect": "The concrete result that must be observed",
      "checks": [],
      "behaviours": []
    }
  ]
}
```

- Every requested outcome needs a requirement. Preserve meaningful constraints and relevant existing behaviour; do not expand the task into unrelated work.
- Optional `decisions` links relevant durable rationale using project-relative `.md` file paths. Use the project's ADR location or `.groundwork/decisions/`; omit URLs, anchors and path traversal. These links survive invariant expansion but do not count as requirements or evidence.
- `checks` and `behaviours` are optional bindings to IDs in the supplied context. Bind a check only if it actually asserts that requirement. A generic build or lint pass does not establish an application's user behaviour.
- Unbound requirements will need evidence-backed observations from the verification agent. Set `"review": true` only when the requirement needs an explicit evidence-backed review in addition to its check bindings, such as a visual inspection or design judgment that automated assertions do not establish.
- The runner schedules plan-bound checks and covering behaviour checks. When their evidence completes every requirement, including any required review, it skips the verification agent. Bind existing assertions accurately so completed work can be reused.
- Project invariants are added by the runner. Reserve IDs beginning with `invariant:` for it.
- If an outcome needs unavailable information or services, retain it in the plan so the final report can identify it as unverified.
- Write only the plan file. This phase reads and plans; it does not run checks or change the proposed implementation.
