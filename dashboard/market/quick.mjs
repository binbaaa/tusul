// Intraday SPY prices for the short-horizon forecast (live "Одоо" mode and the replay of a chosen period).
import {getJSON} from "./feeds.mjs";

const chart = (interval, range) =>
  "https://query1.finance.yahoo.com/v8/finance/chart/SPY?interval=" + interval + "&range=" + range + "&includePrePost=true";
// 1-minute bars reach back 7 days, 5-minute bars 60 days.
const sources = {"1m": {interval: "1m", range: "7d", ttl: 60000}, "5m": {interval: "5m", range: "60d", ttl: 300000}};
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
  if (hit && (hit.value || hit.pending) && Date.now() < hit.until) return hit.value ?? hit.pending;
  const pending = load().then(value => { cache.set(key, {value, until: Date.now() + ttl}); return value; })
    .catch(err => { cache.delete(key); throw err; });
  cache.set(key, {pending, until: Date.now() + ttl});
  return pending;
}
async function payload(interval, range, fetcher) {
  const data = await getJSON(chart(interval, range), fetcher);
  const p = data?.chart?.result?.[0];
  if (p?.meta?.symbol !== "SPY") throw Error("SPY intraday missing");
  return p;
}
export function intradayBars(res, fetcher = fetch) {
  const s = sources[res];
  if (!s) throw Error("Unknown resolution");
  return remember("bars:" + res, s.ttl, async () => {
    const bars = series(await payload(s.interval, s.range, fetcher));
    if (bars.length < 50) throw Error("Too few intraday bars");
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
    const p = await payload("1m", "1d", fetcher);
    const bars = series(p);
    if (!bars.length) throw Error("No live price");
    const [t, price] = bars.at(-1);
    return {symbol: "SPY", price, time: t * 1000, state: marketState(p.meta.currentTradingPeriod), checked: new Date().toISOString()};
  });
}
