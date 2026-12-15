import { MARKETS, VERIFIED_WINDOW } from "@/lib/hush/market";
import { DEFAULT_TICKET } from "@/lib/hush/ticket";
import { envKey } from "@/lib/providers/http";
import { json } from "@/lib/providers/route";

export function GET() {
  return json({
    defaults: DEFAULT_TICKET, verifiedWindow: VERIFIED_WINDOW, markets: Object.values(MARKETS),
    providers: { coinGecko: Boolean(envKey("COINGECKO_API_KEY")), jupiter: Boolean(envKey("JUPITER_API_KEY")),
      solanaOverride: Boolean(process.env.SOLANA_RPC_URL?.trim()) },
  });
}
