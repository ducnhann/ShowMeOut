# G1-fix1 — private Gemini continuation metadata

Base: coder final `2d7df903d65074c4e45a08f463bd9cb33a72b585`, application equal accepted UI2 `7d0ffed3f04ba51496f351c2faa59d91a1353f06`. QC FAIL `6476836b0343c038e96c869287801fa4514ed193`, P1 G1-F1: chat.ts contentSchema strips thoughtSignature before private replay. QC independently observed signed response then unsigned continuation, provider400 and app502 after successful UCP reads.

Existing coder, gpt-6.1-sol / medium, one GOAL: fix, verify, commit and report for independent QC. Both worktrees retained. No deployment, billing/account changes, model substitution or new dependency/provider. Official contract checked 2026-10-16: https://ai.google.dev/gemini-api/docs/generate-content/thought-signatures.

## Plan

1. Trace parser/replay, shared Content/ModelReply types, all callers, history reconstruction, answer projection, HTTP/journal/UI boundaries. Use existing Codebase Memory and exact source. Extend owning validation; do not pass arbitrary raw provider objects through.
2. Preserve required opaque thoughtSignature bytes on original private model parts in original order across continuation steps. Validate types and bounds consistently with existing total reply/part limits. Handle provider thought markers so private thought text cannot become shopper answers. Keep unsigned-compatible responses and parallel first-part-only signatures; never fabricate, decode, merge or move signatures. No persistent provider transcript/schema expansion.
3. Focused failing regression first: signed search/detail sequential replay, parallel signature association/order, malformed metadata safely rejected before external read. Prove signatures/hidden thought text absent from public result, HTTP response, journal and UI. Preserve tool/argument/known-ID validation, read/round/history bounds, empty-search stop and read-only authority. Reuse tests/helpers.
4. Run focused shopping-agent/chat/view tests, typecheck, contracts, diff check. Repair/reuse G1 harness only as needed for reliable success/navigation observation; do not change product to accommodate harness.
5. Fresh configured gemini-3.5-flash + actual local synthetic UCP/DB/browser: successful catalog, detail follow-up from returned known ID, nonexistent-product search. Maximum12 generateContent calls total including rounds/retries, stop auth/quota/billing errors, no blind retries/injected model. Compare claims to actual facts. Capture desktop/mobile final catalog. Expect zero commerce effects. Earlier casual/hostile evidence may carry with exact SHA/unchanged-source justification, never represented as rerun.
6. Commit redacted docs/jarvis/reports/G1-fix1-coder.md and evidence: exact base/source/final SHAs, tests/case/request counts/model/images/limits. No raw response/signature/thought text/key/header/session data saved. Send actual packet directly to existing QC and Jarvis. No receipt messages.

## Acceptance

- G1F1-01: Validated byte-exact private signature replay across sequential/parallel steps. Regression fails original source, passes correction; unsigned responses supported.
- G1F1-02: No metadata/hidden-thought disclosure or persistence. Malformed fields fail safely. Tool/argument/known-ID/read/round/history/empty-result and commerce security invariants preserved and tested.
- G1F1-03: Fresh real catalog/detail complete without signature400/app502; IDs/prices/currency/options match returned facts. Empty search finishes honestly without repeated search. Unsupported claims are findings.
- G1F1-04: Reviewed actual desktop/mobile screenshots show final answer/cards, collapsed activity and horizontal layout. Exact source/model/synthetic fixture documented; zero retailer operations/carts/orders.
- G1F1-05: Focused tests/check/contracts/diff pass; minimal necessary source/types/tests/evidence/docs only. Secret scans pass; key/model/config preserved. Broader tests only if scope justifies them; Auth0/Claude/deployment gates separate.
- G1F1-06: Independent QC checks immutable source/regression/privacy and reruns catalog/detail/empty (maximum8 generateContent calls total). Original authorized ignored key loaded directly into process, never copied; no injection/blind retry. Own reviewed desktop/mobile success screenshots. Commit docs/jarvis/reports/G1-fix1-qc.md and send verdict to Jarvis with exact SHAs/per-AC results/history attribution. Unfinished capped/external cases stay unverified.
