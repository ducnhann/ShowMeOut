# Synthetic demo release and recovery runbook

> **Scope/status notice — 2026-10-03:** This runbook covers the existing guest/hosted no-payment baseline. [Revision 4.2](../RETAIL_COMMERCE_MIDDLEWARE_PRODUCTION_PLAN.md) adds planned native/payment state; extend backup/reconciliation procedures when implemented. Current restore evidence does not prove recovery of those missing features. Local demo, external-host acceptance, public synthetic release and real-provider readiness are separate [phase gates](../SHOWMEOUT_PHASED_IMPLEMENTATION_PLAN.md#m5--separate-acceptance-and-readiness-levels). Authenticated polling/mock lookup remains sufficient for demo status; only selected provider requirements mandate a webhook.

Updated 2026-10-03. This is a single API instance, one catalog worker, one synthetic retailer and one independent UCP browser client. Middleware and retailer use separate PostgreSQL databases; the browser owns its SQLite request journal. The release tests also exercise two API instances against the same database, but the measured deployment is single-instance.

## Reproduce the checks

Use the Node/pnpm versions in `package.json` and install with `pnpm install --frozen-lockfile`.

```powershell
pnpm check
pnpm contracts:check
pnpm test
pnpm demo
pnpm release:verify
pnpm release:load
```

`release:verify` is a focused subset of `test`, not an additional acceptance requirement. It creates its own isolated databases and never reads `.env`. The default load run declares ten shoppers, ten minutes, one journey per shopper per minute, 30 products / 60 variants, and a background refresh at five minutes. Each journey makes seven API requests plus retailer confirmation. This pacing fits the demo's shared 120 requests/minute proxy-IP budget. It measures a modest demo workload, not maximum throughput. Both commands stop only their own clusters and services.

For a quick load smoke check use `pnpm release:load --seconds 3 --shoppers 2 --cycle-seconds 2`. Results default to `.cache/release/load.json`; use `--output .cache/release/another-run.json` to retain earlier results. Any HTTP/business error, incorrect order count or missed latency target makes the load command fail. A deliberate over-budget check is `pnpm release:load --seconds 3 --shoppers 10 --cycle-seconds 1 --output .cache/release/rejected.json`; HTTP 429 and a nonzero exit are expected. Its partially confirmed purchases remain synthetic, isolated test data.

The restricted Windows runner may fail before `tsx` starts with `uv_os_get_passwd ENOMEM`. Run these checks in the authorized normal shell; no account shim or production startup workaround is needed. The current database shutdown uses `pg_ctl` for its own data directory.

## Commerce shutdown and recovery

`GET /admin/commerce-controls` and `PUT /admin/commerce-controls` require an authenticated operator with both scope and signed permission `catalog:write`. This is an existing administration permission, separate from shopper `commerce:write`. The body is strictly:

```json
{"capability":"cart","writesEnabled":false}
```

Repeat with `"capability":"checkout"` to stop both kinds of middleware dispatch. Use `true` only after investigation. Status also appears in `GET /admin/capabilities`. Changes persist in `commerce_controls`; append-only `commerce_control_events` records the operator and timestamp. Both tables enforce tenant/environment RLS. Apply migration `004-commerce-controls.sql` before serving the new API; `pnpm db:migrate` includes it, and each new `dev:live` stack applies it automatically.

The switches fence **new middleware dispatch claims**, including an intent prepared before shutdown. They do not undo a dispatch already claimed or cancel a purchase handed off to the retailer. The retailer can still honor an already issued hosted link. Stop its hosted confirmation service too if the incident requires halting those purchases. Cart shutdown does not disable checkout writes against existing carts, and checkout shutdown does not disable cart edits. A checkout request without a cart needs both kinds of writes.

Reads, previously recorded outcomes and lookup-only reconciliation remain available to active grants. Internal reconciliation can recover retailer evidence for a revoked grant; shopper access remains denied. Reprovisioning from a valid token never reactivates a locally revoked grant. Provider-side revocation of an already issued JWT is not automatically synchronized: that live identity gate is still open.

For an unknown MCP outcome, retain its operation ID and use `recover_mutation` / `recent_operations`. For UCP, retain the client journal and choose **Recover original request** with the original guest capability/browser cookie (historical account-bound fixtures require the same account/client). Never change the original body/key, erase the journal or prepare another purchase to work around uncertainty. The client refuses redispatch after its 24-hour retry window. Expired/unknown requests require operator investigation and standard resource reads where an ID is known.

Fault injection is test-only: the release/UCP tests lose a response after commit and assert one durable retailer effect. No public fault-control route is enabled. `GET /admin/imports` supplies worker attempts/error codes and quarantined source IDs; dead import jobs require investigating the fixed source/mapping before enqueueing a new job.

## Back up the client journal

```powershell
pnpm release:journal-backup --output .cache/backups/client-2026-10-03.sqlite
```

Use a **new** filename. `--source` can select another existing journal. The command copies a consistent SQLite request snapshot, including original keys, bodies, timestamps and responses, with hashed guest cookie/CSRF metadata, without raw guest cookies, login sessions, access tokens or PKCE verifiers. It handles the source's WAL through SQLite rather than copying only its main file. Backups can still contain account ownership and one-time continuation references: keep them private and outside tracked documents. The cold PostgreSQL backup below also contains synthetic buyer/session records and requires private storage.

To restore the client, stop it, retain the existing journal as a private backup, and install the request backup as its configured journal file with no unrelated old WAL/SHM files. Restart and sign in again. Preserve the original UCP client ID and Auth0 subject; changing either changes ownership. Do not restore this journal against a freshly reset `dev:live` retailer.

## Isolated database restore

The executable proof is `pnpm release:verify`: it freezes both write capabilities, stops its API/retailer/pools and PostgreSQL, copies the **stopped entire cluster**, and restores that copy into a different directory/port. A running snapshot is refused. Both databases, retailer uniqueness records, middleware intents, UCP replay rows, grants, controls and job leases therefore come from the same cold point. It restores the independent request-only SQLite backup separately.

The drill starts the restored services with both database write switches still disabled. It recovers the uncertain UCP request with its original key, verifies exactly one corresponding cart effect and zero new dispatches, refuses prepared cart/checkout dispatch, retains catalog UUIDs, reclaims the expired worker lease and checks revoked access. This is a PostgreSQL 17 development cold-restore exercise, not a managed backup service, point-in-time recovery or a production RPO/RTO claim.

For a separately provisioned deployment:

1. Stop shopper traffic and both middleware write capabilities. Quiesce worker/API/client/retailer writes before taking a coordinated database and journal backup.
2. Restore into an isolated network/host. Retain the original private backup. Use compatible PostgreSQL binaries and separate database roles; never publish PostgreSQL or the retailer's internal bearer-token API.
3. Keep `MCP_COMMERCE_DEMO=disabled` and `UCP_COMMERCE_DEMO=disabled` during migration/inspection if the restored snapshot predates the switches. Apply the migrations and explicitly persist both switches as disabled before enabling any commerce routes. Defaults for missing control rows are enabled; an old snapshot is not automatically a freeze.
4. Use trusted internal reconciliation to compare persisted intents with authenticated retailer outcome lookup. Not-found after a lost response stays unknown; it does not authorize redispatch. Preserve revoked grants, original IDs/revisions and client request keys.
5. Reopen writes only after the uncertain operations are accounted for and the operator has reviewed the restored control/grant state. Test one synthetic owned purchase, then allow normal demo traffic.

The current `dev:live` command intentionally starts disposable databases. Restarting it is a new demo run, not persistent recovery. The separate-service setup in `README.md` is the path for persistent databases. The retailer now seeds hosted buyer setup when **either** protocol's commerce flag is enabled, so UCP-only deployments do not depend on the MCP flag.

## HTTPS and remaining operator gates

For the local browser acceptance, start the three HTTPS tunnels and follow `UCP_CLIENT_SETUP.md`: client 3200 first, its public profile check, then API/retailer via `pnpm dev:live`. Never restart the disposable stack during a purchase. A fresh stack is needed to load migration 004; start a new cart after that restart. `.env.example` lists variable names; retain secrets only in ignored local configuration.

Before a hosted release, the operator still needs to provision the TLS front end/domains, managed secrets, persistent separate databases/runtime roles, backup access, and issuer/client configuration. Verify public profile/readiness/challenge routes and the locked transport's TLS requirements against that deployment. Preserve the public Host header. Forwarded headers remain untrusted, so requests behind one proxy share its IP budget. Local HTTP tests and the load run do not prove deployed TLS, externally deployed isolation or Auth0 provider revocation.

## Actions and evidence to record

- Complete the remaining real UCP voucher → hosted confirmation → completed status, cancellation, journal restart and keyboard/pending-state acceptance in `GUEST_SHOPPING_TEST.md`.
- Capture explicit managed-identity tests with separate users/clients and provider revocation, using redacted outcomes. Automated local grant tests already pass; they do not substitute for provider behavior.
- Provision a persistent HTTPS demo deployment and repeat isolation/restore/load checks in its actual topology. Polling is the selected status mechanism; callback signature/inbox processing is not an exposed capability and has no measured callback result.
- Create a committed release revision and run CI when repository hosting is available. This working tree is still untracked; the evidence index records file hashes instead of inventing a commit.
- Retain redacted results in `RELEASE_EVIDENCE.md`. Capability set D remains incomplete until the actual remaining browser and deployment gates have evidence.
