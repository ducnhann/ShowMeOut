# Contributing to ShowMeOut

**Current setup reviewed:** 2026-10-16. Start with [HANDOFF](HANDOFF.md) and the [Jarvis workflow](docs/jarvis/WORKFLOW.md). Read [ownership](docs/DEVELOPER_OWNERSHIP.md) and [UI contracts](docs/UI_CONTRACTS.md) for the assigned scope; consult the architecture plan only when changing its boundaries. Older verification counts below retain their original attribution.

## Shared integration and scoped work

M2 integrates accepted product `ea5cdf012f77901f0f923f2e1231c87ebb7daaa8` and planning `ff5f00c60b4f6c05329f3c3d9c50ec2e3322a8b6`; consult its [report](docs/jarvis/reports/M2-coder.md) for the reviewed merge/final SHAs. Jarvis advances primary master only after independent QC. Use the existing assigned coder/QC worktrees; the historical f43032aa baseline and proposed two-developer branches are not current assignments. Coordinate shared edits and keep contracts, presentation, integration and dependencies scoped. Private environment/databases/journals stay local. Fresh-machine installation and remote Ubuntu CI remain unverified.

## Local CI-equivalent checks

Verified runtime on this host: Node **22.14.0**, pnpm **11.19.0**, Windows PowerShell. `package.json` supports Node `>=22.14 <25`; other supported versions/platforms were not freshly exercised. Node SQLite currently emits an experimental warning. No global TypeScript or terminal PostgreSQL installation is needed for the embedded demo.

From the integrated checkout:

```powershell
node --version
pnpm --version
pnpm install --frozen-lockfile
pnpm check
pnpm contracts:check
pnpm test:each   # one test file at a time; use this on Windows, where `pnpm test` can hang
pnpm audit --prod --audit-level high
```

Use the exact package-manager version in `package.json`; installation needs registry access and permission for the approved esbuild/embedded-PostgreSQL builds in `pnpm-workspace.yaml`. The existing installed dependencies worked here; **a fresh-machine install was not rerun**. Never use an unpinned upgrade to fix setup silently. CI uses Node 22 and the frozen lockfile. The reported Linux CI checksum failure is addressed by the byte-preservation fix below; a remote rerun is pending.

Historical 2026-10-03 baseline results: typecheck/contracts/demo and 66 tests passed. The subsequent cleanup passed68 tests; final edits passed typecheck and20 affected tests. [Cleanup evidence](docs/evidence/2026-10-03-codebase-cleanup.json) retains that sequence; current integration counts belong to the M2 report. Tests and optional `pnpm demo` start isolated real PostgreSQL/local HTTP, seed synthetic data and stop owned services. They need no Docker, `.env`, Auth0 account, model key, browser or public domain. Keep ignored `.cache/postgres/` data isolated; never delete someone else's database for a clean run. The demo covers catalog→middleware→official MCP client, not current UI acceptance.

This host's restricted Windows shell previously prevented tsx from launching (`uv_os_get_passwd ENOMEM`); the same commands pass in an authorized normal shell. Do not add runtime shims to the repository for this host limitation. A failed launch is not a failed commerce assertion.

Pinned UCP files are byte-locked, including their original locked CRLF endings. `.gitattributes` disables Git text conversion for `packages/contracts/ucp/artifacts/**` and `packages/contracts/ucp/LICENSE`. Commit the attributes and all 69 restored artifact files together; attributes alone cannot repair already-normalized Git blobs. Keep the manifest hashes unchanged. `tests/ucp-lock.test.ts` stages a disposable repository and verifies both LF/CRLF checkout modes. Typecheck, contract check and the full 69-test suite passed locally after this fix; remote CI remains to be rerun.

## Persistent local services

The following path is source-inspected; its Docker startup and complete HTTPS service sequence were **not freshly run**. A read-only `docker info` could not access the configured daemon from this shell. Do not treat that as proof Docker is missing everywhere.

1. For a new checkout, copy `.env.example` to ignored `.env`; preserve an existing private `.env`. Keep database credentials local. Set a fresh UUID `TENANT_ID`, random `RETAILER_TOKEN` of at least 32 characters, and `APP_ENVIRONMENT=demo`.
2. Start Docker yourself, then run `pnpm db:up` and `pnpm db:migrate`.
3. Run `pnpm db:bootstrap`; record its returned `MAPPING_ID` in `.env`. This explicitly approves the fixed mapping, not arbitrary mapping code.
4. Start `pnpm dev:retailer`, then `pnpm dev:worker` in separate terminals. Retailer startup seeds the expanded synthetic snapshot; the worker imports and refreshes every five minutes.
5. Configure API HTTPS and managed **operator** authentication, then start `pnpm dev:api`. For UCP, start `pnpm dev:ucp-client` first so its public platform profile is reachable when the API starts. Follow [guest setup](docs/GUEST_SHOPPING_TEST.md) for the three origins/profile and guest flags.

`compose.yaml` exposes Postgres 17.10 only on `127.0.0.1:55432` and retains a named volume. `scripts/migrate.ts` creates the fixed middleware/retailer databases and runtime roles, applies separate SQL sequences, and restricts its admin connection to localhost/127.0.0.1. The supplied local passwords match those scripts. Changing only the example URLs to unrelated credentials will not configure those fixed role passwords. Do not use these scripts/credentials as production provisioning or reset a retained volume to fix a migration.

| Service | Command | Local port / prerequisite |
|---|---|---|
| PostgreSQL | `pnpm db:up` | 55432; Docker plus retained volume |
| Migrations/bootstrap | `pnpm db:migrate`, `pnpm db:bootstrap` | Local admin DB URL; nonproduction tenant/environment |
| Mock retailer | `pnpm dev:retailer` | 3101; retailer DB/token; hosted HTTPS origin when either commerce flag is enabled |
| Import worker | `pnpm dev:worker` | No listener; middleware DB/scope/mapping and retailer HTTP credential |
| Middleware API | `pnpm dev:api` | 3100; DB, HTTPS public origin, operator issuer/audience/client IDs; configured platform profile fetched at startup |
| Independent UCP browser | `pnpm dev:ucp-client` | 3200; HTTPS client origin/business profile; start first for profile discovery |
| Retailer operator portal | `pnpm dev:retailer-portal` | 3201; own configured HTTPS origin, middleware HTTPS origin and confidential Auth0 client |
| Read-only agent CLI | `pnpm demo:agent -- "blue tee"` | Model key/config plus business/platform configuration; live provider execution unverified |

Development entry points bind loopback and use fixed ports. Two complete live stacks cannot simply run on the same host with these defaults. Reserve the live stack for one developer; the presentation developer uses isolated fixtures/tests. Do not change another developer's tunnels, environment, databases or running services. Tests use isolated dynamically allocated local listeners. A proxy must preserve configured public Host; forwarded headers remain untrusted.

The public demo uses its own file and passwords: [DEPLOY_DEMO](docs/DEPLOY_DEMO.md).

## Disposable live alternative

After completing the HTTPS/operator configuration in [guest setup](docs/GUEST_SHOPPING_TEST.md), start the UCP client first if UCP is enabled, then run `pnpm dev:live`. This creates (first start) or reopens (later starts) its own embedded databases under ignored `.cache/live`, with a saved retailer token, the approved mapping/import, API/retailer and periodic refresh. It does not require the persistent Docker DB credentials, `MAPPING_ID`, or configured `RETAILER_TOKEN` for that embedded stack. Commerce uses retailer port 3101; API remains 3100.

The databases are kept between starts: retailer data, carts, orders, the mapping the operator approved and the AI-channel settings survive a restart, so channels only need enabling once per database. `pnpm dev:live:reset` (or `--reset`) deletes the saved data and starts from the fixture; `pnpm dev:live:fresh` (or `--fresh`) uses a disposable database that is deleted on the next start. A saved database keeps its earlier retailer snapshot unless the fixture changes (then the next revision is added) and reuses the latest approved mapping instead of the bootstrap one. It is still a local stack, not the Docker/production path: use the persistent Docker services for restart acceptance of those. It does not start tunnels or the browser client. The account-free `pnpm demo` is the reproducible first step for onboarding; `dev:live` still requires operator configuration even though shoppers never sign in to Auth0.

## Environment-variable contract

All concrete values in `.env.example` are synthetic/local or placeholders. Actual values stay in `.env`. No new real credentials were written during this review.

| Variables | Purpose / requiredness |
|---|---|
| `ADMIN_DATABASE_URL` | Persistent local migration/provisioning only; local admin role, never application traffic |
| `DATABASE_URL`, `RETAILER_DATABASE_URL` | Persistent middleware and separate retailer runtime DB roles; required for their respective services; embedded tests/demo generate their own |
| `TENANT_ID`, `APP_ENVIRONMENT` | Configured UUID tenant and nonproduction scope for API/worker/live/bootstrap; keep `demo` |
| `MAPPING_ID` | Optional mapping UUID for the shared feed. Shop refreshes use the latest approved mapping of each active source. |
| `SOURCE_SECRETS_KEY`, `SOURCE_SECRETS_KEY_PREVIOUS` | Standalone API and worker require the same base64-encoded 32 random bytes. The previous key is optional during rotation. Keep both outside Git and the database. |
| `WORKER_CONCURRENCY` | Parallel imports, 1–16, default 4. Active sources are checked every 30 seconds. |
| `TRUSTED_SOURCE_HOSTS` | Exact `127.0.0.1:port` entries, separated by commas, that the deployment's own feed and retailer may use over plain HTTP. `.env.example` lists the mock retailer, `127.0.0.1:3101`. The standalone API and worker read it; an existing private `.env` without it needs this line, or `ALLOW_LOCAL_SOURCES=true`. Never grants access to Portal-configured origins. |
| `ALLOW_LOCAL_SOURCES` | `true` allows every loopback port for that same feed and retailer. Private development only, default `false`. |
| `RETAILER_ORIGIN`, `RETAILER_TOKEN` | Trusted configured adapter endpoint and bearer; persistent API/worker/retailer need matching secret, at least 32 chars. Live stack generates its own |
| `PUBLIC_ORIGIN` | Exact public API HTTPS origin; Host checks and metadata; required by API/live |
| `AUTH_ISSUER`, `AUTH_AUDIENCE`, `AUTH_CLIENT_IDS` | Managed operator auth/startup; audience currently exact public origin plus `/mcp`; nonempty allowed clients. Does not require MCP shoppers to authenticate |
| `AUTH_OPERATOR_SUBJECTS`, `AUTH_SUPER_ADMIN_SUBJECTS` | Comma-separated trusted Auth0 subjects bound to this deployment's `TENANT_ID` / `APP_ENVIRONMENT`, seeded into the `operators` table as approved (super admins may approve or revoke the others on the portal's Portal access page). API/live startup needs at least one subject across the two; every admin route fails closed without it |
| `PORTAL_ORIGIN`, `PORTAL_CLIENT_ID`, `PORTAL_CLIENT_SECRET` | Separate operator HTTPS origin and confidential Auth0 application. Allow its callback at `PORTAL_ORIGIN/auth/callback`, include the client in `AUTH_CLIENT_IDS`, and grant the bound operator `catalog:read` and `catalog:write` permissions |
| `UCP_PLATFORM_PROFILE_URL` | Public platform profile URL fetched at API startup; required for UCP guest commerce and catalog negotiation |
| `CLIENT_ORIGIN`, `BUSINESS_PROFILE_URL` | Independent HTTPS browser origin and middleware business-profile URL; required by UCP browser |
| `MCP_COMMERCE_DEMO`, `UCP_COMMERCE_DEMO` | Opt-in private guest commerce; default `disabled`; use exact `enabled`; UCP also needs platform profile |
| `RETAILER_HOSTED_ORIGIN` | Separate retailer HTTPS origin; required when either commerce flag is enabled |
| `DEMO_BUYER_SUBJECT`, `DEMO_BUYER_SECRET` | Optional seeded retailer account; both or neither. Guest recipient checkout works without them |
| `UCP_CLIENT_ID`, `UCP_CLIENT_SECRET` | Historical account-bound test/config path; normal guest browser CLI does not require them |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | Optional read-only model CLI; private server-side key. The existing example/default model availability was not verified; explicitly select a provider-verified model before live use |

The API startup coupling to operator Auth0 remains current behavior. Removing shopper login does not remove admin authorization or startup config. Private carts use ShowMeOut guest capabilities, not public cart IDs. Google integration is outside current scope. Private-resource ownership remains required in both UCP checkout modes.

## Retailer catalog onboarding

Provision the read-only adapter using [the retailer contract](docs/RETAILER_CONTRACT.md), with database credentials retained in the retailer environment. Use `CATALOG_SOURCE_ORIGIN` and `CATALOG_SOURCE_TOKEN` for a shared feed. For registered shops, follow the [Portal guide](docs/PORTAL_GUIDE.md). Bootstrap the configured scope before starting protected admin traffic. Keep the API, worker and portal on the same deployed revision.

For standalone development generate the key once with `node -p "require('node:crypto').randomBytes(32).toString('base64')"` in a private terminal. Store it securely and retain a separate recovery copy. Quiesce old workers and migrate before starting the new version. Production stays locked even with valid keys and commerce disabled.

`pnpm dev:live` creates a development key in the ignored local state file if needed. Keep that file private. Restart preserves the key, `--fresh` uses a disposable cluster and `--reset` deletes the local data and generates new state. Approved demo shops use encrypted source credentials bound to that run's local adapters. Production and shop-supplied sources cannot use this local exception. A paused legacy catalog without verified origin requires an explicitly verified replacement.

Start the portal separately with `pnpm dev:retailer-portal` and route its configured HTTPS origin to loopback 3201, preserving Host. Production startup always uses the existing managed Auth0 PKCE/state/nonce flow. The portal requests catalog read/write, holds the access token in its private SQLite session store, uses an isolated Secure/HttpOnly operator cookie and requires same-origin POST plus CSRF. Restrict `.cache/retailer-portal` to the service account; do not publish or copy its private journal into evidence.

Sign in, verify source status, select fields, review up to 100 validated rows, explicitly approve the immutable mapping, then start an import. Refresh to see the worker-confirmed result. Enqueue means pending; a dead or incomplete import preserves the last accepted catalog. Source discovery/preview shares one complete snapshot cached for one minute; preview is a sample, and the worker re-reads and validates the complete current source. An empty source has no discoverable column names: retain an existing approved mapping or provision rows before initial mapping. Checkout requirements are managed on the Checkout page. Scoped AI switches are delivered at `/channels`; fresh scopes remain disabled until an authorized operator explicitly enables them.

The Checkout page reads/saves a versioned policy through the configured `RETAILER_ORIGIN` / `RETAILER_TOKEN` pair, separate from catalog source settings. Without a complete retailer pair it shows not configured. Policy saves require the bound operator's catalog write permission and the last read revision; stale saves require a reload. Guest browsing remains anonymous. Mandatory checkout identity uses an existing retailer account, while both guest/account buyers supply required recipient facts at the retailer only. Policy changes invalidate old reviews; an already-redeemed checkout recovers information/login on the same ID with its owned session and CSRF. No payment is collected.

The normal local migration runner applies middleware001–007 (including `007-retailer-settings.sql`) and retailer001–005 (including `005-retailer-checkout-policy.sql`). Retailer005 is distinct from middleware005/006/007; it preserves saved policy and backfills guest checkout recipient data once. Middleware007 preserves existing scopes enabled and defaults new scopes disabled. Keep API, portal and retailer revisions aligned. These local provisioning scripts are not production migration authorization; real Auth0 smoke remains a separate release gate.

Deterministic tests inject synthetic login only in the test factory. They still validate signed API JWTs and use actual HTTP adapter/API, PostgreSQL and worker activation. This evidence does not verify a real Auth0 tenant login; record that smoke separately.

## Checks for a scoped contribution

Run `pnpm check`, relevant existing tests, `pnpm contracts:check` when protocol/contracts change, and the full suite before integration. Existing commands require no `.env` for baseline tests. `pnpm release:verify` is the isolated restore/shutdown subset; `release:load` is a separate declared workload and is not required for pure product rendering. Do not repeatedly run release/load checks without a material change.

Existing `tests/shopping-view.test.ts`, `shopping-chat.test.ts` and `shopping-agent.test.ts` cover presentation/privacy/selection boundaries; run them with `pnpm exec tsx --test tests/shopping-view.test.ts tests/shopping-chat.test.ts tests/shopping-agent.test.ts` for scoped UI work. [UI3](docs/jarvis/reports/UI3-coder.md) and [G1-fix1](docs/jarvis/reports/G1-fix1-coder.md) retain actual browser/UCP and configured-provider evidence separately. Final journey acceptance needs actual traffic/UI proof; record source, synthetic seams, skipped gates and effect counts, rather than crediting fixture tests as live acceptance.
