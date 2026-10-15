import {z} from 'zod';
export const recipientFields=['name','phone','address','email','deliveryNote'] as const;
const fieldMode=z.enum(['off','optional','required']);
export const CheckoutPolicySchema=z.object({revision:z.number().int().positive().max(Number.MAX_SAFE_INTEGER),mode:z.enum(['guest_allowed','storefront_login_required']),
  fields:z.object({name:fieldMode,phone:fieldMode,address:fieldMode,email:fieldMode,deliveryNote:fieldMode}).strict()}).strict();
export type CheckoutPolicy=z.infer<typeof CheckoutPolicySchema>;
export const CheckoutPolicyWriteSchema=CheckoutPolicySchema.omit({revision:true}).extend({expectedRevision:CheckoutPolicySchema.shape.revision});
export const defaultCheckoutPolicy:CheckoutPolicy={revision:1,mode:'guest_allowed',fields:{name:'required',phone:'required',address:'required',email:'off',deliveryNote:'off'}};
export const RecipientInputSchema=z.object({name:z.string().optional(),phone:z.string().optional(),address:z.string().optional(),email:z.string().optional(),deliveryNote:z.string().optional()}).strict();
export const recipientValidators={name:z.string().trim().min(2).max(100),phone:z.string().trim().regex(/^\+?[0-9 ()-]{7,20}$/),address:z.string().trim().min(5).max(300),email:z.string().trim().email().max(254),deliveryNote:z.string().trim().min(1).max(500)};
