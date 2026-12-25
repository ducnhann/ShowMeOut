// Renders the retailer portal and hosted-checkout pages with fixture data to static HTML (no database or network), for screenshots.
// Run: pnpm tsx scripts/render-ui-snapshots.ts <outDir>
import {mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {portalPage} from '../apps/retailer-portal/view.ts';
import {recipientInputs,loginInputs} from '../apps/mock-retailer/hosted.ts';
import {csrfInput,itemsSummary,page} from '../apps/mock-retailer/page.ts';
import {defaultCheckoutPolicy} from '../packages/contracts/retailer-policy.ts';

const out=process.argv[2]??'output/ui-refresh/after';mkdirSync(out,{recursive:true});
const session={account:'owner@vesna.example',csrf:'x'.repeat(43)} as any;
const policy={revision:4,channels:{claude:true,web_agent:false}};
const writes=[{capability:'cart',writesEnabled:true},{capability:'checkout',writesEnabled:true}];
const channels={policy,readiness:{catalogActivated:true,sourceState:'connected',checkoutState:'connected' as const,commerceControls:writes},
  history:[{revision:4,channels:{claude:true,web_agent:false},changedAt:'2026-10-20T01:02:03.000Z',actor:'abcdef01'},{revision:3,channels:{claude:true,web_agent:true},changedAt:'2026-10-19T09:12:40.000Z',actor:'abcdef01'},{revision:2,channels:{claude:false,web_agent:false},changedAt:'2026-10-18T07:00:00.000Z',actor:'1234abcd'}]};
const status={catalog:{generation:3,source_revision:12,activated_at:'2026-10-19T00:00:00Z'},imports:[{id:'11111111-1111-4111-8111-111111111111',received:120,accepted:118,quarantined:2,created_at:'2026-10-19T00:00:00Z',generation:3}],jobs:[],quarantine:[]};
const source={state:'connected',fields:['ma_san_pham','ma_bien_the','ten','gia_ban','tien_te','ton_kho','url','anh','revision'],origin:'https://retailer.example/catalog',total:120,revision:12,checkedAt:'2026-10-20T01:00:00Z'};
const days=Array.from({length:7},(_,i)=>({day:`2026-10-${14+i}`,orderCount:[2,5,3,8,4,9,6][i]!,orderAmountMinor:[2,5,3,8,4,9,6][i]!*219000}));
const sales={currency:'VND',synthetic:true,days:7,from:'2026-10-14T00:00:00Z',to:'2026-10-21T00:00:00Z',orderCount:37,orderAmountMinor:37*219000,pendingCount:1,byDay:days,byChannel:[{channel:'claude',orderCount:30,orderAmountMinor:30*219000},{channel:'web_agent',orderCount:5,orderAmountMinor:5*219000},{channel:'unknown',orderCount:2,orderAmountMinor:2*219000}]} as any;
const ok=(v:unknown)=>({ok:true as const,value:v as any});
const ops={health:ok({status:'ok',release:'m2',mcpAuth:'oauth',commerce:'enabled',ucpCommerce:'enabled'}),ready:ok({status:'ready'}),controls:ok([{capability:'cart',writesEnabled:true,actor:null,changedAt:null},{capability:'checkout',writesEnabled:true,actor:null,changedAt:null}]),
  shopping:ok({sessions:{retained:14,active:3},operations:[{state:'succeeded',count:9}],admission:{buckets:2,busiest_bucket:4},limits:{retainedSessions:1000,retainedOperations:5000,activeDispatches:20,admissionBuckets:5000}}),
  capabilities:ok({catalog:{state:'enabled',backend:'snapshot_http'},commerce:{state:'enabled'},ucp:{state:'enabled',capabilities:['dev.ucp.shopping.checkout']}}),
  summary:ok({commerceControlEvents:[],requestLimits:{rejectedRequests:0,limitedClients:0,clients:2,windowMinutes:2,limitPerMinute:120}}),checkedAt:'2026-10-20T01:00:00.000Z'} as any;
const cp={state:'connected' as const,policy:{...defaultCheckoutPolicy,revision:4}};
const storePolicies={state:'connected' as const,policies:{revision:3,shipping:'Free shipping over 500,000 VND. Delivery in 2-4 working days within Ho Chi Minh City.',returns:'Unworn items can be returned within 14 days with the receipt.',contact:'support@vesna.example · 028 1234 5678',faq:[{question:'Do you ship abroad?',answer:'Not yet. We deliver within Vietnam only.'}]}};
const orders={synthetic:true as const,days:7 as const,channel:null,status:null,from:'2026-10-14T00:00:00.000Z',to:'2026-10-21T00:00:00.000Z',orders:[{order_id:'6f1c1a8e-2b53-4d5d-9a55-3f7d0a1e9c01',status:'placed' as const,amount:438000,currency:'VND' as const,placed_at:'2026-10-19T08:30:00.000Z',channel:'claude' as const},{order_id:'0b9a7c52-1c44-4a5e-8f6b-7a2d5e3c4b12',status:'canceled' as const,amount:459000,currency:'VND' as const,placed_at:'2026-10-18T14:05:00.000Z',channel:'web_agent' as const}],truncated:false,uncertain:[],uncertainTruncated:false};
const P=(route:string)=>portalPage(route,session,{},source,status,[],undefined,cp,channels as any,sales,undefined,orders as any,storePolicies,ops);
const files:Record<string,string>={
  'portal-overview':P('/'),'portal-channels':P('/channels'),'portal-checkout':P('/checkout'),'portal-catalog':P('/catalog'),'portal-policies':P('/policies'),'portal-orders':P('/orders'),'portal-imports':P('/imports'),'portal-operations':P('/operations'),
};
const items=[{title:'Basic polo shirt M',quantity:2,unitPrice:219000},{title:'Slim jeans 32',quantity:1,unitPrice:459000}];
const policy2={...defaultCheckoutPolicy,fields:{...defaultCheckoutPolicy.fields,email:'optional' as const,deliveryNote:'optional' as const}};
const hidden='<input type="hidden" name="token" value="t"><input type="hidden" name="csrf" value="c">';
files['checkout-continue']=page('Continue checkout',`<p>Use synthetic information only. No payment is collected.</p>${itemsSummary(items)}<h2>Checkout without an account</h2><form class="card" method="post" action="/checkout/guest">${hidden}${recipientInputs(policy2)}<button>Continue to review</button></form><div class="divider">or</div><h2>Sign in to the retailer</h2><form class="card" method="post" action="/checkout/continue">${hidden}${loginInputs}<button class="secondary">Sign in and continue</button></form>`,'VESNA');
files['checkout-review']=page('Review and confirm order',`<p>Synthetic order placement only. No payment is collected or processed.</p>${itemsSummary(items)}<p class="total"><span>Total</span><strong>897,000 VND</strong></p><dl class="ledger recipient-facts"><div><dt>Recipient name</dt><dd>Jane Doe</dd></div><div><dt>Phone</dt><dd>0901234567</dd></div><div><dt>Shipping address</dt><dd>12 Le Loi Street, District 1, Ho Chi Minh City</dd></div></dl><p class="muted">Policy revision 4</p><form method="post" action="/checkout/x/confirm">${csrfInput('c')}<button>Confirm order</button></form><a class="back" href="#">Change recipient information</a>`,'VESNA');
for(const [name,html] of Object.entries(files))writeFileSync(join(out,name+'.html'),html);
console.log(Object.keys(files).join('\n'));
