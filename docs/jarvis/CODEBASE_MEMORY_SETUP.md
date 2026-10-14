# codebase-memory-mcp setup and gate

2026-10-14 setup performed before implementation dispatch. Primary source: [DeusData repository](https://github.com/DeusData/codebase-memory-mcp). Codex registration used the installed `codex mcp add` CLI, consistent with [official MCP configuration guidance](https://developers.openai.com/learn/docs-mcp).

- Version: `v0.11.0` (GitHub latest-release API at setup).
- Archive: `https://github.com/DeusData/codebase-memory-mcp/releases/download/v0.11.0/codebase-memory-mcp-windows-amd64.zip`.
- SHA-256: `6eb6beaf261b19e419766e78baf93cbc3cf1c6338cff8fb7c0234859f96d1685`; matched release `checksums.txt` before extraction/execution.
- Binary: `C:/Users/Admin/Documents/ChatGPT/ShowMeOut/.cache/tools/codebase-memory-mcp/codebase-memory-mcp.exe` (ignored local tool, not an app dependency).
- Codex MCP name: `codebase-memory-mcp`, enabled stdio; global registration leaves other servers/settings intact.
- No installer hooks, other editor integrations or scheduled jobs installed.
- Primary graph: `showmeout-jarvis`; full index reported 3,304 nodes, 5,797 edges, zero unusable/skipped files, eight partial parses (mostly SQL/history).
- Actual SDK stdio initialize + tools/list + search_graph smoke: PASS, 17 tools, `runAgent` found.
- Excluded `.env`, `.cache`, `.git`, node_modules; product-placeholder.svg not indexed. Partial parse/coverage limitations require source reads; graph absence is not proof of no callers.

## Required per-worktree check

Coder/QC use the same absolute executable; do not assume an already-created session hot-loaded newly registered MCP tools. If tool discovery is unavailable in that session, use the documented CLI on that executable. No permission bypass; request the narrow required escalation when graph storage outside the worktree is blocked.

Run `cli index_repository --repo-path <own absolute worktree> --name showmeout-coder` or `showmeout-qc` and verify the returned project/repo match. Use distinct project names so one worktree does not overwrite another's graph. Reindex after reviewed commit changes. Query a known symbol and run check_index_coverage for affected files; read flagged ranges directly. Record SHA, project, index generation/status and query/coverage evidence in P0/review report.

Before any later deployment: registration, actual stdio tools/query smoke, current worktree index/coverage and source fallback must all be verified. Tool setup is not production release approval. The binary lives in an ignored cache; cleaning that cache breaks registration, so preserve or reinstall it before another session/deployment.

Manual commands, from PowerShell:
```powershell
codex mcp get codebase-memory-mcp
& 'C:\Users\Admin\Documents\ChatGPT\ShowMeOut\.cache\tools\codebase-memory-mcp\codebase-memory-mcp.exe' --version
& 'C:\Users\Admin\Documents\ChatGPT\ShowMeOut\.cache\tools\codebase-memory-mcp\codebase-memory-mcp.exe' cli index_repository --repo-path <worktree> --name showmeout-coder --mode full
```

