# Jarvis delivery board

Created 2026-10-14. Product baseline: `3a5b71ac97168d2ac1a5e3c505fe39062db4bf74`, pulled from origin/master. These task packets supersede conflicting historical M2/M4 and two-developer assignments for this MVP only. Existing security/protocol guarantees still apply.

## Sessions and authority

| Role | Thread | Worktree / settings |
|---|---|---|
| Jarvis, planner and gate owner | 01a13833-44bd-7060-ad68-1ab35d315509 | Primary checkout; documents and orchestration only |
| Coder | 01a13836-8b57-7693-a88b-276c7c42e8c1 | C:/Users/Admin/.codex/worktrees/f017/ShowMeOut; gpt-6.1-sol, medium; one GOAL per assigned task |
| QC | 01a13836-8b57-7693-a88b-27491dba35d7 | C:/Users/Admin/.codex/worktrees/488c/ShowMeOut; independent review; no product fixes |

The human requested autonomous Jarvis → coder → QC → Jarvis delivery, no scheduled monitoring and no product code in Jarvis. Initial child-origin messaging was rejected by automatic approval review. The human subsequently authorized reporting directly in the coder chat and its A1 report successfully arrived at Jarvis. Use native task/report messages where authorized; fallback is committed reports and final answers read by Jarvis. Do not repeat rejected sends or ask for authorization already given. No cron/heartbeat/polling service.

Each task gets an immutable commit and its own QC verdict. QC reviews the exact commit in its worktree, never the coder's moving working directory. Jarvis accepts the task or sends a bounded correction before releasing the next task. Never mark a skipped required check PASS.

## Queue

| ID | Deliverable | Plan | AC | State |
|---|---|---|---|---|
| P0 | Runtime/dependency baseline and per-worktree graph readiness | tool setup | P0 | PASS; independent QC report 1bad4e0; both worktrees 97 tests passed |
| A1 | Structured shopping instructions and bounded typed agent turn | ucp-agent, Task A1 | A1 | ACCEPTED at 36b6cc78; QC PASS 0567a552; independent focused24/full115 passed |
| A2 | Chat shell and compact validated UCP catalog UI | ucp-agent, Task A2 | A2 | ACCEPTED at 1a8dd931; QC PASS 7b656a8a; independent focused14/browser checks passed |
| A3 | Direct cart/voucher/hosted checkout/recovery and shared chat state | ucp-agent, Task A3 | A3 + A3-fix1 | ACCEPTED at corrected final 8baccedd; independent QC PASS 98eca8fb; original FAIL f4008696 resolved and preserved |
| R1 | Read-only PostgreSQL catalog adapter and constrained mapping | retailer-onboarding, Task R1 | R1 | ACCEPTED at 33e2e22a; independent QC PASS df5cbc14; focused29/check/contracts and own DB/HTTP probe passed |
| R2 | Protected retailer portal and onboarding workflow | retailer-onboarding, Task R2 | R2 + R2-fix1 | Local implementation ACCEPTED at cb72eb0b; independent QC PASS 8d7facbd; real Auth0 release gate remains external BLOCKED |
| R3 | Retailer-owned checkout requirements and mandatory storefront login | retailer-controls, Task R3 | R3 | ACCEPTED locally at 1909a9c4; independent QC PASS 72557133; focused39/full143/browser passed |
| R4 | Enforced channel controls and synthetic sales dashboard | retailer-controls, Task R4 | R4 | ACCEPTED locally at a92a381a; independent QC PASS 5c5f520e; focused30/full150/browser passed; middleware007 required |
| QF | Whole-MVP regression and UI acceptance | acceptance run | QF + fixes | ACCEPTED locally at 1122cef1; independent QC PASS 851d2296; fresh175tests/check/contracts/frozen install; external live release BLOCKED |
| UI1 | Collapsed grouped web-agent activity and reviewed catalog screenshots | web-agent-activity | UI1 | ACCEPTED locally at 4e25b98f; independent QC PASS 20c9c3fc; focused27/browser passed; desktop/mobile images reviewed |
| UI2 | Horizontal catalog product scrolling | horizontal-catalog | UI2 | Independent QC active at 7d0ffed3; source b44c5b5f; coder focused29/native scrolling/browser passed; reviewed images pending |

UI1 source/tests/browser harness: `c80e612eea8c326dc34d5e36c9ac80305989c89f`; accepted final/report/evidence: `4e25b98f3ed3cdcbdc2f794a5487dcab7f244cc3`, base accepted MVP `1122cef1a8fac212d9b71d3d4a5d5e8805e206a0`. Independent QC PASS `20c9c3fc320e9d1fdb770fd3982e7b4f4730554f`: focused27/check/contracts, native keyboard grouping, real local UCP/retailer product actions and320/768/1440 browser checks passed. Jarvis visually reviewed QC's own `output/playwright/qc-ui1/catalog-collapsed-1440.png`, `catalog-expanded-1440.png` and `catalog-collapsed-320.png` for human delivery. Prompt: Find shirts and jeans, with available sizes and prices. Synthetic four-product catalog and injected model are labeled. Current desktop grid/mobile stacked layout remains for image review; horizontal scrolling is queued separately.

Plans: [UCP agent](../superpowers/plans/2026-10-14-ucp-agent.md), [retailer onboarding](../superpowers/plans/2026-10-14-retailer-onboarding.md), [retailer controls](../superpowers/plans/2026-10-14-retailer-controls.md).
Spec: [MVP design](../superpowers/specs/2026-10-14-agent-retailer-mvp-design.md).
AC files: `docs/jarvis/ac/<ID>.md`. Reports: `docs/jarvis/reports/<ID>-coder.md`, `<ID>-qc.md`. [Workflow](WORKFLOW.md).

## Baseline findings

- MCP instructions already exist in `apps/api/server.ts:mcpInstructions` and commerce tool descriptions. Tool `outputSchema` validates Apps display data. This is guidance, not a guarantee of external Claude behavior.
- `apps/demo-client/agent.ts` has a short read-only Gemini system instruction and bounded search/detail loop. It is CLI-only and requires an explicitly configured GEMINI_MODEL; preserve that rule.
- `docs/SHOPPING_AGENT_RESPONSE_GUIDELINES.md` describes fuller target behavior but is not loaded as a comprehensive runtime prompt.
- UCP HTML search/cart/recovery works; integrated chat does not exist. UCP translation drops explicit options/seller metadata currently present in MCP.
- Mapping is fixed retailer-rest-v1; onboarding portal, configurable checkout policy and channel exposure policy do not exist.
- QC preflight ran dependency-free view/search tests: 23 passed at pinned baseline. Full suite/live Gemini/real Claude not verified in this planning chat.
- Tool installation: [verified setup](CODEBASE_MEMORY_SETUP.md).

Planning packet: dbac368 plus whitespace correction f424246. QC plan-readiness PASS; independent P0 PASS report commit `1bad4e0707338b7b8577e53da7d525529022c00e`. A1 accepted at corrected final `36b6cc7804085cabf0fd5d0e5dde68ee53e0f085`, QC PASS `0567a552967915813ddc6c9283a208802092a847`. A2 accepted at corrected final `1a8dd931caa5f24453ee095e33b1b3a44bde690f`, QC PASS `7b656a8aff598c671ce74851de76f34f8a36100f`; original FAIL evidence remains at `1448ada4a6498be60b65cd41f1adb30441f3d7ae`. A3 correction source `0087841adb21aa485f5fb1ce8e17ad7932308fdd`, accepted final/report `8baccedd5f44bba7e0bfaa259584004f41b51c0b`; independent QC PASS `98eca8fb2dc960c02aee8ca5b22b58b6973bf0b`. Original A3 reports preserve the initial finding and its resolution. Migration `006-ucp-revisions.sql` must be applied before this API version. Product implementation remains in the coder worktree. Native report messages and direct reads coordinate the workflow; messages contain work/review reports, never receipt-only notices.

## Autonomy boundaries

Use the spec's documented MVP defaults; do not reopen reversible implementation choices with the human. New authentication/payment providers, native payment, public deployment and live merchant data are outside this packet. User-requested deployment must still pass the tool and release gates. Report material external blockers and keep independent work moving.

A3 independent review at `6cbc8a44c86dd0a1c7c16d321dc47c0558a564d5` failed required A3-08 only: hosted confirmation consumed the shop tab. QC report/evidence: `f400869638fc30dc034273fbdeb695b56e196236`. Correction [A3-fix1](ac/A3-fix1.md) added safe, announced new-tab navigation and browser proof through root/legacy checkout. Independent QC PASS `98eca8fb2dc960c02aee8ca5b22b58b6973bf0b`; accepted final `8baccedd5f44bba7e0bfaa259584004f41b51c0b`. Original fail and focused31/full124/check/contracts results remain attributed to their exact SHAs.

A3-fix1 source/tests/docs/browser evidence: `0087841adb21aa485f5fb1ce8e17ad7932308fdd`; final/report: `8baccedd5f44bba7e0bfaa259584004f41b51c0b`; QC PASS: `98eca8fb2dc960c02aee8ca5b22b58b6973bf0b`. Three announced safe new-tab links preserve the originating shop through root/legacy handoff and legacy retailer-order navigation. Independent Edge/local HTTP verified status refresh through both entries without URL/history navigation. Focused31, view5, typecheck and contracts passed; full124 applies to the original A3 SHA. Migration006 remains required.

R1 source/tests/docs/evidence: `e8caa1299d6fc385fcb94fcfe9fe35fc214db97d`; accepted final/report: `33e2e22a401997cc303e07b18a1bc3e660cea57c`, base accepted A3 `8baccedd5f44bba7e0bfaa259584004f41b51c0b`. Independent QC PASS `df5cbc1425a5102b514054b9a9fdbd6fa810e041`: all ten AC rows, focused29/check/contracts and independently authored PostgreSQL/HTTP probe passed. Reference adapter snapshots are process-local; restart requires full snapshot retry, and publisher revision must advance atomically with catalog edits. Production grants/source setup and HTTPS proxy remain unverified. Migration006 remains required; R1 adds no migration/dependency. R2 is released from this accepted final.

R2 source/tests/docs/browser evidence: `68727d7c21d29b21911dc82fda678c603d90e515`; final/report: `089ed29a46466d3a67ef306b574c155c17762bf2`, base accepted R1 `33e2e22a401997cc303e07b18a1bc3e660cea57c`. Independent QC FAIL `eed5920f104ed11bcb166163b24a3335dd9c8f89`: a valid 100-row source preview serialized to 388025 bytes, exceeding the portal's 262144-byte limit and preventing approval. Other local checks, focused27/full135/check/contracts and independent browser onboarding passed on that SHA. [R2-fix1](ac/R2-fix1.md) requires bounded projection and a real wire-budget regression through import; R3 stays gated. Real Auth0 login/callback/logout remains externally BLOCKED by missing deployment/client credentials. No dependency/migration/deployment added.

R2-fix1 source/tests/evidence: `3aef750f39632eb945d47a0c53fa16442aedf72e`; accepted final/report: `cb72eb0bf5d3fc391d59e126ffcdb03e364a62a2`; independent QC PASS `8d7facbdb54485115f89dafc2990354bb91b6c26`. QC independently reproduced the original 388025-byte failure and verified 13546-byte/204764-byte corrected previews under the unchanged 262144-byte cap, full canonical import, focused29/check/contracts and Edge320/768/1440. Parent R2-04 is resolved and the local implementation accepted; real Auth0 login/callback/logout remains a separate external BLOCKED release gate. Prior full135 remains original-SHA evidence. R3 proceeds from this accepted final.

R3 source/tests/docs/evidence: `2af8d6b32ae4a4a8e73644bafb056a0fde37254c`; accepted final/report: `1909a9c465f52e2610ad4126206ba46cc54ed7e6`, base accepted R2 `cb72eb0bf5d3fc391d59e126ffcdb03e364a62a2`. Independent QC PASS `72557133138f5751712727fc0d76cf8eafabbcc4`: all ten AC rows, focused39/full143/check/contracts and independent redacted browser journeys passed. Real PostgreSQL policy/session lock races denied stale confirmations with zero orders. Apply retailer-only `005-retailer-checkout-policy.sql`; middleware005/006 remain unchanged. R4 is released; its middleware migration is007 per current primary plan. Live Auth0 remains a separate external BLOCKED release gate.

R4 source/tests/docs/evidence: `53c5a1c61511451923911db2c0bb0045a9b961cb`; accepted final/report: `a92a381a58d4dfc209acd38622d37e792d03ed96`, base accepted R3 `1909a9c465f52e2610ad4126206ba46cc54ed7e6`. Independent QC PASS `5c5f520eba754674924b126974197f5d54751ad6`: all twelve AC rows, focused30/full150/check/contracts and independent Edge320/768/1440 MCP/UCP gating/order/metrics passed. Apply middleware `007-retailer-settings.sql`; existing middleware006 and retailer005 retained. QF whole-MVP acceptance is released on this integrated final; no product changes authorized during QC. Live Auth0/provider/Claude-host checks remain separate external gates; no deployment.

QF independent FAIL `d786318434dba50b8151f4dc9bb21658504302b7` at integrated final `a92a381a58d4dfc209acd38622d37e792d03ed96`: one P2/QF-F1. The demo client treats authoritative403/channel_disabled as uncertain, keeping its journal pending and blocking owned cancellation after checkout rejection. Server policy correctly admits zero new effects. Fresh frozen install/check/contracts/full150, stdio17tools and other integrated local checks passed; they do not override failed QF-06/07. [QF-fix1](ac/QF-fix1.md) gates shared response classification, true-uncertainty regressions and corrected whole-MVP acceptance. External Gemini/Auth0/Claude-host gates remain BLOCKED; no release/deployment acceptance.

QF-fix1 source/tests/evidence: `0432f382af4bf53d4e35bff3c605b43e111d51fb` (product fix `325f1bde07d0d3ef5750131406fadca3e365799b`); final/report: `1d7566024247a1427a86eb461090e3f9a4bfac96`. Independent QC `9b3108bb9bee21258018181927684b016bc794de` verifies F1 resolved: exact rejection, restart/original-key recovery and cancellation while disabled, focused62/full171/check/contracts/frozen install and integrated browser320/768/1440 passed. Whole-QF still FAILS new P2/F2: unavailable source falsely says no import has been reported successful beside persisted successful catalog state. Adapter four-snapshot capacity/expiry is separately expected and unchanged. [QF-fix2](ac/QF-fix2.md) gates a copy-only correction and final local acceptance. External live gates remain BLOCKED.

QF-fix2 source/regressions/harness: `df9f7c8073004efa642cc627babcf809fc434ded`; accepted final/report/evidence: `1122cef1a8fac212d9b71d3d4a5d5e8805e206a0`. Independent QC PASS `851d2296f098dc52ffea0bd8b5145f6a9e640a76`: no remaining local finding; frozen/check/contracts/full175 and focused9 passed freshly, with12independent affected-state viewport checks. Prior integrated/F1 proof is carried only with exact original SHA attribution and verified copy-only delta. Jarvis accepts the local MVP; external live release remains BLOCKED. [Delivery and remaining gates](DELIVERY.md). No deployment or further coding task.
