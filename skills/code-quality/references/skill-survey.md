# Agent skill source ledger

Research snapshot: 2026-11-26. Each bullet in **Full main bodies** or **Partial
main bodies** is one unique `SKILL.md`, keyed by repository and canonical path, with
the strongest recorded read depth. Repeated reads and known install mirrors
count once. For ECC this means `affaan-m/ECC` (formerly
`affaan-m/everything-claude-code`) and `skills/` rather than `.agents/skills/`.
A body may be an index; a full body read does not imply the linked package was
read. Some long bodies were read as overlapping pinned head and tail extracts;
the continuation and untruncated coverage are researcher-attested. Sources
linked to a branch were read without a captured commit. Search results, unread
bodies, and supporting files are outside the skill count.

The reconciled sample is **120 full main bodies and 7 partial main bodies
(127 unique skills across 52 repositories)**, plus **1 full non-skill agent
file**. These are file counts,
not counts of independent concepts, high-quality recommendations, or measured
effects. Sources include both useful examples and rejected prescriptions.

## Full main bodies

### Architecture, implementation, and audit skills

- wshobson/agents [code-review-excellence](https://github.com/wshobson/agents/blob/c96b5f6552dba32e4492307493ee613581430715/plugins/developer-essentials/skills/code-review-excellence/SKILL.md)
- wshobson/agents [error-handling-patterns](https://github.com/wshobson/agents/blob/c96b5f6552dba32e4492307493ee613581430715/plugins/developer-essentials/skills/error-handling-patterns/SKILL.md)
- wshobson/agents [architecture-patterns](https://github.com/wshobson/agents/blob/c96b5f6552dba32e4492307493ee613581430715/plugins/backend-development/skills/architecture-patterns/SKILL.md)
- wshobson/agents [api-design-principles](https://github.com/wshobson/agents/blob/c96b5f6552dba32e4492307493ee613581430715/plugins/backend-development/skills/api-design-principles/SKILL.md)
- wshobson/agents [architecture-decision-records](https://github.com/wshobson/agents/blob/c96b5f6552dba32e4492307493ee613581430715/plugins/documentation-generation/skills/architecture-decision-records/SKILL.md)
- wshobson/agents [python-anti-patterns](https://github.com/wshobson/agents/blob/c96b5f6552dba32e4492307493ee613581430715/plugins/python-development/skills/python-anti-patterns/SKILL.md)
- wshobson/agents [python-design-patterns](https://github.com/wshobson/agents/blob/c96b5f6552dba32e4492307493ee613581430715/plugins/python-development/skills/python-design-patterns/SKILL.md)
- wshobson/agents [python-type-safety](https://github.com/wshobson/agents/blob/c96b5f6552dba32e4492307493ee613581430715/plugins/python-development/skills/python-type-safety/SKILL.md)
- wshobson/agents [python-resource-management](https://github.com/wshobson/agents/blob/c96b5f6552dba32e4492307493ee613581430715/plugins/python-development/skills/python-resource-management/SKILL.md)
- wshobson/agents [python-resilience](https://github.com/wshobson/agents/blob/c96b5f6552dba32e4492307493ee613581430715/plugins/python-development/skills/python-resilience/SKILL.md)
- wshobson/agents [before-you-build](https://github.com/wshobson/agents/blob/c96b5f6552dba32e4492307493ee613581430715/plugins/before-you-build/skills/before-you-build/SKILL.md)
- wshobson/agents [ai-debt-detector](https://github.com/wshobson/agents/blob/c96b5f6552dba32e4492307493ee613581430715/plugins/skill-forge-essentials/skills/ai-debt-detector/SKILL.md)
- wshobson/agents [security-requirement-extraction](https://github.com/wshobson/agents/blob/c96b5f6552dba32e4492307493ee613581430715/plugins/security-scanning/skills/security-requirement-extraction/SKILL.md)
- wshobson/agents [memory-safety-patterns](https://github.com/wshobson/agents/blob/c96b5f6552dba32e4492307493ee613581430715/plugins/systems-programming/skills/memory-safety-patterns/SKILL.md)
- Trail of Bits [audit-context-building](https://github.com/trailofbits/skills/blob/149d7b21f4067765b82e67029730b42d228ef4b4/plugins/audit-context-building/skills/audit-context-building/SKILL.md)
- Trail of Bits [code-improver](https://github.com/trailofbits/skills/blob/149d7b21f4067765b82e67029730b42d228ef4b4/plugins/code-improver/skills/code-improver/SKILL.md)
- Trail of Bits [pr-improver](https://github.com/trailofbits/skills/blob/149d7b21f4067765b82e67029730b42d228ef4b4/plugins/code-improver/skills/pr-improver/SKILL.md)
- Trail of Bits [differential-review](https://github.com/trailofbits/skills/blob/149d7b21f4067765b82e67029730b42d228ef4b4/plugins/differential-review/skills/differential-review/SKILL.md)
- Trail of Bits [sharp-edges](https://github.com/trailofbits/skills/blob/149d7b21f4067765b82e67029730b42d228ef4b4/plugins/sharp-edges/skills/sharp-edges/SKILL.md)
- Trail of Bits [spec-to-code-compliance](https://github.com/trailofbits/skills/blob/149d7b21f4067765b82e67029730b42d228ef4b4/plugins/spec-to-code-compliance/skills/spec-to-code-compliance/SKILL.md)
- Trail of Bits [variant-analysis](https://github.com/trailofbits/skills/blob/149d7b21f4067765b82e67029730b42d228ef4b4/plugins/variant-analysis/skills/variant-analysis/SKILL.md)
- Trail of Bits [supply-chain-risk-auditor](https://github.com/trailofbits/skills/blob/149d7b21f4067765b82e67029730b42d228ef4b4/plugins/supply-chain-risk-auditor/skills/supply-chain-risk-auditor/SKILL.md)
- Trail of Bits [dimensional-analysis](https://github.com/trailofbits/skills/blob/149d7b21f4067765b82e67029730b42d228ef4b4/plugins/dimensional-analysis/skills/dimensional-analysis/SKILL.md)
- Trail of Bits [fp-check](https://github.com/trailofbits/skills/blob/149d7b21f4067765b82e67029730b42d228ef4b4/plugins/fp-check/skills/fp-check/SKILL.md)
- Trail of Bits [c-review](https://github.com/trailofbits/skills/blob/149d7b21f4067765b82e67029730b42d228ef4b4/plugins/c-review/skills/c-review/SKILL.md)
- Trail of Bits [rust-review](https://github.com/trailofbits/skills/blob/149d7b21f4067765b82e67029730b42d228ef4b4/plugins/rust-review/skills/rust-review/SKILL.md)
- Trail of Bits [code-maturity-assessor](https://github.com/trailofbits/skills/blob/149d7b21f4067765b82e67029730b42d228ef4b4/plugins/building-secure-contracts/skills/code-maturity-assessor/SKILL.md)
- Trail of Bits [guidelines-advisor](https://github.com/trailofbits/skills/blob/149d7b21f4067765b82e67029730b42d228ef4b4/plugins/building-secure-contracts/skills/guidelines-advisor/SKILL.md)
- dmmulroy/anti-slop [install-anti-slop](https://github.com/dmmulroy/anti-slop/blob/63dbb09f73438e550a6991dc6d778f979ffbf183/skills/install-anti-slop/SKILL.md)
- cskwork/clean-code [clean-code](https://github.com/cskwork/clean-code/blob/43b2412c979e55983c17e5e7736260e5699d7220/skills/clean-code/SKILL.md)
- wondelai/skills [clean-code](https://github.com/wondelai/skills/blob/c37678106e63ef1c5472d848fb3d8b8c5b33fafe/clean-code/SKILL.md)
- svyatov/supermatt [refactor](https://github.com/svyatov/supermatt/blob/68fe86a229684246dc46c9ef3cf6bc4c85dff502/skills/refactor/SKILL.md)
- svyatov/supermatt [improve-architecture](https://github.com/svyatov/supermatt/blob/68fe86a229684246dc46c9ef3cf6bc4c85dff502/skills/improve-architecture/SKILL.md)
- svyatov/supermatt [codebase-design](https://github.com/svyatov/supermatt/blob/68fe86a229684246dc46c9ef3cf6bc4c85dff502/skills/codebase-design/SKILL.md)
- github/awesome-copilot [refactor](https://github.com/github/awesome-copilot/blob/93fc8b9ee3ef56b9b5e7261e6ce92d314cb2c1cf/skills/refactor/SKILL.md)
- rogerdigital/roger-skills [refactor](https://github.com/rogerdigital/roger-skills/blob/9e5931d26535ae2367498d0a2ea4d7ad62323cdd/skills/refactor/SKILL.md)
- mattpocock/skills [code-review](https://github.com/mattpocock/skills/blob/6f7f7831a625f040a8e06a0e7954826b87ce775a/skills/engineering/code-review/SKILL.md)
- mattpocock/skills [codebase-design](https://github.com/mattpocock/skills/blob/6f7f7831a625f040a8e06a0e7954826b87ce775a/skills/engineering/codebase-design/SKILL.md)
- mattpocock/skills [improve-codebase-architecture](https://github.com/mattpocock/skills/blob/6f7f7831a625f040a8e06a0e7954826b87ce775a/skills/engineering/improve-codebase-architecture/SKILL.md)
- mattpocock/skills [tdd](https://github.com/mattpocock/skills/blob/6f7f7831a625f040a8e06a0e7954826b87ce775a/skills/engineering/tdd/SKILL.md)
- mattpocock/skills [writing-for-agents](https://github.com/mattpocock/skills/blob/6f7f7831a625f040a8e06a0e7954826b87ce775a/skills/productivity/writing-for-agents/SKILL.md) (head and continuation)
- AbelKel/Skills [clean-code](https://github.com/AbelKel/Skills/blob/fc15d1bc077179177e79c8f75835d321d3c2c41e/clean-code/SKILL.md) (also read on `main`)
- arjunprabhulal/agent-skills [refactoring](https://github.com/arjunprabhulal/agent-skills/blob/42dd24080fce6d731d00e2a1134f398c3da4171b/skills/build/refactoring/SKILL.md)
- larchanka/skills [refactoring](https://github.com/larchanka/skills/blob/7cedfe29350a86e9adcdebb5b169016701310f25/refactoring/SKILL.md)
- Cursor [poteto-mode](https://github.com/cursor/plugins/blob/b7b93c36be9bcc36a74db438e0fd385d660bc559/pstack/skills/poteto-mode/SKILL.md)

### Workflow, testing, and authoring collections

- obra/superpowers [systematic-debugging](https://github.com/obra/superpowers/blob/22f0b463e7a5e579904dd6211a520321035526f7/skills/systematic-debugging/SKILL.md)
- obra/superpowers [test-driven-development](https://github.com/obra/superpowers/blob/22f0b463e7a5e579904dd6211a520321035526f7/skills/test-driven-development/SKILL.md)
- obra/superpowers [receiving-code-review](https://github.com/obra/superpowers/blob/22f0b463e7a5e579904dd6211a520321035526f7/skills/receiving-code-review/SKILL.md)
- obra/superpowers [requesting-code-review](https://github.com/obra/superpowers/blob/22f0b463e7a5e579904dd6211a520321035526f7/skills/requesting-code-review/SKILL.md)
- obra/superpowers [verification-before-completion](https://github.com/obra/superpowers/blob/22f0b463e7a5e579904dd6211a520321035526f7/skills/verification-before-completion/SKILL.md)
- obra/superpowers [writing-plans](https://github.com/obra/superpowers/blob/22f0b463e7a5e579904dd6211a520321035526f7/skills/writing-plans/SKILL.md)
- obra/superpowers [executing-plans](https://github.com/obra/superpowers/blob/22f0b463e7a5e579904dd6211a520321035526f7/skills/executing-plans/SKILL.md)
- obra/superpowers [brainstorming](https://github.com/obra/superpowers/blob/22f0b463e7a5e579904dd6211a520321035526f7/skills/brainstorming/SKILL.md)
- obra/superpowers [writing-skills](https://github.com/obra/superpowers/blob/22f0b463e7a5e579904dd6211a520321035526f7/skills/writing-skills/SKILL.md)
- obra/superpowers [subagent-driven-development](https://github.com/obra/superpowers/blob/22f0b463e7a5e579904dd6211a520321035526f7/skills/subagent-driven-development/SKILL.md)
- anthropics/skills [skill-creator](https://github.com/anthropics/skills/blob/e4bb5d960d87126ff3b3a8af1a104b7db67560ba/skills/skill-creator/SKILL.md)
- anthropics/skills [webapp-testing](https://github.com/anthropics/skills/blob/e4bb5d960d87126ff3b3a8af1a104b7db67560ba/skills/webapp-testing/SKILL.md)
- anthropics/skills [mcp-builder](https://github.com/anthropics/skills/blob/e4bb5d960d87126ff3b3a8af1a104b7db67560ba/skills/mcp-builder/SKILL.md)
- anthropics/skills [doc-coauthoring](https://github.com/anthropics/skills/blob/e4bb5d960d87126ff3b3a8af1a104b7db67560ba/skills/doc-coauthoring/SKILL.md)
- getsentry/skills [code-review](https://github.com/getsentry/skills/blob/a582c51ee29d0f35e6ac321340796f77d43da733/skills/code-review/SKILL.md)
- getsentry/skills [code-simplifier](https://github.com/getsentry/skills/blob/a582c51ee29d0f35e6ac321340796f77d43da733/skills/code-simplifier/SKILL.md)
- getsentry/skills [find-bugs](https://github.com/getsentry/skills/blob/a582c51ee29d0f35e6ac321340796f77d43da733/skills/find-bugs/SKILL.md)
- getsentry/skills [security-review](https://github.com/getsentry/skills/blob/a582c51ee29d0f35e6ac321340796f77d43da733/skills/security-review/SKILL.md) (head and continuation)
- getsentry/skills [iterate-pr](https://github.com/getsentry/skills/blob/a582c51ee29d0f35e6ac321340796f77d43da733/skills/iterate-pr/SKILL.md)
- getsentry/skills [skill-writer](https://github.com/getsentry/skills/blob/a582c51ee29d0f35e6ac321340796f77d43da733/skills/skill-writer/SKILL.md)
- getsentry/skills [agents-md](https://github.com/getsentry/skills/blob/a582c51ee29d0f35e6ac321340796f77d43da733/skills/agents-md/SKILL.md)
- getsentry/skills [django-perf-review](https://github.com/getsentry/skills/blob/a582c51ee29d0f35e6ac321340796f77d43da733/skills/django-perf-review/SKILL.md)
- Vercel [react-best-practices](https://github.com/vercel-labs/agent-skills/blob/5a37a6329fbad3666c3207392a6a7c0110e92efb/skills/react-best-practices/SKILL.md) (index)
- Vercel [composition-patterns](https://github.com/vercel-labs/agent-skills/blob/5a37a6329fbad3666c3207392a6a7c0110e92efb/skills/composition-patterns/SKILL.md) (index)
- Vercel [web-design-guidelines](https://github.com/vercel-labs/agent-skills/blob/5a37a6329fbad3666c3207392a6a7c0110e92efb/skills/web-design-guidelines/SKILL.md)
- addyosmani/agent-skills [debugging-and-error-recovery](https://github.com/addyosmani/agent-skills/blob/e997ac5b9a74eab332d5e9793bb38a38c8cfdd74/skills/debugging-and-error-recovery/SKILL.md)
- addyosmani/agent-skills [code-review-and-quality](https://github.com/addyosmani/agent-skills/blob/e997ac5b9a74eab332d5e9793bb38a38c8cfdd74/skills/code-review-and-quality/SKILL.md)
- addyosmani/agent-skills [code-simplification](https://github.com/addyosmani/agent-skills/blob/e997ac5b9a74eab332d5e9793bb38a38c8cfdd74/skills/code-simplification/SKILL.md)
- addyosmani/agent-skills [api-and-interface-design](https://github.com/addyosmani/agent-skills/blob/e997ac5b9a74eab332d5e9793bb38a38c8cfdd74/skills/api-and-interface-design/SKILL.md) (head and continuation)
- addyosmani/agent-skills [incremental-implementation](https://github.com/addyosmani/agent-skills/blob/e997ac5b9a74eab332d5e9793bb38a38c8cfdd74/skills/incremental-implementation/SKILL.md)
- addyosmani/agent-skills [source-driven-development](https://github.com/addyosmani/agent-skills/blob/e997ac5b9a74eab332d5e9793bb38a38c8cfdd74/skills/source-driven-development/SKILL.md)
- addyosmani/agent-skills [planning-and-task-breakdown](https://github.com/addyosmani/agent-skills/blob/e997ac5b9a74eab332d5e9793bb38a38c8cfdd74/skills/planning-and-task-breakdown/SKILL.md)
- affaan-m/ECC [tdd-workflow](https://github.com/affaan-m/ECC/blob/4adeee6732a12d1540f49a4d50a38ce8c97f9a53/skills/tdd-workflow/SKILL.md)
- affaan-m/ECC [verification-loop](https://github.com/affaan-m/ECC/blob/4adeee6732a12d1540f49a4d50a38ce8c97f9a53/skills/verification-loop/SKILL.md)
- affaan-m/ECC [eval-harness](https://github.com/affaan-m/ECC/blob/4adeee6732a12d1540f49a4d50a38ce8c97f9a53/skills/eval-harness/SKILL.md)
- affaan-m/ECC [e2e-testing](https://github.com/affaan-m/ECC/blob/4adeee6732a12d1540f49a4d50a38ce8c97f9a53/skills/e2e-testing/SKILL.md)
- Jeffallan/claude-skills [debugging-wizard](https://github.com/Jeffallan/claude-skills/blob/d98d06edb54c25cfb94017c0ef830342a34a43ba/plugin/skills/debugging-wizard/SKILL.md)
- Jeffallan/claude-skills [code-reviewer](https://github.com/Jeffallan/claude-skills/blob/d98d06edb54c25cfb94017c0ef830342a34a43ba/plugin/skills/code-reviewer/SKILL.md)
- Jeffallan/claude-skills [test-master](https://github.com/Jeffallan/claude-skills/blob/d98d06edb54c25cfb94017c0ef830342a34a43ba/plugin/skills/test-master/SKILL.md)
- alirezarezvani/claude-skills [senior-qa](https://github.com/alirezarezvani/claude-skills/blob/f565e664952b3d5b7ef2b1e6a50e2314b100e472/engineering-team/skills/senior-qa/SKILL.md)
- alirezarezvani/claude-skills [named-persona-adversarial-review](https://github.com/alirezarezvani/claude-skills/blob/f565e664952b3d5b7ef2b1e6a50e2314b100e472/engineering-team/skills/named-persona-adversarial-review/SKILL.md)

### Additional collections (moving branches)

- getsentry/toolkit [testing-guidelines](https://github.com/getsentry/toolkit/blob/main/.agents/skills/testing-guidelines/SKILL.md)
- tomzx/agents [refactor-implementation](https://github.com/tomzx/agents/blob/main/skills/refactor-implementation/SKILL.md)
- axross/skills [unit-testing](https://github.com/axross/skills/blob/main/skills/unit-testing/SKILL.md) (index; linked references unread)
- addyosmani/agent-skills [test-driven-development](https://github.com/addyosmani/agent-skills/blob/main/skills/test-driven-development/SKILL.md)
- howells/arc [testing](https://github.com/howells/arc/blob/main/skills/testing/SKILL.md)
- licongxu/cosmo-agent-skills [code-testing](https://github.com/licongxu/cosmo-agent-skills/blob/main/skills/coding/code-testing/SKILL.md)
- latestaiagents/agent-skills [refactor-with-ai](https://github.com/latestaiagents/agent-skills/blob/main/skills/developer/code-intelligence/refactor-with-ai/SKILL.md)
- langbaseinc/agent-skills [writing-skills](https://github.com/langbaseinc/agent-skills/blob/main/skills/writing-skills/SKILL.md)
- 2dubu/skills [code-review](https://github.com/2dubu/skills/blob/main/skills/code-review/SKILL.md)
- Fmarzochi/EGC [coding-standards](https://github.com/Fmarzochi/EGC/blob/main/skills/general/coding-standards/SKILL.md)
- databricks-solutions/ai-dev-kit [python-dev](https://github.com/databricks-solutions/ai-dev-kit/blob/main/.claude/skills/python-dev/SKILL.md)
- cisco-open/ai-harness-toolkit [python-best-practices](https://github.com/cisco-open/ai-harness-toolkit/blob/main/skills/python-best-practices/SKILL.md) (index; linked references unread)
- mnthe/hardworker-marketplace [code-quality-review](https://github.com/mnthe/hardworker-marketplace/blob/main/plugins/ultrawork/skills/code-quality-review/SKILL.md)
- martinffx/atelier [code-review](https://github.com/martinffx/atelier/blob/main/skills/code-review/SKILL.md)
- cursor/plugins [dyl-review](https://github.com/cursor/plugins/blob/main/dyl-stack/skills/dyl-review/SKILL.md)
- lox/agent-skills [simplicity-review](https://github.com/lox/agent-skills/blob/main/simplicity-review/SKILL.md)
- OpenHands/extensions [code-review](https://github.com/OpenHands/extensions/blob/main/skills/code-review/SKILL.md)
- OpenRLHF/OpenRLHF [simplicity-first](https://github.com/OpenRLHF/OpenRLHF/blob/main/.claude/skills/simplicity-first/SKILL.md)
- arneesh/agent-protocols [code-review-and-quality](https://github.com/arneesh/agent-protocols/blob/master/skills/code-review-and-quality/SKILL.md)
- Threat-Vector-Security/guardian-agent [code-review](https://github.com/Threat-Vector-Security/guardian-agent/blob/main/skills/code-review/SKILL.md)
- btseee/clean-code-skills [clean-code](https://github.com/btseee/clean-code-skills/blob/main/skills/clean-code/SKILL.md)
- TerminalSkills/skills [code-simplification](https://github.com/TerminalSkills/skills/blob/main/skills/code-simplification/SKILL.md)
- denysdovhan/skills [readable-code](https://github.com/denysdovhan/skills/blob/main/skills/readable-code/SKILL.md)
- ertugrul-dmr/clean-code-skills [clean-functions](https://github.com/ertugrul-dmr/clean-code-skills/blob/main/skills/python/clean-functions/SKILL.md)
- ertugrul-dmr/clean-code-skills [python-clean-code](https://github.com/ertugrul-dmr/clean-code-skills/blob/main/skills/python/python-clean-code/SKILL.md)
- yanko-belov/code-craft [single-responsibility](https://github.com/yanko-belov/code-craft/blob/master/skills/single-responsibility/SKILL.md)
- PracticalSwan/agent-skills [code-quality](https://github.com/PracticalSwan/agent-skills/blob/main/code-quality/SKILL.md)
- salmanneomtech/Opencode-Skills [clean-code-reviewer](https://github.com/salmanneomtech/Opencode-Skills/blob/master/clean-code-reviewer/SKILL.md)
- samirpatil2000/skills [clean-code](https://github.com/samirpatil2000/skills/blob/main/clean-code/SKILL.md)
- wondelai/skills [software-design-philosophy](https://github.com/wondelai/skills/blob/main/software-design-philosophy/SKILL.md)
- monishwar007/clean-code [senior-engineer](https://github.com/monishwar007/clean-code/blob/main/skills/senior-engineer/SKILL.md)
- bighardperson/computer-science-skills-collection [clean-code-review](https://github.com/bighardperson/computer-science-skills-collection/blob/main/skills/clean-code-review/SKILL.md)
- ramziddin/solid-skills [solid](https://github.com/ramziddin/solid-skills/blob/main/skills/solid/SKILL.md)
- codybrom/clairvoyance [deep-modules](https://github.com/codybrom/clairvoyance/blob/main/skills/deep-modules/SKILL.md)

## Partial main bodies

The first six are frontmatter and opening excerpts. The last read was truncated.
Whole-body recommendations are not inferred from these rows.

- wshobson/agents [debugging-strategies](https://github.com/wshobson/agents/blob/c96b5f6552dba32e4492307493ee613581430715/plugins/developer-essentials/skills/debugging-strategies/SKILL.md)
- github/awesome-copilot [dotnet-design-pattern-review](https://github.com/github/awesome-copilot/blob/93fc8b9ee3ef56b9b5e7261e6ce92d314cb2c1cf/skills/dotnet-design-pattern-review/SKILL.md)
- github/awesome-copilot [repository code-review](https://github.com/github/awesome-copilot/blob/93fc8b9ee3ef56b9b5e7261e6ce92d314cb2c1cf/.github/skills/code-review/SKILL.md)
- github/awesome-copilot [code-exemplars-blueprint-generator](https://github.com/github/awesome-copilot/blob/93fc8b9ee3ef56b9b5e7261e6ce92d314cb2c1cf/skills/code-exemplars-blueprint-generator/SKILL.md)
- affaan-m/ECC [backend-patterns](https://github.com/affaan-m/ECC/blob/4adeee6732a12d1540f49a4d50a38ce8c97f9a53/.agents/skills/backend-patterns/SKILL.md)
- affaan-m/ECC [security-review](https://github.com/affaan-m/ECC/blob/4adeee6732a12d1540f49a4d50a38ce8c97f9a53/.agents/skills/security-review/SKILL.md)
- QuentinHsu/skills [refactor/clean](https://github.com/QuentinHsu/skills/blob/57faabc2318a6424dc7cfe4257e2f14ccf8889f7/skills/refactor/clean/SKILL.md)

## Non-skill agent and known shared origins

- Anthropic's [code-simplifier agent](https://github.com/anthropics/claude-plugins-official/blob/main/plugins/code-simplifier/agents/code-simplifier.md): full agent file read on `main`, not a `SKILL.md`. The API revision was observed separately, so this link does not claim a pinned read. Sentry's simplifier and Addy Osmani's simplification skill credit this lineage.
- Trail of Bits' two improver entry points share an improvement loop. Its [license](https://github.com/trailofbits/skills/blob/149d7b21f4067765b82e67029730b42d228ef4b4/LICENSE) is CC BY-SA 4.0; this skill uses independently worded guidance and examples.
- Supermatt's refactor credits GitHub's refactor; its codebase-design credits Luke Ramsden. Cisco's Python skill credits wshobson. Jeffallan's collection credits Superpowers for some linked references. Several review skills draw on Google's engineering guidance. Different wrappers remain distinct files without making the shared ideas independent evidence.
- Several quota-based skills draw on the same Clean Code catalogue, and the depth-oriented skills draw on Ousterhout. The sample deliberately includes both kinds; their prevalence in this sample does not establish industry prevalence or outcome effects. The `mthines/agent-skills` and `openclaw/skills` candidates with unverified raw paths are excluded, as are discovery-only matches.

## Supporting documents read

These full reads inform the interpretations, but are not additional skill bodies.

- wshobson: [review techniques](https://github.com/wshobson/agents/blob/c96b5f6552dba32e4492307493ee613581430715/plugins/developer-essentials/skills/code-review-excellence/references/review-techniques.md), [error handling details](https://github.com/wshobson/agents/blob/c96b5f6552dba32e4492307493ee613581430715/plugins/developer-essentials/skills/error-handling-patterns/references/details.md).
- Trail of Bits: [analysis format](https://github.com/trailofbits/skills/blob/149d7b21f4067765b82e67029730b42d228ef4b4/plugins/audit-context-building/skills/audit-context-building/resources/ANALYSIS_FORMAT.md), [spec worked example](https://github.com/trailofbits/skills/blob/149d7b21f4067765b82e67029730b42d228ef4b4/plugins/spec-to-code-compliance/skills/spec-to-code-compliance/resources/WORKED_EXAMPLE.md), [dimension algebra](https://github.com/trailofbits/skills/blob/149d7b21f4067765b82e67029730b42d228ef4b4/plugins/dimensional-analysis/skills/dimensional-analysis/references/dimension-algebra.md), [verification](https://github.com/trailofbits/skills/blob/149d7b21f4067765b82e67029730b42d228ef4b4/plugins/fp-check/skills/fp-check/references/standard-verification.md), [maturity criteria](https://github.com/trailofbits/skills/blob/149d7b21f4067765b82e67029730b42d228ef4b4/plugins/building-secure-contracts/skills/code-maturity-assessor/resources/ASSESSMENT_CRITERIA.md).
- Anti-slop: [README](https://github.com/dmmulroy/anti-slop/blob/63dbb09f73438e550a6991dc6d778f979ffbf183/README.md), [update procedure](https://github.com/dmmulroy/anti-slop/blob/63dbb09f73438e550a6991dc6d778f979ffbf183/skills/install-anti-slop/references/update.md).
- cskwork: [refactoring heuristics](https://github.com/cskwork/clean-code/blob/43b2412c979e55983c17e5e7736260e5699d7220/references/refactoring-heuristics.md).
- Supermatt: [hotspots](https://github.com/svyatov/supermatt/blob/68fe86a229684246dc46c9ef3cf6bc4c85dff502/skills/refactor/HOTSPOTS.md), [state contracts](https://github.com/svyatov/supermatt/blob/68fe86a229684246dc46c9ef3cf6bc4c85dff502/skills/codebase-design/STATE-CONTRACTS.md).
- Superpowers: [root-cause tracing](https://github.com/obra/superpowers/blob/22f0b463e7a5e579904dd6211a520321035526f7/skills/systematic-debugging/root-cause-tracing.md), [writing good tests](https://github.com/obra/superpowers/blob/22f0b463e7a5e579904dd6211a520321035526f7/skills/test-driven-development/writing-good-tests.md), [reviewer brief](https://github.com/obra/superpowers/blob/22f0b463e7a5e579904dd6211a520321035526f7/skills/requesting-code-review/code-reviewer.md).
- Anthropic: [skill grader](https://github.com/anthropics/skills/blob/e4bb5d960d87126ff3b3a8af1a104b7db67560ba/skills/skill-creator/agents/grader.md).
- Sentry: [design principles](https://github.com/getsentry/skills/blob/a582c51ee29d0f35e6ac321340796f77d43da733/skills/skill-writer/references/design-principles.md), [source adaptation](https://github.com/getsentry/skills/blob/a582c51ee29d0f35e6ac321340796f77d43da733/skills/skill-writer/references/source-adaptation.md), [execution shapes](https://github.com/getsentry/skills/blob/a582c51ee29d0f35e6ac321340796f77d43da733/skills/skill-writer/references/execution-shapes.md).
- Vercel: [defer awaiting](https://github.com/vercel-labs/agent-skills/blob/5a37a6329fbad3666c3207392a6a7c0110e92efb/skills/react-best-practices/rules/async-defer-await.md), [derived state](https://github.com/vercel-labs/agent-skills/blob/5a37a6329fbad3666c3207392a6a7c0110e92efb/skills/react-best-practices/rules/rerender-derived-state-no-effect.md), [boolean props](https://github.com/vercel-labs/agent-skills/blob/5a37a6329fbad3666c3207392a6a7c0110e92efb/skills/composition-patterns/rules/architecture-avoid-boolean-props.md), [state decoupling](https://github.com/vercel-labs/agent-skills/blob/5a37a6329fbad3666c3207392a6a7c0110e92efb/skills/composition-patterns/rules/state-decouple-implementation.md), [web guideline snapshot](https://github.com/vercel-labs/agent-skills/blob/5a37a6329fbad3666c3207392a6a7c0110e92efb/skills/web-design-guidelines/references/command.md).
- Jeffallan: [QA methodology](https://github.com/Jeffallan/claude-skills/blob/d98d06edb54c25cfb94017c0ef830342a34a43ba/plugin/skills/test-master/references/qa-methodology.md).
- Alireza Rezvani: [persona principles](https://github.com/alirezarezvani/claude-skills/blob/f565e664952b3d5b7ef2b1e6a50e2314b100e472/engineering-team/skills/named-persona-adversarial-review/references/persona_principles.md).
- monishwar007: [limits](https://github.com/monishwar007/clean-code/blob/main/skills/senior-engineer/references/limits.md). Only this supporting file is identifiable in the report; its figures are review prompts, not universal gates.
