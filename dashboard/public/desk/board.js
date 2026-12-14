import {quickPanel} from "./horizon.js";
import {at} from "./site.js";
import {icon,esc,last,previous,delta,num,price,percent,sign,badge,ticker,typeName,mark,shortDate,ubTime,groupLabel,comparison,isOld,spark,liveTag} from "./view.js";
function frame(){
  return `<div class="layout"><aside class="rail" id="rail">
    <a href="${at("")}" class="brand" data-page="overview" aria-label="Талбарын нүүр"><img src="${at("desk/favicon.svg")}" width="37" height="37" alt=""><strong>Talbar<span>.</span></strong></a>
    <nav aria-label="Үндсэн цэс"><div class="rail-label">Ажлын талбар</div>
    <a href="${at("")}" class="nav-item" data-page="overview">${icon("overview")} Зах зээлийн тойм</a>
    <a href="${at("analysis")}" class="nav-item" data-page="analysis">${icon("candles")} Хөрөнгийн шинжилгээ</a>
    <a href="${at("analysis")}#quick" class="nav-item" data-jump="quick">${icon("clock")} Хугацааны таамаг</a></nav>
    <section class="watch"><div class="rail-label">Ажиглах жагсаалт <button class="icon-button tiny" data-do="search" aria-label="Хөрөнгө хайх">${icon("search",14)}</button></div><div id="watch"></div></section>
    <div class="rail-bottom"><button class="nav-item" data-do="settings">${icon("key")} AI холболт</button>
    <div class="rail-foot">${icon("layers",16)} <span>DS-2203 <small>Сургалтын төсөл</small></span></div></div></aside>
    <div class="workspace"><header class="topbar"><div class="crumb"><button class="icon-button mobile-menu" data-do="menu" aria-label="Цэс нээх">${icon("menu")}</button>${icon("overview",16)}<span>Ажлын талбар</span><b>/</b><strong id="crumb-current">Зах зээл</strong></div>
    <div class="top-actions"><button class="search-trigger" data-do="search">${icon("search",16)} <span>Хөрөнгө хайх</span><kbd>/</kbd></button><span class="time" id="clock"></span></div></header>
    <main id="content" tabindex="-1"></main><footer class="page-foot"><span>Talbar · DS-2203</span></footer></div></div>
    <button class="chat-launch" data-do="chat" aria-label="AI туслах нээх">${icon("spark",20)} <span>AI туслах</span></button><section id="chat-panel" class="chat-panel" aria-label="AI туслах" hidden></section>
    <dialog id="desk-dialog" aria-labelledby="dialog-heading"></dialog><div id="toast" class="toast" role="status" hidden></div><button class="rail-scrim" data-do="menu" aria-label="Цэс хаах"></button>`;
}
function watchList(state){
  const list=state.pins.map(id=>state.rows.find(r=>r.id===id)).filter(Boolean);
  return list.length?list.map(r=>`<button class="watch-item" data-detail="${r.id}">${mark(r,true)}<b>${ticker(r)}</b><span class="${sign(delta(r))}" data-live="${r.id}|pct">${percent(delta(r))}</span></button>`).join(""):`<p class="watch-empty">Хүснэгтийн одон дээр дарж хөрөнгө нэмнэ.</p>`;
}
function tile(r,selected){
 const b=last(r),change=delta(r);
 return `<button class="quote-card ${selected===r.id?"chosen":""}" data-chart="${r.id}" aria-pressed="${selected===r.id}" title="${esc(r.name)} · ${shortDate(b[0])}"><span class="quote-head">${mark(r,true)}<b>${ticker(r)}</b><span class="type">${typeName[r.kind]}</span></span>
 <span class="quote-mid"><strong data-live="${r.id}|price">${price(r)}</strong></span><span class="quote-low">${badge(change,r.id)}${spark(r,true,true)}</span>
 <span class="quote-open">${groupLabel(r)} <b data-live="${r.id}|cmp">${price(r,comparison(r))}</b></span></button>`;
}
function titlebar(state,detail){
 const archived=state.rows.filter(r=>r.archived || isOld(r)).length;
 const status=archived===state.rows.length?"Хадгалсан ханш":archived?"Холимог ханш":"Эх сурвалжтай холбогдсон";
 return `<section class="titlebar"><div><div class="status"><i class="${archived?"amber":""}"></i>${status}</div><h1>${detail?"Хөрөнгийн шинжилгээ":"Зах зээлийн тойм"}</h1></div><div class="title-actions">${detail?`<button class="quiet-button" data-do="search">${icon("search",15)} Хөрөнгө сонгох</button>`:""}<button id="refresh" class="button" data-do="refresh" ${state.busy?"disabled":""}>${icon("refresh",16)}<span>${state.busy?"Уншиж байна":"Шинэчлэх"}</span></button></div></section>`;
}
function plotCard(r,state,detail){
 const line=state.style==="line"||r.kind==="fx",d=delta(r);
 return `<section class="panel plot"><div class="panel-cap"><h2>${icon("activity",18)}Үнийн график</h2>${detail?`<button class="text-btn" data-pin="${r.id}">${icon("star",15)} ${state.pins.includes(r.id)?"Жагсаалтаас хасах":"Ажиглах"}</button>`:`<button class="icon-button" data-detail="${r.id}" title="Дэлгэрэнгүй шинжилгээ" aria-label="Дэлгэрэнгүй шинжилгээ">${icon("expand",16)}</button>`}</div>
 <div class="plot-summary"><div class="plot-asset">${mark(r)}<div><strong>${ticker(r)}</strong><small>${esc(r.name)} · ${r.venue}</small></div></div><div class="plot-value"><b data-live="${r.id}|price">${price(r)}</b>${badge(d,r.id)}</div></div>
 <div class="plot-tools"><span class="period">${["1","3","all"].map((t,i)=>`<button ${state.range===t?'class="active"':""} data-range="${t}" aria-pressed="${state.range===t}">${["1 сар","3 сар","Бүгд"][i]}</button>`).join("")}</span>
 <span class="style-switch"><button class="${line?"on":""}" data-style="line" title="Шугаман график" aria-label="Шугаман график" aria-pressed="${line}">${icon("line",15)}</button>${r.kind!=="fx"?`<button class="${!line?"on":""}" data-style="candle" title="Лаан график" aria-label="Лаан график" aria-pressed="${!line}">${icon("candles",15)}</button>`:""}</span></div>
 <div class="chart-readout"></div><div id="chartbox" class="chartbox" tabindex="0" aria-label="Ханшийн график. Өдрөөр харахад сумтай товч дарна."></div>
 <div class="plot-foot"><span><i class="unit-dot"></i>${r.kind==="fx"?"Өдрийн лавлах ханш · MNT":"Өдрийн ханш · USD"}</span><span class="live-tag" data-live="${r.id}|tag">${liveTag(r)}</span><span>${r.archived?"Хадгалсан · ":""}${r.source} · ${shortDate(last(r)[0])}</span></div></section>`;
}
function fxPanel(rows){
 return `<section class="panel fx-panel"><div class="panel-cap"><h2>${icon("currency",18)}Валютын ханш</h2><span class="unit-chip">MNT ₮</span></div><div class="fx-label"><span>1 нэгж валют</span><span>Ханш / өөрчлөлт</span></div><div class="fx-list">${rows.filter(r=>r.kind==="fx").map(r=>`<button class="fx-row" data-detail="${r.id}"><span class="fx-left">${mark(r,true)}<span><b>${r.id}</b><small>${esc(r.name)}</small></span></span><span class="fx-right"><b>${price(r)}</b><small class="${sign(delta(r))}">${percent(delta(r))}</small></span></button>`).join("")}</div><div class="fx-foot">${icon("info",13)}Өмнөх лавлах ханштай харьцуулсан.</div></section>`;
}
const filters={all:"Бүгд",stock:"Хувьцаа / ETF",coin:"Койн",fx:"Валют",pins:"Ажиглах"};
function marketTable(state){
 const subset=state.rows.filter(r=>state.filter==="all"||(state.filter==="pins"?state.pins.includes(r.id):state.filter==="stock"?r.kind==="stock"||r.kind==="etf":r.kind===state.filter));
 const rows=[...subset];
 if(state.sort==="up")rows.sort((a,b)=>delta(b)-delta(a));
 if(state.sort==="down")rows.sort((a,b)=>delta(a)-delta(b));
 return `<section class="panel instruments" id="market-table"><div class="panel-cap"><h2>${icon("overview",18)}Хөрөнгийн жагсаалт <span class="count">${rows.length}</span></h2><label class="sort">${icon("sort",14)}<select id="market-sort" aria-label="Жагсаалт эрэмбэлэх"><option value="default" ${state.sort==="default"?"selected":""}>Үндсэн дараалал</option><option value="up" ${state.sort==="up"?"selected":""}>Өсөлтөөр</option><option value="down" ${state.sort==="down"?"selected":""}>Уналтаар</option></select></label></div>
 <div class="filters">${Object.entries(filters).map(([key,name])=>`<button data-filter="${key}" class="${state.filter===key?"active":""}" aria-pressed="${state.filter===key}">${name}</button>`).join("")}</div><div class="table-scroll"><table><thead><tr><th aria-label="Ажиглах"></th><th>Хөрөнгө</th><th>Сүүлийн үнэ</th><th>Нээлт / өмнөх ханш</th><th>Өөрчлөлт</th><th>24 ажиглалт</th><th>Огноо</th></tr></thead><tbody>${rows.map(r=>`<tr><td><button class="icon-button pin ${state.pins.includes(r.id)?"pinned":""}" data-pin="${r.id}" aria-label="${r.id} ажиглах жагсаалтыг өөрчлөх" aria-pressed="${state.pins.includes(r.id)}">${icon("star",15)}</button></td>
 <td><button class="row-asset" data-detail="${r.id}">${mark(r,true)}<span><b>${ticker(r)}</b><small>${esc(r.name)}</small></span></button></td>
 <td class="num" data-live="${r.id}|price">${price(r)}</td><td class="muted num" title="${groupLabel(r)}" data-live="${r.id}|cmp">${price(r,comparison(r))}</td><td>${badge(delta(r),r.id)}</td><td>${spark(r,false,true)}</td><td class="date-cell" data-live="${r.id}|date">${shortDate(last(r)[0])}${r.archived?" · хадг.":""}</td></tr>`).join("")}</tbody></table></div>${rows.length?"":'<p class="empty">Одон дээр дарж ажиглах хөрөнгөө нэмээрэй.</p>'}</section>`;
}
// Next close against the previous close (market/close.mjs computes the forecast).
const WEEK=["Ням","Даваа","Мягмар","Лхагва","Пүрэв","Баасан","Бямба"];
const weekday=date=>WEEK[new Date(date+"T12:00:00Z").getUTCDay()];
// 16:00 in New York (EST or EDT) on a session date.
const nyClose=date=>{const t=Date.parse(date+"T21:00:00Z"),h=Number(new Intl.DateTimeFormat("en-US",{timeZone:"America/New_York",hour:"numeric",hourCycle:"h23"}).format(t));return t-(h-16)*3600000};
const ubAt=t=>{const p=Object.fromEntries(new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Ulaanbaatar",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(t).map(x=>[x.type,x.value]));return `${p.month}.${p.day} ${p.hour}:${p.minute}`};
const closeWhen=date=>`<small>${shortDate(date).slice(5)} ${weekday(date)}</small><small>УБ ${ubAt(nyClose(date))}</small>`;
function closeCast(r,c){
 // The board can reach a new session after the forecast was published: that session's close is "today's".
 const today=last(r)[0]>c.prev.date,date=today?last(r)[0]:c.next.date,word=today?"Өнөөдрийн":"Дараагийн";
 const up=Math.round(c.up*1000)/10,move=c.change*100,gap=c.close-c.prev.close;
 const now=today?`<p class="close-now">Одоогийн үнэ <b data-live="SPY|price">${price(r)}</b> <span data-live="SPY|pct" class="${sign(delta(r))}">${percent(delta(r))}</span> өмнөх хаалтаас</p>`:"";
 return `<div class="close-cast"><div class="model-intro"><b>${word} хаалт ба өмнөх хаалт</b><span>${esc(c.model)}</span></div>
 <div class="close-pair"><div><span>Өмнөх хаалт</span><strong>${price(r,c.prev.close)}</strong>${closeWhen(c.prev.date)}</div>${icon("right",16)}
 <div><span>${word} хаалт</span><strong class="${sign(move)}">≈ ${price(r,c.close)}</strong>${closeWhen(date)}</div></div>${now}
 <div class="model-row"><div><strong>Дээгүүр хаах</strong><small>Өмнөх хаалтаас өндөр хаах магадлал</small></div><b class="model-p">${num(up,1)}%</b><div class="prob-track"><i style="width:${up}%"></i></div><small class="model-down">Доогуур / хэвээр ${num(100-up,1)}%</small></div>
 <p class="close-meta">Хүлээгдэх өөрчлөлт <b class="${sign(move)}">${percent(move)}</b> (${gap<0?"−":"+"}${price(r,Math.abs(gap))}) · ердийн хэлбэлзэл ${price(r,c.low)} – ${price(r,c.high)}${c.accuracy===null?"":`. Сүүлийн ${num(c.tested,0)} арилжааны өдрийн шалгалтад чиглэлийг ${num(c.accuracy*100,1)}% зөв таасан.`}</p></div>`;
}
// The plain baseline the models are judged against, and the honest test result (ml/evaluate.py).
function modelBaseline(f){
 if(!Number.isFinite(f.baseline))return "";
 const e=f.evaluation;
 return `<div class="model-base"><span><i></i>Жишиг · түүхэн өсөлтийн давтамж</span><b>${num(f.baseline*100,1)}%</b></div>`+
 (e&&!e.beats_baseline?`<div class="model-warn">${icon("info",14)}<span>${e.rolling.first}–${e.rolling.last} оны шалгалтад загварууд энэ жишгээс илүү таамаглаж чадаагүй (${e.rolling.years} жилээс ${e.rolling.beat}-д л давсан). Арилжааны дохио гэж бүү ашигла.</span></div>`:"");
}
function modelPanel(r,state){
 const f=state.forecast;
 if(r.id!=="SPY"||!f)return `<section class="panel models"><div class="panel-cap"><h2>${icon("cpu",18)}Загварын таамаг</h2></div><div class="model-empty">${icon("layers",30)}<h3>${r.id==="SPY"?"Өгөгдөл хүрэлцэхгүй":"SPY дээр сургасан 3 загвар"}</h3><p>${r.id==="SPY"?"Хаагдсан өдрүүдийн ханшаа шинэчилж дахин оролдоно уу.":ticker(r)+"-д зориулсан загвар хараахан сургаагүй. Энэ хөрөнгийн бодит хөдөлгөөнийг графикаас харж болно."}</p>${r.id!=="SPY"?'<button class="button" data-detail="SPY">SPY-ийн шинжилгээ</button>':""}</div></section>`;
 return `<section class="panel models"><div class="panel-cap"><h2>${icon("cpu",18)}Загварын таамаг</h2><span class="unit-chip">SPY</span></div>
 <div class="model-intro"><b>5 арилжааны өдрийн чиглэл</b><span>${shortDate(f.asOf)}-ны хаалтаар тооцов</span></div>
 ${f.models.map(m=>{const up=Math.round(m.up*1000)/10,down=100-up;return `<div class="model-row"><div><strong>${esc(m.name)}</strong><small>Өсөх магадлал${Number.isFinite(m.auc)?` · сүүлийн 5 жилд AUC ${num(m.auc,1)}%`:""}</small></div><b class="model-p">${num(up,1)}%</b><div class="prob-track">${Number.isFinite(f.baseline)?`<em style="left:${f.baseline*100}%"></em>`:""}<i style="width:${up}%"></i></div><small class="model-down">Буурах / хэвээр ${num(down,1)}%</small></div>`}).join("")}
 ${modelBaseline(f)}
 <div class="model-note"><span>Дараагийн нээлтээс таван арилжааны өдрийн дараах нээлт хүртэл.</span><button data-do="model-info">${icon("info",14)} Загварын тухай</button></div>
 ${f.close?closeCast(r,f.close):""}
 <button class="overlay-link" data-do="overlay">${icon("tab",16)} Сонгосон таб дээр харуулах</button></section>`;
}
function detailStats(r){
 const b=last(r),p=previous(r);
 const fields=r.kind==="fx"?[["Лавлах ханш",price(r)],["Өмнөх ханш",price(r,p[4])],["Өөрчлөлт",percent(delta(r))],["Ханшийн огноо",shortDate(b[0])]]:
 [["Нээлтийн үнэ",price(r,b[1]),"open"],["Өдрийн дээд",price(r,b[2]),"high"],["Өдрийн доод",price(r,b[3]),"low"],["Өмнөх хаалт",price(r,p[4]),"prev"]];
 return `<section class="detail-stats">${fields.map(([label,v,key])=>`<div><span>${label}</span><strong${key?` data-live="${r.id}|${key}"`:""}>${v}</strong></div>`).join("")}</section>`;
}
function detailSessions(r){
 const fx=r.kind==="fx";
 return `<section class="panel sessions"><div class="panel-cap"><h2>${icon("calendar",18)}Сүүлийн 10 ажиглалт</h2><span class="unit-chip">${r.unit}</span></div><div class="table-scroll"><table><thead><tr><th>Огноо</th>${(fx?["Лавлах ханш","Өмнөх ханш"]:["Нээлт","Дээд","Доод","Хаалт","Арилжааны хэмжээ"]).map(h=>`<th>${h}</th>`).join("")}<th>Өөрчлөлт</th></tr></thead><tbody>${r.bars.slice(-10).reverse().map((b,i)=>{const prior=r.bars.at(-i-2);return `<tr><td>${shortDate(b[0])}</td>${(fx?[b[4],prior[4]]:b.slice(1,5)).map(n=>`<td class="num">${price(r,n)}</td>`).join("")}${fx?"":`<td class="num">${b[5]===null?"—":num(b[5],r.kind==="coin"?2:0)}</td>`}<td>${badge((b[4]/prior[4]-1)*100)}</td></tr>`}).join("")}</tbody></table></div></section>`;
}
function body(state){
 const r=state.rows.find(r=>r.id===state.selected)||state.rows[0], detail=state.page==="analysis";
 if(detail)return titlebar(state,true)+detailStats(r)+`<div class="middle detailed">${plotCard(r,state,true)}${modelPanel(r,state)}</div>`+(r.id==="SPY"?quickPanel():"")+detailSessions(r);
 return titlebar(state,false)+`<div class="quotes">${["SPY","NVDA","BTC","USD"].map(id=>tile(state.rows.find(a=>a.id===id),state.selected)).join("")}</div>
 <div class="middle">${plotCard(r,state,false)}${fxPanel(state.rows)}</div>`+marketTable(state);
}

export {frame,watchList,marketTable,modelPanel,body,detailSessions};
