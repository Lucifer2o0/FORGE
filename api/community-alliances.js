import { createAPIClient } from "@wareraprojects/api";
import { getAllCountries, refuse } from "./_shared.js";

const api = createAPIClient({ apiKey: process.env.WARERA_API_KEY, timeoutMs: 20000 });
async function fetchAllianceBonuses(allianceId){
  if(typeof api.alliance.getStrategicResourceBonuses==="function"){
    try{return await api.alliance.getStrategicResourceBonuses({allianceId});}catch{}
  }
  const input=encodeURIComponent(JSON.stringify({json:{allianceId}}));
  const response=await fetch("https://api2.warera.io/trpc/alliance.getStrategicResourceBonuses?input="+input,{
    headers:{"x-api-key":process.env.WARERA_API_KEY??"","accept":"application/json"},
    signal:AbortSignal.timeout(12000)
  });
  if(!response.ok)throw new Error("Alliance strategic bonuses endpoint returned "+response.status);
  const payload=await response.json();
  return payload?.result?.data?.json??payload?.result?.data??payload?.data?.json??payload?.data??payload;
}
const send=(res,status,body)=>{res.setHeader("Cache-Control",status===200?"public, s-maxage=300, stale-while-revalidate=600":"no-store");return res.status(status).json(body);};
const finite=value=>value!==null&&value!==undefined&&value!==""&&Number.isFinite(Number(value))?Number(value):null;
const list=value=>Array.isArray(value)?value:Array.isArray(value?.items)?value.items:[];
export default async function handler(req,res){
  if(req.method!=="GET"){res.setHeader("Allow","GET");return send(res,405,{error:"Method not allowed."});}
  if (refuse(req, res, { params: ["id", "limit", "cursor"] })) return;
  try{
    const allianceId=typeof req.query?.id==="string"?req.query.id.trim().toLowerCase():"";
    if(!allianceId){
      const limit=Math.min(100,Math.max(1,Number(req.query?.limit)||60));
      const page=await api.alliance.getManyPaginated({limit,...(typeof req.query?.cursor==="string"?{cursor:req.query.cursor}:{})});
      const items=list(page).map(alliance=>({
        id:alliance?._id??null,name:alliance?.name??"Unknown alliance",
        image:alliance?.avatarUrl??null,scheme:alliance?.scheme??null,leaderId:alliance?.leader??null,
        countries:Array.isArray(alliance?.memberCountries)?alliance.memberCountries.length:0,
        development:finite(alliance?.currentDevelopment??alliance?.rankings?.allianceDevelopment?.value),
        damage:finite(alliance?.rankings?.allianceDamages?.value),
        weeklyDamage:finite(alliance?.rankings?.allianceWeeklyDamages?.value),
        population:finite(alliance?.rankings?.alliancePopulation?.value)
      }));
      return send(res,200,{items,nextCursor:page?.nextCursor??null,hasMore:Boolean(page?.nextCursor),fetchedAt:new Date().toISOString()});
    }
    if(!/^[a-f0-9]{24}$/i.test(allianceId))return send(res,400,{error:"Invalid alliance ID."});
    const [alliance,countries,bonusResult]=await Promise.all([
      api.alliance.getById({allianceId}),
      getAllCountries(api).catch(()=>[]),
      fetchAllianceBonuses(allianceId).catch(()=>null)
    ]);
    if(!alliance)return send(res,404,{error:"Alliance not found."});
    const countryList=Array.isArray(countries)?countries:Object.values(countries??{});
    const members=(Array.isArray(alliance.memberCountries)?alliance.memberCountries:[])
      .filter(entry=>entry?.suspended!==true)
      .map(entry=>{
        const rawCountryId=entry?.country??entry?.countryId??null;
        const countryId=typeof rawCountryId==="string"?rawCountryId:rawCountryId?._id??null;
        const country=countryList.find(item=>item?._id===countryId);
        return country?{
          id:country._id,name:country.name,code:country.code??country.countryCode??country.isoCode??null,
          development:finite(entry?.currentDevelopment??entry?.coreDevelopment??country.currentDevelopment??country.development),
          population:finite(country.currentPopulation),
          damage:finite(country.rankings?.countryDamages?.value),
          strategicBonuses:country.strategicResources?.bonuses??null
        }:null;
      }).filter(Boolean);
    const rankings=alliance.rankings??{};
    return send(res,200,{
      alliance:{id:alliance._id,name:alliance.name??"Alliance",image:alliance.avatarUrl??null,scheme:alliance.scheme??null,
        leaderId:alliance.leader??null,development:finite(alliance.currentDevelopment??rankings.allianceDevelopment?.value),
        initialDevelopment:finite(alliance.coreDevelopment??rankings.allianceInitialDevelopment?.value),
        averageDevelopment:finite(alliance.averageDevelopment),damage:finite(rankings.allianceDamages?.value),
        weeklyDamage:finite(rankings.allianceWeeklyDamages?.value),population:finite(rankings.alliancePopulation?.value)},
      countries:members,strategicBonuses:bonusResult??null,fetchedAt:new Date().toISOString()
    });
  }catch(error){
    console.error("Community alliances failed:",error?.message??error);
    return send(res,502,{error:"Alliance data is temporarily unavailable."});
  }
}
