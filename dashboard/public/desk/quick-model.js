// Short-horizon SPY direction model used by both "Одоо" (live) and "Хугацаа сонгох" (replay).
// Logistic regression on price-path features divided by recent volatility. Because the features carry no
// time unit, weights fitted on 1-minute steps can also score 5-second steps. After every step the model
// sees the real outcome and takes one online learning step, so it keeps adapting during a session.
export const LOOK = 12;
export const FEATURES = ["Сүүлийн 1 алхам", "3 алхам", "6 алхам", "12 алхам", "Дунджаас зөрүү", "Мужид байрлал", "Өсөлтийн давамгай", "Суурь"];
const clip = v => Math.max(-4, Math.min(4, v));
const std = a => { if (a.length < 2) return 0; const m = a.reduce((s, v) => s + v, 0) / a.length; return Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / (a.length - 1)); };

// x: prices on an even step grid; only x[0..i] is read, so nothing from the future leaks in.
export function featuresAt(x, i, sigmaHint = 0) {
  const n = Math.min(i, LOOK), f = new Array(FEATURES.length).fill(0);
  f[7] = 1;
  if (n < 1) return f;
  const rets = [];
  for (let k = i - n + 1; k <= i; k++) rets.push(Math.log(x[k] / x[k - 1]));
  const own = std(rets);
  // With only a few returns (start of a live run) lean on the volatility measured from minute history.
  const sigma = rets.length >= 6 && own > 0 ? own : Math.max(own, sigmaHint) || 1e-4;
  const back = k => Math.log(x[i] / x[i - Math.min(k, n)]) / (sigma * Math.sqrt(Math.min(k, n)));
  f[0] = clip(back(1)); f[1] = clip(back(3)); f[2] = clip(back(6)); f[3] = clip(back(12));
  const win = x.slice(i - n, i + 1), mean = win.reduce((s, v) => s + v, 0) / win.length;
  const lo = Math.min(...win), hi = Math.max(...win);
  f[4] = clip(Math.log(x[i] / mean) / sigma);
  f[5] = hi > lo ? (x[i] - lo) / (hi - lo) * 2 - 1 : 0;
  f[6] = rets.reduce((s, r) => s + Math.sign(r), 0) / rets.length;
  return f;
}
export const prob = (w, f) => 1 / (1 + Math.exp(-w.reduce((s, wi, k) => s + wi * f[k], 0)));
export function learn(w, f, y, rate = 0.05, l2 = 1e-3) {
  const g = prob(w, f) - y;
  for (let k = 0; k < w.length; k++) w[k] -= rate * (g * f[k] + (k === 7 ? 0 : l2 * w[k]));
  return w;
}
export function fit(samples, epochs = 250, rate = 0.5, l2 = 1e-3) {
  const w = new Array(FEATURES.length).fill(0);
  if (!samples.length) return w;
  for (let e = 0; e < epochs; e++) {
    const g = new Array(w.length).fill(0);
    for (const [f, y] of samples) { const d = prob(w, f) - y; for (let k = 0; k < w.length; k++) g[k] += d * f[k]; }
    for (let k = 0; k < w.length; k++) w[k] -= rate * (g[k] / samples.length + (k === 7 ? 0 : l2 * w[k]));
  }
  return w;
}

// Bars are [unixSeconds, close]. Bucket them on a step grid; a gap over 45 minutes starts a new segment.
// Inside a segment, minutes without trades carry the last price forward (a "хэвээр" step).
const etClock = new Intl.DateTimeFormat("en-US", {timeZone: "America/New_York", hour: "2-digit", minute: "2-digit", hourCycle: "h23"});
export function isRegular(sec) {
  const [h, m] = etClock.format(new Date(sec * 1000)).split(":").map(Number), min = h * 60 + m;
  return min >= 570 && min < 960;
}
export function grid(bars, step, regularOnly = false) {
  const segments = [];
  let seg = null, lastBucket = null;
  for (const [t, c] of bars) {
    if (regularOnly && !isRegular(t)) continue;
    const b = Math.floor(t / step);
    if (seg && b === lastBucket) { seg.x[seg.x.length - 1] = c; continue; }
    if (!seg || (b - lastBucket - 1) * step > 2700) { seg = {t: [], x: []}; segments.push(seg); }
    else for (let k = lastBucket + 1; k < b; k++) { seg.t.push((k + 1) * step); seg.x.push(seg.x.at(-1)); }
    seg.t.push((b + 1) * step); seg.x.push(c); lastBucket = b;
  }
  return segments.filter(s => s.x.length > 1);
}
// Typical size of one step's move, for scoring before a live run has its own history.
export function stepSigma(segments) {
  const r = [];
  for (const s of segments) for (let i = 1; i < s.x.length; i++) if (s.x[i] !== s.x[i - 1]) r.push(Math.abs(Math.log(s.x[i] / s.x[i - 1])));
  r.sort((a, b) => a - b);
  return r.length ? r[Math.floor(r.length / 2)] * 1.4826 : 1e-4;
}
// Samples whose outcome is known by `until` (seconds). Flat steps carry no direction and are skipped.
export function samples(segments, until = Infinity, max = 6000) {
  const out = [];
  for (const s of segments) for (let i = 1; i + 1 < s.x.length; i++) {
    if (s.t[i + 1] > until || s.x[i + 1] === s.x[i]) continue;
    out.push([featuresAt(s.x, i), s.x[i + 1] > s.x[i] ? 1 : 0]);
  }
  return out.slice(-max);
}

// Replay a chosen period: fit only on what was known before `from`, then predict each step, check it
// against the next price, and learn from it — exactly what the live mode does, but on past data.
export function replay(bars, {from, to, step, regularOnly}) {
  const segments = grid(bars, step, regularOnly);
  const train = samples(segments, from);
  const w = fit(train);
  const steps = [];
  for (const s of segments) for (let i = 1; i + 1 < s.x.length; i++) {
    if (s.t[i] < from || s.t[i + 1] > to) continue;
    const f = featuresAt(s.x, i), p = prob(w, f), move = s.x[i + 1] - s.x[i];
    const y = move > 0 ? 1 : move < 0 ? 0 : null;
    steps.push({t: s.t[i], price: s.x[i], next: s.x[i + 1], end: s.t[i + 1], p, y, hit: y === null ? null : (p >= 0.5) === (y === 1)});
    if (y !== null) learn(w, f, y);
  }
  return {steps, trained: train.length, summary: summarize(steps)};
}
export function summarize(steps) {
  const done = steps.filter(s => s.y !== null && s.y !== undefined);
  const ups = done.filter(s => s.y === 1).length, downs = done.length - ups;
  const hits = done.filter(s => s.hit).length;
  const flats = steps.filter(s => s.y === null).length;
  const first = steps[0], lastStep = steps.at(-1);
  const prices = steps.flatMap(s => s.next === undefined ? [s.price] : [s.price, s.next]);
  return {
    count: steps.length, ups, downs, flats, hits, judged: done.length,
    accuracy: done.length ? hits / done.length : null,
    // Reference: always guessing the more common direction of this very period (known only afterwards).
    baseline: done.length ? Math.max(ups, downs) / done.length : null,
    start: first?.price ?? null, end: lastStep ? (lastStep.next ?? lastStep.price) : null,
    high: prices.length ? Math.max(...prices) : null, low: prices.length ? Math.min(...prices) : null,
    avgUp: steps.length ? steps.reduce((s, x) => s + x.p, 0) / steps.length : null
  };
}
