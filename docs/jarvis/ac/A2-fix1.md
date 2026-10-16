# A2-fix1 acceptance — image fallback before script startup

Parent requirement: [A2-07](A2.md). Independent failing review: `1448ada4a6498be60b65cd41f1adb30441f3d7ae:docs/jarvis/reports/A2-qc.md`. Coder base: `c6ab90d645bdc1d3dc106d89b3dc24fac7ab4a33`. No A3 or new UI feature scope.

- [ ] An artwork image that fails before the deferred shopping script executes switches to the existing local placeholder after startup, and the placeholder actually loads (`complete` true and `naturalWidth` positive).
- [ ] Images failing after startup still use the same guarded fallback. The one-attempt guard prevents repeated fallback requests when the placeholder itself fails.
- [ ] A real browser regression forces artwork HTTP 404 before a shopping-script delay of 250 ms. It reproduces the original failure before the fix and passes afterward; an ordinary aborted-artwork case also passes.
- [ ] Original A2 keyboard selection, navigation/focus, 320/768/1440 layout, CSP/privacy and zero commerce requests from selection remain valid.
- [ ] Required A2 focused tests, typecheck and contracts pass. Run broader regression only if changed shared behavior, a new failure or an unresolved risk justifies it; no redundant full-suite loop for this bounded script correction.
- [ ] Coder and QC reports identify base/source/report commits, exact browser harness/scope, image-state/request evidence and remaining external checks. QC independently reruns the unchanged early-image-error reproduction against the corrected immutable commit.

Scope: share the existing guarded fallback action between the error listener and startup detection of already failed images; add behavioral/browser regression evidence. No new dependency, image service, inline event handler, provider or deployment.
