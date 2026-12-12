// "Хэдий хугацааг таамаглах вэ?" panel.
// Одоо: on the live SPY price, forecast the next step, check it when the step ends, repeat until stopped.
// Түүхэн хугацаа: the same loop started at a year/month/day/hour/minute typed by hand, played over past prices.
import {icon,esc,num} from "./view.js";
import {api,STATIC} from "./site.js";
import {LOOK,featuresAt,prob,learn,fit,stepSigma,samples,seriesFor,RES,playStep,summarize} from "./quick-model.js";

const STEPS=[5,10,30,60,300,900,1800,3600,86400];
const LIVE_OK=s=>s<=3600, PAST_OK=s=>s>=60;
const SPEEDS=[[1000,"1 алхам / сек"],[200,"5 алхам / сек"],[50,"20 алхам / сек"],[0,"Бүгдийг шууд"]];
const AVAIL={60:"сүүлийн 30 хоног",300:"сүүлийн 60 хоног",900:"сүүлийн 60 хоног",1800:"сүүлийн 60 хоног",3600:"сүүлийн 2 жил",86400:"1993 оноос хойш"};
const MARKET={pre:"Арилжааны өмнөх цаг",regular:"Үндсэн арилжаа",post:"Арилжааны дараах цаг",closed:"Зах зээл хаалттай"};
const UB=8*3600; // Mongolia keeps UTC+8 all year.
const TABLE_ROWS=150, CHART_STEPS=300, INSTANT_MAX=60000;

const ago=new Date(Date.now()+UB*1000-7*86400000);
const q={
 mode:STATIC?"past":"live",liveStep:5,pastStep:300,
 past:{y:ago.getUTCFullYear(),mo:ago.getUTCMonth()+1,d:ago.getUTCDate(),h:22,mi:30,speed:200},
 runs:{live:null,past:null}
};
const bars={};
let timer=null,clock=null;

const span=s=>s<60?s+" сек":s<3600?s/60+" мин":s<86400?s/3600+" цаг":s/86400+" өдөр";
const stepName=s=>s===3600?"1 цаг (арилжааны)":s===86400?"1 өдөр (арилжааны)":span(s);
// Mongolian case endings for "N секунд/минут/цаг/өдөр": gen = -ийн (… дараа), dat = -д (… өсөх), acc = -ийг.
const FORMS={sec:["секундийн","секундэд","секундийг"],min:["минутын","минутад","минутыг"],hour:["цагийн","цагт","цагийг"],day:["өдрийн","өдөрт","өдрийг"]};
const spanAs=(s,form)=>{const [n,unit]=s<60?[s,"sec"]:s<3600?[s/60,"min"]:s<86400?[s/3600,"hour"]:[s/86400,"day"];return n+" "+FORMS[unit][["gen","dat","acc"].indexOf(form)]};
const pct=v=>v===null||v===undefined?"—":num(v*100,1)+"%";
const money=v=>Number.isFinite(v)?"$"+num(v,2):"—";
const change=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&a?(b/a-1)*100:null;
const signed=v=>v===null?"—":(v>0?"+":v<0?"−":"")+num(Math.abs(v),Math.abs(v)<0.01&&v!==0?4:2)+"%";
const tone=v=>v>0?"positive":v<0?"negative":"neutral";
const zones={};
const parts=(ms,zone)=>Object.fromEntries((zones[zone]??=new Intl.DateTimeFormat("en-GB",{timeZone:zone,year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"})).formatToParts(new Date(ms)).map(p=>[p.type,p.value]));
const stamp=(ms,{zone="Asia/Ulaanbaatar",date=true,time=true,sec=false}={})=>{const p=parts(ms,zone);return [date?`${p.year}.${p.month}.${p.day}`:"",time?`${p.hour}:${p.minute}${sec?":"+p.second:""}`:""].filter(Boolean).join(" ")};
// Daily steps are New York trading days; the rest are shown in Ulaanbaatar time.
const stepTime=(ms,step)=>step>=86400?stamp(ms,{zone:"America/New_York",time:false}):step<60?stamp(ms,{date:false,sec:true}):stamp(ms);
async function getJSON(url){
 const r=await fetch(url,{cache:"no-store",signal:AbortSignal.timeout(20000)});
 const d=await r.json().catch(()=>({}));
 if(!r.ok)throw Error(d.error||"Сервертэй холбогдож чадсангүй.");
 return d;
}
const fresh={"1m":120000,"5m":300000,"1h":900000,"1d":3600000};
async function loadBars(res){
 const hit=bars[res];
 if(hit&&Date.now()-hit.at<fresh[res])return hit.bars;
 const d=await getJSON(api("/api/quick/bars?res="+res));
 bars[res]={bars:d.bars,at:Date.now()};
 return d.bars;
}

/* ---------- shared view ---------- */
let plotted=null;
const WEEK=["Ням","Даваа","Мягмар","Лхагва","Пүрэв","Баасан","Бямба"];
const weekday=(ms,zone)=>{const p=parts(ms,zone);return WEEK[new Date(Date.UTC(+p.year,p.month-1,+p.day)).getUTCDay()]};
// Hover details for the point at fraction f (0–1) across the forecast plot.
function plotTip(f){
 if(!plotted)return null;
 const {recent,points,step}=plotted,n=points.length-1,i=Math.max(0,Math.min(n,Math.round(f*n)));
 const t=points[i][0],s=recent[i];
 const when=step>=86400?`${stamp(t,{zone:"America/New_York",time:false})} · ${weekday(t,"America/New_York")} (NY арилжааны өдөр)`:
   `${stamp(t,{sec:step<60})} · ${weekday(t,"Asia/Ulaanbaatar")} (УБ)`;
 const ny=step<86400?`<span class="tip-session">Нью-Йорк: ${stamp(t,{zone:"America/New_York",sec:step<60})}</span>`:"";
 if(!s)return `<b class="tip-date">${when}</b>${ny}<div class="tip-grid"><span>Сүүлийн алхмын үнэ</span><b>${money(points[i][1])}</b></div><small>Хамгийн сүүлийн ажиглалт</small>`;
 const real=s.y===undefined?"Хүлээж байна…":s.failed?"Ханш ирсэнгүй":money(s.next)+" ("+signed(change(s.price,s.next))+")";
 const verdict=s.hit===true?'<b class="q-ok">✓ Зөв</b>':s.hit===false?'<b class="q-bad">✗ Буруу</b>':'<span class="neutral">—</span>';
 return `<b class="tip-date">${when}</b>${ny}<div class="tip-grid"><span>Үнэ</span><b>${money(s.price)}</b><span>Өсөх магадлал</span><b>${pct(s.p)}</b><span>Таамаг</span><b>${s.p>=0.5?'<span class="positive">▲ Өснө</span>':'<span class="negative">▼ Буурна / хэвээр</span>'}</b><span>Дараагийн үнэ</span><b>${real}</b><span>Үр дүн</span>${verdict}</div><small>Алхмын төгсгөл: ${stepTime(s.end,step)}</small>`;
}
function plot(steps,step){
 const recent=steps.filter(s=>s.end).slice(-CHART_STEPS);
 if(recent.length<2){plotted=null;return `<div class="q-chart q-wait">${icon("activity",18)} График гарахад дор хаяж хоёр алхам хэрэгтэй.</div>`}
 const points=[...recent.map(s=>[s.t,s.price]),[recent.at(-1).end,recent.at(-1).next]];
 plotted={recent,points,step};
 const ps=points.map(p=>p[1]);
 let lo=Math.min(...ps),hi=Math.max(...ps);if(hi===lo){hi+=0.05;lo-=0.05}
 // Steps are spaced evenly (trading time), so nights and weekends do not stretch the chart.
 const n=points.length-1,X=i=>(i/n*1000).toFixed(2),Y=v=>(172-(v-lo)/(hi-lo)*164).toFixed(2);
 const line=points.map((p,i)=>(i?"L":"M")+X(i)+" "+Y(p[1])).join(" ");
 const up=ps.at(-1)>=ps[0]?"rise":"fall";
 const strip=recent.map((s,i)=>`<rect x="${X(i)}" y="0" width="${(1000/n+0.3).toFixed(2)}" height="10" class="${s.hit===true?"hit":s.hit===false?"miss":"flat"}"/>`).join("");
 const more=steps.length>CHART_STEPS?` · сүүлийн ${CHART_STEPS} алхам`:"";
 return `<div class="q-chart"><div class="q-y"><span>${money(hi)}</span><span>${money(lo)}</span></div><div class="q-plot"><i class="q-cursor" hidden></i>
 <svg class="q-line ${up}" viewBox="0 0 1000 180" preserveAspectRatio="none" aria-hidden="true"><path d="${line} L1000 180 L0 180 Z" fill="currentColor" opacity=".08"/><path d="${line}" fill="none" stroke="currentColor" stroke-width="1.6" vector-effect="non-scaling-stroke" stroke-linejoin="round"/></svg>
 <svg class="q-strip" viewBox="0 0 1000 10" preserveAspectRatio="none" aria-hidden="true">${strip}</svg>
 <div class="q-x"><span>${stepTime(points[0][0],step)}</span><span class="q-legend"><i class="hit"></i>Зөв <i class="miss"></i>Буруу <i class="flat"></i>Хэвээр${more}</span><span>${stepTime(points.at(-1)[0],step)}</span></div></div></div>`;
}
function stepTable(steps,step){
 const shown=steps.slice(-TABLE_ROWS).reverse();
 const body=shown.map(s=>{
   const real=s.y===undefined?'<span class="neutral">Хүлээж байна…</span>':s.failed?'<span class="neutral">Ханш ирсэнгүй</span>':s.y===null?'<span class="neutral">＝ Хэвээр</span>':s.y?`<span class="positive">▲ ${money(s.next)}</span>`:`<span class="negative">▼ ${money(s.next)}</span>`;
   const verdict=s.y===undefined?"…":s.hit===true?'<b class="q-ok">✓ Зөв</b>':s.hit===false?'<b class="q-bad">✗ Буруу</b>':'<span class="neutral">—</span>';
   return `<tr><td>${stepTime(s.t,step)}</td><td class="num">${money(s.price)}</td><td class="num">${pct(s.p)}</td><td>${s.p>=0.5?'<span class="positive">▲ Өснө</span>':'<span class="negative">▼ Буурна / хэвээр</span>'}</td><td>${real}</td><td>${verdict}</td></tr>`;
 }).join("");
 const more=steps.length>shown.length?`<p class="field-note q-more">Сүүлийн ${shown.length} алхам (нийт ${num(steps.length,0)}).</p>`:"";
 return `<div class="table-scroll q-table"><table><thead><tr><th>${step>=86400?"Арилжааны өдөр (NY)":"Цаг (УБ)"}</th><th>Үнэ</th><th>Өсөх магадлал</th><th>AI таамаг</th><th>Бодит үр дүн</th><th>Дүгнэлт</th></tr></thead><tbody>${body||'<tr><td colspan="6" class="q-none">Алхам хараахан алга.</td></tr>'}</tbody></table></div>${more}`;
}
function tiles(list){return `<div class="q-tiles">${list.map(([label,value,sub,cls=""])=>`<div class="${cls}"><span>${label}</span><strong>${value}</strong>${sub?`<small>${sub}</small>`:""}</div>`).join("")}</div>`}
function verdict(s){
 if(!s.judged)return "Чиглэлтэй алхам хараахан гараагүй.";
 const edge=(s.accuracy-0.5)*100;
 return `AI ${num(s.judged,0)} чиглэлтэй алхмын ${num(s.hits,0)}-д зөв (${pct(s.accuracy)}). Санамсаргүй таамаг (50%)-аас ${num(Math.abs(edge),1)} пунктээр ${edge>=0?"дээр":"доогуур"}.${s.judged<30?" Алхам цөөн тул энэ дүн санамсаргүй байж болно.":""}`;
}
function results(run,hero,status){
 const s=summarize(run.steps.filter(x=>x.y!==undefined)),c=change(s.start,s.end);
 return `${status}${run.note?`<p class="q-warn">${icon("info",14)} ${esc(run.note)}</p>`:""}
 <div class="q-live">${hero}</div>
 ${tiles([
  ["Алхам",num(s.count,0),`${stepName(run.step)} тутам`],
  ["AI зөв таамагласан",pct(s.accuracy),s.judged?`${num(s.hits,0)} / ${num(s.judged,0)} чиглэлтэй алхам`:"хүлээж байна","q-ai"],
  ["Өссөн / буурсан",`<span class="positive">▲ ${num(s.ups,0)}</span> <span class="negative">▼ ${num(s.downs,0)}</span>`,`хэвээр ${num(s.flats,0)}`],
  ["SPY энэ хугацаанд",`<span class="${tone(c)}">${signed(c)}</span>`,`${money(s.start)} → ${money(s.end)}`],
  ["Харьцуулах суурь",pct(s.baseline),"давамгай чиглэлийг үргэлж таасан бол"],
  ["Сургалтын өгөгдөл",num(run.trained,0),"эхлэхээс өмнөх алхам"]
 ])}
 <p class="q-verdict">${icon("cpu",16)} ${verdict(s)}</p>
 ${plot(run.steps,run.step)}
 ${stepTable(run.steps,run.step)}`;
}
function heroFor(p,label,sub){
 return `<div class="q-hero"><span>${label}</span><b class="${p>=0.5?"positive":"negative"}">${pct(p)}</b><div class="prob-track"><i style="width:${(p*100).toFixed(1)}%"></i></div><small>${sub}</small></div>`;
}

/* ---------- Одоо ---------- */
function liveControls(){
 const r=q.runs.live,on=r?.running;
 return `<div class="q-controls">${stepSelect(LIVE_OK,on)}
 ${on?`<button class="button q-stop" data-q="stop">${icon("pause",16)} Зогсоох</button>`:`<button class="primary q-go" data-q="live-start">${icon("bolt",16)} ${r?"Дахин эхлүүлэх":"Эхлүүлэх"}</button>`}</div>
 <p class="field-note"><b>Эхлүүлэх</b> дармагц одоогийн үнээс дараагийн ${spanAs(q.liveStep,"dat")} SPY өсөх эсвэл буурах магадлал шууд гарна. ${spanAs(q.liveStep,"gen")} дараа таамгаа бодит үнэтэй тулгаж, загвар үр дүнгээсээ суралцаад дараагийн ${spanAs(q.liveStep,"acc")} тооцно. <b>Зогсоох</b> дартал давтана.</p>`;
}
function liveOut(){
 const r=q.runs.live;
 if(!r)return `<div class="q-empty">${icon("bolt",28)}<p>Алхмаа сонгоод <b>Эхлүүлэх</b> дарна. Таамаг SPY-ийн шууд ханш дээр ажиллана.</p></div>`;
 const state=r.state?`<span class="q-state ${r.state}"><i></i>${MARKET[r.state]}</span>`:"";
 const trade=r.trade?`<span class="q-trade">Сүүлийн арилжаа ${stamp(r.trade,{sec:true})} УБ</span>`:"";
 const timers=r.running?`<span>${icon("clock",14)} Үр дүн гарах хүртэл <b id="q-next">—</b></span><span>Ажилласан <b id="q-ran">—</b></span>`:"";
 const warn=r.state==="closed"?`<p class="q-warn">${icon("info",14)} Зах зээл хаалттай тул үнэ хөдлөхгүй, ихэнх алхам «хэвээр» гарна. Үндсэн арилжаа УБ-ын цагаар 22:30–05:00 (зун 21:30–04:00).</p>`:
  r.state&&r.state!=="regular"?`<p class="q-warn">${icon("info",14)} ${MARKET[r.state]}: арилжаа цөөн тул богино алхамд үнэ өөрчлөгдөхгүй байх нь элбэг.</p>`:"";
 const cur=r.pending;
 const hero=(cur?heroFor(cur.p,`Дараагийн ${spanAs(r.step,"dat")} SPY өсөх магадлал`,`Буурах / хэвээр ${pct(1-cur.p)} · ${stamp(cur.t,{date:false,sec:true})}-д ${money(cur.price)}-аас тооцов`):
  `<div class="q-hero"><span>${r.running?r.phase:"Зогсоосон"}</span><b class="neutral">${r.running?"…":pct(summarize(r.steps).accuracy)}</b><small>${r.running?"":"AI-ийн зөв таамаглалын хувь"}</small></div>`)+`<div class="q-timers">${timers}</div>`;
 return results(r,hero,`<div class="q-status">${state}${trade}</div>${warn}`);
}
function tickClock(){
 const r=q.runs.live;if(!r?.running||!r.t0)return;
 const next=document.getElementById("q-next"),ran=document.getElementById("q-ran");
 const now=Date.now(),due=r.t0+(r.k+1)*r.step*1000;
 if(next){const s=Math.max(0,Math.ceil((due-now)/1000));next.textContent=s<60?s+" сек":Math.floor(s/60)+":"+String(s%60).padStart(2,"0")}
 if(ran){const sec=Math.floor((now-r.t0)/1000);ran.textContent=(sec>=3600?Math.floor(sec/3600)+":":"")+String(Math.floor(sec/60)%60).padStart(sec>=3600?2:1,"0")+":"+String(sec%60).padStart(2,"0")}
}
async function liveStart(){
 stopAll();
 const step=q.liveStep,token=Symbol();
 const r=q.runs.live={kind:"live",step,token,running:true,phase:"Түүхэн ханшаар загвар сургаж байна…",steps:[],x:[],pending:null,note:"",k:0,t0:0,trained:0};
 paintAll();
 try{
   const base=step<60?60:step,segs=seriesFor(await loadBars(RES[base]),base),train=samples(segs);
   r.w=fit(train);r.trained=train.length;r.sigma=stepSigma(segs)*Math.sqrt(step/base);
   // Seed the recent price path at this step size (finished steps only), so "now" is forecast right away
   // from the current price — the same way the historical mode treats its typed moment as "now".
   const now=Date.now()/1000,last=segs.at(-1);
   if(last)r.x=last.x.filter((_,i)=>last.t[i]<=now).slice(-LOOK);
 }catch{
   r.w=new Array(8).fill(0);r.sigma=2.2e-4*Math.sqrt(step/60);
   r.note="Түүхэн ханш ачаалагдсангүй. Загвар 50%-иас эхэлж, алхам бүрээс суралцана.";
 }
 if(r.token!==token)return;
 // The first forecast is made from the price at t0; it is checked at t0+step, and so on.
 r.t0=Date.now();r.phase="Одоогийн үнийг авч байна…";
 clearInterval(clock);clock=setInterval(tickClock,250);
 await liveSample(r,token);
 liveSchedule(r,token);
}
function liveSchedule(r,token){
 if(r.token!==token||!r.running)return;
 const due=r.t0+(r.k+1)*r.step*1000;
 timer=setTimeout(async()=>{r.k++;await liveSample(r,token);liveSchedule(r,token)},Math.max(0,due-Date.now()));
}
async function liveSample(r,token){
 let quote=null;
 try{quote=await getJSON("/api/quick/price")}catch{}
 if(r.token!==token||!r.running)return;
 const now=Date.now();
 if(!quote){
   if(r.pending){Object.assign(r.pending,{y:null,hit:null,end:now,next:r.pending.price,failed:true});r.pending=null}
   r.note="Нэг алхамд ханш авч чадсангүй. Тэр алхмыг алгаслаа.";
   paintOut();return;
 }
 r.state=quote.state;r.trade=quote.time;
 const price=quote.price;
 if(r.pending){
   const s=r.pending,move=price-s.price;
   s.next=price;s.end=now;s.y=move>0?1:move<0?0:null;s.hit=s.y===null?null:(s.p>=0.5)===(s.y===1);
   if(s.y!==null)learn(r.w,s.f,s.y);
   delete s.f;r.pending=null;
 }
 r.x.push(price);if(r.x.length>200)r.x.shift();
 const i=r.x.length-1;
 if(i>=1){const f=featuresAt(r.x,i,r.sigma);r.pending={t:now,price,p:prob(r.w,f),f};r.steps.push(r.pending)}
 else r.phase=`Эхний үнэ ${money(price)}. ${spanAs(r.step,"gen")} дараа таамаг гарна…`;
 paintOut();
}

/* ---------- Түүхэн хугацаа ---------- */
function typedTime(){
 const {y,mo,d,h,mi}=q.past,max=new Date().getUTCFullYear();
 const ok=(v,a,b)=>Number.isInteger(v)&&v>=a&&v<=b;
 if(!ok(y,1993,max))return {error:`Он 1993–${max} хооронд байна.`};
 if(!ok(mo,1,12))return {error:"Сар 1–12 хооронд байна."};
 const days=new Date(Date.UTC(y,mo,0)).getUTCDate();
 if(!ok(d,1,days))return {error:`${y} оны ${mo}-р сард ${days} хоног бий.`};
 if(!ok(h,0,23))return {error:"Цаг 0–23 хооронд байна."};
 if(!ok(mi,0,59))return {error:"Минут 0–59 хооронд байна."};
 return {sec:Date.UTC(y,mo-1,d,h,mi)/1000-UB};
}
function pastControls(){
 const P=q.past,r=q.runs.past,t=typedTime();
 const field=(id,label,value,min,max,w)=>`<label class="q-num" style="--w:${w}">${label}<input type="number" id="q-${id}" value="${value}" min="${min}" max="${max}" inputmode="numeric" ${r?.running?"disabled":""}></label>`;
 const ny=t.sec?`Нью-Йоркийн цагаар ${stamp(t.sec*1000,{zone:"America/New_York"})}`:`<span class="negative">${esc(t.error)}</span>`;
 return `<div class="q-controls">${stepSelect(PAST_OK,r?.running)}
 <div class="q-when"><span class="q-when-label">Эхлэх мөч (УБ цагаар)</span><div class="q-fields">
 ${field("y","Он",P.y,1993,new Date().getUTCFullYear(),"6.2em")}${field("mo","Сар",P.mo,1,12,"4.2em")}${field("d","Өдөр",P.d,1,31,"4.2em")}${field("h","Цаг",P.h,0,23,"4.2em")}${field("mi","Минут",P.mi,0,59,"4.2em")}</div>
 <small id="q-ny">${ny}</small></div>
 <label>Тоглуулах хурд<select id="q-speed">${SPEEDS.map(([v,n])=>`<option value="${v}" ${P.speed===v?"selected":""}>${n}</option>`).join("")}</select></label>
 ${r?.running?`<button class="button q-stop" data-q="stop">${icon("pause",16)} Зогсоох</button>`:`${r&&!r.done?`<button class="button" data-q="past-resume">${icon("bolt",16)} Үргэлжлүүлэх</button>`:""}<button class="primary q-go" data-q="past-start">${icon("bolt",16)} ${r?"Дахин эхлүүлэх":"Эхлүүлэх"}</button>`}</div>
 <p class="field-note">Тухайн мөчөөс эхлэн ${span(q.pastStep)} тутамд дараагийн ${spanAs(q.pastStep,"dat")} өсөх магадлалыг тооцож, бодит үнэтэй тулгана. Загвар зөвхөн тэр мөчөөс <b>өмнөх</b> өгөгдлөөр сурна. «${stepName(q.pastStep)}» алхамд өгөгдөл ${AVAIL[q.pastStep]} бий. Хуучин он сонгох бол «1 өдөр» алхам ашиглана.</p>`;
}
function pastOut(){
 const r=q.runs.past;
 if(!r)return `<div class="q-empty">${icon("calendar",28)}<p>Он, сар, өдөр, цаг, минутаа бичээд <b>Эхлүүлэх</b> дарна.</p></div>`;
 if(r.error)return `<p class="q-warn q-error">${icon("info",14)} ${esc(r.error)}</p>`;
 if(r.loading)return `<div class="q-empty">${icon("refresh",26)}<p>Түүхэн ханш уншиж, загвар сургаж байна…</p></div>`;
 const last=r.steps.at(-1);
 const status=`<div class="q-status"><span class="q-range">${icon("calendar",14)} Эхэлсэн ${stepTime(r.steps[0]?.t??r.T*1000,r.step)}${r.step>=86400?"":" УБ"}${last?` · одоо ${stepTime(last.end,r.step)}`:""}</span><span class="q-state ${r.running?"regular":r.done?"closed":"pre"}"><i></i>${r.running?"Тоглуулж байна":r.done?"Өгөгдлийн төгсгөл":"Зогсоосон"}</span></div>`;
 const hero=last?heroFor(last.p,`${stepTime(last.t,r.step)}-д: дараагийн ${spanAs(r.step,"dat")} өсөх магадлал`,`Бодит: ${last.y===null?"＝ хэвээр":last.y?"▲ өссөн":"▼ буурсан"} (${money(last.price)} → ${money(last.next)}) · ${last.hit===true?'<b class="q-ok">✓ Зөв</b>':last.hit===false?'<b class="q-bad">✗ Буруу</b>':"тооцохгүй"}`):`<div class="q-hero"><span>Бэлдэж байна…</span></div>`;
 return results(r,hero,status);
}
async function pastStart(){
 stopAll();
 const t=typedTime(),step=q.pastStep,token=Symbol();
 const r=q.runs.past={kind:"past",step,token,steps:[],running:false,loading:true,trained:0,note:"",T:t.sec};
 if(t.error){r.error=t.error;r.loading=false;paintAll();return}
 if(t.sec>Date.now()/1000){r.error="Ирээдүйн цаг сонгосон байна. Өнгөрсөн мөч оруулна уу.";r.loading=false;paintAll();return}
 paintAll();
 let segs;
 try{segs=seriesFor(await loadBars(RES[step]),step)}catch(e){r.error=e.message||"Түүхэн ханш авч чадсангүй.";r.loading=false;paintAll();return}
 if(r.token!==token)return;
 const first=segs[0]?.t[0];
 if(!first||t.sec<first-step){
   r.error=`«${stepName(step)}» алхамд түүхэн ханш ${first?stamp(first*1000):"—"}-аас хойш л бий (${AVAIL[step]}). Илүү хуучин мөчид ${step<3600?"«1 цаг» (2 жил) эсвэл ":""}«1 өдөр» (1993 оноос) алхам сонгоно уу.`;
   r.loading=false;paintAll();return;
 }
 let cursor=null;
 for(let s=0;s<segs.length&&!cursor;s++)for(let i=1;i+1<segs[s].x.length;i++)if(segs[s].t[i]>=t.sec){cursor={s,i};break}
 if(!cursor){r.error="Энэ мөчөөс хойш дууссан алхам алга. Арай эртний мөч сонгоно уу.";r.loading=false;paintAll();return}
 const train=samples(segs,t.sec);
 Object.assign(r,{segs,cursor,w:fit(train),trained:train.length,loading:false});
 const startAt=segs[cursor.s].t[cursor.i];
 if(startAt-t.sec>step*1.5)r.note=`Оруулсан мөчид арилжаа явагдаагүй тул дараагийн арилжааны мөч ${stepTime(startAt*1000,step)}${step>=86400?"":" УБ"}-аас эхэллээ.`;
 if(train.length<200)r.note=(r.note?r.note+" ":"")+`Энэ мөчөөс өмнөх өгөгдөл цөөн (${train.length} алхам) тул загвар эхэндээ сул байна.`;
 pastPlay(r,token);
}
function pastAdvance(r){
 const s=r.segs[r.cursor.s];
 r.steps.push(playStep(r.w,s,r.cursor.i));
 r.cursor.i++;
 if(r.cursor.i+1>=s.x.length){r.cursor.s++;r.cursor.i=1}
 if(r.cursor.s>=r.segs.length){r.done=true;r.running=false}
}
function pastPlay(r,token){
 r.running=true;r.token=token;paintAll();
 const tick=()=>{
   if(r.token!==token||!r.running)return;
   if(q.past.speed===0){
     for(let n=0;n<INSTANT_MAX&&!r.done;n++)pastAdvance(r);
     if(!r.done)r.note=`Нэг дор ${num(INSTANT_MAX,0)} алхам тооцлоо. Үргэлжлүүлэх бол дахин дарна уу.`;
     r.running=false;paintAll();return;
   }
   pastAdvance(r);
   if(r.done){paintAll();return}
   paintOut();
   timer=setTimeout(tick,q.past.speed);
 };
 tick();
}

/* ---------- panel ---------- */
function stepSelect(ok,disabled){
 const cur=q.mode==="live"?q.liveStep:q.pastStep;
 return `<label>Хэдий хугацааг таамаглах вэ?<small>нэг алхмын урт</small><select id="q-step" ${disabled?"disabled":""}>${STEPS.filter(ok).map(s=>`<option value="${s}" ${cur===s?"selected":""}>${stepName(s)}</option>`).join("")}</select></label>`;
}
function stopAll(){
 clearTimeout(timer);clearInterval(clock);timer=clock=null;
 for(const r of Object.values(q.runs)){
   if(!r?.running)continue;
   r.running=false;
   if(r.kind==="live"&&r.pending){r.steps.pop();r.pending=null}
 }
}
// The Pages copy has no server to read SPY's live price every few seconds, so «Одоо» runs only on a computer.
function staticLive(){
 return `<div class="q-empty q-local">${icon("bolt",28)}<div><p><b>«Одоо» горим</b> SPY-ийн шууд ханшийг секунд тутам авах сервер шаарддаг тул энэ вэб хуудсан дээр ажиллахгүй. Компьютер дээрээ <code>Start_Talbar.cmd</code> эсвэл <code>node market/local.mjs</code>-ээр ажиллуулбал бүрэн ажиллана.</p><p>Энд <button class="q-link" data-q="mode-past">Түүхэн хугацаа</button> горимыг ашиглана: таны оруулсан мөчөөс эхлэн загвар хэрхэн таамагласныг харуулна.</p></div></div>`;
}
function quickPanel(){
 const live=q.mode==="live";
 return `<section class="panel quick" id="quick" aria-label="Хугацааны таамаг"><div class="panel-cap"><h2>${icon("clock",18)}Хугацааны таамаг</h2><span class="unit-chip">SPY · ${span(live?q.liveStep:q.pastStep)}</span></div>
 <div class="q-head"><div><b>Хэдий хугацааг таамаглах вэ?</b><small>Машин сургалтын загвар SPY-ийн дараагийн алхам өсөх эсэхийг таамаглаад, бодит үнэтэй тулгана.</small></div>
 <span class="period q-mode" role="group" aria-label="Горим"><button data-q="mode-live" class="${live?"active":""}" aria-pressed="${live}">${icon("bolt",14)} Одоо</button><button data-q="mode-past" class="${!live?"active":""}" aria-pressed="${!live}">${icon("calendar",14)} Түүхэн хугацаа</button></span></div>
 <div class="q-body">${live&&STATIC?staticLive():`${live?liveControls():pastControls()}<div id="q-out">${live?liveOut():pastOut()}</div>`}</div></section>`;
}
function paintAll(){const el=document.getElementById("quick");if(el){el.outerHTML=quickPanel();tickClock()}}
function paintOut(){const out=document.getElementById("q-out");if(out)out.innerHTML=q.mode==="live"?liveOut():pastOut();tickClock()}
function quickClick(el){
 const a=el.dataset.q;
 if(a==="mode-live"&&q.mode!=="live"){stopAll();q.mode="live";paintAll()}
 if(a==="mode-past"&&q.mode!=="past"){stopAll();q.mode="past";paintAll()}
 if(a==="live-start"&&!STATIC)liveStart();
 if(a==="past-start")pastStart();
 if(a==="past-resume"){const r=q.runs.past;if(r&&!r.done&&r.segs)pastPlay(r,Symbol())}
 if(a==="stop"){stopAll();paintAll()}
}
function quickChange(t){
 const P=q.past,map={"q-y":"y","q-mo":"mo","q-d":"d","q-h":"h","q-mi":"mi"};
 if(t.id==="q-step"){if(q.mode==="live")q.liveStep=Number(t.value);else q.pastStep=Number(t.value);paintAll()}
 if(t.id==="q-speed")P.speed=Number(t.value);
 if(map[t.id]){
   P[map[t.id]]=t.value===""?NaN:Number(t.value);
   const r=typedTime(),ny=document.getElementById("q-ny");
   if(ny)ny.innerHTML=r.sec?`Нью-Йоркийн цагаар ${stamp(r.sec*1000,{zone:"America/New_York"})}`:`<span class="negative">${esc(r.error)}</span>`;
 }
}
const quickRunning=()=>Object.values(q.runs).some(r=>r?.running);
export {quickPanel,quickClick,quickChange,quickRunning,tickClock,plotTip};
