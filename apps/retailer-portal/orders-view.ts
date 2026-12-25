import {portalTime,vnd,common,language,messages,ui} from './i18n/preferences.ts';
import type {Orders} from './commerce-pages.ts';

const escape=(value:unknown)=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[char]!);
const channels=()=>({claude:'Claude / MCP',web_agent:'Web agent / UCP',unknown:ui().unknownProvenance} as const);
const amount=(value:number)=>vnd(value);

// Read-only order tracking: ShowMeOut-confirmed order summaries and dispatched checkout creation without a known outcome.
// Orders recorded before shops were saved show an unknown shop. No retailer order link: the hosted order page is scoped to the
// buyer's retailer session, not the operator.
// What each refusal means for the operator, in plain words. Unknown codes are shown as they are.
const failureReasons=():Record<string,string>=>({
  price_changed:ui().aPriceChangedSinceTheItem,
  out_of_stock:ui().anItemSoldOutBeforeCheckout,
  variant_not_found:ui().anItemIsNoLongerIn,
  revision_conflict:ui().theCartChangedInAnotherTab,
  cart_not_active:ui().theCartWasAlreadyCanceledOr,
  cart_expired:ui().theCartExpiredBeforeCheckout,
  empty_cart:ui().theCartHadNoItems,
  seller_not_in_cart:ui().theChosenShopHadNoItems,
  checkout_exists:ui().thisCartAlreadyHadACheckout,
  checkout_not_active:ui().theExistingCheckoutWasCompletedCanceled,
  checkout_expired:ui().theExistingCheckoutExpired,
  grant_inactive:ui().shoppingWasPausedForThisShopper,
  active_cart_exists:ui().theShopperAlreadyHadAnOpen,
  catalog_unavailable:ui().theRetailerCatalogWasNotAvailable,
  retailer_capacity_reached:ui().theRetailerWasAtCapacity,
  shop_checkout_not_ready:language()==='vi'?'Shop chưa hoàn tất thiết lập nhận đơn, hoặc đang tạm ngừng nhận đơn mới.':'The shop has not finished its settings for orders, or takes no new ones.',
  shop_suspended:language()==='vi'?'Shop đang bị tạm ngưng.':'The shop is suspended.',
  new_orders_closed:language()==='vi'?'ShowMeOut đang tạm dừng nhận đơn mới.':'ShowMeOut takes no new orders at the moment.',
});
// The super admin reads the same orders, of every shop, at its own path and with its own heading.
export function ordersView(orders?:Orders,page:{path:string;eyebrow:string;title:string;lead:string}={path:'/orders',eyebrow:ui().commerce,title:ui().orders,lead:ui().ordersTheRetailerConfirmedThroughShowMeOut},fixedShop=false,waiting='',covered=false){
  const heading=`<div class="heading"><div><p class="eyebrow">${page.eyebrow}</p><h1>${page.title}</h1><p class="muted">${page.lead}</p></div><a class="refresh" href="${page.path}">${ui().refreshOrders}</a></div>`;
  const shown=(report:string)=>waiting?`${covered?`<div inert>${heading}</div>`:heading}${waiting}<details class="card" id="report"${orders&&(orders.days!==7||orders.channel||orders.status||orders.seller)?' open':''}${covered?' inert':''}><summary>${messages().codOrders.report}</summary>${report}</details>`:heading+report;
  if(!orders)return shown(`<section class="card"><p role="status">${ui().orderTrackingIsUnavailable}</p></section>`);
  const select=(name:string,label:string,options:[string,string][],selected:string)=>`<label>${label}<select name="${name}">${options.map(([value,text])=>`<option value="${value}" ${value===selected?'selected':''}>${text}</option>`).join('')}</select></label>`;
  const filters=`<form method="get" action="${page.path}"><div class="fields">${select('days',ui().utcCalendarWindow,[['7',ui().last7Days],['30',ui().last30Days],['90',ui().last90Days]],String(orders.days))}${select('channel',ui().channel,[['',ui().allChannels],...Object.entries(channels())],orders.channel??'')}${select('status',ui().orderStatus,[['',ui().allStatuses],['placed',ui().placed],['canceled',ui().canceled]],orders.status??'')}${fixedShop?'':select('seller','Shop',[['',ui().allShops],...orders.sellers.map(seller=>[seller.id,escape(seller.name)] as [string,string]),['unknown',ui().unknownShop]],orders.seller??'')}</div><button>${ui().applyFilters}</button></form>`;
  const span=`${escape(orders.from.slice(0,10))} ${common().to} ${escape(orders.to.slice(0,10))}`;
  const list=orders.orders.length?`<div class="table-scroll"><table><caption>${ui().ordersCaption} ${span}${ui().newestFirst}</caption><thead><tr><th>${ui().order}</th><th>${ui().status}</th><th>${ui().orderAmount}</th><th>${ui().placedRetailerTime}</th><th>${ui().channel}</th>${fixedShop?'':'<th>Shop</th>'}</tr></thead><tbody>${orders.orders.map(row=>`<tr><td class="mono">${escape(row.order_id)}</td><td>${escape(row.stage?messages().codOrders.stages[row.stage]:row.status==='placed'?ui().placed:ui().canceled)}</td><td>${amount(row.amount)}</td><td>${escape(portalTime(row.placed_at))}</td><td>${channels()[row.channel]}</td>${fixedShop?'':`<td>${row.seller_name?escape(row.seller_name):ui().unknownShop}</td>`}</tr>`).join('')}</tbody></table></div>${orders.truncated?`<p role="status">${ui().showingTheNewest} ${orders.orders.length} ${ui().ordersNarrowTheWindowOrFilters}</p>`:''}`:`<p role="status">${ui().noShowMeOutConfirmedOrdersMatchThis}</p>`;
  const uncertain=orders.uncertain.length?`<div class="table-scroll"><table><caption>${ui().uncertainCheckoutRequestsDispatched} ${span}</caption><thead><tr><th>${ui().request}</th><th>${ui().state}</th><th>${ui().channel}</th><th>${ui().dispatched}</th></tr></thead><tbody>${orders.uncertain.map(row=>`<tr><td class="mono">${escape(row.id)}</td><td>${row.state==='executing'?common().executing:ui().unknownOutcome}</td><td>${channels()[row.channel]}</td><td>${escape(portalTime(row.dispatched_at))}</td></tr>`).join('')}</tbody></table></div>${orders.uncertainTruncated?`<p role="status">${ui().showingTheNewest} ${orders.uncertain.length} ${ui().uncertainRequests}</p>`:''}`:`<p role="status">${ui().noUncertainCheckoutRequestsInThis}</p>`;
  const failedTotal=orders.failedCheckouts.reduce((sum,row)=>sum+row.count,0);
  const failed=orders.failedCheckouts.length?`<div class="table-scroll"><table><caption>${ui().failedCheckouts} ${span}${ui().mostFrequentFirst}</caption><thead><tr><th>${ui().reason}</th><th>${ui().whatItMeans}</th><th>${ui().channel}</th><th>${ui().count}</th><th>${ui().lastSeen}</th></tr></thead><tbody>${orders.failedCheckouts.map(row=>`<tr><td class="mono">${escape(row.error)}</td><td>${escape(failureReasons()[row.error]??ui().seeTheErrorCode)}</td><td>${channels()[row.channel]}</td><td>${row.count}</td><td>${escape(portalTime(row.last_at))}</td></tr>`).join('')}</tbody></table></div>`:`<p role="status">${ui().noFailedCheckoutsInThisWindow}</p>`;
  return shown(`<section class="card" id="orders"><div class="split"><div><p class="eyebrow">${ui().syntheticNoPaymentCollected}</p><h2>${ui().showmeoutConfirmedOrders}</h2></div></div>${filters}<p class="muted">${ui().onlyOrdersTheRetailerConfirmedAnd}</p>${list}</section><section class="card" id="uncertain"><h2>${ui().uncertainCheckoutRequests}</h2><p>${ui().dispatchedCheckoutCreationWithoutAKnown}</p>${uncertain}</section><section class="card" id="failed-checkouts"><h2>${ui().failedCheckoutsTitle}</h2><p>${failedTotal?`${failedTotal} ${failedTotal===1?common().oneFailed:common().manyFailed} ${ui().refusedInThisWindowByConfirmed}`:ui().checkoutCreationTheRetailerRefusedBy} ${ui().noCheckoutOrOrderWasCreated}</p>${failed}</section>`);
}
