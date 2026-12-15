import {portalTime,sourceState,common,ui,messages,language} from './i18n/preferences.ts';
import { restrictedIndustries } from '../../packages/contracts/shop-profile.ts';

import type { z } from 'zod';
import type { AuditSchema, PlatformProductsSchema, PlatformSellersSchema, QualitySchema } from '../../apps/api/platform-admin.ts';
import type { ShopListSchema } from '../../apps/api/shops.ts';
import {healthNames,healthView,importReason} from './imports-view.ts';
import {healthStates} from '../api/catalog-sources.ts';
import type {SyncHealth} from '../api/sync-runs.ts';
import { systemCategories, systemTaxonomy } from '../../packages/contracts/system-taxonomy.ts';

// Pages of the ShowMeOut super admin: the platform's administrator. They decide which shops and products shoppers may see and
// read the platform's health and audit trail; they never edit a retailer's catalog, checkout, channels or policies.
export type PlatformSellers = z.infer<typeof PlatformSellersSchema>;
export type PlatformProducts = z.infer<typeof PlatformProductsSchema>;
export type Quality = z.infer<typeof QualitySchema>;
export type Audit = z.infer<typeof AuditSchema>;
export type ModerationData = { products?: PlatformProducts; quality?: Quality; query: { after?:string; q?: string; state?: string };
  feedErrors?: { reason: string; count: number }[] };

const escape = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);
const localTime = (value: string | null) => value ? escape(portalTime(value)) : '—';
const heading = (eyebrow: string, title: string, lead: string, refresh: string) =>
  `<div class="heading"><div><p class="eyebrow">${eyebrow}</p><h1>${title}</h1><p class="muted">${lead}</p></div><a class="refresh" href="${refresh}">${ui().refresh}</a></div>`;
const unavailable = (what: string) => `<section class="card"><p role="status">${what} ${ui().couldNotBeLoaded}</p></section>`;
const sellerLabel=()=>({ active: ui().active, suspended: ui().suspended, locked: ui().locked } as const);
const productLabel=()=>({ visible: ui().visible, hidden: ui().hidden, removed: ui().removedState, pending_review: ui().waitingForReview } as const);
const issueLabel=():Record<string, string>=>({ missing_category: ui().noCategory, unmapped_category: ui().categoryNotInTaxonomy, missing_attributes: ui().missingAttributes,
  price_unusually_low: ui().priceUnusuallyLow, price_unusually_high: ui().priceUnusuallyHigh, stale_price: ui().priceSnapshotExpired });

export type ShopList = z.infer<typeof ShopListSchema>;
// New shops that registered ("Become a seller") and wait for a decision: approve, or reject with a reason the shop will see.
function registrationsView(data: ShopList | undefined, csrf: string, error?: string) {
  if (!data) return `<section class="card" id="registrations"><h2>${ui().newShops}</h2><p role="status">${ui().registrationsCouldNotBeLoaded}</p></section>`;
  const waiting = data.shops.filter(shop => shop.state === 'pending');
  const decided = data.shops.filter(shop => shop.state === 'rejected');
  const decide = (id: string, name: string) =>
    `<form method="post" action="/actions/shop-decide">${csrf}<input type="hidden" name="sellerId" value="${escape(id)}"><button name="state" value="active" class="primary">${ui().approve}</button></form>` +
    `<form method="post" action="/actions/shop-decide">${csrf}<input type="hidden" name="sellerId" value="${escape(id)}"><input type="hidden" name="state" value="rejected">` +
    `<input name="reason" required maxlength="300" aria-label="${common().rejectFor} ${escape(name)}" placeholder="${ui().reasonTheShopSeesIt}"><button class="danger">${ui().reject}</button></form>`;
  const p = messages().platform, a = messages().access;
  const profile = (shop: ShopList['shops'][number]) => {
    const facts = [shop.website && `${p.website}: <a href="https://${escape(shop.website)}" rel="noreferrer noopener" target="_blank">${escape(shop.website)}</a>`,
      shop.industry && `${p.industry}: ${a.industries[shop.industry]}${restrictedIndustries.includes(shop.industry) ? ` <span class="badge">${p.restricted}</span>` : ''}`,
      shop.catalogSize && `${p.size}: ${a.sizes[shop.catalogSize]}`, shop.taxCode && `${p.tax}: ${escape(shop.taxCode)}`].filter(Boolean);
    return facts.length ? `<br><span lang="${language()}">${facts.join('<br>')}</span>` : '';
  };
  const row = (shop: ShopList['shops'][number], actions: boolean) => `<tr><td><strong>${escape(shop.name)}</strong><br><span class="mono">${escape(shop.sellerId)}</span></td>` +
    `<td>${escape(shop.contactName)}<br><span class="muted">${escape(shop.email)} · ${escape(shop.phone)}</span>${profile(shop)}</td><td>${localTime(shop.requestedAt)}<br><span class="muted">${common().terms} ${escape(shop.termsVersion)}</span></td>` +
    `<td class="row-actions stack">${actions ? decide(shop.sellerId, shop.name) : `<span class="badge">${ui().rejected}</span>${shop.reason ? `<p class="muted">${escape(shop.reason)}</p>` : ''}`}</td></tr>`;
  const table = (rows: string, caption: string) => `<div class="table-scroll"><table class="wide"><caption>${caption}</caption><thead><tr><th>Shop</th><th>${ui().contact}</th><th>${ui().sent}</th><th>${ui().decision}</th></tr></thead><tbody>${rows}</tbody></table></div>`;
  return `<section class="card" id="registrations"><div class="split"><h2>${ui().newShops}</h2><span class="badge ${waiting.length ? '' : 'ok'}">${waiting.length ? waiting.length + ' '+common().waiting : ui().noneWaiting}</span></div>` +
    (error ? `<p class="alert" role="alert" tabindex="-1" autofocus>${escape(error === 'reason_required' ? ui().writeAReasonSoTheShop : error === 'only_pending_can_be_decided' ? ui().thisRegistrationWasAlreadyDecided : ui().theDecisionCouldNotBeSaved + error + ').')}</p>` : '') +
    `<p class="muted">${ui().shopsThatRegisteredThroughBecomeA}</p>` +
    (waiting.length ? table(waiting.map(shop => row(shop, true)).join(''), ui().waitingForADecision) : `<p role="status">${ui().noRegistrationIsWaiting}</p>`) +
    (decided.length ? `<details><summary>${ui().rejectedCount}${decided.length})</summary>${table(decided.map(shop => row(shop, false)).join(''), ui().rejectedRegistrations)}</details>` : '') + '</section>';
}

export function sellersView(data: PlatformSellers | undefined, csrf: string, shops?: ShopList, error?: string, sync?: {status:string;list?:SyncHealth}) {
  const top = heading(ui().showmeoutPlatform, ui().retailers, ui().suspendLockOrReactivateAShop, '/platform')+
    `<section class="card"><h2>${language()==='vi'?'Việc cần xem':'Review queue'}</h2>
      <a href="#registrations">${ui().newShops}</a> · <a href="#onboarding-requests">${language()==='vi'?'Yêu cầu hỗ trợ':'Support requests'}</a> ·
      <a href="/platform/catalog?state=pending_review#products">${ui().waitingForReview}</a> · <a href="/access#waiting">${ui().portalAccess}</a></section>`;
  if (!data) return top + registrationsView(shops, csrf, error) + unavailable(ui().retailers);
  // One reason, then the decision: each button submits its own state.
  const decide = (id: string, buttons: [string, string, string][]) =>
    `<form method="post" action="/actions/seller-state">${csrf}<input type="hidden" name="sellerId" value="${escape(id)}">` +
    `<input name="reason" required maxlength="300" aria-label="${common().reasonFor} ${escape(id)}" placeholder="${ui().reasonKeptInTheAuditLog}">` +
    buttons.map(([state, label, kind]) => `<button name="state" value="${state}" class="${kind}">${label}</button>`).join('') + '</form>';
  const rows = data.sellers.map(seller => `<tr><td><strong>${escape(seller.name)}</strong><br><span class="mono">${escape(seller.id)}</span><br><a href="#ready-${escape(seller.id)}">${messages().readiness.title}</a></td>` +
    `<td>${seller.products} ${ui().products} ${seller.offers} ${common().offers}</td><td><span class="badge ${seller.state === 'active' ? 'ok' : ''}">${sellerLabel()[seller.state]}</span>` +
    `${seller.reason ? `<p class="muted">${escape(seller.reason)} · ${localTime(seller.changedAt)}</p>` : ''}</td><td class="row-actions stack">` +
    (seller.state==='active'?`<small>${language()==='vi'?'Cả hai đều ẩn shop trên mọi kênh. Khóa cần xác nhận thêm.':'Both hide this shop on all channels. Lock requires confirmation.'}</small>`:'')+
    (seller.state === 'active' ? decide(seller.id, [['suspended', ui().suspend, 'danger'], ['locked', ui().lock, 'danger']]) : decide(seller.id, [['active', ui().reactivate, 'primary']])) +
    '</td></tr>').join('');
  const listed=sync?.list?.shops??[],chosen=sync?.status??'';
  const health=`<section class="card" id="source-health"><h2>${ui().catalogSync}</h2><form class="window-form" method="get" action="/platform#source-health"><label>${ui().state}<select name="sync"><option value="">${ui().all}</option>${healthStates.map(s=>`<option value="${s}" ${s===chosen?'selected':''}>${healthNames()[s]}</option>`).join('')}</select></label><button>${ui().show}</button></form>${
    !sync?.list?`<p role="status">${ui().syncHealthIsUnavailableRefreshThis}</p>`:!listed.length?`<p role="status">${ui().noShopIsInThisState}</p>`:`<div class="table-scroll"><table><caption>${ui().oldestDataFirst}</caption><thead><tr><th>Shop</th><th>${ui().sourceAndOffers}</th></tr></thead><tbody>${listed.map(s=>
    `<tr><th scope="row">${escape(s.name)}<br><span class="mono">${escape(s.sellerId)}</span></th><td>${healthView(s.health)}</td></tr>`).join('')}</tbody></table></div>`}</section>`;
  return top + registrationsView(shops, csrf, error) + health + `<section class="card" id="retailers"><div class="split"><h2>${ui().shopsOnThePlatform}</h2><span class="badge">${data.sellers.filter(seller => seller.state !== 'active').length} ${ui().notActive}</span></div>` +
    (data.sellers.length ? `<div class="table-scroll"><table class="wide"><caption>${ui().everyShopInTheAcceptedCatalog}</caption><thead><tr><th>Shop</th><th>${ui().catalog}</th><th>${ui().state}</th><th>${ui().action}</th></tr></thead><tbody>${rows}</tbody></table></div>` : `<p role="status">${ui().noShopHasProductsYet}</p>`) +
    `<p class="muted">${ui().suspendTemporaryOverdueComplaintUnderReview}</p></section>`;
}

export function moderationView(data: ModerationData, csrf: string, review = '') {
  const top = heading(ui().showmeoutPlatform, ui().catalogModeration, ui().hideOrRemoveProductsThatBreak, '/platform/catalog');
  const { products, quality, query } = data;
  const search=new URLSearchParams({q:query.q??'',state:query.state??''});
  const first=query.after?`<a href="/platform/catalog?${escape(search)}#products">${language()==='vi'?'Về đầu':'First page'}</a>`:'';
  const last=products?.products.at(-1);
  if(last)search.set('after',last.productId);
  const next=last&&products?.truncated?`<a href="/platform/catalog?${escape(search)}#products">${language()==='vi'?'Trang sau':'Next page'} →</a>`:'';
  const decide = (id: string, buttons: [string, string, string][]) =>
    `<form method="post" action="/actions/product-state">${csrf}<input type="hidden" name="productId" value="${escape(id)}">` +
    `<input name="reason" required maxlength="300" aria-label="${common().reasonFor} ${escape(id)}" placeholder="${ui().reason}">` +
    buttons.map(([state, label, kind]) => `<button name="state" value="${state}" class="${kind}">${label}</button>`).join('') + '</form>';
  const filter = `<form method="get" action="/platform/catalog" class="window-form"><label>${ui().searchProducts}<input name="q" maxlength="100" value="${escape(query.q)}" placeholder="${ui().nameOrProductId}"></label>` +
    `<label>${ui().state}<select name="state">${[['', ui().all], ['pending_review', ui().waitingForReview], ['visible', ui().visible], ['hidden', ui().hidden], ['removed', ui().removedState]].map(([value, text]) => `<option value="${value}" ${value === (query.state ?? '') ? 'selected' : ''}>${text}</option>`).join('')}</select></label><button>${ui().apply}</button></form>`;
  const list = !products ? `<p role="status">${ui().productsCouldNotBeLoaded}</p>` : !products.products.length ? `<p role="status">${ui().noProductMatches}</p>` :
    `<div class="table-scroll"><table class="wide"><caption>${ui().productList}${products.truncated ? ` ${ui().first200}` : ''}</caption><thead><tr><th>${ui().product}</th><th>${ui().category}</th><th>${ui().shops}</th><th>${ui().state}</th><th>${ui().action}</th></tr></thead><tbody>` +
    products.products.map(product => `<tr><td><strong>${escape(product.title)}</strong><br><span class="mono">${escape(product.productId)}</span></td>` +
      `<td>${product.category ? escape(systemTaxonomy[product.category as keyof typeof systemTaxonomy]?.label ?? product.category) : `<span class="badge">${ui().none}</span>`}${product.sourceCategory ? `<br><span class="muted">shop: ${escape(product.sourceCategory)}</span>` : ''}</td>` +
      `<td>${escape(product.sellers.join(', '))}<br><span class="muted">${product.offers} ${common().offers}</span></td>` +
      `<td><span class="badge ${product.state === 'visible' ? 'ok' : ''}">${productLabel()[product.state]}</span>${product.reason ? `<p class="muted">${escape(product.reason)} · ${localTime(product.changedAt)}</p>` : ''}</td>` +
      `<td class="row-actions stack">${product.state === 'visible' ? decide(product.productId, [['hidden', ui().hide, 'danger'], ['removed', ui().remove, 'danger']]) : product.state === 'pending_review' ? decide(product.productId, [['visible', ui().approve, 'primary'], ['removed', ui().reject, 'danger']]) : decide(product.productId, [['visible', ui().restore, 'primary']])}</td></tr>`).join('') +
    '</tbody></table></div>';
  const counts = quality ? Object.entries(quality.counts) : [];
  const report = !quality ? `<p role="status">${ui().theDataQualityReportCouldNot}</p>` :
    `<div class="metric-grid"><div><p>${ui().productsChecked}</p><p class="metric">${quality.checkedProducts}</p></div>${counts.map(([issue, count]) => `<div><p>${escape(issueLabel()[issue] ?? issue)}</p><p class="metric">${count}</p></div>`).join('')}</div>` +
    (quality.issues.length ? `<details><summary>${ui().show} ${quality.issues.length} ${common().issues}</summary><div class="table-scroll"><table><caption>${ui().dataQualityIssues}</caption><thead><tr><th>${ui().product}</th><th>${ui().issue}</th><th>${ui().detail}</th></tr></thead><tbody>${quality.issues.map(entry => `<tr><td>${escape(entry.title)}<br><span class="mono">${escape(entry.productId)}</span></td><td>${escape(issueLabel()[entry.issue] ?? entry.issue)}</td><td>${escape(entry.detail)}</td></tr>`).join('')}</tbody></table></div></details>` : `<p>${ui().noIssueFound}</p>`);
  const feed = data.feedErrors === undefined ? `<p role="status">${ui().feedErrorsCouldNotBeLoaded}</p>` : !data.feedErrors.length ? `<p>${ui().theLatestImportQuarantinedNoRows}</p>` :
    `<ul>${data.feedErrors.map(entry => `<li>${escape(importReason(entry.reason))} · ${entry.count} ${common().rows}</li>`).join('')}</ul>`;
  const taxonomy = `<div class="table-scroll"><table><caption>${ui().systemTaxonomyAnchoredToGoogleProduct}</caption><thead><tr><th>${ui().category}</th><th>${ui().googleNode}</th><th>${ui().retailerWordsMappedToIt}</th></tr></thead><tbody>` +
    systemCategories.map(name => `<tr><td>${escape(systemTaxonomy[name].label)} <span class="mono">${name}</span></td><td><span class="mono">${systemTaxonomy[name].google.id}</span> ${escape(systemTaxonomy[name].google.path)}</td><td class="muted">${escape(systemTaxonomy[name].synonyms.join(', '))}</td></tr>`).join('') + '</tbody></table></div>';
  return top + review + `<section class="card" id="products"><h2>${ui().productList}</h2>${filter}${list}<p>${first} ${next}</p><p class="muted">${ui().hiddenOffTheShelfForNow}</p></section>` +
    `<section class="card" id="quality"><h2>${ui().dataQuality}</h2>${report}<h3>${ui().feedErrorsInTheLatestImport}</h3><p>${language()==='vi'?'Tổng hợp theo lỗi, chưa xác định shop.':'Grouped by issue, shop unknown.'}</p>${feed}</section>` +
    `<section class="card" id="taxonomy"><details><summary>${ui().howRetailerCategoriesAreMapped}</summary><p class="muted">${ui().everyRetailerNamesCategoriesInIts}</p>${taxonomy}</details></section>`;
}

export function auditView(data: Audit | undefined) {
  const top = heading(ui().showmeoutPlatform, ui().auditLog, ui().decisionsAboutShopsProductsCatalogSources, '/platform/audit');
  if (!data) return top + unavailable(ui().theAuditLog);
  const kind = { seller: 'Shop', product: ui().product, access: ui().portalAccess, source: ui().catalogSource } as const;
  return top + `<section class="card" id="audit">${data.events.length ? `<div class="table-scroll"><table><caption>${ui().last} ${data.events.length} ${common().decisions}</caption><thead><tr><th>${ui().when}</th><th>${ui().what}</th><th>${ui().target}</th><th>${ui().decision}</th><th>${ui().reason}</th><th>${ui().by}</th></tr></thead><tbody>` +
    data.events.map(event => `<tr><td>${localTime(event.at)}</td><td>${kind[event.kind]}</td><td class="mono">${escape(event.target)}</td><td>${escape(event.kind==='seller'?sellerLabel()[event.state as keyof ReturnType<typeof sellerLabel>]??event.state:event.kind==='product'?productLabel()[event.state as keyof ReturnType<typeof productLabel>]??event.state:sourceState(event.state))}</td><td>${escape(event.reason ?? '—')}</td><td class="mono">${escape(event.actor)}</td></tr>`).join('') +
    `</tbody></table></div><p class="muted">${ui().byShowsTheFirst8Characters}</p>` : `<p role="status">${ui().noDecisionHasBeenMadeYet}</p>`}</section>`;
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
  return `<section class="card" id="adapter-health"><div class="split"><h2>${ui().retailerAdapter}</h2><span class="badge ${source?.state === 'connected' && status && !failing.length ? 'ok' : ''}">${!source||!status ? ui().unknown : source.state === 'connected' ? failing.length ? ui().connectedImportsFailing : ui().healthy : escape(sourceState(source.state).replaceAll('_', ' '))}</span></div>` +
    `<p>${language()==='vi'?'Chỉ phản ánh nguồn tích hợp chung.':'Shared adapter only.'} <a href="/platform#source-health">${language()==='vi'?'Xem từng shop':'Check individual shops'}</a></p>`+
    '<div class="metric-grid">' +
    `<div><p class="muted">${ui().catalogSource}</p><p class="metric">${escape(source?.state.replaceAll('_', ' ') ?? 'unavailable')}</p>${source?.checkedAt ? `<p class="muted">${ui().checked} ${localTime(source.checkedAt)}</p>` : ''}</div>` +
    `<div><p class="muted">${ui().lastSync}</p><p class="metric">${age === undefined ? '—' : age < 60 ? age + ` ${ui().minAgo}` : Math.round(age / 60) + ` ${ui().hAgo}`}</p>${latest ? `<p class="muted">${latest.accepted} ${ui().acceptedCount} ${latest.quarantined} ${common().quarantined}</p>` : ''}</div>` +
    `<div><p class="muted">${ui().failingImportJobs}</p><p class="metric">${status?failing.length:'—'}</p></div></div>` +
    (failing.length ? `<ul>${failing.map(job => `<li><span class="mono">${escape(job.id.slice(0, 8))}</span> · ${escape(sourceState(job.state))} · ${job.attempts} ${common().attempts}${job.error_code ? ' · ' + escape(importReason(job.error_code)) : ''}</li>`).join('')}</ul>` : '') +
    `<p class="muted">${ui().aSyncOlderThanAFew}</p></section>`;
}
