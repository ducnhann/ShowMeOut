# R2 coder — Protected retailer portal and catalog onboarding

2026-10-15, Asia/Bangkok. Review-ready; deterministic checks PASS. Real Auth0 smoke BLOCKED externally; independent QC pending. No R3 work.

- Accepted base: `33e2e22a401997cc303e07b18a1bc3e660cea57c`.
- Implementation/tests/docs/evidence: `68727d7c21d29b21911dc82fda678c603d90e515`.
- Final/report SHA: report-only child supplied in final/native review packet.
- Local branch: `codex/r2-retailer-portal`; existing managed coder worktree, no new worktree/subagents.
- Inputs: retailer-onboarding plan Task R2, MVP spec, `docs/jarvis/ac/R2.md`, `docs/jarvis/WORKFLOW.md`. No board/QC commits imported.
- Environment: Windows, Node 22.14.0/pnpm 11.19.0, isolated PostgreSQL 17 and real HTTP services; installed Edge headless with an owned local HTTPS proxy. No dependency/migration/provider/deployment changes.

## Result

The operator BFF reuses managed Auth0 PKCE/state/nonce and requests catalog read/write. Private access tokens remain in its SQLite session journal; Secure/HttpOnly operator cookies have a separate namespace from shopper cookies. Same-origin POST, CSRF, CSP and safe error handling protect forms. Production main has no injected login/HTTP wiring; test factories explicitly inject synthetic login only. Shopper defaults, cookies, scopes and return path remain compatible.

Every admin route verifies a trusted subject binding to the deployment's configured retailer scope before database admission. Missing binding fails closed; API/live startup requires `AUTH_OPERATOR_SUBJECTS`. A locally signed, otherwise valid JWT with correct client/scopes/permissions and a foreign subject is denied on every current admin route, resource lookup and a future-route probe, with zero database work. Shopper/MCP authentication is unchanged.

New protected source reads use only configured catalog HTTP origin/token and existing snapshot safeguards. Status distinguishes not configured, unavailable and verified connected; discovery/preview shares one complete snapshot cached for one minute. The portal submits constrained flat field choices, displays up to 100 validated rows/errors, explicitly approves an immutable definition, confirms that exact approved mapping through a scoped lookup, and enqueues the normal worker job. Enqueue remains pending until worker activation commits. Jobs/quarantine and last accepted catalog are backend reads, with no canonical-row writes from the portal. Network failures tell operators to refresh status before retrying because dispatch may have occurred.

Changed areas: `apps/retailer-portal/{server,view,main}.ts`, focused `apps/api/retailer-admin.ts`, API binding/startup and status reads, consumed login options, worker enqueue foreign-ID validation, demo/live authorized fixtures, package/env/setup documentation, auth/server/integration/release/adapter fixtures, new portal tests/browser evidence. `tests/server.test.ts` legacy line endings were normalized for clean diff checks. Checkout/AI channels explicitly say Pending R3/R4.

## Acceptance evidence

| AC | Coder verdict and evidence |
|---|---|
| R2-01 | PASS: graphite sidebar, Overview and Catalog connection; Checkout/AI channels explicitly pending. Real browser captures all four pages at 320/768/1440; no document overflow. |
| R2-02 | PASS production wiring/session boundary: real helper generates managed authorization URL, PKCE challenge, catalog scopes and isolated HttpOnly cookie; Origin/CSRF tests reject missing/foreign/null origins and forged token. No production seam/bypass. External tenant login BLOCKED as below. |
| R2-03 | PASS: actual HTTP read-only DB adapter connection status; absent and unreachable source tests; retailer-side setup instructions; no DB credential form or fabricated connected result. |
| R2-04 | PASS: actual adapter PostgreSQL → HTTP source preview → explicit HTTP API approval → pending job → worker activation → searchable canonical catalog; one accepted row and one invalid-price quarantine. Browser performs the whole flow. |
| R2-05 | PASS: actual pending/enqueue and worker-confirmed succeeded; real publisher/worker failure retries pending and preserves generation/catalog. Running/dead/incomplete labels additionally verified using explicitly seeded real-DB job states. Existing integration regressions cover incomplete-snapshot rejection/retained catalog. No claim that those seeded labels represent elapsed production retries. |
| R2-06 | PASS: anonymous session redirect, API challenge retained, signed read-only JWT denied write/status scope, foreign subject/tenant mapping/job lookups denied, forged CSRF/Origin rejected, unapproved import rejected, duplicate pending import returns one job. Source-preview body rejects arbitrary origin. No caller-supplied scope/source URL. |
| R2-07 | PASS: source private DB column excluded; token/client/DB sentinels absent from HTML and status JSON. Account/product script input escaped. Browser has no local/session storage keys or executable script; session cookie HttpOnly/Secure. Existing safe API log test and full regression pass. Private SQLite/TLS files excluded from Git. |
| R2-08 | PASS: actual Tab/Home/ArrowDown/type/Enter onboarding, invalid-price mapping correction, approval/import/refresh reload at all widths; status/error roles present. Saved mapping/approval/import persists on reload; no pointer or programmatic focus. |
| R2-09 | PASS deterministic shopper compatibility and managed-login URL/state tests; external real Auth0 smoke BLOCKED. Fixture explicitly identified throughout evidence. |
| R2-10 | PASS: genuine signed valid JWT with proper client/scopes/permissions but foreign subject gets 403 for all admin route shapes before SQL; missing configured binding gets 403. No unbound production startup. |

## Exact verification

- `pnpm exec tsx --test tests/retailer-portal.test.ts tests/auth.test.ts tests/ucp-browser-session.test.ts tests/server.test.ts tests/integration.test.ts`: exit 0, **27 passed, 0 failed/skipped**, `output/r2/focused.txt`.
- `pnpm exec tsx --test --test-concurrency=1 tests/*.test.ts`: final-source run exit 0, **135 passed, 0 failed/skipped**, `output/r2/all-tests.txt`; serialized owned DB resources.
- `pnpm check`: exit 0, `output/r2/typecheck.txt`.
- `pnpm contracts:check`: exit 0, `output/r2/contracts.txt`; locked artifact hashes and projections preserved.
- `pnpm exec tsx output/r2/browser-check.ts`: exit 0, Edge keyboard onboarding at **320/768/1440** plus Overview/Checkout/channels screenshots; `output/r2/browser.txt`, `output/playwright/r2/notes.json` and PNGs. Actual HTTPS browser/HTTP BFF/API/adapter/DB/worker, synthetic login factory and signed local API JWT, never real Auth0.
- `git diff --check` and staged `git diff --cached --check`: exit 0; Windows conversion warnings only.

The browser found that `no-referrer` converts form Origin to null in Edge. The final portal uses `same-origin`, retaining strict Origin checks and suppressing cross-origin referrers. Successful final browser evidence includes the correction. Screenshots were visually inspected at desktop/mobile; all service instances used generated private credentials and were stopped. Sandbox initially denied local PostgreSQL connection; narrow approved test execution completed it, with no rejection remaining.

## Reproduction and limits

Use the test command above for deterministic verification. Browser harness uses this host's bundled Playwright runtime and existing ignored fixture TLS key/certificate in `.cache/a2`; evidence README documents the environment. A new host must provision its own test TLS files rather than obtaining private artifacts from Git. Production setup/launch is documented in CONTRIBUTING; portal binds loopback3201 behind its configured HTTPS origin, API3100 and UCP shopper3200 remain separate.

**External BLOCKED:** no local `.env`, portal confidential client credentials or configured HTTPS/Auth0 deployment was available. A real tenant login/callback/logout smoke must be performed with properly provisioned catalog read/write permissions and bound subject before live acceptance. No live Auth0, hosting, push, merge or deployment claim.

Preview is a 100-row sample of a complete snapshot; worker validates current complete data independently. Status can be one minute old. Initial empty snapshots have no discoverable field names: retain an approved mapping or provision rows before initial mapping. Restrict the private SQLite journal to the service account. Recent job/import/quarantine display remains bounded20/20/100. These are explicit limits, not fabricated source/import success.

Codebase Memory graph was used first for ownership/callers; its `2026-10-14T14:28:19Z` generation marked relevant source paths metadata_changed, so direct source/Git and runtime tests supplied final evidence. No graph completeness claim or project reconfiguration. Caveman was only optional output reduction.

Independent QC must inspect/run the immutable source SHA above against the accepted base. Jarvis owns advancement; R3/R4 remain undispatched.
