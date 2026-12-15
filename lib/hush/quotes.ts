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

export type Units = { decimals: number; multiplier: string; verified: boolean; note: string };
export const QUOTE_TTL = 30_000;

export function quoteExpired(quote: Quote, now: number) {
  return now >= quote.requestedAt + QUOTE_TTL || (quote.expiresAt !== null && now >= quote.expiresAt);
}
