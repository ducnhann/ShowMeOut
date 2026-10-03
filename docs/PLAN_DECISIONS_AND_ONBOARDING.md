# Onboarding readiness and cleanup — current summary

Updated 2026-10-03. [Full earlier assessment](history/PLAN_DECISIONS_AND_ONBOARDING_FULL_2026-10-03.md) preserves the original decisions/cleanup matrix; its missing-commit conclusion is obsolete. Use [CONTRIBUTING](../CONTRIBUTING.md) for setup, [developer ownership](DEVELOPER_OWNERSHIP.md) for assignment, [UI contracts](UI_CONTRACTS.md) for the presentation seam and [HANDOFF](../HANDOFF.md) for current progress.

## Readiness

- Baseline exists: f43032aa5fd915974386517318acc5f4df2c0753 on master, retaining the earlier 138-file/66-test snapshot. Subsequent uncommitted cleanup passed typecheck/contracts/demo and 68 tests; final edits passed typecheck and 20 affected tests. [Evidence](evidence/2026-10-03-codebase-cleanup.json) records the sequence. Fresh-machine setup and remote CI remain unverified.
- First independent task: product card/carousel/detail, existing variant selection and image fallback in new presentation/test files. Core owner publishes its narrow actual adapter type/fixtures before integration. No Auth0, model/payment credentials or live cart are needed for isolated rendering.
- Core owner retains main.ts/controller/session, API/retailer/UCP, shared schemas, dependencies and migration sequence. Separate branches/worktrees and scoped commits; coordinate shared files. Actual cart action token and Apps private bridge are unsettled, so full commerce independence is not claimed.
- Fresh frozen install on the second machine, actual guest browser/Claude and persistent HTTPS/Docker remain unverified. These do not prevent the bounded presentation work after its contract is published.

## Current decisions

Retain anonymous catalog/private guest resources, common core, retailer HTTP/mock authority, idempotency/lookup recovery/journal, hosted confirmation/polling and HTML. M1 metadata/reuse/result validation/payment corrections are implemented locally; explicit CLI model configuration and shared voucher logic were also corrected. M2 delivers UCP shopping/handoff; M3 Apps assists shopping and hands off; M4 adds UCP native sandbox checkout; M5 accepts browser/host and later release gates. Google-reference transfer and its local basket/wire translator remain outside scope.

Unpaid/deferred placement remains legitimate. Native sandbox payment needs server authority and duplicate/failure/unknown recovery. Provider-specific callback only if required; synthetic receipt does not prove real email. One mock retailer, supplied variant facts, approved images/fallback, finite voucher/shipping rules and minimal admin form suffice.

## Cleanup priorities

| Timing | Exact candidate | Reason and check |
|---|---|---|
| Before parallel integration | New product adapter/type + docs/UI_CONTRACTS.md fixtures | Stabilize bounded seam; core owner publishes it, presentation owner verifies IDs/escaping/fallback |
| Completed locally | apps/mock-retailer/commerce.ts; operations.ts; ucp-commerce.ts; affected tests | Qualified reuse with ownership/unique effects and terminal/body/snapshot/concurrent/unknown checks |
| Completed locally | packages/contracts/commerce.ts; apps/api/retailer.ts | Strict consumed reads/outcomes; malformed post-effect replies retain uncertainty |
| Completed locally | packages/contracts/ucp/manifest.json; runtime labels; CLI model configuration | Guest metadata/extensions and payment truth; frozen hashes unchanged; no assumed model default |
| Alongside M2/M3 | apps/demo-client/main.ts narrow renderer insertion; agent.ts/controller integration; server.ts/mcp-commerce.ts resource wiring | One central-file/dependency owner; actual provider/session/fallback checks before claims |
| Alongside M4 | finite retailer/core/UCP extensions; next migration/test sequence | Minimal fulfillment/server payment/review/reconciliation, not an engine/settlement product |
| Deferred | demo-client/auth.ts legacy fixtures; cross-app DB utilities; broad main.ts split | Reachable explicit legacy tests remain useful; no inspected runtime cycle/authority bypass warrants broad cleanup |
| Before public release | Edge/ingress, monitoring, retention and deployed restore/security | External setup in runbook; local quotas/load are insufficient for DDoS readiness |

The subsequent runtime cleanup is recorded in [current audit](IMPLEMENTATION_AUDIT_2026-10-03.md). Next feature work starts with reviewing the uncommitted changes and publishing the narrow product seam before M2; M3/M4 remain planned. Earlier documentation-only cleanup evidence and archives retain their dated scope.
