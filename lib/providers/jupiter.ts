import "server-only";
import { isAddress } from "@solana/addresses";
import { z } from "zod";
import { Exact } from "@/lib/hush/amount";
import { SLIPPAGE_BPS, type Market, USDC_MINT } from "@/lib/hush/market";
import { type QuoteAttempt, quoteExpired } from "@/lib/hush/quotes";
import { decimalValue, ProviderError, providerIssue, rawAmount, readJson, requireKey } from "./http";
import { currentBlockHeight } from "./solana";

const orderSchema = z.object({
  inputMint: z.literal(USDC_MINT), outputMint: z.string(),
  inAmount: rawAmount, outAmount: rawAmount, otherAmountThreshold: rawAmount,
  swapMode: z.literal("ExactIn"), slippageBps: z.literal(SLIPPAGE_BPS),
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

export function parseOrder(body: unknown, market: Market, amount: bigint, requestedAt: number, fetchedAt: number) {
  const err = errors.safeParse(body);
  if (err.success && (err.data.error || err.data.errorMessage || err.data.errorCode)) {
    const noRoute = /no (routes?|liquidity)|not tradable/i.test(`${err.data.error ?? ""} ${err.data.errorMessage ?? ""}`);
    throw new ProviderError(noRoute ? "no_route" : "invalid_provider_data", noRoute
      ? "Jupiter found no route for this size." : "Jupiter returned an order error.");
  }
  const parsed = orderSchema.safeParse(body);
  if (!parsed.success || parsed.data.outputMint !== market.mint ||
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
  return { quote, blockLimit: Number(data.lastValidBlockHeight || 0) };
}

export async function getQuote(market: Market, amount: bigint): Promise<QuoteAttempt> {
  try {
    const requestedAt = Date.now();
    const url = new URL("https://api.jup.ag/swap/v2/order");
    url.search = new URLSearchParams({
      inputMint: USDC_MINT, outputMint: market.mint, amount: amount.toString(), slippageBps: String(SLIPPAGE_BPS),
      // JupiterZ RFQ orders return 0 bps. Keep the same slippage across all three sizes.
      excludeRouters: "jupiterz",
    }).toString();
    const payload = await readJson("Jupiter", url, { headers: { "x-api-key": requireKey("JUPITER_API_KEY") } }, 3700);
    const { quote, blockLimit } = parseOrder(payload, market, amount, requestedAt, Date.now());
    if ((blockLimit > 0 && await currentBlockHeight() > blockLimit) || quoteExpired(quote, Date.now())) {
      throw new ProviderError("stale_quote", "The Jupiter quote expired while it was being checked.");
    }
    return { amount: amount.toString(), quote, issue: null };
  } catch (error) {
    return { amount: amount.toString(), quote: null, issue: providerIssue(error) };
  }
}
