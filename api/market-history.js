import { createAPIClient } from "@wareraprojects/api";
import { get, put } from "@vercel/blob";

const api = createAPIClient({ apiKey: process.env.WARERA_API_KEY, timeoutMs: 15000 });
const HISTORY_PATH = "market/history-v1.json";
const labels = {
  ammo:"Ammo", bread:"Bread", pill:"Pill", case1:"Basic case", case2:"Advanced case", coca:"Coca",
  cocain:"Cocaine", concrete:"Concrete", cookedFish:"Cooked fish", fish:"Fish", grain:"Grain",
  heavyAmmo:"Heavy ammo", iron:"Iron", lead:"Lead", lightAmmo:"Light ammo", limestone:"Limestone",
  livestock:"Livestock", oil:"Oil", paper:"Paper", petroleum:"Petroleum", scraps:"Scraps",
  steak:"Steak", steel:"Steel", wood:"Wood", woodenCase:"Wooden case"
};

function send(res,status,body){
  res.setHeader("Cache-Control",status===200?"public, s-maxage=300, stale-while-revalidate=600":"no-store");
  return res.status(status).json(body);
}
async function readHistory(){
  const blob=await get(HISTORY_PATH,{access:"private",useCache:false});
  if(!blob || blob.statusCode!==200)return {snapshots:[]};
  return await new Response(blob.stream).json();
}
async function currentPrices(){
  const prices=await api.itemTrading.getPrices({});
  return Object.entries(prices??{})
    .map(([code,raw])=>({code,name:labels[code],price:Number(typeof raw === "number" ? raw : raw?.price)}))
    .filter(item=>Object.hasOwn(labels,item.code)&&Number.isFinite(item.price)&&item.price>0)
    .sort((a,b)=>a.name.localeCompare(b.name));
}
export default async function handler(req,res){
  if(req.method!=="GET"){res.setHeader("Allow","GET");return send(res,405,{error:"Method not allowed."});}
  try{
    const items=await currentPrices();
    const now=Date.now();
    if(req.query?.capture==="1"){
      const auth=req.headers.authorization||"";
      if(!process.env.CRON_SECRET || auth!=="Bearer "+process.env.CRON_SECRET)return send(res,401,{error:"Unauthorized."});
      const history=await readHistory();
      const snapshots=Array.isArray(history.snapshots)?history.snapshots:[];
      const last=snapshots.at(-1);
      if(!last || now-Number(last.timestamp)>=50*60*1000){
        snapshots.push({timestamp:now,prices:Object.fromEntries(items.map(item=>[item.code,item.price]))});
      }
      const retained=snapshots.filter(s=>Number(s.timestamp)>=now-8*24*60*60*1000);
      await put(HISTORY_PATH,JSON.stringify({snapshots:retained}),{
        access:"private",addRandomSuffix:false,allowOverwrite:true,contentType:"application/json",cacheControlMaxAge:60
      });
      return send(res,200,{ok:true,captured:!last||now-Number(last.timestamp)>=50*60*1000,snapshots:retained.length,items:items.length,capturedAt:new Date(now).toISOString()});
    }
    const history=await readHistory();
    const snapshots=Array.isArray(history.snapshots)?history.snapshots:[];
    const last=snapshots.at(-1);
    if(!last || now-Number(last.timestamp)>=23*60*60*1000){
      snapshots.push({timestamp:now,prices:Object.fromEntries(items.map(item=>[item.code,item.price]))});
      const retained=snapshots.filter(s=>Number(s.timestamp)>=now-8*24*60*60*1000);
      await put(HISTORY_PATH,JSON.stringify({snapshots:retained}),{
        access:"private",addRandomSuffix:false,allowOverwrite:true,contentType:"application/json",cacheControlMaxAge:60
      });
      history.snapshots=retained;
    }
    // Compare two actual daily snapshots, not a snapshot against the visitor's
    // page-load time. The latter made the 3-hour tolerance fail for most of
    // the day when the scheduled capture ran around midnight.
    const currentSnapshot=snapshots.at(-1)||null;
    const target=currentSnapshot?Number(currentSnapshot.timestamp)-24*60*60*1000:NaN;
    const baseline=snapshots.slice(0,-1).reduce((best,s)=>{
      const distance=Math.abs(Number(s.timestamp)-target);
      return !best||distance<best.distance?{snapshot:s,distance}:best;
    },null);
    const baselineFresh=Boolean(
      currentSnapshot&&baseline&&Number.isFinite(target)&&baseline.distance<=3*60*60*1000&&
      now-Number(currentSnapshot.timestamp)<=27*60*60*1000
    );
    const baselineSnapshot=baselineFresh?baseline.snapshot:null;
    const currentSnapshotPrices=baselineFresh?currentSnapshot.prices||{}:{};
    const enriched=items.map(item=>{
      const previous=baselineFresh?Number(baselineSnapshot.prices?.[item.code]):NaN;
      const capturedCurrent=baselineFresh?Number(currentSnapshotPrices[item.code]):NaN;
      const change24h=Number.isFinite(previous)&&previous>0&&Number.isFinite(capturedCurrent)&&capturedCurrent>0
        ?((capturedCurrent-previous)/previous)*100:null;
      return {...item,change24h};
    });
    return send(res,200,{
      items:enriched,
      fetchedAt:new Date(now).toISOString(),
      historyReady:Boolean(baselineFresh),
      baselineAt:baselineFresh?new Date(Number(baselineSnapshot.timestamp)).toISOString():null,
      currentSnapshotAt:baselineFresh?new Date(Number(currentSnapshot.timestamp)).toISOString():null,
      historySamples:snapshots.length
    });
  }catch(error){
    console.error("Market history lookup failed:",error?.message??error);
    return send(res,502,{error:"WarEra market history is temporarily unavailable."});
  }
}
