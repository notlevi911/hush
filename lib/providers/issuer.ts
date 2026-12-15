import "server-only";
import { z } from "zod";
import type { Market } from "@/lib/hush/market";
import { ProviderError, readJson, shortCache } from "./http";

const asset = z.object({
  symbol: z.string(),
  deployments: z.array(z.object({ address: z.string(), network: z.string() })),
});
const verified = shortCache<true>(3_600_000, 2);

export function verifyIssuer(market: Market) {
  return verified(market.mint, async () => {
    const data = await readJson("xStocks issuer", `https://api.backed.fi/api/v2/public/assets/${market.symbol}`);
    const parsed = asset.safeParse(data);
    if (!parsed.success || parsed.data.symbol !== market.symbol ||
        !parsed.data.deployments.some(({ network, address }) => network === "Solana" && address === market.mint)) {
      throw new ProviderError("invalid_market", "The xStocks issuer did not confirm this Solana mint.");
    }
    return true;
  });
}
