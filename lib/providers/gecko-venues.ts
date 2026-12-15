import "server-only";
import { isAddress } from "@solana/addresses";
import { z } from "zod";
import { Exact } from "@/lib/hush/amount";
import type { MarketVenue } from "@/lib/hush/market-feed";
import { USDC_MINT, type Market } from "@/lib/hush/market";
import { decimalValue, ProviderError, readJson, requireKey, shortCache } from "./http";

const relation = z.object({ data: z.object({ id: z.string() }) });
const pool = z.object({
  id: z.string(),
  attributes: z.object({
    address: z.string().refine(isAddress), base_token_price_usd: decimalValue.nullish(),
    quote_token_price_usd: decimalValue.nullish(), reserve_in_usd: decimalValue.nullish(),
    volume_usd: z.object({ h24: decimalValue.nullish() }).optional(),
  }),
  relationships: z.object({ base_token: relation, quote_token: relation, dex: relation }),
});
const response = z.object({
  data: z.array(z.unknown()).max(100),
  included: z.array(z.object({ type: z.string(), id: z.string(), attributes: z.object({ name: z.string().max(100).optional() }) })).optional(),
});
const solanaId = (mint: string) => `solana_${mint}`;
const display = (value: string | number | null | undefined) =>
  value != null && new Exact(value).gte(0) ? new Exact(value).toString() : null;

export function parseVenues(payload: unknown, market: Market): MarketVenue[] {
  const result = response.safeParse(payload);
  if (!result.success) throw new ProviderError("invalid_provider_data", "CoinGecko returned an invalid pool list.");
  const names = new Map(result.data.included?.filter(item => item.type === "dex")
    .map(item => [item.id, item.attributes.name]));
  const unique = new Map<string, MarketVenue>();
  for (const entry of result.data.data) {
    const normalized = pool.safeParse(entry);
    if (!normalized.success) continue;
    const { id, attributes, relationships } = normalized.data;
    if (id !== solanaId(attributes.address)) continue;
    const base = relationships.base_token.data.id;
    const quote = relationships.quote_token.data.id;
    const direct = base === solanaId(market.mint) && quote === solanaId(USDC_MINT);
    const inverted = quote === solanaId(market.mint) && base === solanaId(USDC_MINT);
    if (!direct && !inverted) continue;
    const dex = relationships.dex.data.id;
    unique.set(attributes.address, {
      address: attributes.address, dex: names.get(dex) ?? dex,
      price: display(direct ? attributes.base_token_price_usd : attributes.quote_token_price_usd),
      reserve: display(attributes.reserve_in_usd), volume: display(attributes.volume_usd?.h24),
      reference: attributes.address === market.pool,
    });
  }
  return [...unique.values()].sort((a, b) => Number(b.reference) - Number(a.reference) ||
    new Exact(b.reserve ?? 0).cmp(a.reserve ?? 0)).slice(0, 8);
}

const lazyPools = shortCache<MarketVenue[]>(60_000, 2);
export const marketVenues = (market: Market) => lazyPools(market.mint, async () => {
  const url = `https://pro-api.coingecko.com/api/v3/onchain/networks/solana/tokens/${market.mint}/pools?include=dex`;
  const raw = await readJson("CoinGecko", url, { headers: { "x-cg-pro-api-key": requireKey("COINGECKO_API_KEY") } });
  return parseVenues(raw, market);
});
