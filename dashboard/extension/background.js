importScripts("shared.js");
const store=chrome.storage.session,prefs=chrome.storage.local;
const alarmName="talbar-expiry";
const UNTIL_CLOSED=12*60;   // "until the tab is closed": 12 hours at most
// Works as soon as it is installed: nothing to switch on or link first.
const settings=async()=>{const {auto=true,minutes=0}=await prefs.get(["auto","minutes"]);return {auto,minutes:TalbarTools.DURATIONS.includes(minutes)?minutes:0}};

/* ---------- SPY prices for the «Одоо» forecast on the chart ---------- */
// Yahoo's chart API gives the live price (the newest 1-minute bar moves with each trade) and the history
// the model trains on, the same source the dashboard uses on a computer. If Yahoo does not answer, history
// comes from the published dashboard and the price from TradingView (15 minutes late).
const YAHOO="https://query1.finance.yahoo.com/v8/finance/chart/SPY?";
const HISTORY={
 "1m":{ttl:120000,query:()=>{const now=Math.floor(Date.now()/1000);return "interval=1m&includePrePost=true&period1="+(now-7*86400)+"&period2="+now}},
 "5m":{ttl:300000,query:()=>"interval=5m&range=60d&includePrePost=true"},
 "1h":{ttl:900000,query:()=>"interval=60m&range=730d"}
};
const kept=new Map();
async function yahoo(query){
 const r=await fetch(YAHOO+query,{cache:"no-store",signal:AbortSignal.timeout(15000)});
 if(!r.ok)throw Error("Yahoo "+r.status);
 const p=(await r.json())?.chart?.result?.[0];
 if(p?.meta?.symbol!=="SPY")throw Error("SPY missing");
 return p;
}
function closes(p){
 const t=p.timestamp||[],c=p.indicators?.quote?.[0]?.close||[],out=[];
 for(let i=0;i<t.length;i++)if(Number.isFinite(c[i])&&c[i]>0)out.push([t[i],Number(c[i].toFixed(4))]);
 return out;
}
function sessionOf(period,ms=Date.now()){
 const sec=ms/1000;
 for(const name of ["pre","regular","post"]){const p=period?.[name];if(p&&sec>=p.start&&sec<p.end)return name}
 return "closed";
}
// US session by the New York clock, for TradingView's price, which has no session data.
const NY=new Intl.DateTimeFormat("en-US",{timeZone:"America/New_York",weekday:"short",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
function usSession(ms){
 const p=Object.fromEntries(NY.formatToParts(new Date(ms)).map(x=>[x.type,x.value]));
 if(p.weekday==="Sat"||p.weekday==="Sun")return "closed";
 const m=Number(p.hour)*60+Number(p.minute);
 return m>=240&&m<570?"pre":m>=570&&m<960?"regular":m>=960&&m<1200?"post":"closed";
}
async function spyHistory(res){
 const plan=HISTORY[res];
 if(!plan)throw Error("Unknown resolution");
 const hit=kept.get(res);
 if(hit&&Date.now()-hit.at<plan.ttl)return hit.data;
 let data;
 try{const bars=closes(await yahoo(plan.query()));if(bars.length<50)throw Error("few");data={bars,from:"Yahoo Finance"}}
 catch{
   const r=await fetch(TalbarTools.SITE+"api/quick/bars-"+res+".json",{cache:"no-store",signal:AbortSignal.timeout(15000)});
   const bars=r.ok?(await r.json())?.bars:null;
   if(!Array.isArray(bars)||bars.length<50)throw Error("SPY-ийн түүхэн ханш олдсонгүй.");
   data={bars,from:"Талбар самбар"};
 }
 kept.set(res,{at:Date.now(),data});
 return data;
}
async function tradingView(){
 const r=await fetch("https://scanner.tradingview.com/america/scan",{method:"POST",cache:"no-store",signal:AbortSignal.timeout(8000),
   body:JSON.stringify({symbols:{tickers:["AMEX:SPY"]},columns:["close","premarket_close","postmarket_close"]})});
 if(!r.ok)throw Error("TradingView "+r.status);
 const [close,pre,post]=(await r.json())?.data?.[0]?.d||[];
 const state=usSession(Date.now()-900000);
 const price=state==="pre"&&pre>0?pre:state!=="regular"&&state!=="pre"&&post>0?post:close;
 if(!(price>0))throw Error("SPY price missing");
 return {price,state,source:"tv",delayed:true};
}
// A run keeps the source it started with, so a live price is never compared with a 15-minute-old one.
async function spyQuote(source){
 if(source!=="tv"){
   try{
     const p=await yahoo("interval=1m&range=1d&includePrePost=true"),bars=closes(p);
     if(!bars.length)throw Error("No live price");
     const [t,price]=bars.at(-1);
     return {price,time:t*1000,state:sessionOf(p.meta.currentTradingPeriod),source:"yahoo",delayed:false};
   }catch(err){if(source==="yahoo")throw err}
 }
 return tradingView();
}
async function prices(m,sender){
 const {session}=await store.get("session");
 if(sender.id!==chrome.runtime.id||!sender.tab||sender.tab.id!==session?.id||m.token!==session.token)return {ok:false};
 if(m.kind==="spy-quote")return {ok:true,...await spyQuote(m.source)};
 return {ok:true,...await spyHistory(m.res)};
}

async function selected(id){
 const [tab]=await chrome.tabs.query({active:true,lastFocusedWindow:true});
 if(!tab||tab.id!==id)throw Error("Ажиглах табаа сонгоод дахин нээнэ үү.");
 return tab;
}
// A Талбар dashboard tab the visitor linked (for example the one running on this computer).
async function readSource(id,origin){
 const [out]=await chrome.scripting.executeScript({target:{tabId:id},func:expected=>{
   if(location.origin!==expected||!/^\/(?:[^/]+\/)?(?:analysis\/?)?$/.test(location.pathname))return null;
   const el=document.getElementById("talbar-forecast");
   if(!el||el.type!=="application/json")return null;
   try{return JSON.parse(el.textContent)}catch{return null}
 },args:[origin]});
 const forecast=TalbarTools.clean(out?.result);
 if(!forecast)throw Error("SPY-ийн таамагтай Талбар самбарыг нээнэ үү.");
 return forecast;
}
// The forecast the published dashboard shows: nothing to open or link first.
async function published(){
 const r=await fetch(TalbarTools.FEED,{cache:"no-store",signal:AbortSignal.timeout(12000)});
 if(!r.ok)throw Error("HTTP "+r.status);
 const forecast=TalbarTools.clean((await r.json())?.forecast);
 if(!forecast)throw Error("forecast");
 await store.set({published:forecast});
 return forecast;
}
async function resolveSource(){
 const {source,published:saved}=await store.get(["source","published"]);
 if(source){
   try{
     const fresh=await readSource(source.id,source.origin);
     await store.set({source:{...source,forecast:fresh}});
     return {forecast:fresh,cached:false,from:"tab"};
   }catch{}
 }
 try{return {forecast:await published(),cached:false,from:"web"}}catch{}
 const old=source?.forecast||saved;
 if(old)return {forecast:old,cached:true,from:"saved"};
 throw Error("Таамгийг уншиж чадсангүй. Интернэт холболтоо шалгана уу.");
}
// Tabs where the visitor closed the display (or its time ran out): it stays closed there until
// the tab leaves SPY or the visitor starts it again from the toolbar button.
async function dismiss(id,on){
 const {dismissed={}}=await store.get("dismissed");
 if(on)dismissed[id]=true;else delete dismissed[id];
 await store.set({dismissed});
}
async function stop(session,byUser=false){
 if(!session)return;
 await chrome.tabs.sendMessage(session.id,{kind:"overlay-stop",token:session.token}).catch(()=>{});
 const {session:now}=await store.get("session");
 if(now?.token===session.token){await store.remove("session");await chrome.alarms.clear(alarmName)}
 if(byUser)await dismiss(session.id,true);
}
async function showing(session){
 if(!session||session.end<=Date.now())return false;
 const r=await chrome.tabs.sendMessage(session.id,{kind:"overlay-ping",token:session.token}).catch(()=>null);
 return r?.ok===true;
}
async function begin(tab,minutes){
 if(!TalbarTools.isSpy(tab.url,tab.title))throw Error("Yahoo Finance эсвэл TradingView-ийн SPY графикийг сонгоно уу.");
 const data=await resolveSource();
 const {session}=await store.get("session");
 if(session)await stop(session);
 await dismiss(tab.id,false);
 const next={id:tab.id,end:Date.now()+(minutes||UNTIL_CLOSED)*60000,token:crypto.randomUUID()};
 await store.set({session:next});
 try{
   await chrome.scripting.executeScript({target:{tabId:tab.id},files:["shared.js","model.js","overlay.js"]});
   const ack=await chrome.tabs.sendMessage(tab.id,{kind:"overlay-start",...next,...data});
   if(!ack?.ok)throw Error("Табын хөрөнгө солигдсон байна.");
   await chrome.alarms.create(alarmName,{when:next.end});
 }catch(err){await stop(next);throw err}
 return data;
}
async function act(m,sender){
 const {session}=await store.get("session");
 if(sender.tab){
   if(sender.id!==chrome.runtime.id||sender.tab.id!==session?.id||m.token!==session.token)return {ok:false};
   if(m.kind==="ended"){await stop(session,m.byUser===true);return {ok:true}}
   if(m.kind==="update"&&session.end>Date.now())return {ok:true,...await resolveSource()};
   if(session.end<=Date.now())await stop(session,true);
   return {ok:false};
 }
 if(sender.url!==chrome.runtime.getURL("popup.html"))return {ok:false};
 const tab=await selected(m.id);
 if(m.kind==="peek"){
   const data=await resolveSource();
   return {ok:true,...data,showing:session?.id===tab.id&&await showing(session)};
 }
 if(m.kind==="open-dashboard"){await chrome.tabs.create({url:TalbarTools.DASHBOARD});return {ok:true}}
 if(m.kind==="bind-source"){
   const origin=new URL(tab.url).origin;
   const forecast=await readSource(tab.id,origin);
   await store.set({source:{id:tab.id,origin,forecast}});
   return {ok:true,asOf:forecast.asOf};
 }
 if(m.kind==="open-chart"){
   const opened=await chrome.tabs.create({url:TalbarTools.CHART});
   await store.set({opened:opened.id});
   return {ok:true};
 }
 if(m.kind==="stop"){if(session?.id===tab.id)await stop(session,true);return {ok:true}}
 if(m.kind!=="begin"||!TalbarTools.DURATIONS.includes(m.minutes))throw Error("Хугацаагаа сонгоно уу.");
 await begin(tab,m.minutes);
 return {ok:true};
}
let queue=Promise.resolve();
function serial(fn){const work=queue.then(fn,fn);queue=work.catch(()=>{});return work}
chrome.runtime.onMessage.addListener((msg,sender,send)=>{
 // Price requests skip the queue: a slow history download must not hold up the toolbar button.
 const work=msg?.kind==="spy-quote"||msg?.kind==="spy-bars"?prices(msg,sender):serial(()=>act(msg,sender));
 work.then(send,err=>send({ok:false,error:err.message}));return true;
});
// Shows the forecast by itself when a SPY chart opens (Yahoo Finance or TradingView).
chrome.tabs.onUpdated.addListener((id,info,tab)=>{
 if(info.status!=="complete"&&!info.title&&!info.url)return;
 serial(async()=>{
   const {auto,minutes}=await settings();
   const {session,dismissed={},opened}=await store.get(["session","dismissed","opened"]);
   if(!TalbarTools.isSpy(tab.url,tab.title)){if(dismissed[id])await dismiss(id,false);return}
   // A page still loading would drop the display: wait for "complete" (single-page sites change the title later).
   if(info.status!=="complete"&&!info.title)return;
   if(dismissed[id]||!(auto||opened===id))return;
   if(session?.id===id&&await showing(session))return;
   if(opened===id&&info.status==="complete")await store.remove("opened");
   await begin(tab,minutes).catch(()=>{});
 });
});
chrome.alarms.onAlarm.addListener(a=>{if(a.name===alarmName)serial(async()=>{const {session}=await store.get("session");if(session&&session.end<=Date.now())await stop(session,true)})});
chrome.tabs.onRemoved.addListener(id=>serial(async()=>{const {session}=await store.get("session");if(session?.id===id)await stop(session);await dismiss(id,false)}));
// Right after installing, a SPY chart that is already open shows the forecast without a reload.
chrome.runtime.onInstalled.addListener(()=>serial(async()=>{
 await prefs.remove("enabled");
 const {auto,minutes}=await settings();
 if(!auto)return;
 const tab=(await chrome.tabs.query({active:true})).find(t=>TalbarTools.isSpy(t.url,t.title));
 if(tab)await begin(tab,minutes).catch(()=>{});
}));
