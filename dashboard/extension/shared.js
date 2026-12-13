globalThis.TalbarTools={
 SITE:"https://binbaaa.github.io/tusul/",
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
   const names=["Extra Trees","XGBoost","Random Forest"];
   if(f?.symbol!=="SPY"||f.horizon!==5||!/^\d{4}-\d{2}-\d{2}$/.test(f.asOf)||!Array.isArray(f.models)||f.models.length!==3)return null;
   const models=names.map(name=>f.models.find(m=>m?.name===name));
   if(!models.every(m=>m&&Number.isFinite(m.up)&&m.up>=0&&m.up<=1))return null;
   return {symbol:"SPY",horizon:5,asOf:f.asOf,models:models.map(({name,up})=>({name,up}))};
 }
};
