"use client";

import { useEffect, useState } from "react";
import type { MarketId } from "@/lib/hush/market";
import type { FeedEvent, FeedState, PoolFlow } from "@/lib/hush/market-feed";
import type { MarketCandle, MarketTrade, Period } from "@/lib/hush/workspace";

type Updates = { state: FeedState; candles: MarketCandle[]; trades: MarketTrade[]; flow: PoolFlow | null };
const initial: Updates = { state: "connecting", candles: [], trades: [], flow: null };

export function useMarketFeed(market: MarketId, period: Period) {
  const key = `${market}:${period}`;
  const [updates, setUpdates] = useState<Record<string, Updates>>({});

  useEffect(() => {
    let channel: EventSource | null = null;
    let terminal = false;
    function update(fn: (value: Updates) => Updates) {
      setUpdates(previous => ({ ...previous, [key]: fn(previous[key] ?? initial) }));
    }
    function connect() {
      if (document.visibilityState === "hidden" || channel || terminal) return;
      const socket = new EventSource(`/api/market/stream?market=${market}&period=${period}`);
      channel = socket;
      socket.onmessage = ({ data }) => {
        if (channel !== socket) return;
        let event: FeedEvent;
        try { event = JSON.parse(data) as FeedEvent; } catch { return; }
        if (event.type === "status") {
          update(value => ({ ...value, state: event.state }));
          if (event.terminal) {
            terminal = true;
            socket.close();
            channel = null;
          }
          return;
        }
        if (event.market !== market) return;
        if (event.type === "candle" && event.period === period) {
          update(value => {
            const last = value.candles.at(-1);
            if (last && last.time > event.candle.time) return value;
            if (last?.time === event.candle.time &&
              last.open === event.candle.open && last.high === event.candle.high && last.low === event.candle.low &&
              last.close === event.candle.close && last.volume === event.candle.volume) return value;
            const rest = last?.time === event.candle.time ? value.candles.slice(0, -1) : value.candles.slice(-49);
            return { ...value, candles: [...rest, event.candle] };
          });
        }
        if (event.type === "trade") update(value => value.trades.some(trade => trade.id === event.trade.id)
          ? value : { ...value, trades: [event.trade, ...value.trades].slice(0, 50) });
        if (event.type === "flow") update(value => value.flow && value.flow.time > event.flow.time
          ? value : { ...value, flow: event.flow });
      };
      socket.onerror = () => {
        if (channel === socket) update(value => ({ ...value, state: "polling" }));
      };
    }

    const visibility = () => {
      if (document.visibilityState === "visible") connect();
      else {
        channel?.close();
        channel = null;
      }
    };
    connect();
    document.addEventListener("visibilitychange", visibility);
    return () => {
      channel?.close();
      channel = null;
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [key, market, period]);

  return updates[key] ?? initial;
}
