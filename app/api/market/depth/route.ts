import { z } from "zod";
import { Exact } from "@/lib/hush/amount";
import { MARKETS } from "@/lib/hush/market";
import { marketSchema } from "@/lib/hush/order";
import { handle } from "@/lib/providers/route";
import { liquidityGuide } from "@/lib/providers/workspace";

const schema = z.object({
  market: marketSchema,
  budget: z.string().regex(/^\d{1,6}(?:\.\d{1,6})?$/).pipe(
    z.string().refine(value => new Exact(value).gt(0) && new Exact(value).lte("100000"), "Enter a budget up to 100,000 USDC.")),
  participation: z.string().regex(/^\d{1,2}(?:\.\d{1,6})?$/).pipe(
    z.string().refine(value => new Exact(value).gte(1) && new Exact(value).lte(25), "Enter 1% to 25% participation.")),
}).strict();

export const POST = (request: Request) => handle(request, schema,
  ({ market, budget, participation }) => liquidityGuide(MARKETS[market], budget, participation));
