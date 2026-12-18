# User trace hooks

- **Status:** Accepted
- **Date:** 2026-12-18
- **Supersedes:** The project-only installation and permission rules in [Project-local implementation traces](implementation-traces.md). Keep its session selection, privacy and snapshot rules.

## Decision

Keep recording off by default. The agent must get explicit permission to record this user's activity for one selected harness in **all Groundwork-enabled projects on this machine**. Permission for one project does not cover this scope. Neither a status check nor project setup authorizes installation.

With permission, the agent runs `groundwork trace install current` or `groundwork trace install <harness>` once from any folder. Use the [harness's user configuration](../../README.md#include-local-tool-activity-in-facts). Install and remove only Groundwork's integration for that harness. Preserve unrelated settings and hooks.

## Reason

Project hooks require setup in each checkout. They can change team settings and cause merge conflicts. A user installation follows the developer across projects and branches. Its wider scope requires explicit consent.

## Consequences

- Record only in projects with `.groundwork/verify.d/` or the older `.groundwork/verify.json`. Ignore other folders without creating metadata. Keep activity in external state for the event's workspace.
- Ignore obsolete project hook commands. Leave old project files untouched. Manual removal requires separate permission.
- `groundwork trace uninstall <harness>` removes the user integration across projects. `groundwork trace clear <trace-id>` affects only the current workspace's local trace. Saved runs keep their snapshots.
- Check status before implementation and before verification. Use `--trace current` only for an exact session match. See the [verification journey](../guides/verification-records.md#select-an-implementation-trace).
