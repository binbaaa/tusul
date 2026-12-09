import {icon,num,price,precision,shortDate,percent,ubClock} from "./view.js";
import {tipMove,tipAt,tipHide} from "./tip.js";
let observer,redraw=null;
const WEEK=["Ням","Даваа","Мягмар","Лхагва","Пүрэв","Баасан","Бямба"];
const nyZone=new Intl.DateTimeFormat("en-US",{timeZone:"America/New_York",timeZoneName:"shortOffset"});
const ubDay=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Ulaanbaatar"});
const hm=h=>String(Math.floor(h)).padStart(2,"0")+":"+String(Math.round(h%1*60)).padStart(2,"0");
const compact=v=>v>=1e9?(v/1e9).toFixed(2)+"B":v>=1e6?(v/1e6).toFixed(1)+"M":v>=1e3?(v/1e3).toFixed(1)+"K":String(Math.round(v));
// The hours one daily bar covers, in Ulaanbaatar time (UTC+8, no daylight saving).
function sessionText(row,day){
  if(row.kind==="fx")return "Тухайн өдрийн лавлах ханш (Frankfurter)";
  if(row.kind==="coin")return "UTC өдөр: УБ "+shortDate(day)+" 08:00 – дараа өдрийн 08:00";
  // US regular session, 09:30–16:00 New York time (UTC−4 in summer, UTC−5 in winter).
  const off=Number(nyZone.formatToParts(new Date(day+"T16:00:00Z")).find(p=>p.type==="timeZoneName")?.value.replace("GMT",""))||-5;
  return "АНУ-ын арилжаа: NY 09:30–16:00 · УБ "+hm(9.5-off+8)+"–дараа өдрийн "+hm(16-off+8-24);
}
function ago(day){
  const days=Math.round((Date.parse(ubDay.format(new Date()))-Date.parse(day))/86400000);
  return days<=0?"Өнөөдөр":days===1?"Өчигдөр":days+" хоногийн өмнө";
}
// Hover details for the bar at view[i].
function barTip(row,view,i){
  const b=view[i];if(!b)return null;
  const at=row.bars.indexOf(b),prev=at>0?row.bars[at-1]:null,current=at===row.bars.length-1&&row.live;
  const p=v=>num(v,precision(row)),ch=prev?(b[4]/prev[4]-1)*100:null;
  const values=row.kind==="fx"?`<span>Лавлах ханш</span><b>${price(row,b[4])}</b>`:
    `<span>Нээлт</span><b>${p(b[1])}</b><span>Дээд</span><b>${p(b[2])}</b><span>Доод</span><b>${p(b[3])}</b><span>${current?"Сүүлийн үнэ":"Хаалт"}</span><b>${p(b[4])}</b>${b[5]?`<span>Хэмжээ</span><b>${compact(b[5])}</b>`:""}`;
  return `<b class="tip-date">${shortDate(b[0])} · ${WEEK[new Date(b[0]+"T12:00:00Z").getUTCDay()]}</b><span class="tip-session">${sessionText(row,b[0])}</span><div class="tip-grid">${values}</div>`+
    (ch===null?"":`<span class="tip-change ${ch>0?"positive":ch<0?"negative":"neutral"}">Өмнөх ажиглалтаас ${percent(ch)}</span>`)+
    `<small>${current?"Одоо явагдаж буй · сүүлийн арилжаа УБ "+ubClock(row.live.time):ago(b[0])}</small>`;
}
// Live prices: draw the bound chart again with the moved last bar.
export function refreshChart(){redraw?.()}
function bindChart(box,row,range,style,detail){
  observer?.disconnect();
  if(!box){redraw=null;return}
  // A live trade can move the last bar or start a new one, so the range is cut again on every draw.
  const slice=()=>{
    const bars=row.bars,end=new Date(bars.at(-1)[0]+"T12:00:00Z"),from=new Date(end);
    from.setUTCMonth(from.getUTCMonth()-Number(range||1));
    return range==="all"?bars:bars.filter(b=>b[0]>=from.toISOString().slice(0,10));
  };
  let view=slice();
  const isLine=style==="line"||row.kind==="fx";
  const vol=row.kind!=="fx";
  const info=box.parentElement.querySelector(".chart-readout");
  let inspect=null, geometry;
  function readout(bar){
    if(!info)return;
    if(row.kind==="fx"){info.innerHTML=`<span>${shortDate(bar[0])}</span><span>Лавлах ханш <b>${price(row,bar[4])}</b></span>`;return}
    info.innerHTML=`<span>${shortDate(bar[0])}</span>${[[1,"Нээлт"],[2,"Дээд"],[3,"Доод"],[4,"Хаалт"]].map(([i,title])=>`<span>${title} <b>${num(bar[i],precision(row))}</b></span>`).join("")}`;
  }
  function draw(){
    view=slice();
    if(inspect!==null)inspect=Math.min(inspect,view.length-1);
    const w=Math.max(230,Math.round(box.clientWidth)), h=detail?300:200;
    const right=w<430?64:70, left=6, top=12, axis=h-24, bottom=axis-(vol?37:8);
    const low=Math.min(...view.map(b=>isLine?b[4]:b[3])), high=Math.max(...view.map(b=>isLine?b[4]:b[2]));
    const pad=(high-low)*.10 || high*.001 || 1;
    const floor=low-pad, ceil=high+pad;
    const step=(w-right-left)/view.length;
    const x=i=>left+step*(i+.5),y=v=>top+(ceil-v)/(ceil-floor)*(bottom-top);
    const tail=view.at(-1), endX=w-right, lineY=y(tail[4]);
    const color=tail[4]>=(tail[1]||view[0][4])?"#7be8b9":"#fe8b92";
    let inner=`<defs><linearGradient id="curveFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#65ddaf" stop-opacity=".27"/><stop offset="100%" stop-color="#65ddaf" stop-opacity="0"/></linearGradient></defs>`;
    for(let i=0;i<5;i++){
      const value=ceil-i/4*(ceil-floor), yy=y(value);
      inner+=`<path d="M${left} ${yy}H${endX}" stroke="#2a3542" stroke-dasharray="3 5"/><text x="${endX+9}" y="${yy+4}" class="tick">${num(value,precision(row))}</text>`;
    }
    const nt=w<480?4:6;
    for(let i=0;i<nt;i++){
      const idx=Math.round((view.length-1)*i/(nt-1)), xx=x(idx);
      inner+=`<path d="M${xx} ${top}V${axis}" stroke="#26313f" stroke-opacity=".65" stroke-dasharray="3 5"/><text x="${xx}" y="${h-4}" text-anchor="${i===0?"start":i===nt-1?"end":"middle"}" class="tick">${view[idx][0].slice(5).replace("-",".")}</text>`;
    }
    const maxVolume=vol?Math.max(...view.map(b=>b[5]||0),1):1;
    const cw=Math.max(.9,Math.min(13,step*.64));
    view.forEach((bar,i)=>{
      const [,o,hi,lo,c,v]=bar, xx=x(i),co=c>=o?"#79dfb5":"#f38a94";
      if(vol){
        const vh=27*(v||0)/maxVolume;
        inner+=`<rect x="${xx-cw/2}" y="${axis-vh}" width="${cw}" height="${vh}" fill="${co}" opacity=".35"/>`;
      }
      if(!isLine){
        inner+=`<path d="M${xx} ${y(hi)}V${y(lo)}" stroke="${co}"/><rect x="${xx-cw/2}" y="${Math.min(y(c),y(o))}" width="${cw}" height="${Math.max(1,Math.abs(y(c)-y(o)))}" rx=".5" fill="${co}"/>`;
      }
    });
    if(isLine){
      const trace=view.map((b,i)=>(i?"L":"M")+x(i).toFixed(2)+" "+y(b[4]).toFixed(2)).join(" ");
      inner+=`<path d="${trace} L${x(view.length-1)} ${bottom} L${x(0)} ${bottom}Z" fill="url(#curveFill)"/><path d="${trace}" stroke="#7be8b9" fill="none" stroke-width="2" stroke-linejoin="round"/>`;
    }
    inner+=`<path d="M${left} ${lineY}H${endX}" stroke="${color}" stroke-dasharray="4 4" opacity=".8"/><rect x="${endX+1}" y="${lineY-9}" width="${right-1}" height="19" rx="4" fill="${color}"/><text x="${endX+right/2}" y="${lineY+4}" text-anchor="middle" class="last-tick">${num(tail[4],precision(row))}</text><g id="chart-cursor" pointer-events="none"></g>`;
    box.innerHTML=`<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="${row.id} – ${view[0][0]}–${tail[0]} өдрийн ханшийн график">${inner}</svg>`;
    geometry={x,y,w,h,step,left,axis,top,endX};
    highlight(inspect);
  }
  function highlight(i){
    const g=box.querySelector("#chart-cursor");
    if(!g)return;
    if(i===null){g.innerHTML="";readout(view.at(-1));return}
    const p=view[i],xx=geometry.x(i),yy=geometry.y(p[4]);
    g.innerHTML=`<path d="M${xx} ${geometry.top}V${geometry.axis}" stroke="#b8c6d4" stroke-dasharray="3 3"/><circle cx="${xx}" cy="${yy}" r="4.2" fill="#b7f5ce" stroke="#15211f" stroke-width="2"/>`;
    readout(p);
  }
  box.onpointermove=e=>{
    if(!geometry)return;
    const local=e.clientX-box.getBoundingClientRect().left;
    inspect=Math.max(0,Math.min(view.length-1,Math.floor((local-geometry.left)/geometry.step)));highlight(inspect);
    tipMove(e,()=>inspect===null?null:barTip(row,view,inspect));
  };
  box.onpointerleave=()=>{inspect=null;highlight(null);tipHide()};
  box.onblur=tipHide;
  box.onkeydown=e=>{
    if(!["ArrowLeft","ArrowRight","Home","End"].includes(e.key))return;
    e.preventDefault();
    inspect=e.key==="Home"?0:e.key==="End"?view.length-1:Math.max(0,Math.min(view.length-1,(inspect??view.length-1)+(e.key==="ArrowLeft"?-1:1)));
    highlight(inspect);tipAt(box,()=>inspect===null?null:barTip(row,view,inspect));
  };
  tipHide();redraw=draw;
  draw();
  observer=new ResizeObserver(draw);observer.observe(box);
}

export {bindChart};
