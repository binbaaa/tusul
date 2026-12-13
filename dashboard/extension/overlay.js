(()=>{
 if(globalThis.talbarListen)return;
 globalThis.talbarListen=true;
 const M=globalThis.TalbarModel,prefs=chrome.storage.local;
 let host,tick,token,expires=0,ui,titleWatcher,refreshing=false;
 const $=s=>ui?.querySelector(s);
 function stop(notify=false,byUser=false){
   const old=token;token=null;clearInterval(tick);titleWatcher?.disconnect();liveStop();live=null;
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
   $(".date").textContent=(cached?"Хадгалсан · ":"Хаалт · ")+f.asOf;
   const list=$(".models");list.replaceChildren();
   for(const m of f.models){
     const row=document.createElement("p"),name=document.createElement("strong"),values=document.createElement("span");
     name.textContent=m.name;
     values.textContent=(m.up*100).toFixed(1)+"% / "+((1-m.up)*100).toFixed(1)+"%";
     row.append(name,values);list.append(row);
   }
 }

 /* ---------- Одоо: the dashboard's live loop, on the chart ----------
    Forecast whether SPY is higher after the typed span, check it when the span ends, learn, repeat. */
 const MARKET={pre:"Арилжааны өмнөх цаг",regular:"Үндсэн арилжаа",post:"Арилжааны дараах цаг",closed:"Зах зээл хаалттай"};
 const FORMS={sec:["секундийн","секундэд"],min:["минутын","минутад"],hour:["цагийн","цагт"]};
 const spanAs=(s,form)=>{const [n,unit]=s<60?[s,"sec"]:s<3600?[s/60,"min"]:[s/3600,"hour"];return n+" "+FORMS[unit][form]};
 const money=v=>"$"+v.toFixed(2);
 const pct=v=>v===null||v===undefined?"—":(v*100).toFixed(1)+"%";
 let live=null;
 function ask(kind,extra={}){
   return chrome.runtime.sendMessage({kind,token,...extra}).then(r=>{if(!r?.ok)throw Error(r?.error||kind);return r});
 }
 function typed(){
   const n=Number($("#n").value),unit=Number($("#unit").value),s=n*unit;
   if(!Number.isInteger(n)||n<1)return {error:"Бүхэл тоо оруулна уу."};
   if(s<5||s>3600)return {error:"5 секундээс 60 минутын хооронд оруулна уу."};
   if(s>=60&&s%60)return {error:"1 минутаас урт хугацааг бүхэл минутаар оруулна уу."};
   return {step:s};
 }
 function setForm(step){
   if(!ui||live?.running)return;
   const minutes=step>=60;
   $("#n").value=String(minutes?step/60:step);$("#unit").value=minutes?"60":"1";
 }
 async function liveStart(step){
   liveStop();
   const r=live={step,running:true,steps:[],x:[],pending:null,k:0,t0:0,trained:0,phase:"Түүхэн ханшаар загвар сургаж байна…",note:""};
   paintLive();
   // Steps under a minute train on 1-minute history; longer ones on bars of their own length.
   const base=Math.max(60,step),res=base===3600?"1h":base%300===0?"5m":"1m";
   try{
     const {bars,from}=await ask("spy-bars",{res});
     const segs=M.seriesFor(bars,base),train=M.samples(segs);
     r.w=M.fit(train);r.trained=train.length;r.sigma=M.stepSigma(segs)*Math.sqrt(step/base);r.last=segs.at(-1);r.history=from;
   }catch{
     r.w=new Array(M.FEATURES.length).fill(0);r.sigma=2.2e-4*Math.sqrt(step/60);
     r.note="Түүхэн ханш ачаалагдсангүй. Загвар 50%-иас эхэлж, алхам бүрээс суралцана.";
   }
   if(live!==r||!r.running)return;
   r.t0=Date.now();r.phase="Одоогийн үнийг авч байна…";
   await sample(r);
   schedule(r);
 }
 function schedule(r){
   if(live!==r||!r.running)return;
   const due=r.t0+(r.k+1)*r.step*1000;
   r.timer=setTimeout(async()=>{r.k++;await sample(r);schedule(r)},Math.max(0,due-Date.now()));
 }
 async function sample(r){
   let q=null;
   try{q=await ask("spy-quote",{source:r.source})}catch{}
   if(live!==r||!r.running)return;
   if(!q){
     if(r.pending){Object.assign(r.pending,{y:null,hit:null,next:r.pending.price,failed:true});r.pending=null}
     r.note="Нэг алхамд ханш авч чадсангүй. Тэр алхмыг алгаслаа.";
     paintLive();return;
   }
   if(!r.source){
     r.source=q.source;r.delayed=q.delayed;
     // Seed the recent path from history (finished steps only), so the first forecast comes right away.
     const cut=Date.now()/1000-(q.delayed?900:0);
     if(r.last)r.x=r.last.x.filter((_,i)=>r.last.t[i]<=cut).slice(-M.LOOK);
     delete r.last;
   }
   r.state=q.state;r.trade=q.time;
   if(r.pending){
     const s=r.pending,move=q.price-s.price;
     s.next=q.price;s.y=move>0?1:move<0?0:null;s.hit=s.y===null?null:(s.p>=0.5)===(s.y===1);
     if(s.y!==null)M.learn(r.w,s.f,s.y);
     delete s.f;r.pending=null;
   }
   r.x.push(q.price);if(r.x.length>200)r.x.shift();
   const i=r.x.length-1;
   if(i>=1){
     const f=M.featuresAt(r.x,i,r.sigma);
     r.pending={t:Date.now(),price:q.price,p:M.prob(r.w,f),f};
     r.steps.push(r.pending);if(r.steps.length>1000)r.steps.shift();
   }else r.phase=`Эхний үнэ ${money(q.price)}. ${spanAs(r.step,0)} дараа таамаг гарна…`;
   paintLive();
 }
 function liveStop(){if(live?.running){clearTimeout(live.timer);live.running=false;if(live.pending){live.steps.pop();live.pending=null}}}
 const ubTime=ms=>new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Ulaanbaatar",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"}).format(ms);
 function paintLive(){
   if(!ui)return;
   const r=live,on=!!r?.running;
   $("#n").disabled=$("#unit").disabled=on;
   $("#go").textContent=on?"Зогсоох":r?"Дахин эхлүүлэх":"Эхлүүлэх";$("#go").className=on?"off":"";
   $(".lout").hidden=!r;
   if(!r)return;
   const done=r.steps.filter(s=>s.y!==undefined),judged=done.filter(s=>s.y!==null&&!s.failed);
   const hits=judged.filter(s=>s.hit).length,ups=judged.filter(s=>s.y===1).length;
   const cur=r.pending,last=done.at(-1);
   $(".state").textContent=r.state?MARKET[r.state]:"";$(".state").dataset.s=r.state||"";
   $(".lq").textContent=cur?`Дараагийн ${spanAs(r.step,1)} өсөх магадлал`:on?r.phase:"Зогсоосон";
   const pv=$(".lpv");pv.textContent=cur?pct(cur.p):on?"…":pct(judged.length?hits/judged.length:null);
   pv.className="lpv "+(cur?(cur.p>=0.5?"up":"down"):"");
   $(".track i").style.width=cur?(cur.p*100).toFixed(1)+"%":"0";
   $(".lsub span").textContent=cur?`${money(cur.price)}-аас · ${ubTime(cur.t)} УБ · үр дүн `:!on&&judged.length?"AI-ийн зөв таамагласан хувь":"";
   $(".due").hidden=!cur;
   $(".lstats").textContent=`Зөв ${hits}/${judged.length}${judged.length?" ("+pct(hits/judged.length)+")":""} · ▲${ups} ▼${judged.length-ups} ＝${done.length-judged.length} · сургалт ${r.trained}`;
   $(".strip").replaceChildren(...done.slice(-36).map(s=>{const b=document.createElement("i");b.className=s.hit===true?"hit":s.hit===false?"miss":"flat";b.title=`${money(s.price)} → ${s.failed?"ханш ирсэнгүй":money(s.next)} · таамаг ${pct(s.p)}`;return b}));
   $(".lastline").textContent=last?`Өмнөх алхам: ${last.failed?"ханш ирсэнгүй":last.y===null?"＝ хэвээр":(last.y?"▲ ":"▼ ")+money(last.next)} · ${last.hit===true?"✓ Зөв":last.hit===false?"✗ Буруу":"тооцохгүй"}`:"";
   $(".lsrc").textContent=r.delayed?"Ханш: TradingView · 15 минут хоцорно":r.source?`Ханш: Yahoo Finance${r.trade?" · сүүлийн арилжаа "+ubTime(r.trade):""}`:"";
   const warn=r.state==="closed"?"Зах зээл хаалттай тул үнэ хөдлөхгүй, ихэнх алхам «хэвээр» гарна. Үндсэн арилжаа УБ-ын 22:30–05:00 (зун 21:30–04:00).":
     r.state&&r.state!=="regular"?MARKET[r.state]+": арилжаа цөөн тул богино алхамд үнэ өөрчлөгдөхгүй байх нь элбэг.":"";
   $(".lnote").textContent=[r.note,warn].filter(Boolean).join(" ");
   tickLive();
 }
 function tickLive(){
   const r=live,due=$(".due");if(!due||!r?.running||!r.pending)return;
   const s=Math.max(0,Math.ceil((r.t0+(r.k+1)*r.step*1000-Date.now())/1000));
   due.textContent=s<60?s+" сек":Math.floor(s/60)+":"+String(s%60).padStart(2,"0");
 }
 // The step and on/off are saved, so the forecast keeps running on the next SPY chart too.
 async function applyPrefs(){
   const {liveOn=false,liveStep=5}=await prefs.get(["liveOn","liveStep"]);
   if(!ui)return;
   if(liveOn&&!(live?.running&&live.step===liveStep)){setForm(liveStep);liveStart(liveStep)}
   else if(!liveOn&&live?.running){liveStop();paintLive()}
   else setForm(liveStep);
 }
 chrome.storage.onChanged.addListener((c,area)=>{if(area==="local"&&(c.liveOn||c.liveStep)&&token)applyPrefs()});

 const CSS='*{box-sizing:border-box}section{background:#121c26;color:#eef5f1;border:1px solid #557260;border-radius:12px;width:300px;max-height:calc(100vh - 32px);overflow:auto;padding:14px;font:13px/1.5 system-ui;box-shadow:0 10px 28px #0007}header,footer,p{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:0}h2{font:bold 16px system-ui;margin:0}.date,small{color:#b0c2ce;font-size:11px}small{display:block;margin:8px 0 5px}p{padding:5px 0;border-bottom:1px solid #2b3841}p span{color:#aff0c9;font-variant-numeric:tabular-nums}footer{margin-top:9px}button{font:600 12px system-ui;background:#adf0c7;color:#17261b;border:0;border-radius:5px;padding:6px 10px;cursor:pointer}button.off{background:#35313b;color:#ffd0d5}button.quiet{background:#1b2831;color:#cfe9da;border:1px solid #40544b}'+
  '.live{margin-top:10px;padding-top:9px;border-top:1px solid #3a4c55}.lhead{display:flex;justify-content:space-between;align-items:center;gap:6px}.lhead b{font-size:13px}.state{font-size:10px;color:#b0c2ce;border:1px solid #3a4c55;border-radius:9px;padding:0 6px}.state:empty{display:none}.state[data-s=regular]{color:#aff0c9;border-color:#4f7a62}'+
  'label{display:block;font-size:11px;color:#b0c2ce;margin:5px 0 3px}.row{display:flex;gap:6px}input,select{font:13px system-ui;background:#1b2831;color:#fff;border:1px solid #40544b;border-radius:5px;padding:5px 6px;min-width:0}input{width:64px}select{width:68px}.row button{flex:1}.err{color:#ffb4bd;font-size:11px;min-height:0}.err:empty{display:none}'+
  '.lout{margin-top:8px}.lp{display:flex;justify-content:space-between;align-items:baseline;gap:8px}.lq{font-size:12px;color:#d6e2e8}.lpv{font:700 20px system-ui;font-variant-numeric:tabular-nums}.lpv.up{color:#7ee2a8}.lpv.down{color:#ff9ea9}.track{height:5px;border-radius:3px;background:#5b3a42;overflow:hidden;margin:3px 0}.track i{display:block;height:100%;background:#7ee2a8}'+
  '.lsub,.lstats,.lastline,.lsrc,.lnote{font-size:11px;color:#b0c2ce;margin-top:2px}.lsub b{color:#eef5f1}.lnote{color:#ffd9a0}.lnote:empty,.lastline:empty,.lsrc:empty{display:none}.strip{display:flex;gap:2px;flex-wrap:wrap;margin-top:5px}.strip i{width:6px;height:10px;border-radius:1px;background:#4a5761}.strip i.hit{background:#7ee2a8}.strip i.miss{background:#ff7d8c}';
 function start(m){
   stop();if(Date.now()>=m.end||!TalbarTools.isSpy(location.href,document.title)||!TalbarTools.clean(m.forecast))return false;
   token=m.token;expires=m.end;
   host=document.createElement("div");host.style.cssText="all:initial!important;position:fixed!important;right:16px!important;top:16px!important;z-index:2147483647!important;display:block!important";
   ui=host.attachShadow({mode:"closed"});
   ui.innerHTML=`<style>${CSS}</style><section aria-label="SPY таамаг"><header><h2>Талбар · SPY</h2><span>5 арилжааны өдөр</span></header><div class="date"></div><small>Загвар · Өсөх / Буурах буюу хэвээр</small><div class="models"></div>
   <div class="live"><div class="lhead"><b>Одоо · хугацааны таамаг</b><span class="state"></span></div>
   <form><label for="n">Хэдий хугацааг таамаглах вэ?</label><div class="row"><input id="n" type="number" min="1" max="60" step="1" value="5" inputmode="numeric" aria-label="Хугацаа"><select id="unit" aria-label="Нэгж"><option value="1">сек</option><option value="60">мин</option></select><button id="go" type="submit">Эхлүүлэх</button></div><div class="err" role="alert"></div></form>
   <div class="lout" hidden><div class="lp"><span class="lq"></span><b class="lpv"></b></div><div class="track"><i></i></div><div class="lsub"><span></span><b class="due" hidden></b></div><div class="lastline"></div><div class="lstats"></div><div class="strip"></div><div class="lsrc"></div><div class="lnote"></div></div></div>
   <footer><span class="timer"></span><button type="button" class="quiet" id="close">Хаах</button></footer></section>`;
   // Keys typed in the box stay in the box (chart sites open their own search on typing).
   for(const type of ["keydown","keyup","keypress"])host.addEventListener(type,e=>e.stopPropagation());
   document.documentElement.append(host);
   $("#close").onclick=()=>stop(true,true);
   $("form").onsubmit=async e=>{
     e.preventDefault();$(".err").textContent="";
     if(live?.running){await prefs.set({liveOn:false});liveStop();paintLive();return}
     const t=typed();
     if(t.error){$(".err").textContent=t.error;return}
     await prefs.set({liveStep:t.step,liveOn:true});
     applyPrefs();
   };
   paint(m.forecast,m.cached);
   let lastSync=Date.now();
   const clock=()=>{
     if(!check())return;
     const sec=Math.max(0,Math.ceil((expires-Date.now())/1000));
     $(".timer").textContent=sec>6*3600?"Таб хаах хүртэл":"Үлдсэн "+Math.floor(sec/60)+":"+String(sec%60).padStart(2,"0");
     tickLive();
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
   applyPrefs();
   return true;
 }
 chrome.runtime.onMessage.addListener((m,sender,reply)=>{
   if(sender.id!==chrome.runtime.id)return;
   if(m.kind==="overlay-start")reply({ok:start(m)});
   if(m.kind==="overlay-stop" && token===m.token){stop();reply({ok:true})}
   if(m.kind==="overlay-ping")reply({ok:!!token&&token===m.token});
 });

})();
