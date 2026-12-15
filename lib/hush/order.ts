import { z } from "zod";
import { Exact, fromBase } from "./amount";
import type { Units } from "./quotes";
import type { Side } from "./workspace";

export const marketSchema = z.enum(["COINx", "NVDAx"]);
const positive = z.string().regex(/^\d{1,9}(?:\.\d{1,12})?$/)
  .pipe(z.string().refine(value => new Exact(value).gt(0), { message: "Enter a positive amount.", abort: true }));

export const quoteInput = z.object({
  market: marketSchema,
  side: z.enum(["buy", "sell"]),
  amount: positive.refine(value => new Exact(value).lte("1000000"), "Maximum input is 1,000,000."),
  limit: positive.optional(),
  all: z.literal(true).optional(),
  maxImpact: positive.refine(value => new Exact(value).lte(25), "Maximum impact must be 25% or less."),
}).strict();

export const orderInput = z.object({ quoteId: z.uuid() }).strict();
export type QuoteInput = z.infer<typeof quoteInput>;

export function displayAmount(raw: string | bigint, units: Units) {
  return new Exact(raw.toString()).div(new Exact(10).pow(units.decimals)).times(units.multiplier);
}

export function rawToken(display: string, units: Units) {
  return BigInt(new Exact(display).times(new Exact(10).pow(units.decimals)).div(units.multiplier).floor().toFixed(0));
}

export function cashPerToken(cash: string | bigint, quantity: string | bigint, units: Units) {
  return fromBase(cash).div(displayAmount(quantity, units));
}

export function pricePass(side: Side, cash: bigint, quantity: bigint, units: Units, limit?: string) {
  if (!limit) return true;
  const boundary = displayAmount(quantity, units).times(limit);
  return side === "buy" ? fromBase(cash).lte(boundary) : fromBase(cash).gte(boundary);
}
