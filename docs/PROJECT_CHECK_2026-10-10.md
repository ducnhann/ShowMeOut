# Project check — 2026-10-10

What this repo does: ShowMeOut imports a catalog from an HTTP retailer into PostgreSQL and offers the catalog, guest cart, vouchers and retailer-managed checkout over MCP/UCP. Checkout currently creates a synthetic order and takes no money. The scope of this review is a local demo with one retailer; it is not treated as a system ready for production load.

Repository: `ShowMeOut/`, base commit `6725b33`. The working tree was clean before this check. Actual runtime: Windows, Node 22.14.0, pnpm 11.19.0.

## Dependencies and checks run

Imports in the 55 TypeScript files under apps/packages/scripts/tests were compared with the manifests and installed modules: no missing local import, undeclared package or unresolvable external import was found. All 12 direct dependencies were present at their declared versions before the SDK upgrade.

| Check | Result after the change |
|---|---|
| `pnpm install --frozen-lockfile` | Passed; dependencies and lockfile match |
| `pnpm check` | Passed |
| `pnpm contracts:check` | Passed; UCP hashes, checkout fixtures and contract projections |
| `pnpm test` | 70 passed; 0 failed, 0 skipped |
| `pnpm demo` | Passed; HTTP retailer → approved mapping → PostgreSQL → MCP client |
| `pnpm audit --prod --audit-level high` | No known vulnerability reported by the registry |

The test suite before the change also passed 70/70. The tests use real PostgreSQL and local HTTP, covering ownership, idempotency, unknown outcomes after a lost response, tenant isolation, checkout confirmation, quotas, shutdown and cold restore. Tests/demo stop their own services; the synthetic database is kept under `.cache/postgres` by design.

## Must fix — done

1. **The old MCP SDK made the CI audit step fail** — [package.json](../package.json), [.github/workflows/check.yml](../.github/workflows/check.yml).

   **Function:** the SDK provides the MCP server/client for the API, demo and tests.

   **Problem:** SDK 1.30.0 has a high-severity advisory about the OAuth client sending credentials to an authorization server chosen by the MCP server. The initial audit returned exit code 1; the CI workflow runs exactly this command. No project code was found that uses the SDK `authProvider` or the OAuth client in the affected path, so no current exploit path is concluded. [Official advisory](https://github.com/advisories/GHSA-6qxp-vccf-f47h).

   **Fix applied:** upgraded only `@modelcontextprotocol/sdk` to the minimum patched release, pinned exactly at `1.31.0`, updated the lockfile and reinstalled. No major change and no new package. Typecheck, contracts, the full test suite, demo and audit all passed after the upgrade.

   **If skipped:** CI keeps failing at the audit step; an OAuth client added later could use a vulnerable SDK version.

## Should fix — documentation content

2. **The commit status in current documents is out of date** — [README.md](../README.md:23), [HANDOFF.md](../HANDOFF.md:35), [CONTRIBUTING.md](../CONTRIBUTING.md:31).

   **Function:** these files guide onboarding and point to the next step.

   **Problem:** README still describes the cleanup as uncommitted and uses a result of 68 tests. HANDOFF lists the deadlock/restore/journal fixes as uncommitted and asks to commit the byte-preservation fix, while the cleanup is in `daf4819`, byte preservation in `ff20fdb`, and the following CI fixes in `6725b33`. The initial working tree was clean and the current run passed 70 tests.

   **Smallest fix:** update the current status to `6725b33` and the 70-test result; keep the old results under a history label. Record this run's dependency upgrade as an uncommitted local change. The original documents were not edited in this check.

   **If skipped:** a newcomer may look for uncommitted changes that do not exist or redo a step already done. No direct runtime impact.

## Missing content and configuration

- M2 integrated shopping chat/UI, M3 MCP Apps and M4 native sandbox checkout/payment are still plans; README and HANDOFF say so clearly. These are features not yet implemented, not missing dependencies.
- There is no `.env`. Demo and tests do not need it; the `dev:*` commands need real values for tenant, Auth0, HTTPS origins and retailer configuration as described in [CONTRIBUTING](../CONTRIBUTING.md). No credentials were created and no placeholder was replaced with a guessed value.
- Markdown paths in 43 documents were checked: no broken file path in current documents. There are 86 old links in 13 `docs/history` files; the [archive policy](history/README.md) explains that the original bytes are kept and links may be stale after moves. Not treated as an error to fix.
- No global TypeScript/PostgreSQL install is needed for the demo. The Docker CLI is on the machine, but this check did not test the daemon or run the Docker stack.

Verdict: dependencies are complete and the local demo passes the checks run; the SDK warning was handled. The current documents' status should be updated before the next handover.

Not checked: not every line of every file was read; the focus was configuration, dependencies/imports, entry points, auth/session, catalog/import, the shared operation core, the journal and test results. Not verified: remote Linux CI, real browser rendering, Claude/MCP Apps, real Auth0/Gemini, HTTPS deployment, production load or real payment. No other packages were upgraded, no archive was edited, nothing was committed or pushed.
