# Jarvis task and review protocol

## Dispatch

Jarvis sends exactly one task ID, base commit, plan/spec/AC paths, previous accepted task commit, and expected report path. Coder first creates a GOAL with objective: implement this task, verify its AC, commit the bounded diff and produce its review-ready report. No invented token budget. Completion means ready for QC, not QC acceptance. Do not start the next task until Jarvis dispatches it. No subagents, third worktree or scheduled task.

Coder follows executing-plans inline in its dedicated worktree. Skills must not create extra approval loops where the human already delegated the action; required environment/sandbox approval remains respected. Read every caller of a modified shared function. Preserve existing interfaces or update all callers/tests/fixtures in the same task. Use frontend-design for the requested UI implementation.

## Caveman and repository evidence

Use Caveman for oversized tool output and uniform tabular data: compress long outputs, retain the returned recovery handle with task evidence, and retrieve the exact original whenever a finding depends on dropped detail. Use lossless TOON encode/decode for uniform JSON rows when useful. Preserve exact Git SHAs, paths, commands and observed results in reports; compression is not evidence. For code navigation, use Caveman repository evidence tools when exposed and ready. Until then, use the active Codebase Memory MCP graph-first (symbols, callers, snippets, coverage), then verify findings against source/Git and executed checks. Report coverage limits; never infer that a path was indexed merely from its name.

Messages to agents must contain actual work or an actionable review report. Do not send receipt, acknowledgement or standby notices. Briefly summarize the previous result only inside the next task that requires action. Do not resend a review packet if the coder already sent it and QC is working on the same immutable commit.

## Handoff and immutable review

1. Coder verifies the assigned scope, commits source/tests/docs, writes `docs/jarvis/reports/<ID>-coder.md` (can be a second report-only commit), and ends the task goal.
2. Report includes base SHA, implementation SHA, final/report SHA, changed files, AC mapping, exact commands/results, browser evidence, known limitations and reproduction. No secrets or claim of a test never run.
3. If native messaging is authorized in the child, coder sends the report to QC. If automatic review rejects it, stop retrying; final answer + committed report is sufficient for Jarvis relay.
4. Jarvis reads the coder completion report and checks whether QC already received its review packet. If not, Jarvis sends QC the immutable SHA plus plan/spec/AC; otherwise let the existing review run.
5. QC starts from a clean worktree. Fetch the coder commit from the local repository using git, not a remote push requirement. Check out its SHA detached in QC's own worktree. Never reset/drop unrelated changes. Install frozen dependencies if absent.
6. QC independently inspects the full relevant code and diff from the accepted base, runs the AC checks, tests boundary failures, and examines UI in a real browser. Repository reports do not replace execution evidence.
7. QC writes `docs/jarvis/reports/<ID>-qc.md` with reviewed SHA, PASS/FAIL/BLOCKED, an AC table, commands/results and findings with severity/path/line/repro. Commit the report separately from the reviewed source. Finish with verdict in final; send to Jarvis if child messaging is allowed.
8. Jarvis assesses severity and scope. Any failed required AC blocks advancement. Jarvis sends the smallest corrective task to the same coder and repeats independent QC. A true external prerequisite becomes BLOCKED for that check, not a fabricated pass.
9. Once accepted, advance the delivery board and dispatch the next task from the accepted coder SHA. QC report commits stay on the QC branch unless explicitly included in a documentation integration. Never make coder code depend on a QC report commit.

At final acceptance, Jarvis reports accepted SHAs, test evidence and material remaining release gates. No auto-deploy, push, merge or public-hosting claim. The coder may create a reviewable local branch/commits; integration occurs only when a concrete review result is ready and within the user's scope.

## Verdict thresholds

- P0/P1 security, ownership, duplicate effect, data loss, protocol break or unusable main journey: FAIL.
- Any missing stated AC, false success/payment claim, fabricated metrics, empty-search retry loop or control bypass: FAIL.
- Cosmetic polish outside documented design and AC: explain as optional, do not inflate scope.
- A required live check unavailable for lack of credentials/host is BLOCKED for live acceptance; deterministic tests can still PASS separately.

## Recovery of the workflow itself

Native waits are event based, use at most 60-second wait calls so Jarvis can communicate. No scheduled automation is installed. If the parent turn ends or the app cannot wake it from child messages, repo board/reports and thread IDs are the resume point; do not claim continuous unattended monitoring. Tool availability and permission decisions are checked fresh. Automatic approval rejection is reported plainly and never worked around with a disguised send.
