import {headers} from "next/headers";
import {fixtureRequestAllowed} from "../../lib/preview-gate";
import {PortalLanding} from "./PortalLanding";
import type {Metadata} from "next";
export const dynamic="force-dynamic";
export const metadata:Metadata={title:"Athlyon · Portal web",robots:{index:false,follow:false},manifest:"/manifest.webmanifest",icons:{icon:"/icons/athlyon.svg",apple:"/icons/athlyon-192.png"}};
export default async function Page(){return <PortalLanding enabled={fixtureRequestAllowed(await headers())}/>}
