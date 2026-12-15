import { quoteInput } from "@/lib/hush/order";
import { previewPaper, session, validateWrite } from "@/lib/providers/paper";
import { handle, json } from "@/lib/providers/route";

export const POST = (request: Request) => validateWrite(request)
  ? handle(request, quoteInput, async input => previewPaper(await session(request), input))
  : json({ error: { code: "invalid_request", message: "Send a same-origin JSON order ticket." } }, 403);
