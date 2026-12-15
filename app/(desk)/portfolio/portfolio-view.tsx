"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, RefreshCw, WalletCards } from "lucide-react";
import { Exact } from "@/lib/hush/amount";
import { MARKETS } from "@/lib/hush/market";
import type { Valuation } from "@/lib/hush/workspace";
import { AssetIcon } from "@/app/asset-icon";
import { api } from "@/app/api-client";
import { instantUtc, number, usd, usdc } from "@/app/format";
import { usePaperAccount } from "@/app/paper-account";

export function PortfolioView() {
  const { portfolio, error, refresh } = usePaperAccount();
  const [quotes, setQuotes] = useState<Valuation[]>([]);
  const [markError, setMarkError] = useState<string | null>(null);
  const [now, setNow] = useState(0);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!portfolio?.positions.length) return;
    const controller = new AbortController();
    function update() {
      if (document.hidden) return;
      void api<Valuation[]>("/api/paper/valuation", undefined, controller.signal).then(values => {
        if (!controller.signal.aborted) { setQuotes(values); setMarkError(null); }
      }).catch(failure => {
        if (!controller.signal.aborted) setMarkError(failure instanceof Error ? failure.message : "Position quotes are unavailable.");
      });
    }
    update();
    const timer = window.setInterval(update, 22_000);
    return () => { controller.abort(); window.clearInterval(timer); };
  }, [portfolio, revision]);

  const positions = portfolio?.positions ?? [];
  const marks = positions.map(position => quotes.find(item =>
    item.market === position.market && item.raw === position.raw && (item.fetchedAt === null || now < item.fetchedAt + 30_000)));
  const allPriced = marks.every(mark => mark?.cash != null);
  const marked = allPriced ? marks.reduce((total, mark) => total.plus(mark!.cash!), new Exact(0)) : null;
  const cost = positions.reduce((total, item) => total.plus(item.cost), new Exact(0));
  const accountValue = marked && portfolio ? marked.plus(portfolio.cash).toFixed() : null;
  const unrealized = marked?.minus(cost).toFixed() ?? null;

  return <main className="workspace account-workspace">
    <div className="desk-intro page-intro">
      <div><h1>Portfolio</h1><p>Paper balances, positions and performance</p></div>
      <button type="button" className="text-button" onClick={() => { refresh(); setRevision(value => value + 1); }}><RefreshCw size={15} /> Refresh values</button>
    </div>
    {error && <p className="alert page-alert" role="alert">{error}</p>}
    <dl className="account-metrics">
      <div className="metric-value"><dt><WalletCards size={15} /> Quoted account value</dt>
        <dd>{accountValue === null ? "—" : usdc(accountValue)} <small>USDC</small></dd></div>
      <div><dt>Available cash</dt><dd>{portfolio ? usdc(portfolio.cash) : "—"} <small>USDC</small></dd></div>
      <div><dt>Unrealized P&L</dt><dd className={unrealized === null ? "" : Number(unrealized) < 0 ? "negative" : "positive"}>
        {unrealized === null ? "—" : usdc(unrealized)} <small>USDC</small></dd></div>
      <div><dt>Realized P&L</dt><dd className={Number(portfolio?.realized ?? 0) < 0 ? "negative" : "positive"}>
        {portfolio ? usdc(portfolio.realized) : "—"} <small>USDC</small></dd></div>
    </dl>
    <section className="panel positions-panel" aria-labelledby="positions-title">
      <div className="list-head"><div><h2 id="positions-title">Open positions</h2><p>{positions.length} {positions.length === 1 ? "asset" : "assets"}</p></div>
        <Link href="/markets" className="text-button">Open markets <ArrowUpRight size={15} /></Link></div>
      <div className="scroll-table"><table>
        <thead><tr><th scope="col">Asset</th><th scope="col">Quantity</th><th scope="col">Average cost</th><th scope="col">Cost basis</th><th scope="col">Quote value</th><th scope="col">Unrealized P&L</th></tr></thead>
        <tbody>{positions.map((position, i) => {
          const mark = marks[i];
          const pnl = mark?.cash != null ? new Exact(mark.cash).minus(position.cost).toFixed() : null;
          return <tr key={position.market}>
            <th scope="row"><span className="table-market"><AssetIcon market={position.market} size={32} />
              <span className="position-name">{position.market}<small>{MARKETS[position.market].name}</small></span></span></th>
            <td>{number(position.quantity, 8)}</td><td>{usd(position.averageCost)}</td><td>{usdc(position.cost)} USDC</td>
            <td title={mark?.issue ?? (mark?.fetchedAt ? instantUtc(mark.fetchedAt) : "Valuation pending")}>{mark?.cash != null ? `${usdc(mark.cash)} USDC` : "—"}</td>
            <td className={pnl === null ? "" : Number(pnl) >= 0 ? "positive" : "negative"}>{pnl === null ? "—" : `${usdc(pnl)} USDC`}</td>
          </tr>;
        })}
        {!positions.length && <tr><td colSpan={6} className="empty-row">{portfolio ? "Paper buys appear here once you confirm a fill." : "Loading your paper account…"}</td></tr>}</tbody>
      </table></div>
      {markError && <p className="alert page-alert" role="alert">{markError}</p>}
      <p className="activity-footnote">Position values use a Jupiter sell quote for the full paper holding, after slippage.</p>
    </section>
  </main>;
}
