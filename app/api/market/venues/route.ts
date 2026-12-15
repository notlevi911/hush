import { MARKETS } from "@/lib/hush/market";
import { marketSchema } from "@/lib/hush/order";
import { marketVenues } from "@/lib/providers/gecko-venues";
import { providerIssue } from "@/lib/providers/http";
import { json } from "@/lib/providers/route";

export async function GET(request: Request) {
  const market = marketSchema.safeParse(new URL(request.url).searchParams.get("market"));
  if (!market.success) return json({ error: { code: "invalid_input", message: "Choose a supported market." } }, 400);
  try {
    return json({ pools: await marketVenues(MARKETS[market.data]) });
  } catch (error) {
    return json({ error: providerIssue(error) }, 502);
  }
}
