import type { Access } from '../../apps/api/operators.ts';
import type { Shop } from '../../apps/api/shops.ts';

export type AccessPageData = { self: Access | null; subject: string; operators?: Access[]; error?: string;
  // A new shop's own registration, and a form that came back: what was typed and which fields to fix.
  registration?: Shop; values?: Record<string, string>; problems?: string[]; joining?: boolean;
  history?: { subject: string; state: string; role: string; actor: string; changedAt: string; reason?: string }[] };
const escape = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);
const utc = (value: string) => { const date = new Date(value); return Number.isFinite(date.getTime()) ? date.toISOString().slice(0, 16).replace('T', ' ') + ' UTC' : value; };
const stateLabel = { pending: 'Waiting for approval', approved: 'Approved', revoked: 'Revoked', rejected: 'Rejected' } as const;
const errorText: Record<string, string> = { decide_shop_in_retailers: 'This person registered a new shop: approve or reject the shop under Retailers.',
  reason_required: 'Write a reason so the shop knows what to fix.', only_pending_can_be_rejected: 'Only an application that is still waiting can be rejected; revoke access instead.',
  cannot_decide_own_access: 'You cannot decide your own access.' };
const alert = (error?: string) => error ? '<p class="alert" role="alert" tabindex="-1" autofocus>' + escape(errorText[error] ?? 'The request could not finish (' + error + '). Try again.') + '</p>' : '';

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
