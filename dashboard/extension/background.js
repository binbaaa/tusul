importScripts("shared.js");
const store=chrome.storage.session,prefs=chrome.storage.local;
const alarmName="talbar-expiry";
const UNTIL_CLOSED=12*60;   // "until the tab is closed": 12 hours at most
// Works as soon as it is installed: nothing to switch on or link first.
const settings=async()=>{const {auto=true,minutes=0}=await prefs.get(["auto","minutes"]);return {auto,minutes:TalbarTools.DURATIONS.includes(minutes)?minutes:0}};

/* ---------- The dashboard's «Одоо» run, shown on the SPY chart ----------
   bridge.js runs on dashboard pages. The dashboard computes; the extension shows the run on the chart,
   relays start/stop, wakes a due step while the dashboard tab is hidden (browsers slow down hidden tabs'
   timers) and gives the published dashboard Yahoo's live price instead of TradingView's 15-minute-old one. */
const DASH_ORIGINS=["https://binbaaa.github.io","http://127.0.0.1:8080","http://localhost:8080"];
const isDash=url=>{try{return DASH_ORIGINS.includes(new URL(url).origin)}catch{return false}};
const waiting=new Map();
async function yahooQuote(){
 const r=await fetch("https://query1.finance.yahoo.com/v8/finance/chart/SPY?interval=1m&range=1d&includePrePost=true",{cache:"no-store",signal:AbortSignal.timeout(8000)});
 if(!r.ok)throw Error("Yahoo "+r.status);
 const p=(await r.json())?.chart?.result?.[0];
 if(p?.meta?.symbol!=="SPY")throw Error("SPY missing");
 const t=p.timestamp||[],c=p.indicators?.quote?.[0]?.close||[];
 // The newest 1-minute bar moves with each trade.
 for(let i=t.length-1;i>=0;i--)if(Number.isFinite(c[i])&&c[i]>0){
   const sec=Date.now()/1000,period=p.meta.currentTradingPeriod;
   const state=["pre","regular","post"].find(n=>period?.[n]&&sec>=period[n].start&&sec<period[n].end)||"closed";
   return {price:Number(c[i].toFixed(4)),time:t[i]*1000,state};
 }
 throw Error("No live price");
}
async function toOverlay(m){
 const {session}=await store.get("session");
 if(session)await chrome.tabs.sendMessage(session.id,{...m,token:session.token}).catch(()=>{});
}
// A message to the dashboard's page script; false when that tab is gone or no longer a dashboard.
const toDash=(id,m)=>chrome.tabs.sendMessage(id,m).then(r=>r?.ok===true,()=>false);
// Sends to the dashboard tab that last spoke (bridge.js says hello on every dashboard page), then to any other
// open dashboard tab, and for "start" opens the published dashboard in a background tab.
async function toDashboard(m,open){
 const {dash}=await store.get("dash");
 if(dash?.id&&await toDash(dash.id,m))return true;
 for(const t of await chrome.tabs.query({url:DASH_ORIGINS.map(o=>o+"/*")}))if(t.id!==dash?.id&&await toDash(t.id,m)){await store.set({dash:{id:t.id}});return true}
 if(!open)return false;
 const t=await chrome.tabs.create({url:TalbarTools.DASHBOARD+"#quick",active:false});
 await new Promise((resolve,reject)=>{waiting.set(t.id,resolve);setTimeout(()=>{if(waiting.delete(t.id))reject(Error("Талбар самбар нээгдсэнгүй."))},30000)});
 if(!await toDash(t.id,m))throw Error("Талбар самбартай холбогдож чадсангүй.");
 return true;
}
async function command(action,step){
 if(action==="start"&&!(Number.isInteger(step)&&step>=5&&step<=86400))throw Error("5 секундээс 24 цагийн хооронд оруулна уу.");
 await toDashboard({kind:"dash-cmd",action,step},action==="start");
 return {ok:true};
}
async function fromDashboard(m,sender){
 const id=sender.tab.id,origin=new URL(sender.url||sender.tab.url).origin;
 if(m.kind==="dash-quote")return {ok:true,...await yahooQuote()};
 if(m.kind==="dash-hello"){
   await store.set({dash:{id}});
   // Its three-model forecast is used too (it is the same one the dashboard shows).
   const {source}=await store.get("source");
   if(source?.id!==id)await store.set({source:{id,origin}});
   waiting.get(id)?.();waiting.delete(id);
   return {ok:true};
 }
 if(m.kind==="dash-live"){
   await store.set({dash:{id,snap:m.snap,step:m.step}});
   await toOverlay({kind:"live-snap",snap:m.snap});
   return {ok:true};
 }
 return {ok:false};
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
 data.snap=(await store.get("dash")).dash?.snap??null;
 const {session}=await store.get("session");
 if(session)await stop(session);
 await dismiss(tab.id,false);
 const next={id:tab.id,end:Date.now()+(minutes||UNTIL_CLOSED)*60000,token:crypto.randomUUID()};
 await store.set({session:next});
 try{
   await chrome.scripting.executeScript({target:{tabId:tab.id},files:["shared.js","overlay.js"]});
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
   if(m.kind==="live-cmd")return command(m.action,m.step);
   if(m.kind==="live-kick"){const {dash}=await store.get("dash");if(dash?.id)await toDash(dash.id,{kind:"dash-kick"});return {ok:true}}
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
 if(m.kind==="live-cmd")return command(m.action,m.step);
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
 // Dashboard messages skip the queue: a live-price request must not wait behind the toolbar button.
 const dash=sender.id===chrome.runtime.id&&sender.tab&&isDash(sender.url||sender.tab.url)&&String(msg?.kind).startsWith("dash-");
 const work=dash?fromDashboard(msg,sender):serial(()=>act(msg,sender));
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
chrome.tabs.onRemoved.addListener(id=>serial(async()=>{
 const {session,dash}=await store.get(["session","dash"]);
 if(session?.id===id)await stop(session);
 if(dash?.id===id){await store.remove("dash");await toOverlay({kind:"live-snap",snap:null,closed:true})}
 await dismiss(id,false);
}));
// Right after installing, a SPY chart that is already open shows the forecast without a reload.
chrome.runtime.onInstalled.addListener(()=>serial(async()=>{
 await prefs.remove("enabled");
 const {auto,minutes}=await settings();
 if(!auto)return;
 const tab=(await chrome.tabs.query({active:true})).find(t=>TalbarTools.isSpy(t.url,t.title));
 if(tab)await begin(tab,minutes).catch(()=>{});
}));
