# ShowMeOut MVP — local acceptance

Accepted by Jarvis on 2026-10-15 after independent final QC. No remaining local finding; external release gates remain blocked.

Latest accepted UI follow-up: `7d0ffed3f04ba51496f351c2faa59d91a1353f06` (UI2), independent QC `4ca8100dc078264ef0f5f50965065e2e7c56bf43`. Each query group now has one native horizontal product row; collapsed UI1 activity is preserved. Fresh focused29/check/contracts and browser320/768/1440 passed, including keyboard/scrollbar/wheel and emulated touch, independent rows and product actions. Reviewed initial/scrolled desktop/mobile images are in QC's `output/playwright/qc-ui2/`. Physical-device and live-provider checks were not run; original MVP provenance below remains unchanged.

## Immutable delivery

- Product final: `1122cef1a8fac212d9b71d3d4a5d5e8805e206a0`; source: `df9f7c8073004efa642cc627babcf809fc434ded`.
- Branch: `codex/r3-retailer-checkout`, existing coder worktree `C:/Users/Admin/.codex/worktrees/f017/ShowMeOut`.
- Independent final QC: `851d2296f098dc52ffea0bd8b5145f6a9e640a76`, branch `codex/qc-qf-fix2-reports`; reports `docs/jarvis/reports/QF-qc.md` and `QF-fix2-qc.md` in the QC worktree.
- Primary checkout remains orchestration/documentation only. Product and QC commits are retained separately; nothing pushed, merged or deployed.

## Delivered scope

The UCP web agent has structured bounded instructions, compact validated product results and direct cart/voucher/checkout/recovery controls. Retailer checkout remains authoritative and explicitly confirms unpaid synthetic orders. Shared guest state, revision fencing and original-request recovery are enforced.

The retailer portal supports read-only PostgreSQL adapter onboarding, constrained immutable mapping approval/import/status, retailer-owned checkout fields and mandatory storefront login with same-checkout recovery. Scoped MCP/web-agent switches enforce server-side admission while preserving owned reads/cancellation/recovery. Dashboard totals count only observed confirmed synthetic orders once, with UTC windows and honest provenance/uncertainty labels. Future platforms are visibly pending.

## Verification and provenance

Fresh independent proof on the accepted final: frozen install, typecheck, contracts and exact `pnpm test` passed; **175 tests, zero failures or skips**. Focused portal tests: nine passed. Final copy/status checks cover both portal routes and accepted/initial states at 320/768/1440 using independent HTTP/Edge fixtures.

The last product delta is independently proven to be only a 43-byte false-history sentence deletion. Full integrated browser/HTTP/DB proof is therefore carried explicitly from `1d7566024247a1427a86eb461090e3f9a4bfac96`, QC `9b3108bb9bee21258018181927684b016bc794de`; it was not rerun on the final. It covers shopper/retailer journeys, disabled-channel cancellation, stale-policy account recovery, isolation, malicious fields, true lost replies and one explicitly confirmed unpaid 405000 VND order counted once. Fresh final tests re-exercise unchanged security and recovery regressions. Both original final-QC failures remain preserved at their immutable refs.

Codebase Memory configuration is unchanged. Actual stdio initialize/list/query passed with 17 tools; all 399 changed paths were coverage-checked with recorded partial/excluded/metadata limitations. Graph evidence is best-effort; source/Git and execution establish acceptance.

## Runtime and release gates

Apply the normal migration runner before this API version: middleware `005-guest-shopping.sql`, `006-ucp-revisions.sql`, `007-retailer-settings.sql`; retailer `005-retailer-checkout-policy.sql`, alongside existing earlier migrations. Normal rerun/persistence was verified. Use the delivered branch's HANDOFF, CONTRIBUTING and environment examples for startup/configuration.

External release checks are **BLOCKED**, not local passes:

- Gemini: authorized `GEMINI_API_KEY`, explicit `GEMINI_MODEL` and reachable provider for a real configured-model smoke.
- Existing Auth0: provisioned HTTPS origins, tenant/confidential client, callback/logout configuration, catalog scopes and trusted operator-subject binding; real login/callback/logout smoke.
- Claude: authenticated real host connected to the reviewed reachable MCP service; actual rendered UI smoke.

Production grants/source setup, production HTTPS/DNS transport, remote Linux CI and cold-network/fresh-machine installation are unverified. No new payment/auth provider, native payment, charges or public hosting was added. Adapter capacity remains four snapshots per process with five-minute expiry; restart requires whole-snapshot retry. Publisher revision must advance atomically with source changes. Confirmed metrics cover only the ShowMeOut-observed subset.

2026-10-16 live Gemini gate: key/model access works, but G1 FAILS end-to-end catalog completion. Independent QC `6476836b0343c038e96c869287801fa4514ed193` confirms P1 G1-F1: provider thoughtSignature is stripped before continuation replay, producing provider400/app502. Application source remains the accepted UI2 baseline; this is a newly exposed real-provider defect, not revoked local synthetic evidence. [G1-fix1](ac/G1-fix1.md) assigns the bounded correction and fresh independent live catalog/detail/empty verification. No release acceptance or deployment.
