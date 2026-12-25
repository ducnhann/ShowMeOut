import {z} from 'zod';

// An order that the buyer pays on delivery, for shops without a website of their own (ADR 0016). The buyer sees the whole amount before
// ordering. The shop confirms, and may only lower it: a smaller order goes back to the buyer first.
export const codStages=['requested','awaiting_buyer','preparing','shipped','delivered','delivery_failed','completed','canceled','rejected'] as const;
export const CodStageSchema=z.enum(codStages);
export type CodStage=z.infer<typeof CodStageSchema>;
export const lostStages:readonly CodStage[]=['rejected','canceled'];
export const endedStages:readonly CodStage[]=['completed',...lostStages];
// An order counts as a sale once the shop has confirmed it and until it is known to have failed.
export const soldStages:readonly CodStage[]=['preparing','shipped','delivered','completed'];
// How long each side has, in milliseconds. These are the plan's proposals for the demo, not terms agreed with real shops.
const minute=60_000,hour=60*minute,day=24*hour;
export const codTimes={shopAnswer:24*hour,buyerAnswer:24*hour,dueSoon:6*hour,remind:3*day,remindAhead:day,complete:7*day,link:30*day,emailCode:5*minute,caseAnswer:48*hour,caseAfterEnd:7*day,nudgeEvery:4*hour} as const;

// Who did a step, and why.
export const actors=['buyer','shop','admin','system'] as const;
export type Actor=typeof actors[number];
export const reasonCodes=['out_of_stock','wrong_price','cannot_deliver_there','cannot_reach_buyer','suspected_fake','buyer_changed_mind','found_cheaper','wrong_details','takes_too_long',
  'buyer_refused_parcel','buyer_absent','address_wrong','damaged_on_the_way','returned_to_shop','shop_timeout','buyer_timeout','change_declined','other'] as const;
export type ReasonCode=typeof reasonCodes[number];
export const shopReasons={reject:['out_of_stock','wrong_price','cannot_deliver_there','suspected_fake','other'],adjust:['out_of_stock','wrong_price','other'],
  cancel:['out_of_stock','cannot_deliver_there','cannot_reach_buyer','buyer_changed_mind','returned_to_shop','other'],fail:['cannot_reach_buyer','buyer_absent','buyer_refused_parcel','address_wrong','damaged_on_the_way','other']} as const satisfies Record<string,readonly ReasonCode[]>;
export const buyerReasons=['buyer_changed_mind','found_cheaper','wrong_details','takes_too_long','other'] as const satisfies readonly ReasonCode[];
type Said=readonly [en:string,vi:string];
export const reasonText:Readonly<Record<ReasonCode,Said>>={out_of_stock:['Out of stock','Hết hàng'],wrong_price:['The price was wrong','Giá bị sai'],cannot_deliver_there:['Cannot deliver there','Không giao được đến nơi này'],
  cannot_reach_buyer:['The buyer cannot be reached','Không liên lạc được khách'],suspected_fake:['The order does not look real','Nghi đơn ảo'],buyer_changed_mind:['The buyer changed their mind','Khách đổi ý'],
  found_cheaper:['Found it cheaper elsewhere','Tìm được giá tốt hơn'],wrong_details:['Wrong item or delivery details','Đặt nhầm món hoặc sai thông tin'],takes_too_long:['It takes too long','Chờ quá lâu'],
  buyer_refused_parcel:['The buyer refused the parcel','Khách không nhận hàng'],buyer_absent:['Nobody was there','Không có người nhận'],address_wrong:['The address is wrong','Sai địa chỉ'],damaged_on_the_way:['Damaged on the way','Hàng hỏng khi vận chuyển'],
  returned_to_shop:['The goods came back to the shop','Shop đã nhận lại hàng'],shop_timeout:['The shop did not answer in time','Shop không trả lời trong thời hạn'],buyer_timeout:['The change was not answered in time','Khách không trả lời thay đổi trong thời hạn'],
  change_declined:['The buyer did not agree to the change','Khách không đồng ý thay đổi'],other:['Another reason','Lý do khác']};
export const ReasonSchema=z.strictObject({code:z.enum(reasonCodes).nullable(),text:z.string().nullable()});
export type Reason=z.infer<typeof ReasonSchema>;
export const saidReason=(reason:Reason|null|undefined,vietnamese=true)=>[reason?.code&&reason.code!=='other'?reasonText[reason.code][vietnamese?1:0]:'',reason?.text].filter(Boolean).join(': ');
// "Other" says nothing by itself, so it needs words.
const reasonOf=<T extends readonly [string,...string[]]>(codes:T)=>z.strictObject({code:z.enum(codes),text:z.string().trim().max(300).optional()}).refine(value=>value.code!=='other'||(value.text?.length??0)>=3,{message:'reason_text_required',path:['text']});

const money=z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),time=z.iso.datetime(),revision=z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
export const LineSchema=z.strictObject({variantId:z.string().optional(),title:z.string(),quantity:z.number().int().positive(),unitPrice:money});
export type Line=z.infer<typeof LineSchema>;
const named=z.strictObject({code:z.string(),name:z.string()});
export const RecipientSchema=z.strictObject({name:z.string(),phone:z.string(),address:z.string(),email:z.string(),deliveryNote:z.string().optional(),street:z.string().optional(),province:named.optional(),ward:named.optional()});
const Sums={items:z.array(LineSchema).max(50),subtotal:money,discount:money};

// Disputes stand beside the order: an order can be completed while its complaint is still open.
export const caseStates=['waiting_shop','waiting_buyer','needs_admin','reviewing','remedy_required','resolved','closed'] as const;
export type CaseState=typeof caseStates[number];
export const openCaseStates:readonly CaseState[]=['waiting_shop','waiting_buyer','needs_admin','reviewing','remedy_required'];
export const caseReasons=['not_received','wrong_or_missing','not_as_described','wrong_cod','shop_silent','unfair_cancel','other'] as const;
export const seriousReasons:readonly string[]=['wrong_cod','unfair_cancel'];
export const caseWishes=['redeliver','exchange','refund','explain','other'] as const;
export const caseReasonText:Readonly<Record<typeof caseReasons[number],Said>>={not_received:['I did not receive it','Chưa nhận được hàng'],wrong_or_missing:['Wrong, missing or damaged items','Sai, thiếu hoặc hỏng hàng'],
  not_as_described:['Not as described','Khác mô tả'],wrong_cod:['Charged a different amount','Thu sai tiền COD'],shop_silent:['The shop does not answer','Shop im lặng'],unfair_cancel:['Refused or canceled without a good reason','Từ chối hoặc hủy bất hợp lý'],other:['Something else','Lý do khác']};
export const caseWishText:Readonly<Record<typeof caseWishes[number],Said>>={redeliver:['Send what is missing','Giao bù'],exchange:['Exchange or return','Đổi trả'],refund:['Money back from the shop','Shop hoàn tiền trực tiếp'],explain:['An explanation','Giải thích'],other:['Something else','Khác']};
export const caseStateText:Readonly<Record<CaseState,Said>>={waiting_shop:['Waiting for the shop','Chờ shop'],waiting_buyer:['Waiting for the buyer','Chờ khách'],needs_admin:['Needs ShowMeOut','Cần can thiệp'],reviewing:['ShowMeOut is looking into it','Đang xem xét'],
  remedy_required:['The shop has to put it right','Yêu cầu khắc phục'],resolved:['Resolved','Đã giải quyết'],closed:['Closed','Đã đóng']};
export const messageKinds=['opened','message','evidence','offer','explain','agreed','escalated','overdue','taken','ask','decision','remedied','verified','closed'] as const;
const PhotoSchema=z.strictObject({id:z.uuid()});
export const CaseSchema=z.strictObject({id:z.uuid(),code:z.string(),orderId:z.uuid(),orderCode:z.string(),sellerId:z.string(),sellerName:z.string(),reason:z.enum(caseReasons),wish:z.enum(caseWishes),state:z.enum(caseStates),
  revision,createdAt:time,updatedAt:time,dueAt:time.nullable(),overdue:z.boolean(),serious:z.boolean(),handler:z.string().nullable(),
  decision:z.strictObject({outcome:z.enum(['shop','buyer','both_agree']),reason:z.string(),remedy:z.string().nullable(),sanction:z.string(),at:time}).nullable(),
  messages:z.array(z.strictObject({id:z.uuid(),by:z.enum(actors),kind:z.enum(messageKinds),text:z.string(),offer:z.enum(caseWishes).nullable(),at:time,photos:z.array(PhotoSchema).max(4)}))});
export type Case=z.infer<typeof CaseSchema>;

export const eventKinds=['placed','confirmed','rejected','proposed','price_lowered','withdrawn','agreed','declined','canceled','shipped','delivered','failed','completed','nudged','upgraded'] as const;
export type EventKind=typeof eventKinds[number];
export const CodOrderSchema=z.strictObject({id:z.uuid(),code:z.string().max(20),sellerId:z.string().max(64),sellerName:z.string().max(120),channel:z.string().nullable(),stage:CodStageSchema,revision,...Sums,
  // goods after the discount
  total:money,shippingFee:money,freeShipping:z.boolean(),cod:money,
  original:z.strictObject({...Sums,cod:money}).nullable(),
  proposal:z.strictObject({...Sums,cod:money,reason:ReasonSchema.nullable(),createdAt:time}).nullable(),
  shopMessage:z.string().max(300).nullable(),reason:ReasonSchema.nullable(),endedBy:z.enum(actors).nullable(),recipient:RecipientSchema,
  terms:z.strictObject({version:z.number().int(),policies:z.record(z.string(),z.string()),support:z.string(),phone:z.string(),email:z.string()}).nullable(),
  createdAt:time,dueAt:time.nullable(),shippedAt:time.nullable(),deliveredAt:time.nullable(),endedAt:time.nullable(),canNudge:z.boolean(),canComplain:z.boolean(),
  events:z.array(z.strictObject({at:time,by:z.enum(actors),kind:z.enum(eventKinds),reason:ReasonSchema.nullable()})),cases:z.array(CaseSchema),
  // The buyer only learns of a step by email, so the shop is told when one did not go out.
  mailFailed:z.boolean()});
export type CodOrder=z.infer<typeof CodOrderSchema>;

// The shop's table.
export const orderTabs=['requested','awaiting_buyer','preparing','shipped','delivered','delivery_failed','completed','lost','disputed'] as const;
export const orderSorts=['newest','oldest','due','amount'] as const;
export const pageSize=20;
const date=z.iso.date();
export const OrderQuerySchema=z.strictObject({tab:z.enum(orderTabs).optional(),q:z.string().trim().max(100).optional(),from:date.optional(),to:date.optional(),channel:z.string().max(40).optional(),sort:z.enum(orderSorts).default('newest'),page:z.coerce.number().int().min(1).max(5000).default(1)});
export type OrderQuery=z.infer<typeof OrderQuerySchema>;
export const OrderRowSchema=z.strictObject({id:z.uuid(),code:z.string(),sellerName:z.string(),buyer:z.string(),phone:z.string(),pieces:z.number().int(),cod:money,stage:CodStageSchema,revision,channel:z.string().nullable(),createdAt:time,dueAt:time.nullable(),openCase:z.string().nullable(),mailFailed:z.boolean(),canNudge:z.boolean()});
export type OrderRow=z.infer<typeof OrderRowSchema>;
export const OrderPageSchema=z.strictObject({orders:z.array(OrderRowSchema).max(pageSize),total:z.number().int(),page:z.number().int(),counts:z.record(z.string(),z.number().int()),channels:z.array(z.string())});
export type OrderPage=z.infer<typeof OrderPageSchema>;

// What a shop may do at each step. The page and the retailer both ask this list.
export const shopMoves:Readonly<Record<CodStage,readonly string[]>>={requested:['confirm','adjust','reject'],awaiting_buyer:['nudge','withdraw','cancel'],preparing:['ship','cancel'],shipped:['delivered','fail'],
  delivered:['nudge'],delivery_failed:['ship','cancel'],completed:[],canceled:[],rejected:[]};
export const buyerMoves:Readonly<Record<CodStage,readonly string[]>>={requested:['cancel'],awaiting_buyer:['agree','decline'],preparing:['cancel'],shipped:['received'],delivered:['received'],delivery_failed:[],completed:[],canceled:[],rejected:[]};
const note=z.string().trim().max(300).optional();
export const ShopActionSchema=z.discriminatedUnion('action',[
  z.strictObject({action:z.literal('confirm'),revision,message:note}),
  z.strictObject({action:z.literal('reject'),revision,reason:reasonOf(shopReasons.reject)}),
  // One entry for each line of the order, in its order. A quantity of 0 drops the line.
  z.strictObject({action:z.literal('adjust'),revision,lines:z.array(z.strictObject({quantity:z.number().int().min(0).max(20),unitPrice:money})).min(1).max(50),reason:reasonOf(shopReasons.adjust)}),
  z.strictObject({action:z.literal('withdraw'),revision}),z.strictObject({action:z.literal('nudge'),revision}),
  z.strictObject({action:z.literal('cancel'),revision,reason:reasonOf(shopReasons.cancel)}),
  z.strictObject({action:z.literal('ship'),revision,message:note}),z.strictObject({action:z.literal('delivered'),revision}),
  z.strictObject({action:z.literal('fail'),revision,reason:reasonOf(shopReasons.fail)}),
]);
export type ShopAction=z.infer<typeof ShopActionSchema>;
export const BuyerActionSchema=z.discriminatedUnion('action',[z.strictObject({action:z.literal('agree'),revision}),z.strictObject({action:z.literal('decline'),revision}),z.strictObject({action:z.literal('received'),revision}),
  z.strictObject({action:z.literal('cancel'),revision,reason:reasonOf(buyerReasons)})]);
export type BuyerAction=z.infer<typeof BuyerActionSchema>;

// A smaller or cheaper version of an order. Never a dearer one: the discount shrinks with the goods, rounded in the buyer's favour,
// and the delivery fee, free delivery included, stays as it was agreed.
export type Adjusted={kind:'price'|'items';items:Line[];subtotal:number;discount:number};
export function adjusted(order:{items:readonly Line[];subtotal:number;discount:number},lines:readonly {quantity:number;unitPrice:number}[]):Adjusted|{error:'lines_mismatch'|'only_lower'|'nothing_changed'|'nothing_left'}{
  if(lines.length!==order.items.length)return {error:'lines_mismatch'};
  let kind:Adjusted['kind']|undefined;
  const items:Line[]=[];
  for(const [index,line] of lines.entries()){
    const was=order.items[index]!;
    if(line.quantity>was.quantity||line.quantity>0&&line.unitPrice>was.unitPrice)return {error:'only_lower'};
    if(line.quantity<was.quantity)kind='items';
    else if(line.unitPrice<was.unitPrice)kind??='price';
    if(line.quantity)items.push({...was,quantity:line.quantity,unitPrice:line.unitPrice});
  }
  if(!items.length)return {error:'nothing_left'};
  if(!kind)return {error:'nothing_changed'};
  const subtotal=items.reduce((sum,line)=>sum+line.quantity*line.unitPrice,0);
  return {kind,items,subtotal,discount:order.subtotal?Math.min(subtotal,Number((BigInt(order.discount)*BigInt(subtotal)+BigInt(order.subtotal)-1n)/BigInt(order.subtotal))):0};
}

const words=(min:number)=>z.string().trim().min(min).max(1000);
export const CaseActionSchema=z.discriminatedUnion('action',[
  // The shop.
  z.strictObject({action:z.literal('reply'),revision,kind:z.enum(['message','evidence','offer','explain']),offer:z.enum(caseWishes).optional(),text:words(2)}).refine(value=>value.kind!=='offer'||!!value.offer,{message:'offer_required',path:['offer']}),
  z.strictObject({action:z.literal('remedied'),revision,text:words(2)}),
  // ShowMeOut.
  z.strictObject({action:z.literal('take'),revision}),z.strictObject({action:z.literal('ask'),revision,to:z.enum(['shop','buyer']),text:words(2)}),
  z.strictObject({action:z.literal('decide'),revision,outcome:z.enum(['shop','buyer','both_agree']),text:words(3),remedy:z.string().trim().max(500).optional(),sanction:z.enum(['none','warn','hide_product','suspended','locked']).default('none')}),
  z.strictObject({action:z.literal('verify'),revision,text:words(2)}),z.strictObject({action:z.literal('close'),revision,text:words(3)}),
]);
export type CaseAction=z.infer<typeof CaseActionSchema>;
export const shopCaseActions=['reply','remedied'] as const;
export const caseMoves:Readonly<Record<CaseState,readonly CaseAction['action'][]>>={waiting_shop:['reply','take'],waiting_buyer:['reply','take'],needs_admin:['reply','take'],reviewing:['reply','ask','decide'],
  remedy_required:['reply','remedied','ask','verify'],resolved:['close'],closed:[]};
export const CaseQuerySchema=z.strictObject({q:z.string().trim().max(100).optional(),seller:z.string().max(64).optional(),reason:z.enum(caseReasons).optional(),state:z.enum([...caseStates,'open']).optional(),overdue:z.literal('1').optional(),from:date.optional(),to:date.optional(),page:z.coerce.number().int().min(1).max(5000).default(1)});
export type CaseQuery=z.infer<typeof CaseQuerySchema>;
export const CasePageSchema=z.strictObject({cases:z.array(CaseSchema.omit({messages:true,decision:true})).max(pageSize),total:z.number().int(),page:z.number().int(),counts:z.strictObject({needsAdmin:z.number().int(),open:z.number().int(),overdue:z.number().int()}),
  // orders: every order the shop has been asked for, the number its complaints are measured against.
  shops:z.array(z.strictObject({sellerId:z.string(),sellerName:z.string(),cases:z.number().int(),open:z.number().int(),disputedOrders:z.number().int(),orders:z.number().int()}))});
export type CasePage=z.infer<typeof CasePageSchema>;
// ShowMeOut decides without the buyer's street, full phone number or email.
export const CaseFileSchema=z.strictObject({case:CaseSchema,order:CodOrderSchema});
export type CaseFile=z.infer<typeof CaseFileSchema>;

export const noticeKinds=['order_new','order_agreed','order_declined','order_canceled','order_received','order_due_soon','order_expired','order_completed','case_new','case_message','case_evidence','case_escalated','case_overdue','case_agreed','case_asked','case_decided','case_remedied','case_closed'] as const;
export const NoticeSchema=z.strictObject({id:z.uuid(),kind:z.enum(noticeKinds),orderId:z.uuid(),orderCode:z.string(),caseId:z.uuid().nullable(),caseCode:z.string().nullable(),sellerName:z.string(),at:time,read:z.boolean()});
export const NoticeListSchema=z.strictObject({notices:z.array(NoticeSchema).max(100),unread:z.number().int()});
export type Notice=z.infer<typeof NoticeSchema>;

// Whose orders a caller may touch: one shop's, or everyone's but the named shops'.
export const CodScopeSchema=z.strictObject({seller:z.string().max(64).optional(),except:z.array(z.string().max(64)).max(1000).optional()});
export type CodScope=z.infer<typeof CodScopeSchema>;

// What a chat says about such an order: a short status and one sentence, in English and Vietnamese. The buyer acts on the page behind
// the link in the email, so a chat only tells where the order stands and never offers the link itself.
export const codReview:Said=['Fill in the delivery details on ShowMeOut’s order page. It shows the full amount with delivery before you order, and you pay when the goods arrive.',
  'Điền thông tin nhận hàng trên trang đặt hàng của ShowMeOut. Bạn thấy tổng tiền gồm phí giao trước khi đặt, và trả tiền khi nhận hàng.'];
export const stageInChat:Readonly<Record<CodStage,{label:Said;about:Said}>>={
  requested:{label:['Waiting for the shop','Chờ shop xác nhận'],about:['The shop has your order and checks its stock. You get an email when it answers.','Shop đã nhận đơn và đang kiểm tra hàng. Bạn sẽ nhận email khi shop trả lời.']},
  awaiting_buyer:{label:['Waiting for your answer','Chờ bạn duyệt thay đổi'],about:['The shop cannot send everything and proposes a smaller order. Open the link in your email to agree or cancel.','Shop không đủ hàng và đề xuất giảm đơn. Mở link trong email để đồng ý hoặc hủy.']},
  preparing:{label:['The shop is preparing it','Shop đang chuẩn bị'],about:['The shop confirmed your order. You get an email when it is sent.','Shop đã xác nhận đơn. Bạn sẽ nhận email khi hàng được gửi đi.']},
  shipped:{label:['On its way','Đang giao'],about:['The order is on its way. Pay on delivery, then confirm through the link in your email.','Hàng đang trên đường giao. Trả tiền khi nhận hàng, rồi xác nhận qua link trong email.']},
  delivered:{label:['Delivered, waiting for you to confirm','Chờ bạn xác nhận đã nhận'],about:['The shop says it was delivered. Confirm, or report a problem, through the link in your email.','Shop báo đã giao. Xác nhận hoặc báo vấn đề qua link trong email.']},
  delivery_failed:{label:['Delivery failed','Giao không thành công'],about:['The delivery did not succeed. The shop will try again or cancel the order.','Giao hàng chưa thành công. Shop sẽ giao lại hoặc hủy đơn.']},
  completed:{label:['Completed','Đã hoàn tất'],about:['The order is completed.','Đơn đã hoàn tất.']},
  canceled:{label:['Canceled','Đã hủy'],about:['This order was canceled.','Đơn này đã hủy.']},
  rejected:{label:['Declined by the shop','Shop không nhận'],about:['The shop could not take this order. You pay nothing.','Shop không nhận đơn này. Bạn không phải trả tiền.']},
};
