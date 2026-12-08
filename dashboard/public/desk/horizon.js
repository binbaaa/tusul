// "Хэдий хугацааг таамаглах вэ?" panel: live rolling forecast ("Одоо") and replay of a chosen period.
import {icon,esc,num} from "./view.js";
import {featuresAt,prob,learn,fit,grid,stepSigma,samples,replay,summarize,isRegular} from "./quick-model.js";

const LIVE_STEPS=[5,10,15,30,60,300], RUNS=[60,300,900,1800,3600], PAST_STEPS=[60,300,900,1800,3600];
const MARKET={pre:"Арилжааны өмнөх цаг",regular:"Үндсэн арилжаа",post:"Арилжааны дараах цаг",closed:"Зах зээл хаалттай"};
const UB=8*3600; // Mongolia keeps UTC+8 all year.
const q={
 mode:"live",
 live:{step:5,run:300,running:false,started:false,phase:"",steps:[],series:[],x:[],pending:null,w:null,sigma:0,trained:0,state:null,trade:null,note:"",misses:0},
 past:{step:300,from:null,to:null,regular:true,loading:false,result:null,error:"",ready:false}
};
const bars={};
let timer=null,clock=null;

const span=s=>s<60?s+" сек":s<3600?s/60+" мин":s/3600+" цаг";
const pct=v=>v===null||v===undefined?"—":num(v*100,1)+"%";
const money=v=>Number.isFinite(v)?"$"+num(v,2):"—";
const change=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&a?(b/a-1)*100:null;
const signed=v=>v===null?"—":(v>0?"+":v<0?"−":"")+num(Math.abs(v),Math.abs(v)<0.01&&v!==0?4:2)+"%";
const tone=v=>v>0?"positive":v<0?"negative":"neutral";
const fmt=new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Ulaanbaatar",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hour12:false});
const fmtSec=new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Ulaanbaatar",hour:"2-digit",minute:"2-digit",second:"2-digit",hour12:false});
const when=ms=>fmt.format(new Date(ms)).replace(",","");
const toInput=sec=>new Date((sec+UB)*1000).toISOString().slice(0,16);
const fromInput=v=>/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v||"")?Date.parse(v+":00Z")/1000-UB:null;
async function getJSON(url){
 const r=await fetch(url,{cache:"no-store",signal:AbortSignal.timeout(15000)});
 const d=await r.json().catch(()=>({}));
 if(!r.ok)throw Error(d.error||"Сервертэй холбогдож чадсангүй.");
 return d;
}
async function loadBars(res){
 const hit=bars[res];
 if(hit&&Date.now()-hit.at<(res==="1m"?60000:300000))return hit.bars;
 const d=await getJSON("/api/quick/bars?res="+res);
 bars[res]={bars:d.bars,at:Date.now()};
 return d.bars;
}

/* ---------- shared pieces ---------- */
function plot(points,steps){
 if(points.length<2)return `<div class="q-chart q-wait">${icon("activity",18)} График гарахад дор хаяж хоёр үнэ хэрэгтэй.</div>`;
 const t0=points[0][0],t1=points.at(-1)[0],ps=points.map(p=>p[1]);
 let lo=Math.min(...ps),hi=Math.max(...ps);if(hi===lo){hi+=0.05;lo-=0.05}
 const X=t=>((t-t0)/(t1-t0||1)*1000).toFixed(2),Y=v=>(172-(v-lo)/(hi-lo)*164).toFixed(2);
 const line=points.map((p,i)=>(i?"L":"M")+X(p[0])+" "+Y(p[1])).join(" ");
 const up=ps.at(-1)>=ps[0]?"rise":"fall";
 const strip=steps.filter(s=>s.end).map(s=>`<rect x="${X(s.t)}" y="0" width="${Math.max(X(s.end)-X(s.t),0.8).toFixed(2)}" height="10" class="${s.hit===true?"hit":s.hit===false?"miss":"flat"}"/>`).join("");
 return `<div class="q-chart"><div class="q-y"><span>${money(hi)}</span><span>${money(lo)}</span></div><div class="q-plot">
 <svg class="q-line ${up}" viewBox="0 0 1000 180" preserveAspectRatio="none" aria-hidden="true"><path d="${line} L1000 180 L0 180 Z" fill="currentColor" opacity=".08"/><path d="${line}" fill="none" stroke="currentColor" stroke-width="1.6" vector-effect="non-scaling-stroke" stroke-linejoin="round"/></svg>
 <svg class="q-strip" viewBox="0 0 1000 10" preserveAspectRatio="none" aria-hidden="true">${strip}</svg>
 <div class="q-x"><span>${when(t0)}</span><span class="q-legend"><i class="hit"></i>Зөв <i class="miss"></i>Буруу <i class="flat"></i>Хэвээр</span><span>${when(t1)}</span></div></div></div>`;
}
function stepTable(steps,{latestFirst,limit,seconds}){
 const list=latestFirst?[...steps].reverse():steps;
 const shown=list.slice(0,limit);
 const t=ms=>seconds?fmtSec.format(new Date(ms)):when(ms);
 const body=shown.map(s=>{
   const real=s.y===undefined?'<span class="neutral">Хүлээж байна…</span>':s.failed?'<span class="neutral">Ханш ирсэнгүй</span>':s.y===null?'<span class="neutral">＝ Хэвээр</span>':s.y?`<span class="positive">▲ ${money(s.next)}</span>`:`<span class="negative">▼ ${money(s.next)}</span>`;
   const verdict=s.y===undefined?"…":s.hit===true?'<b class="q-ok">✓ Зөв</b>':s.hit===false?'<b class="q-bad">✗ Буруу</b>':'<span class="neutral">—</span>';
   return `<tr><td>${t(s.t)}</td><td class="num">${money(s.price)}</td><td class="num">${pct(s.p)}</td><td>${s.p>=0.5?'<span class="positive">▲ Өснө</span>':'<span class="negative">▼ Буурна / хэвээр</span>'}</td><td>${real}</td><td>${verdict}</td></tr>`;
 }).join("");
 const more=list.length>shown.length?`<p class="field-note q-more">${latestFirst?"Сүүлийн":"Эхний"} ${shown.length} алхмыг харууллаа (нийт ${list.length}).</p>`:"";
 return `<div class="table-scroll q-table"><table><thead><tr><th>Цаг (УБ)</th><th>Үнэ</th><th>Өсөх магадлал</th><th>AI таамаг</th><th>Бодит үр дүн</th><th>Дүгнэлт</th></tr></thead><tbody>${body||'<tr><td colspan="6" class="q-none">Алхам хараахан алга.</td></tr>'}</tbody></table></div>${more}`;
}
function tiles(list){return `<div class="q-tiles">${list.map(([label,value,sub,cls=""])=>`<div class="${cls}"><span>${label}</span><strong>${value}</strong>${sub?`<small>${sub}</small>`:""}</div>`).join("")}</div>`}
function verdict(s){
 if(!s.judged)return "Чиглэлтэй алхам гараагүй тул AI-г үнэлэх боломжгүй.";
 const edge=(s.accuracy-0.5)*100;
 return `AI ${s.judged} чиглэлтэй алхмын ${s.hits}-д зөв (${pct(s.accuracy)}). Санамсаргүй таамаг (50%)-аас ${num(Math.abs(edge),1)} пунктээр ${edge>=0?"дээр":"доогуур"}.${s.judged<30?" Алхам цөөн тул энэ дүн санамсаргүй байж болно.":""}`;
}

/* ---------- live ("Одоо") ---------- */
function liveControls(){
 const L=q.live,dis=L.running?"disabled":"";
 return `<div class="q-controls">
 <label>Алхам <small>хэдэн хугацааны дараахийг таамаглах</small><select id="q-live-step" ${dis}>${LIVE_STEPS.map(s=>`<option value="${s}" ${L.step===s?"selected":""}>${span(s)}</option>`).join("")}</select></label>
 <label>Самбар ажиллах хугацаа <small>нийт хэдий хугацаанд давтах</small><select id="q-live-run" ${dis}>${RUNS.map(s=>`<option value="${s}" ${L.run===s?"selected":""} ${s<2*L.step?"disabled":""}>${span(s)}</option>`).join("")}</select></label>
 ${L.running?`<button class="button q-stop" data-q="live-stop">${icon("pause",16)} Зогсоох</button>`:`<button class="primary q-go" data-q="live-start">${icon("bolt",16)} ${L.started?"Дахин эхлүүлэх":"Эхлүүлэх"}</button>`}</div>
 <p class="field-note">Эхний үнийг авснаас яг ${span(L.step)}-ийн дараа анхны магадлал гарна. Дараа нь ${span(L.step)} тутамд өмнөх таамгаа бодит үнэтэй тулгаж, дараагийн ${span(L.step)}-ийг тооцно. ${span(L.run)}-ийн турш нийт ${Math.max(0,Math.floor(L.run/L.step)-1)} таамаг гарна.</p>`;
}
function liveOut(){
 const L=q.live;
 if(!L.started)return `<div class="q-empty">${icon("clock",28)}<p>Алхам, самбар ажиллах хугацаагаа сонгоод <b>Эхлүүлэх</b> дарна. Таамаг SPY-ийн шууд ханш дээр ажиллана.</p></div>`;
 const s=summarize(L.steps),first=L.series[0]?.[1],lastP=L.series.at(-1)?.[1],cur=L.pending;
 const state=L.state?`<span class="q-state ${L.state}"><i></i>${MARKET[L.state]}</span>`:"";
 const trade=L.trade?`<span class="q-trade">Сүүлийн арилжаа ${fmtSec.format(new Date(L.trade))} УБ</span>`:"";
 const warn=L.state==="closed"?`<p class="q-warn">${icon("info",14)} Зах зээл хаалттай байгаа тул үнэ хөдлөхгүй. Ихэнх алхам «хэвээр» гарна. Үндсэн арилжаа УБ-ын цагаар 22:30–05:00 (зун 21:30–04:00).</p>`:
  L.state&&L.state!=="regular"?`<p class="q-warn">${icon("info",14)} ${MARKET[L.state]}: арилжаа цөөн тул богино алхамд үнэ өөрчлөгдөхгүй байх нь элбэг.</p>`:"";
 const hero=cur?`<div class="q-hero"><span>Дараагийн ${span(L.step)}-д SPY өсөх магадлал</span><b class="${cur.p>=0.5?"positive":"negative"}">${pct(cur.p)}</b><div class="prob-track"><i style="width:${(cur.p*100).toFixed(1)}%"></i></div><small>Буурах / хэвээр ${pct(1-cur.p)} · ${money(cur.price)}-аас тооцов</small></div>`:
  `<div class="q-hero"><span>${L.running?L.phase||"Бэлдэж байна…":"Ажиллаж дууслаа"}</span><b class="neutral">${L.running?"…":pct(s.accuracy)}</b><small>${L.running?"":"AI-ийн зөв таамаглалын хувь"}</small></div>`;
 const timers=L.running?`<div class="q-timers"><span>${icon("clock",14)} Дараагийн тооцоо <b id="q-next">—</b></span><span>Үлдсэн <b id="q-left">—</b></span></div>`:`<div class="q-timers"><span>${icon("check",14)} ${span(L.run)}-ийн ажиглалт дууслаа.</span></div>`;
 return `<div class="q-status">${state}${trade}</div>${warn}${L.note?`<p class="q-warn">${icon("info",14)} ${esc(L.note)}</p>`:""}
 <div class="q-live">${hero}${timers}</div>
 ${tiles([
  ["Алхам",`${s.judged+s.flats} / ${Math.max(0,Math.floor(L.run/L.step)-1)}`,"шалгагдсан таамаг"],
  ["AI зөв таамагласан",pct(s.accuracy),s.judged?`${s.hits} / ${s.judged} чиглэлтэй алхам`:"хүлээж байна","q-ai"],
  ["Өссөн / буурсан",`<span class="positive">▲ ${s.ups}</span> <span class="negative">▼ ${s.downs}</span>`,`хэвээр ${s.flats}`],
  ["SPY эхнээс хойш",`<span class="${tone(change(first,lastP))}">${signed(change(first,lastP))}</span>`,`${money(first)} → ${money(lastP)}`]
 ])}
 ${plot(L.series,L.steps)}
 ${stepTable(L.steps,{latestFirst:true,limit:200,seconds:true})}
 <p class="field-note">Загвар: сүүлийн 7 хоногийн 1 минутын ${num(L.trained,0)} алхмаар урьдчилан сурсан logistic regression. Алхам бүрийн бодит үр дүнгээс шууд суралцана. Хэвээр алхмыг зөв, буруугийн тоонд оруулахгүй. Таб далд байхад браузер хугацааг удаашруулж болно.</p>`;
}
function paintLive(){const out=document.getElementById("q-out");if(out&&q.mode==="live")out.innerHTML=liveOut();tickClock()}
function tickClock(){
 const L=q.live;if(!L.running)return;
 const next=document.getElementById("q-next"),left=document.getElementById("q-left");
 const now=Date.now(),due=L.t0+(L.k+1)*L.step*1000;
 if(next)next.textContent=Math.max(0,Math.ceil((due-now)/1000))+" сек";
 if(left){const sec=Math.max(0,Math.ceil((L.end-now)/1000));left.textContent=Math.floor(sec/60)+":"+String(sec%60).padStart(2,"0")}
}
async function liveStart(){
 const L=q.live;
 liveStop(false);
 Object.assign(L,{running:true,started:true,phase:"Минутын түүхээр загвар сургаж байна…",steps:[],series:[],x:[],pending:null,state:null,trade:null,note:"",misses:0,k:0,t0:Date.now(),end:Date.now()+L.run*1000});
 paintAll();
 const token=L.token=Symbol();
 try{
   const seg=grid(await loadBars("1m"),60,false),train=samples(seg);
   L.w=fit(train);L.trained=train.length;L.sigma=stepSigma(seg)*Math.sqrt(L.step/60);
 }catch{
   L.w=new Array(8).fill(0);L.trained=0;L.sigma=2.2e-4*Math.sqrt(L.step/60);
   L.note="Минутын түүх ачаалагдсангүй. Загвар 50%-иас эхэлж, алхам бүрээс суралцана.";
 }
 if(L.token!==token)return;
 // The run clock starts once the model is ready, so the first forecast lands exactly one step after the first price.
 L.t0=Date.now();L.end=L.t0+L.run*1000;L.phase="Эхний үнийг авч байна…";
 clearInterval(clock);clock=setInterval(tickClock,250);
 await liveSample(token);
 liveSchedule(token);
}
function liveSchedule(token){
 const L=q.live;if(L.token!==token||!L.running)return;
 const due=L.t0+(L.k+1)*L.step*1000;
 if(due>L.end+50){liveStop(true);return}
 timer=setTimeout(async()=>{L.k++;await liveSample(token);liveSchedule(token)},Math.max(0,due-Date.now()));
}
async function liveSample(token){
 const L=q.live;
 let quote=null;
 try{quote=await getJSON("/api/quick/price")}catch{}
 if(L.token!==token||!L.running)return;
 const now=Date.now();
 if(!quote){
   L.misses++;
   if(L.pending){L.pending.y=null;L.pending.hit=null;L.pending.end=now;L.pending.next=L.pending.price;L.pending.failed=true;L.pending=null}
   L.note="Нэг алхамд ханш авч чадсангүй. Тэр алхмыг алгаслаа.";
   paintLive();return;
 }
 L.state=quote.state;L.trade=quote.time;
 const price=quote.price;
 if(L.pending){
   const s=L.pending,move=price-s.price;
   s.next=price;s.end=now;s.y=move>0?1:move<0?0:null;s.hit=s.y===null?null:(s.p>=0.5)===(s.y===1);
   if(s.y!==null)learn(L.w,s.f,s.y);
   L.pending=null;
 }
 L.x.push(price);L.series.push([now,price]);
 const i=L.x.length-1;
 // Step k forecasts the move up to step k+1, so the last forecast is the one that resolves at the end of the run.
 if(i>=1&&(L.k+1)*L.step<=L.run){
   const f=featuresAt(L.x,i,L.sigma);
   L.pending={t:now,price,p:prob(L.w,f),f};L.steps.push(L.pending);
 }else if(i===0)L.phase=`Эхний үнэ ${money(price)}. ${span(L.step)}-ийн дараа таамаг гарна…`;
 paintLive();
}
function liveStop(finished=true){
 const L=q.live;
 clearTimeout(timer);clearInterval(clock);timer=clock=null;
 if(!L.running)return;
 L.running=false;L.token=null;
 if(L.pending){L.steps.pop();L.pending=null}
 if(finished!==false)paintAll();
}

/* ---------- replay ("Хугацаа сонгох") ---------- */
const resFor=step=>step<300?"1m":"5m";
function pastControls(){
 const P=q.past,src=bars[resFor(P.step)]?.bars,min=src?toInput(src[0][0]):"",max=src?toInput(src.at(-1)[0]+60):"";
 return `<div class="q-controls">
 <label>Эхлэх (УБ)<input type="datetime-local" id="q-from" value="${P.from?toInput(P.from):""}" min="${min}" max="${max}"></label>
 <label>Дуусах (УБ)<input type="datetime-local" id="q-to" value="${P.to?toInput(P.to):""}" min="${min}" max="${max}"></label>
 <label>Алхам<select id="q-past-step">${PAST_STEPS.map(s=>`<option value="${s}" ${P.step===s?"selected":""}>${span(s)}</option>`).join("")}</select></label>
 <button class="primary q-go" data-q="past-run" ${P.loading?"disabled":""}>${icon("chart",16)} Үр дүн харах</button></div>
 <div class="q-presets"><span>Түргэн сонголт:</span><button data-q="preset-1">Сүүлийн арилжааны өдөр</button><button data-q="preset-3">Сүүлийн 3 хоног</button><button data-q="preset-7">Сүүлийн 7 хоног</button>
 <label class="q-check"><input type="checkbox" id="q-regular" ${P.regular?"checked":""}> Зөвхөн үндсэн арилжааны цаг</label></div>
 <p class="field-note">1 минутын алхамд сүүлийн 7 хоногийн, бусад алхамд сүүлийн 60 хоногийн өгөгдөл бий. Загвар зөвхөн эхлэх цагаас <b>өмнөх</b> өгөгдлөөр сурна. Тэгээд алхам бүрийг таамаглаж, дараагийн үнэтэй тулгана.</p>`;
}
function pastOut(){
 const P=q.past;
 if(P.loading)return `<div class="q-empty">${icon("refresh",26)}<p>Өгөгдөл уншиж, загварыг ажиллуулж байна…</p></div>`;
 if(P.error)return `<p class="q-warn q-error">${icon("info",14)} ${esc(P.error)}</p>`;
 const r=P.result;if(!r)return `<div class="q-empty">${icon("calendar",28)}<p>Хугацаагаа сонгоод <b>Үр дүн харах</b> дарна.</p></div>`;
 const s=r.summary,c=change(s.start,s.end);
 const points=r.steps.map(x=>[x.t*1000,x.price]);if(r.steps.length)points.push([r.steps.at(-1).end*1000,r.steps.at(-1).next]);
 const steps=r.steps.map(x=>({...x,t:x.t*1000,end:x.end*1000}));
 return `<div class="q-status"><span class="q-range">${icon("calendar",14)} ${when(r.from*1000)} → ${when(r.to*1000)} УБ · ${span(r.step)} алхам · ${s.count} таамаг</span></div>
 ${tiles([
  ["SPY энэ хугацаанд",`<span class="${tone(c)}">${signed(c)}</span>`,`${money(s.start)} → ${money(s.end)}`],
  ["Дээд / доод",`${money(s.high)}`,`доод ${money(s.low)}`],
  ["Өссөн / буурсан алхам",`<span class="positive">▲ ${s.ups}</span> <span class="negative">▼ ${s.downs}</span>`,`хэвээр ${s.flats}`],
  ["AI зөв таамагласан",pct(s.accuracy),s.judged?`${s.hits} / ${s.judged} чиглэлтэй алхам`:"чиглэлтэй алхам алга","q-ai"],
  ["Харьцуулах суурь",pct(s.baseline),"давамгай чиглэлийг үргэлж таасан бол"],
  ["Сургалтын өгөгдөл",num(r.trained,0),"эхлэхээс өмнөх алхам"]
 ])}
 <p class="q-verdict">${icon("cpu",16)} ${verdict(s)}</p>
 ${plot(points,steps)}
 ${stepTable(steps,{latestFirst:false,limit:600})}`;
}
function presetRange(days){
 const P=q.past,src=bars["1m"]?.bars||bars["5m"]?.bars;if(!src)return;
 const end=src.at(-1)[0]+60;
 if(days===1){
   // The most recent finished-or-running regular session in the data.
   const reg=src.filter(b=>isRegular(b[0]));
   const lastDay=reg.length?etDay(reg.at(-1)[0]):null;
   const day=reg.filter(b=>etDay(b[0])===lastDay);
   if(day.length){P.from=day[0][0];P.to=day.at(-1)[0]+60;return}
 }
 P.to=end;P.from=end-days*86400;
 if(days>=7&&P.step<300)P.step=300;
}
const etDate=new Intl.DateTimeFormat("en-CA",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit"});
const etDay=sec=>etDate.format(new Date(sec*1000));
async function pastPrepare(){
 const P=q.past;if(P.ready||P.loading)return;
 P.loading=true;paintAll();
 try{await Promise.all([loadBars("1m"),loadBars("5m")]);presetRange(1);P.ready=true;P.loading=false;await pastRun()}
 catch(e){P.loading=false;P.error=e.message||"Өгөгдөл авч чадсангүй.";paintAll()}
}
async function pastRun(){
 const P=q.past;
 P.error="";P.result=null;
 if(!P.from||!P.to||P.to<=P.from){P.error="Эхлэх цаг дуусах цагаас өмнө байх ёстой.";paintAll();return}
 P.loading=true;paintAll();
 try{
   const res=resFor(P.step),src=await loadBars(res);
   if(P.from<src[0][0]-60)throw Error(res==="1m"?`1 минутын алхмын өгөгдөл ${when(src[0][0]*1000)}-аас эхэлнэ. Эхлэх цагаа хойшлуулах эсвэл 5+ минутын алхам сонгоно уу.`:`Өгөгдөл ${when(src[0][0]*1000)}-аас эхэлнэ.`);
   await new Promise(r=>setTimeout(r,20));
   const out=replay(src,{from:P.from,to:P.to,step:P.step,regularOnly:P.regular});
   if(!out.steps.length)throw Error("Энэ хугацаанд арилжаа алга. Амралтын өдөр эсвэл шөнийн цаг сонгосон байж магадгүй. Өөр хугацаа сонгох эсвэл «Зөвхөн үндсэн арилжааны цаг»-ийг унтраана уу.");
   P.result={...out,from:P.from,to:P.to,step:P.step};
 }catch(e){P.error=e.message}
 P.loading=false;paintAll();
}

/* ---------- panel ---------- */
function quickPanel(){
 const live=q.mode==="live";
 return `<section class="panel quick" id="quick" aria-label="Хугацааны таамаг"><div class="panel-cap"><h2>${icon("clock",18)}Хугацааны таамаг</h2><span class="unit-chip">SPY · ${live?span(q.live.step):span(q.past.step)}</span></div>
 <div class="q-head"><div><b>Хэдий хугацааг таамаглах вэ?</b><small>Богино хугацааны машин сургалтын загвар SPY-ийн дараагийн алхам өсөх эсэхийг таамаглана.</small></div>
 <span class="period q-mode" role="group" aria-label="Горим"><button data-q="mode-live" class="${live?"active":""}" aria-pressed="${live}">${icon("bolt",14)} Одоо</button><button data-q="mode-past" class="${!live?"active":""}" aria-pressed="${!live}">${icon("calendar",14)} Хугацаа сонгох</button></span></div>
 <div class="q-body">${live?liveControls():pastControls()}<div id="q-out">${live?liveOut():pastOut()}</div></div></section>`;
}
function paintAll(){const el=document.getElementById("quick");if(el){el.outerHTML=quickPanel();tickClock()}}
function quickClick(el){
 const a=el.dataset.q;
 if(a==="mode-live"){q.mode="live";paintAll()}
 if(a==="mode-past"){q.mode="past";paintAll();pastPrepare()}
 if(a==="live-start")liveStart();
 if(a==="live-stop")liveStop(true);
 if(a==="past-run")pastRun();
 if(a?.startsWith("preset-")){presetRange(Number(a.slice(7)));pastRun()}
}
function quickChange(t){
 const L=q.live,P=q.past;
 if(t.id==="q-live-step"){L.step=Number(t.value);if(L.run<2*L.step)L.run=RUNS.find(s=>s>=2*L.step);paintAll()}
 if(t.id==="q-live-run"){L.run=Number(t.value);paintAll()}
 if(t.id==="q-past-step"){P.step=Number(t.value);paintAll()}
 if(t.id==="q-from")P.from=fromInput(t.value);
 if(t.id==="q-to")P.to=fromInput(t.value);
 if(t.id==="q-regular")P.regular=t.checked;
}
const quickRunning=()=>q.live.running;
export {quickPanel,quickClick,quickChange,quickRunning,tickClock};
