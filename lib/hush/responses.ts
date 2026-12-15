import type { MarketId } from "./market";
import type { QuoteAttempt, QuoteIssue, Units } from "./quotes";
import type { Replay } from "./replay";
import type { Ticket } from "./ticket";

export type MarketStatus = {
  defaults: Ticket;
  providers: { coinGecko: boolean; jupiter: boolean; solanaOverride: boolean };
};
export type Provenance = { label: string; historical: boolean; fetchedAt: string | null };
export type ReplayResponse = Replay & {
  mode: Ticket["mode"];
  market: MarketId;
  provenance: Provenance;
  coverageStatus: QuoteIssue[];
  pages: number | null;
  reserveUsd: string | null;
  reserveFetchedAt: string | null;
};
export type QuotesResponse = {
  mode: Ticket["mode"];
  market: MarketId;
  provenance: Provenance;
  referencePool: string;
  basisAt: number;
  anchor: string | null;
  ceiling: string | null;
  ceilingKind: "relative" | "explicit";
  units: Units | null;
  adaptiveReason: string;
  issues: QuoteIssue[];
  full: QuoteAttempt;
  fixed: QuoteAttempt;
  adaptive: QuoteAttempt[];
  slippageBps: number;
  impactLimit: string;
};
