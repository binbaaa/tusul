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
 if(from==="tab")el("asof").textContent+=" · холбосон самбар";
}
async function show(minutes){
 const r=await call("begin",{minutes});
 el("stop").hidden=false;
 el("status").textContent="Таамаг графикийн баруун дээд буланд гарлаа.";
 return r;
}
// «Одоо» settings: the box on the chart reads them and starts or stops by itself.
function typed(){
 const n=Number(el("n").value),unit=Number(el("unit").value),s=n*unit;
 if(!Number.isInteger(n)||n<1)throw Error("Бүхэл тоо оруулна уу.");
 if(s<5||s>3600)throw Error("5 секундээс 60 минутын хооронд оруулна уу.");
 if(s>=60&&s%60)throw Error("1 минутаас урт хугацааг бүхэл минутаар оруулна уу.");
 return s;
}
function paintLive(on,step){
 el("n").value=String(step>=60?step/60:step);el("unit").value=step>=60?"60":"1";
 el("live").textContent=on?"Хугацааг солих":"Таамаглаж эхлүүлэх";el("live-stop").hidden=!on;
}
async function init(){
 [current]=await chrome.tabs.query({active:true,currentWindow:true});
 const {auto=true,minutes=0,liveOn=false,liveStep=5}=await chrome.storage.local.get(["auto","minutes","liveOn","liveStep"]);
 paintLive(liveOn,liveStep);
 el("auto").checked=auto;el("duration").value=String(TalbarTools.DURATIONS.includes(minutes)?minutes:0);
 el("auto").onchange=()=>chrome.storage.local.set({auto:el("auto").checked});
 const spy=TalbarTools.isSpy(current.url,current.title);
 const dashboard=!spy&&/Talbar|Талбар/i.test(current.title||"")&&/^https?:/.test(current.url||"");
 let peek=null;
 try{peek=await call("peek");paint(peek.forecast,peek.cached,peek.from)}
 catch(e){el("status").textContent=e.message}
 if(spy){
   el("lead").textContent="Энэ SPY график дээр таамгийг баруун дээд буланд харуулна.";
   el("controls").hidden=false;
   // Opening the button on a SPY chart is enough: the forecast appears at once.
   if(peek?.showing){el("stop").hidden=false;el("status").textContent="Энэ график дээр харуулж байна."}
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
 await chrome.storage.local.set({liveStep:step,liveOn:true});paintLive(true,step);
 if(!TalbarTools.isSpy(current?.url,current?.title)){el("status").textContent="Хадгаллаа. SPY график нээхэд таамаг баруун дээд буланд тасралтгүй тооцогдоно.";return}
 const peek=await call("peek");
 if(!peek.showing)await show(Number(el("duration").value));
 el("status").textContent=`Дараагийн ${step<60?step+" секундэд":step/60+" минутад"} өсөх магадлалыг графикийн буланд тооцож байна.`;
});
action("live-stop",async()=>{await chrome.storage.local.set({liveOn:false});const {liveStep=5}=await chrome.storage.local.get("liveStep");paintLive(false,liveStep);el("status").textContent="Хугацааны таамгийг зогсоолоо."});
action("stop",async()=>{await call("stop");window.close()});
action("open",async()=>{await call("open-chart");window.close()});
action("dash",async()=>{await call("open-dashboard");window.close()});
action("link",async()=>{const r=await call("bind-source");el("status").textContent="Холбогдлоо · "+r.asOf+". Одоо SPY графикаа нээгээрэй."});
init().catch(()=>{el("lead").textContent="";el("status").textContent="Энэ табад хандах боломжгүй байна."});
