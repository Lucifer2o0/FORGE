import { createAPIClient } from "@wareraprojects/api";

const api = createAPIClient({ apiKey: process.env.WARERA_API_KEY, timeoutMs: 15000 });
const UNIT_IDS = ["69ed6134628029d73e5a3cc4", "69960a20e855fe967a7e1a99"];

function finite(value) {
  return value !== null && value !== undefined && value !== "" && Number.isFinite(Number(value)) ? Number(value) : null;
}
function send(res,status,body) {
  res.setHeader("Cache-Control",status===200?"public, s-maxage=900, stale-while-revalidate=1800":"no-store");
  return res.status(status).json(body);
}
export default async function handler(req,res) {
  if(req.method!=="GET"){res.setHeader("Allow","GET");return send(res,405,{error:"Method not allowed."});}
  try {
    const results=await Promise.allSettled(UNIT_IDS.map(muId=>api.mu.getById({muId})));
    const units=results.map((result,index)=>result.status==="fulfilled"&&result.value?{
      id:UNIT_IDS[index],
      name:result.value.name??null,
      damage:finite(result.value.damage??result.value.rankings?.muDamages?.value),
      members:Array.isArray(result.value.members)?result.value.members.length:null,
      warsFought:finite(result.value.warsFought??result.value.warsCount??result.value.totalWarsFought)??(Array.isArray(result.value.wars)?result.value.wars.length:(Array.isArray(result.value.battles)?new Set(result.value.battles.map(b=>b?.war??b).filter(Boolean)).size:null)),
      availableFields:Object.keys(result.value),
      rankingKeys:Object.keys(result.value.rankings??{})
    }:null);
    const available=units.filter(Boolean);
    if(!available.length)throw new Error("Military unit profiles unavailable.");
    const damageValues=available.map(unit=>unit.damage);
    const totalDamage=damageValues.every(value=>value!==null)?damageValues.reduce((sum,value)=>sum+value,0):null;
    const warValues=available.map(unit=>unit.warsFought);
    const warsFoughtTogether=warValues.every(value=>value!==null)?warValues.reduce((sum,value)=>sum+value,0):null;
    return send(res,200,{
      sheikhdomMembers:37,
      discordMembers:86,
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
