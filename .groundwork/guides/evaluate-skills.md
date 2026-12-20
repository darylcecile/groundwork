# Evaluate skills and instructions

From the project root, run `node --test evals/runner.test.mjs` for offline runner
checks. These test the grader and a simulated CLI, not model behaviour.

For live evaluations, install Bun and authenticate GitHub Copilot CLI, then use:

```sh
node evals/runner.mjs --list
node evals/runner.mjs --case explain-retries --model <model> --repeat 3
node evals/runner.mjs --model <model> --repeat 3 --mode baseline
```

Omit `--case` to run every case. The default `enabled` mode copies the current
skills, root `AGENTS.md` and `.groundwork/VERIFY.md` into a fresh synthetic
project; `baseline` omits all three and skips routing expectations. The
`installed-instruction` case instead runs `groundwork install` in a separate
temporary home and copies its generated Copilot global instruction into the
trial home, without the project `AGENTS.md`. Compare the
same cases, model and number of trials between modes. The fixture includes a
small greeting CLI; it is not a copy of the repository. Copilot gets a fresh
home, no configured MCP servers, and denied shell, writes, URL access and memory.
These permissions are not an OS sandbox; run only on a trusted machine and use
an isolated container for stronger isolation. The fixture is removed after each
trial. No Tuna service is configured.

Each run saves `results.json`, JSONL events and stderr under a fresh
`.groundwork/tmp/evals/` directory, or the new directory named by `--output`.
Evidence can contain prompts, responses and tool data; inspect and protect it
before sharing. The report records the CLI version, requested model, revision,
dirty flag, input hashes, per-trial duration, routing, response and rubric.
Review the raw trace when routing looks unexpected. A successful tool call or
`skill.invoked` event counts as routing; an attempted forbidden call also fails.
Missing or unparseable traces and unsuccessful agent runs are errors.

For each trial, compare the answer and trace against the rubric in `results.json`.
Record a human pass/fail and rationale separately, with the evidence; automatic
word checks are only coarse signals. `needs-review` is not a pass. Exit 1 means
an automated failure or infrastructure error; exit 2 means invalid invocation
or human review is still needed. Do not calculate a pass rate from pending
reviews. Retain all trials, including failures, and compare reviewed per-case
results rather than a single lucky run.

The suite covers all bundled skills, a Tuna near-miss and explicit request, and the
root and installed global verification instructions. Because the agent cannot modify files or execute
commands, the implementation cases assess proposed work and honest reporting,
not actual edits or verification. The copied bootstrap links to guides that are
specific to the synthetic project, not the real repository's catalogue. The
[decision](../decisions/skill-evaluations.md)
records research and scope.

The `trim-prose` cases cover manual checks, unreliable release checks, selective
deletion from agent instructions, recurring mistakes and a copyediting near-miss.
Grade the retained instructions separately from the rationale. These read-only
trials cannot show whether a proposed safeguard works.
