import { createAPIClient } from "@wareraprojects/api";
import { refuse } from "./_shared.js";
import { isAdmin, readSiteStats, recordEvent, signedOut, signIn } from "./_site-stats.js";

const api = createAPIClient({ apiKey: process.env.WARERA_API_KEY, timeoutMs: 15000 });
const UNIT_IDS = ["69ed6134628029d73e5a3cc4", "69960a20e855fe967a7e1a99"];

function finite(value) {
  return value !== null && value !== undefined && value !== "" && Number.isFinite(Number(value)) ? Number(value) : null;
}
function send(res,status,body) {
  res.setHeader("Cache-Control",status===200?"public, s-maxage=900, stale-while-revalidate=1800":"no-store");
  return res.status(status).json(body);
}
// The site's own visits and errors. They live in this route because the Vercel plan allows 12 routes.
async function saveEvent(req,res) {
  res.setHeader("Cache-Control","private, no-store");
  if(refuse(req,res,{params:["view"]}))return;
  try{await recordEvent(req);}catch(error){console.warn("Site event not saved:",error?.message??error);}
  return res.status(204).end();
}
// The private /admin page: POST signs in, DELETE signs out, GET reads.
async function adminPage(req,res) {
  res.setHeader("Cache-Control","private, no-store");
  if(refuse(req,res,{params:["view","days"],cost:req.method==="POST"?10:3}))return;
  try{
    if(req.method==="DELETE"){res.setHeader("Set-Cookie",signedOut);return res.status(204).end();}
    if(req.method==="POST"){
      const result=await signIn(req);
      if(result.status!==200)return send(res,result.status,{error:"Not signed in."});
      res.setHeader("Set-Cookie",result.cookie);return res.status(204).end();
    }
    if(!isAdmin(req))return send(res,401,{error:"Unauthorized."});
    return res.status(200).json(await readSiteStats(req.query.days));
  }catch(error){console.error("Site statistics failed:",error?.message??error);return send(res,502,{error:"Site statistics are unavailable."});}
}
export default async function handler(req,res) {
  if(req.query?.view==="site"&&req.method==="POST")return saveEvent(req,res);
  if(req.query?.view==="admin"&&["GET","POST","DELETE"].includes(req.method))return adminPage(req,res);
  if(req.method!=="GET"){res.setHeader("Allow","GET");return send(res,405,{error:"Method not allowed."});}
  if (refuse(req, res, { params: [] })) return;
  try {
    const [results,rankingResult]=await Promise.all([Promise.allSettled(UNIT_IDS.map(async muId=>{
      const [unitResult,membersResult]=await Promise.allSettled([api.mu.getById({muId}),api.muMember.getByMu({muId})]);
      if(unitResult.status!=="fulfilled"||!unitResult.value)throw unitResult.status==="rejected"?unitResult.reason:new Error("Unit unavailable.");
      const unit=unitResult.value;
      const memberRows=membersResult.status==="fulfilled"?(Array.isArray(membersResult.value)?membersResult.value:Array.isArray(membersResult.value?.items)?membersResult.value.items:[]):[];
      const memberDamage=memberRows.reduce((sum,member)=>sum+(finite(member?.totalDamagesCount)??0),0);
      return {unit,memberRows,memberDamage};
    })),Promise.resolve().then(()=>api.ranking.getRanking({rankingType:"muDamages"})).catch(()=>null)]);
    const rankingRows=Array.isArray(rankingResult)?rankingResult:Array.isArray(rankingResult?.items)?rankingResult.items:[];
    const units=results.map((result,index)=>result.status==="fulfilled"&&result.value?{
      id:UNIT_IDS[index],
      name:result.value.unit.name??null,
      damage:finite(result.value.unit.damage??result.value.unit.rankings?.muDamages?.value)??finite(rankingRows.find(row=>row?.mu===UNIT_IDS[index]||row?._id===UNIT_IDS[index])?.value)??(result.value.memberRows.length?result.value.memberDamage:null),
      members:Array.isArray(result.value.unit.members)?result.value.unit.members.length:(result.value.memberRows.length||null),
      warsFought:finite(result.value.unit.warsFought??result.value.unit.warsCount??result.value.unit.totalWarsFought)??(Array.isArray(result.value.unit.wars)?result.value.unit.wars.length:(Array.isArray(result.value.unit.battles)?new Set(result.value.unit.battles.map(b=>b?.war??b).filter(Boolean)).size:null))
    }:null);
    const available=units.filter(Boolean);
    if(!available.length)throw new Error("Military unit profiles unavailable.");
    const damageValues=available.map(unit=>unit.damage);
    const totalDamage=damageValues.every(value=>value!==null)?damageValues.reduce((sum,value)=>sum+value,0):null;
    const warValues=available.map(unit=>unit.warsFought);
    const warsFoughtTogether=warValues.every(value=>value!==null)?warValues.reduce((sum,value)=>sum+value,0):null;
    return send(res,200,{
      sheikhdomMembers:units.every(unit=>unit?.members)?units.reduce((sum,unit)=>sum+unit.members,0):null,
      discordMembers:105,
      totalDamage,
      warsFoughtTogether,
      units,
      fetchedAt:new Date().toISOString()
    });
  } catch(error) {
    console.error("Sheikhdom unit statistics failed:",error?.message??error);
    return send(res,502,{error:"Military unit statistics are temporarily unavailable."});
  }
}
