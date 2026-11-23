import type { Access } from '../../apps/api/operators.ts';
import { platformPolicyTitle, platformPolicyVersion } from '../../packages/contracts/platform-policy.ts';

export type AccessPageData = { self: Access | null; subject: string; operators?: Access[]; error?: string;
  history?: { subject: string; state: string; role: string; actor: string; changedAt: string; reason?: string }[] };
const escape = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);
const utc = (value: string) => { const date = new Date(value); return Number.isFinite(date.getTime()) ? date.toISOString().slice(0, 16).replace('T', ' ') + ' UTC' : value; };
const stateLabel = { pending: 'Waiting for approval', approved: 'Approved', revoked: 'Revoked', rejected: 'Rejected' } as const;
const errorText: Record<string, string> = { invalid_input: 'Check the fields: every one is needed, the shop code is 3 to 40 lowercase letters, digits or dashes, the email must be valid, the phone number 7 to 20 digits, and the terms must be accepted.',
  shop_code_taken: 'Another shop already uses that shop code. Choose another one.', already_registered: 'This account already has a shop or a workspace.',
  decide_shop_in_retailers: 'This person registered a new shop: approve or reject the shop under Retailers.',
  reason_required: 'Write a reason so the shop knows what to fix.', only_pending_can_be_rejected: 'Only an application that is still waiting can be rejected; revoke access instead.',
  cannot_decide_own_access: 'You cannot decide your own access.' };
const alert = (error?: string) => error ? '<p class="alert" role="alert" tabindex="-1" autofocus>' + escape(errorText[error] ?? 'The request could not finish (' + error + '). Try again.') + '</p>' : '';

// Registering a new shop, step by step: 1 sign in (done), 2 fill in the shop, 3 the ShowMeOut super admin approves or rejects it
// with a reason, 4 once approved, connect the catalog. This page is the one an operator who is not approved yet may open.
export function pendingAccessView(data: AccessPageData, csrf: string) {
  const self = data.self; const state = self?.state;
  const step = state === 'approved' ? 4 : state === 'pending' ? 3 : 2;
  const steps = '<ol class="steps" aria-label="Shop registration">' + ['Sign in', 'Register your shop', 'Approval by ShowMeOut', 'Connect your catalog']
    .map((label, index) => '<li' + (index + 1 === step ? ' aria-current="step" class="on"' : index + 1 < step ? ' class="done"' : '') + '>' + (index + 1) + ' ' + label + '</li>').join('') + '</ol>';
  const heading = '<div class="heading"><div><p class="eyebrow">New shop</p><h1>' +
    (state === 'pending' ? 'Waiting for approval' : state === 'revoked' ? 'Access revoked' : state === 'rejected' ? 'Registration rejected' : state === 'approved' ? 'Your shop is approved' : 'Become a seller') +
    '</h1><p class="muted">Your sign-in worked. ShowMeOut reviews every new shop before it can sell through the AI channels.</p></div><a class="refresh" href="/access">Refresh</a></div>';
  const application = self && (self.shopName || self.contactName || self.phone) ? '<dl class="facts">' +
    [['Shop', self.shopName], ['Shop code', self.sellerId], ['Contact', self.contactName], ['Email', self.email], ['Phone', self.phone]].filter(entry => entry[1])
      .map(([label, value]) => '<div><dt>' + label + '</dt><dd>' + escape(value) + '</dd></div>').join('') + '</dl>' : '';
  const you = '<section class="card"><h2>Your registration</h2><p class="mono">' + escape(data.subject) + '</p>' +
    (self ? '<p>' + escape(stateLabel[self.state]) + (!self.shopName && self.email ? ' · ' + escape(self.email) : '') + ' · sent ' + escape(utc(self.requestedAt)) + '</p>' + application +
      (self.reason && (state === 'rejected' || state === 'revoked') ? '<p role="status"><strong>Reason:</strong> ' + escape(self.reason) + '</p>' : '')
      : '<p role="status">You have not registered a shop yet.</p>') + '</section>';
  const field = (name: string, label: string, attrs: string, value?: string | null) =>
    '<label>' + label + '<input name="' + name + '" required ' + attrs + ' value="' + escape(value ?? '') + '"></label>';
  const form = (title: string, lead: string, button: string) => '<section class="card" id="register"><h2>' + title + '</h2><p class="muted">' + lead + '</p>' + alert(data.error) +
    '<form method="post" action="/actions/access-request">' + csrf + '<div class="fields">' +
    field('shopName', 'Shop name', 'minlength="2" maxlength="120" placeholder="Saigon Street Style"', self?.shopName) +
    field('shopCode', 'Shop code', 'minlength="3" maxlength="40" placeholder="saigon-street" aria-describedby="code-help"', self?.sellerId) +
    field('contactName', 'Contact person', 'minlength="2" maxlength="100" autocomplete="name"', self?.contactName) +
    field('email', 'Email', 'type="email" maxlength="254" autocomplete="email" placeholder="you@shop.example"', self?.email) +
    field('phone', 'Phone', 'type="tel" maxlength="20" minlength="7" autocomplete="tel" placeholder="0901 234 567"', self?.phone) +
    '</div><p class="muted" id="code-help">The shop code names your shop everywhere on ShowMeOut (search, orders, policies): 3 to 40 lowercase letters, digits or dashes.</p>' +
    '<label class="toggle"><input type="checkbox" name="acceptTerms" required> I accept the ' + escape(platformPolicyTitle) + ' (version ' + escape(platformPolicyVersion) + ') for my shop</label>' +
    '<button>' + button + '</button></form></section>';
  const join = '<section class="card" id="join"><h2>Join a shop that is already on ShowMeOut</h2><p class="muted">Ask with the shop\'s code. The shop\'s owner approves you; you then work on that shop only.</p>' +
    '<form method="post" action="/actions/access-request">' + csrf + '<div class="fields">' +
    field('joinShop', 'Shop code', 'minlength="3" maxlength="40" placeholder="saigon-street"') + field('contactName', 'Your name', 'minlength="2" maxlength="100" autocomplete="name"') +
    field('email', 'Email', 'type="email" maxlength="254" autocomplete="email"') + '</div><button class="secondary">Ask to join</button></form></section>';
  const next = state === undefined
    ? join + form('Register your shop', 'Your shop gets its own workspace on ShowMeOut. The ShowMeOut super admin sees these details and your sign-in name, and uses them to reach you about the decision.', 'Send registration')
    : state === 'rejected'
      ? form('Fix and send again', 'Correct what the reason above asks for, then send the registration again. It goes back to the super admin.', 'Send again')
      : state === 'pending'
        ? '<section class="card" id="register"><p role="status">Your registration is with the ShowMeOut super admin. This page shows the answer once it is decided; nothing else is open to you until then.</p></section>'
        : state === 'approved'
          ? '<section class="card" id="register"><h2>Next: connect your catalog</h2><p>Map and import the catalog this workspace is connected to: preview the mapping, approve it and import. Products are shown to shoppers once a catalog is accepted.</p><a class="button" href="/catalog">Connect your catalog</a></section>'
          : '<section class="card" id="register"><p role="status">A super admin revoked this access. Sending again changes nothing: ask them directly.</p></section>';
  return heading + steps + you + next;
}

// The super admin's page: who is waiting, who is in, and the decisions already made.
// shop: a shop owner's view of their own staff; undefined: the super admin's view of everyone.
export function accessView(data: AccessPageData, csrf: string, ownShop?: string) {
  const rows = data.operators ?? [];
  const waiting = rows.filter(row => row.state === 'pending');
  const heading = ownShop
    ? '<div class="heading"><div><p class="eyebrow">Shop <span class="mono">' + escape(ownShop) + '</span></p><h1>Staff of your shop</h1>' +
      '<p class="muted">People join your shop by signing in and asking with your shop code. You approve them here; they work on this shop only.</p></div><a class="refresh" href="/access">Refresh</a></div>'
    : '<div class="heading"><div><p class="eyebrow">Portal access</p><h1>Who may use this workspace</h1>' +
      '<p class="muted">Auth0 proves who someone is. You decide what they may do here, so nobody needs the Auth0 dashboard.</p></div><a class="refresh" href="/access">Refresh</a></div>';
  const decide = (row: Access, state: 'approved' | 'revoked', label: string, kind: string) => row.subject === data.subject ? '' :
    '<form method="post" action="/actions/access-decide">' + csrf + '<input type="hidden" name="subject" value="' + escape(row.subject) + '">' +
    '<input type="hidden" name="state" value="' + state + '"><button class="' + kind + '">' + label + '</button></form>';
  // Rejecting a new shop needs a reason: the applicant sees it and can fix the registration and send it again.
  const reject = (row: Access) => row.subject === data.subject ? '' :
    '<form method="post" action="/actions/access-decide" class="reject">' + csrf + '<input type="hidden" name="subject" value="' + escape(row.subject) + '">' +
    '<input type="hidden" name="state" value="rejected"><input name="reason" required maxlength="300" aria-label="Reason for rejecting ' + escape(row.shopName ?? row.subject) + '" placeholder="Reason">' +
    '<button class="danger">Reject</button></form>';
  const shop = (value: Access) => value.shopName || value.contactName || value.phone ? '<strong>' + escape(value.shopName ?? '—') + '</strong>' +
    (value.contactName ? '<br><span class="muted">' + escape(value.contactName) + '</span>' : '') + (value.phone ? '<br><span class="muted">' + escape(value.phone) + '</span>' : '') : '—';
  const row = (value: Access) => '<tr><td class="mono">' + escape(value.subject) + (value.subject === data.subject ? ' <span class="badge">you</span>' : '') +
    '</td><td>' + shop(value) + '</td><td>' + escape(value.email ?? '—') + '</td><td>' + (value.role === 'super_admin' ? 'Super admin' : 'Operator') +
    '</td><td><span class="badge ' + (value.state === 'approved' ? 'ok' : '') + '">' + escape(stateLabel[value.state]) + '</span></td>' +
    '<td>' + escape(utc(value.requestedAt)) + '</td><td class="row-actions">' +
    (value.state === 'approved' ? decide(value, 'revoked', 'Revoke', 'danger') : value.state === 'pending' && value.sellerId && value.shopName && !ownShop ? '<a href="/platform#registrations">Decide under Retailers</a>' : decide(value, 'approved', 'Approve', 'primary') + (value.state === 'pending' ? reject(value) : '')) +
    (value.reason && value.state !== 'approved' ? '<p class="muted">Reason: ' + escape(value.reason) + '</p>' : '') + '</td></tr>';
  const table = rows.length ? '<div class="table-scroll"><table><caption>Everyone who has signed in or been configured</caption><thead><tr><th>Auth0 subject</th><th>Shop</th><th>Email</th><th>Role</th><th>State</th><th>Asked</th><th></th></tr></thead><tbody>' +
    rows.map(row).join('') + '</tbody></table></div>' : '<p role="status">Nobody has asked for access yet.</p>';
  const history = data.history === undefined ? '<p role="status">Decision history could not be loaded.</p>' : !data.history.length ? '<p>No decision has been made yet.</p>' :
    '<div class="table-scroll"><table><caption>Recent decisions (newest first)</caption><thead><tr><th>Subject</th><th>Decision</th><th>Role</th><th>When</th><th>By</th><th>Reason</th></tr></thead><tbody>' +
    data.history.map(entry => '<tr><td class="mono">' + escape(entry.subject) + '</td><td>' + escape(stateLabel[entry.state as keyof typeof stateLabel] ?? entry.state) +
      '</td><td>' + (entry.role === 'super_admin' ? 'Super admin' : 'Operator') + '</td><td>' + escape(utc(entry.changedAt)) + '</td><td class="mono">' + escape(entry.actor) + '</td><td>' + escape(entry.reason ?? '') + '</td></tr>').join('') +
    '</tbody></table></div><p class="muted">By shows the first 8 characters of a one-way hash, not an identity.</p>';
  return heading +
    '<section class="card" id="waiting"><div class="split"><h2>Waiting</h2><span class="badge ' + (waiting.length ? '' : 'ok') + '">' +
    (waiting.length ? waiting.length + (waiting.length === 1 ? ' request' : ' requests') : 'None waiting') + '</span></div>' +
    '<p class="muted">New shops register here after signing in. Approving gives that person full control of this retailer workspace: its catalog import, AI channels, checkout and store policies. Rejecting needs a reason they will see. You cannot decide your own access.</p>' +
    alert(data.error) + table + '</section>' +
    '<section class="card" id="access-history"><details><summary>Decision history</summary>' + history + '</details></section>';
}
