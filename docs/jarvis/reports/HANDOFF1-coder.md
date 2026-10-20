# HANDOFF1 coder — chat and retailer portal follow-ups

2026-10-18. Coder verification and independent QC recorded below. No push, merge or deployment. `HANDOFF.md` and `DELIVERY.md` are not edited; the next assignment belongs to Jarvis.

- Base: `4e48285` on branch `handoff1-followups`. Work: `76d6352` through `311c289` (`git log 4e48285..HEAD`).
- Scope: the six follow-ups in `HANDOFF.md`, acceptance in `docs/jarvis/ac/HANDOFF1.md`. Payments and new auth providers untouched.
- Method: read-only mapping subagents, two implementer subagents on disjoint files (portal; chat), one item at a time, per-item commits, then a QC subagent that implemented nothing.

## Per-criterion verdicts (independent QC)

| # | Criterion | Verdict | Evidence |
|---|---|---|---|
| 1 | Compact catalog replies | PARTIAL PASS | Prompt-only change (`shopping-prompt.ts` Search line, `76d6352`). Test asserts the instruction text only. One live Gemini sample (10 synthetic products): 248 chars, 3 lines, no list (`output/handoff1/item1/`). Not shown: stability, ~50-product batches, other models. No server-side guard. |
| 2 | Bounded chat | PASS | `57038d8`: `100dvh` shell, `#chat-scroll` region, composer outside it. Desktop 1280x800 and mobile 390x844 captured, document does not scroll (`output/handoff1/item2/`). Horizontal rail scrolling not shown in the browser (one card per query in fixture); rail CSS unchanged. |
| 3 | Overview `portal_request_failed` | PASS (already fixed) | Root cause: `safeTarget` rejected any URL with a query, Overview calls `/admin/sales?days=N`; fixed by `e520576` before this branch. Probe of old vs current transport in `output/handoff1/item3/`. Only `tests/ucp-remote.test.ts` would fail on the old code; the portal navigation test uses a stubbed transport and would not. Timeout/DNS/TLS path to a real HTTPS middleware not exercised. |
| 4 | Catalog connection position/focus | PASS on intent, literal wording not met | `f7acb35`: section ids, redirect to `/catalog#preview|approval|import`, focus on target; failures re-render the full Catalog page with a focused `role="alert"`. No script, CSP unchanged. The previous scrollTop is NOT restored; the operator lands on the updated section. Edge only. Failed Channels/Checkout saves still use the old error card. Evidence: `output/handoff1/item4/` (1000x420, 1280x800, 390x844). |
| 5 | Review preview cap | PASS | `15757c1`: display only, 20 rows plus "Showing first 20 of N previewed rows…"; counts, approval gating and import contents use all stored rows. Visible at both sizes. |
| 6 | Saved chats and onboarding | PASS | `f2049dd`, `92cacf2`: `conversations` table + `conversation_id` with upgrade path for old journals, sidebar, welcome card, caps 40 messages/conversation and 20 conversations/owner, owner-scoped 404, CSRF POST, 24h expiry sweep covers the new table, backups exclude chat data, reopen makes no commerce calls. QC defect (cart summaries landing in the newest conversation, model-first history) fixed in `92cacf2` with a red/green test. Item 6 screenshots are renders of fixture data, not a live-server flow. |
| 7 | Evidence | PASS | `pnpm check`, `pnpm contracts:check`, `git diff --check master...` exit 0. Full `pnpm test`: 212/212 pass (an earlier run had 2 `pg_ctl` shutdown timeouts while a screenshot job ran in parallel; both files pass alone and the clean rerun is 212/212). |

## Behaviour changes to know about

- Cart and checkout summaries are no longer appended to the chat transcript; they show in the cart panel and status line (`shopping_state.summary`).
- History sent to the model starts at the first user turn of the selected conversation only.
- Caps: 40 messages per conversation, 20 conversations per guest; the oldest conversation is dropped at the cap.
- `/chat` responses gain `conversationId`.

## Open decisions

1. Item 4: accept anchor behaviour, or authorise a script/CSP change to restore the literal scroll position.
2. Item 1: optionally run a larger live smoke (5-query batch, ~50 products) to decide whether a server-side guard is needed.
3. Item 3: real HTTPS/DNS/timeout path remains an external check.

Evidence index: `output/handoff1/item1` … `item6`.
