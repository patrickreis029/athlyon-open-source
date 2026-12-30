import {headers} from "next/headers";
import {fixtureRequestAllowed} from "../../../lib/preview-gate";
import {notFound} from "next/navigation";
import type {Metadata} from "next";
import DemoShell from "../../demo-shell";
import {PortalLanding,profiles,type PortalRole} from "../PortalLanding";
export const dynamic="force-dynamic";
export const metadata:Metadata={title:"Athlyon · Portal web",robots:{index:false,follow:false},manifest:"/manifest.webmanifest",icons:{icon:"/icons/athlyon.svg",apple:"/icons/athlyon-192.png"}};
export default async function Page({params}:{params:Promise<{profile:string}>}){
  const {profile}=await params;
  if(!Object.hasOwn(profiles,profile))notFound();
  const role=profile as PortalRole;
  if(!fixtureRequestAllowed(await headers()))return <PortalLanding enabled={false} profile={role}/>;
  return <DemoShell key={role} portalRole={role} hostedPreview={process.env.NODE_ENV==="production"}/>;
}
