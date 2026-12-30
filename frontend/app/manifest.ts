import type {MetadataRoute} from "next";
export default function manifest():MetadataRoute.Manifest{return {
 name:"Athlyon · Gestão fitness",short_name:"Athlyon",description:"Portal web de gestão fitness",lang:"pt-BR",
 id:"/app",start_url:"/app",scope:"/app",display:"standalone",background_color:"#f4f5f8",theme_color:"#16684f",
 icons:[{src:"/icons/athlyon-192.png",sizes:"192x192",type:"image/png",purpose:"any"},{src:"/icons/athlyon-512.png",sizes:"512x512",type:"image/png",purpose:"any"},{src:"/icons/athlyon-maskable.png",sizes:"512x512",type:"image/png",purpose:"maskable"}]
}}
