---
name: code-quality
description: Write and change code so its behavior is correct and its logic is easy to understand and maintain. Use when implementing a feature or fix, choosing a code design, simplifying or refactoring existing code, or reviewing a code change for correctness and maintainability.
metadata:
  version: "1.0.0"
---

# Write code people can safely change

Make the requested behavior work through the project's normal entry points.
Choose the smallest complete implementation a maintainer can understand and
change without reconstructing hidden assumptions. Apply this within the existing
project workflow; scale investigation and verification to the consequences.

## Establish the contract

- Read the relevant instructions, nearby implementations, entry points, callers,
  and checks. Trace how the affected data or state moves through the system. Use
  the actual versions and documented guarantees when an API detail matters.
- Identify what should change and what callers still rely on: accepted inputs,
  outputs, error behavior, persisted or wire formats, ordering, and side effects.
  Check older data and alternate callers when they can reach the changed path.
- For a bug, find the condition that fails and trace it to the responsible code.
  Reproduce it when practical. When evidence is incomplete, test a hypothesis
  that distinguishes likely causes rather than stacking speculative fixes.
- For an implementation decision, name the difficulty: an invalid state, hidden
  effect, repeated policy, expensive operation, or confusing control flow. A
  style preference, metric, or pattern name alone does not establish a problem.

## Write the smallest complete solution

- Start with the existing owner and idioms. Reuse an implementation when its
  contract fits; reuse a platform facility or dependency already in the project
  when it solves the problem directly. Keep unrelated cleanup out of the change.
- Arrange code so a reader can follow the normal path and its exits. Use domain
  names and useful intermediate values. Prefer a cohesive sequence to either a
  dense expression or a string of helpers that must all be read together. Keep
  temporary state local; avoid widening its lifetime to shorten a signature.
- Do not put conditional (ternary) expressions inside function, method, or
  constructor arguments. Resolve decisions before the call with a meaningfully
  named local or clear `if`/`else`. Prefer a readable local or repeated simple
  call site to hiding control flow in an argument. See the
  [call-argument example](references/examples.md#resolve-decisions-before-a-call).
- Use explicit control flow for nontrivial branching, including outside arguments.
  Moving a long ternary into a `const`, IIFE, or helper just to hide it does not
  make it clearer. A simple standalone ternary assigning a clearly named value
  can stay when immediately readable.
- For loops that should finish, show what ends them and how each pass advances
  or consumes a work budget. Prefer an explicit condition over `for (;;)` when
  it makes equivalent code clearer; keep a clear `break` or `return` when that
  is the natural exit.
- Share decisions that must stay consistent, such as a calculation rule with
  one owner. Similar syntax belonging to independent policies can stay separate.
  Reconsider an abstraction when each caller adds an unrelated mode or flag.
- Extract a boundary when it conceals a coherent detail, centralizes an invariant,
  or isolates a real source of change. It can earn its cost with one caller. Ask
  what the caller can stop knowing: if the answer is nothing, a direct call or
  inline code is usually clearer. Keep interfaces small enough to understand and
  sufficient to use correctly without an undocumented sequence of calls.
- Use function size, branching, and duplication to locate friction. Improve the
  total reasoning burden instead of moving complexity to another file or meeting
  a line, branch, or caller count. When two solutions are sound, favor the one
  that fits the language and repository; explain consequential deviations.
- Name values by meaning. Preserve units, scale, and range where they matter.
  Use comments or API docs for contracts, constraints, reasons for surprising
  choices, or mechanics that would otherwise require mental simulation. Keep
  them near the code they explain and update them with the behavior.

## Make states, failures, and effects explicit

- Keep an authoritative owner for state. Derive values when storing a second
  copy would introduce synchronization work. Use explicit states or types when
  they rule out combinations, distinguish outcomes, or prevent a meaningful
  unit mix-up. Preserve valid zero, false, or empty values where distinct from
  absence.
- Validate external data at the boundary that accepts it: check its consumed
  representation and relevant domain constraints, then pass on the guarantees
  the code actually established. A cast is not a runtime check. Parsing once
  does not keep a fact true across concurrent writes; enforce dynamic state
  constraints where the action can be decided reliably.
- When code handles untrusted input or protected data, authorize protected actions
  on the specific resource. Use protections where data is consumed, such as
  parameterized queries; input validation alone is insufficient. Keep secrets and
  sensitive details out of outputs and logs unless their disclosure is authorized
  and required by the contract.
- Keep expected absence, rejected input, and unexpected failure distinct when
  callers need to react differently. Use the project's error idiom. Catch where
  you can recover, translate, or add useful context. Preserve diagnostic causes.
  A fallback is appropriate only when it leaves a valid outcome the caller can
  accept.
- If work can fail partway, overlap, or be retried, trace what is already visible
  or durable at each point and who owns recovery. Choose atomicity, partial
  results, or compensation according to the contract.
- Retry remote calls only for eligible transient failures when repeating the
  operation is safe or duplicate effects are prevented. A timeout can leave the
  outcome unknown. Reuse the client's retry policy when it fits; avoid stacking
  retry layers. Limit total attempts and use an overall deadline covering both
  attempts and waits, distinct from each attempt's timeout. Use capped backoff
  with jitter where appropriate.
  Honor applicable `Retry-After` guidance; stop if the requested wait leaves no
  time for another attempt. Propagate cancellation to calls and retry waits.
  A JavaScript `Promise.race` timeout only ends the wait. Cancel underlying work
  where the API supports it; otherwise keep responsibility for its completion
  and don't assume it stopped. Even API cancellation may not stop server-side
  effects or roll back writes.
- Keep resource and task lifetimes visible. Identify who releases what was
  acquired, observes background failures, and cancels work when its owner goes
  away. Long-lived workers and event loops can run until shutdown: give them an
  owner, let them wait for work without busy-spinning, and make that wait
  cancellable. Reuse existing lifecycle and transaction mechanisms.
- For performance work, trace the amount of work at plausible scale and measure
  consequential claims on a representative workload. Preserve ordering, effects,
  and failure behavior when reducing work or introducing caching or concurrency.

## Refactor without changing the contract by accident

- State the friction the refactor should remove. For risky restructuring,
  establish evidence for the behavior that must survive. Inspect failure and
  compatibility paths as well as successful return values: a reordered check,
  different default, or altered side effect may be observable.
- Keep substantial behavior-preserving transformations distinguishable from
  intentional behavior changes. Use coherent steps that can be understood and
  checked in isolation; a local rename that makes a fix readable can stay with
  it. Preserve behavior assertions even when changing an implementation seam.
- Inspect consumers and history before deleting compatibility code or checks
  whose purpose is unclear. Confirm the proposed change reduces the original
  friction or leave the existing structure in place.

## Verify the behavior you are claiming

- Use the project's required checks and existing workflow. Select evidence that
  reaches the changed behavior: a small pure check for a calculation, a real
  boundary exercise when correctness depends on persistence or integration, and
  a representative workload for a performance claim. Inspect actual outcomes.
- Add a test when required or when it catches a meaningful regression that
  current checks miss. When practical, see a bug reproduction fail for the
  intended reason and pass after the fix. Keep input and expected result visible;
  derive the expectation from the contract or a fixed example, independently of
  the implementation under test.
- Assert observable results and effects. Assert an interaction when it is part
  of the contract, such as issuing one notification after a successful commit.
  Avoid pinning arbitrary helper calls, adding tests for cosmetic edits, or
  adding a framework solely to verify a local change. Coverage can show which
  paths ran; it does not show their important outcomes were checked.
- Review the complete diff in context for missed paths, accidental behavior
  changes, and unnecessary complexity. Check what changed through the normal
  entry point when possible. State what the evidence supports and any material
  gaps; a build, static inspection, and runtime exercise prove different things.

## When asked to review

Keep review read-only unless repairs are requested. Establish the intended
behavior and read enough surrounding code to confirm what reaches the changed
path and what safeguards already apply. Prioritize defects and material design
costs. For each finding, give a location, trigger, consequence, and proportionate
correction. Distinguish regressions from existing issues, uncertain concerns from
confirmed ones, and optional polish from required fixes. No findings is a valid
result; state the scope and any material verification gap.

## References

- Open [worked examples](references/examples.md) when simplifying call arguments,
  deciding whether to extract a boundary, preserving an error, bounding a retry,
  or testing a subtle behavior change.
- Open [research and tradeoffs](references/research.md) when maintaining or
  challenging this guidance, or when apparently conflicting advice needs context.
