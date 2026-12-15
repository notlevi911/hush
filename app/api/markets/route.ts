import { MARKETS } from "@/lib/hush/market";
import { marketSummary } from "@/lib/providers/coingecko";
import { envKey, providerIssue } from "@/lib/providers/http";
import { json } from "@/lib/providers/route";

export async function GET() {
  const markets = await Promise.all(Object.values(MARKETS).map(async market => {
    try {
      const { value: summary, source } = await marketSummary(market);
      return { ...market, summary, source, issue: null };
    } catch (error) {
      return { ...market, summary: null, issue: providerIssue(error) };
    }
  }));
  return json({ markets, providers: { coinGecko: Boolean(envKey("COINGECKO_API_KEY")), jupiter: Boolean(envKey("JUPITER_API_KEY")) } });
}
