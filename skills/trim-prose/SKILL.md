---
name: trim-prose
description: Audit agent instructions, replace manual checklist steps with automated checks, address recurring mistakes, or make nondeterministic checks reliable. Excludes ordinary copyediting.
---

# Trim prose

For each passage, identify the decision it changes or the failure it prevents. For “agents keep forgetting…”, start with the missed outcome before writing another instruction.

For an audit, quote the exact text to cut or replace and explain why. Apply only authorized changes. Permission to edit guidance does not extend to changing behavior.

## Decide once per rule

Check referenced paths and command definitions. Trace the normal workflow through configuration and tests. Inspect what runs, what it asserts, and whether failure blocks the operation.

- **Filler or duplicate:** Delete empty advice. Keep one copy where everyone who needs it will see it.
- **Stale pointer:** Confirm the path or command was retired. Remove it or point to its verified replacement.
- **Policy or judgment:** Keep approvals, useful rationale, and decisions that require judgment. Flag conflicts with current behavior for resolution. Preserve the policy.
- **Already enforced:** Prove coverage below. Delete only the covered reminder. Keep a short instruction for any bypass. Avoid a second check.
- **Measurable gap:** Prevent invalid input at the boundary or extend a required check in the normal workflow. Put the fix in the failure message. Keep the reminder until enforcement works.

## Prove coverage before cutting a reminder

Use executable assertions on observable results. A model’s guess cannot establish compliance. Control variable inputs such as time and prior state. The same inputs must give the same verdict.

Safely reproduce a real violation through the usual entry point. Confirm the intended failure, exit status, and absence of prohibited effects. Check that a valid case succeeds with the expected effects. Try the relevant edge case. Identify paths that skip the check or ignore failure.

For each reminder removed because of new or existing enforcement, cite the failing and passing results that show coverage.

## Example: Generated client

**Before:** “Always check that the generated client matches the schema. Remember to run `make generate` after schema changes. Double-check for stale files before merging. Get explicit approval before publishing.”

The required `make test` runs the generator in a clean directory and compares the file trees. A changed schema with stale output and a deleted client file each block merging. Both pass after regeneration. The diagnostic says: “Generated client differs. Run `make generate` and commit the changes.”

**After:** “Get explicit approval before publishing.”

## If a reminder’s value is unclear

Optionally choose a measure first, such as corrections per task. Run a few representative tasks with and without the line from identical starting states. Compare paired results without showing reviewers which version ran. Keep the line if results are inconclusive.
