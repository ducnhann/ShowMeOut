# A1-fix1 acceptance — continuation privacy and history round-trip

Parent requirements: [A1 AC](A1.md). Independent failing review: `98247b104699470498d3a4de25b08abfc8fd091b:docs/jarvis/reports/A1-qc.md`. Coder base: `7eded4324679be6583067245f8530213bede9f59`. No A2 or new feature scope.

- [ ] Synthetic `continue_url` and `continueUrl` capabilities are excluded/redacted recursively from current result evidence and model inputs, including nested metadata.
- [ ] The same protection applies when server-owned read history is revalidated. No real capability/provider is used in tests.
- [ ] Two schema-valid search responses with 145,000-character descriptions succeed as a grouped turn and can be replayed for a next-turn known-ID detail read.
- [ ] Per-response size validation remains 262,144 characters for both initial reads and replay. Group/aggregate bounds are explicit, finite and applied consistently: evidence accepted by a grouped turn must fit its replay contract. Oversized response/group is rejected before model use; no unbounded work.
- [ ] All original A1 call/round/query/history/known-ID/empty-result rules and CLI return contract remain passing.
- [ ] Focused suite, typecheck, contracts and one final full regression pass; QC independently reruns both original boundary reproductions against the corrected immutable commit.
- [ ] Coder/QC reports include base/source/report SHA, exact limits, command results, all affected AC and remaining limitations. Jarvis accepts before A2.

Scope: shared filter/history validation and regressions. No general PII classifier, provider change, dependency, browser UI or deployment.
