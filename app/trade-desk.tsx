"use client";

import { useEffect, useMemo, useState } from "react";
import {
  ArrowUpRight, Clock3, Radio, RefreshCw,
} from "lucide-react";
import { MARKET_IDS, MARKETS, poolUrl, type MarketId } from "@/lib/hush/market";
import { mergeCandles, mergeTrades } from "@/lib/hush/market-feed";
import type { MarketSummary, MarketSnapshot, Period } from "@/lib/hush/workspace";
import { api } from "./api-client";
import { Activity, type ActivityTab } from "./activity";
import { compact, fullUtc, number, usd } from "./format";
import { MarketChart } from "./market-chart";
import { OrderTicket } from "./order-ticket";
import { MarketFlow } from "./market-flow";
import { usePaperAccount } from "./paper-account";
import { useMarketFeed } from "./use-market-feed";

const PREVIEW_SEC = 90;
const defaultMarket: MarketId = "NVDAx";
const defaultPeriod: Period = "5m";
const emptyCandles: MarketSnapshot["candles"] = [];
const emptyTrades: MarketSnapshot["trades"] = [];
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
  const { portfolio, error: accountError, refresh: refreshAccount } = usePaperAccount();
  const [view, setView] = useState<ActivityTab>("Trades");
  const [refreshKey, setRefreshKey] = useState(0);
  const [now, setNow] = useState(0);
  const key = `${market}:${period}`;
  const snapshot = snapshots[key] ?? null;
  const live = useMarketFeed(market, period);
  const pollEvery = live.state === "streaming" ? 60000 : 22000;
  const history = snapshot?.candles ?? emptyCandles;
  const savedTrades = snapshot?.trades ?? emptyTrades;
  const candles = useMemo(() => mergeCandles(history, live.candles), [history, live.candles]);
  const trades = useMemo(() => mergeTrades(savedTrades, live.trades), [savedTrades, live.trades]);
  const recentTrade = trades[0];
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
            next.sources = { ...next.sources };
            if (!next.sources.chart) { next.candles = prior.candles; next.sources.chart = prior.sources.chart; }
            if (!next.sources.trades) { next.trades = prior.trades; next.sources.trades = prior.sources.trades; }
            if (!next.summary) { next.summary = prior.summary; next.sources.summary = prior.sources.summary; }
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
    const timer = window.setInterval(() => { void load(); }, pollEvery);
    const visible = () => { if (document.visibilityState === "visible") void load(); };
    document.addEventListener("visibilitychange", visible);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [key, market, period, refreshKey, pollEvery]);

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

  const { name, pool } = MARKETS[market];
  const last = recentTrade?.time ? fullUtc(recentTrade.time / 1000) : null;
  const chartError = feedError?.key === key ? feedError.message
    : snapshot?.issues.find(issue => issue.section === "Chart")?.message ?? null;
  const displayPrice = live.trades[0]?.price ?? live.candles.at(-1)?.close ?? recentTrade?.price ?? summary?.price;
  const updatedVolume = live.flow ? Number(live.flow.day.buyVolume) + Number(live.flow.day.sellVolume) : null;
  const publicData = snapshot && Object.values(snapshot.sources).includes("public");
  const sourceLabel = publicData ? live.state === "streaming" ? "Pro stream · public snapshot" : "GeckoTerminal fallback"
    : snapshot && Object.values(snapshot.sources).includes("pro") ? "Powered by CoinGecko API" : "Market data";
  const activitySnapshot = snapshot && { ...snapshot, trades };
  const transport = live.state === "streaming" ? "Streaming online"
    : snapshot ? "Polling" : "Connecting";
  const priceText = usd(displayPrice ?? null);

  return (
    <main className="workspace" id="market">
      <div className="desk-intro">
        <div><h1>Markets</h1><p>Tokenized equities on Solana</p></div>
        <div className="desk-source">
          <a href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer"><Radio size={15} /> {sourceLabel}</a>
          <span className={`connection ${live.state === "streaming" ? "on" : ""}`}><i />{transport}</span>
        </div>
      </div>
      <div className="market-ribbon" aria-label="Watchlist">
        {MARKET_IDS.map(id => {
          const stats = id === market && summary ? summary : watchlist?.markets.find(item => item.symbol === id)?.summary;
          return <button key={id} className="watch-market" aria-pressed={market === id} type="button" onClick={() => setMarket(id)}>
            <Asset market={id} small />
            <span className="watch-name"><b>{id}</b><small>{MARKETS[id].name}</small></span>
            <span className="watch-numbers"><b>{id === market && displayPrice ? priceText : usd(stats?.price ?? null)}</b>
              <small className={Number(stats?.change) < 0 ? "negative" : "positive"}>{changeText(stats?.change)}</small></span>
          </button>;
        })}
      </div>
      <div className="desk-grid">
        <div className="market-column">
          <div className="market-stage">
            <section className="market-header" aria-label="Market overview">
              <div className="market-heading">
                <div className="pair-head">
                  <Asset market={market} />
                  <div><h2>{market}<span> / USDC</span></h2><p>{name}</p></div>
                </div>
                <div className="market-tools">
                  <a className="pool-pill" href={poolUrl(pool)} target="_blank" rel="noreferrer">Raydium CLMM <ArrowUpRight size={13} /></a>
                  <button type="button" className="icon-button refresh-market" onClick={() => setRefreshKey(value => value + 1)} aria-label="Refresh market data"><RefreshCw size={15} /></button>
                </div>
              </div>
              <dl className="market-stats">
                <div className="market-price"><dt>Last pool price</dt><dd className="price-tick" key={priceText}>{priceText}</dd></div>
                <div><dt>24h change</dt><dd className={Number(summary?.change) < 0 ? "negative" : "positive"}>{changeText(summary?.change)}</dd></div>
                <div><dt>24h volume</dt><dd>{updatedVolume !== null ? `$${compact(updatedVolume)}` : summary?.volume ? `$${compact(Number(summary.volume))}` : "—"}</dd></div>
                <div><dt>Pool liquidity</dt><dd>{summary?.reserve ? `$${compact(Number(summary.reserve))}` : "—"}</dd></div>
              </dl>
              <p className="feed-status">
                <i className={delayed ? "delayed" : ""} />
                {feedError?.key === key ? "Market refresh unavailable" : delayed ? "Quiet pool" : "Recent trades"}
                {last && <span><Clock3 size={12} /> Last trade {last}</span>}
              </p>
            </section>
            {chartError && candles.length && live.state !== "streaming" ? <p className="alert chart-alert">Chart refresh unavailable. Showing the last received candles.</p> : null}
            <MarketChart key={key} data={candles} period={period} onPeriod={setPeriod}
              loading={!snapshot && !chartError} error={chartError} symbol={market} source={snapshot?.sources.chart ?? "pro"} />
          </div>
          <Activity market={market} view={view} onView={setView} snapshot={activitySnapshot} liveTradeId={live.trades[0]?.id} />
        </div>
        <div className="execution-column">
          <OrderTicket key={market} market={market} portfolio={portfolio} ready={Boolean(portfolio) && !accountError} onFill={refreshAccount} />
          <MarketFlow flow={live.flow} pool={poolUrl(pool)} />
        </div>
      </div>
    </main>
  );
}
