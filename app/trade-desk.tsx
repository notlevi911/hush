"use client";

import { useCallback, useEffect, useState } from "react";
import {
  ArrowUpRight, AudioLines, ChartCandlestick, CircleHelp, Clock3, Layers2, RefreshCw, WalletCards,
} from "lucide-react";
import { MARKET_IDS, MARKETS, poolUrl, type MarketId } from "@/lib/hush/market";
import type { MarketSummary, MarketSnapshot, PaperOrder, Period, Portfolio, Valuation } from "@/lib/hush/workspace";
import { api } from "./api-client";
import { Activity, type ActivityTab } from "./activity";
import { compact, fullUtc, number, usd, usdc } from "./format";
import { MarketChart } from "./market-chart";
import { OrderTicket } from "./order-ticket";

const PREVIEW_SEC = 90;
const defaultMarket: MarketId = "COINx";
const defaultPeriod: Period = "15m";
const emptyCandles: MarketSnapshot["candles"] = [];
type Watchlist = { markets: { symbol: MarketId; summary: MarketSummary | null }[] };

const changeText = (value: string | null | undefined) => value == null ? "—"
  : `${Number(value) > 0 ? "+" : ""}${number(value, 2)}%`;

function Asset({ market, small = false }: { market: MarketId; small?: boolean }) {
  return <span aria-hidden="true" className={`asset ${market.toLowerCase()} ${small ? "small-asset" : ""}`}>{market[0]}</span>;
}

export function TradeDesk() {
  const [market, setMarket] = useState<MarketId>(defaultMarket);
  const [period, setPeriod] = useState<Period>(defaultPeriod);
  const [snapshots, setSnapshots] = useState<Record<string, MarketSnapshot>>({});
  const [watchlist, setWatchlist] = useState<Watchlist | null>(null);
  const [feedError, setFeedError] = useState<{ key: string; message: string } | null>(null);
  const [portfolio, setPortfolio] = useState<Portfolio | null>(null);
  const [accountError, setAccountError] = useState<string | null>(null);
  const [values, setValues] = useState<Valuation[]>([]);
  const [view, setView] = useState<ActivityTab>("Trades");
  const [offset, setOffset] = useState(0);
  const [refreshKey, setRefreshKey] = useState(0);
  const [now, setNow] = useState(0);
  const [latestOrder, setLatestOrder] = useState<PaperOrder | null>(null);
  const key = `${market}:${period}`;
  const snapshot = snapshots[key] ?? null;
  const recentTrade = snapshot?.trades[0];
  const summary = snapshot?.summary ?? watchlist?.markets.find(item => item.symbol === market)?.summary;
  const delayed = Boolean(!recentTrade || (Math.max(now, snapshot?.fetchedAt ?? 0) - recentTrade.time) / 1000 > PREVIEW_SEC || feedError?.key === key);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    let loading = false;
    async function load() {
      if (document.visibilityState === "hidden" || loading) return;
      loading = true;
      try {
        const result = await api<MarketSnapshot>(`/api/market?market=${market}&period=${period}`, undefined, controller.signal);
        if (controller.signal.aborted) return;
        setSnapshots(previous => {
          const prior = previous[key];
          const next = { ...result };
          if (prior) {
            if (result.issues.some(issue => issue.section === "Chart")) next.candles = prior.candles;
            if (result.issues.some(issue => issue.section === "Recent trades")) next.trades = prior.trades;
            if (!next.summary) next.summary = prior.summary;
          }
          return { ...previous, [key]: next };
        });
        setFeedError(null);
      } catch (failure) {
        if (!controller.signal.aborted) setFeedError({ key, message: failure instanceof Error ? failure.message : "The market feed is unavailable." });
      } finally {
        loading = false;
      }
    }
    void load();
    const timer = window.setInterval(() => { void load(); }, 22000);
    const visible = () => { if (document.visibilityState === "visible") void load(); };
    document.addEventListener("visibilitychange", visible);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [key, market, period, refreshKey]);

  useEffect(() => {
    const controller = new AbortController();
    const load = () => {
      if (document.visibilityState === "visible") void api<Watchlist>("/api/markets", undefined, controller.signal).then(result => {
        if (!controller.signal.aborted) setWatchlist(result);
      }).catch(() => {});
    };
    load();
    const timer = window.setInterval(load, 60000);
    return () => { controller.abort(); window.clearInterval(timer); };
  }, [refreshKey]);

  useEffect(() => {
    const controller = new AbortController();
    void api<Portfolio>(`/api/paper/portfolio?offset=${offset}`, undefined, controller.signal).then(result => {
      if (!controller.signal.aborted) {
        setPortfolio(result);
        setAccountError(null);
      }
    }).catch(failure => {
      if (!controller.signal.aborted) setAccountError(failure instanceof Error ? failure.message : "Paper account unavailable.");
    });
    return () => controller.abort();
  }, [offset, latestOrder, refreshKey]);

  const refreshValues = useCallback(() => {
    setRefreshKey(key => key + 1);
  }, []);
  useEffect(() => {
    if (view !== "Positions" || !portfolio?.positions.length) return;
    const controller = new AbortController();
    const load = () => {
      if (document.visibilityState === "visible") void api<Valuation[]>("/api/paper/valuation", undefined, controller.signal).then(result => {
        if (!controller.signal.aborted) setValues(result);
      }).catch(() => {});
    };
    load();
    const timer = window.setInterval(load, 25000);
    return () => { controller.abort(); window.clearInterval(timer); };
  }, [portfolio, refreshKey, view]);

  function openPortfolio(tab: ActivityTab) {
    setView(tab);
    const activity = document.getElementById("activity");
    activity?.scrollIntoView({ block: "start" });
    activity?.focus({ preventScroll: true });
  }

  function onFill(order: PaperOrder) {
    setLatestOrder(order);
    setOffset(0);
    setView("Orders");
  }

  const { name, pool } = MARKETS[market];
  const last = recentTrade?.time ? fullUtc(recentTrade.time / 1000) : null;
  const chartError = feedError?.key === key ? feedError.message
    : snapshot?.issues.find(issue => issue.section === "Chart")?.message ?? null;
  const displayPrice = summary?.price ?? snapshot?.candles.at(-1)?.close;

  return <>
    <header className="topbar" id="top">
      <div className="topbar-inner">
        <a href="#top" className="brand" aria-label="Hush home"><span><AudioLines size={19} /></span>hush</a>
        <nav aria-label="Main navigation">
          <a className="selected-nav" href="#market"><ChartCandlestick size={16} /> Markets</a>
          <button type="button" onClick={() => openPortfolio("Positions")}><WalletCards size={16} /> Portfolio</button>
          <button type="button" onClick={() => openPortfolio("Orders")}><Layers2 size={16} /> Orders</button>
        </nav>
        <div className="top-account">
          <span className="paper-badge">Paper account</span>
          <span className="cash-top">{portfolio ? usdc(portfolio.cash) : "—"} <small>USDC</small></span>
        </div>
      </div>
    </header>
    <main className="workspace" id="market">
      <div className="desk-grid">
        <aside className="watch-column">
          <section className="panel watchlist" aria-label="Watchlist">
            <div className="watch-heading"><h2>Watchlist</h2><span>Solana</span></div>
            {MARKET_IDS.map(id => {
              const stats = id === market && summary ? summary : watchlist?.markets.find(item => item.symbol === id)?.summary;
              return <button key={id} className="watch-market" aria-pressed={market === id} type="button" onClick={() => setMarket(id)}>
                <Asset market={id} small />
                <span className="watch-name"><b>{id}</b><small>{MARKETS[id].name}</small></span>
                <span className="watch-numbers"><b>{usd(stats?.price ?? null)}</b>
                  <small className={Number(stats?.change) < 0 ? "negative" : "positive"}>{changeText(stats?.change)}</small></span>
              </button>;
            })}
          </section>
          <section className="panel venue-card" aria-label="Reference pool">
            <div className="venue-heading"><span className="venue-icon"><Layers2 size={16} /></span><div><h2>Raydium CLMM</h2><p>Reference pool</p></div></div>
            <dl className="pairs"><div><dt>Network</dt><dd>Solana</dd></div><div><dt>Quote asset</dt><dd>USDC</dd></div>
              <div><dt>Pool liquidity</dt><dd>{summary?.reserve ? `$${compact(Number(summary.reserve))}` : "—"}</dd></div></dl>
            <a className="external-pool" href={poolUrl(pool)} target="_blank" rel="noreferrer">View pool <ArrowUpRight size={13} /></a>
          </section>
          <p className="watch-foot"><CircleHelp size={14} /> Charts track the reference pool. Jupiter may quote other venues.</p>
        </aside>
        <div className="market-column">
          <section className="panel market-header" aria-label="Market overview">
            <div className="pair-head">
              <Asset market={market} />
              <div><h1>{market}<span> / USDC</span></h1><p>{name}</p></div>
              <span className="pool-pill">Raydium</span>
              <button type="button" className="icon-button refresh-market" onClick={refreshValues} aria-label="Refresh market data"><RefreshCw size={15} /></button>
            </div>
            <dl className="market-stats">
              <div className="market-price"><dt>Pool price</dt><dd>{usd(displayPrice ?? null)}</dd></div>
              <div><dt>24h change</dt><dd className={Number(summary?.change) < 0 ? "negative" : "positive"}>{changeText(summary?.change)}</dd></div>
              <div><dt>24h volume</dt><dd>{summary?.volume ? `$${compact(Number(summary.volume))}` : "—"}</dd></div>
              <div><dt>Liquidity</dt><dd>{summary?.reserve ? `$${compact(Number(summary.reserve))}` : "—"}</dd></div>
            </dl>
            <p className="feed-status">
              <i className={delayed ? "delayed" : ""} /> {snapshot ? feedError?.key === key ? "Market refresh unavailable" : delayed ? "Quiet pool" : "Live market feed" : "Connecting to market data"}
              {last && <span><Clock3 size={12} /> Last trade {last}</span>}
            </p>
          </section>
          {chartError && snapshot?.candles.length ? <p className="alert">Chart refresh unavailable. Showing the last received candles.</p> : null}
          <MarketChart key={key} data={snapshot?.candles ?? emptyCandles} period={period} onPeriod={setPeriod}
            loading={!snapshot && !chartError} error={chartError} symbol={market} />
          <Activity view={view} onView={setView} snapshot={snapshot} portfolio={portfolio} values={values} error={accountError}
            refresh={refreshValues} now={Math.max(now, snapshot?.fetchedAt ?? 0)} offset={offset} onOffset={setOffset} />
        </div>
        <OrderTicket key={market} market={market} portfolio={portfolio} ready={Boolean(portfolio) && !accountError} onFill={onFill} />
      </div>
    </main>
  </>;
}
