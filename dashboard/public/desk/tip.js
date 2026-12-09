// One floating box with the date, time and values of the point under the pointer on a chart.
// It appears once the pointer has rested on a chart for a second, then follows it until it leaves.
// It lives on <body>, so charts that redraw every second do not remove it.
const DELAY=1000;
let el=null,timer=null,shown=false,html=null,x=0,y=0;

function place(){
  if(!el)return;
  const pad=14,w=el.offsetWidth,h=el.offsetHeight;
  let left=x+pad,top=y+pad;
  if(left+w>innerWidth-8)left=x-w-pad;
  if(top+h>innerHeight-8)top=y-h-pad;
  el.style.left=Math.max(8,left)+"px";el.style.top=Math.max(8,top)+"px";
}
function paint(){
  const content=html?.();
  if(!content){tipHide();return}
  if(!el){el=document.createElement("div");el.className="chart-tip";el.setAttribute("role","tooltip");document.body.append(el)}
  el.innerHTML=content;el.hidden=false;place();
}
// getHTML is read again whenever the box is drawn, so it always shows the latest values.
export function tipMove(e,getHTML){
  x=e.clientX;y=e.clientY;html=getHTML;
  if(shown){paint();return}
  if(!timer)timer=setTimeout(()=>{timer=null;shown=true;paint()},DELAY);
}
// Keyboard focus shows the box at once, next to the element.
export function tipAt(target,getHTML){
  const r=target.getBoundingClientRect();x=r.left+r.width/2;y=r.top+12;html=getHTML;shown=true;paint();
}
export function tipHide(){
  clearTimeout(timer);timer=null;shown=false;html=null;
  if(el)el.hidden=true;
}
// Live prices: redraw an open box with the newest values.
export function tipRefresh(){if(shown)paint()}
