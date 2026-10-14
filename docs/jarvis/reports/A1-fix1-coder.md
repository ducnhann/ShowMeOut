# A1-fix1 coder — continuation privacy and grouped history

2026-10-14, Asia/Bangkok. Ready for independent QC; no A2.

- Base: `7eded4324679be6583067245f8530213bede9f59`.
- Source: `8ddbd2a42223b667bae2405472f89e1977c00363`.
- Final/report SHA: report-only child, supplied in final/message.
- Review input: `98247b104699470498d3a4de25b08abfc8fd091b:docs/jarvis/reports/A1-qc.md`; read via git show, not merged.
- Node v22.14.0 / pnpm 11.19.0; existing dedicated managed worktree.
- Existing runShoppingTurn callers checked: runAgent compatibility wrapper and shopping-agent tests. No frontend/provider/config/dependency/commerce interface changed.

## Corrections

QC-A1-01 (P1) reproduced: recursive public-data filter missed actual `continue_url` and `continueUrl` keys. Added both spellings to the existing recursive exclusion pattern. Current returned evidence, next model input and revalidated server history now exclude the entire URL. Tests include top-level, nested metadata and nested arrays with synthetic tokens. Removing the whole private continuation field avoids retaining a capability in the read-only evidence channel; no broad text/PII classifier added.

QC-A1-02 (P2) reproduced: original reads accepted each response up to 262,144 characters but history checked the sum of a grouped array against that one-response cap. A shared validatedRead now checks each response consistently before public projection/schema/status validation. History batches contain 1–5 search responses (1 detail response); at most 6 responses per retained message, 240 across the last 40 messages. Thus raw retained response JSON content is bounded by 240 × 262,144 = 62,914,560 characters, plus bounded structural framing; current turn still admits at most 6 reads. Per-message cap also rejects impossible oversized server-response groups early. These are maxima, not allocation targets.

Two valid responses with 145,000-character descriptions now round-trip through captured server history into a known detail read. Oversized individual replay response, six-entry search history group and excess per-message/aggregate envelope reject before the model runs. Existing five-query/six-read/five-round and last-40-message limits remain. All caller signatures, CLI answer/calls result and explicit Gemini model requirement stay unchanged.

Changed files: apps/demo-client/chat.ts, tests/shopping-agent.test.ts, docs/SHOPPING_AGENT_RESPONSE_GUIDELINES.md. Guidelines now state the actual response/history limits and continuation exclusion.

## Acceptance and reproduced regressions

| Requirement | Evidence / coder verdict |
|---|---|
| A1-03 / QC-A1-02 | PASS: accepted two-query large-response turn replayed into known detail; same per-response admission helper for current/history; finite groups/messages/aggregate. |
| A1-07 / QC-A1-01 | PASS: both URL spellings recursively absent from current results, captured model context and revalidated history, including nested arrays; synthetic tokens only. |
| Oversize/group rejection | PASS: each oversized response rejects ucp_response_too_large; group count rejects agent_history_group_limit; excess retained envelope rejects agent_history_limit before model use. Current oversized-result regression retained. |
| Existing A1 constraints/CLI | PASS in focused/full regression; old 21 tests still pass alongside three new boundary tests. No A2 or product scope extension. |

## Actual execution evidence

- RED: `pnpm exec tsx --test tests/shopping-agent.test.ts tests/ucp-client.test.ts` exit 1, **21 passed / 3 failed**. Failures independently reproduced continuation leakage, valid grouped-history size rejection and missing group admission. Ignored log .cache/a1-fix1/red.log.
- Final GREEN, same focused command: exit 0, **24 passed, 0 failed/cancelled/skipped/todo**, 3,164.5025 ms. Ignored log .cache/a1-fix1/focused-final.log.
- `pnpm check`: exit 0 after final source.
- `pnpm contracts:check`: exit 0 after final source; hashes/fixtures/discount/REST inventory/projections pass.
- `pnpm test`: full suite run once after final fixes with established approved local PostgreSQL/temp-Git access; exit 0, **115 passed, 0 failed/cancelled/skipped/todo**, 70 top-level tests, 11,416.0444 ms. Ignored log .cache/a1-fix1/full.log.
- Git/staged whitespace checks passed; source commit has exactly three scoped files, 55 additions/9 deletions. Own diff/source review done; independent QC pending.

## Local graph

Approved local codebase-memory 0.11.0 refreshed at source commit, project showmeout-coder and exact own root. Full index exit 0: 3,459 nodes / 6,017 edges; known-symbol query finds runShoppingTurn at chat.ts:32–117. All three changed paths coverage-checked, no recorded parse issue. Generation 2026-10-14T04:24:41Z (11:24:41 Bangkok). metadata_changed still appears immediately after index; direct source/diff and tests remain authoritative. Existing eight partial parses/ignored SVG unchanged.

No configured-provider, browser/Claude or deployment check run; none is required for this bounded correction. Canonical facts remain validated evidence; narrative model accuracy and general PII classification are not newly guaranteed. Await immutable QC verdict and Jarvis dispatch.
