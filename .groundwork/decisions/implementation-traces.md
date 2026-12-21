# Project-local implementation traces

- **Status:** Partly superseded by [User trace hooks](user-trace-hooks.md). The original project-only installation and permission rules below are historical. Session selection, privacy and snapshot rules still apply.
- **Date:** 2026-12-18
- **Extends:** [Groundwork Facts](groundwork-facts.md) and [local-first verification](local-first-verification.md).

## Decision

The agent runs `groundwork trace status` before implementation and again before verification. Only a request or explicit authorization for capture permits `groundwork trace install current`. Installation applies to this project only.

Use `groundwork verify ... --trace current` when the project integration has activity for the exact session. Require one unambiguous session variable: `OPENCODE_SESSION_ID`, `CLAUDE_CODE_SESSION_ID`, `CODEX_THREAD_ID`, or `COPILOT_AGENT_SESSION_ID`. Never select by recency. An explicit trace ID requires a trusted link to this session. Without a match, run normal verification and mention a gap only if capture was expected.

## Reason

Sessions can overlap and continue after verification. Reading live activity when rendering Facts could mix tasks or change the account of a saved run. Raw tool events can also contain private project data.

## Consequences

- Keep the harness, phase, fixed tool category, result status, available timing, and locally hashed identifiers in external workspace state. Exclude raw inputs, commands, paths, result data, and transcripts.
- Use the [OpenCode 2 server plugin](https://opencode.ai/docs/build/plugins/server) and project hooks for [Claude Code](https://code.claude.com/docs/en/hooks), [Codex](https://developers.openai.com/codex/hooks), and [Copilot CLI](https://docs.github.com/en/copilot/reference/hooks-configuration). Do not change global settings. Project trust, hook support, and the harness `PATH` can limit capture.
- Do not infer success from Codex `PostToolUse`. It can follow a non-zero exit. Copilot CLI supplies no call ID. Record completed calls only and omit duration for this harness.
- Freeze the selected activity at verification start. The agent uses that run ID to prepare and inspect Facts. Publish once with `groundwork create pr --run <id> --delivery <file> --facts` for a new PR or `groundwork publish pr --run <id> --facts` for an existing PR. Include `--delivery` on updates only with permission to change the description.
- Clearing a local trace leaves saved runs intact. CI keeps its own planning and verification trace. Groundwork does not transfer local traces to CI automatically. Activity has no effect on coverage or verdicts. See the [verification journey](../guides/verification-records.md#select-an-implementation-trace).
