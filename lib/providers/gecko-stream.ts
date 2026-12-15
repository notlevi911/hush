import "server-only";
import WebSocket from "ws";
import { MARKETS, type MarketId } from "@/lib/hush/market";
import type { FeedEvent } from "@/lib/hush/market-feed";
import type { Period } from "@/lib/hush/workspace";
import { decodeMarketEvent } from "./gecko-wire";
import { envKey } from "./http";

const channels = ["OnchainOHLCV", "OnchainTrade", "OnchainPoolStats"] as const;
type Channel = (typeof channels)[number];
type Watch = { market: MarketId; period: Period; send: (event: FeedEvent) => void; ready: boolean };
type Subscription = { market: MarketId; period?: Period };

const hash = ({ market, period }: Subscription) => period ? `${market}:${period}` : market;
const watchMatches = (watch: Watch, event: Exclude<FeedEvent, { type: "status" }>) =>
  event.market === watch.market && (event.type !== "candle" || event.period === watch.period);

function target(channel: Channel) {
  return JSON.stringify({ channel });
}

function wireAction(channel: Channel, subscription: Subscription, action: "set_pools" | "unset_pools") {
  return JSON.stringify({ command: "message", identifier: target(channel), data: JSON.stringify({
    action, "network_id:pool_addresses": [`solana:${MARKETS[subscription.market].pool}`],
    ...(subscription.period ? { interval: subscription.period.toLowerCase(), token: "base" } : {}),
  }) });
}

class GeckoStream {
  private watches = new Set<Watch>();
  private socket: WebSocket | null = null;
  private welcomed = false;
  private confirmed = new Set<Channel>();
  private active = new Map<Channel, Map<string, Subscription>>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private idle: ReturnType<typeof setTimeout> | null = null;
  private attempts = 0;
  // The latest provider snapshots let a second browser reuse an already active stream.
  private latest = new Map<string, Exclude<FeedEvent, { type: "status" }>>();
  private rejected = false;

  subscribe(market: MarketId, period: Period, send: Watch["send"]) {
    if (process.env.COINGECKO_STREAMING === "false" || !envKey("COINGECKO_API_KEY")) {
      send({ type: "status", state: "polling", terminal: true });
      return () => {};
    }
    const watch: Watch = { market, period, send, ready: false };
    if (this.idle) clearTimeout(this.idle);
    this.idle = null;
    this.watches.add(watch);
    send({ type: "status", state: this.rejected ? "polling" : "connecting" });
    this.connect();
    this.sync();
    for (const event of this.latest.values()) {
      if (watchMatches(watch, event)) {
        if (this.welcomed && !this.rejected) this.ready(watch);
        send(event);
      }
    }
    return () => {
      this.watches.delete(watch);
      if (this.watches.size) this.sync();
      else this.idle = setTimeout(() => this.closeIdle(), 1800);
    };
  }

  private ready(watch: Watch) {
    if (watch.ready) return;
    watch.ready = true;
    watch.send({ type: "status", state: "streaming" });
  }

  private closeIdle() {
    if (this.watches.size) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.idle = null;
    this.latest.clear();
    this.socket?.close();
  }

  private sync() {
    if (!this.welcomed || this.rejected || !this.socket || this.socket.readyState !== WebSocket.OPEN) return;
    for (const channel of channels) {
      if (!this.confirmed.has(channel)) continue;
      const next = new Map<string, Subscription>();
      const current = this.active.get(channel) ?? new Map<string, Subscription>();
      for (const { market, period } of this.watches) {
        const subscription = channel === "OnchainOHLCV" ? { market, period } : { market };
        next.set(hash(subscription), subscription);
      }
      for (const [key, entry] of current) if (!next.has(key)) this.socket.send(wireAction(channel, entry, "unset_pools"));
      for (const [key, entry] of next) if (!current.has(key)) this.socket.send(wireAction(channel, entry, "set_pools"));
      this.active.set(channel, next);
    }
  }

  private connect() {
    const key = envKey("COINGECKO_API_KEY");
    if (!key || this.socket || this.timer || !this.watches.size) return;

    const socket = new WebSocket("wss://stream.coingecko.com/v1", {
      headers: { "x-cg-pro-api-key": key }, handshakeTimeout: 5000, maxPayload: 1_048_576,
    });
    this.socket = socket;
    this.rejected = false;
    let heartbeat = Date.now();
    const pulse = setInterval(() => {
      if (Date.now() - heartbeat > 35_000) socket.terminate();
      else if (socket.readyState === WebSocket.OPEN) socket.ping();
    }, 15_000);
    const handshake = setTimeout(() => { if (!this.welcomed) socket.terminate(); }, 8000);
    pulse.unref();
    handshake.unref();

    socket.on("pong", () => { heartbeat = Date.now(); });
    socket.on("error", () => { /* The close handler retries without exposing upstream details. */ });
    socket.on("close", () => {
      clearInterval(pulse);
      clearTimeout(handshake);
      this.socket = null;
      this.welcomed = false;
      this.confirmed.clear();
      this.active.clear();
      this.latest.clear();
      for (const watch of this.watches) {
        watch.ready = false;
        watch.send({ type: "status", state: "polling" });
      }
      if (this.watches.size) {
        this.timer = setTimeout(() => {
          this.timer = null;
          this.connect();
        }, Math.min(30_000, (2 ** this.attempts) * 1000));
        this.attempts = Math.min(5, this.attempts + 1);
        this.timer.unref();
      }
    });
    socket.on("message", raw => {
      heartbeat = Date.now();
      let payload;
      try { payload = JSON.parse(raw.toString()); } catch { return; }
      if (!payload || typeof payload !== "object") return;
      if (payload.type === "welcome") {
        this.welcomed = true;
        for (const channel of channels) socket.send(JSON.stringify({ command: "subscribe", identifier: target(channel) }));
        return;
      }
      if (payload.type === "confirm_subscription") {
        const channel = channels.find(name => target(name) === payload.identifier);
        if (channel) this.confirmed.add(channel);
        this.sync();
        return;
      }
      if (payload.type === "reject_subscription" || (typeof payload.code === "number" && payload.code >= 4000)) {
        this.rejected = true;
        socket.close();
        return;
      }
      if (payload.code === 2000 && typeof payload.message === "string") {
        const message: string = payload.message;
        this.attempts = 0;
        if (/^subscription successful/i.test(message)) for (const watch of this.watches) {
          if (message.includes(`solana:${MARKETS[watch.market].pool}:${watch.period.toLowerCase()}:base`)) this.ready(watch);
        }
        return;
      }
      const event = decodeMarketEvent(payload);
      if (!event) return;
      this.attempts = 0;
      const key = `${event.market}:${event.type}:${event.type === "candle" ? event.period : ""}`;
      this.latest.set(key, event);
      for (const watch of this.watches) if (watchMatches(watch, event)) {
        this.ready(watch);
        watch.send(event);
      }
    });
  }
}

const state = globalThis as typeof globalThis & { hushGeckoStream?: GeckoStream };
export const geckoStream = state.hushGeckoStream ??= new GeckoStream();
