import {z} from 'zod';

// Read-only operator facts for one retailer deployment. No buyer data: operators appear only as an 8-character hash prefix and
// rate-limit clients only as a count.
export const REQUEST_LIMIT_PER_MINUTE=120;
export const OperationsSummarySchema=z.object({
  commerceControlEvents:z.array(z.object({capability:z.enum(['cart','checkout']),writesEnabled:z.boolean(),actor:z.string().regex(/^[0-9a-f]{8}$/),changedAt:z.string().datetime()}).strict()).max(20),
  requestLimits:z.object({windowMinutes:z.literal(2),limitPerMinute:z.literal(REQUEST_LIMIT_PER_MINUTE),clients:z.number().int().nonnegative(),limitedClients:z.number().int().nonnegative(),rejectedRequests:z.number().int().nonnegative()}).strict(),
}).strict();
export type OperationsSummary=z.infer<typeof OperationsSummarySchema>;
