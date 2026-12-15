import { ticketSchema } from "@/lib/hush/ticket";
import { quoteDesk } from "@/lib/providers/desk";
import { handle } from "@/lib/providers/route";

export const maxDuration = 45;
export const POST = (request: Request) => handle(request, ticketSchema, quoteDesk);
