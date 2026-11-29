import {assets, currencies, dateISO} from "./universe.mjs";
const DAY = 86400000;
const positive = n => typeof n === "number" && Number.isFinite(n) && n > 0;
const rounded = n => Number(n.toPrecision(9));
const recent = (rows, max = 145) => rows.sort((a,b) => a[0].localeCompare(b[0])).slice(-max);
const headers = {"User-Agent": "Mozilla/5.0 (compatible; TalbarMarket/1.0)", Accept: "application/json"};

export async function getJSON(url, fetcher = fetch) {
  const res = await fetcher(url, {headers, signal: AbortSignal.timeout(8500)});
  if (!res.ok) throw Error("Feed HTTP " + res.status);
  return res.json();
}

// Columns are session date, open, high, low, close and volume.
// Reference-rate observations have only a date and a close.
export function settle(asset, bars, source, received, observed, lastComplete) {
  const clean = recent(bars.filter(row => /^\d{4}-\d{2}-\d{2}$/.test(row[0]) && positive(row[4]) && (asset.kind === "fx" ||
    (row.slice(1,4).every(positive) && row[2] >= row[3] && row[2] >= Math.max(row[1],row[4]) - 0.00001 && row[3] <= Math.min(row[1],row[4]) + 0.00001))));
  if (clean.length < 2) throw Error("Too few observations for " + asset.id);
  return {...asset, source, received, observed, lastComplete,
    bars: clean.map(row => row.map((v,i) => i && typeof v === "number" ? rounded(v) : v)), archived: false};
}
export async function equity(asset, fetcher=fetch, now=Date.now()){
  let payload;
  for (const host of ["query1","query2"]) {
    try {
      const data = await getJSON("https://" + host + ".finance.yahoo.com/v8/finance/chart/" + asset.id + "?range=1y&interval=1d", fetcher);
      payload=data.chart.result[0];
      if (payload?.timestamp?.length && payload.meta.symbol === asset.id) break;
      throw Error("Missing ticker");
    } catch (error) { if(host === "query2") throw error; }
  }
  const q=payload.indicators.quote[0], meta=payload.meta;
  const bars=payload.timestamp.map((t,i)=>[dateISO(t*1000),q.open[i],q.high[i],q.low[i],q.close[i],q.volume[i]]);
  const valid=bars.filter(row=>positive(row[4]));
  const last=valid.at(-1)[0];
  const session=meta.currentTradingPeriod?.regular;
  // When the feed dates the last bar to today's session, wait for its official close.
  const inProgress=session?.end && dateISO(session.end*1000)===last && now < session.end*1000;
  const exDate = new Intl.DateTimeFormat("en-CA",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(now));
  const incomplete=inProgress || (!session?.end && last === exDate);
  const complete=incomplete ? valid.at(-2)?.[0] : last;
  return settle(asset,bars,"Yahoo Finance",new Date(now).toISOString(),meta.regularMarketTime ? new Date(meta.regularMarketTime*1000).toISOString() : last,complete);
}
export async function crypto(asset,fetcher=fetch,now=Date.now()) {
  const data=await getJSON("https://api.exchange.coinbase.com/products/"+asset.id+"-USD/candles?granularity=86400",fetcher);
  const bars=data.map(([t,l,h,o,c,v])=>[dateISO(t*1000),o,h,l,c,v]);
  const complete=recent(bars.filter(row=>row[0]<dateISO(now))).at(-1)?.[0];
  return settle(asset,bars,"Coinbase Exchange",new Date(now).toISOString(),recent(bars).at(-1)[0],complete);
}
export async function fx(fetcher=fetch,now=Date.now()){
  const query=new URLSearchParams({base:"MNT",quotes:currencies.map(a=>a.id).join(","),from:dateISO(now-205*DAY),to:dateISO(now)});
  const data=await getJSON("https://api.frankfurter.dev/v2/rates?"+query,fetcher);
  const result=[];
  for (const asset of currencies) {
    const bars=data.filter(r=>r.base==="MNT" && r.quote===asset.id && positive(r.rate)).map(r=>[r.date,null,null,null,1/r.rate,null]);
    if (bars.length < 2) continue;
    const last=recent(bars).at(-1)[0];
    result.push(settle(asset,bars,"Frankfurter",new Date(now).toISOString(),last,last));
  }
  if(!result.length) throw Error("No reference rates");
  return result;
}

export async function collect(fetcher=fetch,now=Date.now()){
  const groups=await Promise.allSettled([
    ...assets.filter(a=>a.kind!=="fx").map(async a=>[await (a.kind==="coin"?crypto:equity)(a,fetcher,now)]),
    fx(fetcher,now)
  ]);
  return groups.flatMap(r=>r.status==="fulfilled"?r.value:[]);
}
