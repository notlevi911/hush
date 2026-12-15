import { orderInput } from "@/lib/hush/order";
import { executePaper, session, validateWrite } from "@/lib/providers/paper";
import { handle, json } from "@/lib/providers/route";

export const POST = (request: Request) => validateWrite(request)
  ? handle(request, orderInput, async ({ quoteId }) => executePaper(await session(request), quoteId))
  : json({ error: { code: "invalid_request", message: "Send a same-origin paper order." } }, 403);
