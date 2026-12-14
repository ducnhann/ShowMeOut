import { restrictedIndustries } from '../../packages/contracts/shop-profile.ts';
import { vi } from './i18n/vi.ts';
import type { z } from 'zod';
import type { AuditSchema, PlatformProductsSchema, PlatformSellersSchema, QualitySchema } from '../../apps/api/platform-admin.ts';
import type { ShopListSchema } from '../../apps/api/shops.ts';
import {healthNames,healthView} from './imports-view.ts';
import {healthStates} from '../api/catalog-sources.ts';
import type {SyncHealth} from '../api/sync-runs.ts';
import { systemCategories, systemTaxonomy } from '../../packages/contracts/system-taxonomy.ts';

// Pages of the ShowMeOut super admin: the platform's administrator. They decide which shops and products shoppers may see and
// read the platform's health and audit trail; they never edit a retailer's catalog, checkout, channels or policies.
export type PlatformSellers = z.infer<typeof PlatformSellersSchema>;
export type PlatformProducts = z.infer<typeof PlatformProductsSchema>;
export type Quality = z.infer<typeof QualitySchema>;
export type Audit = z.infer<typeof AuditSchema>;
export type ModerationData = { products?: PlatformProducts; quality?: Quality; query: { q?: string; state?: string };
  feedErrors?: { reason: string; count: number }[] };

const escape = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);
const utc = (value: string | null) => value ? escape(value.slice(0, 16).replace('T', ' ') + ' UTC') : '—';
const heading = (eyebrow: string, title: string, lead: string, refresh: string) =>
  `<div class="heading"><div><p class="eyebrow">${eyebrow}</p><h1>${title}</h1><p class="muted">${lead}</p></div><a class="refresh" href="${refresh}">Refresh</a></div>`;
const unavailable = (what: string) => `<section class="card"><p role="status">${what} could not be loaded.</p></section>`;
const sellerLabel = { active: 'Active', suspended: 'Suspended', locked: 'Locked' } as const;
const productLabel = { visible: 'Visible', hidden: 'Hidden', removed: 'Removed', pending_review: 'Waiting for review' } as const;
const issueLabel: Record<string, string> = { missing_category: 'No category', unmapped_category: 'Category not in taxonomy', missing_attributes: 'Missing attributes',
  price_unusually_low: 'Price unusually low', price_unusually_high: 'Price unusually high', stale_price: 'Price snapshot expired' };

export type ShopList = z.infer<typeof ShopListSchema>;
// New shops that registered ("Become a seller") and wait for a decision: approve, or reject with a reason the shop will see.
function registrationsView(data: ShopList | undefined, csrf: string, error?: string) {
  if (!data) return '<section class="card" id="registrations"><h2>New shops</h2><p role="status">Registrations could not be loaded.</p></section>';
  const waiting = data.shops.filter(shop => shop.state === 'pending');
  const decided = data.shops.filter(shop => shop.state === 'rejected');
  const decide = (id: string, name: string) =>
    `<form method="post" action="/actions/shop-decide">${csrf}<input type="hidden" name="sellerId" value="${escape(id)}"><button name="state" value="active" class="primary">Approve</button></form>` +
    `<form method="post" action="/actions/shop-decide">${csrf}<input type="hidden" name="sellerId" value="${escape(id)}"><input type="hidden" name="state" value="rejected">` +
    `<input name="reason" required maxlength="300" aria-label="Reason for rejecting ${escape(name)}" placeholder="Reason (the shop sees it)"><button class="danger">Reject</button></form>`;
  const p = vi.platform, a = vi.access;
  const profile = (shop: ShopList['shops'][number]) => {
    const facts = [shop.website && `${p.website}: <a href="https://${escape(shop.website)}" rel="noreferrer noopener" target="_blank">${escape(shop.website)}</a>`,
      shop.industry && `${p.industry}: ${a.industries[shop.industry]}${restrictedIndustries.includes(shop.industry) ? ` <span class="badge">${p.restricted}</span>` : ''}`,
      shop.catalogSize && `${p.size}: ${a.sizes[shop.catalogSize]}`, shop.taxCode && `${p.tax}: ${escape(shop.taxCode)}`].filter(Boolean);
    return facts.length ? `<br><span lang="vi">${facts.join('<br>')}</span>` : '';
  };
  const row = (shop: ShopList['shops'][number], actions: boolean) => `<tr><td><strong>${escape(shop.name)}</strong><br><span class="mono">${escape(shop.sellerId)}</span></td>` +
    `<td>${escape(shop.contactName)}<br><span class="muted">${escape(shop.email)} · ${escape(shop.phone)}</span>${profile(shop)}</td><td>${utc(shop.requestedAt)}<br><span class="muted">terms ${escape(shop.termsVersion)}</span></td>` +
    `<td class="row-actions stack">${actions ? decide(shop.sellerId, shop.name) : `<span class="badge">Rejected</span>${shop.reason ? `<p class="muted">${escape(shop.reason)}</p>` : ''}`}</td></tr>`;
  const table = (rows: string, caption: string) => `<div class="table-scroll"><table class="wide"><caption>${caption}</caption><thead><tr><th>Shop</th><th>Contact</th><th>Sent</th><th>Decision</th></tr></thead><tbody>${rows}</tbody></table></div>`;
  return `<section class="card" id="registrations"><div class="split"><h2>New shops</h2><span class="badge ${waiting.length ? '' : 'ok'}">${waiting.length ? waiting.length + (waiting.length === 1 ? ' waiting' : ' waiting') : 'None waiting'}</span></div>` +
    (error ? `<p class="alert" role="alert" tabindex="-1" autofocus>${escape(error === 'reason_required' ? 'Write a reason so the shop knows what to fix.' : error === 'only_pending_can_be_decided' ? 'This registration was already decided.' : 'The decision could not be saved (' + error + ').')}</p>` : '') +
    '<p class="muted">Shops that registered through Become a seller. Approving makes the shop active and its owner an operator of that shop only; rejecting needs a reason the shop sees, and it can fix the registration and send it again.</p>' +
    (waiting.length ? table(waiting.map(shop => row(shop, true)).join(''), 'Waiting for a decision') : '<p role="status">No registration is waiting.</p>') +
    (decided.length ? `<details><summary>Rejected (${decided.length})</summary>${table(decided.map(shop => row(shop, false)).join(''), 'Rejected registrations')}</details>` : '') + '</section>';
}

export function sellersView(data: PlatformSellers | undefined, csrf: string, shops?: ShopList, error?: string, sync?: {status:string;list?:SyncHealth}) {
  const top = heading('ShowMeOut platform', 'Retailers', 'Suspend, lock or reactivate a shop. A suspended or locked shop disappears from search on every channel; its catalog is kept and comes back when you reactivate it.', '/platform');
  if (!data) return top + registrationsView(shops, csrf, error) + unavailable('Retailers');
  // One reason, then the decision: each button submits its own state.
  const decide = (id: string, buttons: [string, string, string][]) =>
    `<form method="post" action="/actions/seller-state">${csrf}<input type="hidden" name="sellerId" value="${escape(id)}">` +
    `<input name="reason" required maxlength="300" aria-label="Reason for ${escape(id)}" placeholder="Reason (kept in the audit log)">` +
    buttons.map(([state, label, kind]) => `<button name="state" value="${state}" class="${kind}">${label}</button>`).join('') + '</form>';
  const rows = data.sellers.map(seller => `<tr><td><strong>${escape(seller.name)}</strong><br><span class="mono">${escape(seller.id)}</span></td>` +
    `<td>${seller.products} products · ${seller.offers} offers</td><td><span class="badge ${seller.state === 'active' ? 'ok' : ''}">${sellerLabel[seller.state]}</span>` +
    `${seller.reason ? `<p class="muted">${escape(seller.reason)} · ${utc(seller.changedAt)}</p>` : ''}</td><td class="row-actions stack">` +
    (seller.state === 'active' ? decide(seller.id, [['suspended', 'Suspend', 'danger'], ['locked', 'Lock', 'danger']]) : decide(seller.id, [['active', 'Reactivate', 'primary']])) +
    '</td></tr>').join('');
  const listed=sync?.list?.shops??[],chosen=sync?.status??'';
  const health=`<section class="card" id="source-health"><h2>Catalog sync</h2><form class="window-form" method="get" action="/platform#source-health"><label>State<select name="sync"><option value="">All</option>${healthStates.map(s=>`<option value="${s}" ${s===chosen?'selected':''}>${healthNames[s]}</option>`).join('')}</select></label><button>Show</button></form>${
    !sync?.list?'<p role="status">Sync health is unavailable. Refresh this page.</p>':!listed.length?'<p role="status">No shop is in this state.</p>':`<div class="table-scroll"><table><caption>Oldest data first</caption><thead><tr><th>Shop</th><th>Source and offers</th></tr></thead><tbody>${listed.map(s=>
    `<tr><th scope="row">${escape(s.name)}<br><span class="mono">${escape(s.sellerId)}</span></th><td>${healthView(s.health)}</td></tr>`).join('')}</tbody></table></div>`}</section>`;
  return top + registrationsView(shops, csrf, error) + health + `<section class="card" id="retailers"><div class="split"><h2>Shops on the platform</h2><span class="badge">${data.sellers.filter(seller => seller.state !== 'active').length} not active</span></div>` +
    (data.sellers.length ? `<div class="table-scroll"><table class="wide"><caption>Every shop in the accepted catalog</caption><thead><tr><th>Shop</th><th>Catalog</th><th>State</th><th>Action</th></tr></thead><tbody>${rows}</tbody></table></div>` : '<p role="status">No shop has products yet.</p>') +
    '<p class="muted">Suspend: temporary (overdue, complaint under review). Lock: serious violation. Accounts of retailer staff are approved or revoked under Portal access.</p></section>';
}

export function moderationView(data: ModerationData, csrf: string, review = '') {
  const top = heading('ShowMeOut platform', 'Catalog moderation', 'Hide or remove products that break the rules (prohibited goods, wrong information, sensitive content), and see where retailers\' data is incomplete.', '/platform/catalog');
  const { products, quality, query } = data;
  const decide = (id: string, buttons: [string, string, string][]) =>
    `<form method="post" action="/actions/product-state">${csrf}<input type="hidden" name="productId" value="${escape(id)}">` +
    `<input name="reason" required maxlength="300" aria-label="Reason for ${escape(id)}" placeholder="Reason">` +
    buttons.map(([state, label, kind]) => `<button name="state" value="${state}" class="${kind}">${label}</button>`).join('') + '</form>';
  const filter = `<form method="get" action="/platform/catalog" class="window-form"><label>Search products<input name="q" maxlength="100" value="${escape(query.q)}" placeholder="Name or product id"></label>` +
    `<label>State<select name="state">${[['', 'All'], ['pending_review', 'Waiting for review'], ['visible', 'Visible'], ['hidden', 'Hidden'], ['removed', 'Removed']].map(([value, text]) => `<option value="${value}" ${value === (query.state ?? '') ? 'selected' : ''}>${text}</option>`).join('')}</select></label><button>Apply</button></form>`;
  const list = !products ? '<p role="status">Products could not be loaded.</p>' : !products.products.length ? '<p role="status">No product matches.</p>' :
    `<div class="table-scroll"><table class="wide"><caption>Products${products.truncated ? ' (first 200)' : ''}</caption><thead><tr><th>Product</th><th>Category</th><th>Shops</th><th>State</th><th>Action</th></tr></thead><tbody>` +
    products.products.map(product => `<tr><td><strong>${escape(product.title)}</strong><br><span class="mono">${escape(product.productId)}</span></td>` +
      `<td>${product.category ? escape(systemTaxonomy[product.category as keyof typeof systemTaxonomy]?.label ?? product.category) : '<span class="badge">none</span>'}${product.sourceCategory ? `<br><span class="muted">shop: ${escape(product.sourceCategory)}</span>` : ''}</td>` +
      `<td>${escape(product.sellers.join(', '))}<br><span class="muted">${product.offers} offers</span></td>` +
      `<td><span class="badge ${product.state === 'visible' ? 'ok' : ''}">${productLabel[product.state]}</span>${product.reason ? `<p class="muted">${escape(product.reason)} · ${utc(product.changedAt)}</p>` : ''}</td>` +
      `<td class="row-actions stack">${product.state === 'visible' ? decide(product.productId, [['hidden', 'Hide', 'danger'], ['removed', 'Remove', 'danger']]) : product.state === 'pending_review' ? decide(product.productId, [['visible', 'Approve', 'primary'], ['removed', 'Reject', 'danger']]) : decide(product.productId, [['visible', 'Restore', 'primary']])}</td></tr>`).join('') +
    '</tbody></table></div>';
  const counts = quality ? Object.entries(quality.counts) : [];
  const report = !quality ? '<p role="status">The data quality report could not be loaded.</p>' :
    `<div class="metric-grid"><div><p>Products checked</p><p class="metric">${quality.checkedProducts}</p></div>${counts.map(([issue, count]) => `<div><p>${escape(issueLabel[issue] ?? issue)}</p><p class="metric">${count}</p></div>`).join('')}</div>` +
    (quality.issues.length ? `<details><summary>Show ${quality.issues.length} issues</summary><div class="table-scroll"><table><caption>Data quality issues</caption><thead><tr><th>Product</th><th>Issue</th><th>Detail</th></tr></thead><tbody>${quality.issues.map(entry => `<tr><td>${escape(entry.title)}<br><span class="mono">${escape(entry.productId)}</span></td><td>${escape(issueLabel[entry.issue] ?? entry.issue)}</td><td>${escape(entry.detail)}</td></tr>`).join('')}</tbody></table></div></details>` : '<p>No issue found.</p>');
  const feed = data.feedErrors === undefined ? '<p role="status">Feed errors could not be loaded.</p>' : !data.feedErrors.length ? '<p>The latest import quarantined no rows.</p>' :
    `<ul>${data.feedErrors.map(entry => `<li>${escape(entry.reason)} · ${entry.count} rows</li>`).join('')}</ul>`;
  const taxonomy = `<div class="table-scroll"><table><caption>System taxonomy (anchored to Google Product Taxonomy)</caption><thead><tr><th>Category</th><th>Google node</th><th>Retailer words mapped to it</th></tr></thead><tbody>` +
    systemCategories.map(name => `<tr><td>${escape(systemTaxonomy[name].label)} <span class="mono">${name}</span></td><td><span class="mono">${systemTaxonomy[name].google.id}</span> ${escape(systemTaxonomy[name].google.path)}</td><td class="muted">${escape(systemTaxonomy[name].synonyms.join(', '))}</td></tr>`).join('') + '</tbody></table></div>';
  return top + review + `<section class="card" id="products"><h2>Products</h2>${filter}${list}<p class="muted">Hidden: off the shelf for now (information being fixed). Removed: taken down for a violation. Both keep the retailer's data; Restore brings the product back.</p></section>` +
    `<section class="card" id="quality"><h2>Data quality</h2>${report}<h3>Feed errors in the latest import</h3>${feed}</section>` +
    `<section class="card" id="taxonomy"><details><summary>How retailer categories are mapped</summary><p class="muted">Every retailer names categories in its own words. On import each word is matched exactly (accents and case ignored) to a system category; an unknown word leaves the product uncategorised and shows up above as "Category not in taxonomy", never guessed.</p>${taxonomy}</details></section>`;
}

export function auditView(data: Audit | undefined) {
  const top = heading('ShowMeOut platform', 'Audit log', 'Decisions about shops, products, catalog sources and portal access, newest first. A shop turning itself on or pausing is listed too.', '/platform/audit');
  if (!data) return top + unavailable('The audit log');
  const kind = { seller: 'Shop', product: 'Product', access: 'Portal access', source: 'Catalog source' } as const;
  return top + `<section class="card" id="audit">${data.events.length ? `<div class="table-scroll"><table><caption>Last ${data.events.length} decisions</caption><thead><tr><th>When</th><th>What</th><th>Target</th><th>Decision</th><th>Reason</th><th>By</th></tr></thead><tbody>` +
    data.events.map(event => `<tr><td>${utc(event.at)}</td><td>${kind[event.kind]}</td><td class="mono">${escape(event.target)}</td><td>${escape(event.state)}</td><td>${escape(event.reason ?? '—')}</td><td class="mono">${escape(event.actor)}</td></tr>`).join('') +
    '</tbody></table></div><p class="muted">By shows the first 8 characters of a one-way hash, not an identity.</p>' : '<p role="status">No decision has been made yet.</p>'}</section>`;
}

// next: the page to come back to after signing in (already checked to be a path on this portal).
export function signedOutView(next?: string) {
  return '<section class="card signed-out"><p class="eyebrow">ShowMeOut portal</p><h1>You are signed out</h1><p class="muted">Sign in to open your workspace. Nothing here is shown until you do.</p><a class="button" href="/login' +
    (next ? '?next=' + encodeURIComponent(next).replace(/'/g, '%27') : '') + '">Sign in</a>' +
    '<p class="muted">New to ShowMeOut? <a href="/login?next=%2Faccess%23register">Become a seller</a>: sign in, register your shop, and ShowMeOut reviews it.</p></section>';
}

// Retailer adapter health, from the middleware's own reads: is the catalog source reachable, when did a feed last import, and did
// any import job fail or keep retrying.
type SourceFacts = { state: string; origin?: string; total?: number; revision?: number; checkedAt?: string };
type ImportFacts = { catalog: { generation: number; activated_at: string | null } | null; imports: { received: number; accepted: number; quarantined: number; created_at: string }[];
  jobs: { id: string; state: string; attempts: number; error_code: string | null; available_at?: string }[] };
export function connectionView(source?: SourceFacts, status?: ImportFacts) {
  const latest = status?.imports[0];
  const failing = status?.jobs.filter(job => job.state === 'dead' || (job.state === 'pending' && job.attempts > 0)) ?? [];
  const age = status?.catalog?.activated_at ? Math.round((Date.now() - new Date(status.catalog.activated_at).getTime()) / 60000) : undefined;
  return `<section class="card" id="adapter-health"><div class="split"><h2>Retailer adapter</h2><span class="badge ${source?.state === 'connected' && !failing.length ? 'ok' : ''}">${!source ? 'Unknown' : source.state === 'connected' ? failing.length ? 'Connected, imports failing' : 'Healthy' : escape(source.state.replaceAll('_', ' '))}</span></div>` +
    '<div class="metric-grid">' +
    `<div><p class="muted">Catalog source</p><p class="metric">${escape(source?.state.replaceAll('_', ' ') ?? 'unavailable')}</p>${source?.checkedAt ? `<p class="muted">Checked ${utc(source.checkedAt)}</p>` : ''}</div>` +
    `<div><p class="muted">Last sync</p><p class="metric">${age === undefined ? '—' : age < 60 ? age + ' min ago' : Math.round(age / 60) + ' h ago'}</p>${latest ? `<p class="muted">${latest.accepted} accepted · ${latest.quarantined} quarantined</p>` : ''}</div>` +
    `<div><p class="muted">Failing import jobs</p><p class="metric">${failing.length}</p></div></div>` +
    (failing.length ? `<ul>${failing.map(job => `<li><span class="mono">${escape(job.id.slice(0, 8))}</span> · ${escape(job.state)} · ${job.attempts} attempts${job.error_code ? ' · ' + escape(job.error_code) : ''}</li>`).join('')}</ul>` : '') +
    '<p class="muted">A sync older than a few hours, or a dead job, means the retailer\'s feed or adapter needs attention.</p></section>';
}
