import { z } from "zod";
const optional = z.number().nullable();
export const detailsSchema = z.object({
  currency: z.string(),
  original: z.number(),
  discount: z.number(),
  credit: z.number(),
  subtotal: z.number(),
  tax: optional,
  total: optional,
  refund: z.number(),
  refundable: optional,
  local: z.object({ amount: z.string(), currency: z.string() }).nullable(),
  actual: optional,
  simulated: optional.optional(),
  start: optional,
  expires: optional,
  periodEnd: optional,
  end: optional,
  received: optional,
  inclusive: z.boolean().optional(),
});
export type Details = z.infer<typeof detailsSchema>;
