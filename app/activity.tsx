"use client";

import { ArrowUpRight } from "lucide-react";
import type { MarketId } from "@/lib/hush/market";
import type { MarketSnapshot } from "@/lib/hush/workspace";
import { fullUtc, instantUtc, usd } from "./format";
import { MarketVenues } from "./market-venues";

export type ActivityTab = "Trades" | "Venues";

export function Activity({ view, onView, snapshot, liveTradeId, market }: {
  market: MarketId; view: ActivityTab; onView: (view: ActivityTab) => void;
  snapshot: MarketSnapshot | null; liveTradeId?: string;
}) {
  const publicTrades = view === "Trades" && snapshot?.sources.trades === "public";
  return <section className="panel activity-panel" aria-label="Market activity">
    <div className="activity-heading">
      <div className="activity-tabs" aria-label="Market activity view">
        {(["Trades", "Venues"] as const).map(tab =>
          <button key={tab} type="button" aria-pressed={view === tab} onClick={() => onView(tab)}>{tab}</button>)}
      </div>
      <a className="activity-meta" href={publicTrades ? "https://www.geckoterminal.com/" : "https://www.coingecko.com/en/api"}
        target="_blank" rel="noreferrer">{publicTrades ? "On-chain data provided by GeckoTerminal" : "Powered by CoinGecko API"}</a>
    </div>
    {view === "Trades" ? <div className="scroll-table trade-tape" tabIndex={0} aria-label="Recent market trades">
      <table>
        <thead><tr><th scope="col">Time (UTC)</th><th scope="col">Side</th><th scope="col">Pool price</th><th scope="col">Value</th><th scope="col">Transaction</th></tr></thead>
        <tbody>
          {snapshot?.trades.map(trade => <tr key={trade.id} className={trade.id === liveTradeId ? "live-trade" : undefined}>
            <td title={fullUtc(trade.time / 1000)}>{instantUtc(trade.time).slice(0, 8)}</td>
            <td className={trade.side === "buy" ? "positive" : "negative"}>{trade.side === "buy" ? "Buy" : "Sell"}</td>
            <td>{usd(trade.price)}</td><td>{usd(trade.usd)}</td>
            <td>{trade.signature ? <a href={`https://explorer.solana.com/tx/${trade.signature}`} target="_blank" rel="noreferrer"
              aria-label={`Open Solana transaction ${trade.signature}`}>{trade.signature.slice(0, 6)}…{trade.signature.slice(-4)} <ArrowUpRight size={12} /></a> : "—"}</td>
          </tr>)}
          {!snapshot?.trades.length && <tr><td colSpan={5} className="empty-row">{snapshot
            ? snapshot.issues.find(issue => issue.section === "Recent trades")?.message ?? "No recent trades for this pool."
            : "Loading recent trades…"}</td></tr>}
        </tbody>
      </table>
    </div> : <MarketVenues key={market} market={market} />}
  </section>;
}
