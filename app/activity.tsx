"use client";

import { ArrowUpRight, ChevronLeft, ChevronRight, RefreshCw } from "lucide-react";
import { Exact } from "@/lib/hush/amount";
import type { MarketSnapshot, Portfolio, Valuation } from "@/lib/hush/workspace";
import { fullUtc, instantUtc, number, usd, usdc } from "./format";

export type ActivityTab = "Trades" | "Positions" | "Orders";

export function Activity({ view, onView, snapshot, portfolio, values, refresh, error, now, offset, onOffset }: {
  view: ActivityTab; onView: (tab: ActivityTab) => void; snapshot: MarketSnapshot | null;
  portfolio: Portfolio | null; values: Valuation[]; refresh: () => void; error: string | null;
  now: number; offset: number; onOffset: (value: number) => void;
}) {
  const matched = portfolio?.positions.map(position => values.find(value => value.market === position.market && value.raw === position.raw && (value.fetchedAt === null || now < value.fetchedAt + 30_000)));
  const value = portfolio && matched?.every(quote => quote?.cash != null)
    ? matched.reduce((total, quote) => total.plus(quote!.cash!), new Exact(portfolio.cash)).toFixed() : null;

  return <section id="activity" className="panel activity-panel" aria-label="Trading activity" tabIndex={-1}>
    <div className="activity-heading">
      <div className="activity-tabs" aria-label="Activity view">
        {(["Trades", "Positions", "Orders"] as const).map(tab =>
          <button key={tab} type="button" aria-pressed={view === tab} onClick={() => onView(tab)}>{tab}</button>)}
      </div>
      <span className="activity-meta">{view === "Trades" ? `${snapshot?.market ?? ""} pool activity` : "Paper account"}</span>
    </div>
    {view === "Trades" && <div className="scroll-table trade-tape" tabIndex={0} aria-label="Recent market trades"><table>
      <thead><tr><th scope="col">Time (UTC)</th><th scope="col">Side</th><th scope="col">Pool price</th><th scope="col">Value</th><th scope="col">Transaction</th></tr></thead>
      <tbody>
        {snapshot?.trades.map(trade => <tr key={trade.id}>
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
    </table></div>}
    {view === "Positions" && <>
      <dl className="portfolio-summary">
        <div><dt>Available cash</dt><dd>{portfolio ? usdc(portfolio.cash) : "—"} <small>USDC</small></dd></div>
        <div><dt>Quoted account value</dt><dd>{value === null ? "—" : usdc(value)} <small>USDC</small></dd></div>
        <div><dt>Realized P&L</dt><dd className={Number(portfolio?.realized ?? 0) < 0 ? "negative" : "positive"}>{portfolio ? usdc(portfolio.realized) : "—"} <small>USDC</small></dd></div>
        <button className="icon-button" type="button" aria-label="Refresh paper account valuation" title="Refresh valuation" onClick={refresh}><RefreshCw size={15} /></button>
      </dl>
      <div className="scroll-table"><table>
        <thead><tr><th scope="col">Asset</th><th scope="col">Quantity</th><th scope="col">Average cost</th><th scope="col">Cost basis</th><th scope="col">Quote value</th><th scope="col">Unrealized P&L</th></tr></thead>
        <tbody>{portfolio?.positions.map((position, i) => {
          const mark = matched?.[i];
          const pnl = mark?.cash != null ? new Exact(mark.cash).minus(position.cost).toFixed() : null;
          return <tr key={position.market}>
            <th scope="row">{position.market}</th><td>{number(position.quantity, 8)}</td><td>{usd(position.averageCost)}</td>
            <td>{usdc(position.cost)}</td><td title={mark?.issue ?? (mark?.fetchedAt ? instantUtc(mark.fetchedAt) : "Valuation pending")}>{mark?.cash != null ? usdc(mark.cash) : "—"}</td>
            <td className={pnl === null ? "" : Number(pnl) >= 0 ? "positive" : "negative"}>{pnl === null ? "—" : usdc(pnl)}</td>
          </tr>;
        })}
        {!portfolio?.positions.length && <tr><td colSpan={6} className="empty-row">{error ?? (portfolio ? "Open a position with the order ticket." : "Loading your paper account…")}</td></tr>}</tbody>
      </table></div>
      {!!portfolio?.positions.length && <p className="activity-footnote">Position values use Jupiter’s minimum proceeds for the full position.</p>}
    </>}
    {view === "Orders" && <>
      <div className="scroll-table"><table>
        <thead><tr><th scope="col">Time (UTC)</th><th scope="col">Market</th><th scope="col">Side</th><th scope="col">Quantity</th><th scope="col">Fill price</th><th scope="col">Total (USDC)</th><th scope="col">Status</th></tr></thead>
        <tbody>{portfolio?.orders.map(order => <tr key={order.id}>
          <td title={fullUtc(order.time / 1000)}>{instantUtc(order.time).slice(0, 8)}</td><th scope="row">{order.market}</th>
          <td className={order.side === "buy" ? "positive" : "negative"}>{order.side === "buy" ? "Buy" : "Sell"}</td>
          <td>{number(order.quantity, 8)}</td><td>{usd(order.price)}</td><td>{usdc(order.cash)}</td><td><span className="filled">Paper fill</span></td>
        </tr>)}
        {!portfolio?.orders.length && <tr><td colSpan={7} className="empty-row">{error ?? "Your filled paper orders will appear here."}</td></tr>}</tbody>
      </table></div>
      {(portfolio?.hasMoreOrders || offset > 0) && <div className="pagination">
        <span>Orders {offset + 1}–{offset + (portfolio?.orders.length ?? 0)}</span>
        <button type="button" className="icon-button" aria-label="Previous orders" disabled={!offset} onClick={() => onOffset(offset - 50)}><ChevronLeft size={16} /></button>
        <button type="button" className="icon-button" aria-label="Next orders" disabled={!portfolio?.hasMoreOrders} onClick={() => onOffset(offset + 50)}><ChevronRight size={16} /></button>
      </div>}
    </>}
  </section>;
}
