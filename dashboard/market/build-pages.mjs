// Builds the GitHub Pages copy of the dashboard: node market/build-pages.mjs [out-dir]
// Pages serves only files, so this saves each GET answer of /api/ as a JSON file next to the page.
// .github/workflows/pages.yml runs it on every push and about every 10 minutes for fresh prices.
import {cp,mkdir,rm,writeFile} from "node:fs/promises";
import {fileURLToPath} from "node:url";
import path from "node:path";
import {handleAPI} from "./api.mjs";
import {page} from "./shell.mjs";

const here=fileURLToPath(new URL(".",import.meta.url));
const out=path.resolve(process.argv[2]||path.join(here,"../_site"));
// "/tusul/" for https://binbaaa.github.io/tusul/; PAGES_ROOT overrides it, e.g. "/" for a custom domain.
const repo=(process.env.GITHUB_REPOSITORY||"").split("/")[1];
const root=process.env.PAGES_ROOT||(repo?"/"+repo+"/":"/");

// Saved file: api/market.json, api/quick/bars-1m.json … (public/desk/site.js reads the same names).
const routes=["/api/market","/api/quick/bars?res=1m","/api/quick/bars?res=5m","/api/quick/bars?res=1h","/api/quick/bars?res=1d"];
const fileFor=route=>{const u=new URL(route,"http://talbar"),res=u.searchParams.get("res");return u.pathname.slice(1)+(res?"-"+res:"")+".json"};

async function answer(route){
  for(let attempt=1;;attempt++){
    const res=await handleAPI(new Request("http://127.0.0.1"+route));
    if(res.ok)return Buffer.from(await res.arrayBuffer());
    if(attempt===3)throw Error(route+" → "+res.status+" "+await res.text());
    await new Promise(r=>setTimeout(r,5000*attempt));
  }
}

await rm(out,{recursive:true,force:true});
await cp(path.join(here,"../public/desk"),path.join(out,"desk"),{recursive:true});
const html=page(root,true);
// analysis.html answers /analysis on Pages; 404.html keeps any other address inside the app.
for(const name of ["index.html","analysis.html","404.html"])await writeFile(path.join(out,name),html);
for(const route of routes){
  const file=path.join(out,fileFor(route));
  await mkdir(path.dirname(file),{recursive:true});
  const body=await answer(route);
  await writeFile(file,body);
  console.log(fileFor(route).padEnd(24),(body.length/1024).toFixed(0).padStart(5)+" KB");
}
console.log("Талбар Pages: "+out+" (root "+root+")");
