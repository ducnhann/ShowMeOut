# Contributing to ShowMeOut

**Reviewed:** 2026-10-03. Start with [HANDOFF](HANDOFF.md). Read [ownership](docs/DEVELOPER_OWNERSHIP.md) for parallel work and [UI contracts](docs/UI_CONTRACTS.md) for presentation; consult the architecture plan only when changing its boundaries.

## Shared baseline and safe parallel work

Baseline: f43032aa5fd915974386517318acc5f4df2c0753 on master. Its 138 source files match the previously tested snapshot. Use separate codex/core-corrections and codex/catalog-presentation branches/worktrees from an agreed commit; these are suggested names, not existing branches. Inspect current status and coordinate overlapping changes. Keep contracts/fixtures, presentation, integration and dependencies in scoped commits; the core owner alone edits central controller/shared contracts/lockfile/migrations. Private environment/databases/journals stay local. Fresh checkout installation and remote CI remain unverified.

## Reproduce the account-free baseline

Verified runtime on this host: Node **22.14.0**, pnpm **11.19.0**, Windows PowerShell. `package.json` supports Node `>=22.14 <25`; other supported versions/platforms were not freshly exercised. Node SQLite currently emits an experimental warning. No global TypeScript or terminal PostgreSQL installation is needed for the embedded demo.

From the eventual baseline checkout:

```powershell
node --version
pnpm --version
pnpm install --frozen-lockfile
pnpm check
pnpm contracts:check
pnpm test
pnpm demo
```

Use the exact package-manager version in `package.json`; installation needs registry access and permission for the approved esbuild/embedded-PostgreSQL builds in `pnpm-workspace.yaml`. The existing installed dependencies worked here; **a fresh-machine install was not rerun**. Never use an unpinned upgrade to fix setup silently. CI uses Node 22 and the frozen lockfile. The reported Linux CI checksum failure is addressed by the byte-preservation fix below; a remote rerun is pending.

Baseline results: typecheck/contracts/demo and 66 tests passed. The subsequent uncommitted cleanup passed the full suite (68 tests, zero failed/skipped); final edits passed typecheck and 20 affected tests. [Cleanup evidence](docs/evidence/2026-10-03-codebase-cleanup.json) records the exact sequence. Tests/demo start isolated real PostgreSQL and local HTTP, seed synthetic data, use generated test credentials and stop their own services. They need no Docker, `.env`, Auth0 account, model key or public domain. Data directories remain ignored under `.cache/postgres/`; do not remove someone else's database to obtain a clean test run. The demo covers catalog → middleware → official MCP client, not the new UI or full checkout acceptance.

This host's restricted Windows shell previously prevented tsx from launching (`uv_os_get_passwd ENOMEM`); the same commands pass in an authorized normal shell. Do not add runtime shims to the repository for this host limitation. A failed launch is not a failed commerce assertion.

Pinned UCP files are byte-locked, including their original locked CRLF endings. `.gitattributes` disables Git text conversion for `packages/contracts/ucp/artifacts/**` and `packages/contracts/ucp/LICENSE`. Commit the attributes and all 69 restored artifact files together; attributes alone cannot repair already-normalized Git blobs. Keep the manifest hashes unchanged. `tests/ucp-lock.test.ts` stages a disposable repository and verifies both LF/CRLF checkout modes. Typecheck, contract check and the full 69-test suite passed locally after this fix; remote CI remains to be rerun.

## Persistent local services

The following path is source-inspected; its Docker startup and complete HTTPS service sequence were **not freshly run**. A read-only `docker info` could not access the configured daemon from this shell. Do not treat that as proof Docker is missing everywhere.

1. Copy `.env.example` to ignored `.env`. Keep its database credentials strictly local. Set a fresh UUID `TENANT_ID`, random `RETAILER_TOKEN` of at least 32 characters, and `APP_ENVIRONMENT=demo`.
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
| Read-only agent CLI | `pnpm demo:agent -- "áo thun"` | Model key/config plus business/platform configuration; live provider execution unverified |

Development entry points bind loopback and use fixed ports. Two complete live stacks cannot simply run on the same host with these defaults. Reserve the live stack for one developer; the presentation developer uses isolated fixtures/tests. Do not change another developer's tunnels, environment, databases or running services. Tests use isolated dynamically allocated local listeners. A proxy must preserve configured public Host; forwarded headers remain untrusted.

## Disposable live alternative

After completing the HTTPS/operator configuration in [guest setup](docs/GUEST_SHOPPING_TEST.md), start the UCP client first if UCP is enabled, then run `pnpm dev:live`. This creates its own embedded databases, generated retailer token, approved mapping/import, API/retailer and periodic refresh. It does not require the persistent Docker DB credentials, `MAPPING_ID`, or configured `RETAILER_TOKEN` for that embedded stack. Commerce uses retailer port 3101; API remains 3100.

Every start creates disposable databases. It is unsuitable for persistent-restart acceptance; preserve needed evidence and use persistent services for that check. It does not start tunnels or the browser client. The account-free `pnpm demo` is the reproducible first step for onboarding; `dev:live` still requires operator configuration even though shoppers never sign in to Auth0.

## Environment-variable contract

All concrete values in `.env.example` are synthetic/local or placeholders. Actual values stay in `.env`. No new real credentials were written during this review.

| Variables | Purpose / requiredness |
|---|---|
| `ADMIN_DATABASE_URL` | Persistent local migration/provisioning only; local admin role, never application traffic |
| `DATABASE_URL`, `RETAILER_DATABASE_URL` | Persistent middleware and separate retailer runtime DB roles; required for their respective services; embedded tests/demo generate their own |
| `TENANT_ID`, `APP_ENVIRONMENT` | Configured UUID tenant and nonproduction scope for API/worker/live/bootstrap; keep `demo` |
| `MAPPING_ID` | Bootstrap-approved mapping UUID; required by standalone worker, generated internally in `dev:live` |
| `RETAILER_ORIGIN`, `RETAILER_TOKEN` | Trusted configured adapter endpoint and bearer; persistent API/worker/retailer need matching secret, at least 32 chars. Live stack generates its own |
| `PUBLIC_ORIGIN` | Exact public API HTTPS origin; Host checks and metadata; required by API/live |
| `AUTH_ISSUER`, `AUTH_AUDIENCE`, `AUTH_CLIENT_IDS` | Managed operator auth/startup; audience currently exact public origin plus `/mcp`; nonempty allowed clients. Does not require MCP shoppers to authenticate |
| `AUTH_OPERATOR_SUBJECTS` | Comma-separated trusted Auth0 subjects bound to this deployment's `TENANT_ID` / `APP_ENVIRONMENT`. Required by API/live startup; every admin route fails closed without it |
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

Provision the read-only adapter using [the retailer contract](docs/RETAILER_CONTRACT.md), with database credentials retained in the retailer environment. Set the trusted `CATALOG_SOURCE_ORIGIN` / `CATALOG_SOURCE_TOKEN` in API and worker settings. Bootstrap the configured scope before starting protected admin traffic. Keep the API, worker and portal on the same deployed revision.

Start the portal separately with `pnpm dev:retailer-portal` and route its configured HTTPS origin to loopback 3201, preserving Host. Production startup always uses the existing managed Auth0 PKCE/state/nonce flow. The portal requests catalog read/write, holds the access token in its private SQLite session store, uses an isolated Secure/HttpOnly operator cookie and requires same-origin POST plus CSRF. Restrict `.cache/retailer-portal` to the service account; do not publish or copy its private journal into evidence.

Sign in, verify source status, select fields, review up to 100 validated rows, explicitly approve the immutable mapping, then start an import. Refresh to see the worker-confirmed result. Enqueue means pending; a dead or incomplete import preserves the last accepted catalog. Source discovery/preview shares one complete snapshot cached for one minute; preview is a sample, and the worker re-reads and validates the complete current source. An empty source has no discoverable column names: retain an existing approved mapping or provision rows before initial mapping. Checkout requirements are managed on the Checkout page; AI channels remain pending R4.

The Checkout page reads/saves a versioned policy through the configured `RETAILER_ORIGIN` / `RETAILER_TOKEN` pair, separate from catalog source settings. Without a complete retailer pair it shows not configured. Policy saves require the bound operator's catalog write permission and the last read revision; stale saves require a reload. Guest browsing remains anonymous. Mandatory checkout identity uses an existing retailer account, while both guest/account buyers supply required recipient facts at the retailer only. Policy changes invalidate old reviews; an already-redeemed checkout recovers information/login on the same ID with its owned session and CSRF. No payment is collected.

Apply `005-retailer-checkout-policy.sql` to the retailer database through the migration runner. This is distinct from middleware `005-guest-shopping.sql` and `006-ucp-revisions.sql`, which remain unchanged. The retailer migration is idempotent, preserves saved policy and backfills existing guest checkout recipient data once. Keep API, portal and retailer on the same deployed revision; real Auth0 smoke is still a separate release gate.

Deterministic tests inject synthetic login only in the test factory. They still validate signed API JWTs and use actual HTTP adapter/API, PostgreSQL and worker activation. This evidence does not verify a real Auth0 tenant login; record that smoke separately.

## Checks for a scoped contribution

Run `pnpm check`, relevant existing tests, `pnpm contracts:check` when protocol/contracts change, and the full suite before integration. Existing commands require no `.env` for baseline tests. `pnpm release:verify` is the isolated restore/shutdown subset; `release:load` is a separate declared workload and is not required for pure product rendering. Do not repeatedly run release/load checks without a material change.

The initial presentation assignment in [ownership](docs/DEVELOPER_OWNERSHIP.md) has fixture-only render/selection checks and no retailer effects. Its proposed test files do not exist yet; their exact invocation is part of that implementation. Final journey acceptance must inspect real UCP/MCP traffic and actual rendered UI, not fixtures alone. Record executed commands, revision, skipped setup and observed effect counts in the handoff.
