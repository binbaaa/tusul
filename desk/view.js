import {at,STATIC} from "./site.js";
import {liveKind} from "./live.js";
const ICONS=at("desk/icons.svg");
const icon=(id,size=18)=>`<svg class="icon" width="${size}" height="${size}" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><use href="${ICONS}#${id}"></use></svg>`;
const esc=text=>String(text??"").replace(/[&<>"']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
const last=r=>r.bars.at(-1);
const previous=r=>r.bars.at(-2);
// r.ext: a US trade before the open or after the close (see live.js). It moves the shown price
// and change; the daily candles keep the official sessions.
const quote=r=>r.ext?r.ext.price:last(r)[4];
const delta=r=>r.ext?(r.ext.price/last(r)[4]-1)*100:(last(r)[4]/previous(r)[4]-1)*100;
const num=(n,digits=2)=>Number.isFinite(n)?n.toLocaleString("en-US",{minimumFractionDigits:digits,maximumFractionDigits:digits}):"—";
const precision=r=>r.id==="DOGE"?5:r.id==="XRP"?4:r.kind==="fx"&&last(r)[4]<100?4:2;
const price=(r,value=quote(r),unit=true)=>(unit?(r.kind==="fx"?"₮":"$"):"")+num(value,precision(r));
const percent=v=>(v>0?"+":v<0?"−":"")+num(Math.abs(v),v!==0 && Math.abs(v)<0.005?4:2)+"%";
const sign=v=>v>0?"positive":v<0?"negative":"neutral";
const badge=(value,live)=>`<span class="change ${sign(value)}"${live?` data-live="${live}|badge"`:""}>${value>0?"▴":value<0?"▾":"•"} ${percent(value)}</span>`;
const ticker=r=>r.kind==="fx"?r.id+"/MNT":r.id;
const typeName={stock:"Хувьцаа",etf:"ETF",coin:"Койн",fx:"Валют"};
const symbols={SPY:"layers",NVDA:"nvidia",AAPL:"apple",MSFT:"windows",GOOGL:"google",AMZN:"amazon",META:"meta",BTC:"bitcoin",ETH:"ethereum",SOL:"solana",XRP:"xrp",DOGE:"dogecoin",USD:"us",EUR:"eu",CNY:"cn",JPY:"jp",KRW:"kr",AUD:"au"};
function mark(r,small=false){
  const style=`asset-mark m-${r.id.toLowerCase()}${small?" small":""}`;
  if(r.kind==="fx")return `<span class="${style} flag"><img alt="" src="${at("desk/marks/"+symbols[r.id]+".svg")}"></span>`;
  if(r.id==="SPY")return `<span class="${style}">${icon("layers",small?17:23)}</span>`;
  if(r.id==="MSFT")return `<span class="${style}"><i class="windows"><b></b><b></b><b></b><b></b></i></span>`;
  if(r.id==="AMZN")return `<span class="${style}"><b class="a-logo">a</b></span>`;
  return `<span class="${style}"><i style="--logo:url('${at("desk/marks/"+symbols[r.id]+".svg")}')"></i></span>`;
}
const shortDate=d=>d?String(d).slice(0,10).replaceAll("-","."):"—";
const ubTime=d=>d?new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Ulaanbaatar",hour:"2-digit",minute:"2-digit",hour12:false}).format(new Date(d)):"—";
const groupLabel=r=>r.kind==="fx"?"Өмнөх ханш":"Нээлт";
const comparison=r=>r.kind==="fx"?previous(r)[4]:last(r)[1];
const isOld=r=>(Date.now()-Date.parse(last(r)[0]+"T23:59:59Z"))/86400000>(r.kind==="coin"?1:4);
function spark(r,wide=false,live=false){
  const points=r.bars.slice(-24).map(b=>b[4]);
  const min=Math.min(...points), max=Math.max(...points), h=wide?38:27, width=wide?150:90;
  const y=(v)=>h-3-(v-min)/(max-min||1)*(h-6);
  const coords=points.map((v,i)=>[i/(points.length-1)*width,y(v)]);
  const path=coords.map(([x,yy],i)=>(i?"L":"M")+x.toFixed(1)+" "+yy.toFixed(1)).join(" ");
  const tone=points.at(-1)>=points[0]?"rise":"fall";
  return `<svg class="spark ${tone}"${live?` data-live="${r.id}|${wide?"sparkw":"spark"}"`:""} viewBox="0 0 ${width} ${h}" preserveAspectRatio="none" aria-hidden="true">${wide?`<path d="${path} L${width} ${h} L0 ${h} Z" fill="currentColor" opacity=".07"/>`:""}<path d="${path}" stroke="currentColor" stroke-width="1.5" fill="none" vector-effect="non-scaling-stroke" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
}
function summary(r){
 const b=last(r),p=previous(r),ext=!!r.ext;
 return {symbol:r.id,unit:r.unit,source:r.source,session:b[0],previousDate:ext?b[0]:p[0],archived:r.archived,price:quote(r),open:b[1],high:b[2],low:b[3],previous:ext?b[4]:p[4],
   changePct:+delta(r).toFixed(3),updated:r.live?new Date(r.live.time).toISOString():null};
}
const clockFmt=new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Ulaanbaatar",hour:"2-digit",minute:"2-digit",second:"2-digit",hour12:false});
const ubClock=ms=>clockFmt.format(new Date(ms));
const SESSION={pre:"Нээлтийн өмнөх арилжаа",post:"Хаалтын дараах арилжаа",closed:"Зах хаалттай · сүүлийн арилжаа"};
// How fresh the shown price is: live trade time, or why it does not move.
function liveTag(r){
 if(r.kind==="fx")return "Өдрийн лавлах ханш · өдөрт нэг шинэчлэгдэнэ";
 if(r.live){
   const label=r.kind!=="coin"&&r.live.state!=="regular"?SESSION[r.live.state]:"Шууд";
   return `<i class="live-dot${label==="Шууд"?" on":""}"></i>${label} · УБ ${ubClock(r.live.time)}`;
 }
 return liveKind(r)?"Шууд ханш хүлээж байна…":STATIC?"Энэ вэб хувилбарт ≈10 минут тутам шинэчлэгдэнэ":"";
}
// Rewrites the values marked data-live="<id>|<field>" for the rows that just moved.
function livePatch(rows,ids){
 const want=new Set(ids),byId=new Map(rows.map(r=>[r.id,r]));
 for(const el of document.querySelectorAll("[data-live]")){
   const [id,field]=el.dataset.live.split("|"),r=byId.get(id);
   if(!r||!want.has(id))continue;
   const b=last(r);
   if(field==="price")el.textContent=price(r);
   else if(field==="pct"){el.className=sign(delta(r));el.textContent=percent(delta(r))}
   else if(field==="badge")el.outerHTML=badge(delta(r),id);
   else if(field==="spark"||field==="sparkw")el.outerHTML=spark(r,field==="sparkw",true);
   else if(field==="open")el.textContent=price(r,b[1]);
   else if(field==="high")el.textContent=price(r,b[2]);
   else if(field==="low")el.textContent=price(r,b[3]);
   else if(field==="prev")el.textContent=price(r,previous(r)[4]);
   else if(field==="cmp")el.textContent=price(r,comparison(r));
   else if(field==="date")el.textContent=shortDate(b[0])+(r.archived?" · хадг.":"");
   else if(field==="tag")el.innerHTML=liveTag(r);
 }
}

export {icon,esc,last,previous,quote,delta,num,price,precision,percent,sign,badge,ticker,typeName,mark,shortDate,ubTime,ubClock,groupLabel,comparison,isOld,spark,summary,liveTag,livePatch};
