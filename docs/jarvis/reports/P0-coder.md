# P0 coder readiness report

Date: 2026-10-14 (Asia/Bangkok). Verdict: **BLOCKED for full P0 acceptance; coder runtime and local graph checks PASS.** Jarvis must supply the committed docs packet and QC must verify its own worktree. No A1/product changes.

## Revision and scope

- Product base: `3a5b71ac97168d2ac1a5e3c505fe39062db4bf74`.
- Reviewed/tested coder SHA: `819d07c90ff4921006ad55f55c8ca97c181f6392`; only the preflight report differs from product base.
- P0 implementation SHA: none (setup only); report commit is supplied in the final answer.
- Worktree: `C:/Users/Admin/.codex/worktrees/f017/ShowMeOut`, managed detached checkout, clean before setup and after verification.
- Node `v22.14.0`, pnpm `11.19.0`, Windows PowerShell.
- Read P0 AC, WORKFLOW and CODEBASE_MEMORY_SETUP from the primary checkout. At inspection its HEAD was still product base; `docs/jarvis/` and `docs/superpowers/` were untracked. No docs commit was supplied, so none was imported or invented.
- Package manifest, frozen lock and workspace build policy remain unchanged. No secrets read, external service configured, scheduled task, extra worktree, subagent, deployment or product edit.

## Acceptance mapping

| AC | Verdict | Evidence |
|---|---|---|
| P0-01 | BLOCKED | Coder clean at supplied product base plus its committed preflight report. Managed worktree inventory verified. Primary docs were uncommitted; no supplied docs SHA. QC's own clean-checkout readiness must be independently reviewed. |
| P0-02 | PASS (coder) | Exact runtime versions; frozen installation exit 0, 159 packages reused, no downloads/upgrades/lock changes. |
| P0-03 | PASS | `pnpm check` exit 0; `pnpm contracts:check` exit 0; permitted `pnpm test` exit 0: 97 tests passed, 0 failed/cancelled/skipped/todo, 52 top-level tests, 11,382.9419 ms. |
| P0-04 | PASS with coverage limits | Absolute binary 0.11.0; enabled stdio registration; own local project/root verified; full index 3,309 nodes/5,796 edges; runAgent found; explicit coverage check and source fallback below. |
| P0-05 | PASS | Setup doc records Jarvis SDK stdio initialize/tools-list/search smoke (17 tools). This session exposes no codebase-memory tools; own absolute CLI index/search/status/coverage calls actually succeeded. No hot-load claim. |
| P0-06 | PASS | Explicit P0 goal created without token budget. |
| P0-07 | PASS | Restricted-shell failures classified and permitted rerun passed without code fixes. No baseline product failure observed on successful run. |

## Exact commands and observed results

Each package command was executed separately, in the coder worktree:

1. `pnpm install --frozen-lockfile`: restricted exit 1, pnpm store SQLite unable to open database. Narrow store/registry escalation approved; same command exit 0 in 1.6 seconds, 159 reused packages installed.
2. `pnpm check`: exit 0, TypeScript no-emit.
3. `pnpm contracts:check`: exit 0; UCP hashes, hosted-checkout fixtures, discount composition, REST inventory and locked mutation projections passed. Output explicitly distinguishes behavioral/live browser acceptance.
4. `pnpm test`: restricted exit 1, 43 pass/9 fail/52 tests, 9,235.2366 ms; local PostgreSQL connections failed EACCES and temporary Git config creation failed permission checks. Narrow local sockets/temp-Git escalation approved; identical command exit 0, **97 pass/0 fail/0 skipped**, 11,382.9419 ms. Difference in total includes nested tests that could not start in the failed run.
5. `git diff --exit-code -- package.json pnpm-lock.yaml pnpm-workspace.yaml`: exit 0; no dependency/config drift.

No assertion failures remain after the permitted rerun. SQLite experimental warnings are emitted by the existing Node runtime.

## Local graph evidence

Binary: `C:/Users/Admin/Documents/ChatGPT/ShowMeOut/.cache/tools/codebase-memory-mcp/codebase-memory-mcp.exe`.

- `--version`: `codebase-memory-mcp 0.11.0`.
- `codex mcp get codebase-memory-mcp`: enabled, stdio, same absolute binary. Restricted Codex temp-alias cleanup warnings did not prevent registration read.
- Archive SHA-256 recomputed and matched setup/release checksums: `6eb6beaf261b19e419766e78baf93cbc3cf1c6338cff8fb7c0234859f96d1685`.
- `cli index_repository --repo-path C:/Users/Admin/.codex/worktrees/f017/ShowMeOut --name showmeout-coder --mode full`: exit 0 after approved escalation; status indexed, expected/actual nodes 3,309 and edges 5,796.
- `cli search_graph --project showmeout-coder --name-pattern runAgent --format json`: exit 0; one Function at `apps/demo-client/agent.ts:16-44`, incoming degree 2/outgoing 8.
- `cli index_status --project showmeout-coder --diagnostics full --format json`: exit 0, ready, exact own root; generation/index time `2026-10-14T02:42:34Z` (09:42:34 Bangkok).
- `cli check_index_coverage --args-file C:/Users/Admin/.codex/worktrees/f017/ShowMeOut/.cache/p0/coverage-args.json`: exit 0; checked preflight report, agent/main/client commerce, UCP/catalog/adapter/hosted source, catalog SQL and placeholder SVG.
- Nine report/TypeScript paths have no recorded parse issue, but freshness reports `metadata_changed` even after the full index. This is a best-effort signal, **not proof of graph completeness**. Current source was read directly and product diff remained empty; rely on source/test evidence.
- Eight partial files: historical protocol research and migrations 001-catalog, 001-retailer, 002-retailer-hosted, 003-retailer-guests, 003-ucp-requests, 004-commerce-controls, 005-guest-shopping. Flagged SQL/history ranges were inspected directly.
- Zero unusable/skipped files. Placeholder SVG deliberately excluded by suffix and read directly. `.cache` and `node_modules` excluded. No secret files were opened.
- Initial restricted graph call failed exact-build admission. First escalation was rejected as possible external disclosure. New evidence from installed CLI help and [official repository](https://github.com/DeusData/codebase-memory-mcp) established that indexing/source analysis and graph storage are local and require no hosted service/API key; the disclosed same local-index retry was approved. No disguised bypass, upload, UI enablement or installer executed.

## Remaining gates

- Jarvis must commit/supply plan/spec/AC SHA before full P0-01 and A1 dispatch.
- QC must independently verify the reviewed coder revision and its own setup; this report is not QC evidence.
- Live Gemini, actual browser/Claude host, Docker daemon, production release/deployment smoke were not exercised by P0. Deterministic suite needs no live credentials.
- Reindex after future reviewed commits; retain source fallback for partial/excluded/metadata-change signals.
- Task completion means this readiness evidence is produced, not full P0 acceptance or authority to begin A1.
