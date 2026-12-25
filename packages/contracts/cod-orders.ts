import {z} from 'zod';

// An order that the buyer pays on delivery, for shops without a website of their own (ADR 0014). The buyer asks, the shop answers with
// a delivery fee, the buyer agrees to the final price, and only then does the shop send anything.
export const codStages=['requested','awaiting_buyer','agreed','shipped','received','rejected','canceled','expired','undelivered'] as const;
export const CodStageSchema=z.enum(codStages);
export type CodStage=z.infer<typeof CodStageSchema>;
export const lostStages:readonly CodStage[]=['rejected','canceled','expired','undelivered'];
export const endedStages:readonly CodStage[]=['received',...lostStages];
// An order counts as a sale once the buyer has agreed to the final price.
export const soldStages:readonly CodStage[]=['agreed','shipped','received'];
// How long each side has, in milliseconds. A step nobody takes ends by itself, so no order stays open for ever.
const minute=60_000,hour=60*minute,day=24*hour;
export const codTimes={shopAnswer:48*hour,buyerAnswer:48*hour,remind:3*day,complete:7*day,link:30*day,emailCode:10*minute} as const;

const money=z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),time=z.iso.datetime();
export const maxShippingFee=10_000_000;
export const CodOrderSchema=z.strictObject({id:z.uuid(),code:z.string().max(20),sellerId:z.string().max(64),sellerName:z.string().max(120),stage:CodStageSchema,
  revision:z.number().int().positive(),items:z.array(z.strictObject({title:z.string(),quantity:z.number().int().positive(),unitPrice:money})).max(50),
  subtotal:money,discount:money,total:money,shippingFee:money.nullable(),shopMessage:z.string().max(300).nullable(),reason:z.string().max(300).nullable(),
  endedBy:z.enum(['buyer','shop','system']).nullable(),
  recipient:z.strictObject({name:z.string(),phone:z.string(),address:z.string(),email:z.string(),deliveryNote:z.string().optional()}),
  createdAt:time,dueAt:time.nullable(),shippedAt:time.nullable(),endedAt:time.nullable(),
  complaints:z.array(z.strictObject({id:z.uuid(),message:z.string().max(1000),createdAt:time,reply:z.string().max(1000).nullable()})).max(5),
  // The buyer only learns of a step by email, so the shop is told when one did not go out.
  mailFailed:z.boolean()});
export type CodOrder=z.infer<typeof CodOrderSchema>;
export const codLists=['open','ended'] as const;
export const codListLimit=50;
export const CodOrderListSchema=z.strictObject({orders:z.array(CodOrderSchema).max(codListLimit),more:z.boolean()});

const revision=z.number().int().positive().max(Number.MAX_SAFE_INTEGER),note=z.string().trim().max(300).optional();
export const ShopActionSchema=z.discriminatedUnion('action',[
  z.strictObject({action:z.literal('accept'),revision,shippingFee:z.number().int().min(0).max(maxShippingFee),message:note}),
  z.strictObject({action:z.literal('ship'),revision,message:note}),
  // Before the parcel leaves: the shop turns the order down. After: the parcel came back.
  z.strictObject({action:z.literal('reject'),revision,reason:z.string().trim().min(3).max(300)}),
  z.strictObject({action:z.literal('reply'),complaintId:z.uuid(),reply:z.string().trim().min(2).max(1000)}),
]);
export type ShopAction=z.infer<typeof ShopActionSchema>;
// Whose orders a caller may touch: one shop's, or everyone's but the named shops'.
export const CodScopeSchema=z.strictObject({seller:z.string().max(64).optional(),except:z.array(z.string().max(64)).max(1000).optional()});
export type CodScope=z.infer<typeof CodScopeSchema>;

// What a chat says about such an order: a short status and one sentence, in English and Vietnamese. The buyer decides on the page behind
// the link in the email, so a chat only tells where the order stands and never offers the link itself.
type Said=readonly [en:string,vi:string];
export const codReview:Said=['Fill in the delivery details on the shop’s checkout page and confirm your email. The shop then tells you the delivery fee, and you pay on delivery.',
  'Điền thông tin nhận hàng trên trang đặt hàng và xác thực email. Sau đó shop báo phí giao, bạn trả tiền khi nhận hàng.'];
export const stageInChat:Readonly<Record<CodStage,{label:Said;about:Said}>>={
  requested:{label:['Waiting for the shop','Chờ shop xác nhận'],about:['The shop has your request. It checks its stock and tells you the delivery fee by email.','Shop đã nhận yêu cầu, sẽ kiểm tra hàng và báo phí giao qua email.']},
  awaiting_buyer:{label:['Waiting for your answer','Chờ bạn đồng ý'],about:['The shop confirmed the order and added the delivery fee. Open the link in your email to agree or cancel.','Shop đã xác nhận và báo phí giao. Mở link trong email để đồng ý hoặc hủy.']},
  agreed:{label:['The shop is preparing it','Shop đang chuẩn bị'],about:['You agreed to the final price. You get an email when the order is sent.','Bạn đã đồng ý giá cuối. Bạn sẽ nhận email khi hàng được gửi đi.']},
  shipped:{label:['On its way','Đang giao'],about:['The order is on its way. Pay on delivery, then confirm through the link in your email.','Hàng đang trên đường giao. Trả tiền khi nhận hàng, rồi xác nhận qua link trong email.']},
  received:{label:['Completed','Đã hoàn tất'],about:['The order is completed.','Đơn đã hoàn tất.']},
  rejected:{label:['Declined by the shop','Shop không nhận'],about:['The shop could not take this order. You pay nothing.','Shop không nhận đơn này. Bạn không phải trả tiền.']},
  canceled:{label:['Canceled','Đã hủy'],about:['You canceled this order. You pay nothing.','Bạn đã hủy đơn này và không phải trả tiền.']},
  expired:{label:['Canceled by itself','Đã tự hủy'],about:['The order was canceled because an answer did not come in time. You pay nothing.','Đơn tự hủy vì quá thời hạn trả lời. Bạn không phải trả tiền.']},
  undelivered:{label:['Not delivered','Giao không thành công'],about:['The shop reported that the parcel came back. The link in your email lets you send a complaint.','Shop báo hàng đã quay về. Bạn có thể khiếu nại qua link trong email.']},
};
