# R4 coder — trusted exposure and confirmed synthetic sales

2026-10-15, Asia/Bangkok. Review-ready; local required checks PASS. Independent QC/QF pending. Real Auth0 smoke remains external BLOCKED. No deployment or self-acceptance.

- Accepted base: `1909a9c465f52e2610ad4126206ba46cc54ed7e6`.
- Reviewed source/tests/docs/evidence: `53c5a1c61511451923911db2c0bb0045a9b961cb`.
- Final/report SHA: report-only child supplied in final/native review packet.
- Existing branch `codex/r3-retailer-checkout`, same managed coder worktree; no new branch/worktree/agent. No QC/primary board commits imported. Only the updated retailer-controls plan was read/imported from502592b, reserving middleware007.
- Inputs: retailer-controls TaskR4, MVP spec, ADR0010 and `docs/jarvis/ac/R4.md`.
- Windows, Node22.14.0, pnpm11.19.0; disposable PostgreSQL17, actual middleware/retailer/BFF HTTP, installed Edge headless and owned loopback HTTPS proxies. Synthetic operator login uses local signed JWT validation; it is not real Auth0 acceptance.

## Result and authority

Middleware007 persists tenant/environment settings, revision and hashed actor/time events under forced RLS. Existing scopes migrate enabled; a tenant insert trigger defaults future scopes disabled, including after migration rerun. Mapping approval/grants/import do not enable channels. Expected revision and existing bound-operator catalog read/write authorization protect fixed GET/PUT `/admin/channels`. The portal has private session, Origin/CSRF, revision conflict/reload and disabled Coming soon platforms. Demo/load scripts explicitly opt in as synthetic fixture setup; ordinary bootstrap/live setup waits for operator opt-in.

Trusted MCP routes construct claude provenance; the configured/validated UCP client constructs web_agent provenance. Claimed body/header channels cannot select policy. Claude here labels MCP exposure, not cryptographic proof of the host. Public discovery passes its route channel to the existing scoped catalog layer. Disabled searches return empty with an explicit disabled notice, avoiding a false no-match assertion; direct lookup returns documented channel_disabled403. Internal cart enrichment stays unfiltered.

Preparation persists provenance before dispatch. New effects require an enabled channel at both preparation and dispatch admission; dispatch uses the persisted channel. Policy saves and dispatch admission take the same scoped shopping advisory lock, then row locks; original dispatched_at is recorded with executing state. Disable blocks an undispatched prepared effect. Terminal replay, owned reads/status, cancellations and lookup-only recovery of previously dispatched uncertain operations remain available. Recovering prepared work never invents a dispatch or marks it unknown.

Existing authoritative syncCheckout records only a validated completed checkout/order into safe unique scoped summaries: retailer order ID, status, VND amount, retailer created_at and original checkout provenance. Duplicate polling/recovery cannot multiply rows. Missing historical provenance remains Unknown. No arbitrary retailer DB analytics or buyer/capability columns are introduced. UTC7/30/90 calendar windows use retailer creation time; canceled/future orders are excluded. Uncertain checkout requests count only unresolved dispatched create_checkout intents by original dispatch time within the window. Legacy operations without an evidenced dispatch timestamp do not get an invented timestamp.

The overview has order count/amount/uncertain-request cards, day chart and day/channel tables. It states synthetic, no payment collected, and ShowMeOut-confirmed subset; it does not claim collected revenue or whole-retailer sales. Shared strict channel/sales contracts validate the BFF HTTP boundary. Current HANDOFF/README/ownership docs replace obsolete assignments and describe actual ownership.

## AC evidence — coder verdicts, independent QC pending

| AC | Local evidence | Verdict |
|---|---|---|
| R4-01 | retailer-channels defaults/CAS +007 baseline/rerun/future-scope test; browser settings reload and disabled future-platform screenshots | PASS |
| R4-02 | Actual MCP SDK/UCP HTTP tests forge channel body/header, switch channels independently and inspect persisted dispatch provenance | PASS |
| R4-03 | Known/guessed catalog identifiers, grouped search, direct lookup, cart/update/voucher/checkout denials; prepared-dispatch overlap produces zero retailer executes | PASS |
| R4-04 | MCP owned cart/cancel and UCP owned canonical enrichment after disable; previously dispatched unknown lookup recovers with one execute total; uncertain checkout recovery test | PASS |
| R4-05 | Re-enable restores MCP/UCP catalog; foreign scope remains disabled, forced-RLS flags and cross-scope writes denied | PASS |
| R4-06 | Retailer browser confirmation + repeated MCP polls gives exactly1 unpaid order/150000VND in captured overview; UTC boundary tests for7/30/90; checkout creation remains0orders | PASS |
| R4-07 | Empty state0; duplicate authoritative sync1; null provenance explicit Unknown; foreign aggregates0; whitelist privacy and safe-integer overflow rejection tests | PASS |
| R4-08 | overview screenshots and escaped labels: synthetic/no payment/ShowMeOut-confirmed subset; uncertain checkout meaning explained | PASS |
| R4-09 | Actual portal bounded HTTP save/reload, signed API auth, actual PostgreSQL/MCP SDK/UCP HTTP and retailer browser confirmation; interactions.json | PASS |
| R4-10 | Focused30/full150/check/contracts all pass; current docs updated; no deploy | PASS |
| R4-11 | Deterministic barrier queues disable ahead of execute, observes both PostgreSQL advisory waiters, then proves channel_disabled and0dispatch; owned UCP/MCP enrichment preserved | PASS |
| R4-12 | Retailer-created boundary fixtures stay outside window despite later sync; original dispatch channel/time inspected; prepared excludes pending; old unknown dispatch only counts in its original window, lookup resolves without order | PASS |

## Exact verification

- `pnpm exec tsx --test tests/retailer-channels.test.ts tests/retailer-metrics.test.ts tests/mcp-single-cart.test.ts tests/ucp-commerce.test.ts tests/server.test.ts tests/retailer-portal.test.ts`:30 passed,0 failed/skipped; [focused log](../../../output/r4/focused.log).
- `pnpm check`:exit0; [log](../../../output/r4/check.log).
- `pnpm contracts:check`:exit0; locked artifact hashes/request projections/response fixtures pass; [log](../../../output/r4/contracts.log).
- `pnpm test`:150 passed,0 failed/skipped; [full log](../../../output/r4/full.log).
- `pnpm exec tsx output/r4/browser.ts`:PASS; [script](../../../output/r4/browser.ts), [log](../../../output/r4/browser.log), [interaction notes](../../../output/playwright/r4/interactions.json).
- Staged whitespace check with existing CRLF allowed: `git -c core.whitespace=blank-at-eol,blank-at-eof,space-before-tab,cr-at-eol diff --cached --check`:exit0.

Browser used320/768/1440px: Space toggles, Enter saves, reload verifies persistence; disabled MCP/UCP traffic checked; actual buyer review/confirmation followed by repeated status polls; all three UTC windows applied by form.15 sanitized full-page screenshots: channels enabled/disabled and overview7/30/90 at each width. No document overflow. Visually inspected320px overview and1440px channels. Per-viewport metric batches reset only isolated fixture request counters; production limits remain unchanged. Browser fixture passes configured hosted origin to the existing strict retailer adapter and preserves query strings in its native bounded HTTP bridge.

New settings were observed RED404 and the authoritative metric RED0instead of1 before implementation. Later full regression failures were fixture assertions for retired placeholder text and missing required UCP guest proof; corrected using existing strict protocol rules. The original suite now explicitly opts synthetic fixtures in without changing production defaults. Intermediate diagnostics stay ignored in.cache/r4; committed evidence contains final passing results.

## Findings, limits and disposition

No known unresolved local correctness finding. QC has not independently reviewed this source. Real Auth0/provider/current Claude-host smoke, remote Linux CI and production deployment remain external/unverified. Browser login is synthetic, not an Auth0 success claim. Sales intentionally cover only authoritative orders observed through existing owned sync; they do not backfill arbitrary retailer data. No dependency/provider/native-payment changes, push, merge, deployment or self-acceptance. Jarvis decides the next task after independent review.
