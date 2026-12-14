import {common,ui} from './i18n/preferences.ts';
import type { Access } from '../../apps/api/operators.ts';
import type { Shop } from '../../apps/api/shops.ts';

export type AccessPageData = { self: Access | null; subject: string; operators?: Access[]; error?: string;
  // A new shop's own registration, and a form that came back: what was typed and which fields to fix.
  registration?: Shop; values?: Record<string, string>; problems?: string[]; joining?: boolean;
  history?: { subject: string; state: string; role: string; actor: string; changedAt: string; reason?: string }[] };
const escape = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);
const utc = (value: string) => { const date = new Date(value); return Number.isFinite(date.getTime()) ? date.toISOString().slice(0, 16).replace('T', ' ') + ' UTC' : value; };
const stateLabel=()=>({ pending: ui().waitingForApproval, approved: ui().approved, revoked: ui().revoked, rejected: ui().rejected } as const);
const errorText=():Record<string, string>=>({ decide_shop_in_retailers: ui().thisPersonRegisteredANewShop,
  reason_required: ui().writeAReasonSoTheShop, only_pending_can_be_rejected: ui().onlyAnApplicationThatIsStill,
  cannot_decide_own_access: ui().youCannotDecideYourOwnAccess });
const alert = (error?: string) => error ? '<p class="alert" role="alert" tabindex="-1" autofocus>' + escape(errorText()[error] ?? ui().theRequestCouldNotFinish + error + ui().tryAgain) + '</p>' : '';

// The super admin's page: who is waiting, who is in, and the decisions already made.
// shop: a shop owner's view of their own staff; undefined: the super admin's view of everyone.
export function accessView(data: AccessPageData, csrf: string, ownShop?: string) {
  const rows = data.operators ?? [];
  const waiting = rows.filter(row => row.state === 'pending');
  const heading = ownShop
    ? '<div class="heading"><div><p class="eyebrow">Shop <span class="mono">' + escape(ownShop) + `</span></p><h1>${ui().staffOfYourShop}</h1>` +
      `<p class="muted">${ui().peopleJoinYourShopBySigning}</p></div><a class="refresh" href="/access">${ui().refresh}</a></div>`
    : `<div class="heading"><div><p class="eyebrow">${ui().portalAccess}</p><h1>${ui().whoMayUseThisWorkspace}</h1>` +
      `<p class="muted">${ui().auth0ProvesWhoSomeoneIsYou}</p></div><a class="refresh" href="/access">${ui().refresh}</a></div>`;
  const decide = (row: Access, state: 'approved' | 'revoked', label: string, kind: string) => row.subject === data.subject ? '' :
    '<form method="post" action="/actions/access-decide">' + csrf + '<input type="hidden" name="subject" value="' + escape(row.subject) + '">' +
    '<input type="hidden" name="state" value="' + state + '"><button class="' + kind + '">' + label + '</button></form>';
  // Rejecting a new shop needs a reason: the applicant sees it and can fix the registration and send it again.
  const reject = (row: Access) => row.subject === data.subject ? '' :
    '<form method="post" action="/actions/access-decide" class="reject">' + csrf + '<input type="hidden" name="subject" value="' + escape(row.subject) + '">' +
    '<input type="hidden" name="state" value="rejected"><input name="reason" required maxlength="300" aria-label="'+common().rejectFor+' ' + escape(row.shopName ?? row.subject) + `" placeholder="${ui().reason}">` +
    `<button class="danger">${ui().reject}</button></form>`;
  const shop = (value: Access) => value.shopName || value.contactName || value.phone ? '<strong>' + escape(value.shopName ?? '—') + '</strong>' +
    (value.contactName ? '<br><span class="muted">' + escape(value.contactName) + '</span>' : '') + (value.phone ? '<br><span class="muted">' + escape(value.phone) + '</span>' : '') : '—';
  const row = (value: Access) => '<tr><td class="mono">' + escape(value.subject) + (value.subject === data.subject ? ` <span class="badge">${common().you}</span>` : '') +
    '</td><td>' + shop(value) + '</td><td>' + escape(value.email ?? '—') + '</td><td>' + (value.role === 'super_admin' ? ui().superAdmin : ui().operator) +
    '</td><td><span class="badge ' + (value.state === 'approved' ? 'ok' : '') + '">' + escape(stateLabel()[value.state]) + '</span></td>' +
    '<td>' + escape(utc(value.requestedAt)) + '</td><td class="row-actions">' +
    (value.state === 'approved' ? decide(value, 'revoked', ui().revoke, 'danger') : value.state === 'pending' && value.sellerId && value.shopName && !ownShop ? `<a href="/platform#registrations">${ui().decideUnderRetailers}</a>` : decide(value, 'approved', ui().approve, 'primary') + (value.state === 'pending' ? reject(value) : '')) +
    (value.reason && value.state !== 'approved' ? `<p class="muted">${ui().reasonPrefix} ` + escape(value.reason) + '</p>' : '') + '</td></tr>';
  const table = rows.length ? `<div class="table-scroll"><table><caption>${ui().everyoneWhoHasSignedInOr}</caption><thead><tr><th>${ui().auth0Subject}</th><th>Shop</th><th>Email</th><th>${ui().role}</th><th>${ui().state}</th><th>${ui().asked}</th><th></th></tr></thead><tbody>` +
    rows.map(row).join('') + '</tbody></table></div>' : `<p role="status">${ui().nobodyHasAskedForAccessYet}</p>`;
  const history = data.history === undefined ? `<p role="status">${ui().decisionHistoryCouldNotBeLoaded}</p>` : !data.history.length ? `<p>${ui().noDecisionHasBeenMadeYet}</p>` :
    `<div class="table-scroll"><table><caption>${ui().recentDecisionsNewestFirst}</caption><thead><tr><th>${ui().subject}</th><th>${ui().decision}</th><th>${ui().role}</th><th>${ui().when}</th><th>${ui().by}</th><th>${ui().reason}</th></tr></thead><tbody>` +
    data.history.map(entry => '<tr><td class="mono">' + escape(entry.subject) + '</td><td>' + escape(stateLabel()[entry.state as keyof ReturnType<typeof stateLabel>] ?? entry.state) +
      '</td><td>' + (entry.role === 'super_admin' ? ui().superAdmin : ui().operator) + '</td><td>' + escape(utc(entry.changedAt)) + '</td><td class="mono">' + escape(entry.actor) + '</td><td>' + escape(entry.reason ?? '') + '</td></tr>').join('') +
    `</tbody></table></div><p class="muted">${ui().byShowsTheFirst8Characters}</p>`;
  return heading +
    `<section class="card" id="waiting"><div class="split"><h2>${ui().waiting}</h2><span class="badge ` + (waiting.length ? '' : 'ok') + '">' +
    (waiting.length ? waiting.length + (waiting.length === 1 ? ' '+common().requestOne : ' '+common().requestMany) : ui().noneWaiting) + '</span></div>' +
    `<p class="muted">${ui().newShopsRegisterHereAfterSigning}</p>` +
    alert(data.error) + table + '</section>' +
    `<section class="card" id="access-history"><details><summary>${ui().decisionHistory}</summary>` + history + '</details></section>';
}
