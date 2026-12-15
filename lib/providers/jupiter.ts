import "server-only";
import { isAddress } from "@solana/addresses";
import { z } from "zod";
import { Exact } from "@/lib/hush/amount";
import { SLIPPAGE_BPS, type Market, USDC_MINT } from "@/lib/hush/market";
import { quoteExpired } from "@/lib/hush/quotes";
import type { Side } from "@/lib/hush/workspace";
import { decimalValue, ProviderError, rawAmount, readJson, requireKey } from "./http";
import { currentBlockHeight } from "./solana";

const orderSchema = z.object({
  inputMint: z.string(), outputMint: z.string(),
  inAmount: rawAmount, outAmount: rawAmount, otherAmountThreshold: rawAmount,
  swapMode: z.literal("ExactIn"), slippageBps: z.union([z.literal(SLIPPAGE_BPS), z.literal(0)]),
  router: z.string().max(50).optional(),
  priceImpact: decimalValue,
  routePlan: z.array(z.object({ swapInfo: z.object({
    ammKey: z.string().refine(isAddress), label: z.string().trim().min(1).max(100),
  }) })).min(1).max(40),
  expireAt: z.union([z.literal(""), z.string().datetime({ offset: true })]).nullish(),
  lastValidBlockHeight: z.union([z.literal(""), z.string().regex(/^\d{1,15}$/), z.number().int().nonnegative()]).nullish(),
  transaction: z.union([z.literal(""), z.null()]).optional(),
});
const errors = z.object({
  error: z.string().nullish(),
  errorCode: z.number().nullish(),
  errorMessage: z.string().nullish(),
});

function pair(market: Market, side: Side) {
  return side === "buy" ? { inputMint: USDC_MINT, outputMint: market.mint }
    : { inputMint: market.mint, outputMint: USDC_MINT };
}

export function parseOrder(body: unknown, market: Market, amount: bigint, requestedAt: number, fetchedAt: number,
  options: { side: Side; firmRoutes: boolean } = { side: "buy", firmRoutes: false }) {
  const err = errors.safeParse(body);
  if (err.success && (err.data.error || err.data.errorMessage || err.data.errorCode)) {
    const noRoute = /no (routes?|liquidity)|not tradable/i.test(`${err.data.error ?? ""} ${err.data.errorMessage ?? ""}`);
    throw new ProviderError(noRoute ? "no_route" : "invalid_provider_data", noRoute
      ? "Jupiter found no route for this size." : "Jupiter returned an order error.");
  }
  const parsed = orderSchema.safeParse(body);
  const mints = pair(market, options.side);
  if (!parsed.success || parsed.data.inputMint !== mints.inputMint || parsed.data.outputMint !== mints.outputMint ||
      (parsed.data.slippageBps === 0 && (!options.firmRoutes || parsed.data.router !== "jupiterz" ||
         parsed.data.otherAmountThreshold !== parsed.data.outAmount)) ||
      BigInt(parsed.data.inAmount) !== amount || BigInt(parsed.data.otherAmountThreshold) <= 0n ||
      BigInt(parsed.data.otherAmountThreshold) > BigInt(parsed.data.outAmount)) {
    throw new ProviderError("invalid_provider_data", "Jupiter returned a mismatched or invalid read-only quote.");
  }
  const data = parsed.data;
  const quote = {
    requestedAt, fetchedAt, inAmount: data.inAmount, outAmount: data.outAmount,
    minimumOut: data.otherAmountThreshold, impact: new Exact(data.priceImpact).toString(),
    expiresAt: data.expireAt ? Date.parse(data.expireAt) : null,
    route: data.routePlan.map(({ swapInfo }) => ({ venue: swapInfo.label, pool: swapInfo.ammKey })),
  };
  if (quoteExpired(quote, fetchedAt)) throw new ProviderError("stale_quote", "Jupiter returned an expired quote.");
  return { quote, blockLimit: Number(data.lastValidBlockHeight || 0), slippageBps: data.slippageBps };
}

export async function getSpotQuote(market: Market, side: Side, amount: bigint) {
  const requestedAt = Date.now();
  const url = new URL("https://api.jup.ag/swap/v2/order");
  url.search = new URLSearchParams({
    ...pair(market, side), amount: amount.toString(), slippageBps: String(SLIPPAGE_BPS),
  }).toString();
  const payload = await readJson("Jupiter", url, { headers: { "x-api-key": requireKey("JUPITER_API_KEY") } }, 4400);
  const result = parseOrder(payload, market, amount, requestedAt, Date.now(), { side, firmRoutes: true });
  if ((result.blockLimit > 0 && await currentBlockHeight() > result.blockLimit) || quoteExpired(result.quote, Date.now())) {
    throw new ProviderError("stale_quote", "The Jupiter quote expired while it was being checked.");
  }
  return result;
}
