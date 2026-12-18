import {getUserEntitlements} from "@/server/entitlements"
import {allowed} from "@/lib/entitlements"
import { guidance } from "@/server/dna/path";
import { request } from "@/server/dna/http";
import { Issue, action, execute, inventory } from "@/server/dna/service";
export function GET(req: Request) {
  return request(req, false, async(id) => {
    const {rights}=await getUserEntitlements(id)
    if(!allowed(rights,'dna'))throw new Issue(403,'access')
    const report = new URL(req.url).searchParams.get("id");
    if(report){
      if(!allowed(rights,'profile'))throw new Issue(403,'access')
      const g=await guidance(report,id)
      return allowed(rights,'recommendations')?g:{...g,next:null,target:null,plans:[]}
    }
    const state=await inventory(id)
    return {...state,options:allowed(rights,'followUp')?state.options:state.options.filter(o=>o.kind==='initial_assessment')}
  });
}
export function POST(req: Request) {
  return request(req, false, async(id, excluded, body) => {
    const {rights}=await getUserEntitlements(id)
    if(!allowed(rights,'dna'))throw new Issue(403,'access')
    const parsed = action.safeParse(body);
    if (!parsed.success) throw new Issue(400, "invalid");
    if(parsed.data.op==='click'&&!allowed(rights,'recommendations'))throw new Issue(403,'access')
    const result=await execute(id, parsed.data, excluded)
    if('report' in result&&result.report){
      if(!allowed(rights,'profile'))return {id:result.id}
      if(!allowed(rights,'recommendations'))return {...result,report:{...Object(result.report),recommendation:null}}
    }
    return result
  });
}
