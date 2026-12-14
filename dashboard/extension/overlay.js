(()=>{
 if(globalThis.talbarListen)return;
 globalThis.talbarListen=true;
 const prefs=chrome.storage.local;
 let host,tick,token,expires=0,ui,titleWatcher,refreshing=false;
 const $=s=>ui?.querySelector(s);
 function stop(notify=false,byUser=false){
   const old=token;token=null;clearInterval(tick);titleWatcher?.disconnect();snap=null;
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
   if(f.baseline!==null){
     const row=document.createElement("p"),name=document.createElement("strong"),values=document.createElement("span");
     row.className="base";name.textContent="Жишиг · түүхэн давтамж";values.textContent=(f.baseline*100).toFixed(1)+"%";
     row.append(name,values);list.append(row);
     if(!f.beats){const w=document.createElement("p");w.className="warn";w.textContent="Шалгалтад загварууд жишгээс илүү таамаглаж чадаагүй. Арилжааны дохио биш.";list.append(w)}
   }
 }

 /* ---------- Одоо: the Талбар dashboard's run, shown here ----------
    The dashboard computes (the same «Одоо» as on its page); this box shows its latest state and sends start/stop. */
 const MARKET={pre:"Арилжааны өмнөх цаг",regular:"Үндсэн арилжаа",post:"Арилжааны дараах цаг",closed:"Зах зээл хаалттай"};
 const FORMS={sec:["секундийн","секундэд"],min:["минутын","минутад"],hour:["цагийн","цагт"]};
 const hms=s=>[Math.floor(s/3600),Math.floor(s%3600/60),s%60];
 const spanAs=(s,form)=>{const p=hms(s).map((v,i)=>[v,["hour","min","sec"][i]]).filter(x=>x[0]);return p.map(([v,u],i)=>v+" "+(i===p.length-1?FORMS[u][form]:{hour:"цаг",min:"минут",sec:"секунд"}[u])).join(" ")};
 const money=v=>"$"+Number(v).toFixed(2);
 const pct=v=>v===null||v===undefined?"—":(v*100).toFixed(1)+"%";
 const ubTime=ms=>new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Ulaanbaatar",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"}).format(ms);
 let snap=null,closed=false,sending=false;
 function typed(){
   const v=["#h","#m","#s"].map(id=>$(id).value===""?0:Number($(id).value));
   if(v.some(x=>!Number.isInteger(x)||x<0))return {error:"0 буюу эерэг бүхэл тоо бичнэ."};
   if(v[1]>59||v[2]>59)return {error:"Минут, секунд 0–59 хооронд."};
   const s=v[0]*3600+v[1]*60+v[2];
   if(s<5||s>86400)return {error:"5 секундээс 24 цагийн хооронд."};
   return {step:s};
 }
 function setForm(step){
   if(!ui)return;
   const [h,m,s]=hms(step);$("#h").value=h;$("#m").value=m;$("#s").value=s;
 }
 async function command(action,step){
   sending=true;paintLive();
   try{
     const r=await chrome.runtime.sendMessage({kind:"live-cmd",token,action,step});
     if(!r?.ok)throw Error(r?.error||"Талбар самбартай холбогдож чадсангүй.");
     closed=false;
   }catch(e){$(".err").textContent=e.message}
   finally{sending=false;paintLive()}
 }
 function paintLive(){
   if(!ui)return;
   const r=snap,on=!!r?.running;
   for(const id of ["#h","#m","#s"])$(id).disabled=sending;
   const go=$("#go");go.disabled=sending;go.textContent=sending?"Самбартай холбогдож байна…":on?"Хугацааг солих":"Эхлүүлэх";
   $(".lout").hidden=!r;
   $(".lfrom").textContent=on?"Талбар самбарын «Одоо»-той холбоотой: аль нэгийг унтраахад хоёулаа унтарна.":"Талбар самбарын «Одоо»-г асааж байна (хаалттай бол арын табд нээгдэнэ)…";
   if(!r)return;
   const st=r.stats,cur=r.pending,last=r.last;
   $(".state").textContent=r.state?MARKET[r.state]:"";$(".state").dataset.s=r.state||"";
   $(".lq").textContent=cur?`Дараагийн ${spanAs(r.step,1)} өсөх магадлал`:on?r.phase:"Зогсоосон";
   const pv=$(".lpv");pv.textContent=cur?pct(cur.p):on?"…":pct(st.accuracy);
   pv.className="lpv "+(cur?(cur.p>=0.5?"up":"down"):"");
   $(".track i").style.width=cur?(cur.p*100).toFixed(1)+"%":"0";
   $(".lsub span").textContent=cur?`${money(cur.price)}-аас · ${ubTime(cur.t)} УБ · үр дүн `:!on&&st.judged?"AI-ийн зөв таамагласан хувь":"";
   $(".due").hidden=!cur||!r.due;
   $(".lstats").textContent=`Зөв ${st.hits}/${st.judged}${st.judged?" ("+pct(st.accuracy)+")":""} · ▲${st.ups} ▼${st.downs} ＝${st.flats} · сургалт ${r.trained}`;
   $(".strip").replaceChildren(...r.strip.map(v=>{const b=document.createElement("i");b.className=v===1?"hit":v===0?"miss":"flat";return b}));
   $(".lastline").textContent=last?`Өмнөх алхам: ${last.failed?"ханш ирсэнгүй":last.y===null?"＝ хэвээр":(last.y?"▲ ":"▼ ")+money(last.next)} · ${last.hit===true?"✓ Зөв":last.hit===false?"✗ Буруу":"тооцохгүй"}`:"";
   $(".lsrc").textContent=r.ext?`Ханш: Yahoo · бодит цаг (өргөтгөлөөр)${r.trade?" · "+ubTime(r.trade):""}`:r.delayed?"Ханш: TradingView · 15 минут хоцорно":r.trade?"Ханш: Yahoo · сүүлийн арилжаа "+ubTime(r.trade):"";
   const warn=r.state==="closed"?"Зах зээл хаалттай тул үнэ хөдлөхгүй, ихэнх алхам «хэвээр» гарна. Үндсэн арилжаа УБ-ын 22:30–05:00 (зун 21:30–04:00).":
     r.state&&r.state!=="regular"?MARKET[r.state]+": арилжаа цөөн тул богино алхамд үнэ өөрчлөгдөхгүй байх нь элбэг.":"";
   $(".lnote").textContent=[r.note,warn].filter(Boolean).join(" ");
   tickLive();
 }
 function tickLive(){
   const r=snap,due=$(".due");if(!due||!r?.running||!r.due)return;
   const left=r.due-Date.now(),s=Math.max(0,Math.ceil(left/1000));
   due.textContent=s<60?s+" сек":s<3600?Math.floor(s/60)+":"+String(s%60).padStart(2,"0"):Math.floor(s/3600)+":"+String(Math.floor(s/60)%60).padStart(2,"0")+":"+String(s%60).padStart(2,"0");
   // The dashboard tab may be hidden, where timers run late: wake it when a step is due.
   if(left<=0&&!kicking){kicking=true;chrome.runtime.sendMessage({kind:"live-kick",token}).catch(()=>{}).finally(()=>setTimeout(()=>{kicking=false},1500))}
 }
 let kicking=false;
 // The extension turns the dashboard's run on by itself when this box appears (background.js); the box
 // only shows the step and lets it be changed.
 async function applyPrefs(){
   const {liveStep=5}=await prefs.get("liveStep");
   if(ui)setForm(snap?.running?snap.step:liveStep);
 }

 const CSS='*{box-sizing:border-box}section{background:#121c26;color:#eef5f1;border:1px solid #557260;border-radius:12px;width:300px;max-height:calc(100vh - 32px);overflow:auto;padding:14px;font:13px/1.5 system-ui;box-shadow:0 10px 28px #0007}header,footer,p{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:0}h2{font:bold 16px system-ui;margin:0}.date,small{color:#b0c2ce;font-size:11px}small{display:block;margin:8px 0 5px}p{padding:5px 0;border-bottom:1px solid #2b3841}p span{color:#aff0c9;font-variant-numeric:tabular-nums}p.base strong,p.base span{color:#f2c14e}p.warn{display:block;color:#e9d9a8;font-size:11px;border:0}footer{margin-top:9px}button{font:600 12px system-ui;background:#adf0c7;color:#17261b;border:0;border-radius:5px;padding:6px 10px;cursor:pointer}button.off{background:#35313b;color:#ffd0d5}button.quiet{background:#1b2831;color:#cfe9da;border:1px solid #40544b}'+
  '.live{margin-top:10px;padding-top:9px;border-top:1px solid #3a4c55}.lhead{display:flex;justify-content:space-between;align-items:center;gap:6px}.lhead b{font-size:13px}.state{font-size:10px;color:#b0c2ce;border:1px solid #3a4c55;border-radius:9px;padding:0 6px}.state:empty{display:none}.state[data-s=regular]{color:#aff0c9;border-color:#4f7a62}'+
  'label{display:block;font-size:11px;color:#b0c2ce;margin:5px 0 3px}.row{display:flex;gap:6px}label.f{flex:1;margin:0;font-size:10px}input{display:block;width:100%;margin-top:2px;font:13px system-ui;text-align:center;background:#1b2831;color:#fff;border:1px solid #40544b;border-radius:5px;padding:5px 4px;min-width:0}input:disabled{opacity:.55}form>button{width:100%;margin-top:6px}.lfrom{font-size:11px;color:#8fa2b0;margin-top:4px}.err{color:#ffb4bd;font-size:11px;min-height:0}.err:empty{display:none}'+
  '.lout{margin-top:8px}.lp{display:flex;justify-content:space-between;align-items:baseline;gap:8px}.lq{font-size:12px;color:#d6e2e8}.lpv{font:700 20px system-ui;font-variant-numeric:tabular-nums}.lpv.up{color:#7ee2a8}.lpv.down{color:#ff9ea9}.track{height:5px;border-radius:3px;background:#5b3a42;overflow:hidden;margin:3px 0}.track i{display:block;height:100%;background:#7ee2a8}'+
  '.lsub,.lstats,.lastline,.lsrc,.lnote{font-size:11px;color:#b0c2ce;margin-top:2px}.lsub b{color:#eef5f1}.lnote{color:#ffd9a0}.lnote:empty,.lastline:empty,.lsrc:empty{display:none}.strip{display:flex;gap:2px;flex-wrap:wrap;margin-top:5px}.strip i{width:6px;height:10px;border-radius:1px;background:#4a5761}.strip i.hit{background:#7ee2a8}.strip i.miss{background:#ff7d8c}';
 function start(m){
   stop();if(Date.now()>=m.end||!TalbarTools.isSpy(location.href,document.title)||!TalbarTools.clean(m.forecast))return false;
   token=m.token;expires=m.end;
   host=document.createElement("div");host.style.cssText="all:initial!important;position:fixed!important;right:16px!important;top:16px!important;z-index:2147483647!important;display:block!important";
   ui=host.attachShadow({mode:"closed"});
   ui.innerHTML=`<style>${CSS}</style><section aria-label="SPY таамаг"><header><h2>Талбар · SPY</h2><span>5 арилжааны өдөр</span></header><div class="date"></div><small>Загвар · Өсөх / Буурах буюу хэвээр</small><div class="models"></div>
   <div class="live"><div class="lhead"><b>Одоо · хугацааны таамаг</b><span class="state"></span></div>
   <form><label>Хэдий хугацааг таамаглах вэ?</label><div class="row"><label class="f">Цаг<input id="h" type="number" min="0" max="24" value="0" inputmode="numeric"></label><label class="f">Минут<input id="m" type="number" min="0" max="59" value="0" inputmode="numeric"></label><label class="f">Секунд<input id="s" type="number" min="0" max="59" value="5" inputmode="numeric"></label></div><button id="go" type="submit">Эхлүүлэх</button><div class="err" role="alert"></div><div class="lfrom"></div></form>
   <div class="lout" hidden><div class="lp"><span class="lq"></span><b class="lpv"></b></div><div class="track"><i></i></div><div class="lsub"><span></span><b class="due" hidden></b></div><div class="lastline"></div><div class="lstats"></div><div class="strip"></div><div class="lsrc"></div><div class="lnote"></div></div></div>
   <footer><span class="timer"></span><button type="button" class="quiet" id="close" title="Өргөтгөл болон самбарын «Одоо»-г хамт унтраана">Унтраах</button></footer></section>`;
   // Keys typed in the box stay in the box (chart sites open their own search on typing).
   for(const type of ["keydown","keyup","keypress"])host.addEventListener(type,e=>e.stopPropagation());
   document.documentElement.append(host);
   $("#close").onclick=()=>stop(true,true);
   $("form").onsubmit=async e=>{
     e.preventDefault();$(".err").textContent="";
     const t=typed();
     if(t.error){$(".err").textContent=t.error;return}
     if(snap?.running&&snap.step===t.step){$(".err").textContent="Энэ хугацаагаар аль хэдийн тооцож байна.";return}
     await prefs.set({liveStep:t.step});
     command("start",t.step);
   };
   paint(m.forecast,m.cached);snap=m.snap??null;paintLive();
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
   if(m.kind==="live-snap"&&token&&token===m.token){const first=!snap?.running&&m.snap?.running;snap=m.snap;paintLive();if(first)setForm(snap.step)}
 });

})();
