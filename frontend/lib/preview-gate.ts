// Server-only: a private preview request is recognized only by a random
// process-local proof set by the authenticated loopback gateway.
import {timingSafeEqual} from "node:crypto";
export function fixtureRequestAllowed(headers:{get(name:string):string|null}):boolean{
 if(process.env.NODE_ENV==="development")return true;
 const expected=process.env.ATHLYON_PREVIEW_GATE;
 if(process.env.ATHLYON_PRIVATE_PREVIEW!=="1"||!expected||!/^([0-9a-f]{64})$/.test(expected))return false;
 const proof=headers.get("x-athlyon-preview-gate");
 if(!proof||!/^([0-9a-f]{64})$/.test(proof))return false;
 return timingSafeEqual(Buffer.from(proof,"hex"),Buffer.from(expected,"hex"));
}
// A proxy-authenticated request already had its public origin checked.
// Inside the loopback process Next may normalize 127.0.0.1 to localhost;
// accept only the two loopback aliases at the same scheme and port.
export function sameFixtureOrigin(origin:string,target:string):boolean{
 if(origin===target)return true;
 try{
  const a=new URL(origin),b=new URL(target);
  return a.protocol===b.protocol&&a.port===b.port&&["127.0.0.1","localhost"].includes(a.hostname)&&["127.0.0.1","localhost"].includes(b.hostname)&&a.pathname==="/"&&!a.search&&!a.hash&&!a.username&&!a.password;
 }catch{return false}
}
