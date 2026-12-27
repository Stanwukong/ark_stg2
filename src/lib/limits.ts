import { z } from "zod";

const message = (name: string) => `Enter ${name} as an amount in naira, such as 2,000,000 or 2,000,000.50.`;
/** Stays text all the way to the database, so a large amount is never rounded. */
const money = (name: string) => z.string({ error: message(name) }).trim()
  .regex(/^(\d{1,16}|\d{1,3}(,\d{3}){1,4})(\.\d{1,2})?$/, message(name))
  .transform((value) => value.replaceAll(",", ""));

export const limitsForm = z.object({
  company_id: z.uuid("Choose a company."),
  liquidity_floor: money("the balance floor"),
  large_transfer_limit: money("the large payment limit").refine((value) => /[1-9]/.test(value), "The large payment limit must be more than zero."),
  net_outflow_days: z.string().trim().regex(/^\d{1,2}$/, "Enter the number of days as a whole number.").transform(Number)
    .refine((days) => days >= 2 && days <= 31, "The number of days must be from 2 to 31."),
  concentration_limit_pct: z.string().trim().regex(/^\d{1,3}(\.\d{1,2})?$/, "Enter the share as a percentage, such as 20 or 12.5.")
    .refine((value) => Number(value) > 0 && Number(value) <= 100, "The share must be more than 0 and at most 100."),
});
