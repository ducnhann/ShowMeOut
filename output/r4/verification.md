# R4 local verification

Windows, Node22.14.0/pnpm11.19.0, disposable PostgreSQL17, actual loopback retailer/API/BFF HTTP. Installed Edge headless with owned HTTPS loopback proxies, synthetic operator login and locally signed JWT; no real Auth0/provider/Claude smoke.

- `pnpm exec tsx --test tests/retailer-channels.test.ts tests/retailer-metrics.test.ts tests/mcp-single-cart.test.ts tests/ucp-commerce.test.ts tests/server.test.ts tests/retailer-portal.test.ts`:30 passed,0 failed/skipped; focused.log.
- `pnpm check`:exit0; check.log.
- `pnpm contracts:check`:exit0; contracts.log. Frozen UCP artifact bytes unchanged.
- `pnpm test`:150 passed,0 failed/skipped; full.log.
- `pnpm exec tsx output/r4/browser.ts`:PASS; browser.log and ../playwright/r4/interactions.json. Keyboard saves/reloads at320/768/1440; MCP SDK/UCP actual HTTP gates; actual retailer browser confirmation; repeated status polls count one unpaid order, exact retailer amount; UTC7/30/90 windows. Fixture reset of isolated request budget between viewport batches avoids treating repeated acceptance runs as one user burst; production limits unchanged.

New settings initially RED404; metric initially RED0 instead of1, before implementations. Deterministic queued advisory-lock overlap proves committed disable prevents later dispatch admission. Existing dispatched unknown lookup recovers with no second execute. Forced RLS/migration baseline/rerun/new-scope opt-in, trusted route provenance, forged channel claims, UTC boundary/unknown/empty/privacy/overflow and uncertain checkout semantics are exercised in focused tests.

Screenshots show only the synthetic operator and safe aggregates/settings; buyer/continuation/proofs are absent. Visual inspection of320px overview and1440px channels found legible controls, correct labels and no page overflow. All viewport captures assert no document overflow.90-day details scroll normally. No deployment, push, merge, extra dependency, provider or new agent/worktree.
