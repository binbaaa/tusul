importScripts("shared.js");
const store=chrome.storage.session,prefs=chrome.storage.local;
const alarmName="talbar-expiry";
const UNTIL_CLOSED=12*60;   // "until the tab is closed": 12 hours at most
// "enabled" is switched on the dashboard («Идэвхжүүлэх», see bridge.js); until then nothing is shown.
const settings=async()=>{const {enabled=false,auto=true,minutes=0}=await prefs.get(["enabled","auto","minutes"]);return {enabled,auto,minutes:TalbarTools.DURATIONS.includes(minutes)?minutes:0}};
const OFF="Өргөтгөл идэвхгүй байна. Талбар самбарын «Сонгосон таб дээр харуулах»-ын доорх «Идэвхжүүлэх»-ийг асаана уу.";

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
 if(!(await settings()).enabled)throw Error(OFF);
 if(!TalbarTools.isSpy(tab.url,tab.title))throw Error("Yahoo Finance эсвэл TradingView-ийн SPY графикийг сонгоно уу.");
 const data=await resolveSource();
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
   if(m.kind==="update"&&session.end>Date.now())return {ok:true,...await resolveSource()};
   if(session.end<=Date.now())await stop(session,true);
   return {ok:false};
 }
 if(sender.url!==chrome.runtime.getURL("popup.html"))return {ok:false};
 const tab=await selected(m.id);
 if(m.kind==="peek"){
   const data=await resolveSource();
   return {ok:true,...data,enabled:(await settings()).enabled,showing:session?.id===tab.id&&await showing(session)};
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
 serial(()=>act(msg,sender)).then(send,err=>send({ok:false,error:err.message}));return true;
});
// Shows the forecast by itself when a SPY chart opens (Yahoo Finance or TradingView).
chrome.tabs.onUpdated.addListener((id,info,tab)=>{
 if(info.status!=="complete"&&!info.title&&!info.url)return;
 serial(async()=>{
   const {enabled,auto,minutes}=await settings();
   if(!enabled)return;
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
// Switching off removes the display at once; switching on shows it on a SPY chart already in front.
chrome.storage.onChanged.addListener((changes,area)=>{
 if(area!=="local"||!("enabled" in changes))return;
 serial(async()=>{
   const {session}=await store.get("session");
   if(!changes.enabled.newValue){if(session)await stop(session);return}
   await store.remove("dismissed");
   const {auto,minutes}=await settings();
   if(!auto)return;
   const tab=(await chrome.tabs.query({active:true})).find(t=>TalbarTools.isSpy(t.url,t.title));
   if(tab)await begin(tab,minutes).catch(()=>{});
 });
});
