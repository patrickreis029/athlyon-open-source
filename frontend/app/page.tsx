import {headers} from "next/headers";
import {fixtureRequestAllowed} from "../lib/preview-gate";
import DemoShell from "./demo-shell";
import EmptyHomologationWorkspace from "../components/EmptyHomologationWorkspace";
import {emptyPreviewRequestAllowed} from "../lib/empty-preview-gate";
import SaaSContractOnboarding from "../components/SaaSContractOnboarding";
import {PortalLanding} from "./app/PortalLanding";
export const dynamic="force-dynamic";
export default async function Page({searchParams}:{searchParams:Promise<{fluxo?:string|string[]}>}){
  const h=await headers();
  const q=await searchParams;
  if(emptyPreviewRequestAllowed(h)){
    if(Object.keys(q).length===1&&q.fluxo==="contratacao")return <SaaSContractOnboarding/>;
    return <EmptyHomologationWorkspace/>;
  }
  if(!fixtureRequestAllowed(h))return <PortalLanding enabled={false}/>;
  // Exact fixture-only entry point for the landing's commercial walkthrough.
  // It does not create an identity, change permissions or activate a license.
  if(Object.keys(q).length===1&&q.fluxo==="contratacao")return <SaaSContractOnboarding/>;
  return <DemoShell hostedPreview={process.env.NODE_ENV==="production"}/>;
}
