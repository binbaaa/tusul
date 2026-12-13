// Runs on Талбар dashboard pages. Relays the dashboard's «Одоо» run to the extension (which shows it on the
// SPY chart) and passes the extension's start/stop, wake-up and live-price answers back to the page.
(()=>{
 if(globalThis.talbarBridge)return;
 globalThis.talbarBridge=true;
 const toPage=m=>window.postMessage({talbar:1,from:"ext",...m},location.origin);
 const send=m=>chrome.runtime.sendMessage(m).catch(()=>null);
 window.addEventListener("message",e=>{
   const m=e.data;
   if(e.source!==window||m?.talbar!==1||m.from!=="page")return;
   if(m.type==="hello")toPage({type:"present"});
   if(m.type==="live")send({kind:"dash-live",snap:m.snap??null,step:m.step});
   if(m.type==="quote-req")send({kind:"dash-quote"}).then(r=>toPage({type:"quote",id:m.id,quote:r?.ok?{price:r.price,time:r.time,state:r.state}:null}));
 });
 chrome.runtime.onMessage.addListener((m,sender,reply)=>{
   if(sender.id!==chrome.runtime.id)return;
   if(m.kind==="dash-cmd"){toPage({type:"cmd",action:m.action,step:m.step});reply({ok:true})}
   if(m.kind==="dash-kick"){toPage({type:"kick"});reply({ok:true})}
 });
 send({kind:"dash-hello"});
 toPage({type:"present"});
})();
