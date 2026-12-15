import { z } from "zod";
import { Exact } from "./amount";
import { closedEdge, WINDOW } from "./market";

const decimalSyntax = /^\d{1,9}(?:\.\d{1,18})?$/;
const decimal = z.string().regex(decimalSyntax, "Enter a positive decimal.")
  .pipe(z.string().refine(value => new Exact(value).gt(0), { message: "Enter a value greater than zero.", abort: true }));
const usdc = decimal.refine(value => new Exact(value).decimalPlaces() <= 6, "Use up to six USDC decimals.");

export const ticketSchema = z.object({
  mode: z.enum(["fixture", "live"]),
  market: z.enum(["COINx", "NVDAx"]),
  budget: usdc.refine(value => new Exact(value).lte(100_000), "Maximum budget is 100,000 USDC."),
  maxSlice: usdc,
  participation: decimal.refine(value => new Exact(value).gte(1) && new Exact(value).lte(25), "Use 1% to 25%."),
  ceiling: decimal.optional(),
  windows: z.number().int().min(12).max(144),
}).strict().superRefine((value, ctx) => {
  if (decimalSyntax.test(value.maxSlice) && decimalSyntax.test(value.budget) && new Exact(value.maxSlice).gt(value.budget)) {
    ctx.addIssue({ code: "custom", path: ["maxSlice"], message: "Maximum slice must fit the budget." });
  }
});

const timestamp = z.number().int().min(0).max(253402300799);
const rangeSchema = z.object({ start: timestamp, end: timestamp }).strict();

export const replaySchema = z.object({
  ticket: ticketSchema,
  fixtureId: z.literal("reference").optional(),
  range: rangeSchema.optional(),
}).strict().superRefine(({ ticket, range, fixtureId }, ctx) => {
  if (ticket.mode === "fixture") {
    if (range) ctx.addIssue({ code: "custom", path: ["range"], message: "Fixture uses its own UTC interval." });
    return;
  }
  if (fixtureId) ctx.addIssue({ code: "custom", path: ["fixtureId"], message: "Choose a live interval." });
  if (range && (range.end > closedEdge() || range.start % WINDOW !== 0 || range.end % WINDOW !== 0 ||
    range.end - range.start !== ticket.windows * WINDOW)) {
    ctx.addIssue({ code: "custom", path: ["range"], message: "Use a completed UTC range matching the ticket duration." });
  }
});

export type Ticket = z.infer<typeof ticketSchema>;
export type Range = z.infer<typeof rangeSchema>;
export const DEFAULT_TICKET: Ticket = {
  mode: "fixture", market: "COINx", budget: "50000", maxSlice: "2000", participation: "10", windows: 144,
};
