# ShowMeOut MVP — local acceptance

Accepted by Jarvis on 2026-10-15 after independent final QC. No remaining local finding; external release gates remain blocked.

Current handoff (2026-10-16): M2 integrates accepted UI3 product `ea5cdf012f77901f0f923f2e1231c87ebb7daaa8` with planning `ff5f00c60b4f6c05329f3c3d9c50ec2e3322a8b6`. See [M2 report](reports/M2-coder.md). Independent integration QC is pending; only Jarvis advances primary master after PASS. No remote publication/deployment. Original MVP acceptance/checks below remain historical; subsequent Gemini/UI acceptance has its own attribution.

Latest accepted UI follow-up: `ea5cdf012f77901f0f923f2e1231c87ebb7daaa8` (UI3), CSS source `14b75f08000c5dae863bd343e6793d1a60f049cb`, independent QC `c2d39993ce4132fe1e3792ec02428186e4656bfd`. Upright image/title/price/action cards retain independent native horizontal rows and collapsed activity. Fresh focused34/check/contracts and actual local browser320/768/1440 passed: vertical geometry, constant height for6vs12 products, keyboard/scrollbar/wheel/emulated touch, independent rows, detail/back focus and explicit Add effects. Jarvis reviewed all four own QC initial/scrolled desktop/mobile images at `output/playwright/qc-ui3/`. Presentation-only CSS; accepted Gemini signature/privacy source unchanged. Synthetic injected-model UI proof, no paid-provider rerun; accepted G1-fix1 live proof retains its original attribution. Physical devices and external Auth0/Claude/production gates remain separate. UI2 historical acceptance remains at `7d0ffed3f04ba51496f351c2faa59d91a1353f06`, QC `4ca8100dc078264ef0f5f50965065e2e7c56bf43`.

## Original immutable MVP delivery (2026-10-15)

- Product final: `1122cef1a8fac212d9b71d3d4a5d5e8805e206a0`; source: `df9f7c8073004efa642cc627babcf809fc434ded`.
- Branch: `codex/r3-retailer-checkout`, existing coder worktree `C:/Users/Admin/.codex/worktrees/f017/ShowMeOut`.
- Independent final QC: `851d2296f098dc52ffea0bd8b5145f6a9e640a76`, branch `codex/qc-qf-fix2-reports`; reports `docs/jarvis/reports/QF-qc.md` and `QF-fix2-qc.md` in the QC worktree.
- At original acceptance the primary checkout remained orchestration/documentation only. Product and QC commits were retained separately; nothing was pushed, merged or deployed then. M2 now authorizes local integration, with the primary-master update gated on QC.

## Delivered scope

The UCP web agent has structured bounded instructions, compact validated product results and direct cart/voucher/checkout/recovery controls. Retailer checkout remains authoritative and explicitly confirms unpaid synthetic orders. Shared guest state, revision fencing and original-request recovery are enforced.

The retailer portal supports read-only PostgreSQL adapter onboarding, constrained immutable mapping approval/import/status, retailer-owned checkout fields and mandatory storefront login with same-checkout recovery. Scoped MCP/web-agent switches enforce server-side admission while preserving owned reads/cancellation/recovery. Dashboard totals count only observed confirmed synthetic orders once, with UTC windows and honest provenance/uncertainty labels. Future platforms are visibly pending.

## Original QF-fix2 verification and provenance

Fresh independent proof on the accepted final: frozen install, typecheck, contracts and exact `pnpm test` passed; **175 tests, zero failures or skips**. Focused portal tests: nine passed. Final copy/status checks cover both portal routes and accepted/initial states at 320/768/1440 using independent HTTP/Edge fixtures.

The last product delta is independently proven to be only a 43-byte false-history sentence deletion. Full integrated browser/HTTP/DB proof is therefore carried explicitly from `1d7566024247a1427a86eb461090e3f9a4bfac96`, QC `9b3108bb9bee21258018181927684b016bc794de`; it was not rerun on the final. It covers shopper/retailer journeys, disabled-channel cancellation, stale-policy account recovery, isolation, malicious fields, true lost replies and one explicitly confirmed unpaid 405000 VND order counted once. Fresh final tests re-exercise unchanged security and recovery regressions. Both original final-QC failures remain preserved at their immutable refs.

Codebase Memory configuration is unchanged. Actual stdio initialize/list/query passed with 17 tools; all 399 changed paths were coverage-checked with recorded partial/excluded/metadata limitations. Graph evidence is best-effort; source/Git and execution establish acceptance.

## Runtime and release gates

Apply the normal migration runner before this API version: middleware `005-guest-shopping.sql`, `006-ucp-revisions.sql`, `007-retailer-settings.sql`; retailer `005-retailer-checkout-policy.sql`, alongside existing earlier migrations. Normal rerun/persistence was verified. Use the delivered branch's HANDOFF, CONTRIBUTING and environment examples for startup/configuration.

External release checks at original MVP acceptance were **BLOCKED**, not local passes; the Gemini item is superseded by the dated G1-fix1 acceptance below:

- Gemini: authorized `GEMINI_API_KEY`, explicit `GEMINI_MODEL` and reachable provider for a real configured-model smoke.
- Existing Auth0: provisioned HTTPS origins, tenant/confidential client, callback/logout configuration, catalog scopes and trusted operator-subject binding; real login/callback/logout smoke.
- Claude: authenticated real host connected to the reviewed reachable MCP service; actual rendered UI smoke.

Production grants/source setup, production HTTPS/DNS transport, remote Linux CI and cold-network/fresh-machine installation are unverified. No new payment/auth provider, native payment, charges or public hosting was added. Adapter capacity remains four snapshots per process with five-minute expiry; restart requires whole-snapshot retry. Publisher revision must advance atomically with source changes. Confirmed metrics cover only the ShowMeOut-observed subset.

2026-10-16 Gemini follow-up accepted: final `1ac8d7da42c801798935b653e9d3e81dc64e7541`, correction `85727bd823cfaf0ae594239e09cf06dba1629734`, independent QC PASS `5bf5cb37a51265dd4dfb4159d4679923580bf585`. [G1-fix1](ac/G1-fix1.md) resolves the metadata-stripping failure (original QC FAIL `6476836b0343c038e96c869287801fa4514ed193`). Validated signatures remain on original private replay parts; hidden thoughts stay out of public answers/history. Fresh QC40 focused tests/check/contracts pass. Actual configured gemini-3.5-flash catalog/detail/empty all complete, six provider calls total, factual sample audited, zero commerce effects. Own QC desktop/mobile catalog images visually reviewed by Jarvis at `output/qc-g1-fix1/` in the QC worktree. Current Gemini smoke gate passes for this model/synthetic local stack; the earlier blocked Gemini bullet is historical. Casual/hostile samples and UI2 scroll-input proof retain earlier source attribution, not rerun. Auth0/real Claude/production/physical-device gates remain unverified; no public release acceptance or deployment. Observed future UI polish: plaintext model answer repeats the catalog at length and displays literal Markdown; product rows remain horizontal. At that G1 acceptance no further task was assigned; UI3 and M2 were subsequently dispatched.
