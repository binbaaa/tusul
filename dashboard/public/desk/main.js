import {icon,esc,mark,ticker,delta,percent,sign,num,shortDate,ubTime} from "./view.js";
import {frame,watchList,marketTable,body} from "./board.js";
import {at,api,route,STATIC} from "./site.js";
import {bindChart} from "./chart.js";
import {quickClick,quickChange,tickClock} from "./horizon.js";
import {openChat,closeChat,ask,paintChat,setKey,readStatus,chatState} from "./chat.js";
const root=document.querySelector("#desk");
const $=s=>document.querySelector(s);
let pins=["SPY","NVDA","BTC"];
try{const saved=JSON.parse(localStorage.getItem("talbar.pins"));if(Array.isArray(saved))pins=saved.filter(x=>typeof x==="string").slice(0,18)}catch{}
const state={page:"overview",selected:"SPY",range:"3",style:"candle",filter:"all",sort:"default",rows:[],forecast:null,pins,busy:false,checked:null};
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
 $("#clock").innerHTML=icon("clock",14)+" УБ <b>"+ubTime(Date.now())+"</b>";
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
 // The optional extension reads only this dedicated SPY forecast after a user gesture.
 let bridge=$("#talbar-forecast");
 if(!bridge){bridge=document.createElement("script");bridge.type="application/json";bridge.id="talbar-forecast";document.body.append(bridge)}
 bridge.textContent=JSON.stringify(state.forecast);
 document.dispatchEvent(new Event("talbar-forecast-updated"));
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
   state.rows=data.rows;state.checked=data.checked;state.forecast=data.forecast;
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
 if(STATIC){modal("AI холболт",`<p>Энэ GitHub Pages хувилбар сервергүй тул NVIDIA-гийн хэлний загварт холбогдохгүй. Туслах самбарын ханш, SPY-ийн таамгаас тоон тойм гаргана.</p><p>Хэлний загвараар хариулт авах бол dashboard-ыг компьютер дээрээ <code>node market/local.mjs</code>-ээр ажиллуулна.</p>`);return}
 const k=chatState();
 modal("AI холболт",`<div class="provider"><span class="bot-avatar">${icon("cpu")}</span><div><b>NVIDIA NIM</b><small>Nemotron 3.5 Lightning</small></div></div><p>Асуулт, самбарын ханш болон SPY-ийн тооцоог NVIDIA-д илгээж Монгол хэлээр тайлбар авна.</p>
 <form id="key-form"><label for="nim-key">NVIDIA API түлхүүр</label><input type="password" id="nim-key" placeholder="nvapi-…" autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="1000" required>
 <small class="field-note">${k.personal?"Энэ табад түлхүүр оруулсан.":k.server?"Серверийн түлхүүр тохируулсан.":"Түлхүүрийг зөвхөн энэ таб нээлттэй хугацаанд санана."}</small><div class="modal-actions"><a href="https://build.nvidia.com/settings/api-keys" target="_blank" rel="noreferrer">Түлхүүр авах ${icon("external",13)}</a><button class="primary" type="submit">Түлхүүр ашиглах</button></div></form>
 ${k.personal?'<button class="text-btn" data-do="forget-key">Табын түлхүүрийг арилгах</button>':""}`);
}
function sources(){
 modal("Ханшийн эх сурвалж",`<div class="source-items">
 <div><b>Хувьцаа, SPY · Yahoo Finance</b><p>АНУ-ын үндсэн арилжааны өдрийн нээлт, дээд, доод, сүүлийн үнэ, хэмжээ. Өөрчлөлтийг өмнөх хаалттай харьцуулна.</p><a href="https://finance.yahoo.com/quote/SPY/history/" target="_blank" rel="noreferrer">SPY ханш ${icon("external",13)}</a></div>
 <div><b>Койн · Coinbase Exchange</b><p>USD хосын өдрийн лаа. Өдөр UTC 00:00-д эхэлнэ. Өөрчлөлт нь өмнөх UTC өдрийн хаалттай харьцуулсан дүн.</p><a href="https://docs.cdp.coinbase.com/api-reference/exchange-api/rest-api/products/get-product-candles" target="_blank" rel="noreferrer">Coinbase өгөгдөл ${icon("external",13)}</a></div>
 <div><b>Валют · Frankfurter</b><p>Нэг нэгж гадаад валют хэдэн төгрөгтэй тэнцэхийг харуулна. Өдрийн лавлах ханшид биржийн нээлт байдаггүй тул өмнөх ажиглалтыг суурь болгов.</p><a href="https://frankfurter.dev/currencies/mnt/" target="_blank" rel="noreferrer">MNT ханш ${icon("external",13)}</a></div></div>
 <p class="field-note">${STATIC?"Энэ GitHub Pages хувилбарт ханшийг ойролцоогоор 10–15 минут тутам шинэчилнэ. «Хугацааны таамаг»-ийн «Одоо» горим зөвхөн компьютер дээр ажиллуулахад ажиллана.":"Самбар нээлттэй үед 5 минут тутам ханшаа шалгана."} Эх сурвалж саатвал сүүлд авсан огноотой өгөгдлийг харуулна.${state.checked?" Сүүлд шалгасан цаг (УБ) "+ubTime(state.checked)+".":""}</p>`);
}
function info(){
 modal("SPY-ийн загварууд",`<p>Төслийн 10 загвараас 2014–2016 оны 750 өдрийн шалгалтад өсөх өдрийг бусдаас ялгах оноо (AUC) хамгийн өндөр гурвыг оруулсан.</p>
 <div class="model-facts">${(state.forecast?.models||[]).map(m=>`<div><b>${esc(m.name)}</b><span>AUC ${num(m.auc,2)}%</span></div>`).join("")}</div><p>Загварууд 2012 он дуусталх SPY өгөгдлөөр сурсан. 2013 оны өгөгдлөөр магадлалыг тохируулсан. Хамгийн сүүлийн <strong>хаагдсан</strong> өдрийн үнэ, хэмжээ дээр тухайн загвар тус бүрийг ажиллуулна.</p><p>«Өсөх» гэдэг нь дараагийн өдрийн нээлтээс таван арилжааны өдрийн дараах нээлт өндөр байхыг хэлнэ. Үлдсэн хувь нь буурах эсвэл хэвээр байх магадлал.</p>`);
}
function overlay(){
 modal("SPY-ийн таамгийг таб дээр харуулах",`<p>Chrome эсвэл Edge дээр жижиг өргөтгөл суулгаад гурван магадлалыг SPY-ийн графикийн баруун дээд буланд харуулна.</p><ol class="steps">
 <li><a href="${at("desk/talbar-tab.zip")}" download>Өргөтгөл татах ${icon("download",14)}</a>. ZIP-ийг бүрэн задлаарай.</li>
 <li><code>chrome://extensions</code> эсвэл <code>edge://extensions</code> дотор Developer mode асааж, <b>Load unpacked</b> дээр дарж задалсан хавтсаа сонгоно.</li>
 <li>Энэ самбар дээр өргөтгөлийн дүрсийг дарж <b>Таамаг холбох</b> товчийг сонгоно.</li>
 <li><a href="https://finance.yahoo.com/quote/SPY/chart/" target="_blank" rel="noreferrer">SPY график ${icon("external",13)}</a> эсвэл TradingView-ийн SPY табаа нээгээд өргөтгөлөөс 5, 15, 30 минутаа сонгож <b>Эхлүүлэх</b> дарна.</li></ol>
 <p class="field-note">Тухайн табын хаяг, гарчгаар SPY-г танина. График солигдох, хугацаа дуусах эсвэл «Зогсоох» үед ажиглалт дуусна.</p>`);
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
   if(action==="sources")sources();
   if(action==="model-info")info();
   if(action==="overlay")overlay();
   if(action==="close-modal")closeModal();
   if(action==="chat")openChat();
   if(action==="close-chat")closeChat();
   if(action==="forget-key"){setKey("");paintChat();closeModal();toast("Табын түлхүүрийг арилгалаа.")}
 });
 root.addEventListener("change",e=>{if(e.target.closest("#quick")){quickChange(e.target);return}if(e.target.id==="market-sort"){state.sort=e.target.value;$("#market-table").outerHTML=marketTable(state)}});
 root.addEventListener("submit",e=>{
   if(e.target.id==="chat-form"){e.preventDefault();ask($("#chat-q").value,state)}
   if(e.target.id==="key-form"){e.preventDefault();const value=$("#nim-key").value.trim();if(!value)return;setKey(value);$("#nim-key").value="";closeModal();paintChat();toast("Түлхүүрийг энэ табад тохирууллаа.")}
 });
 window.addEventListener("popstate",()=>{readUrl();render()});
 document.addEventListener("keydown",e=>{
   if(e.key==="Escape"&&!$("#desk-dialog").open){document.body.classList.remove("menu-open");if(!$("#chat-panel").hidden)closeChat()}
   if(e.key==="/"&&!e.ctrlKey&&!e.metaKey&&!$("#desk-dialog").open&&!/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName)){e.preventDefault();openSearch()}
 });
 readStatus().then(paintChat);refresh(false);
 setInterval(headerClock,30000);
 setInterval(()=>{if(!document.hidden)refresh(false)},300000);
}
start();

