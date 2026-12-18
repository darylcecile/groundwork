## Verification workflow

For implementation, load `implement` and `verify-work`. If setup is missing, run `groundwork init` at the project root.
In Groundwork projects, use `verify-work` locally for pushes and PR delivery, even without CI. For PR delivery, also load `groundwork-facts` and `deliver-pr` before editing.

1. Before editing, inspect `groundwork trace status`. Install hooks only with explicit authorization.
2. Read `.groundwork/VERIFY.md` and `.groundwork/verify.d/`. Use `groundwork view guide` to choose the relevant checks.
3. Run `groundwork verify` after implementation and before any authorized push. Use `groundwork verify --trace current` when tracing is enabled and a trace matches your session.
4. Use the returned run ID to inspect `groundwork view report <id>` and the saved evidence.
5. Before PR delivery, run `groundwork facts --run <id>` and inspect the local preview. Permission to commit or push does not authorize PR publication.
6. After the push, if PR publication is authorized, use `groundwork create pr --run <id> --delivery <file> --facts` for a new PR or `groundwork publish pr --run <id> --facts` for an existing PR. Inspect the result with `groundwork view pr`.
