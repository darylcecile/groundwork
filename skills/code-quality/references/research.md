# Evidence and tradeoffs behind code-quality

This guidance combines independently collected surveys of agent instructions
with original engineering publications and documentation. The [agent skill
ledger](skill-survey.md) records every examined skill, its source and reading
depth, including sources whose prescriptions were rejected. A shared idea or a
repeated read adds context, not another independent result. The evidence below
mixes expert judgment, institutional practice, specifications, and a few
studies with limited applicability. It does not establish the effectiveness of
this skill or determine a universal best programming style.

Seven independent research passes across five model families (GPT, Gemini,
Claude, Grok, and MAI) produced their inputs before synthesis. The sample was
purposive and non-exhaustive: researchers selected relevant public skills and
engineering sources, including disagreements and counterexamples. Synthesis
checked selected original sources and reconciled paths and reading depth.
Recommendations were resolved by source scope and concrete engineering reasons,
without treating repeated advice or model agreement as evidence.

## How the sources inform the skill

The resolutions below are the author's synthesis of scoped evidence. A cited
source informs a particular part of the decision; it need not establish every
clause of the resulting recommendation.

| Decision | Evidence and limits |
| --- | --- |
| Start from the caller's contract and the concrete failure. | Google's review guidance, the Fowler refactoring definition, Superpowers' debugging guidance, and Trail of Bits' context and spec-review skills support tracing real paths and checking preconditions and effects. Audit recipes are deliberately excluded from the ordinary edit path. A test failure or keyword match starts an investigation; it does not establish the cause. |
| Prefer cohesive code and sufficient interfaces over small units for their own sake. | The Ousterhout/Martin dialogue, Beck on coupling, cskwork's heuristics, and the Supermatt and mattpocock design skills emphasize how much readers and callers must know. Wondelai's aggressive extraction and copy-count rules can point to friction without prescribing a remedy. A longer coherent operation can be clearer than dispersed steps. Conversely, an interface can earn its cost with one caller by owning an invariant or hiding a change-prone detail; mattpocock's adapter-count heuristic is not a ban. wshobson's Clean/Hexagonal/DDD patterns apply to a selected architecture, rather than prescribing ports for every project. |
| Share common decisions and defer speculative machinery. | Metz, Fowler's YAGNI, and wshobson's design guidance support examining why callers would change together. A required compatibility boundary or shared security rule is current work; similar syntax or a hypothetical second backend is weaker justification. A present design improvement can make future change cheaper without implementing the future feature. |
| Preserve input guarantees and enforce state at the appropriate point. | Rust illustrates validated types and fallible outcomes; Go covers explicit errors and resource lifetimes. OWASP distinguishes input validation from protections at the sink, such as parameterized queries, and calls for authorization on the specific resource and action. Trail of Bits' dimensional-analysis skill illustrates units and scale; Supermatt's state contracts explain why a checked value cannot guarantee an atomic transition. Apply each at the boundary that can establish the guarantee. |
| Make termination, recovery, and resource ownership deliberate. | MDN illustrates readable loop exits and cancellation that reaches the underlying work; Go's lifetime guidance applies to long-lived workers. AWS explains capped backoff with jitter, retry amplification, and repeat-safe effects. RFC 9110 defines `Retry-After`; ending a retry sequence when that wait does not fit is an application budget decision. A remote timeout alone does not show failure before effects. Use an established owner for retries and cleanup. See the [loop and retry follow-up](#loop-and-retry-follow-up) for source sections and limits. |
| Preserve effects when optimizing or restructuring. | Fowler's definition, Google's Small CLs, Beck's Tidy First?, and Gregg's bottleneck methodology support coherent changes and claim-specific performance evidence. The Ousterhout/Martin dialogue shows an extraction changing algorithmic work; GitHub's refactor skill contains a typed rewrite that changes discount values and return shape. Attractive examples still need semantic checks. Distinguish substantial refactoring from feature behavior without requiring separate commits for routine cleanup. |
| Use checks with meaningful, independently derived expectations. | Google's testing chapters, Fowler on mocks, Superpowers' test reference, and mattpocock's TDD skill favor externally meaningful assertions. Strict test-first workflows can be useful, but deleting correct work to replay a process or universally requiring fixed coverage does not establish quality. Assert interaction when the effect is itself contractual. Inozemtseva and Holmes explain why coverage alone is an incomplete measure; honor project policy rather than replacing it with either a universal quota or a ban. |
| Comment for a reader, and review for consequences. | Google's review standard, the Microsoft review study, Sanfilippo's examples, and Sentry's guidance support adding missing context and reporting concrete triggers and consequences. Comments explain contracts, reasons, and unfamiliar mechanics where needed. Prefer evidence and local conventions over taste; a clean diff need not generate findings. Project-specific risk scores, dependency waiting periods, commit rules, forced praise, and mandatory review loops were not adopted. |

The empirical sources sharpen the distinction between a signal and a finding.
Sjøberg and colleagues found that adjustment for size and revision count changed
the associations between specific smells and maintenance effort in their sample;
the study did not test a magic length for methods. Sonar's Cognitive Complexity
paper defines a metric without validating a universal maintainability threshold.
Hofmeister and colleagues' naming experiment supports interpretable identifiers
in its snippet tasks without establishing that longer names are always clearer.
Together with the expert counterexamples below, these sources favor inspecting
actual reading and change costs over enforcing numeric gates. They do not imply
that nesting, naming, duplication, or test coverage are unimportant.

## Engineering sources and reading depth

The original catalogue contains 56 distinct publications or documentation pages.
“Complete” means
the substantive page or article, not linked references or a whole book.
“Bounded” names the part used. Depth reflects the strongest documented read
when multiple researchers read a source. These counts do not include the
authoring sources below, the agent skill ledger, or access failures.

| Source | Read depth and relevance |
| --- | --- |
| [Google: The Standard of Code Review](https://google.github.io/eng-practices/review/reviewer/standard.html) | Complete. Institutional practice: facts before preferences, net code health, nonblocking nits. |
| [Google: What to Look for in a Code Review](https://google.github.io/eng-practices/review/reviewer/looking-for.html) | Complete. Inspect design, functionality, relevant context, and tests; useful mechanics can merit comments. |
| [Google: Small CLs](https://google.github.io/eng-practices/review/developer/small-cls.html) | Complete. Self-contained useful changes; size examples are contextual. |
| [Software Engineering at Google: Code Review](https://abseil.io/resources/swe-book/html/ch09.html) | Bounded: benefits/correctness and selected best practices. Institutional context for comprehension and focused changes. |
| [Software Engineering at Google: Testing Overview](https://abseil.io/resources/swe-book/html/ch11.html) | Bounded: motivation, production history, suite design, size/scope, coverage, and culture. Reported Google Web Server experience is not an isolated causal experiment. |
| [Software Engineering at Google: Unit Testing](https://abseil.io/resources/swe-book/html/ch12.html) | Bounded: maintainability, interfaces, behavior versus interactions, clarity and fixtures. Prefer visible expectations and meaningful checks. |
| [Fowler: Beck Design Rules](https://martinfowler.com/bliki/BeckDesignRules.html) | Complete. Correct behavior and revealed intention take priority over minimizing elements; an expert framing. |
| [Fowler: Yagni](https://martinfowler.com/bliki/Yagni.html) | Complete. Speculative flexibility carries real costs; enabling practices are not speculative features. |
| [Fowler: Design Stamina Hypothesis](https://martinfowler.com/bliki/DesignStaminaHypothesis.html) | Complete. Stated hypothesis on design payoff, not measured economics or a universal payback time. |
| [Fowler: Refactoring](https://refactoring.com/) | Bounded: definition, daily use, preparatory refactoring, tools, and catalogue relationship. Preserve observable behavior. |
| [Fowler: Technical Debt Quadrant](https://martinfowler.com/bliki/TechnicalDebtQuadrant.html) | Bounded: deliberate/inadvertent and prudent/reckless categories. Judge maintenance cost in context. |
| [Fowler: Mocks Aren't Stubs](https://martinfowler.com/articles/mocksArentStubs.html) | Complete. State and interaction verification carry different coupling costs; a cache interaction can be meaningful. |
| [Fowler: Strangler Fig Application](https://martinfowler.com/bliki/StranglerFigApplication.html) | Complete. Temporary migration boundaries can earn their cost during incremental replacement. |
| [Metz: The Wrong Abstraction](https://sandimetz.com/blog/2016/1/20/the-wrong-abstraction) | Complete. Expert example of divergent callers distorting a common abstraction; re-examine actual commonality. |
| [Ousterhout and Martin: A Philosophy of Software Design vs Clean Code](https://github.com/johnousterhout/aposd-vs-clean-code/blob/main/README.md) | Complete dialogue on `main`; independently checked in [pinned sections](https://github.com/johnousterhout/aposd-vs-clean-code/blob/2ce0742228fbf850e15101f83308de2cd72144b2/README.md). Expert comparison and reported performance example; neither a controlled comparison nor a read of either book. |
| [North: CUPID—for Joyful Coding](https://dannorth.net/blog/cupid-for-joyful-coding/) | Complete. Contextual properties and diminishing returns, not a mandatory architecture. |
| [Go: Code Review Comments](https://go.dev/wiki/CodeReviewComments) | Complete. Language examples for errors, interfaces, naming, and lifecycle; not portable syntax rules. |
| [Rust: To panic! or Not to panic!](https://doc.rust-lang.org/book/ch09-03-to-panic-or-not-to-panic.html) | Complete section. Expected failure, invariants, and validated types; keep language-specific mechanisms contextual. |
| [Python: PEP 20](https://peps.python.org/pep-0020/) | Complete. Idiomatic design aphorisms with qualifications, not a quality study. |
| [Google Python Style Guide](https://google.github.io/styleguide/pyguide.html) | Bounded: exceptions, mutable state, complexity, comprehensions, and annotations. Illustrates language-local practice. |
| [OWASP: Input Validation](https://cheatsheetseries.owasp.org/cheatsheets/Input_Validation_Cheat_Sheet.html) | Complete. Syntactic and semantic validation, bounded parsing; validation serves a distinct purpose from authorization. |
| [OWASP: Authorization](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html) | Complete. Enforce authority for the specific action and resource. Not a mandate to replace a suitable access model. |
| [Sanfilippo: Writing System Software—Code Comments](https://antirez.com/news/124) | Complete. Maintainer examples of rationale, algorithmic mechanics, and API contracts; comment volume is contextual. |
| [IAB: RFC 9413, Maintaining Robust Protocols](https://www.rfc-editor.org/rfc/rfc9413.html) | Complete. Informational consensus with applicability limits; undocumented tolerance can become an accidental contract. |
| [Gregg: The USE Method](https://www.brendangregg.com/usemethod.html) | Complete. Start from relevant resources and evidence; no broad profiling ritual or adoption of practitioner effect estimates. |
| [AWS Builders' Library: Timeouts, retries, and backoff with jitter](https://aws.amazon.com/builders-library/timeouts-retries-and-backoff-with-jitter/) | Complete. Remote-call budgets, retry amplification, and idempotency; apply when those constraints occur. |
| [The Twelve-Factor App](https://12factor.net/) | Bounded: landing page and summary, not all factor pages. Deployment context, not a general application architecture requirement. |
| [Spolsky: Unicode and character sets](https://www.joelonsoftware.com/2003/10/08/the-absolute-minimum-every-software-developer-absolutely-positively-must-know-about-unicode-and-character-sets-no-excuses/) | Complete. An encoding is part of a data contract; historical API examples do not establish current behavior. |
| [Bacchelli and Bird: Expectations, Outcomes, and Challenges of Modern Code Review](https://www.microsoft.com/en-us/research/wp-content/uploads/2016/02/ICSE202013-codereview.pdf) | Study text, methods through limitations. Understanding the change was a central challenge in this observational Microsoft study; not a causal result for agents. |
| [Inozemtseva and Holmes: Coverage Is Not Strongly Correlated with Test Suite Effectiveness](https://cs.uwaterloo.ca/~rtholmes/papers/icse_2014_inozemtseva.pdf) | Study text, methods through limitations. Existing Java-suite subsets and mutant detection; correlation depends on settings and controlling suite size. Coverage is useful, but insufficient on its own. |
| [Beck: Coupling and Cohesion](https://newsletter.kentbeck.com/p/coupling-and-cohesion) | Complete. Coupling depends on which change is considered. The cost arithmetic is illustrative and the distribution claim is a hypothesis. |
| [Beck: Tidy First? in One Page](https://newsletter.kentbeck.com/p/tidy-first-in-one-page) | Complete public article, not the book. Mix design work and delivery proportionately. |
| [Beck: How Long Should Functions Be?](https://newsletter.kentbeck.com/p/how-long-should-functions-be) | Complete exploratory report on one codebase. An observed distribution does not establish an optimal length or a causal benefit of TDD. |
| [Sentry: Code Review](https://develop.sentry.dev/engineering-practices/code-review/) | Complete. Risk reduction and staged improvements; its index-vs-element example illustrates checking the semantics of proposed simplifications. |
| [Playwright: Page API](https://playwright.dev/docs/api/class-page#page-wait-for-load-state) | Bounded: load, request, and response waits. A concrete correction to `networkidle` recipes in surveyed skills, not a requirement to use Playwright. |
| [TigerBeetle: TigerStyle](https://github.com/tigerbeetle/tigerbeetle/blob/0aeb306561365e21b97775c729bfc439f6c16d72/docs/TIGER_STYLE.md) | Bounded: intro, simplicity, debt, safety, and developer experience. Explicit units and resource bounds illustrate systems judgment; numerical rules reflect that project's requirements. |
| [Abramov: Goodbye, Clean Code](https://overreacted.io/goodbye-clean-code/) | Complete. Maintainer experience: smaller and more uniform code made later independent changes harder. |
| [qntm: It's probably time to stop recommending Clean Code](https://qntm.org/clean) | Complete article body, excluding comments. Worked critique of decomposition that hides data flow in shared fields, not a comparative readability study. |
| [King: Parse, don't validate](https://lexi-lambda.github.io/blog/2019/11/05/parse-don-t-validate/) | Complete. Carry the guarantee a parser actually established in its result; dynamic permission and storage constraints are distinct. |
| [Hickey: Simple Made Easy](https://github.com/matthiasn/talk-transcripts/blob/773d2992d72d5b7e8c5d06264c498b7a3c8f604e/Hickey_Rich/SimpleMadeEasy.md) | Bounded: closing synthesis in a third-party transcript of the talk. Expert framing of entanglement; no claim to have read the entire talk. |
| [Gross: The Grug Brained Developer](https://grugbrain.dev/) | Complete. Practitioner examples of choosing boundaries once their shape is known; not an empirical TDD comparison. |
| [Fowler: Is High Quality Software Worth the Cost?](https://martinfowler.com/articles/is-quality-worth-cost.html) | Complete. Economic argument for internal quality through change cost, not a guaranteed payoff schedule. |
| [Sadowski et al.: Modern Code Review: A Case Study at Google](https://storage.googleapis.com/gweb-research2023-media/pubtools/4476.pdf) | Bounded: methods, observed practice, motivations, and threats. Small changes and tool integration in one organization; observed sizes are not cutoffs. |
| [McIntosh et al.: The Impact of Modern Code Review Practices on Software Quality](https://rebels.cs.uwaterloo.ca/papers/emse2016_mcintosh.pdf) | Bounded: metric definitions, research questions, findings, and threats. Controlled observational associations in several releases, not a review experiment or a tested line-per-hour rule. |
| [Beller et al.: Modern Code Reviews in Open-Source Projects](https://azaidman.github.io/publications/bellerMSR2014.pdf) | Bounded: change categories, discussion, and conclusion. Review-related changes in two projects; categories are not a defect-removal rate. |
| [Campbell: Cognitive Complexity](https://www.sonarsource.com/docs/CognitiveComplexity.pdf) | Bounded: introduction, conclusion, and opening of the language-compensation appendix, v1.7. Metric definition; no validation study in the read material. |
| [Shepperd: A critique of cyclomatic complexity as a software metric](https://cs.du.edu/~snarayan/sada/teaching/COMP3705/lecture/p1/cycl-1.pdf) | Complete. Critique of earlier validation and length confounding; not a new dataset or a reason to ignore branching. |
| [Sjøberg et al.: Quantifying the Effect of Code Smells on Maintenance Effort](https://www.mn.uio.no/ifi/personer/vit/dagsj/sjoberg_etal_code-smells.pdf) | Complete study text. Timed tasks in several Java systems with six developers; adjustment matters, and Long Method was not separately tested. |
| [Hofmeister et al.: Shorter Identifier Names Take Longer to Comprehend](https://brains-on-code.github.io/shorter-identifier-names.pdf) | Complete study text. Assigned naming conditions in C# snippets; neither a ban on established abbreviations nor a benefit proven for very long names. |
| [Kapser and Godfrey: 'Cloning Considered Harmful' Considered Harmful](http://plg2.cs.uwaterloo.ca/~migod/papers/2006/wcre06-clonePatterns.pdf) | Complete 2006 conference paper. Case studies show distinct reasons for clones, including isolation and customization; the later journal version was not read. |
| [Just et al.: Are Mutants a Valid Substitute for Real Faults in Software Testing?](https://cs.uwaterloo.ca/~rtholmes/papers/fse_2014_just.pdf) | Bounded: abstract and coverage-controlled results. Mutant detection has supporting association with detecting real faults in the study, but is not a production-incident measure. |
| [He et al.: Speed at the Cost of Quality](https://arxiv.org/html/2511.04427v3) | Bounded: methods, results, alternative size-adjusted specifications, validity, and conclusion. Quasi-experimental design using observable Cursor adoption; estimates depend on model assumptions and proxy metrics. |
| [Agarwal et al.: AI IDEs or Autonomous Agents? Measuring the Impact of Coding Agents on Software Development](https://arxiv.org/pdf/2601.13597v2) | Bounded: v2 abstract, related work, results table, implications, and conclusion. An agent-authored PR marks observable adoption; quasi-experimental results depend on comparison assumptions and prior tool use. |
| [DORA: 2024 report](https://services.google.com/fh/files/misc/2024_final_dora_report.pdf) | Bounded: executive summary and AI impact sections. Survey associations and a structural model, not inspection of code or evaluation of style rules. |
| [METR: early 2025 developer study](https://metr.org/blog/2025-07-10-early-2025-ai-experienced-os-dev-study/) | Bounded: study abstract, method/result summary, and 2026 update. Randomized on completion time in a specific setting; not a code-quality outcome or a current universal effect estimate. |
| [GitClear: AI Copilot Code Quality, 2025](https://gitclear-public.s3.us-west-2.amazonaws.com/GitClear-AI-Copilot-Code-Quality-2025.pdf) | Bounded: abstract, duplication table, and limitations. Vendor time series with no identified causal adoption effect. |

The last five sources describe different measurements or populations: tool
adoption proxies, static-analysis and complexity scores, perceptions, task
duration, or duplication in a vendor corpus. None establishes that adopting a
Clean Code checklist, a line cap, or this skill improves quality or productivity.

### Abstracts and access gaps

Four identifiable publications were read at abstract depth only: [El Emam et
al.](https://ieeexplore.ieee.org/document/935855), [Antinyan et al.](https://link.springer.com/article/10.1007/s10664-017-9508-2),
[Zhou et al.](https://doi.org/10.1109/TSE.2009.32), and [Tornhill and Borg](https://arxiv.org/abs/2203.04374).
They are outside the substantive count. The abstracts raise questions about
size confounding, perceived complexity, or proprietary code-health measures;
they do not establish cutoffs or causal maintenance costs.

The Parnas modularity paper and the public extract of Ousterhout's book did
not yield usable bodies in the recorded attempts and are not evidence here.
[Ousterhout's book page](https://web.stanford.edu/~ouster/cgi-bin/aposd.php) was
read as background, separately from the dialogue and outside the substantive
engineering count. The original Muratori and tef essays were not available in
full; snippets or secondary accounts do not substantiate their claims here.
The MAI pass could not extract the bodies of Google's tests articles on
coverage and change detectors. Author pages, summaries, and skill citations
are not substitutes for the full works they describe.

### Loop and retry follow-up

These checks are separate from the original catalogue. The existing [AWS retry
article](https://aws.amazon.com/builders-library/timeouts-retries-and-backoff-with-jitter/)
was rechecked. It explains why stacking retries amplifies load, why a timeout
can follow a successful effect, and why to check what the client's timeout
actually covers, including connection setup such as DNS or TLS. It motivates
limited attempts and capped, jittered backoff; it does not set universal values.

| Additional reference | Read depth and relevance |
| --- | --- |
| [MDN: JavaScript `for`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Statements/for#optional_for_expressions) | Bounded: optional expressions and loop exits. `for (;;)` with a clear exit is valid; an explicit condition can reveal intent when equivalent. |
| [RFC 9110: HTTP Semantics](https://www.rfc-editor.org/rfc/rfc9110.html#name-retry-after) | Bounded: §§9.2.2 and 10.2.3. Retrying depends on the operation's semantics; `Retry-After` guides when to follow up. |
| [MDN: `Retry-After`](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Retry-After) | Complete substantive page. The field can carry an HTTP date or nonnegative integer seconds; it is used with responses such as 429, 503, and redirects. |
| [MDN: `AbortSignal`](https://developer.mozilla.org/en-US/docs/Web/API/AbortSignal) | Complete substantive page, including abortable APIs and listener cleanup. The operation has to observe cancellation, stop its work, and release resources on normal completion as well as cancellation. |
| [MDN: `Promise`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Promise) | Bounded: description and promise concurrency. `race` settles the returned promise; it does not cancel other work. |

Stopping rather than retrying early when `Retry-After` exceeds the available
time follows from combining the field's meaning with the caller's deadline.

### Call-argument readability follow-up

These reads supplement the original catalogue. The sources offer institutional
practice and expert examples, not an empirical evaluation of ternaries in call
arguments.

| Reference | Read depth and relevance |
| --- | --- |
| [Google: Code-review complexity](https://google.github.io/eng-practices/review/reviewer/looking-for.html#complexity) | Complete substantive page. Complexity applies even to individual lines; code that cannot be understood quickly is harder to modify safely. |
| [Google Python Style Guide §2.11](https://google.github.io/styleguide/pyguide.html#211-conditional-expressions) | Bounded: §2.11. Allows simple conditional expressions, notes that long ones hide the condition, and recommends a complete `if` statement for more complicated cases. This is Python-local practice. |
| [Fowler: Extract Variable](https://refactoring.com/catalog/extractVariable.html) | Complete substantive catalogue entry. Replaces inline arithmetic with meaningful `basePrice`, `quantityDiscount`, and `shipping` values; an expert worked example. |
| [Fowler: Beck Design Rules](https://martinfowler.com/bliki/BeckDesignRules.html) | Complete substantive article. Revealed intention takes priority over fewest elements; discusses the tension between duplication and clarity rather than treating either as an absolute. |

The skill makes a stricter choice: resolve ternary decisions before calls to keep
selection separate from invocation. This is a skill-level rule, not a ban
published by these sources. Meaningful locals and a repeated simple call site
can make branches easier to inspect; extraction earns its place by clarifying
intent. Use explicit control flow for nontrivial branching, preserving which
calls and constructions execute. Simple standalone named-value ternaries remain
acceptable when clear.

## Skill authoring and evaluation

The [Agent Skills specification](https://agentskills.io/specification),
[authoring guidance](https://agentskills.io/skill-creation/best-practices),
[evaluation guidance](https://agentskills.io/skill-creation/evaluating-skills),
and [Anthropic best practices](https://platform.claude.com/docs/en/agents-and-tools/agent-skills/best-practices)
inform the metadata, concise main instructions, reference triggers, and use of
representative tasks. The skill-creator and skill-writer surveys add practical
guidance on conditional instructions and checking outputs rather than wording
compliance. These are authoring guidelines, not proof of effectiveness.

[SkillsBench v1](https://arxiv.org/html/2602.12670v1) was read in bounded
sections: abstract, §§1–4.1, 4.2, and 5/5.1, including all of §4.1.4. Observed
skill effects varied and could be negative. Comparisons by skill characteristics
are stratified across tasks and do not justify universal prescriptions about
length or skill count. Context length, terminal-only tasks, and changing harnesses
limit generalization. Its unaided task-time self-generation condition differs
from designing a skill with external source research. A bounded application can
show how these instructions were used; it cannot establish a general gain.
