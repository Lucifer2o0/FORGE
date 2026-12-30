import { createAPIClient } from "@wareraprojects/api";
import { pillWindow } from "./_battle-session.js";
import { cached, getAllCountries, getGameConfig, mapLimit, MINUTE, refuse } from "./_shared.js";

const api = createAPIClient({ apiKey: process.env.WARERA_API_KEY, timeoutMs: 20000 });
// Short-lived so health/hunger bars stay current; it lets the unit owner and
// the same member reuse one lookup instead of two.
const getUser = userId => cached("user:"+userId, MINUTE, () => api.user.getUserById({ userId }));
const send = (res,status,body) => {
  res.setHeader("Cache-Control",status===200?"public, s-maxage=120, stale-while-revalidate=300":"no-store");
  return res.status(status).json(body);
};
const finite = value => value!==null && value!==undefined && value!=="" && Number.isFinite(Number(value)) ? Number(value) : null;
const list = value => Array.isArray(value) ? value : Array.isArray(value?.items) ? value.items : [];
function buildType(skills={}){
  const level=key=>finite(skills?.[key]?.level)??0;
  const war=level("attack")+level("precision")+level("criticalChance")+level("criticalDamages")+level("armor")+level("dodge");
  const eco=level("energy")+level("production")+level("companies")+level("management");
  return war===eco?"Balanced":war>eco?"War":"Eco";
}
function remaining(until){
  const ms=new Date(until).getTime()-Date.now();
  if(!Number.isFinite(ms)||ms<=0)return "Ready";
  const hours=Math.floor(ms/3600000),minutes=Math.floor(ms%3600000/60000);
  return hours+"h "+String(minutes).padStart(2,"0")+"m";
}
// One unit with every member. It takes about two WarEra calls per member, so the
// finished reply is reused for a minute.
async function loadUnit(muId){
  const [unit,memberRows,countries,config]=await Promise.all([
    api.mu.getById({muId}),
    api.muMember.getByMu({muId}).catch(()=>[]),
    getAllCountries(api).catch(()=>[]),
    getGameConfig(api).catch(()=>({}))
  ]);
  if(!unit)return null;
  const rawOwnerId=unit.ownerId??unit.user??null;
  const ownerId=typeof rawOwnerId==="string"?rawOwnerId:rawOwnerId?._id??null;
  const owner=ownerId?await getUser(ownerId).catch(()=>null):null;
  const countryList=Array.isArray(countries)?countries:Object.values(countries??{});
  const countryId=unit.countryId??(typeof unit.country==="string"?unit.country:unit.country?._id)??null;
  const country=countryList.find(item=>item?._id===countryId)??null;
  const members=await mapLimit(list(memberRows),8,async row=>{
    const userId=typeof row?.user==="string"?row.user:row?.user?._id;
    if(!userId)return null;
    const [user,skillSheet]=await Promise.all([
      getUser(userId),
      (typeof api.user.getUserSkills === "function" ? api.user.getUserSkills({userId}).catch(()=>null) : Promise.resolve(null))
    ]);
    if(!user)return null;
    const skills=skillSheet?.skills??user.skills??{};
    const resetAt=skillSheet?.dates?.lastSkillsResetAt??user.dates?.lastSkillsResetAt??null;
    const gameSettings=config?.user??config?.users??config?.general??config;
    const cooldownDays=finite(gameSettings?.resetSkillDaysCooldown??config?.resetSkillDaysCooldown);
    const resetReadyAt=resetAt&&cooldownDays!==null?new Date(new Date(resetAt).getTime()+cooldownDays*86400000).toISOString():null;
    const freeResets=finite(skillSheet?.leveling?.freeReset??user.leveling?.freeReset)??0;
    const pillStats=config?.items?.cocain?.flatStats,pill=pillWindow(user.buffs,pillStats,Date.now());
    const combat=["attack","precision","criticalChance","criticalDamages","armor","dodge"].reduce((sum,key)=>sum+(finite(skills?.[key]?.level)??0),0);
    const eco=["energy","production","companies","management"].reduce((sum,key)=>sum+(finite(skills?.[key]?.level)??0),0);
    return {
      id:userId,username:user.username??"Unknown player",avatar:user.avatarUrl??null,level:finite(user.leveling?.level),militaryRank:finite(user.militaryRank),rankBonusPercent:finite(skills?.attack?.militaryRankPercent),
      // Max bars are the player's own totals (base + skills + strategic bonus), as the game's profile shows them.
      health:{current:finite(skills?.health?.currentBarValue),max:finite(skills?.health?.total??skills?.health?.value??gameSettings?.maxHealth)},
      hunger:{current:finite(skills?.hunger?.currentBarValue),max:finite(skills?.hunger?.total??skills?.hunger?.value??gameSettings?.maxHunger)},
      build:combat===eco?"Balanced":combat>eco?"War":"Eco",
      // Without the pill's numbers its state is unknown, so the page shows a dash and not "Ready".
      pill:{status:pill?remaining(pill.until):pillStats?"Ready":null,active:pill?.state==="active",debuff:pill?.state==="debuff"},
      skillsReset:{available:freeResets>0?true:resetReadyAt?Date.now()>=new Date(resetReadyAt).getTime():null,readyAt:freeResets>0?new Date().toISOString():resetReadyAt,lastResetAt:resetAt,freeResets},
      damage:finite(row?.totalDamagesCount),
      monthlyDamage:finite(row?.monthlyDamagesCount),
      weeklyDamage:finite(row?.weeklyDamagesCount)
    };
  });
  const validMembers=members.filter(Boolean).sort((a,b)=>(b.damage??0)-(a.damage??0));
  return {
    unit:{id:unit._id,name:unit.name??"Military Unit",image:unit.avatarUrl??unit.image??null,description:unit.description??"",
      country:country?{id:country._id,name:country.name,code:country.code??country.countryCode??country.isoCode??null}:null,
      ownerId,owner:owner?{id:owner._id,username:owner.username??null,avatar:owner.avatarUrl??null,level:finite(owner.leveling?.level),militaryRank:finite(owner.militaryRank),rankBonusPercent:validMembers.find(member=>member.id===owner._id)?.rankBonusPercent??null}:null,
      memberCount:Array.isArray(unit.members)?unit.members.length:validMembers.length,
      damage:finite(unit?.rankings?.muDamages?.value??unit.damage),
      weeklyDamage:finite(unit?.rankings?.muWeeklyDamages?.value),
      rank:finite(unit?.rankings?.muDamages?.rank),tier:unit?.rankings?.muDamages?.tier??null,weeklyRank:finite(unit?.rankings?.muWeeklyDamages?.rank),
      wealth:finite(unit?.rankings?.muWealth?.value??unit.wealth),
      terrain:finite(unit?.rankings?.muTerrain?.value??unit.terrain),
      level:finite(unit?.leveling?.level),recruiting:unit?.isRecruiting===true,
      headquarters:finite(unit?.activeUpgradeLevels?.headquarters),dormitories:finite(unit?.activeUpgradeLevels?.dormitories)},
    members:validMembers,fetchedAt:new Date().toISOString()
  };
}
const listItem=(unit,countryOf)=>({
  id:unit?._id??null,name:unit?.name??"Unknown unit",
  image:unit?.avatarUrl??unit?.image??null,description:unit?.description??"",
  country:countryOf.get(unit?.country)??null,memberCount:Array.isArray(unit?.members)?unit.members.length:null,
  damage:finite(unit?.rankings?.muDamages?.value??unit?.damage),
  weeklyDamage:finite(unit?.rankings?.muWeeklyDamages?.value),
  rank:finite(unit?.rankings?.muDamages?.rank),tier:unit?.rankings?.muDamages?.tier??null,
  wealth:finite(unit?.wealth??unit?.rankings?.muWealth?.value),
  terrain:finite(unit?.terrain??unit?.rankings?.muTerrain?.value),
  level:finite(unit?.leveling?.level),recruiting:unit?.isRecruiting===true
});
// The game ranks only the 100 units with the most lifetime damage. The list opens with them, and goes on with the
// newest units. The cursor "top:60" is a place in the first part and "newest" is the start of the second.
const strongest=()=>cached("strongestUnits",5*MINUTE,async()=>{
  const ranking=await api.ranking.getRanking({rankingType:"muDamages"});
  const units=(await mapLimit(list(ranking),20,row=>api.mu.getById({muId:row.mu}))).filter(Boolean);
  if(!units.length)throw new Error("No ranked units");
  return units;
});
async function listPage({limit,cursor,search}){
  const start=!cursor?0:/^top:\d{1,3}$/.test(cursor)?Number(cursor.slice(4)):null;
  if(!search&&start!==null){
    const units=await strongest().catch(error=>{console.error("Unit ranking failed:",error?.message??error);return null;});
    if(units){const end=start+limit;return {items:units.slice(start,end),nextCursor:end<units.length?"top:"+end:"newest"};}
  }
  const page=await api.mu.getManyPaginated({limit,cursor:start!==null||cursor==="newest"?undefined:cursor,...(search?{search}:{})});
  const items=list(page);
  if(search)items.sort((a,b)=>(b?.rankings?.muDamages?.value??0)-(a?.rankings?.muDamages?.value??0));
  return {items,nextCursor:page?.nextCursor??null,newest:!search};
}
export default async function handler(req,res){
  if(req.method!=="GET"){res.setHeader("Allow","GET");return send(res,405,{error:"Method not allowed."});}
  if (refuse(req, res, { params: ["id", "limit", "cursor", "search"], cost: req.query?.id ? 5 : 1 })) return;
  try{
    const muId=typeof req.query?.id==="string"?req.query.id.trim().toLowerCase():"";
    if(!muId){
      const limit=Math.min(100,Math.max(1,Number(req.query?.limit)||60));
      const cursor=typeof req.query?.cursor==="string"?req.query.cursor:undefined;
      const search=typeof req.query?.search==="string"?req.query.search.trim().slice(0,60):undefined;
      const [page,countries]=await Promise.all([listPage({limit,cursor,search}),getAllCountries(api).catch(()=>[])]);
      const countryOf=new Map(countries.map(country=>[country._id,{name:country.name,code:country.code??null}]));
      return send(res,200,{items:page.items.map(unit=>listItem(unit,countryOf)),nextCursor:page.nextCursor,hasMore:Boolean(page.nextCursor),newest:page.newest===true,fetchedAt:new Date().toISOString()});
    }
    if(!/^[a-f0-9]{24}$/i.test(muId))return send(res,400,{error:"Invalid military unit ID."});
    const detail=await cached("unitDetail:"+muId,MINUTE,()=>loadUnit(muId));
    if(!detail)return send(res,404,{error:"Military unit not found."});
    return send(res,200,detail);
  }catch(error){
    console.error("Community military units failed:",error?.message??error);
    return send(res,502,{error:"Military unit data is temporarily unavailable."});
  }
}
