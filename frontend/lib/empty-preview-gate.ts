// Recognizes only the read-only empty homologation gateway, never a fixture
// or a real customer identity. No authorization to business data is implied.
import {timingSafeEqual} from "node:crypto";
export function emptyPreviewRequestAllowed(headers:{get(name:string):string|null}):boolean{
 const expected=process.env.ATHLYON_EMPTY_GATE;
 if(process.env.NODE_ENV!=="production"||process.env.ATHLYON_EMPTY_HOMOLOGATION!=="1"||process.env.ATHLYON_PRIVATE_PREVIEW==="1"||!expected||!/^[0-9a-f]{64}$/.test(expected))return false;
 const proof=headers.get("x-athlyon-empty-gate");
 if(!proof||!/^[0-9a-f]{64}$/.test(proof))return false;
 return timingSafeEqual(Buffer.from(proof,"hex"),Buffer.from(expected,"hex"));
}
