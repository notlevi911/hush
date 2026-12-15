"use client";

import { useEffect, useRef, useState } from "react";
import {
  CandlestickSeries, ColorType, CrosshairMode, HistogramSeries, LineSeries, LineStyle,
  createChart, type IChartApi, type ISeriesApi, type MouseEventParams, type Time, type UTCTimestamp,
} from "lightweight-charts";
import { CandlestickChart, ChartNoAxesCombined, Maximize } from "lucide-react";
import { PERIOD_KEYS, type MarketCandle, type MarketSource, type Period } from "@/lib/hush/workspace";
import { number, usd, utc, utcDate } from "./format";

type ChartMode = "candles" | "line";
const RISE = "#66d4bd";
const FALL = "#f387ae";
const time = (seconds: number) => seconds as UTCTimestamp;
const formatTime = (value: Time) => typeof value === "number" ? `${utcDate(value)} ${utc(value)} UTC` : String(value);

type Handles = {
  chart: IChartApi;
  candles: ISeriesApi<"Candlestick">;
  line: ISeriesApi<"Line">;
  volume: ISeriesApi<"Histogram">;
  average: ISeriesApi<"Line">;
};

function movingAverage(candles: MarketCandle[]) {
  let sum = 0;
  return candles.flatMap((row, i) => {
    sum += Number(row.close);
    if (i >= 20) sum -= Number(candles[i - 20].close);
    return i >= 19 ? [{ time: time(row.time), value: sum / 20 }] : [];
  });
}

export function MarketChart({ data, period, onPeriod, loading, error, symbol, source }: {
  data: MarketCandle[]; period: Period; onPeriod: (period: Period) => void;
  loading: boolean; error: string | null; symbol: string; source: MarketSource;
}) {
  const container = useRef<HTMLDivElement>(null);
  const handles = useRef<Handles | null>(null);
  const byTime = useRef(new Map<number, MarketCandle>());
  const fitted = useRef(false);
  const previousBars = useRef<MarketCandle[]>([]);
  const [mode, setMode] = useState<ChartMode>("candles");
  const [sma, setSma] = useState(false);
  const [volume, setVolume] = useState(true);
  const [hover, setHover] = useState<MarketCandle | null>(null);
  const [keyboardIndex, setKeyboardIndex] = useState<number | null>(null);

  useEffect(() => {
    if (!container.current) return;
    const chart = createChart(container.current, {
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: "#181d34" },
        textColor: "#a4b0d2", fontFamily: "IBM Plex Mono, monospace", fontSize: 11,
        attributionLogo: false,
      },
      grid: { vertLines: { color: "#282f51" }, horzLines: { color: "#282f51" } },
      rightPriceScale: { borderColor: "#333d67" },
      timeScale: { borderColor: "#333d67", timeVisible: true, secondsVisible: false, rightOffset: 5 },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { color: "#8593c4", style: LineStyle.Dashed, labelBackgroundColor: "#394a7c" },
        horzLine: { color: "#8593c4", style: LineStyle.Dashed, labelBackgroundColor: "#394a7c" },
      },
      localization: { timeFormatter: formatTime },
    });
    const candles = chart.addSeries(CandlestickSeries, {
      upColor: RISE, downColor: FALL, wickUpColor: RISE, wickDownColor: FALL, borderVisible: false,
      priceFormat: { type: "price", precision: 2, minMove: 0.01 },
      priceLineColor: "#8a91ff",
    });
    const line = chart.addSeries(LineSeries, { color: "#9b94fc", lineWidth: 2, crosshairMarkerRadius: 3 });
    const average = chart.addSeries(LineSeries, {
      color: "#e7ba70", lineWidth: 1, lastValueVisible: false, priceLineVisible: false, crosshairMarkerVisible: false,
    });
    const volume = chart.addSeries(HistogramSeries, {
      priceFormat: { type: "volume" }, priceScaleId: "volume", lastValueVisible: false, priceLineVisible: false,
    });
    chart.priceScale("volume").applyOptions({ scaleMargins: { top: 0.8, bottom: 0.02 } });
    chart.priceScale("right").applyOptions({ scaleMargins: { top: 0.08, bottom: 0.23 } });
    const crosshair = ({ time }: MouseEventParams<Time>) => {
      setHover(typeof time === "number" ? byTime.current.get(time) ?? null : null);
    };
    chart.subscribeCrosshairMove(crosshair);
    handles.current = { chart, candles, line, average, volume };
    fitted.current = false;
    return () => {
      chart.unsubscribeCrosshairMove(crosshair);
      chart.remove();
      handles.current = null;
    };
  }, []);

  useEffect(() => {
    const api = handles.current;
    if (!api) return;
    byTime.current = new Map(data.map(row => [row.time, row]));
    const prior = previousBars.current;
    const last = data.at(-1);
    const append = data.length === prior.length + 1;
    const stableHistory = last && prior.length > 0 && (append || data.length === prior.length) &&
      data.slice(0, -1).every((row, index) => row === prior[index]);
    const toCandle = (row: MarketCandle) => ({
      time: time(row.time), open: Number(row.open), high: Number(row.high), low: Number(row.low), close: Number(row.close),
    });
    const toLine = (row: MarketCandle) => ({ time: time(row.time), value: Number(row.close) });
    const toVolume = (row: MarketCandle) => ({
      time: time(row.time), value: Number(row.volume),
      color: Number(row.close) >= Number(row.open) ? "#61e5c678" : "#e687af71",
    });
    const average = movingAverage(data);
    if (stableHistory && last && last.time >= prior.at(-1)!.time) {
      api.candles.update(toCandle(last));
      api.line.update(toLine(last));
      api.volume.update(toVolume(last));
      const ma = average.at(-1);
      if (ma) api.average.update(ma);
    } else {
      api.candles.setData(data.map(toCandle));
      api.line.setData(data.map(toLine));
      api.volume.setData(data.map(toVolume));
      api.average.setData(average);
    }
    previousBars.current = data;
    if (data.length && (!fitted.current || (prior.length < 32 && data.length >= 32))) {
      api.chart.timeScale().setVisibleLogicalRange({ from: Math.max(0, data.length - 96), to: data.length + 4 });
      fitted.current = true;
    }
  }, [data]);

  useEffect(() => {
    const api = handles.current;
    api?.candles.applyOptions({ visible: mode === "candles" });
    api?.line.applyOptions({ visible: mode === "line" });
    api?.volume.applyOptions({ visible: volume });
    api?.average.applyOptions({ visible: sma });
    api?.chart.priceScale("right").applyOptions({ scaleMargins: { top: 0.08, bottom: volume ? 0.23 : 0.1 } });
  }, [mode, sma, volume]);

  const row = hover ?? (keyboardIndex === null ? data.at(-1) : data[Math.min(keyboardIndex, data.length - 1)]);
  return <section className="panel chart-panel" aria-label={`${symbol} chart`}>
    <div className="chart-toolbar">
      <div className="toolbar-group" aria-label="Chart interval">
        {PERIOD_KEYS.map(item => <button key={item} type="button" aria-pressed={period === item} onClick={() => onPeriod(item)}>{item}</button>)}
      </div>
      <div className="toolbar-group toggles" aria-label="Chart tools">
        <button type="button" title="Candlesticks" aria-label="Candlesticks" aria-pressed={mode === "candles"} onClick={() => setMode("candles")}><CandlestickChart size={16} /></button>
        <button type="button" title="Line chart" aria-label="Line chart" aria-pressed={mode === "line"} onClick={() => setMode("line")}><ChartNoAxesCombined size={16} /></button>
        <button type="button" aria-pressed={volume} onClick={() => setVolume(value => !value)}>Vol</button>
        <button type="button" aria-label="20-period simple moving average" aria-pressed={sma} onClick={() => setSma(value => !value)}>SMA</button>
        <button type="button" title="Fit chart" aria-label="Fit chart" onClick={() => handles.current?.chart.timeScale().fitContent()}><Maximize size={15} /></button>
      </div>
    </div>
    <div className="candle-legend">
      <span className="legend-symbol">{symbol} / USDC <span>· {period} · Raydium</span></span>
      {row && <div className={Number(row.close) >= Number(row.open) ? "positive candle-values" : "negative candle-values"}>
        <span>O <b>{number(row.open, 4)}</b></span><span>H <b>{number(row.high, 4)}</b></span>
        <span>L <b>{number(row.low, 4)}</b></span><span>C <b>{number(row.close, 4)}</b></span>
        <span>Vol <b>{usd(row.volume)}</b></span>
      </div>}
      {row && keyboardIndex !== null && <span className="sr-only" role="status">
        {formatTime(time(row.time))}, open {row.open}, high {row.high}, low {row.low}, close {row.close}, volume {row.volume} USD
      </span>}
    </div>
    <div className="chart-frame" data-bars={data.length} aria-label="Price chart. Use the left and right arrow keys to read candle values."
      tabIndex={data.length ? 0 : -1} onBlur={() => setKeyboardIndex(null)} onKeyDown={event => {
        if (!data.length || !["ArrowLeft", "ArrowRight"].includes(event.key)) return;
        event.preventDefault();
        const step = event.key === "ArrowLeft" ? -1 : 1;
        setKeyboardIndex(index => Math.min(data.length - 1, Math.max(0, (index ?? data.length - 1) + step)));
      }}>
      <div className="canvas" ref={container} />
      {!data.length && <div className="chart-placeholder" role="status">{loading ? "Loading market candles…" : error ?? "No candles in this interval."}</div>}
    </div>
    <div className="chart-footer">
      <span>Prices in USD · UTC</span>
      <a href={source === "public" ? "https://www.geckoterminal.com/" : "https://www.coingecko.com/en/api"}
        target="_blank" rel="noreferrer">{source === "public" ? "On-chain data provided by GeckoTerminal" : "Powered by CoinGecko API"}</a>
      <a href="https://www.tradingview.com/" target="_blank" rel="noreferrer">Lightweight Charts™</a>
    </div>
  </section>;
}
