// SPY prices for the short-horizon forecast: the live price for "Одоо" and history for "Түүхэн хугацаа".
import {getJSON} from "./feeds.mjs";

const base = "https://query1.finance.yahoo.com/v8/finance/chart/SPY?";
const DAY = 86400;
// How far back Yahoo serves each resolution: 1m for 30 days (in 7-day requests), 5m for 60 days,
// 1h for 730 days, daily since 1993.
const sources = {
  "1m": {ttl: 120000, queries: now => [0, 1, 2, 3, 4].map(k => {
    const end = now - k * 7 * DAY, start = Math.max(end - 7 * DAY, now - 29.5 * DAY);
    return "interval=1m&includePrePost=true&period1=" + Math.floor(start) + "&period2=" + Math.floor(end);
  })},
  "5m": {ttl: 300000, queries: () => ["interval=5m&range=60d&includePrePost=true"]},
  "1h": {ttl: 900000, queries: () => ["interval=60m&range=730d"]},
  "1d": {ttl: 3600000, queries: now => ["interval=1d&period1=0&period2=" + Math.floor(now)]}
};
const cache = new Map();

function series(payload) {
  const t = payload?.timestamp || [], q = payload?.indicators?.quote?.[0] || {};
  const bars = [];
  for (let i = 0; i < t.length; i++) {
    const c = q.close?.[i];
    if (Number.isFinite(c) && c > 0) bars.push([t[i], Number(c.toFixed(4))]);
  }
  return bars;
}
function remember(key, ttl, load) {
  const hit = cache.get(key);
  if (hit && Date.now() < hit.until) return hit.value ?? hit.pending;
  const pending = load().then(value => { cache.set(key, {value, until: Date.now() + ttl}); return value; })
    .catch(err => { cache.delete(key); throw err; });
  cache.set(key, {pending, until: Date.now() + ttl});
  return pending;
}
async function payload(query, fetcher) {
  const data = await getJSON(base + query, fetcher);
  const p = data?.chart?.result?.[0];
  if (p?.meta?.symbol !== "SPY") throw Error("SPY history missing");
  return p;
}
export function intradayBars(res, fetcher = fetch) {
  const s = sources[res];
  if (!s) throw Error("Unknown resolution");
  return remember("bars:" + res, s.ttl, async () => {
    const parts = await Promise.allSettled(s.queries(Date.now() / 1000).map(q => payload(q, fetcher)));
    const byTime = new Map();
    for (const part of parts) if (part.status === "fulfilled") for (const bar of series(part.value)) byTime.set(bar[0], bar);
    const bars = [...byTime.values()].sort((a, b) => a[0] - b[0]);
    if (bars.length < 50) throw Error("Too few bars");
    return {symbol: "SPY", res, bars, fetched: new Date().toISOString()};
  });
}
export function marketState(period, now = Date.now()) {
  const sec = now / 1000;
  for (const name of ["pre", "regular", "post"]) {
    const p = period?.[name];
    if (p && sec >= p.start && sec < p.end) return name;
  }
  return "closed";
}
// The newest 1-minute bar is still forming: its timestamp moves with the latest trade.
export function livePrice(fetcher = fetch) {
  return remember("price", 2000, async () => {
    const p = await payload("interval=1m&range=1d&includePrePost=true", fetcher);
    const bars = series(p);
    if (!bars.length) throw Error("No live price");
    const [t, price] = bars.at(-1);
    return {symbol: "SPY", price, time: t * 1000, state: marketState(p.meta.currentTradingPeriod), checked: new Date().toISOString()};
  });
}
