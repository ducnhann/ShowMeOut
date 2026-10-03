# Freeze upstream UCP source artifacts

> **Scope/status notice — 2026-10-03:** Artifact lock remains accepted. Historical claims that no mutation request/state checks exist are superseded by [current audit evidence](../IMPLEMENTATION_AUDIT_2026-10-03.md). Schema/behavior tests pass for tested cases, but checkout reuse/receipt and Google compatibility gaps remain. Future native extensions require verified artifacts; this audit does not change the lock.

The lock uses official tag `v2026-08-25`, commit `cd78fb38e819de77d9b527d110476eccb876f1bd`, and hashes of unmodified source schemas, transitive references, REST binding and license. Schema IDs remain the upstream source IDs and resolve only from the local registry; these are not generated dated website artifacts. Hosted-checkout response fixtures validate offline, but mutation request projection, state behavior and Google-profile compatibility are not yet proven.
