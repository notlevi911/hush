"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, ChevronLeft, ChevronRight } from "lucide-react";
import { MARKET_IDS, type MarketId } from "@/lib/hush/market";
import type { PaperOrder, Side } from "@/lib/hush/workspace";
import { AssetIcon } from "@/app/asset-icon";
import { api } from "@/app/api-client";
import { fullUtc, instantUtc, number, usd, usdc } from "@/app/format";
import { usePaperAccount } from "@/app/paper-account";

type History = { orders: PaperOrder[]; hasMoreOrders: boolean };
const PAGE_SIZE = 50;

export function OrdersView() {
  const { portfolio, error: accountError } = usePaperAccount();
  const [market, setMarket] = useState<MarketId | "">("");
  const [side, setSide] = useState<Side | "">("");
  const [offset, setOffset] = useState(0);
  const [loaded, setLoaded] = useState<{ key: string; data?: History; error?: string } | null>(null);
  const key = `${market}:${side}:${offset}`;
  const history = loaded?.key === key ? loaded.data : undefined;
  const error = accountError ?? (loaded?.key === key ? loaded.error : null);

  useEffect(() => {
    if (!portfolio) return;
    const controller = new AbortController();
    const query = new URLSearchParams({ offset: String(offset), ...(market ? { market } : {}), ...(side ? { side } : {}) });
    void api<History>(`/api/paper/orders?${query}`, undefined, controller.signal).then(data => {
      if (!controller.signal.aborted) setLoaded({ key, data });
    }).catch(failure => {
      if (!controller.signal.aborted) setLoaded({ key, error: failure instanceof Error ? failure.message : "Order history unavailable." });
    });
    return () => controller.abort();
  }, [key, market, offset, portfolio, side]);

  return <main className="workspace account-workspace">
    <div className="desk-intro page-intro">
      <div><h1>Orders</h1><p>Confirmed fills in your paper account</p></div>
      <Link href="/markets" className="text-button">Open markets <ArrowUpRight size={15} /></Link>
    </div>
    <section className="panel orders-panel" aria-labelledby="order-list-title">
      <div className="list-head"><div><h2 id="order-list-title">Order history</h2>
        <p>{history ? history.orders.length === 0 ? "No matching fills" : `Fills ${offset + 1}–${offset + history.orders.length}` : "Paper trading"}</p></div>
        <div className="order-filters">
          <label><span className="sr-only">Filter market</span><select value={market} onChange={event => { setMarket(event.target.value as MarketId | ""); setOffset(0); }}>
            <option value="">All markets</option>{MARKET_IDS.map(id => <option key={id} value={id}>{id}</option>)}</select></label>
          <label><span className="sr-only">Filter side</span><select value={side} onChange={event => { setSide(event.target.value as Side | ""); setOffset(0); }}>
            <option value="">Both sides</option><option value="buy">Buy</option><option value="sell">Sell</option></select></label>
        </div>
      </div>
      <div className="scroll-table"><table>
        <thead><tr><th scope="col">Date (UTC)</th><th scope="col">Market</th><th scope="col">Side</th><th scope="col">Quantity</th>
          <th scope="col">Fill price</th><th scope="col">Total (USDC)</th><th scope="col">Status</th></tr></thead>
        <tbody>{history?.orders.map(order => <tr key={order.id}>
          <td title={instantUtc(order.time)}>{fullUtc(order.time / 1000).replace(" UTC", "")}</td>
          <th scope="row"><span className="table-market"><AssetIcon market={order.market} size={22} />{order.market}</span></th><td className={order.side === "buy" ? "positive" : "negative"}>{order.side === "buy" ? "Buy" : "Sell"}</td>
          <td>{number(order.quantity, 8)}</td><td>{usd(order.price)}</td><td>{usdc(order.cash)}</td><td><span className="filled">Paper fill</span></td>
        </tr>)}
        {!history?.orders.length && <tr><td colSpan={7} className="empty-row">{error ??
          (history ? (market || side ? "No fills match these filters." : "Your confirmed paper orders appear here.") : "Loading orders…")}</td></tr>}</tbody>
      </table></div>
      {(history?.hasMoreOrders || offset > 0) && <div className="pagination">
        <span>{offset + 1}–{offset + (history?.orders.length ?? 0)}</span>
        <button type="button" className="icon-button" aria-label="Previous orders" disabled={!offset} onClick={() => setOffset(offset - PAGE_SIZE)}><ChevronLeft size={16} /></button>
        <button type="button" className="icon-button" aria-label="Next orders" disabled={!history?.hasMoreOrders} onClick={() => setOffset(offset + PAGE_SIZE)}><ChevronRight size={16} /></button>
      </div>}
    </section>
  </main>;
}
