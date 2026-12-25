import {z} from 'zod';
import {placeOf,provinceOf,wardOf,type Place} from './vn-places.ts';

// How a shop sells through ShowMeOut and is paid on delivery (ADR 0016): where it sends from, where to, at what price, and its terms.
// The shop's page, the buyer's page and the order itself all work the price out here.
export const maxFee=10_000_000;
const fee=z.number().int().min(0).max(maxFee),code=z.string().regex(/^\d{2,5}$/),text=(max:number)=>z.string().trim().max(max);
export const policyTopics=['confirm','delivery','inspection','cancel','returns','refund','complaint'] as const;
export type PolicyTopic=typeof policyTopics[number];
const ZoneSchema=z.strictObject({name:text(60).min(1),wards:z.array(code).min(1).max(400),fee});
export const ShippingSchema=z.strictObject({
  origin:z.strictObject({province:code,ward:code,street:text(200).min(3)}),
  coverage:z.discriminatedUnion('kind',[z.strictObject({kind:z.literal('nationwide')}),z.strictObject({kind:z.literal('province')}),
    z.strictObject({kind:z.literal('list'),provinces:z.array(code).max(34),wards:z.array(code).max(1000)})]),
  // other: empty while the shop does not send to other provinces.
  fee:z.discriminatedUnion('kind',[z.strictObject({kind:z.literal('flat'),amount:fee}),z.strictObject({kind:z.literal('distance'),same:fee.nullable(),other:fee.nullable()})]),
  zones:z.array(ZoneSchema).max(30),
  freeFrom:z.number().int().min(1).max(1_000_000_000).nullable()});
export type Shipping=z.infer<typeof ShippingSchema>;
export const ProfileSchema=z.strictObject({description:text(500),address:text(300),phone:z.string().trim().regex(/^\+?[0-9 .()-]{7,20}$/),email:z.string().trim().email().max(254),support:text(200)});
export const PoliciesSchema=z.strictObject(Object.fromEntries(policyTopics.map(topic=>[topic,text(500).min(3)])) as Record<PolicyTopic,z.ZodString>);
export type ShopPolicies=z.infer<typeof PoliciesSchema>;
export const ShopCheckoutSchema=z.strictObject({profile:ProfileSchema,cod:z.literal(true),shipping:ShippingSchema,policies:PoliciesSchema});
export type ShopCheckout=z.infer<typeof ShopCheckoutSchema>;

// What the shop has written so far. Anything may be missing, and nothing here is used for an order.
const partial=<T extends z.ZodRawShape>(shape:T)=>z.strictObject(shape).partial();
export const DraftSchema=z.strictObject({
  profile:partial({description:text(500),address:text(300),phone:text(20),email:text(254),support:text(200)}),
  cod:z.boolean(),
  shipping:partial({origin:partial({province:code,ward:code,street:text(200)}),coverage:ShippingSchema.shape.coverage,fee:ShippingSchema.shape.fee,zones:ShippingSchema.shape.zones,freeFrom:ShippingSchema.shape.freeFrom}),
  policies:z.strictObject(Object.fromEntries(policyTopics.map(topic=>[topic,text(500)])) as Record<PolicyTopic,z.ZodString>).partial(),
}).partial();
export type Draft=z.infer<typeof DraftSchema>;

// One amount for a place the shop sends to, before free delivery is looked at. Zones win over the general price.
export type FeeRule='zone'|'flat'|'same'|'other';
export const covers=(shipping:Shipping,place:Place)=>{
  const {coverage,origin}=shipping;
  if(coverage.kind==='nationwide')return true;
  if(coverage.kind==='province')return place.province.code===origin.province;
  return coverage.provinces.includes(place.province.code)||coverage.wards.includes(place.ward.code);
};
export function basicFee(shipping:Shipping,place:Place):{amount:number;rule:FeeRule;zone?:string}|undefined{
  const zone=shipping.zones.find(entry=>entry.wards.includes(place.ward.code));
  if(zone)return {amount:zone.fee,rule:'zone',zone:zone.name};
  if(shipping.fee.kind==='flat')return {amount:shipping.fee.amount,rule:'flat'};
  const same=place.province.code===shipping.origin.province,amount=same?shipping.fee.same:shipping.fee.other;
  return amount===null?undefined:{amount,rule:same?'same':'other'};
}
export type Quote={covered:false}|{covered:true;fee:number;before:number;rule:FeeRule;zone?:string;free:boolean};
// goods: what this shop's items cost after its discounts.
export function quote(shipping:Shipping,place:Place,goods:number):Quote{
  if(!covers(shipping,place))return {covered:false};
  const basic=basicFee(shipping,place);
  if(!basic)return {covered:false};
  const free=shipping.freeFrom!==null&&goods>=shipping.freeFrom;
  return {covered:true,fee:free?0:basic.amount,before:basic.amount,rule:basic.rule,...(basic.zone?{zone:basic.zone}:{}),free};
}

export const problemCodes=['order_email','cod','profile','origin','coverage','coverage_empty','fee','fee_same_missing','fee_other_missing','place_unknown','zone_overlap','zone_outside','policies'] as const;
export type ProblemCode=typeof problemCodes[number];
// Everything that stands between a draft and selling. An empty list means that every covered place has exactly one price.
export function problemsOf(draft:Draft,emailVerified:boolean):ProblemCode[]{
  const found=new Set<ProblemCode>();
  if(!emailVerified)found.add('order_email');
  if(draft.cod!==true)found.add('cod');
  if(!ProfileSchema.safeParse(draft.profile??{}).success||!draft.profile?.support||!draft.profile.address)found.add('profile');
  if(!PoliciesSchema.safeParse(draft.policies??{}).success)found.add('policies');
  const {origin,coverage,fee,zones=[]}=draft.shipping??{};
  if(!origin?.street||origin.street.length<3||!placeOf(origin.province??'',origin.ward??''))found.add('origin');
  if(!coverage)found.add('coverage');
  else if(coverage.kind==='list'){
    if(!coverage.provinces.length&&!coverage.wards.length)found.add('coverage_empty');
    if(coverage.provinces.some(entry=>!provinceOf(entry))||coverage.wards.some(entry=>!wardOf(entry)))found.add('place_unknown');
  }
  if(!fee)found.add('fee');
  const listed=zones.flatMap(zone=>zone.wards);
  if(new Set(listed).size!==listed.length)found.add('zone_overlap');
  if(listed.some(entry=>!wardOf(entry)))found.add('place_unknown');
  const parsed=ShippingSchema.safeParse({...draft.shipping,zones,freeFrom:draft.shipping?.freeFrom??null});
  if(parsed.success&&!found.has('origin')&&!found.has('place_unknown')){
    const shipping=parsed.data,places=(entry:string)=>{const ward=wardOf(entry)!;return placeOf(ward.province.code,entry)!};
    if(listed.some(entry=>!covers(shipping,places(entry))))found.add('zone_outside');
    if(shipping.fee.kind==='distance'){
      // Which kinds of place still need the general price once the zones have taken theirs.
      const {coverage}=shipping,home=shipping.origin.province,zoned=new Set(listed);
      const open=(province:string)=>provinceOf(province)!.wards.some(([entry])=>!zoned.has(entry)&&covers(shipping,places(entry)));
      const reached=coverage.kind==='province'?[home]:coverage.kind==='nationwide'?undefined:[...new Set([...coverage.provinces,...coverage.wards.map(entry=>wardOf(entry)!.province.code)])];
      if(shipping.fee.same===null&&(!reached||reached.includes(home))&&open(home))found.add('fee_same_missing');
      if(shipping.fee.other===null&&(!reached||reached.some(entry=>entry!==home&&open(entry))))found.add('fee_other_missing');
    }
  }else if(fee&&coverage&&!parsed.success&&!found.has('origin'))found.add('fee');
  return problemCodes.filter(entry=>found.has(entry));
}
export const activeFrom=(draft:Draft):ShopCheckout=>ShopCheckoutSchema.parse({profile:draft.profile,cod:draft.cod,policies:draft.policies,shipping:{...draft.shipping,zones:draft.shipping?.zones??[],freeFrom:draft.shipping?.freeFrom??null}});

// What the retailer tells ShowMeOut about one shop's settings.
const time=z.iso.datetime();
export const ShopCheckoutViewSchema=z.strictObject({draft:DraftSchema,revision:z.number().int().min(0),problems:z.array(z.enum(problemCodes)),
  orderEmail:z.strictObject({address:z.string(),verified:z.boolean()}).nullable(),active:ShopCheckoutSchema.nullable(),version:z.number().int().min(0),changed:z.boolean(),
  // accepting: the shop's own switch. open: whether ShowMeOut takes new orders at all.
  accepting:z.boolean(),open:z.boolean(),hasLogo:z.boolean(),
  history:z.array(z.strictObject({version:z.number().int(),at:time,actor:z.string(),summary:ShippingSchema})).max(20)});
export type ShopCheckoutView=z.infer<typeof ShopCheckoutViewSchema>;
export const ShopCheckoutActionSchema=z.discriminatedUnion('action',[
  z.strictObject({action:z.literal('save'),revision:z.number().int().min(0),draft:DraftSchema}),
  z.strictObject({action:z.literal('send_code'),email:z.string().trim().email().max(254)}),
  z.strictObject({action:z.literal('check_code'),email:z.string().trim().email().max(254),code:z.string().regex(/^\d{6}$/)}),
  z.strictObject({action:z.literal('activate'),revision:z.number().int().min(0),confirm:z.literal(true)}),
  z.strictObject({action:z.literal('accepting'),on:z.boolean()}),
  // A picture of at most 500 KB. It is drawn again before anyone sees it.
  z.strictObject({action:z.literal('logo'),image:z.base64().max(700_000).nullable()}),
]);
export type ShopCheckoutAction=z.infer<typeof ShopCheckoutActionSchema>;

// A shop proves that a website is its own by publishing this line there. It names the shop, so one shop's proof is worth nothing to another.
export const websiteProofPath='/.well-known/showmeout-verification.txt';
export const websiteProof=(tenant:string,seller:string)=>`showmeout-verification=${tenant}.${seller}`;
