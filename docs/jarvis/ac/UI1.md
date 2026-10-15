# UI1 acceptance — grouped agent activity and catalog images

Plan: `docs/superpowers/plans/2026-10-15-web-agent-activity.md`. Base: `1122cef1a8fac212d9b71d3d4a5d5e8805e206a0`. This task changes the UCP web agent; horizontal product scrolling remains queued.

- [ ] **UI1-01** One compact native disclosure per completed assistant turn with catalog reads, closed by default; multiple reads are grouped, not rendered as separate verbose transcript blocks. Zero-read greeting has no empty disclosure. Counts/tool labels derive from validated stored reads and distinguish search/detail honestly.
- [ ] **UI1-02** In-flight chat has one compact truthful working status; final answer and product results appear outside the collapsed activity. No fake live tool progress, raw reasoning/prompt/JSON, private capability, buyer data or new streaming protocol.
- [ ] **UI1-03** User can expand/collapse by keyboard; screen-reader semantics and focus remain usable. Search/detail/empty-result/escaped malicious labels render safely. Chat failures and commerce pending/rejection/recovery status remain visible and accurate.
- [ ] **UI1-04** Current grouped catalog products, images/fallback, known options/detail/back/select/add and server-authoritative state still work. No horizontal-rail work, protocol/migration/provider/dependency or repository-tool reconfiguration.
- [ ] **UI1-05** Focused renderer and relevant chat/agent checks, typecheck, contracts and diff checks pass. Actual local HTTP/browser confirms collapsed/expanded activity and product interactions at320/768/1440, including ordinary zero-read chat and unavailable/error state. Any synthetic model seam is labeled.
- [ ] **UI1-06** Independent QC supplies final desktop collapsed, desktop expanded and mobile collapsed catalog screenshots with actual prompt/configuration/viewport notes, no private data, clear product layout. Reports `UI1-coder.md`/`UI1-qc.md` identify exact base/source/final/QC SHAs, commands, AC verdicts and image paths. Jarvis reports reviewed images to the human. Live Gemini/Auth0/Claude gates remain separate from this local UI proof.

Preserve accepted MVP privacy, CSP, ownership, CSRF/origin, idempotency, uncertain-outcome recovery, channel policy and retailer authority. Any required failure blocks acceptance; only Jarvis releases the next task.
