import type { Access } from '../../apps/api/operators.ts';

export type AccessPageData = { self: Access | null; subject: string; operators?: Access[]; history?: { subject: string; state: string; role: string; actor: string; changedAt: string }[] };
const escape = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);
const utc = (value: string) => { const date = new Date(value); return Number.isFinite(date.getTime()) ? date.toISOString().slice(0, 16).replace('T', ' ') + ' UTC' : value; };
const stateLabel = { pending: 'Waiting for approval', approved: 'Approved', revoked: 'Revoked' } as const;

// What someone signed in with Auth0 sees before anyone has approved them: their own standing, and the one button that asks.
export function pendingAccessView(data: AccessPageData, csrf: string) {
  const state = data.self?.state;
  const heading = '<div class="heading"><div><p class="eyebrow">Portal access</p><h1>' +
    (state === 'pending' ? 'Waiting for approval' : state === 'revoked' ? 'Access revoked' : 'Ask for access') +
    '</h1><p class="muted">Your sign-in worked. A super admin of this retailer decides who may use the workspace.</p></div><a class="refresh" href="/access">Refresh</a></div>';
  const you = '<section class="card"><h2>You</h2><p class="mono">' + escape(data.subject) + '</p>' +
    (data.self ? '<p>' + escape(stateLabel[data.self.state]) + (data.self.email ? ' · ' + escape(data.self.email) : '') +
      ' · asked ' + escape(utc(data.self.requestedAt)) + '</p>' : '<p role="status">You have not asked for access yet.</p>') + '</section>';
  const ask = state === undefined
    ? '<section class="card" id="ask"><h2>Ask for access</h2><p class="muted">The super admin sees your sign-in name and, if you give it, an address to reach you.</p>' +
      '<form method="post" action="/actions/access-request">' + csrf + '<label>Email (optional)<input name="email" type="email" maxlength="254" placeholder="you@retailer.example"></label><button>Ask for access</button></form></section>'
    : state === 'pending'
      ? '<section class="card" id="ask"><p role="status">Your request is with the super admin. This page shows the answer once it is decided; nothing else is open to you until then.</p></section>'
      : '<section class="card" id="ask"><p role="status">A super admin revoked this access. Asking again changes nothing: ask them directly.</p></section>';
  return heading + you + ask;
}

// The super admin's page: who is waiting, who is in, and the decisions already made.
export function accessView(data: AccessPageData, csrf: string) {
  const rows = data.operators ?? [];
  const waiting = rows.filter(row => row.state === 'pending');
  const heading = '<div class="heading"><div><p class="eyebrow">Portal access</p><h1>Who may use this workspace</h1>' +
    '<p class="muted">Auth0 proves who someone is. You decide what they may do here, so nobody needs the Auth0 dashboard.</p></div><a class="refresh" href="/access">Refresh</a></div>';
  const decide = (row: Access, state: 'approved' | 'revoked', label: string, kind: string) => row.subject === data.subject ? '' :
    '<form method="post" action="/actions/access-decide">' + csrf + '<input type="hidden" name="subject" value="' + escape(row.subject) + '">' +
    '<input type="hidden" name="state" value="' + state + '"><button class="' + kind + '">' + label + '</button></form>';
  const row = (value: Access) => '<tr><td class="mono">' + escape(value.subject) + (value.subject === data.subject ? ' <span class="badge">you</span>' : '') +
    '</td><td>' + escape(value.email ?? '—') + '</td><td>' + (value.role === 'super_admin' ? 'Super admin' : 'Operator') +
    '</td><td><span class="badge ' + (value.state === 'approved' ? 'ok' : '') + '">' + escape(stateLabel[value.state]) + '</span></td>' +
    '<td>' + escape(utc(value.requestedAt)) + '</td><td class="row-actions">' +
    (value.state === 'approved' ? decide(value, 'revoked', 'Revoke', 'danger') : decide(value, 'approved', 'Approve', 'primary')) + '</td></tr>';
  const table = rows.length ? '<div class="table-scroll"><table><caption>Everyone who has signed in or been configured</caption><thead><tr><th>Auth0 subject</th><th>Email</th><th>Role</th><th>State</th><th>Asked</th><th></th></tr></thead><tbody>' +
    rows.map(row).join('') + '</tbody></table></div>' : '<p role="status">Nobody has asked for access yet.</p>';
  const history = data.history === undefined ? '<p role="status">Decision history could not be loaded.</p>' : !data.history.length ? '<p>No decision has been made yet.</p>' :
    '<div class="table-scroll"><table><caption>Recent decisions (newest first)</caption><thead><tr><th>Subject</th><th>Decision</th><th>Role</th><th>When</th><th>By</th></tr></thead><tbody>' +
    data.history.map(entry => '<tr><td class="mono">' + escape(entry.subject) + '</td><td>' + escape(stateLabel[entry.state as keyof typeof stateLabel] ?? entry.state) +
      '</td><td>' + (entry.role === 'super_admin' ? 'Super admin' : 'Operator') + '</td><td>' + escape(utc(entry.changedAt)) + '</td><td class="mono">' + escape(entry.actor) + '</td></tr>').join('') +
    '</tbody></table></div><p class="muted">By shows the first 8 characters of a one-way hash, not an identity.</p>';
  return heading +
    '<section class="card" id="waiting"><div class="split"><h2>Waiting</h2><span class="badge ' + (waiting.length ? '' : 'ok') + '">' +
    (waiting.length ? waiting.length + (waiting.length === 1 ? ' request' : ' requests') : 'None waiting') + '</span></div>' +
    '<p class="muted">Approving lets someone change the catalog, channels and checkout of this retailer. You cannot decide your own access.</p>' + table + '</section>' +
    '<section class="card" id="access-history"><details><summary>Decision history</summary>' + history + '</details></section>';
}
