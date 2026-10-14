# A2 coder — guest chat and compact UCP catalog

2026-10-14 (Asia/Bangkok). Ready for independent QC, not accepted A2. No A3.

## Immutable range and prerequisites

- Base: `36b6cc7804085cabf0fd5d0e5dde68ee53e0f085` (accepted A1-fix1).
- Source/evidence: `7ae57f498b4e44d0a44df251881da4b7b7c98d22`.
- Final/report SHA: report-only child, supplied in final/message.
- Authoritative A2 AC read via `git show 0a485ebebbc9ae6fdedc2702cc9385faff20d986:docs/jarvis/ac/A2.md`; A2-07 permits server-validated same-origin CSRF form values. No delivery-board commits cherry-picked.
- Existing worktree C:/Users/Admin/.codex/worktrees/f017/ShowMeOut, Node v22.14.0, pnpm 11.19.0.
- Spec/Task A2 and existing client/session/journal/UCP/callers inspected. No extra agent/worktree/framework/provider/dependency/deployment.

## Changes / reuse

Existing Fastify client now renders the guest chat at GET / when guestShopping is enabled. Account-login and cart-query legacy pages stay intact. POST /chat accepts only prompt/CSRF, derives owner from the existing HttpOnly guest session, serializes turns per guest, invokes server-side Gemini or the existing injected test seam and validated catalogCall, and returns answer/results. No client history/owner/model HTML.

SQLite chat_messages is separate from the commercial request journal. Per-guest transcript is capped at 40 messages, inaccessible after guest expiry and pruned on subsequent guest GET. Trusted read history is reconstructed from saved server results and revalidated through accepted A1 rules. Pending requests and original keys survive transcript eviction/expiry handling. No conversation logging.

shopping-view.ts projects public fields into grouped cards and exact available variant tuples, detail/seller/options/delivery display, local selection and back navigation. Same-origin external shopping.js uses textContent for errors and native keyboard controls. No browser storage. Selection emits shopping:selection {variantId,quantity}, no network mutation; direct-shopping link opens existing product route. The composer reloads from saved authoritative server transcript after successful reply; no optimistic commerce state or second client-state model.

The API UCP translator uses explicit productTitle (or supplied title), native options/name-label and seller.name, plus metadata.showmeout for category/sellerId/freshness/timestamps/optional delivery. No suffix or option guessing. Delivery remains outside authoritative cart totals. Locked schemas/artifact bytes unchanged. The renderer validates this extension and uses existing local productArt illustrations or bundled placeholder; remote media URLs are not loaded.

Caller/source inventory: demoClient callers/tests/scripts retain signatures except the optional model test seam; runShoppingTurn/CommerceJournal consumers updated in the same task. registerGuestClient prunes chat records only. ucp.ts client helpers reused without needless edits. API translation verified against marketplace/import/HTTP fixtures and existing integration tests.

## AC mapping

| AC | Coder verdict / evidence |
|---|---|
| A2-01 | PASS: centered transcript/composer, compact single shared shop area; actual Edge at 320/768/1440, document scrollWidth never exceeds viewport. |
| A2-02 | PASS: strict prompt/CSRF body; same-origin/session ownership; two injected guests isolated; 41st stored message evicts oldest to 40; expiry hides transcript/denies POST; pending request remains. Existing restart/session suite passes. |
| A2-03 | PASS: missing explicit model config has readable unavailable notice, disabled composer and direct search/shopping links; direct /search still returns 200. No invented unavailable answer. |
| A2-04 | PASS: one grouped shop block, exact offer list/details/seller/back-to-shop, no default raw JSON inspector; browser exercised two query groups and detail/back. |
| A2-05 | PASS: supplied product title/native option labels/seller, UUIDs/price/VND/availability/freshness retained. Real marketplace API regression matches source offers/delivery; missing/invalid metadata stays absent; estimates explicitly separate from totals. |
| A2-06 | PASS: exact native radio tuple only; unavailable offers disabled, no fabricated combinations; browser event exact UUID/quantity2 with zero requests on selection. Empty quantity regression rejects; later commerce remains A3. |
| A2-07 | PASS: transcript/catalog HTML escaping, public projection, no remote/private image URL; self script/connect/img CSP, same-origin JS, local fallback. Synthetic continuation/buyer/image tokens absent from generated DOM. CSRF form value permitted/validated; ownership/provider/retailer credentials absent. |
| A2-08 | PASS: composer Enter, details/selection/back via keyboard; visible focus style; focus restored; no image dialog added. Actual loading and injected-503 error status announced through polite status region. |
| A2-09 | PASS: existing /search/product/shopping/recovery and validators retained; focused browser-session/UCP-client tests plus real API/integration regressions and full suite pass. Executed screenshots/notes committed; QC must independently reproduce. |
| A2-10 | PASS: UI_CONTRACTS corrects stale Apps-absent claims, documents actual independent UCP seam/native metadata/local image policy and A3 boundary; presentation fixture has explicit options/seller/delivery metadata. |

## Commands actually run

- RED focused: `pnpm exec tsx --test tests/shopping-view.test.ts tests/shopping-chat.test.ts tests/ucp-client.test.ts tests/ucp-browser-session.test.ts`: exit1, 8pass/3fail; missing view API/chat/composer/unavailable behavior. .cache/a2/red.log.
- Final same focused command: exit0, **13pass/0fail/0cancelled/0skipped/0todo**, 1,329.997ms. .cache/a2/focused-final.log.
- `pnpm exec tsx --test tests/marketplace.test.ts tests/integration.test.ts`: approved isolated PostgreSQL/socket access, exit0, **19pass/0fail/skips**, 6,521.9802ms. .cache/a2/api.log.
- `pnpm check`: exit0 after final source.
- `pnpm contracts:check`: exit0 after final source; hashes/fixtures/composition/inventory/projections pass.
- Final `pnpm test`: approved isolated PostgreSQL/temp-Git access, exit0, **120pass/0fail/0cancelled/0skipped/0todo**, 75 top-level tests, 11,932.0463ms. .cache/a2/full-final.log.
- Git/staged whitespace checks passed. Source commit: 19 scoped files, 394 additions/11 deletions plus seven PNGs; no package/lock/frozen artifacts modified.
- Fixture typing failures corrected by constructing extended fixture shapes, not assertions hiding incompatible fields.
- Browser RED independently caught empty quantity emitted as0; added native required attribute, reran same browser check GREEN and final focused/full suites.

## Executed browser evidence

Bundled Playwright, installed Microsoft Edge headless, real local HTTPS server forwarding requests into the actual Fastify demoClient; synthetic self-signed test certificate in ignored .cache only. Injected model and schema-valid UCP transport responses, eight read calls, no live provider/merchant/network claim. Browser harness: ignored .cache/a2/browser.ts; local services/browser/journal closed after each run.

Final `pnpm exec tsx .cache/a2/browser.ts`: exit0; actual interactions at viewport widths320/768/1440, height1000. Each new context:
1. Submit product prompt with keyboard Enter; observe loading and returned grouped cards.
2. Open detail with keyboard; choose enabled exact variant, reject empty quantity, enter2.
3. Select with keyboard; capture exact canonical ID/quantity and assert zero network requests.
4. Assert unavailable offer disabled; return with keyboard, assert opener focus restored and no body overflow.

Additional context aborts local artwork request, returns malicious catalog title, verifies placeholder fallback and no script execution. Injected HTTP503 exercises readable polite error status. These browser assertions executed; screenshots are not substituted for interaction checks.

Committed evidence:
- output/playwright/a2-chat-320.png, a2-chat-768.png, a2-chat-1440.png.
- output/playwright/a2-detail-320.png, a2-detail-768.png, a2-detail-1440.png.
- output/playwright/a2-safe-fallback.png.
- output/playwright/a2-browser-notes.json: exact local URL/service scope, selection, overflow/focus/keyboard/loading/fallback/error observations; no cookie/ownership capability/provider/buyer data.

Visual review corrected mobile brand wrapping and composer overlap; final screenshots reflect corrected layout. System fonts follow the explicit spec. All illustrations are labelled synthetic.

## Graph and rulings

Local approved 0.11.0 graph refreshed at source, showmeout-coder exact own root. 3,529nodes/6,205edges, indexed; renderShoppingPage found at shopping-view.ts40–67. Eleven changed code/test/doc/fixture paths coverage-checked, no recorded parse issue. Generation2026-10-14T08:15:09Z. Existing metadata_changed and eight partial parses still require source fallback; seven PNGs plus placeholder deliberately excluded from graph. PNGs inspected with image tooling and browser assertions, no graph completeness claim.

Rulings: reuse existing artwork locally rather than load unapproved remote media; cost is illustration/fallback rather than remote merchant photos. Keep A2 selection local and expose existing direct-shopping link/event; shared cart/buttons remain A3. Windows-native commands/ignored logs retain execution evidence instead of bash bookkeeping helpers; separate QC provides independent review. Static bottom-of-transcript composer avoids obscuring detail controls. No added image dialog, framework or dependency.

Live configured Gemini, real Claude host and deployment not exercised. These are external acceptance/release checks; deterministic/injected browser acceptance is scoped above. Await QC/Jarvis before A3.
