# Local release evidence — 2026-10-03

Historical account-bound milestone. The subsequent guest implementation and new source/load evidence are in [GUEST_RELEASE_EVIDENCE.md](GUEST_RELEASE_EVIDENCE.md).

Capability set D remains **incomplete**. The next human gate is the remaining real UCP browser checkout/cancellation/recovery journey. Local release work continued independently of that gate.

## Candidate identity

This is an uncommitted working tree; all project files remain untracked. No immutable release commit or successful remote CI run exists. [Source hashes](evidence/2026-10-03-source-hashes.json) identify the final local source snapshot. They exclude `.env`, `.cache`, credentials and private databases.

The UCP lock remains `2026-08-25`, upstream commit `cd78fb38e819de77d9b527d110476eccb876f1bd`, with the original 69 hashed artifacts. Its manifest SHA-256 is `49EC35EB6ECBD8C8DD5B23B2BDBF371F2489F816E902DFBB92B38D386991895E`. Contract validation passed; no schema release was re-locked.

The current production-plan file SHA-256 is `C0CBB042FB4ABB8AFDE19B6EF083943E516EB2B738418E68F7CD2ED67F94674B`. The older handoff's `FBBCF5F...` hash does not match this file, even after newline normalization. The file was not edited in this implementation turn. It already contains later public-catalog/polling scope text; the exact historical delta has no Git baseline here. Reconcile that planning-document provenance before attaching an immutable release, rather than asserting the older hash still matches.

## Verification

| Check | Result | Evidence / boundary |
|---|---|---|
| `pnpm check` | Passed | Strict TypeScript, including new release tooling |
| `pnpm contracts:check` | Passed | Locked artifact hashes, independent fixtures, composed mutation projections |
| `pnpm test` | 53 passed, 0 failed/skipped | Real temporary PostgreSQL/runtime roles; full existing MCP/UCP suite plus release and browser checks |
| `pnpm demo` | Passed, normal teardown | Retailer HTTP → mapping/import → official MCP client; synthetic JWT, not Auth0 |
| `pnpm audit --prod --audit-level high` | No known vulnerabilities found | Production dependency advisory check on this run |
| Shutdown controls | Passed | Cart/checkout independent, operator permission/input denial, prepared dispatch fenced, reads/reconciliation retained, append-only audit/RLS |
| Two API instances | Passed | Concurrent same-key requests produce one effect; 126 requests across both instances share the 120/minute budget |
| Cold database + journal restore | Passed | Isolated directory/port, running snapshot denied, both database write switches remain off, original request recovers with zero new dispatches, stable catalog IDs, expired worker lease reclaimed |
| `pnpm release:journal-backup` | Passed command smoke | Isolated fixture; new private file, request records retained, login sessions/tokens excluded |
| UCP-only retailer startup | Passed | Hosted buyer prerequisites enforced with MCP disabled |
| Browser basics | Automated checks passed | Pending recovery notice, sign-in identity, origin/CSRF, error focus, safe error categories, skip link/focus style; actual keyboard/rendering acceptance remains open |

Node/tsx contract, test and demo commands ran unshimmed in the authorized normal shell. The restricted shell's known account-lookup error remains an execution-environment limitation. Test-owned services stopped normally; no managed account, `.env`, tunnel or unrelated live process was changed. Local tests and load runs never use provider tokens or collect real funds.

## Declared load result

[Raw result](evidence/2026-10-03-load.json): ten concurrently scheduled shopper workflows for 600 seconds, paced at one journey per shopper per minute, on the declared 30-product/60-variant fixture. One API, one worker, one retailer, separate PostgreSQL runtime roles; background catalog refresh at five minutes. Hardware: Intel i5-14600K, 20 logical CPUs, approximately 16 GiB RAM, Windows x64, Node 22.14.0.

- 700 API requests; 100 confirmed journeys; exactly 100 retailer orders; zero HTTP/business errors.
- 200 catalog measurements: p95 **6.10 ms**, below the proposed 500 ms demo target.
- 100 authenticated checkout poll measurements: p95 **48.93 ms**.
- Two catalog imports, including the initial seed and the concurrent five-minute refresh.

These are loopback round-trip measurements with injected synthetic principals. Hosted confirmation uses the actual retailer handler through injection. They exclude provider login, browser/TLS/tunnel latency and a deployed network. The polling measurement is an on-demand read of already committed truth, not a background callback-processing latency or production SLA. No callback inbox is advertised, so there is no accepted-callback latency result.

The quick smoke also passed. An intentionally over-budget three-second run recorded HTTP 429 and `passed:false`, and the revised runner exited with code 1. That negative run is retained privately at `.cache/release/load-rejected.json`; it does not replace the successful default workload. The runner now explicitly preserves failed measurement exit status after embedded PostgreSQL cleanup.

## Actual-client evidence and remaining gates

| Gate | Current evidence | Next action |
|---|---|---|
| Claude/Auth0 hosted checkout | User confirmed 2026-10-02 | Retain a redacted transcript; exact `SAVE10` and explicit reconnect/recovery evidence can be extended |
| UCP/Auth0 login/search/cart | User confirmed 2026-10-03, before this release pass | Continue the remaining browser checklist below |
| UCP vouchers/hosted completion/cancellation | Automated handlers pass; live result not reported | User completes steps 2–6 in `UCP_COMMERCE_TEST.md` |
| Browser restart/pending/keyboard behavior | Automated persistence and markup checks pass | User verifies real controls, focus and original-key recovery after restarting only the client |
| Provider revocation / two users / two clients | Signed-claim, ownership and local revocation tests pass | Capture explicit managed-provider behavior; existing JWT revocation is not synchronized automatically |
| Deployed HTTPS / roles / backup | Local loopback and development restore pass | Operator provisions a persistent deployment and repeats checks there |
| Release revision / CI | Working-tree hashes only | Commit/review/host the repository and run CI; no commit/push was made here |
| Plan provenance | Current hash recorded above | Reconcile the historical planning-file hash without rewriting prior evidence |

See [the runbook](RELEASE_RUNBOOK.md) for commands, shutdown semantics, faults, journal backup, isolated restore and deployment requirements. See [the browser test](UCP_COMMERCE_TEST.md) for the immediate user steps. The independent full Order capability, real retailer/payment integration, Google admission and production activation remain outside this validated synthetic interface.
