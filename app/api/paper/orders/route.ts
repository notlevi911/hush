import { z } from "zod";
import { marketSchema, orderInput } from "@/lib/hush/order";
import { executePaper, session, validateWrite } from "@/lib/providers/paper";
import { providerIssue } from "@/lib/providers/http";
import { store } from "@/lib/providers/paper-store";
import { handle, json } from "@/lib/providers/route";

export const POST = (request: Request) => validateWrite(request)
  ? handle(request, orderInput, async ({ quoteId }) => executePaper(await session(request), quoteId))
  : json({ error: { code: "invalid_request", message: "Send a same-origin paper order." } }, 403);


const query = z.object({
  offset: z.string().regex(/^\d{1,5}$/).transform(Number).optional(),
  market: marketSchema.optional(),
  side: z.enum(["buy", "sell"]).optional(),
});

export async function GET(request: Request) {
  const parsed = query.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!parsed.success) return json({ error: { code: "invalid_input", message: "Choose a valid market and order side." } }, 400);
  try {
    const { offset, ...filters } = parsed.data;
    return json(store().history(await session(request), offset, filters));
  } catch (error) {
    return json({ error: providerIssue(error) }, 503);
  }
}
