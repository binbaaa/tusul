(()=>{
 if(globalThis.talbarListen)return;
 globalThis.talbarListen=true;
 let host,tick,token,expires=0,ui,titleWatcher,refreshing=false;
 function stop(notify=false,byUser=false){
   const old=token;token=null;clearInterval(tick);titleWatcher?.disconnect();
   window.removeEventListener("pagehide",leaving);document.removeEventListener("visibilitychange",check);
   host?.remove();host=null;ui=null;
   if(notify&&old)chrome.runtime.sendMessage({kind:"ended",token:old,byUser}).catch(()=>{});
 }
 function leaving(){stop(true)}
 function check(){
   if(Date.now()>=expires||!TalbarTools.isSpy(location.href,document.title)){stop(true,Date.now()>=expires);return false}
   return true;
 }
 function paint(data,cached){
   const f=TalbarTools.clean(data);
   if(!f)return;
   ui.querySelector(".date").textContent=(cached?"Хадгалсан · ":"Хаалт · ")+f.asOf;
   const list=ui.querySelector(".models");list.replaceChildren();
   for(const m of f.models){
     const row=document.createElement("p"),name=document.createElement("strong"),values=document.createElement("span");
     name.textContent=m.name;
     values.textContent=(m.up*100).toFixed(1)+"% / "+((1-m.up)*100).toFixed(1)+"%";
     row.append(name,values);list.append(row);
   }
 }
 function start(m){
   stop();if(Date.now()>=m.end||!TalbarTools.isSpy(location.href,document.title)||!TalbarTools.clean(m.forecast))return false;
   token=m.token;expires=m.end;
   host=document.createElement("div");host.style.cssText="all:initial!important;position:fixed!important;right:16px!important;top:16px!important;z-index:2147483647!important;display:block!important";
   ui=host.attachShadow({mode:"closed"});
   ui.innerHTML='<style>*{box-sizing:border-box}section{background:#121c26;color:#eef5f1;border:1px solid #557260;border-radius:12px;width:282px;padding:14px;font:13px/1.5 system-ui;box-shadow:0 10px 28px #0007}header,footer,p{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:0}h2{font:bold 16px system-ui;margin:0}.date,small{color:#b0c2ce;font-size:11px}small{display:block;margin:8px 0 5px}p{padding:5px 0;border-bottom:1px solid #2b3841}p span{color:#aff0c9;font-variant-numeric:tabular-nums}footer{margin-top:9px}button{font:600 12px system-ui;background:#adf0c7;color:#17261b;border:0;border-radius:5px;padding:5px 10px;cursor:pointer}</style><section aria-label="SPY таамаг"><header><h2>Талбар · SPY</h2><span>5 арилжааны өдөр</span></header><div class="date"></div><small>Загвар · Өсөх / Буурах буюу хэвээр</small><div class="models"></div><footer><span class="timer"></span><button type="button">Зогсоох</button></footer></section>';
   document.documentElement.append(host);ui.querySelector("button").onclick=()=>stop(true,true);paint(m.forecast,m.cached);
   let lastSync=Date.now();
   const clock=()=>{
     if(!check())return;
     const sec=Math.max(0,Math.ceil((expires-Date.now())/1000));
     ui.querySelector(".timer").textContent=sec>6*3600?"Таб хаах хүртэл":"Үлдсэн "+Math.floor(sec/60)+":"+String(sec%60).padStart(2,"0");
     if(Date.now()-lastSync>60000&&!refreshing){
       lastSync=Date.now();refreshing=true;const active=token;
       chrome.runtime.sendMessage({kind:"update",token:active}).then(r=>{
         if(token!==active||!check())return;
         if(!r?.ok){stop(true);return}paint(r.forecast,r.cached);
       }).catch(()=>{if(token===active)stop(true)}).finally(()=>{refreshing=false});
     }
   };
   titleWatcher=new MutationObserver(check);if(document.querySelector("title"))titleWatcher.observe(document.querySelector("title"),{childList:true,subtree:true,characterData:true});
   tick=setInterval(clock,1000);clock();window.addEventListener("pagehide",leaving);document.addEventListener("visibilitychange",check);
   return true;
 }
 chrome.runtime.onMessage.addListener((m,sender,reply)=>{
   if(sender.id!==chrome.runtime.id)return;
   if(m.kind==="overlay-start")reply({ok:start(m)});
   if(m.kind==="overlay-stop" && token===m.token){stop();reply({ok:true})}
   if(m.kind==="overlay-ping")reply({ok:!!token&&token===m.token});
 });

})();
