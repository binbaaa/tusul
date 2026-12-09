// Latest trade of every US stock and ETF on the board, pre- and after-hours included, for the
// page's once-a-second refresh. One Yahoo request covers all of them; an answer is shared for
// a second, and a refusal (HTTP 429) pauses requests for half a minute.
import {assets} from "./universe.mjs";
import {marketState} from "./quick.mjs";
const symbols=assets.filter(a=>a.kind==="stock"||a.kind==="etf").map(a=>a.id);
const url="https://query1.finance.yahoo.com/v7/finance/spark?symbols="+symbols.join(",")+"&range=1d&interval=1m&includePrePost=true";
const headers={"User-Agent":"Mozilla/5.0 (compatible; TalbarMarket/1.0)",Accept:"application/json"};
const nyDay=new Intl.DateTimeFormat("en-CA",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit"});
let latest={quotes:{},checked:null},at=0,pausedUntil=0,pending=null;

// {SPY:{price,time (ms),day (New York date),state:"pre"|"regular"|"post"|"closed"}, …}
export function parseSpark(json,now=Date.now()){
  const quotes={};
  for(const item of json?.spark?.result||[]){
    const s=item?.response?.[0],close=s?.indicators?.quote?.[0]?.close||[],times=s?.timestamp||[];
    let i=close.length-1;while(i>=0&&!(close[i]>0))i--;
    if(i<0||!symbols.includes(item.symbol)||!times[i])continue;
    const time=times[i]*1000;
    quotes[item.symbol]={price:close[i],time,day:nyDay.format(time),state:marketState(s.meta?.currentTradingPeriod,now)};
  }
  return quotes;
}
export function liveQuotes(fetcher=fetch){
  if(pending)return pending;
  if(Date.now()-at<900||Date.now()<pausedUntil)return Promise.resolve(latest);
  pending=(async()=>{
    try{
      const res=await fetcher(url,{headers,signal:AbortSignal.timeout(4000)});
      if(res.status===429){pausedUntil=Date.now()+30000;return latest}
      if(!res.ok)throw Error("HTTP "+res.status);
      const quotes=parseSpark(await res.json());
      if(Object.keys(quotes).length)latest={quotes,checked:new Date().toISOString()};
    }catch{}finally{at=Date.now()}
    return latest;
  })().finally(()=>{pending=null});
  return pending;
}
