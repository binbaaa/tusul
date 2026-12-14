import {icon,esc,mark,ticker,delta,percent,sign,num,shortDate,ubClock,livePatch} from "./view.js";
import {frame,watchList,marketTable,body,detailSessions} from "./board.js";
import {at,api,route,STATIC} from "./site.js";
import {bindChart,refreshChart} from "./chart.js";
import {quickClick,quickChange,tickClock,plotTip} from "./horizon.js";
import {tipMove,tipHide,tipRefresh} from "./tip.js";
import {startLive} from "./live.js";
import {openChat,closeChat,ask,paintChat,setConfig,readStatus,chatState} from "./chat.js";
import {PROVIDERS} from "./ai.js";
const root=document.querySelector("#desk");
const $=s=>document.querySelector(s);
let pins=["SPY","NVDA","BTC"];
try{const saved=JSON.parse(localStorage.getItem("talbar.pins"));if(Array.isArray(saved))pins=saved.filter(x=>typeof x==="string").slice(0,18)}catch{}
const state={page:"overview",selected:"SPY",range:"3",style:"candle",filter:"all",sort:"default",rows:[],forecast:null,pins,busy:false};
let previousFocus,toastTimer;
function toast(text){const t=$("#toast");t.textContent=text;t.hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>{t.hidden=true},4100)}
function readUrl(){
 state.page=route()==="analysis"?"analysis":"overview";
 const id=new URLSearchParams(location.search).get("symbol");
 state.selected=state.rows.some(r=>r.id===id)?id:"SPY";
}
function navigate(page,id=state.selected){
 if(!state.rows.some(r=>r.id===id))id="SPY";
 state.page=page;state.selected=id;document.body.classList.remove("menu-open");
 const url=at(page==="analysis"?"analysis":"")+(id==="SPY"?"":"?symbol="+encodeURIComponent(id));
 if(location.pathname+location.search!==url)history.pushState({}, "",url);
 render();window.scrollTo(0,0);
}
function headerClock(){
 const c=$("#clock");if(c)c.innerHTML=icon("clock",14)+" УБ <b>"+ubClock(Date.now())+"</b>";
}
// A second's new trades: rewrite only the moved values, the chart and an open hover box.
function liveTick(ids){
 if(!ids.length||!state.rows.length)return;
 livePatch(state.rows,ids);
 if(ids.includes(state.selected)){
   refreshChart();
   const s=$(".panel.sessions"),row=state.rows.find(r=>r.id===state.selected);
   if(s&&row)s.outerHTML=detailSessions(row);
 }
 tipRefresh();
}
function render(){
 if(!state.rows.length)return;
 $("#crumb-current").textContent=state.page==="analysis"?"Шинжилгээ":"Зах зээл";
 document.title=(state.page==="analysis"?state.selected+" · Хөрөнгийн шинжилгээ":"Зах зээлийн тойм")+" | Talbar";
 document.querySelectorAll(".nav-item[data-page]").forEach(el=>{const on=el.dataset.page===state.page;el.classList.toggle("active",on);if(on)el.setAttribute("aria-current","page");else el.removeAttribute("aria-current")});
 $("#watch").innerHTML=watchList(state);
 $("#content").innerHTML=body(state);
 const row=state.rows.find(r=>r.id===state.selected);
 bindChart($("#chartbox"),row,state.range,state.style,state.page==="analysis");
 tickClock();
 // The extension can read this SPY forecast from a dashboard tab («Энэ самбарын таамгийг ашиглах»).
 let bridge=$("#talbar-forecast");
 if(!bridge){bridge=document.createElement("script");bridge.type="application/json";bridge.id="talbar-forecast";document.body.append(bridge)}
 bridge.textContent=JSON.stringify(state.forecast);
}
async function refresh(announce=true){
 if(state.busy)return;
 state.busy=true;
 const button=$("#refresh");if(button){button.disabled=true;button.classList.add("spinning");button.querySelector("span").textContent="Уншиж байна"}
 try{
   const res=await fetch(api("/api/market"),{cache:"no-store",signal:AbortSignal.timeout(27500)});
   if(!res.ok)throw Error("feed");
   const data=await res.json();
   if(!data.rows?.length)throw Error("empty");
   state.rows=data.rows;state.forecast=data.forecast;
   if(announce){const n=data.rows.filter(r=>!r.archived).length;toast(n?`${n}/${data.rows.length} хөрөнгийн өгөгдлийг эх сурвалжаас шалгалаа.`:"Шууд эх сурвалж түр холбогдохгүй байна. Хадгалсан ханшийг харуулж байна.")}
 }catch{
   state.rows=state.rows.map(r=>({...r,archived:true}));
   if(announce)toast("Холболт амжилтгүй. Сүүлд авсан ханшийг огноотой нь харуулж байна.");
 }finally{state.busy=false;render()}
}
function searchResults(query=""){
 const str=query.toLocaleLowerCase().trim();
 const rows=state.rows.filter(r=>(ticker(r)+" "+r.name+" "+r.venue).toLocaleLowerCase().includes(str));
 return rows.length?rows.map(r=>`<button class="search-hit" data-detail="${r.id}">${mark(r,true)}<span><b>${ticker(r)}</b><small>${esc(r.name)}</small></span><strong class="${sign(delta(r))}">${percent(delta(r))}</strong></button>`).join(""):'<p class="empty">Тохирох хөрөнгө олдсонгүй.</p>';
}
function modal(title,html){
 const dlg=$("#desk-dialog");
 if(!dlg.open)previousFocus=document.activeElement;
 dlg.innerHTML=`<div class="modal-head"><h2 id="dialog-heading">${title}</h2><button class="icon-button" data-do="close-modal" aria-label="Хаах">${icon("close",18)}</button></div><div class="modal-body">${html}</div>`;
 if(!dlg.open)dlg.showModal();
}
function closeModal(){const dlg=$("#desk-dialog");if(dlg.open)dlg.close()}
function openSearch(){
 modal("Хөрөнгө хайх",`<div class="lookup">${icon("search",17)}<input id="find-asset" placeholder="SPY, Bitcoin, юань…" aria-label="Хөрөнгийн нэр эсвэл тэмдэг"></div><div id="search-results">${searchResults()}</div>`);
 $("#find-asset").oninput=e=>{$("#search-results").innerHTML=searchResults(e.target.value)};
 $("#find-asset").onkeydown=e=>{if(e.key==="Enter")$("#search-results button")?.click()};$("#find-asset").focus();
}
function settings(){
 const {cfg,server}=chatState(),c=cfg||{provider:"openai",base:PROVIDERS.openai.base,model:PROVIDERS.openai.model},p=PROVIDERS[c.provider];
 const note=cfg?"Холбосон: "+PROVIDERS[cfg.provider].name+" · "+cfg.model+(cfg.remember?" (энэ төхөөрөмж дээр хадгалсан)":" (энэ таб хаагдтал)")+".":server?"Сервер NVIDIA түлхүүртэй. Өөр үйлчилгээ холбож болно.":"Түлхүүр зөвхөн таны хөтчид хадгалагдана.";
 modal("AI холболт",`<p>OpenAI, Claude, Gemini, OpenRouter, Groq, DeepSeek, Mistral, Ollama, эсвэл OpenAI-тэй нийцтэй дурын API-г холбож болно. Асуулт, самбарын ханш, SPY-ийн тооцоог таны сонгосон үйлчилгээ рүү ${STATIC?"хөтчөөс шууд":"энэ компьютерийн серверээр дамжуулан"} илгээнэ.</p>
 <form id="key-form" class="ai-form"><label for="ai-provider">Үйлчилгээ</label><select id="ai-provider">${Object.entries(PROVIDERS).map(([id,v])=>`<option value="${id}" ${id===c.provider?"selected":""}>${esc(v.name)}${STATIC&&v.serverOnly?" (зөвхөн компьютер дээр)":""}</option>`).join("")}</select>
 <label for="ai-base">API хаяг</label><input id="ai-base" value="${esc(c.base)}" placeholder="https://…/v1" autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="300">
 <label for="ai-model">Загвар</label><input id="ai-model" value="${esc(c.model)}" placeholder="загварын нэр" autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="120">
 <label for="ai-key">API түлхүүр</label><input type="password" id="ai-key" placeholder="${cfg?.key?"Хадгалсан түлхүүрээ хэвээр үлдээх бол хоосон орхино":"Түлхүүрээ буулгана"}" autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="1000">
 <label class="ai-remember"><input type="checkbox" id="ai-remember" ${cfg?.remember?"checked":""}> Энэ төхөөрөмж дээр санах</label>
 <small class="field-note" id="ai-note">${esc(note)}</small><div class="modal-actions"><a id="ai-keys" href="${esc(p.keys||"#")}" ${p.keys?"":"hidden"} target="_blank" rel="noreferrer">Түлхүүр авах ${icon("external",13)}</a><button class="button" type="submit">Холбох</button></div></form>
 ${cfg?'<button class="text-btn" data-do="forget-key">Холболтыг арилгах</button>':""}`);
}
function info(){
 const e=state.forecast?.evaluation,pc=v=>(v>=0?"+":"−")+num(Math.abs(v)*100,1)+"%";
 modal("SPY-ийн загварууд",`<p>Төслийн 10 загварыг 162 тохиргоогоор (3 өөр сургалтын цонх) 2003 оноос хойш жил бүр walk-forward аргаар шалгаж, сүүлийн 5 жилийн үр дүнгээр (Brier, log-loss, AUC, accuracy, жишгийг давсан жил) эрэмбэлэн шилдэг гурвыг сонгосон. Дэлгэрэнгүй: <a href="https://github.com/binbaaa/tusul/blob/main/ml/README.md" target="_blank" rel="noreferrer">ml/README.md</a>.</p>
 <div class="model-facts">${(state.forecast?.models||[]).map(m=>`<div><b>${esc(m.name)}</b><span>AUC ${num(m.auc,1)}% · ${m.beat}/5 жил жишгийг давсан</span></div>`).join("")}</div>
 ${e?`<p><b>Шударга дүгнэлт:</b> жишиг нь «SPY түүхэнд 5 өдрийн дараа ${num(e.baseline*100,1)}% тохиолдолд өссөн» гэсэн энгийн давтамж. Жил бүр дахин сонгох журмаар ${e.rolling.first}–${e.rolling.last} онд загварууд жишгийг ${e.rolling.years} жилээс зөвхөн ${e.rolling.beat}-д давсан. Хөндөгдөөгүй ${e.holdout.first}–${e.holdout.last} онд Brier skill ${pc(e.holdout.bss)} (95% интервал ${pc(e.holdout.lo)} … ${pc(e.holdout.hi)}). Иймээс эдгээр магадлал жишгээс илүү мэдээлэл агуулдаг нь батлагдаагүй.</p>`:""}
 <p>Загварууд ${e?e.data_last+" хүртэлх":""} SPY өгөгдлөөр сурсан, магадлалыг сүүлийн 3 жилийн walk-forward оноогоор тохируулсан. Хамгийн сүүлийн <strong>хаагдсан</strong> өдрийн үнэ, хэмжээ дээр тухайн загвар тус бүрийг ажиллуулна.</p><p>«Өсөх» гэдэг нь дараагийн өдрийн нээлтээс таван арилжааны өдрийн дараах нээлт өндөр байхыг хэлнэ. Үлдсэн хувь нь буурах эсвэл хэвээр байх магадлал.</p>`);
}
function overlay(){
 modal("SPY-ийн таамгийг таб дээр харуулах",`<p>Chrome эсвэл Edge дээр жижиг өргөтгөл суулгаад гурван загварын магадлалыг SPY-ийн графикийн баруун дээд буланд харуулна. Суулгасны дараа юу ч асаах, холбох шаардлагагүй.</p><ol class="steps">
 <li><a href="${at("desk/talbar-tab.zip")}" download>Өргөтгөл татах ${icon("download",14)}</a>. ZIP-ийг бүрэн задлаарай.</li>
 <li><code>chrome://extensions</code> эсвэл <code>edge://extensions</code> дотор Developer mode асааж, <b>Load unpacked</b> дээр дарж задалсан хавтсаа (дотор нь <code>manifest.json</code> байгаа) сонгоно. Өмнөх хувилбар суулгасан бол эхлээд түүнийгээ <b>Remove</b> хийнэ.</li>
 <li><a href="https://finance.yahoo.com/quote/SPY/chart/" target="_blank" rel="noreferrer">Yahoo-ийн SPY график ${icon("external",13)}</a> эсвэл TradingView-ийн SPY табыг нээхэд таамаг баруун дээд буланд шууд гарч ирнэ.</li>
 <li>Тэр буланд <b>Одоо · хугацааны таамаг</b> хэсэгт цаг, минут, секундээ бичээд <b>Эхлүүлэх</b> дарвал энэ самбарын «Хугацааны таамаг» тооцож эхэлнэ (самбар хаалттай бол арын табд нээгдэнэ). Үр дүн нь графикийн буланд гарна. Самбар дээр шууд эхлүүлсэн тооцоо ч тэнд харагдана. Өргөтгөл болон «Одоо» хамт асаж, хамт унтарна.</li></ol>
 <p class="field-note">Хөтөч өргөтгөлийг вэб хуудаснаас шууд суулгахыг зөвшөөрдөггүй тул суулгах алхмыг нэг удаа гараар хийнэ. Өргөтгөл таамгийг нийтэлсэн самбараас шууд уншдаг. Өргөтгөлийн дүрсийг дарж харуулах хугацааг сонгох, автоматаар харуулахыг унтраах боломжтой.</p>`);
}
function togglePin(id){
 state.pins=state.pins.includes(id)?state.pins.filter(k=>k!==id):[...state.pins,id];
 try{localStorage.setItem("talbar.pins",JSON.stringify(state.pins))}catch{}
 const focus=document.activeElement;
 render();if(focus?.dataset.pin)Array.from(document.querySelectorAll("[data-pin]")).find(el=>el.dataset.pin===id)?.focus({preventScroll:true});
}
async function start(){
 try{
   const [sr,fr]=await Promise.all([fetch(at("desk/snapshot.json")),fetch(at("desk/forecast.json"))]);
   if(!sr.ok||!fr.ok)throw Error("archive");
   state.rows=await sr.json();state.forecast=await fr.json();
 }catch{
   try{const r=await fetch(api("/api/market"));if(!r.ok)throw Error();const d=await r.json();state.rows=d.rows;state.forecast=d.forecast}
   catch{root.innerHTML='<p class="boot">Ханшийг уншиж чадсангүй. <button onclick="location.reload()">Дахин ачаалах</button></p>';return}
 }
 readUrl();root.innerHTML=frame();render();headerClock();
 if(location.hash==="#quick")setTimeout(()=>$("#quick")?.scrollIntoView({block:"start"}),50);
 $("#desk-dialog").addEventListener("close",()=>previousFocus?.focus?.({preventScroll:true}));
 $("#desk-dialog").addEventListener("click",e=>{if(e.target===e.currentTarget){const b=e.currentTarget.getBoundingClientRect();if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)closeModal()}});
 root.addEventListener("click",e=>{
   const el=e.target.closest("a,button");if(!el||el.disabled)return;
   const p=el.dataset;
   if(p.detail){closeModal();navigate("analysis",p.detail);return}
   if(p.jump){if(e.ctrlKey||e.metaKey)return;e.preventDefault();navigate("analysis","SPY");document.getElementById(p.jump)?.scrollIntoView({behavior:"smooth",block:"start"});return}
   if(p.q){quickClick(el);return}
   if(p.page){if(e.ctrlKey||e.metaKey)return;e.preventDefault();navigate(p.page,p.page==="overview"?"SPY":state.selected);return}
   if(p.chart){state.selected=p.chart;history.replaceState({},"",at("")+"?symbol="+p.chart);render();return}
   if(p.filter){state.filter=p.filter;$("#market-table").outerHTML=marketTable(state);return}
   if(p.pin){togglePin(p.pin);return}
   if(p.range||p.style){if(p.range)state.range=p.range;if(p.style)state.style=p.style;render();return}
   if(p.ask){ask(p.ask,state);return}
   const action=p.do;
   if(action==="refresh")refresh();
   if(action==="search")openSearch();
   if(action==="menu")document.body.classList.toggle("menu-open");
   if(action==="settings")settings();
   if(action==="model-info")info();
   if(action==="overlay")overlay();
   if(action==="close-modal")closeModal();
   if(action==="chat")openChat();
   if(action==="close-chat")closeChat();
   if(action==="forget-key"){setConfig(null);paintChat();closeModal();toast("AI холболтыг арилгалаа.")}
 });
 // The forecast plot is redrawn often, so its hover is handled here for whatever plot is shown.
 root.addEventListener("pointermove",e=>{
   const p=e.target.closest?.(".q-plot");if(!p)return;
   const r=p.getBoundingClientRect(),f=Math.max(0,Math.min(1,(e.clientX-r.left)/r.width)),c=p.querySelector(".q-cursor");
   if(c){c.hidden=false;c.style.left=(f*100)+"%"}
   tipMove(e,()=>plotTip(f));
 });
 root.addEventListener("pointerout",e=>{
   const p=e.target.closest?.(".q-plot");if(!p||p.contains(e.relatedTarget))return;
   const c=p.querySelector(".q-cursor");if(c)c.hidden=true;tipHide();
 });
 root.addEventListener("change",e=>{if(e.target.closest("#quick")){quickChange(e.target);return}
   if(e.target.id==="ai-provider"){const p=PROVIDERS[e.target.value];$("#ai-base").value=p.base;$("#ai-model").value=p.model;const a=$("#ai-keys");a.hidden=!p.keys;a.href=p.keys||"#";return}if(e.target.id==="market-sort"){state.sort=e.target.value;$("#market-table").outerHTML=marketTable(state)}});
 root.addEventListener("submit",e=>{
   if(e.target.id==="chat-form"){e.preventDefault();ask($("#chat-q").value,state)}
   if(e.target.id==="key-form"){
     e.preventDefault();
     const old=chatState().cfg,provider=$("#ai-provider").value;
     // An empty key field keeps the saved key of the same service.
     const key=$("#ai-key").value.trim()||(old?.provider===provider?old.key:"");
     try{const c=setConfig({provider,base:$("#ai-base").value,model:$("#ai-model").value,key,remember:$("#ai-remember").checked});closeModal();paintChat();toast("AI холбогдлоо: "+PROVIDERS[c.provider].name+" · "+c.model)}
     catch(err){const n=$("#ai-note");n.textContent=err.message;n.classList.add("error")}
   }
 });
 window.addEventListener("popstate",()=>{readUrl();render()});
 document.addEventListener("keydown",e=>{
   if(e.key==="Escape"&&!$("#desk-dialog").open){document.body.classList.remove("menu-open");if(!$("#chat-panel").hidden)closeChat()}
   if(e.key==="/"&&!e.ctrlKey&&!e.metaKey&&!$("#desk-dialog").open&&!/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName)){e.preventDefault();openSearch()}
 });
 readStatus().then(paintChat);refresh(false);
 setInterval(headerClock,1000);
 startLive(state,liveTick);
 setInterval(()=>{if(!document.hidden)refresh(false)},300000);
}
start();

