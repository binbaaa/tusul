import {icon,esc,last,previous,delta,percent,price,ticker,shortDate,num,summary,isOld} from "./view.js";
import {STATIC} from "./site.js";
import {PROVIDERS,buildPrompt,checkConfig,askAI} from "./ai.js";
const convo=[];
const STORE="talbar.ai";
let cfg=readConfig(),serverKey=false,waiting=false,opener=null,draft="";
// The connection stays for this tab (sessionStorage), or on this device when the visitor asks.
function readConfig(){
 for(const store of [sessionStorage,localStorage]){
   try{const saved=JSON.parse(store.getItem(STORE));if(saved)return {...checkConfig(saved),remember:store===localStorage}}catch{}
 }
 return null;
}
// next: {provider,base,model,key,remember}, or null to forget. Throws a Mongolian message if invalid.
function setConfig(next){
 const clean=next?{...checkConfig(next),remember:!!next.remember}:null;
 for(const store of [sessionStorage,localStorage])try{store.removeItem(STORE)}catch{}
 cfg=clean;
 if(cfg)try{(cfg.remember?localStorage:sessionStorage).setItem(STORE,JSON.stringify({provider:cfg.provider,base:cfg.base,model:cfg.model,key:cfg.key}))}catch{}
 return cfg;
}
function aiStatus(){return Boolean(cfg)||(!STATIC&&serverKey)}
const aiLabel=()=>cfg?PROVIDERS[cfg.provider].name+" · "+cfg.model:"NVIDIA · серверийн түлхүүр";
async function readStatus(){
 if(STATIC)return;
 try{const response=await fetch("/api/ai-status");serverKey=(await response.json()).configured===true}catch{}
}
function chatState(){return {cfg,server:serverKey}}
function localAnswer(q,s){
 const text=q.toUpperCase();
 const r=s.rows.find(a=>new RegExp("\\b"+a.id+"\\b","i").test(text));
 const selected=s.rows.find(a=>a.id===s.selected);
 if(q.includes("загвар")||q.includes("таамаг")){
   if(r&&r.id!=="SPY")return `${ticker(r)}-д бэлтгэсэн загвар байхгүй. Гурван загвар SPY-ийн хаагдсан өдрийн өгөгдлийг ашигладаг.`;
   const f=s.forecast;if(!f)return "SPY-ийн баталгаажсан тооцоо одоогоор ирээгүй байна.";
   return `${shortDate(f.asOf)}-ны SPY хаалтаар тооцсон өсөх магадлал:\n${f.models.map(m=>m.name+"  "+num(m.up*100,1)+"%").join("\n")}\n\nХугацаа нь дараагийн нээлтээс таван арилжааны өдрийн дараах нээлт хүртэл. Эдгээр хувь нь загварын үнэлгээ.${Number.isFinite(f.baseline)?`\nЖишиг (түүхэн өсөлтийн давтамж): ${num(f.baseline*100,1)}%.${f.evaluation&&!f.evaluation.beats_baseline?" Шалгалтад загварууд энэ жишгээс илүү таамаглаж чадаагүй тул арилжааны дохио биш.":""}`:""}`;
 }
 if(r||q.includes("нээлт")||q.includes("эхлэх")){
   const a=r||selected;
   return `${ticker(a)} · ${shortDate(last(a)[0])}\nСүүлийн ханш ${price(a)}, өмнөх ажиглалтаас ${percent(delta(a))}. `+
   (a.kind==="fx"?`Өмнөх лавлах ханш ${price(a,previous(a)[4])}. Валютын эх сурвалж өдрийн лавлах ханш гаргадаг.`:
     `Нээлтийн үнэ ${price(a,last(a)[1])}. Өдрийн доод ${price(a,last(a)[3])}, дээд ${price(a,last(a)[2])}.`)+`\n\nЭх сурвалж: ${a.source}${a.archived?" · хадгалсан мэдээлэл":""}.`;
 }
 if(/аль|али|арилжаа|ажигла|өсөлт|бууралт|хөдөлгөөн|өнөөдөр|тойм/i.test(q)){
   const list=s.rows.filter(a=>a.kind!=="fx"), sorted=[...list].sort((a,b)=>delta(b)-delta(a));
   const high=sorted[0],low=sorted.at(-1);
   const describe=a=>`${ticker(a)} ${percent(delta(a))} (${shortDate(last(a)[0])}, ${price(a)}).`;
   return `Самбарын хувьцаа, ETF, койноос хамгийн өндөр өөрчлөлттэй нь ${describe(high)} Хамгийн бага өөрчлөлттэй нь ${describe(low)}\n\nЭдгээрийг ажиглах жагсаалтад харьцуулж болно. Зах зээл бүр өөр өдрийн хаалттай байж болно. Өнгөрсөн өөрчлөлт дараагийн арилжааны ашгийг тогтоохгүй.`+
   ([high,low].some(a=>a.archived||isOld(a))?" Харьцуулалтад хадгалсан эсвэл хуучин огноотой ханш орсон.":"");
 }
 return "Түлхүүргүй товч тоймоор хөрөнгийн тэмдэг (жишээ нь BTC), нээлтийн үнэ, өдрийн хөдөлгөөн эсвэл SPY-ийн таамгийг асууж болно. Чөлөөт асуултад хариулт авахын тулд «AI холболт»-оос OpenAI, Claude, Gemini зэрэг дурын AI үйлчилгээний API түлхүүрээ холбоорой.";
}
function paintChat(){
 const panel=document.querySelector("#chat-panel");
 if(!panel||panel.hidden)return;
 const ai=aiStatus();
 panel.innerHTML=`<div class="chat-head"><span class="bot-avatar">${icon("spark",21)}</span><div><h2>Талбар туслах</h2><small>${ai?esc(aiLabel()):"Түлхүүргүй · Тоон тойм"}</small></div><button class="icon-button" data-do="settings" aria-label="AI холболт">${icon("key",16)}</button><button class="icon-button" data-do="close-chat" aria-label="Чатыг хаах">${icon("close",17)}</button></div>
 <div class="chat-stream" aria-live="polite">${convo.length?convo.map(m=>`<div class="message ${m.role==="user"?"me":"them"}">${m.role==="assistant"?`<b>${esc(m.mode)}</b>`:""}<p>${esc(m.content)}</p></div>`).join(""):`<div class="chat-hello">${icon("activity",25)}<h3>Юуг харьцуулах вэ?</h3><p>Самбар дээрх үнэ, өөрчлөлт, SPY-ийн таамгаас асуугаарай.</p></div><div class="suggestions">${["Өнөөдөр аль арилжааг ажиглавал тохиромжтой вэ?","SPY-ийн 3 загвар юу гэж байна?","BTC-ийн нээлтийн үнэ хэд вэ?"].map(t=>`<button data-ask="${esc(t)}">${esc(t)}</button>`).join("")}</div>`}${waiting?'<p class="typing">Хариултыг бэлтгэж байна…</p>':""}</div>
 ${ai?"":`<button class="connect-chat" data-do="settings">${icon("key",14)} Дурын AI үйлчилгээ холбох</button>`}<form id="chat-form"><label class="sr" for="chat-q">Асуултаа бичих</label><input id="chat-q" maxlength="900" placeholder="Асуултаа бичих…" autocomplete="off" value="${esc(draft)}" ${waiting?"disabled":""}><button type="submit" aria-label="Асуулт илгээх" ${waiting?"disabled":""}>${icon("send",17)}</button></form>`;
 const stream=panel.querySelector(".chat-stream");stream.scrollTop=stream.scrollHeight;
 panel.querySelector("#chat-q").oninput=e=>{draft=e.target.value};
}
function openChat(){
 const panel=document.querySelector("#chat-panel");
 if(!panel.hidden){closeChat();return}
 opener=document.activeElement;panel.hidden=false;document.querySelector(".chat-launch").hidden=true;paintChat();panel.querySelector("input")?.focus();
}
function closeChat(){document.querySelector("#chat-panel").hidden=true;document.querySelector(".chat-launch").hidden=false;opener?.focus()}
async function ask(q,s){
 q=(q||"").trim();if(!q||q.length>900||waiting)return;
 const history=convo.slice(-4).map(({role,content})=>({role,content}));
 convo.push({role:"user",content:q});draft="";waiting=true;paintChat();
 const mode=aiStatus()?aiLabel():"Тоон тойм";
 let answer;
 try{
   const context={selected:s.selected,SPY:s.forecast,markets:s.rows.map(summary)};
   if(aiStatus()&&STATIC){
     // GitHub Pages has no server: the browser asks the provider itself.
     if(PROVIDERS[cfg.provider].serverOnly)throw Error(PROVIDERS[cfg.provider].name+" хөтчөөс шууд хандахыг зөвшөөрдөггүй. Өөр үйлчилгээ сонгох, эсвэл dashboard-ыг компьютер дээрээ ажиллуулна уу.");
     answer=await askAI(cfg,buildPrompt(q,history,{today:new Date().toISOString().slice(0,10),...context}),{browser:true});
   }else if(aiStatus()){
     const ai=cfg?{provider:cfg.provider,base:cfg.base,model:cfg.model,key:cfg.key}:undefined;
     const resp=await fetch("/api/chat",{method:"POST",headers:{"Content-Type":"application/json"},
       body:JSON.stringify({question:q,history,context,ai}),signal:AbortSignal.timeout(65000)});
     const data=await resp.json();
     if(!resp.ok)throw Error(data.error || "Холболт тасарлаа.");
     answer=data.answer;
   }else{answer=localAnswer(q,s)}
   convo.push({role:"assistant",mode,content:answer});
 }catch(error){convo.push({role:"assistant",mode:"Холболтын мэдээлэл",content:error.name==="TimeoutError"?"Хариу удаж байна. Дахин оролдоно уу.":error.message})}
 finally{waiting=false;paintChat();if(!document.querySelector("#chat-panel").hidden)document.querySelector("#chat-q")?.focus()}
}

export {openChat,closeChat,ask,paintChat,setConfig,readStatus,chatState};
