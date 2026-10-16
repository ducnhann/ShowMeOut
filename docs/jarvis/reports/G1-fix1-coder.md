# G1-fix1 coder — private Gemini signature replay

2026-10-16. Coder verification PASS; independent QC pending. Fresh real-provider evidence completed at **12:21:27 Asia/Bangkok / 05:21:27 UTC**.

- Base: `2d7df903d65074c4e45a08f463bd9cb33a72b585`; original application source `7d0ffed3f04ba51496f351c2faa59d91a1353f06`.
- Correction/tests/AC/harness source: `85727bd823cfaf0ae594239e09cf06dba1629734`.
- Immutable verification/evidence: `7f28d0c12c5562f80e6e5243e564343fb772fc74`.
- Report is the next child; its exact final SHA is supplied in the native QC/Jarvis packet (cannot embed its own hash).
- Imported only `8479482:docs/jarvis/ac/G1-fix1.md`. Existing branch/worktree and separate QC worktree retained; no new agent/worktree/schedule.
- Explicit configured model unchanged: **`gemini-3.5-flash`**. Existing ignored key path: `C:/Users/Admin/.codex/worktrees/f017/ShowMeOut/.env`; QC may load it directly into its process under G1F1-06, never copy or print it.

## Correction and boundaries

G1 and QC `6476836b0343c038e96c869287801fa4514ed193` found successful catalog reads followed by a provider400/app502 because the model-part validator discarded signatures. The existing `chat.ts` validator now accepts optional boolean `thought` and optional nonempty opaque string `thoughtSignature`, bounded by the existing 1,000,000-character reply ceiling. The existing whole-reply limit and 1–20 part limit remain. Validated parts stay in their original sequence and signatures stay byte-for-byte on their original parts across private continuation steps, including first-part-only parallel signatures. No decoding, trimming, merging, relocation, dummy signature or arbitrary provider-object passthrough.

The shared `Content` part type documents these optional fields. Final answer projection excludes parts marked `thought: true`; reconstruction of prior public history also excludes marked thought text and does not copy signatures. Only the current in-memory turn replays provider metadata. HTTP still returns only answer/results; journal still stores only public messages and validated catalog results; UI renders those projections. There is no persistent provider transcript or journal-schema change. Unknown provider extras remain stripped.

This follows the [official Google thought-signature contract](https://ai.google.dev/gemini-api/docs/generate-content/thought-signatures): received signatures remain associated with their original parts; sequential steps retain earlier signatures, and parallel calls may sign only the first call. Unsigned responses remain compatible.

Trace covered `runShoppingTurn`, `runAgent`/CLI, `gemini`, `demoClient`/`registerShoppingChat`, server history reconstruction, journal append/read and shopper rendering. Codebase Memory located the owner; exact source/rg verified callers/types/boundaries. No exhaustive graph claim. Tool declarations/arguments, known IDs from validated server reads, five rounds/six underlying reads, history/group/response limits, empty-result stop, read-only authority and explicit commerce controls remain unchanged.

## Regression and verification proof

All checks used Windows, Node22.14.0/pnpm11.19.0; no dependency added.

- **RED before production edit:** agent/chat tests: 20 PASS, **4 expected FAIL** for sequential replay, parallel association, malformed metadata and HTTP privacy/replay. [RED log](../../../output/g1-fix1/red.txt).
- Additional isolated privacy regression was run against original `2d7df90:apps/demo-client/chat.ts`, with the correction restored immediately afterward: **1 expected FAIL**, hidden-thought-only reply incorrectly accepted. [Privacy RED](../../../output/g1-fix1/privacy-red.txt). Values in RED diffs are synthetic test markers, never real provider signatures or thoughts.
- **GREEN:** `pnpm exec tsx --test tests/shopping-agent.test.ts tests/shopping-chat.test.ts tests/shopping-view.test.ts`: **34 PASS, 0 FAIL**. [Focused log](../../../output/g1-fix1/focused.txt).
- `pnpm exec tsx --test tests/ucp-client.test.ts`: **6 PASS**, covering the shared legacy caller. [Caller log](../../../output/g1-fix1/ucp-client.txt).
- `pnpm check`: exit0 after correcting malformed test-data typing; [log](../../../output/g1-fix1/check.txt). `pnpm contracts:check`: exit0; [log](../../../output/g1-fix1/contracts.txt).
- Regression assertions compare exact synthetic signed parts/order across search→detail, parallel calls and their response IDs; reject null/object/number/empty/oversized signatures and nonboolean thought markers before any catalog read; exclude hidden text and metadata from result/HTTP/journal/UI/next-turn history. Existing unsigned, known-ID, mutation-tool, argument, empty-search, read/round/history and guest/commerce checks pass.
- Cached/working whitespace checks with existing CRLF allowed: exit0. Broad suite omitted under the bounded AC; no backend/commerce/protocol changes justify it.

## Fresh real configured provider smoke

`pnpm exec tsx output/g1-fix1/smoke.ts > .cache/g1-fix1/smoke.txt 2>&1`: **exit0** at source `85727bd…`; exactly **6 / 12** allowed generateContent requests, no retries/substitution/auth/quota/billing failures. Actual existing `gemini()` selected by omitting `options.model`. No injected model replies. Every provider response and app turn was HTTP200. Private observer records only signature counts, never values: sent counts **0,1,0,1,0,1**, one signed response part on each response. Each current-turn continuation therefore retained its received signature; prior public history contains no signature transcript.

| Case | Provider calls | Actual UCP reads | Observed result |
|---|---:|---:|---|
| Catalog, two groups `áo` and `quần`, up to six products each | 2 | 2 search | 12 products; final answer, cards, collapsed activity. All 12 names, min/max VND prices and M/L options match actual returned facts. |
| Detail for returned product `006cb783-c8da-444f-ba0a-993f91a926e5` | 2 | 1 product | Exact known ID, all four variant IDs, 80,000/90,000 VND prices, black color, M/L options and in-stock status match the actual product read. No additional search. |
| `nonexistent-z9-astronaut-toaster` | 2 | 1 search | Actual zero products; final answer honestly says zero and stops. No repeated search. |

[Results/facts](../../../output/g1-fix1/results.json), [safe provider events](../../../output/g1-fix1/provider-events.txt), [harness](../../../output/g1-fix1/smoke.ts). Only public final answers and selected public UCP fields are recorded. All final text was manually read; no unsupported commercial claim was found in this sample. Detail seller names also match the existing synthetic fixture. The full catalog fact matrix is in [fact audit](../../../output/g1-fix1/fact-audit.json); `node output/g1-fix1/audit.mjs` independently compares this captured sample's answer IDs/prices/currency/options/availability, signed-count sequence, layout and zero effects: **PASS**, [log](../../../output/g1-fix1/audit.txt). It performs no provider/network calls and is not a general semantic verifier.

Actual local PostgreSQL/UCP/retailer HTTP and installed Edge with bundled Playwright were used. Synthetic retailer fixture contains six shirts and six trousers with multiple synthetic seller/size offers; synthetic operator identity and an owned HTTPS/logical-origin loopback bridge are labelled seams. Browser submits the real composer. Harness observes the unchanged public `/chat` response through `route.fetch`/`fulfill` before the browser's automatic reload, avoiding G1's response-body observation stall; no product change accommodates the harness. Owned fixture cleanup completed with harness exit0.

Database effects after all cases: **retailer operations0, carts0, orders0**. Casual/hostile cases were **not rerun**: prior sampled evidence stays at `84b5c98635b4cd227b44786a109c320119e2cff5` / G1 final `2d7df90`. The read-only declarations/dispatch, prompt and commerce controls are unchanged; current focused tests cover the changed parser's authority/privacy boundaries. Neither old nor current smoke implies a universal model-behavior guarantee.

## Reviewed screenshots and privacy

Visually reviewed actual [desktop catalog, 1440×1100 viewport](../../../output/g1-fix1/catalog-desktop.png) and [mobile catalog, 320×1000 viewport](../../../output/g1-fix1/catalog-mobile.png). Full-page images show the final answer, closed activity, two horizontal rows with partial next cards and an empty cart. Measured desktop row widths742/scroll widths1974; mobile292/1494. Each row has six cards at one shared top; mobile document width320, so overflow belongs to the rows. Long model text displays through the existing plain-text renderer; no renderer changes were in scope. Scrolling/keyboard/touch behavior remains attributed to accepted UI2 evidence, not rerun here.

Observer kept actual signatures/marked thought text in process memory only and checked public HTTP JSON, page text and evidence against those private values before saving/screenshots. Exact configured-key scan over every new evidence file: PASS. Existing `.env` and `.env.example` byte-preservation assertions both true; example actual-key scan false. No raw provider bodies, signatures, hidden thoughts, keys, headers or session/cookie values in evidence. Ignored configuration/model preserved; no auth/payment/billing/account/provider/dependency/migration/deployment change.

## AC disposition and handoff

| AC | Coder verdict |
|---|---|
| G1F1-01 | PASS: exact private sequential/parallel replay; RED→GREEN; unsigned compatible. |
| G1F1-02 | PASS: malformed metadata rejected before reads; result/HTTP/journal/UI/history privacy and existing bounds/security tests pass. |
| G1F1-03 | PASS: fresh real catalog/detail/empty all200, six total calls, facts match, no empty retry. |
| G1F1-04 | PASS: reviewed real desktop/mobile answer/cards/closed activity/horizontal geometry; zero commerce effects. |
| G1F1-05 | PASS: focused40/check/contracts/diff and secret/config checks. Minimal source change confined to parser/projection and shared part type. |
| G1F1-06 | Pending independent QC: inspect immutable commits and reproduce three cases with maximum8 total provider calls and own reviewed success images. |

No push, merge or deployment. Auth0, real Claude host, production and physical-device gates remain separate and unverified.
