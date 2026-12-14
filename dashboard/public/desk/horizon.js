// "Хэдий хугацааг таамаглах вэ?" panel.
// Одоо: on the live SPY price, forecast the next step (hours, minutes and seconds typed by hand), check it when
//   the step ends, repeat until stopped. Locally the price is Yahoo's current one (/api/quick/price); on GitHub Pages
//   it is TradingView's, 15 minutes late, unless the Талбар extension is installed and hands over Yahoo's live price.
//   The run is also published to the extension, which shows it on the SPY chart and can start or stop it.
// Түүхэн хугацаа: the same loop started at a year/month/day/hour/minute typed by hand, played over past prices,
//   with the step typed as hours, minutes and seconds the same way (1 minute – 24 hours).
import {icon,esc,num} from "./view.js";
import {api,STATIC} from "./site.js";
import {delayedSpy,SPY_DELAY} from "./live.js";
import {LOOK,featuresAt,prob,learn,fit,stepSigma,samples,seriesFor,playStep,summarize} from "./quick-model.js";

const LIVE_MIN=5, LIVE_MAX=86400, PAST_MIN=60, PAST_MAX=86400;
const SPEEDS=[[1000,"1 алхам / сек"],[200,"5 алхам / сек"],[50,"20 алхам / сек"],[0,"Бүгдийг шууд"]];
// How far back the bars behind a step go (see trainPlan).
const AVAIL={"1m":"сүүлийн 30 хоног","5m":"сүүлийн 60 хоног","1h":"сүүлийн 2 жил","1d":"1993 оноос хойш"};
const MARKET={pre:"Арилжааны өмнөх цаг",regular:"Үндсэн арилжаа",post:"Арилжааны дараах цаг",closed:"Зах зээл хаалттай"};
const UB=8*3600; // Mongolia keeps UTC+8 all year.
const TABLE_ROWS=150, CHART_STEPS=300, INSTANT_MAX=60000;

const ago=new Date(Date.now()+UB*1000-7*86400000);
const q={
 mode:"live",liveStep:5,liveHMS:{h:0,m:0,s:5},pastStep:300,pastHMS:{h:0,m:5,s:0},
 past:{y:ago.getUTCFullYear(),mo:ago.getUTCMonth()+1,d:ago.getUTCDate(),h:22,mi:30,speed:200},
 runs:{live:null,past:null}
};
const bars={};
let timer=null,clock=null;

// Durations of any length: 1 цаг 30 мин 15 сек.
const hms=s=>[Math.floor(s/3600),Math.floor(s%3600/60),s%60];
const span=s=>s===86400?"1 өдөр":hms(s).map((v,i)=>v?v+" "+["цаг","мин","сек"][i]:"").filter(Boolean).join(" ")||"0 сек";
const stepName=s=>s===3600?"1 цаг (арилжааны)":s===86400?"1 өдөр (арилжааны)":span(s);
// Mongolian case endings for "N секунд/минут/цаг/өдөр": gen = -ийн (… дараа), dat = -д (… өсөх), acc = -ийг.
const FORMS={sec:["секундийн","секундэд","секундийг"],min:["минутын","минутад","минутыг"],hour:["цагийн","цагт","цагийг"],day:["өдрийн","өдөрт","өдрийг"]};
const spanAs=(s,form)=>{
 const k=["gen","dat","acc"].indexOf(form);
 if(s===86400)return "1 "+FORMS.day[k];
 const parts=hms(s).map((v,i)=>[v,["hour","min","sec"][i]]).filter(p=>p[0]);
 return parts.map(([v,u],i)=>v+" "+(i===parts.length-1?FORMS[u][k]:{hour:"цаг",min:"минут",sec:"секунд"}[u])).join(" ");
};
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
// Typed span for Одоо: hours, minutes, seconds (no date: the run always starts now).
function typedSpan(H,min,max,short){
 const v=["h","m","s"].map(k=>H[k]);
 if(v.some(x=>!Number.isInteger(x)||x<0))return {error:"Цаг, минут, секундэд 0 буюу эерэг бүхэл тоо бичнэ."};
 if(v[1]>59||v[2]>59)return {error:"Минут, секунд 0–59 хооронд байна."};
 const s=v[0]*3600+v[1]*60+v[2];
 if(s<min)return {error:short};
 if(s>max)return {error:"Хамгийн урт нь 24 цаг."};
 return {step:s};
}
const liveTyped=()=>typedSpan(q.liveHMS,LIVE_MIN,LIVE_MAX,"Хамгийн богино нь 5 секунд.");
// Past prices are 1-minute bars at the finest, so a past step is at least 1 minute.
const pastTyped=()=>typedSpan(q.pastHMS,PAST_MIN,PAST_MAX,"Түүхэн ханш хамгийн нарийндаа 1 минутынх тул хамгийн богино нь 1 минут.");
// Hours / minutes / seconds inputs; ids q-<p><h|m|s>, p = "l" (Одоо) or "p" (Түүхэн хугацаа).
function spanFields(p,H,t,off){
 const field=(id,label,value,max)=>`<label class="q-num" style="--w:4.4em">${label}<input type="number" id="q-${p}${id}" value="${Number.isFinite(value)?value:""}" min="0" max="${max}" inputmode="numeric" ${off?"disabled":""}></label>`;
 return `<div class="q-when"><span class="q-when-label">Хэдий хугацааг таамаглах вэ?</span><div class="q-fields">${field("h","Цаг",H.h,24)}${field("m","Минут",H.m,59)}${field("s","Секунд",H.s,59)}</div>
 <small id="q-${p}hint">${t.error?`<span class="negative">${esc(t.error)}</span>`:"Нэг алхам: "+span(t.step)}</small></div>`;
}
function setLiveStep(s){q.liveStep=s;const [h,m,sec]=hms(s);q.liveHMS={h,m,s:sec}}
const liveFields=on=>spanFields("l",q.liveHMS,liveTyped(),on);
function liveNote(){
 return `<b>Эхлүүлэх</b> дармагц одоогийн үнээс дараагийн ${spanAs(q.liveStep,"dat")} SPY өсөх эсвэл буурах магадлал шууд гарна. ${spanAs(q.liveStep,"gen")} дараа таамгаа бодит үнэтэй тулгаж, загвар үр дүнгээсээ суралцаад дараагийн ${spanAs(q.liveStep,"acc")} тооцно. <b>Зогсоох</b> дартал давтана.${STATIC?" Энэ вэб хувилбарт SPY-ийн ханшийг TradingView-ээс <b>15 минутын хоцролттой</b> авна. Талбарын өргөтгөл суусан бол Yahoo-ийн бодит цагийн ханшийг өргөтгөлөөр авна.":""}${ext.on?" <b>Талбарын өргөтгөлтэй холбоотой:</b> энд эсвэл өргөтгөл дээр асаахад хоёулаа асаж (тооцоо SPY-ийн графикийн буланд харагдана), унтраахад хоёулаа унтарна.":""}`;
}
function liveControls(){
 const r=q.runs.live,on=r?.running;
 return `<div class="q-controls">${liveFields(on)}
 ${on?`<button class="button q-stop" data-q="stop">${icon("pause",16)} Зогсоох</button>`:`<button class="primary q-go" data-q="live-start">${icon("bolt",16)} ${r?"Дахин эхлүүлэх":"Эхлүүлэх"}</button>`}</div>
 <p class="field-note" id="q-lnote">${liveNote()}</p>`;
}
function liveOut(){
 const r=q.runs.live;
 if(!r)return `<div class="q-empty">${icon("bolt",28)}<p>Цаг, минут, секундээ бичээд <b>Эхлүүлэх</b> дарна. Таамаг SPY-ийн ${STATIC?"ханш дээр ажиллана (TradingView, 15 минутын хоцролттой)":"шууд ханш дээр ажиллана"}.</p></div>`;
 const state=r.state?`<span class="q-state ${r.state}"><i></i>${MARKET[r.state]}</span>`:"";
 const trade=r.ext?`<span class="q-trade">Yahoo · өргөтгөлөөр бодит цагийн ханш${r.trade?" · "+stamp(r.trade,{sec:true})+" УБ":""}</span>`:r.delayed?`<span class="q-trade">TradingView · ханш 15 мин хоцорно</span>`:r.trade?`<span class="q-trade">Сүүлийн арилжаа ${stamp(r.trade,{sec:true})} УБ</span>`:"";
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
// History the model trains on for a step of any length: under a minute on 1-minute bars, whole hours on
// hourly bars (every k-th trading hour), a day on daily bars, the rest on 5- or 1-minute bars cut to the step.
function trainPlan(step){
 const base=Math.max(60,step);
 return {base,res:base===86400?"1d":base%3600===0?"1h":base%300===0?"5m":"1m"};
}
function trainSeries(bars,base,res){
 if(res==="1d")return seriesFor(bars,86400);
 if(res!=="1h")return seriesFor(bars,base);
 const [s]=seriesFor(bars,3600),k=base/3600;
 if(!s||k===1)return s?[s]:[];
 const t=[],x=[];for(let i=s.x.length-1;i>=0;i-=k){t.unshift(s.t[i]);x.unshift(s.x[i])}
 return x.length>1?[{t,x}]:[];
}
async function liveStart(){
 const typed=liveTyped();
 if(typed.error){const hint=document.getElementById("q-lhint");if(hint)hint.innerHTML=`<span class="negative">${esc(typed.error)}</span>`;return}
 stopAll();
 setLiveStep(typed.step);
 const step=q.liveStep,token=Symbol();
 const r=q.runs.live={kind:"live",step,token,running:true,phase:"Түүхэн ханшаар загвар сургаж байна…",steps:[],x:[],pending:null,note:"",k:0,t0:0,trained:0};
 paintAll();
 try{
   const {base,res}=trainPlan(step),segs=trainSeries(await loadBars(res),base,res),train=samples(segs);
   r.w=fit(train);r.trained=train.length;r.sigma=stepSigma(segs)*Math.sqrt(step/base);
   // Seed the recent price path at this step size (finished steps only), so "now" is forecast right away
   // from the current price — the same way the historical mode treats its typed moment as "now".
   // On Pages the live price is 15 minutes late (unless the extension gives Yahoo's), so the seed stops 15 minutes back too.
   if(STATIC&&ext.on){try{await extQuote();r.ext=true}catch{}}
   const now=Date.now()/1000-(STATIC&&!r.ext?SPY_DELAY:0),last=segs.at(-1);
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
 // A hidden tab's timers are slowed down; the extension "kicks" the run so a due step is taken on time.
 let fired=false;
 r.fire=async()=>{if(fired||r.token!==token||!r.running)return;fired=true;clearTimeout(timer);r.k++;await liveSample(r,token);liveSchedule(r,token)};
 timer=setTimeout(r.fire,Math.max(0,due-Date.now()));
}
async function liveSample(r,token){
 let quote=null;
 try{quote=r.ext?await extQuote():STATIC?await delayedSpy():await getJSON("/api/quick/price")}catch{}
 if(r.token!==token||!r.running)return;
 const now=Date.now();
 if(!quote){
   if(r.pending){Object.assign(r.pending,{y:null,hit:null,end:now,next:r.pending.price,failed:true});r.pending=null}
   r.note="Нэг алхамд ханш авч чадсангүй. Тэр алхмыг алгаслаа.";
   paintOut();publish();return;
 }
 r.state=quote.state;r.trade=quote.time;r.delayed=!!quote.delayed&&!r.ext;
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
 paintOut();publish();
}

/* ---------- Талбарын өргөтгөл ----------
   The extension's page script (extension/bridge.js) talks to this page with window messages. The page sends
   its «Одоо» run after every change; the extension shows it on the SPY chart, sends start/stop, wakes up a
   due step while this tab is hidden, and (on GitHub Pages) supplies Yahoo's live price. */
const ext={on:false,asks:new Map(),n:0};
const toExt=m=>window.postMessage({talbar:1,from:"page",...m},location.origin);
function snapshot(){
 const r=q.runs.live;
 if(!r)return null;
 const done=r.steps.filter(s=>s.y!==undefined),s=summarize(done),last=done.at(-1);
 return {step:r.step,running:!!r.running,phase:r.phase||"",state:r.state||null,ext:!!r.ext,delayed:!!r.delayed,trade:r.trade||null,note:r.note||"",trained:r.trained,
   due:r.running&&r.t0?r.t0+(r.k+1)*r.step*1000:null,
   pending:r.pending?{t:r.pending.t,price:r.pending.price,p:r.pending.p}:null,
   last:last?{price:last.price,next:last.next,y:last.y,hit:last.hit,failed:!!last.failed}:null,
   stats:{hits:s.hits,judged:s.judged,ups:s.ups,downs:s.downs,flats:s.flats,accuracy:s.accuracy},
   strip:done.slice(-36).map(x=>x.hit===true?1:x.hit===false?0:2)};
}
function publish(){toExt({type:"live",snap:snapshot(),step:q.liveStep})}
function extQuote(){
 return new Promise((resolve,reject)=>{
   const id=++ext.n,t=setTimeout(()=>{ext.asks.delete(id);reject(Error("timeout"))},6000);
   ext.asks.set(id,v=>{clearTimeout(t);ext.asks.delete(id);v?.price>0?resolve(v):reject(Error("no price"))});
   toExt({type:"quote-req",id});
 });
}
window.addEventListener("message",e=>{
 const m=e.data;
 if(e.source!==window||m?.talbar!==1||m.from!=="ext")return;
 if(m.type==="present"){const was=ext.on;ext.on=true;publish();if(!was&&q.mode==="live"&&!q.runs.live?.running)paintAll()}
 if(m.type==="quote")ext.asks.get(m.id)?.(m.quote);
 if(m.type==="kick"){const r=q.runs.live;if(r?.running&&r.fire&&r.t0&&Date.now()>=r.t0+(r.k+1)*r.step*1000)r.fire()}
 if(m.type==="cmd"){
   if(m.action==="start"&&Number.isInteger(m.step)&&m.step>=LIVE_MIN&&m.step<=LIVE_MAX){
     if(q.runs.live?.running&&q.runs.live.step===m.step){publish();return}
     q.mode="live";setLiveStep(m.step);liveStart();
   }
   if(m.action==="stop"){stopAll();paintAll();publish()}
 }
});
toExt({type:"hello"});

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
 return `<div class="q-controls">${spanFields("p",q.pastHMS,pastTyped(),r?.running)}
 <div class="q-when"><span class="q-when-label">Эхлэх мөч (УБ цагаар)</span><div class="q-fields">
 ${field("y","Он",P.y,1993,new Date().getUTCFullYear(),"6.2em")}${field("mo","Сар",P.mo,1,12,"4.2em")}${field("d","Өдөр",P.d,1,31,"4.2em")}${field("h","Цаг",P.h,0,23,"4.2em")}${field("mi","Минут",P.mi,0,59,"4.2em")}</div>
 <small id="q-ny">${ny}</small></div>
 <label>Тоглуулах хурд<select id="q-speed">${SPEEDS.map(([v,n])=>`<option value="${v}" ${P.speed===v?"selected":""}>${n}</option>`).join("")}</select></label>
 ${r?.running?`<button class="button q-stop" data-q="stop">${icon("pause",16)} Зогсоох</button>`:`${r&&!r.done?`<button class="button" data-q="past-resume">${icon("bolt",16)} Үргэлжлүүлэх</button>`:""}<button class="primary q-go" data-q="past-start">${icon("bolt",16)} ${r?"Дахин эхлүүлэх":"Эхлүүлэх"}</button>`}</div>
 <p class="field-note" id="q-pnote">${pastNote()}</p>`;
}
function pastNote(){
 const s=q.pastStep,{res}=trainPlan(s);
 return `Тухайн мөчөөс эхлэн ${span(s)} тутамд дараагийн ${spanAs(s,"dat")} өсөх магадлалыг тооцож, бодит үнэтэй тулгана. Жишээ нь 0·3·0 гэж бичвэл сонгосон өдрийн тэр цагаас эхлэн 3 минутын дараах, 2·0·0 бол 2 цагийн дараах чиглэлийг таамаглана. Загвар зөвхөн тэр мөчөөс <b>өмнөх</b> өгөгдлөөр сурна. «${stepName(s)}» алхамд өгөгдөл ${AVAIL[res]} бий${res==="1h"&&s>3600?" (арилжааны цагаар тоолно, шөнийг алгасна)":""}. Хуучин он сонгох бол 24·0·0 (1 өдөр) эсвэл бүхэл цагийн алхам ашиглана.`;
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
 const typed=pastTyped();
 if(typed.error){const hint=document.getElementById("q-phint");if(hint)hint.innerHTML=`<span class="negative">${esc(typed.error)}</span>`;return}
 stopAll();
 setPastStep(typed.step);
 const t=typedTime(),step=q.pastStep,token=Symbol();
 const r=q.runs.past={kind:"past",step,token,steps:[],running:false,loading:true,trained:0,note:"",T:t.sec};
 if(t.error){r.error=t.error;r.loading=false;paintAll();return}
 if(t.sec>Date.now()/1000){r.error="Ирээдүйн цаг сонгосон байна. Өнгөрсөн мөч оруулна уу.";r.loading=false;paintAll();return}
 paintAll();
 let segs;
 const {base,res}=trainPlan(step);
 try{segs=trainSeries(await loadBars(res),base,res)}catch(e){r.error=e.message||"Түүхэн ханш авч чадсангүй.";r.loading=false;paintAll();return}
 if(r.token!==token)return;
 const first=segs[0]?.t[0];
 if(!first||t.sec<first-step){
   r.error=`«${stepName(step)}» алхамд түүхэн ханш ${first?stamp(first*1000):"—"}-аас хойш л бий (${AVAIL[res]}). Илүү хуучин мөчид ${res!=="1h"&&res!=="1d"?"бүхэл цагийн (2 жил) эсвэл ":""}24 цагийн (1993 оноос) алхам сонгоно уу.`;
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

function setPastStep(s){q.pastStep=s;const [h,m,sec]=hms(s);q.pastHMS={h,m,s:sec}}

/* ---------- panel ---------- */
function stopAll(){
 clearTimeout(timer);clearInterval(clock);timer=clock=null;
 for(const r of Object.values(q.runs)){
   if(!r?.running)continue;
   r.running=false;
   if(r.kind==="live"&&r.pending){r.steps.pop();r.pending=null}
 }
}
// The 3 best models of the new evaluation (spyfit.py, market/best.mjs): a daily 5-trading-day forecast,
// shown beside the step forecast so both can be read together. They did not beat the plain baseline in testing.
function bestCard(b){
 if(!b?.models?.length)return "";
 const per=p=>(p*100).toFixed(1)+"%",base=Number.isFinite(b.baseline)?b.baseline:null;
 const row=(name,sub,p,strong)=>`<div class="model-row${strong?" q-best-avg":""}"><div><strong>${esc(name)}</strong>${sub?`<small>${esc(sub)}</small>`:""}</div><b class="model-p ${p>=0.5?"":"negative"}">${per(p)}</b><div class="prob-track">${base===null?"":`<em style="left:${(base*100).toFixed(1)}%" title="Жишиг ${per(base)}"></em>`}<i style="width:${(p*100).toFixed(1)}%"></i></div></div>`;
 const r=b.rolling;
 return `<div class="q-best"><div class="q-best-head"><b>${icon("cpu",15)} Шилдэг 3 загварын таамаг · дараагийн 5 арилжааны өдөр</b><small>${String(b.asOf).replaceAll("-",".")}-ны хаалтаар · 10 загварын 162 тохиргооноос сонгосон</small></div>
 ${b.models.map(m=>row(m.name,m.config+(Number.isFinite(m.auc)?` · сүүлийн 5 жилд AUC ${num(m.auc,1)}%`:""),m.up)).join("")}
 ${row("Дундаж (3 загвар)","",b.ensemble,true)}
 ${base===null?"":`<div class="q-best-base"><span><i></i>Жишиг · түүхэн өсөлтийн давтамж</span><b>${per(base)}</b></div>`}
 <p class="q-best-note">Энэ нь дээрх алхмын биш, өдрийн хаалтаар сурсан дараагийн 5 арилжааны өдрийн чиглэл.${r?` ${r.first}–${r.last} оны шалгалтад жишгийг ${r.years} жилээс ${r.beat}-д л давсан тул арилжааны дохио гэж бүү ашигла.`:""}</p></div>`;
}
function quickPanel(best){
 if(best!==undefined)q.best=best;
 const live=q.mode==="live";
 return `<section class="panel quick" id="quick" aria-label="Хугацааны таамаг"><div class="panel-cap"><h2>${icon("clock",18)}Хугацааны таамаг</h2><span class="unit-chip">SPY · ${span(live?q.liveStep:q.pastStep)}</span></div>
 <div class="q-head"><div><b>Хэдий хугацааг таамаглах вэ?</b><small>Машин сургалтын загвар SPY-ийн дараагийн алхам өсөх эсэхийг таамаглаад, бодит үнэтэй тулгана.</small></div>
 <span class="period q-mode" role="group" aria-label="Горим"><button data-q="mode-live" class="${live?"active":""}" aria-pressed="${live}">${icon("bolt",14)} Одоо</button><button data-q="mode-past" class="${!live?"active":""}" aria-pressed="${!live}">${icon("calendar",14)} Түүхэн хугацаа</button></span></div>
 <div class="q-body">${live?liveControls():pastControls()}<div id="q-out">${live?liveOut():pastOut()}</div>${live?bestCard(q.best):""}</div></section>`;
}
function paintAll(){const el=document.getElementById("quick");if(el){el.outerHTML=quickPanel();tickClock()}}
function paintOut(){const out=document.getElementById("q-out");if(out)out.innerHTML=q.mode==="live"?liveOut():pastOut();tickClock()}
function quickClick(el){
 const a=el.dataset.q;
 if(a==="mode-live"&&q.mode!=="live"){stopAll();q.mode="live";paintAll()}
 if(a==="mode-past"&&q.mode!=="past"){const was=q.runs.live?.running;stopAll();q.mode="past";paintAll();if(was)publish()}
 if(a==="live-start")liveStart();
 if(a==="past-start")pastStart();
 if(a==="past-resume"){const r=q.runs.past;if(r&&!r.done&&r.segs)pastPlay(r,Symbol())}
 if(a==="stop"){stopAll();paintAll();publish()}
}
function quickChange(t){
 const P=q.past,map={"q-y":"y","q-mo":"mo","q-d":"d","q-h":"h","q-mi":"mi"};
 const hmsId=/^q-([lp])([hms])$/.exec(t.id);
 if(hmsId){
   const live=hmsId[1]==="l";
   (live?q.liveHMS:q.pastHMS)[hmsId[2]]=t.value===""?0:Number(t.value);
   const r=live?liveTyped():pastTyped(),hint=document.getElementById(`q-${hmsId[1]}hint`),chip=document.querySelector("#quick .unit-chip");
   if(hint)hint.innerHTML=r.error?`<span class="negative">${esc(r.error)}</span>`:"Нэг алхам: "+span(r.step);
   if(!r.error){
     if(live)q.liveStep=r.step;else q.pastStep=r.step;
     if(chip)chip.textContent="SPY · "+span(r.step);
     const note=document.getElementById(live?"q-lnote":"q-pnote");if(note)note.innerHTML=live?liveNote():pastNote();
   }
 }
 if(t.id==="q-speed")P.speed=Number(t.value);
 if(map[t.id]){
   P[map[t.id]]=t.value===""?NaN:Number(t.value);
   const r=typedTime(),ny=document.getElementById("q-ny");
   if(ny)ny.innerHTML=r.sec?`Нью-Йоркийн цагаар ${stamp(r.sec*1000,{zone:"America/New_York"})}`:`<span class="negative">${esc(r.error)}</span>`;
 }
}
const quickRunning=()=>Object.values(q.runs).some(r=>r?.running);
export {quickPanel,quickClick,quickChange,quickRunning,tickClock,plotTip};
