// Copy of public/desk/quick-model.js for the extension (extensions may not load code from the web).
// Regenerate it from that file after changing the model: node market/extension-model.mjs
(()=>{
 if(globalThis.TalbarModel)return;
 // Short-horizon SPY direction model used by both "Одоо" (live) and "Хугацаа сонгох" (replay).
 // Logistic regression on price-path features divided by recent volatility. Because the features carry no
 // time unit, weights fitted on 1-minute steps can also score 5-second steps. After every step the model
 // sees the real outcome and takes one online learning step, so it keeps adapting during a session.
 const LOOK = 12;
 const FEATURES = ["Сүүлийн 1 алхам", "3 алхам", "6 алхам", "12 алхам", "Дунджаас зөрүү", "Мужид байрлал", "Өсөлтийн давамгай", "Суурь"];
 const clip = v => Math.max(-4, Math.min(4, v));
 const std = a => { if (a.length < 2) return 0; const m = a.reduce((s, v) => s + v, 0) / a.length; return Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / (a.length - 1)); };

 // x: prices on an even step grid; only x[0..i] is read, so nothing from the future leaks in.
 function featuresAt(x, i, sigmaHint = 0) {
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
 const prob = (w, f) => 1 / (1 + Math.exp(-w.reduce((s, wi, k) => s + wi * f[k], 0)));
 function learn(w, f, y, rate = 0.05, l2 = 1e-3) {
   const g = prob(w, f) - y;
   for (let k = 0; k < w.length; k++) w[k] -= rate * (g * f[k] + (k === 7 ? 0 : l2 * w[k]));
   return w;
 }
 function fit(samples, epochs = 250, rate = 0.5, l2 = 1e-3) {
   const w = new Array(FEATURES.length).fill(0);
   if (!samples.length) return w;
   for (let e = 0; e < epochs; e++) {
     const g = new Array(w.length).fill(0);
     for (const [f, y] of samples) { const d = prob(w, f) - y; for (let k = 0; k < w.length; k++) g[k] += d * f[k]; }
     for (let k = 0; k < w.length; k++) w[k] -= rate * (g[k] / samples.length + (k === 7 ? 0 : l2 * w[k]));
   }
   return w;
 }


 // Bars are [unixSeconds, close].
 // Minute steps: bucket on a clock grid; a gap over 45 minutes (night, weekend) starts a new segment and
 // minutes without trades carry the last price forward (a "хэвээр" step).
 function grid(bars, step) {
   const segments = [];
   let seg = null, lastBucket = null;
   for (const [t, c] of bars) {
     const b = Math.floor(t / step);
     if (seg && b === lastBucket) { seg.x[seg.x.length - 1] = c; continue; }
     if (!seg || (b - lastBucket - 1) * step > 2700) { seg = {t: [], x: []}; segments.push(seg); }
     else for (let k = lastBucket + 1; k < b; k++) { seg.t.push((k + 1) * step); seg.x.push(seg.x.at(-1)); }
     seg.t.push((b + 1) * step); seg.x.push(c); lastBucket = b;
   }
   return segments.filter(s => s.x.length > 1);
 }
 // Hourly and daily steps: every trading bar is one step, so nights and weekends do not break the chain.
 // `t` is when the bar's close is known (hour bar +1h, day bar = 16:00 New York).
 function sequence(bars, closeAfter) {
   return bars.length > 1 ? [{t: bars.map(b => b[0] + closeAfter), x: bars.map(b => b[1])}] : [];
 }
 const RES = {60: "1m", 300: "5m", 900: "5m", 1800: "5m", 3600: "1h", 86400: "1d"};
 function seriesFor(bars, step) {
   if (step === 3600) return sequence(bars, 3600);
   if (step === 86400) return sequence(bars, 23400);
   return grid(bars, step);
 }
 // Typical size of one step's move, for scoring before a live run has its own history.
 function stepSigma(segments) {
   const r = [];
   for (const s of segments) for (let i = 1; i < s.x.length; i++) if (s.x[i] !== s.x[i - 1]) r.push(Math.abs(Math.log(s.x[i] / s.x[i - 1])));
   r.sort((a, b) => a - b);
   return r.length ? r[Math.floor(r.length / 2)] * 1.4826 : 1e-4;
 }
 // Samples whose outcome was known by `until` (seconds), so a past start time never sees its own future.
 // Flat steps carry no direction and are skipped.
 function samples(segments, until = Infinity, max = 6000) {
   const out = [];
   for (const s of segments) for (let i = 1; i + 1 < s.x.length; i++) {
     if (s.t[i + 1] > until || s.x[i + 1] === s.x[i]) continue;
     out.push([featuresAt(s.x, i), s.x[i + 1] > s.x[i] ? 1 : 0]);
   }
   return out.slice(-max);
 }
 // One forecast step at point i of a segment, checked against the next price, then learned from.
 function playStep(w, s, i) {
   const f = featuresAt(s.x, i), p = prob(w, f), move = s.x[i + 1] - s.x[i];
   const y = move > 0 ? 1 : move < 0 ? 0 : null;
   if (y !== null) learn(w, f, y);
   return {t: s.t[i] * 1000, end: s.t[i + 1] * 1000, price: s.x[i], next: s.x[i + 1], p, y, hit: y === null ? null : (p >= 0.5) === (y === 1)};
 }
 function summarize(steps) {
   let ups = 0, downs = 0, flats = 0, hits = 0, high = -Infinity, low = Infinity;
   for (const s of steps) {
     if (s.y === 1) ups++; else if (s.y === 0) downs++; else if (s.y === null) flats++;
     if (s.hit) hits++;
     for (const v of [s.price, s.next]) if (Number.isFinite(v)) { if (v > high) high = v; if (v < low) low = v; }
   }
   const judged = ups + downs, first = steps[0], last = steps.at(-1);
   return {
     count: steps.length, ups, downs, flats, hits, judged,
     accuracy: judged ? hits / judged : null,
     // Reference: always guessing the more common direction of this very stretch (known only afterwards).
     baseline: judged ? Math.max(ups, downs) / judged : null,
     start: first?.price ?? null, end: last ? (last.next ?? last.price) : null,
     high: steps.length ? high : null, low: steps.length ? low : null
   };
 }
 globalThis.TalbarModel={LOOK,FEATURES,featuresAt,prob,learn,fit,grid,sequence,RES,seriesFor,stepSigma,samples,playStep,summarize};
})();
