// Private, EMPTY homologation. No fixture database, no API process, no fake
// accounts. The gateway permits only protected read-only UI routes.
import http from "node:http";
import {spawn} from "node:child_process";
import {randomBytes,createHash,timingSafeEqual} from "node:crypto";
import {fileURLToPath} from "node:url";
import path from "node:path";
const root=fileURLToPath(new URL("../",import.meta.url));
const hash=process.env.ATHLYON_PREVIEW_PASSWORD_HASH;
if(!hash||!(/^[0-9a-f]{64}$/.test(hash)))throw new Error("Preview access not configured");
const configuredOrigin=process.env.ATHLYON_PREVIEW_ORIGIN||process.env.RENDER_EXTERNAL_URL;
if(!configuredOrigin)throw new Error("Preview external origin not configured");
const publicOrigin=new URL(configuredOrigin);
if(publicOrigin.protocol!=="https:"&&!(publicOrigin.protocol==="http:"&&publicOrigin.hostname==="127.0.0.1"))throw new Error("HTTPS required");
const localOrigin=publicOrigin.protocol==="http:"&&publicOrigin.hostname==="127.0.0.1";
const ownerUsername=process.env.ATHLYON_PREVIEW_USERNAME||undefined;
if(!ownerUsername||!(/^[a-zA-Z0-9_.-]{1,64}$/.test(ownerUsername)))throw new Error("Preview username not configured");
const passwordHash=Buffer.from(hash,"hex");
const gate=randomBytes(32).toString("hex");
const nextOrigin="http://127.0.0.1:3100";
const listenPort=Number(process.env.PORT||10000);
if(!Number.isInteger(listenPort)||listenPort<1024||listenPort>65535||listenPort===3100)throw new Error("Invalid listening port");
const workerEnv={...process.env};for(const name of ["ATHLYON_PREVIEW_PASSWORD_HASH","ATHLYON_PREVIEW_USERNAME","ATHLYON_LOCAL_DB_DIR","ATHLYON_PRIVATE_PREVIEW","ATHLYON_PREVIEW_GATE","ATHLYON_EMPTY_GATE","ATHLYON_EMPTY_HOMOLOGATION","ATHLYON_API_PORT","ATHLYON_LOW_MEMORY_PREVIEW"])delete workerEnv[name];
let stopped=false,ready=false,server,children=[];
function child(args,env,cwd=root){
 const p=spawn(process.execPath,args,{cwd,env,stdio:["ignore","pipe","pipe"]});
 children.push(p);
 // Never log request bodies, headers, passwords, codes or secret proofs.
 for(const stream of [p.stdout,p.stderr])stream.on("data",()=>{});
 p.once("error",()=>shutdown(1));
 p.once("exit",()=>{if(!stopped)shutdown(1)});
 return p;
}
function shutdown(code=0){if(stopped)return;stopped=true;ready=false;if(server)server.close();for(const p of children)p.kill("SIGTERM");setTimeout(()=>process.exit(code),700).unref()}
process.on("SIGTERM",()=>shutdown());process.on("SIGINT",()=>shutdown());
async function waitHealth(url){for(let i=0;i<100;i++){if(stopped)throw Error("Stopped");try{let r=await fetch(url,{signal:AbortSignal.timeout(2000),redirect:"error"});if(r.ok)return}catch{}await new Promise(r=>setTimeout(r,500))}throw Error("Service startup timed out")}
function permitted(pathname,method){
 if(method!=="GET"&&method!=="HEAD")return false;
 return ["/","/landing","/app","/institucional","/desenvolvedores","/manifest.webmanifest","/favicon.ico"].includes(pathname)||/^\/app\/(aluno|professor|gestor)$/.test(pathname)||pathname.startsWith("/icons/")||pathname.startsWith("/_next/static/");
}
function authenticated(header){
 if(typeof header!=="string"||header.length>600||!header.startsWith("Basic "))return false;
 let value;try{value=Buffer.from(header.slice(6),"base64").toString("utf8")}catch{return false}
 const sep=value.indexOf(":");if(sep<0||value.slice(0,sep)!==ownerUsername)return false;
 return timingSafeEqual(createHash("sha256").update(value.slice(sep+1)).digest(),passwordHash);
}
const reply=(res,status,body,extra={})=>{res.writeHead(status,{"Content-Type":"text/plain; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff","X-Robots-Tag":"noindex, nofollow","Referrer-Policy":"no-referrer",...extra});res.end(body)};
let outstanding=0;
const denyHeaders=new Set(["host","connection","authorization","proxy-authorization","proxy-connection","transfer-encoding","upgrade","keep-alive","te","trailer","forwarded","x-demo-session","x-athlyon-preview-gate","x-athlyon-empty-gate","cookie","x-middleware-subrequest","x-middleware-rewrite"]);
const dropHeader=(k)=>denyHeaders.has(k)||k.startsWith("x-forwarded-")||k.startsWith("x-vercel-")||k.startsWith("x-render-");
try{
 child(["--max-old-space-size=128","node_modules/next/dist/bin/next","start","--hostname","127.0.0.1","--port","3100"],{...workerEnv,NODE_ENV:"production",ATHLYON_EMPTY_HOMOLOGATION:"1",ATHLYON_EMPTY_GATE:gate,NEXT_TELEMETRY_DISABLED:"1"},path.join(root,"frontend"));
 await waitHealth(nextOrigin+"/");
 server=http.createServer({requestTimeout:20000,headersTimeout:10000,maxHeaderSize:16384},(req,res)=>{
  const method=req.method??"GET",raw=req.url??"";
  if(raw==="/healthz"&&method==="GET"){reply(res,ready?200:503,ready?"ready":"starting");return}
  if(req.headers.host!==publicOrigin.host){reply(res,421,"Destino inválido");return}
  if(!authenticated(req.headers.authorization)){reply(res,401,"Athlyon privado. Acesso exclusivo da homologação.",{"WWW-Authenticate":'Basic realm="Athlyon privado", charset="UTF-8"'});return}
  if(!raw.startsWith("/")||raw.startsWith("//")||/[\\\\\x00-\x1f]/.test(raw)){reply(res,400,"Endereço inválido");return}
  const parsed=new URL(raw,nextOrigin);
  if(parsed.origin!==nextOrigin||!permitted(parsed.pathname,method)){reply(res,404,"Em atualização");return}
  const origin=req.headers.origin;
  if(origin&&origin!==publicOrigin.origin){reply(res,403,"Origem inválida");return}
  if(method!=="GET"&&method!=="HEAD"&&!(origin===publicOrigin.origin||(!origin&&req.headers["sec-fetch-site"]==="same-origin"))){reply(res,403,"Origem inválida");return}
  if(req.headers["sec-fetch-site"]==="cross-site"&&method!=="GET"&&method!=="HEAD"){reply(res,403,"Origem inválida");return}
  if(Number(req.headers["content-length"]??0)>65536){reply(res,413,"Solicitação demasiado longa");return}
  if(outstanding>=24){reply(res,503,"Aguarde e tente novamente");return}
  outstanding++;let complete=false;const countDone=()=>{if(!complete){complete=true;outstanding--}};res.on("close",countDone);
  const headers={};for(const [k,v] of Object.entries(req.headers)){if(v!==undefined&&!dropHeader(k)&&k!=="origin")headers[k]=v;}
  headers.host="127.0.0.1:3100";headers["x-forwarded-host"]="127.0.0.1:3100";headers["x-forwarded-proto"]="http";headers["x-forwarded-port"]="3100";
  headers["x-athlyon-empty-gate"]=gate;
  if(origin)headers.origin=nextOrigin;
  const upstream=http.request(nextOrigin+parsed.pathname+parsed.search,{method,headers,timeout:20000},up=>{
   const result={};for(const [k,v] of Object.entries(up.headers)){if(v!==undefined&&!dropHeader(k)&&k!=="set-cookie"&&k!=="location")result[k]=v}
   if(up.headers.location){const loc=new URL(up.headers.location,nextOrigin);if(loc.origin!==nextOrigin){up.resume();reply(res,502,"Redirecionamento não disponível");return}result.location=loc.pathname+loc.search}
   result["cache-control"]="private, no-store";result["x-robots-tag"]="noindex, nofollow";result["referrer-policy"]="no-referrer";result["x-content-type-options"]="nosniff";
   res.writeHead(up.statusCode??502,result);up.pipe(res);
  });
  upstream.on("timeout",()=>upstream.destroy());
  upstream.on("error",()=>{if(!res.headersSent)reply(res,502,"Serviço indisponível");else res.destroy()});
  let bytes=0;req.on("data",chunk=>{bytes+=chunk.length;if(bytes>65536)upstream.destroy()});req.on("aborted",()=>upstream.destroy());req.pipe(upstream);
 });
 ready=true;
 server.listen(listenPort,localOrigin?"127.0.0.1":"0.0.0.0",()=>console.log("Athlyon private empty homologation ready"));
}catch(e){console.error("Empty homologation startup failed");shutdown(1)}
