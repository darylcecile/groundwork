# Code-quality decisions in context

These examples illustrate decisions. Use the actual contract and conventions of
the code you are changing.

## Resolve decisions before a call

This cleanup handler must log one selected error every time it runs: combine
a truthy `failure` with `error` only when they are distinct; otherwise log
`error`. Keep both the call count and conditional construction unchanged.

```js
// Before: the argument hides the decision about which error to log.
logCleanup(
  failure && failure !== error
    ? new AggregateError(
        [failure, error],
        "Supervisor execution and terminal cleanup failed.",
      )
    : error,
);

// After: make each path visible before calling the logger.
if (failure && failure !== error) {
  const combinedError = new AggregateError(
    [failure, error],
    "Supervisor execution and terminal cleanup failed.",
  );
  logCleanup(combinedError);
} else {
  logCleanup(error);
}
```

The repeated `logCleanup` call sites expose the two paths; only one executes.
A named local keeps the constructed error readable without a new helper.
If a handler's contract instead logs only when a distinct failure exists,
keep the call inside that conditional and omit the `else`; adding an
unconditional call would change behavior.

## Keep a direct sequence; extract when the boundary earns it

A request handler reads a page size, applies the default only when the value is
absent, and rejects zero or values above the service limit before listing records.
Those three steps are clear together. Splitting them into a forwarding service,
two validators, and a factory makes the order and differing meanings of absent
and invalid harder to see. An internal rename to `requestedPageSize` can be
enough. Preserve the existing invalid-input behavior; run the existing relevant
checks. A rename alone doesn't need a new test or class.

Compare a single export caller that has to decide when to publish a finished file,
rename it into place, and delete temporary data on failure. A cohesive operation
such as `publishExport` can own that sequence and its failure contract even with
one caller. An interface and registry for hypothetical output backends would
still be extra. Check the actual storage guarantees before assuming rename is
atomic, and verify how a failed export affects the previous published file if
that is part of the contract.

## Share one policy; keep similar calculations independent

Two checkout entry points both implement the same rounding rule for a currency.
If they must agree when the rule changes, give the rule a common owner. A function
returning `totalCents` makes the scale visible; use a validated money type if
wrong currency or scale can enter at multiple boundaries. A separate loyalty
discount that happens to round identically today can stay independent if it has
different business owners and valid future rounding decisions. A generic
`adjustAmount` with flags for checkout and loyalty would make that difference
harder to maintain. A common arithmetic primitive can still serve distinct rules.

## Preserve absence and failure through a read path

A list screen shows “No saved reports” when a fetch succeeds with `[]`. Replacing
an exception with `[]` suppresses the error state and may cause a client to cache
false emptiness. Preserve the failure through the reader and translate it at the
response boundary, where the caller can distinguish failure from absence. A
cached result might be a valid fallback if the product permits stale data and
can label it as such. Verify both a reachable dependency failure and a genuine
empty result through the existing API seam if those outcomes are not already
covered.

If the caller's existing contract requires read failures to reject the promise,
this change corrects a bug. It intentionally changes behavior on failure:

```js
// Before: a failed read resolves to the same value as an empty result.
async function listReports(store) {
  try {
    return await store.readReports();
  } catch {
    return [];
  }
}

// After: an empty read still resolves to []; a failed read rejects.
async function listReports(store) {
  return store.readReports();
}
```

## Keep the invariant true at the write

A reservation handler accepts a syntactically valid seat identifier. It then
reads the seat as free and writes a booking. Two requests can both observe “free”
before either writes. Parsing and a preflight check make the input usable and can
improve error feedback; neither makes the write safe. Use the project's storage
mechanism to make the decision authoritative, for example by combining a
conditional state transition with booking creation in a transaction. Translate
the losing attempt into the established unavailable outcome. If retries are
part of the contract, distinguish the same logical booking attempt from another
customer booking the seat. A test of two callers at the relevant storage seam can
check that only one booking survives; a single happy-path unit test cannot do so.

## Bound retries without giving up cancellation

A request reads a report from a service that sometimes returns `503`. A
`for (;;)` that immediately retries every failure can keep the caller waiting
indefinitely and add load during an outage. If this read is safe to repeat and
the client does not already retry it, start the first attempt without backoff
if the caller is still active and the deadline permits. Count it toward the
attempt limit and cap each attempt by the time left on the overall deadline.
After an eligible transient failure, wait with capped, jittered backoff, never
retrying earlier than an applicable `Retry-After` allows. If the delay leaves
no time for another attempt, return the failure instead of cutting the wait
short. Let cancellation interrupt both the request and the wait and prevent
another attempt. A write that could already have succeeded needs a guarantee
against duplicate effects before the same policy is safe.

## Test the contract, not a restatement of the code

A shipping rule says that a subtotal of exactly 5,000 cents qualifies for free
shipping. Use fixed inputs and expectations from the rule, such as 4,999 cents
with the usual fee and 5,000 cents with zero fee. An expectation computed using
the same threshold comparison as production can reproduce the same off-by-one
error. The narrow calculation seam is enough if it receives cents directly; if
the bug is in conversion from the order format, exercise that entry point as
well. Avoid asserting which helper performed the calculation or adding cases for
already covered behavior.
