# Skill evaluations

- **Status:** Accepted
- **Date:** 2026-12-06

## Decision

Evaluate the distributed skills and project instruction using Copilot CLI against
synthetic, disposable projects. Record routing from the agent event stream and
apply simple deterministic response checks, but require a human to assess each
case's task-specific outcome. A successful automated check is `needs-review`, not
a pass. Run repeated trials and compare a no-skills/no-instructions baseline when
investigating changes.

The initial suite is read-only: it denies shell, writes, URL access and memory.
It tests proposed implementation and verification, not successful edits or
executed checks. Do not equate this with a full agent workflow evaluation.

## Reason

[Anthropic's agent eval guidance](https://www.anthropic.com/research/demystifying-evals-for-ai-agents)
distinguishes trajectories from outcomes and recommends multiple trials and
appropriate graders. [Promptfoo's skill guide](https://www.promptfoo.dev/docs/guides/test-agent-skills/)
separates routing, near-misses and task quality. [OpenAI's guidance](https://developers.openai.com/api/docs/guides/evaluation-best-practices)
emphasizes task-specific tests and human calibration. Deterministic checks alone
cannot establish the meaning of an explanation or whether proposed verification
is adequate.

Promptfoo provides native skill routing assertions for several agents; Inspect
provides composable datasets, agents, scorers and sandboxes
([Inspect documentation](https://inspect.aisi.org.uk/)). This repository targets
Copilot CLI and already uses it for PR verification. A small dependency-free
runner uses its JSON event stream directly rather than adding a second agent
runtime or judge model. This trades automated semantic scoring and execution
sandboxes for a transparent initial suite. Revisit the choice when real edit,
tool-use or cross-agent outcomes need isolated execution.

## Consequences

- Live runs need Copilot access and consume requests; they are opt-in, not CI
  gates. Infrastructure errors remain errors, never passing outcomes.
- Event schemas and skill discovery are CLI-version-dependent; inspect retained
  traces and calibrate the runner when upgrading.
- A negative routing result shows no observed invocation in a completed trace,
  not that the model never considered a skill.
- Actual implementation, verification execution, real personal-home installation,
  and Tuna service integration remain outside this read-only suite.
