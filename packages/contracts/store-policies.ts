import {z} from 'zod';
// Store policies are retailer-owned plain text: never HTML or markup to render. Line breaks are normalized to \n before length checks;
// other control characters are refused so the text reads the same in the portal, in Claude and in any later consumer.
export const storePolicyLimits={shipping:2000,returns:2000,contact:500,faq:10,question:200,answer:800} as const;
const plain=(max:number,min=0)=>z.string().transform(value=>value.replace(/\r\n?/g,'\n')).pipe(z.string().max(max).refine(value=>value.trim().length>=min,'text_required').refine(value=>!/[\u0000-\u0008\u000B-\u001F\u007F]/.test(value),'plain_text_required'));
export const FaqEntrySchema=z.object({question:plain(storePolicyLimits.question,1),answer:plain(storePolicyLimits.answer,1)}).strict();
export const StorePoliciesSchema=z.object({revision:z.number().int().positive().max(Number.MAX_SAFE_INTEGER),shipping:plain(storePolicyLimits.shipping),returns:plain(storePolicyLimits.returns),
  contact:plain(storePolicyLimits.contact),faq:z.array(FaqEntrySchema).max(storePolicyLimits.faq)}).strict();
export type StorePolicies=z.infer<typeof StorePoliciesSchema>;
export const StorePoliciesWriteSchema=StorePoliciesSchema.omit({revision:true}).extend({expectedRevision:StorePoliciesSchema.shape.revision});
