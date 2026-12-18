{{guideMigrationMarker}}
# Project verification

{{projectContextLinks}}

Before implementation, load `implement` and `verify-work`. Inspect `groundwork trace status`. Install hooks only with explicit authorization. Use `groundwork view guide [query]` to find the relevant guides, maps and checks.

Read the matching guides. Verify locally before any authorized push, even without CI. Run `groundwork verify --trace current` if tracing is enabled and a trace matches your session. Otherwise use `groundwork verify`. Use the returned run ID to inspect `groundwork view report <id>` and the saved evidence.

For PR delivery, load `groundwork-facts` and `deliver-pr`. Inspect the local preview from `groundwork facts --run <id>`. Follow `AGENTS.md` for authorized publication. A commit or push alone does not authorize publication.

Add feature journeys in `.groundwork/guides/` and feature catalogue entries in `.groundwork/verify.d/`; fragments are discovered automatically. Keep subsystem explanations in `.groundwork/maps/`. Run commands from the project root.
