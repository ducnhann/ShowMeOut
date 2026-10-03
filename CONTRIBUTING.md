# Contributing to ShowMeOut

**Reviewed:** 2026-10-03. Read [current plan](RETAIL_COMMERCE_MIDDLEWARE_PRODUCTION_PLAN.md), [scope/readiness](docs/PLAN_DECISIONS_AND_ONBOARDING.md), [ownership](docs/DEVELOPER_OWNERSHIP.md) and [UI contracts](docs/UI_CONTRACTS.md) before implementation.

## Shared baseline and safe parallel work

There is currently **no baseline commit**: `master` has no HEAD, the index is empty, the entire project is untracked, and only this checkout exists. Passing local checks identify a working-tree snapshot, not something another developer can clone. Historical evidence hashes remain dated snapshots. [Follow-up evidence](docs/evidence/2026-10-03-onboarding-review.json) records this review; no commit was created.

The repository owner must review existing work, exclude private files, stage intentional source/docs/lockfile/migrations/contracts and create an initial baseline commit. Record its actual SHA and rerun the commands below before sharing it. Do not stage every file blindly, commit another contributor's unfinished work, or fabricate a baseline SHA. If pending implementation appears, finish only its authorized scope or isolate it separately; do not stash/reset/clean it.

After a reviewed commit exists, use separate `codex/core-corrections` and `codex/catalog-presentation` branches/worktrees from that exact SHA. These are recommendations, not existing branches. Each developer runs installation/checks in their own checkout. Commit contracts/fixtures, presentation, integration and dependency changes in scoped increments. The core owner alone edits central controller, shared contracts, lockfile and migrations; see the ownership table. Recheck status/active work before editing. `.env` and local databases/journals are never shared through Git.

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

Use the exact package-manager version in `package.json`; installation needs registry access and permission for the approved esbuild/embedded-PostgreSQL builds in `pnpm-workspace.yaml`. The existing installed dependencies worked here; **a fresh-machine install was not rerun**. Never use an unpinned upgrade to fix setup silently. CI uses Node 22 and the frozen lockfile, but no remote CI result exists yet.

Fresh results: typecheck and locked contracts passed; **66 tests passed, zero failed/skipped**; public MCP ingestion/search demo passed. Tests/demo start isolated real PostgreSQL and local HTTP, seed synthetic data, use generated test credentials and stop their own services. They need no Docker, `.env`, Auth0 account, model key or public domain. Data directories remain ignored under `.cache/postgres/`; do not remove someone else's database to obtain a clean test run. The demo covers catalog → middleware → official MCP client, not the new UI or full checkout acceptance.

This host's restricted Windows shell previously prevented tsx from launching (`uv_os_get_passwd ENOMEM`); the same commands pass in an authorized normal shell. Do not add runtime shims to the repository for this host limitation. A failed launch is not a failed commerce assertion.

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
| `UCP_PLATFORM_PROFILE_URL` | Public platform profile URL fetched at API startup; required for UCP guest commerce and catalog negotiation |
| `CLIENT_ORIGIN`, `BUSINESS_PROFILE_URL` | Independent HTTPS browser origin and middleware business-profile URL; required by UCP browser |
| `MCP_COMMERCE_DEMO`, `UCP_COMMERCE_DEMO` | Opt-in private guest commerce; default `disabled`; use exact `enabled`; UCP also needs platform profile |
| `RETAILER_HOSTED_ORIGIN` | Separate retailer HTTPS origin; required when either commerce flag is enabled |
| `DEMO_BUYER_SUBJECT`, `DEMO_BUYER_SECRET` | Optional seeded retailer account; both or neither. Guest recipient checkout works without them |
| `UCP_CLIENT_ID`, `UCP_CLIENT_SECRET` | Historical account-bound test/config path; normal guest browser CLI does not require them |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | Optional read-only model CLI; private server-side key. The existing example/default model availability was not verified; explicitly select a provider-verified model before live use |

The API startup coupling to operator Auth0 remains current behavior. Removing shopper login does not remove admin authorization or startup config. Private carts use ShowMeOut guest capabilities, not public cart IDs. Google integration is outside current scope. Private-resource ownership remains required in both UCP checkout modes.

## Checks for a scoped contribution

Run `pnpm check`, relevant existing tests, `pnpm contracts:check` when protocol/contracts change, and the full suite before integration. Existing commands require no `.env` for baseline tests. `pnpm release:verify` is the isolated restore/shutdown subset; `release:load` is a separate declared workload and is not required for pure product rendering. Do not repeatedly run release/load checks without a material change.

The initial presentation assignment in [ownership](docs/DEVELOPER_OWNERSHIP.md) has fixture-only render/selection checks and no retailer effects. Its proposed test files do not exist yet; their exact invocation is part of that implementation. Final journey acceptance must inspect real UCP/MCP traffic and actual rendered UI, not fixtures alone. Record executed commands, revision, skipped setup and observed effect counts in the handoff.
