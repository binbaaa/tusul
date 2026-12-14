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
function paint(f,cached,from){
 if(!f)return;
 el("card").hidden=false;
 el("asof").textContent=(cached?"Хадгалсан · ":"Хаалт · ")+f.asOf;
 el("models").replaceChildren(...f.models.map(m=>{
   const row=document.createElement("div"),name=document.createElement("b"),v=document.createElement("span");
   row.className="row";name.textContent=m.name;
   v.textContent=(m.up*100).toFixed(1)+"% / "+((1-m.up)*100).toFixed(1)+"%";
   row.append(name,v);return row;
 }));
 if(f.baseline!==null){
   const row=document.createElement("div"),name=document.createElement("b"),v=document.createElement("span");
   row.className="row base";name.textContent="Жишиг · түүхэн давтамж";v.textContent=(f.baseline*100).toFixed(1)+"%";
   row.append(name,v);el("models").append(row);
   if(!f.beats)el("models").append(Object.assign(document.createElement("p"),{className:"warn",textContent:"Шалгалтад загварууд жишгээс илүү таамаглаж чадаагүй. Арилжааны дохио биш."}));
 }
 if(from==="tab")el("asof").textContent+=" · холбосон самбар";
}
async function show(minutes){
 const r=await call("begin",{minutes});
 el("status").textContent="Таамаг графикийн баруун дээд буланд гарлаа. Самбарын «Одоо» хамт асна.";
 return r;
}
// «Одоо» settings: the box on the chart reads them and starts or stops by itself.
const hms=s=>[Math.floor(s/3600),Math.floor(s%3600/60),s%60];
const words=s=>hms(s).map((v,i)=>v?v+" "+["цаг","минут","секунд"][i]:"").filter(Boolean).join(" ");
function typed(){
 const v=["h","m","s"].map(id=>el(id).value===""?0:Number(el(id).value));
 if(v.some(x=>!Number.isInteger(x)||x<0))throw Error("Цаг, минут, секундэд 0 буюу эерэг бүхэл тоо бичнэ.");
 if(v[1]>59||v[2]>59)throw Error("Минут, секунд 0–59 хооронд байна.");
 const s=v[0]*3600+v[1]*60+v[2];
 if(s<5||s>86400)throw Error("5 секундээс 24 цагийн хооронд оруулна уу.");
 return s;
}
function paintLive(on,step){
 const [h,m,s]=hms(step);el("h").value=h;el("m").value=m;el("s").value=s;
 el("live").textContent=on?"Хугацааг солих":"Таамаглаж эхлүүлэх";el("live-stop").hidden=!on;
}
async function init(){
 [current]=await chrome.tabs.query({active:true,currentWindow:true});
 const {auto=true,minutes=0,liveStep=5}=await chrome.storage.local.get(["auto","minutes","liveStep"]);
 paintLive(false,liveStep);
 el("auto").checked=auto;el("duration").value=String(TalbarTools.DURATIONS.includes(minutes)?minutes:0);
 el("auto").onchange=()=>chrome.storage.local.set({auto:el("auto").checked});
 const spy=TalbarTools.isSpy(current.url,current.title);
 const dashboard=!spy&&/Talbar|Талбар/i.test(current.title||"")&&/^https?:/.test(current.url||"");
 let peek=null;
 try{peek=await call("peek");paint(peek.forecast,peek.cached,peek.from);paintLive(peek.live,liveStep)}
 catch(e){el("status").textContent=e.message}
 if(spy){
   el("lead").textContent="Энэ SPY график дээр таамгийг баруун дээд буланд харуулна.";
   el("controls").hidden=false;
   // Opening the button on a SPY chart is enough: the forecast appears at once.
   if(peek?.showing)el("status").textContent="Энэ график дээр харуулж байна.";
   else if(peek)await show(Number(el("duration").value)).catch(e=>{el("status").textContent=e.message});
 }else if(dashboard){
   el("lead").textContent="Энэ бол Талбарын самбар. Өргөтгөл нийтэлсэн самбарын таамгийг шууд уншдаг. Компьютер дээрээ ажиллуулж буй самбарынхаа таамгийг ашиглах бол доорх товчийг дарна уу.";
   el("link").hidden=false;el("open").hidden=false;
 }else{
   el("lead").textContent="Yahoo Finance эсвэл TradingView-ийн SPY графикийг нээхэд таамаг шууд гарч ирнэ.";
   el("open").hidden=false;el("dash").hidden=false;
 }
}
el("duration").onchange=async()=>{
 const minutes=Number(el("duration").value);
 await chrome.storage.local.set({minutes});
 if(TalbarTools.isSpy(current?.url,current?.title))await show(minutes).catch(e=>{el("status").textContent=e.message});
};
action("start",async()=>{await show(Number(el("duration").value))});
action("live",async()=>{
 const step=typed();
 await chrome.storage.local.set({liveStep:step});paintLive(true,step);
 el("status").textContent="Талбар самбартай холбогдож байна…";
 await call("live-cmd",{action:"start",step});
 el("status").textContent=`Асаалаа: Талбар самбар ${words(step)} тутамд тооцож, үр дүн SPY графикийн буланд гарна.`;
});
action("live-stop",async()=>{await call("stop");const {liveStep=5}=await chrome.storage.local.get("liveStep");paintLive(false,liveStep);el("status").textContent="Өргөтгөл болон самбарын «Одоо»-г унтраалаа."});
action("stop",async()=>{await call("stop");window.close()});
action("open",async()=>{await call("open-chart");window.close()});
action("dash",async()=>{await call("open-dashboard");window.close()});
action("link",async()=>{const r=await call("bind-source");el("status").textContent="Холбогдлоо · "+r.asOf+". Одоо SPY графикаа нээгээрэй."});
init().catch(()=>{el("lead").textContent="";el("status").textContent="Энэ табад хандах боломжгүй байна."});
