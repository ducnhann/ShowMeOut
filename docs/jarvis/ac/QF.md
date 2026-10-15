# QF acceptance — Final independent MVP acceptance

Spec: [MVP design](../../superpowers/specs/2026-10-14-agent-retailer-mvp-design.md).
Workflow: [immutable review gate](../WORKFLOW.md). Every row is required unless explicitly marked external. QC must map each row to independent evidence and PASS/FAIL/BLOCKED.

This is read-only QC acceptance of the integrated accepted coder SHA. A new coder report is not required for this run; if QC finds a defect, Jarvis assigns a separate correction before repeat acceptance. Distinguish local MVP acceptance from external live-provider/Auth0/Claude-host release gates.

- [ ] **QF-01** QC reviews exact accepted integrated source SHA, not moving coder files; all A1–R4 verdicts/reports traceable.
- [ ] **QF-02** Independent frozen install, pnpm check, pnpm contracts:check and pnpm test pass; record actual totals/failures/skips/platform.
- [ ] **QF-03** Browser shopper journey prompt→compact search→known variant→cart→voucher→retailer policy/info/login→explicit order→poll, with coherent transcript/state and no payment claim.
- [ ] **QF-04** Browser retailer journey adapter setup/source→mapping preview/errors→approval/import→policy→channel off/on→synthetic metrics, with persisted state and proper auth.
- [ ] **QF-05** Two guests/two scopes isolation, malicious catalog fields, stale stock/price/cart/policy, duplicate actions and lost-reply recovery independently exercised.
- [ ] **QF-06** Channel bypass matrix covers direct lookup/new dispatch and recovery/read/cancel preservation; recorded evidence establishes no unauthorized retailer effect.
- [ ] **QF-07** 320/768/1440px and keyboard-only critical interactions inspected; no significant clipping/focus/status failures.
- [ ] **QF-08** Current worktree graph matches reviewed SHA and changed-file coverage verified; stdio/MCP gate documented.
- [ ] **QF-09** Configured Gemini smoke and real Claude rendering separately PASS or BLOCKED with precise prerequisite; unavailable external checks never mislabeled local pass.
- [ ] **QF-10** Report remaining limitations; no third-party payment/auth/native payment/public deployment. Public release remains a separate gate.

## Required verification

`pnpm install --frozen-lockfile; pnpm check; pnpm contracts:check; pnpm test; independent browser and graph evidence`

Use separate commands in shell, not a copied semicolon chain. Focused command must finish successfully; commands alone are not evidence. For browser rows attach sanitized screenshots/interaction notes with viewport/URL/service config. Never include secrets/buyer info.

## Report contract

Reviewed source SHA and base SHA; environment; AC-ID → evidence/verdict table; exact commands/results; findings with severity, path/line and reproduction; remaining external blockers. Coder writes `docs/jarvis/reports/QF-coder.md`; QC writes `docs/jarvis/reports/QF-qc.md`. A skipped required check is BLOCKED, never PASS. Jarvis decides the next task.
