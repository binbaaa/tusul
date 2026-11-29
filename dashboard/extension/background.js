importScripts("shared.js");
const store=chrome.storage.session;
const alarmName="talbar-expiry";
async function selected(id){
 const [tab]=await chrome.tabs.query({active:true,lastFocusedWindow:true});
 if(!tab||tab.id!==id)throw Error("Ажиглах табаа сонгоод дахин нээнэ үү.");
 return tab;
}
async function readSource(id,origin){
 const [out]=await chrome.scripting.executeScript({target:{tabId:id},func:expected=>{
   if(location.origin!==expected||!["/","/analysis","/analysis/"].includes(location.pathname))return null;
   const el=document.getElementById("talbar-forecast");
   if(!el||el.type!=="application/json")return null;
   try{return JSON.parse(el.textContent)}catch{return null}
 },args:[origin]});
 const forecast=TalbarTools.clean(out?.result);
 if(!forecast)throw Error("SPY-ийн таамагтай Талбар самбарыг нээнэ үү.");
 return forecast;
}
async function resolveSource(){
 const {source}=await store.get("source");
 if(!source)throw Error("Самбараа эхлээд холбоно уу.");
 try{
   const fresh=await readSource(source.id,source.origin);
   await store.set({source:{...source,forecast:fresh}});
   return {forecast:fresh,cached:false};
 }catch{return {forecast:source.forecast,cached:true}}
}
async function stop(session){
 if(!session)return;
 await chrome.tabs.sendMessage(session.id,{kind:"overlay-stop",token:session.token}).catch(()=>{});
 await store.remove("session");
 await chrome.alarms.clear(alarmName);
}
async function act(m,sender){
 const {session}=await store.get("session");
 if(sender.tab){
   if(sender.id!==chrome.runtime.id||sender.tab.id!==session?.id||m.token!==session.token)return {ok:false};
   if(m.kind==="ended"){await stop(session);return {ok:true}}
   if(m.kind==="update"&&session.end>Date.now())return {ok:true,...await resolveSource()};
   if(session.end<=Date.now())await stop(session);
   return {ok:false};
 }
 if(sender.url!==chrome.runtime.getURL("popup.html"))return {ok:false};
 const tab=await selected(m.id);
 if(m.kind==="bind-source"){
   const origin=new URL(tab.url).origin;
   const forecast=await readSource(tab.id,origin);
   await store.set({source:{id:tab.id,origin,forecast}});
   return {ok:true,asOf:forecast.asOf};
 }
 if(m.kind==="stop"){if(session?.id===tab.id)await stop(session);return {ok:true}}
 if(m.kind!=="begin"||![5,15,30].includes(m.minutes)||!TalbarTools.isSpy(tab.url,tab.title))throw Error("Yahoo Finance эсвэл TradingView-ийн SPY графикийг сонгоно уу.");
 const data=await resolveSource();
 if(session)await stop(session);
 const next={id:tab.id,end:Date.now()+m.minutes*60000,token:crypto.randomUUID()};
 await store.set({session:next});
 try{
   await chrome.scripting.executeScript({target:{tabId:tab.id},files:["shared.js","overlay.js"]});
   const ack=await chrome.tabs.sendMessage(tab.id,{kind:"overlay-start",...next,...data});
   if(!ack?.ok)throw Error("Табын хөрөнгө солигдсон байна.");
   await chrome.alarms.create(alarmName,{when:next.end});
 }catch(err){await stop(next);throw err}
 return {ok:true};
}
let queue=Promise.resolve();
function serial(fn){const work=queue.then(fn,fn);queue=work.catch(()=>{});return work}
chrome.runtime.onMessage.addListener((msg,sender,send)=>{
 serial(()=>act(msg,sender)).then(send,err=>send({ok:false,error:err.message}));return true;
});
chrome.alarms.onAlarm.addListener(a=>{if(a.name===alarmName)serial(async()=>{const {session}=await store.get("session");if(session&&session.end<=Date.now())await stop(session)})});
chrome.tabs.onRemoved.addListener(id=>serial(async()=>{const {session}=await store.get("session");if(session?.id===id)await stop(session)}));

