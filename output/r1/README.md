# R1 evidence

`focused.txt` is the exact final required test output. `services.json` extracts its two sanitized real PostgreSQL/HTTP fixture configurations and observed boundaries; no connection strings, passwords, bearer/session headers or buyer data are exported. The reproduction is the committed tests plus the normal isolated migration helper, with approved local-service execution:

`pnpm exec tsx --test tests/retailer-adapter.test.ts tests/catalog.test.ts tests/integration.test.ts tests/retailer.test.ts`

The adapter tests create real PostgreSQL tables/public views and SELECT-only roles, perform actual authenticated HTTP snapshots, edit the database between pages, exercise concurrent capacity/expiry/forged cursors/exact10000 rows/over-limit/oversized rows/precise numeric text/empty publication and role denial. The end-to-end case uses separate catalog and commerce credentials, protected HTTP preview→approval→import, the existing worker, actual compatible UCP cart creation and confirmed unsupported-ID rejection. Fixture services close and remove only their generated PostgreSQL directories.

`graph-coverage.json` records Codebase Memory project/freshness diagnostics. Existing symbols/callers were navigated graph-first; new adapter files/test were not tracked in that generation and changed existing files reported metadata_changed. Direct source/Git and executed checks establish evidence. Caveman compression attempts failed closed with ratio0/no recovery handle; originals stayed available. Uniform path summaries were losslessly encoded as TOON (1037→690bytes); full original diagnostics are retained here. No graph/plugin repository was changed.

R1 is a service/database task, so no new browser interface or screenshot acceptance is claimed. Portal work remains R2. Existing API migration006 is used; R1 needs no new migration or dependency. Actual external retailer deployment/credentials/proxy remain a separate acceptance boundary.
