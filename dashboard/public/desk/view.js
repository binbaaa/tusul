import {at} from "./site.js";
const ICONS=at("desk/icons.svg");
const icon=(id,size=18)=>`<svg class="icon" width="${size}" height="${size}" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><use href="${ICONS}#${id}"></use></svg>`;
const esc=text=>String(text??"").replace(/[&<>"']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
const last=r=>r.bars.at(-1);
const previous=r=>r.bars.at(-2);
const delta=r=>(last(r)[4]/previous(r)[4]-1)*100;
const num=(n,digits=2)=>Number.isFinite(n)?n.toLocaleString("en-US",{minimumFractionDigits:digits,maximumFractionDigits:digits}):"—";
const precision=r=>r.id==="DOGE"?5:r.id==="XRP"?4:r.kind==="fx"&&last(r)[4]<100?4:2;
const price=(r,value=last(r)[4],unit=true)=>(unit?(r.kind==="fx"?"₮":"$"):"")+num(value,precision(r));
const percent=v=>(v>0?"+":v<0?"−":"")+num(Math.abs(v),v!==0 && Math.abs(v)<0.005?4:2)+"%";
const sign=v=>v>0?"positive":v<0?"negative":"neutral";
const badge=(value)=>`<span class="change ${sign(value)}">${value>0?"▴":value<0?"▾":"•"} ${percent(value)}</span>`;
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
function spark(r,wide=false){
  const points=r.bars.slice(-24).map(b=>b[4]);
  const min=Math.min(...points), max=Math.max(...points), h=wide?38:27, width=wide?150:90;
  const y=(v)=>h-3-(v-min)/(max-min||1)*(h-6);
  const coords=points.map((v,i)=>[i/(points.length-1)*width,y(v)]);
  const path=coords.map(([x,yy],i)=>(i?"L":"M")+x.toFixed(1)+" "+yy.toFixed(1)).join(" ");
  const tone=points.at(-1)>=points[0]?"rise":"fall";
  return `<svg class="spark ${tone}" viewBox="0 0 ${width} ${h}" preserveAspectRatio="none" aria-hidden="true">${wide?`<path d="${path} L${width} ${h} L0 ${h} Z" fill="currentColor" opacity=".07"/>`:""}<path d="${path}" stroke="currentColor" stroke-width="1.5" fill="none" vector-effect="non-scaling-stroke" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
}
function summary(r){
 const b=last(r),p=previous(r);
 return {symbol:r.id,unit:r.unit,source:r.source,session:b[0],previousDate:p[0],archived:r.archived,price:b[4],open:b[1],high:b[2],low:b[3],previous:p[4]};
}

export {icon,esc,last,previous,delta,num,price,precision,percent,sign,badge,ticker,typeName,mark,shortDate,ubTime,groupLabel,comparison,isOld,spark,summary};
