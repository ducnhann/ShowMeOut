# Plan decisions, cleanup and onboarding readiness — 2026-10-03

**Scope:** Revision 4 follow-up, planning/onboarding/evidence only. No feature, runtime cleanup, migration, dependency, private environment, service, deployment or Git commit change. [Production plan](../RETAIL_COMMERCE_MIDDLEWARE_PRODUCTION_PLAN.md) and [phased plan](../SHOWMEOUT_PHASED_IMPLEMENTATION_PLAN.md) are now revision 4.2. Use [contribution setup](../CONTRIBUTING.md), [ownership](DEVELOPER_OWNERSHIP.md), [minimum UI contracts/examples](UI_CONTRACTS.md), [audit](IMPLEMENTATION_AUDIT_2026-10-03.md) and [protocol research](PROTOCOL_RESEARCH_2026-10-03.md).

## Workspace inspection and evidence

No repository/ancestor AGENTS.md or CLAUDE.md was found. Git has unborn `master`, no HEAD/log, an empty index, all project files untracked, and one worktree. Empty staged/unstaged diffs therefore do **not** mean a clean or committed implementation. There is no tested baseline SHA. Nothing was stashed, reset, cleaned, committed or pushed.

Before edits, 138 runtime/contract/test/migration/config source hashes and both revision 4 plan hashes matched the preceding audit snapshot. No other active ShowMeOut chat was visible in the app inventory; external-editor activity cannot be ruled out by that inventory. The research agent owned only the research document and finished before other document integration. No observed overlapping runtime work was touched. With no commit there is no suitable baseline for a managed branch/worktree; authorized document changes were made in place. Stop/coordinate if new overlapping work appears.

Fresh checks on the unchanged implementation: `pnpm check`, `pnpm contracts:check`, `pnpm test` (**66 passed, zero failures/skips; 15,466.2176 ms**) and `pnpm demo` passed. The normal-shell execution handled the previously established restricted Windows tsx launch issue. Node 22.14.0/pnpm 11.19.0 were read locally. Existing installed dependencies worked; fresh installation, other OS/runtime versions, Docker setup, full HTTPS services, actual model/Apps/Claude/browser acceptance, remote CI and deployed/provider checks were not rerun. Read-only Docker daemon access failed in this shell. No live load result is inferred. [Follow-up evidence](evidence/2026-10-03-onboarding-review.json) records the exact boundaries and unchanged-source verification.

## Rechecked audit conclusions

| Conclusion | Disposition after source recheck | Evidence / implication |
|---|---|---|
| Public catalog with private guest resources | Confirmed | API server public MCP/admin discovery separation; guest proof and common ownership checks retained |
| Common MCP/UCP core and real retailer seam | Confirmed | Both protocol handlers use `apps/api/operations.ts`; `retailer.ts` calls authenticated HTTP, not retailer DB |
| Durable intent/retry/recovery/journal | Confirmed | Original-key/hash/lookup-only unknown recovery and client journal; existing lost-reply/restore tests pass |
| New conversion key always conflicts | Confirmed current defect relative to qualified reuse requirement | Mock cart-active check/unique constraint plus 409 assertion in `tests/ucp-commerce.test.ts`; immutable source mandates incomplete reuse, not blanket reuse |
| Retailer results are strictly validated | Outdated/unsupported assumption | `RetailerOutcomeSchema` checks status then passthrough; getCart/getCheckout/getOrder only check object truthiness/type. Consumed identity/money/lines/URL semantics are not validated there |
| Completed order proves payment | Outdated claim | Hosted confirm inserts a placed order; current flow has no payment. Valid unpaid placement remains supported; native payment is new |
| Full UCP cart editing is Google Cart support | Outdated claim | Current route edits retailer carts; current Google docs describe create-only one-way transfer |
| Browser legacy OAuth unexpectedly runs in normal guest CLI | Not confirmed; retain legacy test path | main selects guest handlers; login registers only with options.login and no guest flag. Direct account options/tests remain reachable |
| Runtime dependency cycle blocks UI work | Not found in bounded inspection | Static relative-import scan of 44 source files has no cycle; type-only references excluded. Central main.ts coupling is the actual parallel-edit obstacle |
| Apps dependency/host/session support works | Unverified | Candidate peer ranges match; no installed resource/render/session spike or intended-Claude result |
| Synthetic receipt would prove real email/full conformance | Unsupported | Representation is future mock evidence only; actual external delivery/conformance stays separate |

## Decision matrix

Categories describe the action, not whether the feature is already implemented.

| Decision | Category | Implementation treatment / acceptance |
|---|---|---|
| Anonymous approved catalog, scoped private guest resources and protected operators | retain code | No shopper OAuth restoration; owner checks before every read/reuse/replay |
| Common operations, retailer HTTP/mock authority, journal, HTML and polling | retain code | Reuse existing seam; preserve meaningful safety tests |
| Custom MCP prepare/execute/recover | retain code | UI/controller may orchestrate steps; UCP-over-MCP is not required |
| Checkout conversion/reuse | modify code | M1 state/owner/input fixtures; atomic one-checkout constraint retained |
| Strict consumed retailer outcomes/reads | modify code | M1 reject malformed identity/currency/status/revision/lines/totals/URLs; preserve unknown outcome after uncertain dispatch |
| Stale application auth metadata/current no-payment claims | modify code | M1 manifest/current UI corrections only; frozen upstream bytes unchanged |
| Unpaid/deferred orders are automatically bugs | modify plan | Preserve legitimate no-payment placement; distinguish payment state and wire conformance |
| Every status channel needs webhook/inbox | modify plan | Keep authenticated polling/mock lookup; provider-specific callback only when required; Google production webhook gate separate |
| All future payment/contracts before shopping UI | modify plan | M1 corrections → M2 current-commerce UI → early M3 Apps → M4 native → M5 acceptance/release gates |
| Direct UCP retailer-cart editing | retain code | Common cart for hosted handoff or native sandbox checkout |
| Google-reference local basket transfer | modify plan | Removed from current scope by the user; no transfer milestone or separate basket requirement |
| UCP protocol implementation | retain code | Retain pinned 2026-08-25 for hosted and native sandbox modes; no Google wire translator planned |
| Real Google integration | unverified | Outside current delivery scope; any future integration still needs actual ownership/authentication design |
| Pinned Apps compatibility/session spike | unverified | M3a test ext-apps 1.7.5 + SDK 1.30.0; peer ranges are not rendering/session proof |
| MCP Apps carousel/detail/selection/cart/vouchers/handoff/fallback | extend scope | M3b after spike; no in-Claude purchases |
| Integrated UCP chat/products/cart/vouchers/handoff | extend scope | M2 uses real UCP traffic/current commerce, shared controller and configured model |
| Native UCP fulfillment/review/payment/order | extend scope | M4 deterministic handler verified server-side; duplicate/failure/lost-reply reconciliation |
| Minimal admin form/fixture facts/images/finite rules/status | extend scope | One mock retailer; existing protected APIs; no engine/reservations/global accounts/full portal |
| Native payment/provider, model availability, actual host/browser/release | unverified | Separate local, external-host, public-release and real-provider gates; no source-only acceptance claims |

## Checkout reuse policy to implement in M1

The immutable [cart source](https://github.com/Universal-Commerce-Protocol/ucp/blob/cd78fb38e819de77d9b527d110476eccb876f1bd/docs/specification/shopping/cart/index.md#L55-L75) requires return of an existing incomplete checkout for cart_id. Its prose does not enumerate every status. These are the **selected demo policies**, to be tested before code changes, rather than invented upstream requirements. They preserve current one-checkout-per-cart uniqueness.

| Case | Intended behavior and proof |
|---|---|
| Same key, identical original body | Replay original result with current ownership/grant validity; no effect. Unknown original result uses original-key recovery |
| Same key, different body | 409 payload conflict before reuse/effect, even if overlapping fields would otherwise be ignored for conversion |
| New key, same owned cart, eligible unexpired incomplete checkout | Return existing checkout ID/state, never insert another. Demo requires_buyer → requires_escalation is eligible while unexpired/uncanceled and its cart linkage/authoritative snapshot remains consistent. Record this deliberate interpretation; literal incomplete is separately tested |
| New key with overlapping lines/discount fields | Cart contents take precedence as pin requires; ignore overlapping conversion fields. This is distinct from altered-body replay |
| Foreign owner or wrong protocol/client scope | Existing denial before looking up/returning resource; no information/proof transfer or new effect |
| Canceled/expired cart or checkout | Do not reuse/revive or mint a replacement on the same historical cart. Report the terminal/expired state; an explicit new cart/purchase creates a new linkage. Owned GET/recovery may return safe historical state where permitted; live conformance expiry mapping is tested separately |
| Completed checkout | Do not convert it again. Provide owned status/recovery via the existing read path; another purchase needs an explicit new cart. No payment inference |
| Cart snapshot/revision changed since conversion | Do not unconditionally reuse stale totals. Validate linkage and load the current authoritative checkout/cart; unchanged relationship can return current state, otherwise surface a state conflict and require explicit reconciliation/review. No silent replacement, repricing by frontend or second checkout |
| Conversion unknown/in flight | Recover/observe original conversion before new dispatch; distinct request keys converge through atomic uniqueness. Absence while delayed commit is possible is not safe failure |
| Future ready_for_complete/complete_in_progress | No blanket eligibility assumption. Define affected state policy when M4 introduces it; never restart completion/payment via conversion |

Do not refresh expiry or reissue/redeem the one-use continuation merely to satisfy conversion reuse. Returning the existing resource does not bypass retailer guest/buyer binding, revision review, ownership or confirmation.

## Cleanup checklist

No runtime cleanup was performed. Priorities: P0 concrete onboarding/safety obstacle; P1 alongside relevant feature; P2 deferred until justified. Marked documentation work is complete in this task; source candidates remain planned.

| Timing / priority | Exact files or candidate | Reason / bounded action | Risk and verification |
|---|---|---|---|
| Before onboarding, P0 | Git index/initial baseline; README.md, CONTRIBUTING.md | No committed tree to clone. Review intended files/private exclusions, create owner-controlled baseline and record SHA/checks; not done here | Do not commit others' unfinished work. Fresh checkout + frozen install/check/contracts/test/demo; first remote CI remains separate |
| Before onboarding, P0 — docs done | Both root plans, docs/IMPLEMENTATION_AUDIT_2026-10-03.md, README.md, docs/IMPLEMENTATION_STATUS.md, docs/RETAILER_CONTRACT.md | Old sequence gates all payment before UI; unpaid/Google/metadata claims confuse current behavior. Revised current docs; retain clearly marked history | Link/milestone/fixture checks; current behavior remains truthful; do not alter historical evidence/frozen artifacts |
| Before onboarding, P0 — docs done; executable seam pending | docs/UI_CONTRACTS.md, docs/fixtures/*.json, docs/DEVELOPER_OWNERSHIP.md; future narrow type adapter | Agree product props/actions/images and exclusive file ownership. Do not give both developers main.ts/lockfile/contracts | Validate examples against current independent fixture; A publishes actual narrow type before integration; no competing wire schema |
| Before mutation UI, P0 — M1 | apps/mock-retailer/commerce.ts, apps/api/operations.ts, apps/api/ucp-commerce.ts, tests/ucp-commerce.test.ts, tests/guest-shopping.test.ts | Correct qualified conversion reuse/order/input policies; keep atomic uniqueness and scope checks | Existing 409 test protects old behavior but needs precise replacement. Concurrent new keys, foreign/expired/terminal/changed body and delayed commit effect counts |
| Before mutation UI, P0 — M1 | packages/contracts/commerce.ts, apps/api/retailer.ts, affected operations/translators/tests | Strictly validate fields actually consumed. Currently status-only passthrough/object reads can accept wrong resource or malformed totals | Reject arrays/wrong ID/linkage/currency/unsafe amounts/status/revision/lines/URL. Post-effect invalid reply stays uncertain; verify no unsafe retry or fabricated facts |
| Alongside M1, P1 | packages/contracts/ucp/manifest.json; current rendered labels if misleading | Correct application-owned OAuth metadata/no-payment terminology; manifest also indexes immutable artifact hashes | Change only stale application fields; contracts:check/hash verification; no upstream schema edit |
| Alongside M2, P1 | apps/demo-client/main.ts; new presentation directory; agent.ts; docs/UCP_CLIENT_SETUP.md; .env.example | A integrates bounded renderer/shared controller; replace unverified model default only with configured verified provider policy | Preserve guest/login selection, cookie/CSRF/journal and real UCP. No provider call/default availability proof yet; record it |
| Alongside M2/M3, P1 | apps/api/server.ts, mcp-commerce.ts; new view/resource adapters; package.json/pnpm-lock.yaml | Preserve custom tools; add structured result/resource seam after pinned compatibility spike | One dependency owner; test host + Claude session/CSP/reload/fallback; no secrets or promised purchases |
| Alongside M4, P1 | mock commerce/hosted modules; finite internal/UCP contracts; next owned migration/test sequence | Minimal fulfillment/payment/order/receipt extension only when affected; no premature full-engine design | Native failure/duplicate/lost-reply/restart tests and server authority; no claimed real email/conformance |
| Deferred, P2 | apps/demo-client/auth.ts, legacy branches in main.ts, tests/ucp-client.test.ts and account-bound commerce fixtures | Still reachable under explicit legacy options and useful for ownership regression; not unexpectedly active in guest CLI | Retain until call sites/tests no longer needed. Do not delete by name/age alone |
| Deferred, P2 | apps/api/db.ts utility shared by worker/mock main; API server/job imports; whole main.ts split | No static runtime cycle or authority bypass found; directory tidiness is not an onboarding blocker | Only extract a small renderer when integration needs it. No broad move/rename/framework/formatting campaign |
| Separate release gate, P0 before public traffic | docs/RELEASE_RUNBOOK.md; actual edge/ingress/retention/deployment infrastructure | Passing local quotas do not prove public DDoS readiness; current fixed-port/local credentials are demo setup | External provisioned edge/restricted origin, tuning, monitoring, deployed restore/load/TLS/RLS. Does not block isolated product rendering |

No conflicting normal entry point, unsafe newly introduced example secret, failing baseline check or actual runtime dependency cycle was found. Current loopback fixed database passwords are labeled development-only; changing them into production defaults is forbidden by the documented setup. Naming differences between canonical variant IDs, retailer source IDs, wire statuses and UI labels are documented in UI contracts instead of broadly renamed.

## Ready for onboarding assessment

**Not yet ready for clone-based two-developer contribution.** The immediate blocker is the missing reviewed commit, not a broad refactor. The product presentation assignment is bounded and selected, but the executable narrow adapter type still needs its core-owner integration commit.

| Readiness item | Current result | Minimum action |
|---|---|---|
| Usable tested baseline commit | Fails: no HEAD, all files untracked | Owner creates reviewed initial commit; record actual SHA and passing checks |
| Reproducible setup | Account-free commands passed on installed Windows environment; fresh install/other machine unverified; persistent Docker/HTTPS source-inspected only | New developer runs frozen install/checks/demo from baseline; no real credentials needed for first task |
| Relevant baseline checks | Pass: typecheck, locked contracts, 66 tests, public MCP demo | Preserve results for the chosen commit; remote CI not assumed |
| Stable assigned-task contracts | Product props/actions/examples selected in docs using existing validated catalog; executable adapter pending. Cart/session/Apps still partially unsettled | A publishes narrow type/fixture commit; product renderer can be developed against doc shape, reconciled before integration |
| Separation from active work | One checkout, no other active chat observed; all work uncommitted. No overlapping runtime edits performed | After baseline use separate branches/worktrees and exclusive ownership; inspect status before work |
| Bounded independent task | Pure product carousel/detail/known-variant selection/fallback with local fixtures is defined | B owns new presentation/test files; A owns main.ts integration. Full commerce UI independence is not claimed |

Smallest next action: the repository owner reviews and creates the initial tested baseline commit, then records its SHA. Publish the narrow product adapter/fixtures and hand the second developer the isolated product-presentation task. M1 core fixes can proceed on the existing developer's separate branch; native payment or public deployment setup is not required for that bounded task. This task deliberately leaves source cleanup and implementation for separately authorized work.
