import {z} from 'zod';
// What a shop needs before AI channels may show it (blockers), what it should look at (warnings) and how complete its product data
// is (score). One definition: the shop's checklist, the super admin's list and bulk approval all read it here. See docs/PORTAL_ONBOARDING.md.
// details: what else the shop writes about the product and shoppers get to read (material, fit, description).
export type ReadinessOffer={id:string;details?:string;productId:string;title:string;productTitle?:string;category?:string;sourceCategory?:string;imageUrl?:string;url?:string;priceMinor:number;
  availability:string;options?:{size?:string;color?:string};fresh:boolean;state:'visible'|'pending_review'};
export const blockerCodes=['not_approved','no_source','no_approved_product','policies_missing','terms_outdated'] as const;
export const warningCodes=['prices_hidden','other_website','website_unknown','details_missing','restricted_words','waiting_review'] as const;
export const issueCodes=['no_image','no_price','price_hidden','unclear_title','url_not_https','other_website','stock_unknown','no_category','no_options','restricted_words'] as const;
export type IssueCode=typeof issueCodes[number];

const https=(value?:string)=>{try{return new URL(value??'').protocol==='https:'}catch{return false}};
// Every fact a shopper needs to recognise the product. A shop without a website has no link to give.
export const validOffer=(o:Pick<ReadinessOffer,'title'|'imageUrl'|'priceMinor'|'url'>)=>!!o.title.trim()&&https(o.imageUrl)&&o.priceMinor>0&&(o.url===undefined||https(o.url));

// Accents matter: "bia" is beer, "bìa" is a cover. Whole words only. A hint for a person to check, never a decision.
const restricted=['rượu','bia','vodka','whisky','whiskey','thuốc lá','thuốc lá điện tử','vape','xì gà','thuốc kê đơn','thuốc kháng sinh','súng','mã tấu','dao găm','bình xịt hơi cay',
  'đồ chơi người lớn','sex toy','sextoy','cờ bạc','cá cược',
  // Typed without accents. Only terms of several words: "bia" and "ruou" alone would hit ordinary names, and "co bac" is also silver.
  'ruou vang','thuoc la','xi ga','thuoc ke don','thuoc khang sinh','ma tau','dao gam','binh xit hoi cay','do choi nguoi lon','ca cuoc'];
const harmless=/((màu|(?<!vang )(đỏ|đô)) rượu|mau ruou)( vang)?|súng nước/gu;
const pattern=new RegExp(`(?<![\\p{L}\\p{N}])(${restricted.join('|')})(?![\\p{L}\\p{N}])`,'u');
export const restrictedWord=(...texts:(string|undefined)[])=>pattern.exec(texts.filter(Boolean).join(' · ').normalize('NFC').toLowerCase()
  // "thuốc-lá" is one term; the dash in "trà thuốc - lá sen" separates two.
  .replace(/\p{Cf}/gu,'').replace(/(?<=\p{L})[\p{Pd}_](?=\p{L})/gu,' ').replace(/\s+/gu,' ').replace(harmless,' '))?.[1];

export const websiteHost=(value:string)=>value.trim().toLowerCase().replace(/^www\./,'');
// The exact host, with or without www. A subdomain can belong to someone else.
export const sameSite=(url:string,website:string)=>{try{return websiteHost(new URL(url).hostname)===websiteHost(website)}catch{return false}};
// The product's own page on the shop's website, where the buyer of a shop that sells there is sent. Nothing when the link leads anywhere else.
export function shopPage(url?:string,website?:string|null){
  if(!url||!website||url.length>1900||!https(url)||!sameSite(url,website))return undefined;
  const page=new URL(url);
  if(page.username||page.password||page.port)return undefined;
  page.searchParams.set('utm_source','showmeout');
  return page.href;
}
const clearTitle=(title:string)=>{const t=title.trim();return [...t].length>=10&&t!==t.toUpperCase()&&!(!/\s/.test(t)&&/\d/.test(t))};

// 100 points. `several`: the product has more than one variant, so shoppers need to tell them apart.
export function rateOffer(o:ReadinessOffer,several:boolean,website?:string,onWebsite=false){
  const issues:IssueCode[]=[];
  let score=0;
  const check=(ok:boolean,points:number,issue:IssueCode)=>{if(ok)score+=points;else issues.push(issue)};
  check(https(o.imageUrl),20,'no_image');
  check(o.priceMinor>0&&o.fresh,20,o.priceMinor>0?'price_hidden':'no_price');
  check(clearTitle(o.title),15,'unclear_title');
  check(o.url===undefined?!onWebsite:https(o.url)&&(!website||sameSite(o.url,website)),15,https(o.url)?'other_website':'url_not_https');
  // What AI channels say about stock. Past its time it is unknown, whatever the shop last sent.
  check(o.fresh&&(o.availability==='in_stock'||o.availability==='out_of_stock'),10,'stock_unknown');
  check(!!o.category,10,'no_category');
  check(!several||!!(o.options?.size||o.options?.color),10,'no_options');
  if(restrictedWord(o.title,o.productTitle,o.sourceCategory,o.details))issues.push('restricted_words');
  return {score,issues};
}
export const band=(score:number)=>score>=80?'good' as const:score>=50?'needs_work' as const:'weak' as const;

const counted=<T extends z.ZodType<string>>(code:T)=>z.strictObject({code,count:z.int().min(0)});
// unchecked: facts that could not be read. Neither missing nor fine, so a shop with any is not ready either.
export const ReadinessSchema=z.strictObject({blockers:z.array(z.enum(blockerCodes)),unchecked:z.array(z.enum(['policies'])),warnings:z.array(counted(z.enum(warningCodes))),
  score:z.int().min(0).max(100).nullable(),band:z.enum(['good','needs_work','weak']).nullable(),topIssues:z.array(counted(z.enum(issueCodes))).max(5),
  counts:z.strictObject({offers:z.int(),valid:z.int(),products:z.int(),approvedProducts:z.int(),waitingProducts:z.int()})});
export type Readiness=z.infer<typeof ReadinessSchema>;
export type ReadinessFacts={approved:boolean;imported:boolean;policies?:{shipping:string;returns:string};termsAccepted:boolean;website?:string;orderMode?:'showmeout'|'website';offers:ReadinessOffer[]};

// offers: live variants of the shop, without products that ShowMeOut hid or removed.
export function assess(facts:ReadinessFacts){
  const products=new Map<string,ReadinessOffer[]>(),onWebsite=facts.orderMode==='website';
  // On the shop's own website an offer sells only through its page there.
  const sells=(o:ReadinessOffer)=>validOffer(o)&&(!onWebsite||!!shopPage(o.url,facts.website));
  for(const o of facts.offers)products.set(o.productId,[...products.get(o.productId)??[],o]);
  const rows=facts.offers.map(o=>({id:o.id,title:o.title,...rateOffer(o,products.get(o.productId)!.length>1,facts.website,onWebsite)}));
  const totals=new Map<IssueCode,number>();
  for(const row of rows)for(const code of row.issues)totals.set(code,(totals.get(code)??0)+1);
  const of=(...codes:IssueCode[])=>rows.filter(row=>row.issues.some(code=>codes.includes(code))).length;
  const groups=[...products.values()],waiting=groups.filter(g=>g[0]!.state==='pending_review').length;
  const sellable=groups.some(g=>g[0]!.state==='visible'&&g.some(sells));
  const blockers=([['not_approved',facts.approved],['no_source',facts.imported],['no_approved_product',sellable],
    ['policies_missing',!facts.policies||!!facts.policies.shipping.trim()&&!!facts.policies.returns.trim()],['terms_outdated',facts.termsAccepted]] as const).filter(([,ok])=>!ok).map(([code])=>code);
  const warnings=([['prices_hidden',of('price_hidden')],['other_website',of('other_website')],['website_unknown',facts.website?0:facts.offers.filter(o=>o.url!==undefined).length],
    ['details_missing',of('no_category','no_options')],['restricted_words',of('restricted_words')],['waiting_review',waiting]] as const)
    .filter(([,count])=>count).map(([code,count])=>({code,count}));
  const score=rows.length?Math.round(rows.reduce((sum,row)=>sum+row.score,0)/rows.length):null;
  const readiness:Readiness={blockers,unchecked:facts.policies?[]:['policies'],warnings,score,band:score===null?null:band(score),
    topIssues:[...totals].sort((a,b)=>b[1]-a[1]||issueCodes.indexOf(a[0])-issueCodes.indexOf(b[0])).slice(0,5).map(([code,count])=>({code,count})),
    counts:{offers:rows.length,valid:facts.offers.filter(sells).length,products:groups.length,approvedProducts:groups.length-waiting,waitingProducts:waiting}};
  return {readiness,rows:rows.filter(row=>row.issues.length).sort((a,b)=>a.score-b.score||(a.id<b.id?-1:1))};
}
// Where the shop stands in the eight steps of docs/PORTAL_ONBOARDING.md. Computed, never stored. selling: buyers can buy, one way or the other.
export const stepOf=({blockers,unchecked}:Pick<Readiness,'blockers'|'unchecked'>,selling=true)=>blockers.includes('not_approved')?3:blockers.includes('no_source')?4:!selling?5:blockers.includes('policies_missing')||unchecked.length?6:blockers.length?7:8;
// A product ShowMeOut may approve together with others: every variant is complete and no word asks for a closer look.
export const meetsStandard=(offers:Pick<ReadinessOffer,'title'|'productTitle'|'details'|'imageUrl'|'priceMinor'|'url'|'sourceCategory'>[])=>offers.length>0&&offers.every(o=>validOffer(o)&&!restrictedWord(o.title,o.productTitle,o.sourceCategory,o.details));
