// Where the page is served from.
// market/local.mjs serves it at "/" with a live /api/ on this computer.
// The GitHub Pages copy (market/build-pages.mjs) has no server: its page sets the repo folder
// as root, and every GET answer of /api/ is a JSON file that a scheduled workflow rebuilds.
const meta=name=>document.querySelector(`meta[name="${name}"]`)?.content;
export const ROOT=meta("talbar-root")||"/";
export const STATIC=meta("talbar-static")==="1";
export const at=path=>ROOT+path.replace(/^\//,"");
// "/api/quick/bars?res=1m" stays as it is locally and becomes "<root>api/quick/bars-1m.json" on Pages.
export function api(path){
  if(!STATIC)return path;
  const url=new URL(path,"http://talbar");
  const res=url.searchParams.get("res");
  return at(url.pathname.slice(1)+(res?"-"+res:"")+".json");
}
// The page within the site: "" for the overview, "analysis" for the analysis page.
export const route=()=>location.pathname.startsWith(ROOT)?location.pathname.slice(ROOT.length).replace(/(\.html)?\/?$/,""):"";
