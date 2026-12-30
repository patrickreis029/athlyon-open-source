import {handlePlatformBff} from "../../../lib/platform-bff";
export const dynamic="force-dynamic";
export const runtime="nodejs";
export async function GET(req:Request){return handlePlatformBff(req);}
export async function PATCH(req:Request){return handlePlatformBff(req);}
