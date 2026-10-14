# A1 coder report — structured prompt and bounded read-only turn

Date: 2026-10-14 (Asia/Bangkok). Status: **ready for independent QC**, not QC acceptance. No A2 started.

## Immutable review range

- Base: `47e77ba3a74f027cdbd09bee0c6807d76e9aee7e`.
- Source: `13f7815d71cd46f7cf09a3d70b10fbb8a78924d0`.
- Final/report SHA: see final answer; report-only child of source.
- Docs packet matches `f42424643abed76783d441eb8c426c32aa4f3622`.
- Prerequisite inspected before product edits: QC final explicitly said **P0 PASS**, reviewed f424246, independent 97 tests/check/contracts/graph; report `1bad4e0707338b7b8577e53da7d525529022c00e`.
- Worktree: C:/Users/Admin/.codex/worktrees/f017/ShowMeOut. Node v22.14.0 / pnpm 11.19.0.

## Changes and caller inventory

- `apps/demo-client/shopping-prompt.ts`: single structured runtime instruction, actually sent by Gemini.
- `apps/demo-client/chat.ts`: typed result with collected validated public UCP evidence; bounded grouped reads, known-ID detail gate, empty-result stop, validated server read-history, private-field filtering and model HTML rejection.
- `apps/demo-client/agent.ts`: existing loop delegates to the same turn; CLI keeps runAgent(prompt, model, catalog), returns exactly answer/calls and requires read evidence. Existing Gemini provider, explicit GEMINI_MODEL, server key, timeout and response cap retained. Content/ModelReply/provider exported for actual consumers/tests.
- `tests/shopping-agent.test.ts`: fifteen deterministic injected-model regressions. `tests/ucp-client.test.ts`: existing injected catalog uses the already-valid independent fixture because the agent now validates this boundary.
- `docs/SHOPPING_AGENT_RESPONSE_GUIDELINES.md`: implemented guarantees versus advisory prose/external MCP instructions.
- Every runAgent caller found: agent.ts CLI and ucp-client.test.ts. No existing web client consumes the new turn yet; A2 integrates it.
- No dependencies, lockfile, migration, frozen UCP artifact, HTTP commerce/ownership interface, provider, frontend or retailer change.

## AC evidence

| AC | Coder evidence / verdict |
|---|---|
| A1-01 | PASS: Role/Evidence/Routing/Responses/Interaction/State/Recovery/Privacy sections; intercepted synthetic Gemini request equals shared instruction. |
| A1-02 | PASS: explicit model missing-config rejection, existing Gemini endpoint/key header and timeout; no browser/key/config default. |
| A1-03 | PASS for controlled read/evidence path: greeting 0 calls; UCP response validation before evidence; grouped independent queries returned in one typed turn result; detail IDs must occur in current or revalidated server read-history. Natural-language routing/fact wording remains instructed model behavior, never canonical commerce state. |
| A1-04 | PASS: 1,000 prompt/200 query chars, up to five grouped queries, six reads, five rounds; invalid tool/args/invented IDs reject before dispatch. Tests exercise sixth permitted/seventh rejected and round-five answer. |
| A1-05 | PASS: empty stops later invocation, including same query; new turn resets. |
| A1-06 | PASS for canonical evidence contract: results built solely from successful validated UCP responses; model card/price extra fields ignored, no cart-state output, HTML answer rejected. Model prose is not a commerce authority or guaranteed semantically accurate. |
| A1-07 | PASS for structural boundaries: only search/detail tools; malicious product instructions cannot dispatch mutation; private catalog/session/key/buyer fields excluded from captured model context; model-forged history cannot mint evidence. No conversation logging added. User-entered free text and public descriptions remain untrusted text, not a mechanism for storing private capabilities. |
| A1-08 | PASS: greeting/read/grouped/empty/invalid/oversized/limits/malicious-text/history/provider tests; old CLI consumer assertions pass with same return contract. |
| A1-09 | PASS: guidelines distinguish deterministic controlled-agent read gates, narrative prompt guidance and advisory external MCP guidance. |
| A1-10 | PASS: explicit hat-empty → cap/synonym rejected with one read; same-reply second invocation blocked; original grouped hat/shirt batch finishes both; new user turn can search again. |

## Verification actually executed

- Initial RED: `pnpm exec tsx --test tests/shopping-agent.test.ts tests/ucp-client.test.ts`: exit 1 because new chat API did not exist; 6 old tests passed/1 new-file failure. Log .cache/a1/red.log. This proves missing API, not individually observed assertion failures for every new branch.
- Revalidated-history regression RED after initial implementation: same focused command, 20 pass/1 fail (unknown_agent_product for prior server read). Implemented safe revalidation; same command GREEN.
- Final focused command: **21 passed, 0 failed/cancelled/skipped/todo**, exit 0, 1,876.14 ms (.cache/a1/focused.log).
- `pnpm check`: exit 0 after final source change.
- `pnpm contracts:check`: exit 0; locked hashes/fixtures/discount/REST inventory/projections passed.
- Final `pnpm test`: approved local PostgreSQL/temp-Git access as in P0, **112 passed, 0 failed/cancelled/skipped/todo**, 67 top-level tests, exit 0, 11,493.8386 ms (.cache/a1/full-final.log).
- `git diff --check` and staged diff check: exit 0. Source commit contains only six scoped files.
- Own source/diff review completed; independent QC is pending. No direct child cross-thread send attempted.

Test fixture correction: a wrong-linkage case initially supplied zero variants, so the pinned validator correctly rejected it before linkage. Retaining valid variants isolates the intended wrong-product test.

## Tool gate / graph

Absolute verified 0.11.0 local binary and existing registration retained from P0. At source SHA:
- Full `cli index_repository --repo-path C:/Users/Admin/.codex/worktrees/f017/ShowMeOut --name showmeout-coder --mode full`: exit 0, 3,447 nodes / 6,001 edges, status indexed.
- `cli search_graph --project showmeout-coder --name-pattern runShoppingTurn --format json`: exit 0; apps/demo-client/chat.ts lines 25–108, incoming 2/outgoing 15.
- `cli check_index_coverage --args-file .../.cache/a1/coverage-args.json`: exit 0, all six changed source/test/doc paths no_recorded_issue.
- Index generation 2026-10-14T03:24:28Z (10:24:28 Bangkok). Tool still reports metadata_changed immediately after indexing; source reads/test evidence are the fallback, no completeness claim.
- Existing eight SQL/history partial parses and deliberately excluded placeholder SVG remain unchanged. No graph-based absence-of-callers inference.

## Rulings and limits

- Followed the dispatched A1 task and independent QC workflow; used Windows-native commands and .cache/a1 progress/logs instead of bash skill bookkeeping helpers. Cost: helper automation is replaced by explicit base/test/ruling evidence. No extra agents/worktrees or automatic A2 progression.
- The new turn replaces rather than duplicates the old CLI loop. Optional requireRead is used only by the compatibility CLI wrapper; general chat can have zero tools.
- Prior detail evidence is accepted only from revalidated server user-role tool-response history; model-authored responses are dropped. Caller must keep history server-owned. A2 must wire this boundary and A3 must hydrate actual owned commerce state.
- Model prose remains advisory; canonical commercial facts/actions derive only from validated results/backend state. Live answer quality and semantic compliance require separate provider acceptance. This report does not claim a complete natural-language hallucination/PII classifier.
- Spec mentions read traces, but A1's prescribed AgentTurnResult contains response evidence only; existing CLI transport trace logging is preserved. Later UI/transport integration must retain any required trace observability without exposing credentials.

No configured Gemini network smoke, real browser/Claude acceptance or deployment performed. A1 has no browser rows. No new payment/auth provider, commerce mutation or ownership/CSRF/RLS/idempotency/recovery change. Await QC and Jarvis dispatch before A2.
