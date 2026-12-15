import { replaySchema } from "@/lib/hush/ticket";
import { replayDesk } from "@/lib/providers/desk";
import { handle } from "@/lib/providers/route";

export const maxDuration = 30;
export const POST = (request: Request) => handle(request, replaySchema, ({ ticket, range }) => replayDesk(ticket, range));
