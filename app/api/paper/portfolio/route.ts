import { z } from "zod";
import { paperPortfolio, session } from "@/lib/providers/paper";
import { providerIssue } from "@/lib/providers/http";
import { json } from "@/lib/providers/route";

const offsetSchema = z.string().regex(/^\d{1,5}$/).transform(Number);
export async function GET(request: Request) {
  const offset = offsetSchema.safeParse(new URL(request.url).searchParams.get("offset") ?? "0");
  if (!offset.success) return json({ error: { code: "invalid_input", message: "Invalid history offset." } }, 400);
  try {
    return json(await paperPortfolio(await session(request), offset.data));
  } catch (error) {
    return json({ error: providerIssue(error) }, 503);
  }
}
