import type {Orders} from './server.ts';

const escape=(value:unknown)=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[char]!);
const channels={claude:'Claude / MCP',web_agent:'Web agent / UCP',unknown:'Unknown provenance'} as const;
const amount=(value:number)=>new Intl.NumberFormat('en-US').format(value)+' VND';
const utc=(value:string)=>value.slice(0,16).replace('T',' ')+' UTC';

// Read-only order tracking: ShowMeOut-confirmed order summaries and dispatched checkout creation without a known outcome.
// Orders recorded before shops were saved show an unknown shop. No retailer order link: the hosted order page is scoped to the
// buyer's retailer session, not the operator.
// What each refusal means for the operator, in plain words. Unknown codes are shown as they are.
const failureReasons:Record<string,string>={
  price_changed:'A price changed since the item was added; the shopper has to refresh the cart.',
  out_of_stock:'An item sold out before checkout.',
  variant_not_found:'An item is no longer in the retailer catalog.',
  revision_conflict:'The cart changed in another tab or request before checkout.',
  cart_not_active:'The cart was already canceled or checked out.',
  cart_expired:'The cart expired before checkout.',
  empty_cart:'The cart had no items.',
  seller_not_in_cart:'The chosen shop had no items in the cart.',
  checkout_exists:'This cart already had a checkout.',
  checkout_not_active:'The existing checkout was completed, canceled or expired.',
  checkout_expired:'The existing checkout expired.',
  grant_inactive:'Shopping was paused for this shopper.',
  active_cart_exists:'The shopper already had an open cart.',
  catalog_unavailable:'The retailer catalog was not available.',
  retailer_capacity_reached:'The retailer was at capacity.',
};
// The super admin reads the same orders, of every shop, at its own path and with its own heading.
export function ordersView(orders?:Orders,page:{path:string;eyebrow:string;title:string;lead:string}={path:'/orders',eyebrow:'Commerce',title:'Orders',lead:'Orders the retailer confirmed through ShowMeOut, read-only.'}){
  const heading=`<div class="heading"><div><p class="eyebrow">${page.eyebrow}</p><h1>${page.title}</h1><p class="muted">${page.lead}</p></div><a class="refresh" href="${page.path}">Refresh orders</a></div>`;
  if(!orders)return heading+'<section class="card"><p role="status">Order tracking is unavailable.</p></section>';
  const select=(name:string,label:string,options:[string,string][],selected:string)=>`<label>${label}<select name="${name}">${options.map(([value,text])=>`<option value="${value}" ${value===selected?'selected':''}>${text}</option>`).join('')}</select></label>`;
  const filters=`<form method="get" action="${page.path}"><div class="fields">${select('days','UTC calendar window',[['7','Last 7 days'],['30','Last 30 days'],['90','Last 90 days']],String(orders.days))}${select('channel','Channel',[['','All channels'],...Object.entries(channels)],orders.channel??'')}${select('status','Order status',[['','All statuses'],['placed','Placed'],['canceled','Canceled']],orders.status??'')}${select('seller','Shop',[['','All shops'],...orders.sellers.map(seller=>[seller.id,escape(seller.name)] as [string,string]),['unknown','Unknown shop']],orders.seller??'')}</div><button>Apply filters</button></form>`;
  const span=`${escape(orders.from.slice(0,10))} to ${escape(orders.to.slice(0,10))}`;
  const list=orders.orders.length?`<div class="table-scroll"><table><caption>Orders · ${span}, newest first</caption><thead><tr><th>Order</th><th>Status</th><th>Order amount</th><th>Placed (retailer time)</th><th>Channel</th><th>Shop</th></tr></thead><tbody>${orders.orders.map(row=>`<tr><td class="mono">${escape(row.order_id)}</td><td>${escape(row.status)}</td><td>${amount(row.amount)}</td><td>${escape(utc(row.placed_at))}</td><td>${channels[row.channel]}</td><td>${row.seller_name?escape(row.seller_name):'Unknown shop'}</td></tr>`).join('')}</tbody></table></div>${orders.truncated?`<p role="status">Showing the newest ${orders.orders.length} orders. Narrow the window or filters to see older ones.</p>`:''}`:'<p role="status">No ShowMeOut-confirmed orders match this window and these filters.</p>';
  const uncertain=orders.uncertain.length?`<div class="table-scroll"><table><caption>Uncertain checkout requests · dispatched ${span}</caption><thead><tr><th>Request</th><th>State</th><th>Channel</th><th>Dispatched</th></tr></thead><tbody>${orders.uncertain.map(row=>`<tr><td class="mono">${escape(row.id)}</td><td>${row.state==='executing'?'executing':'unknown outcome'}</td><td>${channels[row.channel]}</td><td>${escape(utc(row.dispatched_at))}</td></tr>`).join('')}</tbody></table></div>${orders.uncertainTruncated?`<p role="status">Showing the newest ${orders.uncertain.length} uncertain requests.</p>`:''}`:'<p role="status">No uncertain checkout requests in this window.</p>';
  const failedTotal=orders.failedCheckouts.reduce((sum,row)=>sum+row.count,0);
  const failed=orders.failedCheckouts.length?`<div class="table-scroll"><table><caption>Failed checkouts · ${span}, most frequent first</caption><thead><tr><th>Reason</th><th>What it means</th><th>Channel</th><th>Count</th><th>Last seen</th></tr></thead><tbody>${orders.failedCheckouts.map(row=>`<tr><td class="mono">${escape(row.error)}</td><td>${escape(failureReasons[row.error]??'See the error code.')}</td><td>${channels[row.channel]}</td><td>${row.count}</td><td>${escape(utc(row.last_at))}</td></tr>`).join('')}</tbody></table></div>`:'<p role="status">No failed checkouts in this window.</p>';
  return heading+`<section class="card" id="orders"><div class="split"><div><p class="eyebrow">Synthetic · no payment collected</p><h2>ShowMeOut-confirmed orders</h2></div><span class="badge">Synthetic orders; no payment collected</span></div>${filters}<p class="muted">Only orders the retailer confirmed and ShowMeOut observed, using the retailer's order creation time. This is a subset of retailer orders, not payment or revenue reporting. Orders recorded before shops were saved show an unknown shop.</p>${list}</section><section class="card" id="uncertain"><h2>Uncertain checkout requests</h2><p>Dispatched checkout creation without a known outcome; not an order or payment.</p>${uncertain}</section><section class="card" id="failed-checkouts"><h2>Failed checkouts</h2><p>${failedTotal?`${failedTotal} checkout${failedTotal===1?' was':'s were'} refused in this window, by confirmed reason.`:'Checkout creation the retailer refused, by confirmed reason.'} No checkout or order was created for these.</p>${failed}</section>`;
}
