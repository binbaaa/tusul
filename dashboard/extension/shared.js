globalThis.TalbarTools={

 // The published Талбар dashboard: its forecast is refreshed every 10 minutes by GitHub Actions.
 FEED:"https://binbaaa.github.io/tusul/api/market.json",
 CHART:"https://finance.yahoo.com/quote/SPY/chart/",
 DASHBOARD:"https://binbaaa.github.io/tusul/analysis",
 // Minutes a display lasts; 0 means until the tab is closed.
 DURATIONS:[0,5,15,30,60],
 isSpy(url,title=""){
   let u;try{u=new URL(url)}catch{return false}
   if(u.protocol!=="https:")return false;
   if(u.hostname==="finance.yahoo.com")return /^\/quote\/SPY(?:\/chart)?\/?$/i.test(u.pathname);
   if(!/(^|\.)tradingview\.com$/.test(u.hostname))return false;
   if(/^\/symbols\/(?:NYSEARCA|AMEX|ARCA)-SPY\/?$/i.test(u.pathname))return true;
   return /^\/chart(?:\/|$)/.test(u.pathname)&&/^(?:(?:NYSEARCA|AMEX|ARCA):)?SPY(?:[\s·,|]|$)/i.test(title.trim());
 },
 clean(f){
   // Any three models the dashboard publishes (ml/evaluate.py reselects them), plus the baseline they are judged against.
   if(f?.symbol!=="SPY"||f.horizon!==5||!/^\d{4}-\d{2}-\d{2}$/.test(f.asOf)||!Array.isArray(f.models)||f.models.length!==3)return null;
   const ok=v=>Number.isFinite(v)&&v>=0&&v<=1;
   if(!f.models.every(m=>m&&typeof m.name==="string"&&/^[\w .-]{1,40}$/.test(m.name)&&ok(m.up)))return null;
   return {symbol:"SPY",horizon:5,asOf:f.asOf,models:f.models.map(({name,up})=>({name,up})),baseline:ok(f.baseline)?f.baseline:null,beats:f.beats??f.evaluation?.beats_baseline!==false};
 }
};
