import { Exact, fromBase } from "@/lib/hush/amount";
import type { QuoteAttempt, Units } from "@/lib/hush/quotes";
import { FIXTURE_START } from "./replay";

export const fixtureUnits: Units = {
  decimals: 8, multiplier: "1", verified: true, note: "Synthetic display units for the sample route.",
};

export function fixtureQuote(amount: bigint): Promise<QuoteAttempt> {
  const usdc = fromBase(amount);
  const impact = usdc.div(2300).plus("0.045").sqrt().times("0.64");
  const effectivePrice = new Exact("128.34").times(new Exact(1).plus(impact.div(100)));
  const minimumOut = usdc.div(effectivePrice).times("1e8").floor();
  if (minimumOut.lte(0)) return Promise.resolve({ amount: amount.toString(), quote: null,
    issue: { code: "no_route", message: "The sample route is too small to return a minimum output." } });
  const timestamp = (FIXTURE_START + 10 * 60) * 1000;
  return Promise.resolve({
    amount: amount.toString(), issue: null,
    quote: {
      requestedAt: timestamp, fetchedAt: timestamp, expiresAt: null, inAmount: amount.toString(),
      minimumOut: minimumOut.toFixed(0), outAmount: minimumOut.div("0.995").ceil().toFixed(0),
      impact: impact.neg().toString(), route: [{ venue: "Illustrative route", pool: "sample-venue" }],
    },
  });
}
