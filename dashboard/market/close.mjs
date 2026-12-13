// SPY next-close forecast: will the next regular-session close end above the previous close, and by about how much?
// Model: the short-horizon logistic regression of public/desk/quick-model.js on daily closes since 1993. It is fitted
// on everything before the last TEST trading days, then walked through those days one at a time (forecast, check,
// learn) to measure it honestly, and finally scores the last complete close.
import {featuresAt,prob,learn,fit} from "../public/desk/quick-model.js";

const TEST=250, DAY=86400000;
const iso=t=>new Date(t).toISOString().slice(0,10);
const mean=a=>a.length?a.reduce((s,v)=>s+v,0)/a.length:0;
const std=a=>{const m=mean(a);return a.length>1?Math.sqrt(a.reduce((s,v)=>s+(v-m)**2,0)/(a.length-1)):0};

// NYSE full-day closures. A holiday on Saturday is kept on Friday, on Sunday on Monday
// (New Year's Day on a Saturday is not moved back into December). Early 13:00 closes are not modelled.
function easter(y){
  const a=y%19,b=Math.floor(y/100),c=y%100,d=Math.floor(b/4),e=b%4,f=Math.floor((b+8)/25),g=Math.floor((b-f+1)/3);
  const h=(19*a+b-d-g+15)%30,i=Math.floor(c/4),k=c%4,l=(32+2*e+2*i-h-k)%7,m=Math.floor((a+11*h+22*l)/451);
  const n=h+l-7*m+114;
  return Date.UTC(y,Math.floor(n/31)-1,n%31+1);
}
const nth=(y,month,weekday,n)=>{const first=new Date(Date.UTC(y,month,1)).getUTCDay();return Date.UTC(y,month,1+(weekday-first+7)%7+7*(n-1))};
const lastWeekday=(y,month,weekday)=>{const end=new Date(Date.UTC(y,month+1,0));return Date.UTC(y,month,end.getUTCDate()-(end.getUTCDay()-weekday+7)%7)};
const observed=t=>{const w=new Date(t).getUTCDay();return w===6?t-DAY:w===0?t+DAY:t};
const years=new Map();
export function holidays(y){
  if(!years.has(y)){
    const newYear=Date.UTC(y,0,1);
    years.set(y,new Set([
      new Date(newYear).getUTCDay()===6?null:observed(newYear),
      nth(y,0,1,3), nth(y,1,1,3), easter(y)-2*DAY, lastWeekday(y,4,1),
      y>=2022?observed(Date.UTC(y,5,19)):null, observed(Date.UTC(y,6,4)),
      nth(y,8,1,1), nth(y,10,4,4), observed(Date.UTC(y,11,25))
    ].filter(t=>t!==null).map(iso)));
  }
  return years.get(y);
}
export const tradingDay=date=>{const w=new Date(date+"T12:00:00Z").getUTCDay();return w!==0&&w!==6&&!holidays(Number(date.slice(0,4))).has(date)};
export function nextSession(date){
  let t=Date.parse(date+"T12:00:00Z");
  do t+=DAY; while(!tradingDay(iso(t)));
  return iso(t);
}

let memo={key:"",value:null};
// row: the board's SPY row ([date, open, high, low, close, volume] bars and lastComplete).
// daily: optional [unixSeconds, close] bars since 1993 (/api/quick/bars?res=1d) for a longer training history.
export function closeForecast(row,daily){
  if(row?.id!=="SPY"||!row.lastComplete)return null;
  const done=row.bars.filter(b=>b[0]<=row.lastComplete);
  if(!done.length)return null;
  const first=done[0][0];
  const older=(daily||[]).filter(([t,c])=>c>0&&iso(t*1000)<first).map(b=>b[1]);
  const x=[...older,...done.map(b=>b[4])],n=x.length;
  if(n<60)return null;
  const prev={date:done.at(-1)[0],close:x[n-1]};
  const lastBar=row.bars.at(-1)[0];
  // A bar after the last complete session means that session is trading now: its close is "today's".
  const next=lastBar>row.lastComplete?{date:lastBar,today:true}:{date:nextSession(row.lastComplete),today:false};
  const key=[prev.date,n,prev.close].join("|");
  if(memo.key!==key){
    const test=Math.min(TEST,Math.floor(n/3)),start=n-1-test,train=[];
    for(let i=1;i<start;i++)if(x[i+1]!==x[i])train.push([featuresAt(x,i),x[i+1]>x[i]?1:0]);
    const w=fit(train.slice(-6000));
    let hits=0,judged=0;
    for(let i=start;i<n-1;i++){
      const f=featuresAt(x,i),p=prob(w,f),move=x[i+1]-x[i];
      if(!move)continue;
      judged++;if((p>=0.5)===(move>0))hits++;
      learn(w,f,move>0?1:0);
    }
    const up=prob(w,featuresAt(x,n-1));
    const recent=x.slice(-TEST-1).map((v,i,a)=>i?v/a[i-1]-1:null).slice(1);
    // Expected move: the chance of a rise times the typical rise, plus the chance of a fall times the typical fall.
    const change=up*mean(recent.filter(r=>r>0))+(1-up)*mean(recent.filter(r=>r<0));
    const swing=std(recent.slice(-20));
    memo={key,value:{up,change,swing,tested:judged,accuracy:judged?hits/judged:null,trained:Math.min(train.length,6000)}};
  }
  const {up,change,swing,tested,accuracy,trained}=memo.value;
  const r4=v=>Number(v.toFixed(4)),r2=v=>Number(v.toFixed(2));
  return {model:"Логистик регресс · өдрийн хаалт",prev:{date:prev.date,close:r2(prev.close)},next,up:r4(up),change:Number(change.toFixed(6)),
    close:r2(prev.close*(1+change)),low:r2(prev.close*(1-swing)),high:r2(prev.close*(1+swing)),
    tested,accuracy:accuracy===null?null:r4(accuracy),trained};
}
