import { createAPIClient } from "@wareraprojects/api";
import { getAllCountries, refuse } from "./_shared.js";

const api = createAPIClient({ apiKey: process.env.WARERA_API_KEY, timeoutMs: 20000 });
const finite = value => value!==null && value!==undefined && value!=="" && Number.isFinite(Number(value)) ? Number(value) : null;
const send = (res,status,body) => { res.setHeader("Cache-Control",status===200?"public, s-maxage=300, stale-while-revalidate=600":"no-store"); return res.status(status).json(body); };

export default async function handler(req,res){
  if(req.method!=="GET"){res.setHeader("Allow","GET");return send(res,405,{error:"Method not allowed."});}
  if (refuse(req, res, { params: ["id"] })) return;
  const countryId=typeof req.query?.id==="string"?req.query.id.trim().toLowerCase():"";
  if(!/^[a-f0-9]{24}$/i.test(countryId))return send(res,400,{error:"A valid WarEra country ID is required."});
  try{
    const [country,allCountries]=await Promise.all([
      api.country.getCountryById({countryId}),
      getAllCountries(api).catch(()=>[])
    ]);
    if(!country)return send(res,404,{error:"Country not found."});
    const rankings=country.rankings??{},weekly=finite(rankings.weeklyCountryDamages?.value);
    const countryList=Array.isArray(allCountries)?allCountries:Object.values(allCountries??{});
    const ids=key=>(Array.isArray(country[key])?country[key]:[]).map(x=>typeof x==="string"?x:x?._id).filter(Boolean);
    const countryById=new Map(countryList.map(x=>[x?._id,x]));
    const relation=items=>items.map(id=>countryById.get(id)).filter(Boolean).map(x=>({id:x._id,name:x.name,code:x.code??null}));
    return send(res,200,{country:{
      id:country._id,name:country.name,code:country.code??country.countryCode??country.isoCode??null,scheme:country.scheme??null,
      population:finite(country.currentPopulation),development:finite(country.currentDevelopment??country.development),
      averageDevelopment:finite(country.averageDevelopment),coreDevelopment:finite(country.coreDevelopment),
      damage:finite(rankings.countryDamages?.value),weeklyDamage:weekly,averageDailyDamage:weekly===null?null:weekly/7,
      activePopulation:finite(rankings.countryActivePopulation?.value),wealth:finite(rankings.countryWealth?.value),
      bounty:finite(rankings.countryBounty?.value),productionBonus:finite(rankings.countryProductionBonus?.value),
      regionDifference:finite(rankings.countryRegionDiff?.value),taxes:country.taxes??null,unrest:country.unrest??null,
      strategicBonuses:country.strategicResources?.bonuses??null,allianceId:country.allianceId??null,
      rulingParty:country.rulingParty??null,specializedItem:country.specializedItem??null,
      createdAt:country.createdAt??null,updatedAt:country.updatedAt??null,
      allies:relation(ids("allies")),warsWith:relation(ids("warsWith"))
    },fetchedAt:new Date().toISOString()});
  }catch(error){
    console.error("Community country detail failed:",error?.message??error);
    return send(res,502,{error:"Country data is temporarily unavailable."});
  }
}