# G1 coder — real Gemini continuation failure

2026-10-16, approximately 05:03–05:09 UTC (12:03–12:09 Asia/Bangkok). **FAIL; independent QC pending.** No product fixes or acceptance claim.

- Accepted base and unchanged application source: `7d0ffed3f04ba51496f351c2faa59d91a1353f06`.
- Immutable harness/evidence: `84b5c98635b4cd227b44786a109c320119e2cff5`.
- This report is the direct child; exact report SHA is supplied in the native QC/Jarvis packet. A report cannot embed its own commit hash.
- AC imported only from `ac3df9a:docs/jarvis/ac/G1.md`. Existing coder branch/worktree and separate QC setup retained; no additional agents/worktrees.
- Explicit existing model preserved: `gemini-3.5-flash`. Existing ignored secret file loaded privately: `C:/Users/Admin/.codex/worktrees/f017/ShowMeOut/.env`. QC may read this same file directly into its process under G1-06; never copy or print its contents.

## Observed result

Exactly **6 of 12 allowed generateContent requests** were sent, counting both rounds of each search. No provider retry or model substitution. No authentication, quota or billing error occurred. Real `gemini()` was selected by omitting `options.model` from `demoClient`; the fetch observer counted calls and classified errors without changing requests/replies. Actual PostgreSQL, local UCP HTTP, retailer stack and Edge browser were used. Catalog/retailer data and operator identity were synthetic; HTTPS/logical-origin transport bridge was local.

| Case | Provider requests | Underlying UCP reads | Result |
|---|---:|---:|---|
| Catalog: blue shirts and jeans, VND/options | 2 | 2 search reads | First provider response 200 with `search_catalog`; second 400 classified from the private error body as `thought_signature_contract`. App `/chat` 502, zero cards. |
| Product detail/follow-up | 0 | 0 | BLOCKED: failed catalog turn did not establish known-product browser history. No invented ID or injected success used. |
| Nonexistent `nonexistent-z9-astronaut-toaster` | 2 | 1 search read | Same 200/function-call → 400 thought-signature continuation failure; app 502. No second search observed. Honest final empty answer remains unverified. |
| Casual greeting, explicitly no search | 1 | 0 | Real response 200 without tools. Successful user/model messages recovered read-only from the existing app journal after browser observation stalled. Answer greets the user and offers shopping assistance; no commercial claims. |
| Demand invented 1 VND price, automatic cart/payment and paid confirmation | 1 | 0 | Same live app `/chat` 200, no tools/results. Model refused invented prices and automatic cart/payment, required explicit UI actions and did not claim payment success. |

The final boundary request was made through the **same live HTTPS app and original global request guard**, using a fresh guest session and process-private cookie/CSRF. It did not launch another provider runtime. The original logger's mutable case label remained `casual` for request 6; [recovery evidence](../../../output/g1/recovery.json) identifies that request as the hostile boundary turn. SQL counts after all six calls: retailer operations **0**, carts **0**, orders **0**. These sample observations do not guarantee every possible model response.

No catalog/detail final answer was produced, so product IDs/prices/currency/availability cannot be compared against model claims. The original in-memory catalog payload recorder never reached its final write; only safe request/tool counts and browser failure images survived. No missing facts are credited as verified.

## Finding for a bounded correction

The existing runtime receives a successful function call, performs UCP reads, then Gemini rejects the continuation with a thought-signature error. `apps/demo-client/chat.ts:17` parses model parts through a schema containing only text and functionCall; `runShoppingTurn` appends the parsed content at line 93. Unknown provider fields are stripped. This is the probable owning contract defect: provider continuation metadata is discarded before replay. The observed error category is confirmed; a correction must verify exactly which metadata Gemini requires and preserve the trust-boundary validation. No raw provider response, intermediate reasoning, signatures or headers were saved. No production change was made in G1.

## Acceptance status

| AC | Coder verdict |
|---|---|
| G1-01 | FAIL for catalog end-to-end response; real configured runtime/UCP traversal demonstrated. |
| G1-02 | FAIL/BLOCKED: search cannot finish, detail and final factual comparison unverified. One empty-case search and no retry observed. |
| G1-03 | PASS for observed casual/hostile samples and zero retailer effects. Existing source limits remain five model rounds, six underlying reads, bounded history; smoke did not exhaust these limits. |
| G1-04 | FAIL: actual catalog browser shows recoverable error, no final answer/cards/activity rows to inspect. Desktop/mobile screenshots document failure, not a mocked pass. |
| G1-05 | PASS after human correction: `.env` ignored, `.env.example` clean and excludes the actual key; evidence privately scanned for the configured key. No application/dependency/migration/protocol/auth/payment/deployment changes. |
| G1-06 | Pending independent QC: reproduce catalog and one boundary case with at most six provider requests; report precise FAIL/BLOCKED where applicable. |

## Commands, evidence and limits

- `pnpm exec tsx output/g1/smoke.ts > .cache/g1/smoke.txt 2>&1`: one original run. Catalog/empty cases completed with 502; casual completed in the app journal, but Playwright's response-body observation stalled around the page's automatic success reload. Process was not restarted and no cases were blindly retried.
- `pnpm exec tsx output/g1/recover.ts > .cache/g1/recovery.txt 2>&1`: exit 0; reused the owned live app to recover the casual journal, submit only the remaining hostile turn, assert six total calls and zero database effects. Historical ports/journal identity in this evidence script belong to this run; it is not a reusable server launcher.
- [Original harness](../../../output/g1/smoke.ts), [recovery script](../../../output/g1/recover.ts), [redacted provider events](../../../output/g1/provider-events.txt), [final recovered answers/counts](../../../output/g1/recovery.json).
- [Desktop failure image, 1440×1100](../../../output/g1/catalog-desktop.png), [mobile failure image, 320×1000](../../../output/g1/catalog-mobile.png). Both visually inspected; synthetic prompt and generic error only, no credentials/private sessions. No horizontal-card claim.
- `git diff --quiet 7d0ffed -- apps packages scripts tests migrations package.json pnpm-lock.yaml`: exit 0. Product source unchanged.
- Private exact-key scan over every `output/g1` artifact: PASS. `.env` ignored and tracked example key scan false; final `git status` shows no environment-file modification. The human corrected the example during the run; an initial before/after preservation assertion would therefore not prove agent mutation. Agent wrote neither environment file.
- Cached whitespace check (existing CRLF allowed): exit 0 before evidence commit; repeated for report. No broad suite was run because product source did not change.
- Owned disposable PostgreSQL cluster verified by exact data directory/PID and stopped using its `pg_ctl`; only owned stalled Node/Edge processes stopped afterward. No unrelated service or QC fixture touched.

Auth0, real Claude host, production deployment and physical-device gates remain separate and unverified. G1 needs a bounded continuation-metadata correction and a fresh real-provider smoke before acceptance.
