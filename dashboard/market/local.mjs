// Run from any directory with Node 22.13+.
import {createServer} from "node:http";
import {readFile} from "node:fs/promises";
import {fileURLToPath} from "node:url";
import path from "node:path";
import {handleAPI} from "./api.mjs";
const root=fileURLToPath(new URL("../public",import.meta.url));
const port=Number(process.env.PORT || 8080);
// On this computer the server answers only 127.0.0.1/localhost, which guards against DNS rebinding.
// On a host such as Render, HOST=0.0.0.0 makes it answer its public address behind the host's HTTPS proxy.
const bind=process.env.HOST || "127.0.0.1";
const hosted=bind!=="127.0.0.1";
const origin="http://"+(hosted?bind:"127.0.0.1")+":"+port;
const types={".html":"text/html; charset=utf-8",".js":"text/javascript; charset=utf-8",".css":"text/css; charset=utf-8",".json":"application/json",".svg":"image/svg+xml",".zip":"application/zip"};
import {shell} from "./shell.mjs";
createServer(async(req,res)=>{
  try{
    const host=req.headers.host;
    if(!hosted&&!["127.0.0.1:"+port,"localhost:"+port].includes(host)){res.writeHead(403).end();return}
    const proto=hosted&&req.headers["x-forwarded-proto"]==="https"?"https":"http";
    const url=new URL(req.url,proto+"://"+host);
    if(url.pathname.startsWith("/api/")){
      const chunks=[]; let bytes=0;
      for await(const piece of req){ bytes+=piece.length; if(bytes>32000){res.writeHead(413).end();return} chunks.push(piece); }
      const request=new Request(url,{method:req.method,headers:req.headers,body:req.method==="POST"?Buffer.concat(chunks):undefined});
      const result=await handleAPI(request,process.env.NVIDIA_API_KEY || "");
      res.writeHead(result.status,Object.fromEntries(result.headers));res.end(Buffer.from(await result.arrayBuffer()));return;
    }
    if(!["GET","HEAD"].includes(req.method)){res.writeHead(405).end();return}
    if(["/","/analysis","/analysis/"].includes(url.pathname)){res.writeHead(200,{"content-type":types[".html"]}).end(shell);return}
    const name=decodeURIComponent(url.pathname);
    if(!name.startsWith("/desk/")||name.includes("..")||name.includes("\\")){res.writeHead(404).end();return}
    const file=await readFile(path.join(root,name));
    res.writeHead(200,{"Content-Type":types[path.extname(name)]||"application/octet-stream","X-Content-Type-Options":"nosniff"}).end(req.method==="HEAD"?undefined:file);
  }catch{res.writeHead(404).end()}
}).listen(port,bind,()=>console.log("Талбар: "+origin));
