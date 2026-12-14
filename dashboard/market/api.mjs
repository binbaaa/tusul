import {collect} from "./feeds.mjs";
import {assets} from "./universe.mjs";
import {forecast} from "./inference.mjs";
import {bestForecast} from "./best.mjs";
import {closeForecast} from "./close.mjs";
import {intradayBars,livePrice} from "./quick.mjs";
import {liveQuotes} from "./live.mjs";
import {PROVIDERS,buildPrompt,checkConfig,askAI} from "../public/desk/ai.js";
import archive from "../public/desk/snapshot.json" with {type:"json"};

const ttl=180000;
let cache, expiresAt=0, updating;
const seedRows=archive.map(r=>({...r,archived:true}));
const response=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"}});
export async function market() {
  if(cache && Date.now()<expiresAt) return cache;
  if(!updating) {
    updating=(async()=>{
      const fresh=await collect();
      const previous=new Map((cache?.rows||seedRows).map(r=>[r.id,r]));
      const byId=new Map(fresh.map(r=>[r.id,r]));
      const rows=assets.map(a=>{
        const r=byId.get(a.id), cached=previous.get(a.id);
        return r && r.bars.at(-1)[0]>=cached.bars.at(-1)[0] ? r : {...cached,archived:true};
      });
      const spy=rows.find(r=>r.id==="SPY"),prediction=forecast(spy);
      // The next-close forecast trains on SPY's daily closes since 1993; without them it uses the board's 145 days.
      if(prediction){prediction.best=bestForecast(spy);const daily=await intradayBars("1d").catch(()=>null);prediction.close=closeForecast(spy,daily?.bars)}
      cache={rows,forecast:prediction,checked:new Date().toISOString()};
      expiresAt=Date.now()+(rows.every(r=>r.archived)?30000:ttl);
      return cache;
    })().finally(()=>{updating=null});
  }
  return updating;
}
const allowed=new Set(assets.map(a=>a.id));
export function publicContext(rows, selected, prediction) {
  return {today:new Date().toISOString().slice(0,10),selected:allowed.has(selected)?selected:null,
    markets:rows.map(r=>{
      const b=r.bars.at(-1),p=r.bars.at(-2);
      return {symbol:r.id,unit:r.unit,source:r.source,session:b[0],archived:r.archived,
        price:b[4],open:b[1],high:b[2],low:b[3],previous:p[4],previousDate:p[0],changePct:+((b[4]/p[4]-1)*100).toFixed(3)};
    }),SPY:prediction};
}
// Accept only finite, known market fields from the quotes actually visible to this visitor.
function screenContext(data) {
  if(!Array.isArray(data?.markets)||!data.markets.length||data.markets.length>assets.length)return null;
  const markets=[];
  const isoDate = d => typeof d==="string" && /^\d{4}-\d{2}-\d{2}$/.test(d);
  for(const row of data.markets) {
    const a=assets.find(a=>a.id===row.symbol);
    if(!a||!isoDate(row.session)||!isoDate(row.previousDate)||!Number.isFinite(row.price)||row.price<=0||!Number.isFinite(row.previous)||row.previous<=0)return null;
    const numeric=k=>Number.isFinite(row[k])&&row[k]>0?row[k]:null;
    const updated=typeof row.updated==="string"&&Number.isFinite(Date.parse(row.updated))?row.updated:null;
    markets.push({symbol:a.id,unit:a.unit,source:a.kind==="fx"?"Frankfurter":a.kind==="coin"?"Coinbase Exchange":"Yahoo Finance",session:row.session,previousDate:row.previousDate,archived:row.archived===true,updated,
      price:row.price,open:numeric("open"),high:numeric("high"),low:numeric("low"),previous:row.previous,changePct:+((row.price/row.previous-1)*100).toFixed(3)});
  }
  const f=data.SPY;
  const ok=f?.symbol==="SPY"&&f.horizon===5&&isoDate(f.asOf)&&f.models?.length===3&&f.models.every(m=>["Extra Trees","Random Forest","XGBoost"].includes(m.name)&&Number.isFinite(m.up)&&m.up>=0&&m.up<=1);
  return {today:new Date().toISOString().slice(0,10),selected:allowed.has(data.selected)?data.selected:null,markets,
    SPY:ok?{symbol:"SPY",asOf:f.asOf,horizon:5,models:f.models.map(({name,up})=>({name,up}))}:null};
}
export async function handleAPI(request, keyFromServer="", fetcher=fetch) {
  const url=new URL(request.url), route=url.pathname;
  if(route==="/api/market" && request.method==="GET") return response(await market());
  if(route==="/api/ai-status" && request.method==="GET") return response({configured:!!keyFromServer});
  if(route==="/api/quick/bars" && request.method==="GET"){
    const res=url.searchParams.get("res");
    if(!["1m","5m","1h","1d"].includes(res)) return response({error:"Алхмын нарийвчлал буруу."},400);
    try{return response(await intradayBars(res,fetcher))}catch{return response({error:"Минутын ханш авч чадсангүй."},502)}
  }
  if(route==="/api/live" && request.method==="GET") return response(await liveQuotes(fetcher));
  if(route==="/api/quick/price" && request.method==="GET"){
    try{return response(await livePrice(fetcher))}catch{return response({error:"SPY-ийн шууд ханш авч чадсангүй."},502)}
  }
  if(route!=="/api/chat") return response({error:"Хаяг олдсонгүй."},404);
  if(request.method!=="POST") return response({error:"POST хүсэлт хэрэглэнэ."},405);
  const origin=request.headers.get("origin");
  if(origin && origin!==url.origin) return response({error:"Хүсэлтийн хаяг тохирохгүй байна."},403);
  if(!request.headers.get("content-type")?.includes("application/json"))return response({error:"JSON хүсэлт оруулна уу."},415);
  if(Number(request.headers.get("content-length")||0)>32000)return response({error:"Асуулт хэт урт байна."},413);
  let body;
  try {
    const raw=await request.text();
    if(raw.length>32000) return response({error:"Асуулт хэт урт байна."},413);
    body=JSON.parse(raw);
  }catch{return response({error:"Асуултыг уншиж чадсангүй."},400)}
  const question=typeof body?.question==="string"?body.question.trim():"";
  if(!question||question.length>900)return response({error:"1–900 тэмдэгттэй асуулт оруулна уу."},400);
  // The visitor's own connection to any provider, else the server's NVIDIA_API_KEY.
  let cfg=null;
  try{
    if(body.ai&&typeof body.ai==="object")cfg=checkConfig(body.ai);
    else if(keyFromServer)cfg={provider:"nvidia",base:PROVIDERS.nvidia.base,model:PROVIDERS.nvidia.model,key:keyFromServer};
  }catch(e){return response({error:e.message},400)}
  if(!cfg)return response({error:"«AI холболт»-оос AI үйлчилгээ, түлхүүрээ оруулна уу."},401);
  const context=screenContext(body.context);
  if(!context) return response({error:"Ханшаа шинэчлээд дахин оролдоно уу."},400);
  const history=Array.isArray(body.history)?body.history.slice(-4):[];
  const dialogue=history.filter(x=>["user","assistant"].includes(x?.role)&&typeof x?.content==="string").map(x=>({role:x.role,content:x.content.slice(0,1600)}));
  try{return response({answer:await askAI(cfg,buildPrompt(question,dialogue,context),{fetcher})})}
  catch(e){return response({error:e.message},502)}
}
