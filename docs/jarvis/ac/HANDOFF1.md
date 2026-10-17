# HANDOFF1 acceptance: chat and retailer portal follow-ups

Implement the six user-reported follow-ups listed in `HANDOFF.md` after CART1. Keep payment providers and new authentication providers out of scope. Preserve existing UCP authorization, request recovery, retailer ownership, and accessibility behavior.

- [ ] **Compact catalog replies:** A category search with a large result set does not print a long item-by-item list in the conversation. The answer stays concise and the existing product UI remains the way to browse and select offers.
- [ ] **Bounded chat:** The conversation has a viewport-bounded, independently scrollable message area at desktop and mobile widths. New messages do not make the entire page grow without limit, the composer remains reachable, and product rails still scroll horizontally.
- [ ] **Retailer Overview:** A signed-in retailer can load Overview after navigating among Overview, Catalog connection, Checkout, and AI channels. Reproduce and fix the reported `portal_request_failed` root cause; keep actionable failures visible.
- [ ] **Catalog connection position:** Successful and failed actions preserve the operator's current scroll position and focus. Verify on a long page; an action must not return the operator to the top.
- [ ] **Review preview cap:** The catalog review preview displays at most 20 items and clearly signals that more are available. The cap does not change the accepted import contents.
- [ ] **Saved chats and onboarding:** A new guest sees a clear welcome/onboarding chat and can start a new conversation. The side history lists that guest's saved conversations; selecting one restores its transcript and catalog results. Auto-save messages as they arrive, scope history to the existing guest owner, preserve its current 24-hour expiry, and never replay cart/checkout actions when a conversation is reopened.
- [ ] **Evidence:** Focused tests and `pnpm check`, `pnpm contracts:check`, and `git diff --check` pass. Capture and inspect the changed chat and portal views at representative desktop and mobile sizes. QC independently verifies each criterion and reports PASS/FAIL/BLOCKED with evidence.

History retention beyond the current 24-hour guest lifetime is a separate product decision. Do not extend storage lifetime or add a new shopper identity provider as part of this task.
