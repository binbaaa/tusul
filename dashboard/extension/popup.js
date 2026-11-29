const el=id=>document.getElementById(id);
let current;
async function call(kind,extra={}){
 const result=await chrome.runtime.sendMessage({kind,id:current.id,...extra});
 if(!result?.ok)throw Error(result?.error||"Өргөтгөлтэй дахин холбогдоно уу.");
 return result;
}
function action(id,fn){el(id).onclick=async()=>{
 el(id).disabled=true;
 try{await fn()}catch(e){el("status").textContent=e.message}
 finally{el(id).disabled=false}
}}
async function init(){
 [current]=await chrome.tabs.query({active:true,currentWindow:true});
 const {source,session}=await chrome.storage.session.get(["source","session"]);
 const spy=TalbarTools.isSpy(current.url,current.title);
 if(spy){
   el("lead").textContent="Энэ SPY табын баруун дээд талд таамаг харагдана.";
   el("controls").hidden=!source;el("stop").hidden=!(session?.id===current.id && session.end>Date.now());
   el("status").textContent=source?"Холбосон тооцооны огноо: "+source.forecast.asOf:"Эхлээд Талбар dashboard-аа нээж «Таамаг холбох»-ыг дарна уу.";
 }else if(/Talbar|Талбар/i.test(current.title||"") && /^https?:/.test(current.url||"")){
   el("lead").textContent="Самбарын SPY-ийн гурван магадлалыг энэ браузерын сешнд холбоно.";
   el("link").hidden=false;
 }else{
   el("lead").textContent="Талбарын самбар, эсвэл Yahoo Finance / TradingView-ийн SPY графиктай таб дээр өргөтгөлийг нээнэ үү.";
 }
}
action("link",async()=>{const r=await call("bind-source");el("status").textContent="Холбогдлоо · "+r.asOf+". Одоо SPY-ийн графиктай таб дээр өргөтгөлөө нээгээрэй."});
action("start",async()=>{await call("begin",{minutes:Number(el("duration").value)});window.close()});
action("stop",async()=>{await call("stop");window.close()});
init().catch(()=>{el("status").textContent="Энэ табад хандах боломжгүй байна."});

