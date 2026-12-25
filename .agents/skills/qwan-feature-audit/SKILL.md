---
name: qwan-feature-audit
description: Audit software feature boundaries and fix unwanted coupling using Christopher Alexander’s Quality Without a Name (QWAN). Use for feature abstraction, architectural wholeness, granular capability inventories, or iterative architecture and UX repair. Respect review-only scope. Skip routine single-bug fixes and cosmetic restyling unless a boundary review is requested.
---

# QWAN feature audit

Start with one sentence about what a person is trying to accomplish and what must remain true throughout. Identify the strongest existing part of that experience. Protect it while changing the relationships around it. Treat Alexander’s ideas as design questions that can be checked against the product.

## Set the scope

- Resolve the requested feature, diff or product. Read project guidance and check the working tree. Preserve unrelated work and record relevant baseline failures.
- For an inventory or audit alone, investigate and report. Use isolated probes if helpful. Leave the project unchanged. For a fix request, carry the work through implementation, regression tests and re-audit. On “continue”, check previous findings against current code and start with the highest-impact unresolved behavior.
- Keep existing product choices, external contracts and stored work compatible. Use disposable fixtures for irreversible or public actions. Separate local repair from release, live writes and publication.

## Map the actual capabilities

Walk from entry points through actions, state transitions, effects on other systems and observable results. Cross-check the interface against routes, commands, background jobs, persistence, integrations and tests. Look for alternate entrances such as shortcuts, deep links, restores and unattended retries.

Split actions whenever they have distinct outcomes, permissions, lifetimes, failure modes or recovery. For example, save, save a copy and restore each make a different promise. Group aliases that perform the same action and retain their entry points. For a complete inventory, reconcile counts against the surfaces inspected and flag unknowns. Keep a compact working table. Deliver the granular table when requested.

| User action and entry points | Inputs and observable outcome | Rule that must hold | State owner and lifetime | Collaborators and side effects | Evidence and gaps |
| --- | --- | --- | --- | --- | --- |

For each capability, describe the smallest coherent operation in domain language. Identify who decides, who remembers and who performs external work. Compare this ideal with the implementation. Ask which unrelated parts must change if one rule changes. Trace both sides of each consequential handoff.

## Audit the relationships

| Alexander’s lens | Check |
| --- | --- |
| Strong centers and levels of scale | Can one feature own its decision, with the larger workflow coordinating only the order and shared context? |
| Boundaries | Can callers use the feature without knowing its internals? Who can change the truth, cancel work or release resources? |
| Interlock and not-separateness | Does the same item, account, revision and intent survive navigation, undo, retry, saving and reopening? Do neighboring features agree on what happened? |
| Local symmetries and variation | Do equivalent actions obey one rule across entry points? Which differences are genuinely needed for different contexts? |
| Simplicity and inner calm | Which duplicate states, flags, translations, prompts and decisions could disappear while preserving control and feedback? |

Exercise a normal journey, then disturb the order of events where it matters. Try A → B → late completion of A, retry after partial success, cancel after editing, and re-entry from another surface. Check what must stay unchanged as well as what should change.

Record each finding once under its underlying rule. Include a stable ID, affected actions, concrete consequence, reproduction or code path, current and proposed owner, and a check that would disprove the finding. Distinguish observed failures, code-supported risks and open questions. Prioritize loss, unintended disclosure or writes, wrong results and blocked recovery ahead of friction and speculative cleanup.

## Repair in small steps

- When parallel work is requested and available, divide by independently owned behaviors. Give each worker its scope, invariants, files and checks. Keep shared contracts, integration and final journey tests with one coordinator. If ownership overlaps, parallelize investigation and sequence edits.
- Reproduce a failure with a focused test or observable probe where feasible. Make the smallest change that restores the rule at its owner. Derive duplicate state, narrow inputs, make outcomes explicit and remove obsolete paths. Keep distinct policies separate even when their code looks similar.
- Require a concrete benefit from each extraction. Name the decision it hides, the invalid state it prevents or the callers that can now change independently. Reject wrappers that pass through the same dependencies. A smaller public surface can matter more than fewer lines.
- Test the feature in isolation and through at least one affected neighbor. For a delayed save, for example, verify the requested item was saved, a newly opened item retained its identity, and newer edits still need saving. A disabled button alone cannot establish this.

## Re-audit and finish

Repeat the same checks against the integrated changes. Review the diff for new dependencies, duplicate paths, lost capabilities and regressions in neighboring actions. Then walk the user journey again. Check discoverability, feedback, interruption and recovery. For a UI, exercise keyboard focus, narrow layouts and error states in a running app where possible. For a service or CLI, exercise a real caller, outputs, errors and retries.

Repair newly demonstrated issues within scope and repeat affected checks. Run the relevant project-wide tests, build and static checks after integration. Stop when the scoped promises hold and a fresh pass finds no actionable regression, or when remaining work needs unavailable evidence, access or a product decision. State any blocker precisely. Avoid arbitrary scores and claims of perfection.

Lead with what changed for the user. Report findings by severity with evidence, fixes, remaining risks and verification limits. Distinguish automated checks from hands-on observations. Update an existing feature map if useful and in scope.
