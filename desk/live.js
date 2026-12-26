// Moves prices every second between the 5-minute refreshes of the board.
// Coins: Coinbase Exchange's public WebSocket ticker, in both builds (it allows any site).
// US stocks and ETFs: the local server's /api/live (Yahoo). GitHub Pages has no server and Yahoo
// does not answer browsers on other sites, so there the board stays at the last scheduled build
// (the «Одоо» forecast there reads SPY from TradingView, see delayedSpy).
// Currency rates are daily reference rates and do not change during the day.
import {STATIC} from "./site.js";

const quotes=new Map();   // id → {price, time (ms), day (session date), state}
let socket,retry=1000;

function connectCoins(ids){
  if(!ids.length||typeof WebSocket!=="function")return;
  socket=new WebSocket("wss://ws-feed.exchange.coinbase.com");
  socket.onopen=()=>{retry=1000;socket.send(JSON.stringify({type:"subscribe",product_ids:ids.map(id=>id+"-USD"),channels:["ticker"]}))};
  socket.onmessage=e=>{
    let m;try{m=JSON.parse(e.data)}catch{return}
    if(m.type!=="ticker"||!m.product_id?.endsWith("-USD"))return;
    const price=Number(m.price),time=Date.parse(m.time)||Date.now();
    // Coin candles are UTC days.
    if(price>0)quotes.set(m.product_id.slice(0,-4),{price,time,day:new Date(time).toISOString().slice(0,10),state:"regular"});
  };
  socket.onclose=()=>{setTimeout(()=>connectCoins(ids),retry);retry=Math.min(retry*2,30000)};
}

let asking=false;
async function pollStocks(){
  if(asking||document.hidden)return;
  asking=true;
  try{
    const r=await fetch("/api/live",{cache:"no-store",signal:AbortSignal.timeout(5000)});
    const data=await r.json();
    for(const [id,q] of Object.entries(data.quotes||{}))if(q?.price>0&&q.day)quotes.set(id,q);
  }catch{}finally{asking=false}
}

// A regular-session trade moves the day's candle (a new day starts a new candle).
// A US trade before the open or after the close is kept apart as r.ext: the daily candles
// stay the official sessions, and the shown price and change follow the latest trade.
function apply(r,q){
  const bars=r.bars,b=bars.at(-1),stock=r.kind==="stock"||r.kind==="etf";
  r.live=q;r.archived=false;
  if(stock&&q.state!=="regular"){r.ext=q.price===b[4]&&q.day===b[0]?null:q;return}
  r.ext=null;
  if(q.day<b[0])return;
  if(q.day>b[0]){const open=stock?q.price:b[4];bars.push([q.day,open,Math.max(open,q.price),Math.min(open,q.price),q.price,0]);return}
  b[4]=q.price;b[2]=Math.max(b[2],q.price);b[3]=Math.min(b[3],q.price);
}

// SPY for «Одоо» on GitHub Pages: TradingView's public screener answers any site, with prices
// 15 minutes late. The local server uses Yahoo's current price instead (/api/quick/price).
export const SPY_DELAY=900;
const NY=new Intl.DateTimeFormat("en-US",{timeZone:"America/New_York",weekday:"short",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
// US session by the New York clock. Exchange holidays are not known here: they show as a session without trades.
export function usSession(ms){
  const p=Object.fromEntries(NY.formatToParts(new Date(ms)).map(x=>[x.type,x.value]));
  if(p.weekday==="Sat"||p.weekday==="Sun")return "closed";
  const m=Number(p.hour)*60+Number(p.minute);
  return m>=240&&m<570?"pre":m>=570&&m<960?"regular":m>=960&&m<1200?"post":"closed";
}
export async function delayedSpy(){
  // A plain-text body keeps this a simple request (no CORS preflight).
  const r=await fetch("https://scanner.tradingview.com/america/scan",{method:"POST",cache:"no-store",signal:AbortSignal.timeout(5000),
    body:JSON.stringify({symbols:{tickers:["AMEX:SPY"]},columns:["close","premarket_close","postmarket_close"]})});
  if(!r.ok)throw Error("TradingView "+r.status);
  const [close,pre,post]=(await r.json())?.data?.[0]?.d||[];
  // The price is from 15 minutes ago, so its session is the one 15 minutes ago.
  const state=usSession(Date.now()-SPY_DELAY*1000);
  const price=state==="pre"&&pre>0?pre:state!=="regular"&&state!=="pre"&&post>0?post:close;
  if(!(price>0))throw Error("SPY price missing");
  return {price,state,delayed:true};
}

// Which rows can move every second in this build.
export const liveKind=r=>r.kind==="coin"||(!STATIC&&(r.kind==="stock"||r.kind==="etf"));

// Calls onTick(changedIds) once a second while new trades arrive.
export function startLive(state,onTick){
  connectCoins(state.rows.filter(r=>r.kind==="coin").map(r=>r.id));
  if(!STATIC){pollStocks();setInterval(pollStocks,1000)}
  const seen=new Map();
  setInterval(()=>{
    const changed=[];
    for(const r of state.rows){
      const q=quotes.get(r.id);
      if(!q)continue;
      // Rows replaced by a refresh need the latest trade again even if it is not new.
      if(seen.get(r.id)===q&&r.live===q)continue;
      apply(r,q);seen.set(r.id,q);changed.push(r.id);
    }
    onTick(changed);
  },1000);
}
