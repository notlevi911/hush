import { z } from "zod";
import { MARKETS } from "@/lib/hush/market";
import { marketSchema } from "@/lib/hush/order";
import { PERIOD_KEYS } from "@/lib/hush/workspace";
import { json } from "@/lib/providers/route";
import { marketSnapshot } from "@/lib/providers/workspace";

const query = z.object({ market: marketSchema, period: z.enum(PERIOD_KEYS) });
export async function GET(request: Request) {
  const result = query.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!result.success) return json({ error: { code: "invalid_input", message: "Choose a supported market and chart interval." } }, 400);
  return json(await marketSnapshot(MARKETS[result.data.market], result.data.period));
}
