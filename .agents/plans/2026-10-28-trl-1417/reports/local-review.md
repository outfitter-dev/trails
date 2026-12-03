# Independent local review

Reviewer review_trl1417 read current uncommitted candidate against37aad18fc4de461792a9b84f103d3e485f507e89 with source-control read-only authority and exact issue/Astra acceptance. No edits or Git writes by reviewer.

Initial3P1s: optional class declarations became witnesses; imported raw Promise aliases were mistaken for native Promise; .from calls did not verify the lexical context binding. All accepted and fixed on this branch. Declaration-level optional/raw Promise and no/wrong/extra/shadowed/reassigned context negatives now cover both rule consumers. Added conservative duplicate-overload exclusion.

Final independent recheck: no openP0-P2; focused188tests/325assertions passed, Warden lint0warnings0errors, root formatcheck passed with2unrelated TRL-575 advisory warnings, diffcheck clean. Reviewer checked docs and both changesets. Broad package/root/release/consumer checks remain builder evidence, not independently rerun. Distinct fresh-context acceptance before landing is still required.

## December 1 independent repair review

The fresh read-only reviewer checked the annotation repair against the three open hosted threads and the prior failed compatibility repair. Review found and then rechecked false redundant-wrap suggestions from ambient/default Result spellings and Resource-as-Result imports, plus a false negative when a generic type parameter had the same spelling as a core namespace import. Final ambient and wrong-core probes produced zero wrap warnings. Namespace qualification with the same-named generic retained valid passthrough and one redundant-wrap warning. Union, intersection and raw controls passed. Combined focused Result suites passed 136 tests and 210 assertions. The reviewer reported no remaining material finding. Legacy bare Result acceptance remains limited to implementation diagnostics under coordinator direction.

The builder's final full repository pre-push check passed inside tree guard. Method inference was preserved within the approved bounded witness. Current-head hosted CI and thread resolution remain required before reconciling the draft hold.

Independent mutation proof for the body-backed duplicate-name tests passed in a separate scratch checkout. The two tests passed with four assertions, both failed with one incorrect wrap warning each when only duplicate suppression was disabled, and both passed after exact restoration. Shared source stayed untouched. Evidence is `/private/tmp/1109-duplicate-method-mutant.log`, `/private/tmp/1109-duplicate-method-mutant.patch` and `/private/tmp/1109-duplicate-method-restored.log`.

## Hosted-review scope and grouping recheck

Fresh bounded re-review of the late hosted findings passed 84 tests and 155 assertions. The new cases establish named-class-expression shadow containment, shared unbraced case scope with an excluded discriminant, FunctionBody and StaticBlock containment, and grouped safe intersections with any/opaque negatives retained. No material finding remained in this annotation delta. Source's existing `isScopeFrameNode` owns the recognized lexical boundaries.

The fourth hosted analysis concerns the existing helper-signature classifier. Its extracted function is byte-identical to main `4f3e94190`, and an independent main/candidate probe produces identical false wrap warnings for an object-returning helper whose annotation merely contains a Result field. The separate focused follow-up is [TRL-1607](https://linear.app/outfitter/issue/TRL-1607/require-top-level-result-proof-for-helper-return-annotations-in-warden). Existing helper compatibility remains the approved boundary for this PR.
