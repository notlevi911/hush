import { paperValuation, session } from "@/lib/providers/paper";
import { providerIssue } from "@/lib/providers/http";
import { json } from "@/lib/providers/route";

export async function GET(request: Request) {
  try {
    return json(await paperValuation(await session(request)));
  } catch (error) {
    return json({ error: providerIssue(error) }, 503);
  }
}
