import { Exact, fromBase } from "./amount";
import { IMPACT_LIMIT } from "./market";

export type Quote = {
  requestedAt: number;
  fetchedAt: number;
  expiresAt: number | null;
  inAmount: string;
  outAmount: string;
  minimumOut: string;
  impact: string;
  route: { venue: string; pool: string }[];
};

export type QuoteIssue = { code: string; message: string };
export type QuoteAttempt = { amount: string; quote: Quote | null; issue: QuoteIssue | null };
export type Units = { decimals: number; multiplier: string; verified: boolean; note: string };
export const QUOTE_TTL = 30_000;

export function quoteExpired(quote: Quote, now: number) {
  return now >= quote.requestedAt + QUOTE_TTL || (quote.expiresAt !== null && now >= quote.expiresAt);
}

export function evaluateQuote(attempt: QuoteAttempt, units: Units | null, ceiling: string | null, now: number, synthetic = false) {
  const quote = attempt.quote;
  if (!quote || (!synthetic && quoteExpired(quote, now))) {
    return { status: "unavailable" as const, impactPass: null, pricePass: null,
      effectivePrice: null, minimumDisplay: null };
  }
  const impactPass = new Exact(quote.impact).abs().lte(IMPACT_LIMIT);
  const minimumDisplay = units && new Exact(quote.minimumOut).div(new Exact(10).pow(units.decimals)).times(units.multiplier);
  const input = fromBase(quote.inAmount);
  const validOutput = minimumDisplay && minimumDisplay.gt(0);
  const effectivePrice = validOutput ? input.div(minimumDisplay).toString() : null;
  const pricePass = units?.verified && ceiling && validOutput
    ? input.lte(minimumDisplay.times(ceiling)) : null;
  const status = pricePass === null ? "unavailable" : impactPass && pricePass ? "pass" : "fail";
  return { status, impactPass, pricePass, effectivePrice, minimumDisplay: minimumDisplay?.toString() ?? null };
}

export async function compareSizes(
  sizes: { full: bigint; fixed: bigint; adaptive: bigint },
  get: (amount: bigint) => Promise<QuoteAttempt>,
  units: Units | null,
  ceiling: string | null,
  now: () => number,
  synthetic = false,
) {
  const lookup = new Map<bigint, Promise<QuoteAttempt>>();
  function once(amount: bigint) {
    const found = lookup.get(amount);
    if (found) return found;
    const request = amount > 0n ? get(amount) : Promise.resolve({ amount: "0", quote: null, issue: null });
    lookup.set(amount, request);
    return request;
  }
  const [full, fixed, initial] = await Promise.all([once(sizes.full), once(sizes.fixed), once(sizes.adaptive)]);
  const adaptive = [initial];
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const last = adaptive.at(-1)!;
    const checks = evaluateQuote(last, units, ceiling, now(), synthetic);
    const next = BigInt(last.amount) / 2n;
    if (checks.status === "unavailable" || checks.impactPass !== false || next === 0n) break;
    adaptive.push(await once(next));
  }
  return { full, fixed, adaptive };
}
