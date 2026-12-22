import { createAPIClient } from "@wareraprojects/api";
import { get, put } from "@vercel/blob";
import { getGameConfig, mapLimit, isCronRequest, refuse } from "./_shared.js";

const api = createAPIClient({ apiKey: process.env.WARERA_API_KEY, timeoutMs: 15000 });
const HISTORY_PATH = "market/history-v1.json";
// Long-term archive: one average trade price per item per day, kept for ~400
// days. WarEra's itemTrading.getItemTrading only returns the last 30 days, so
// the daily cron merges those days in here to build up week/month/year views.
const DAILY_PATH = "market/daily-v1.json";
const DAILY_RETENTION_DAYS = 400;
const DAY = 24 * 60 * 60 * 1000;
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
async function readDaily(){
  try{
    const blob=await get(DAILY_PATH,{access:"private",useCache:false});
    if(!blob || blob.statusCode!==200)return {items:{}};
    const data=await new Response(blob.stream).json();
    return data&&typeof data.items==="object"&&data.items?data:{items:{}};
  }catch{return {items:{}};}
}
async function itemTrading(code){
  const data=await api.itemTrading.getItemTrading({itemCode:code});
  return Array.isArray(data?.values)?data.values:[];
}
function cleanDay(value){
  const day=String(value?.valueAt||"").slice(0,10);
  const price=Number(value?.avgValue);
  if(!/^\d{4}-\d{2}-\d{2}$/.test(day)||!Number.isFinite(price)||price<=0)return null;
  return {day,price,volume:Number(value?.totalQuantity)||0,trades:Number(value?.transactionsCount)||0};
}
// Pulls the last 30 days for every item and merges them into the archive.
async function updateDailyArchive(now){
  const archive=await readDaily();
  const codes=Object.keys(labels);
  const results=await mapLimit(codes,4,code=>itemTrading(code));
  const cutoff=new Date(now-DAILY_RETENTION_DAYS*DAY).toISOString().slice(0,10);
  let merged=0;
  codes.forEach((code,index)=>{
    const days={...(archive.items[code]||{})};
    for(const raw of results[index]||[]){
      const entry=cleanDay(raw);
      if(!entry)continue;
      days[entry.day]=[Number(entry.price.toPrecision(8)),entry.volume,entry.trades];
      merged++;
    }
    for(const day of Object.keys(days))if(day<cutoff)delete days[day];
    archive.items[code]=days;
  });
  archive.updatedAt=new Date(now).toISOString();
  await put(DAILY_PATH,JSON.stringify(archive),{
    access:"private",addRandomSuffix:false,allowOverwrite:true,contentType:"application/json",cacheControlMaxAge:60
  });
  return {merged,failed:results.filter(r=>r===null).length};
}
// Daily history for one item: the stored archive plus WarEra's live 30 days.
async function itemHistory(code){
  const [archive,live]=await Promise.all([readDaily(),itemTrading(code).catch(()=>[])]);
  const days=new Map(Object.entries(archive.items?.[code]||{}).map(([day,v])=>[day,{day,price:Number(v[0]),volume:Number(v[1])||0,trades:Number(v[2])||0}]));
  for(const raw of live){const entry=cleanDay(raw);if(entry)days.set(entry.day,entry);}
  return [...days.values()].filter(d=>Number.isFinite(d.price)&&d.price>0).sort((a,b)=>a.day.localeCompare(b.day));
}
// Factory economics from the game config. Every product needs productionPoints
// (PP) and some input items; raw resources need PP only. Two measures:
//  profitPerPP  — sell price minus inputs bought at market price, per PP.
//  chainPerPP   — sell price per PP when you also produce the raw inputs.
function productionStats(items,config){
  const catalog=config?.items&&typeof config.items==="object"?config.items:{};
  const prices=Object.fromEntries(items.map(item=>[item.code,item.price]));
  return Object.fromEntries(items.map(item=>{
    const entry=catalog[item.code];
    const pp=Number(entry?.productionPoints);
    if(!Number.isFinite(pp)||pp<=0)return [item.code,null];
    const needs=entry?.productionNeeds&&typeof entry.productionNeeds==="object"?entry.productionNeeds:{};
    let inputCost=0,inputPP=0,complete=true;
    const inputs=Object.entries(needs).map(([code,qty])=>{
      const amount=Number(qty)||0;
      const price=prices[code];
      const ppEach=Number(catalog[code]?.productionPoints)||0;
      if(!Number.isFinite(price))complete=false;
      inputCost+=amount*(price||0);
      inputPP+=amount*ppEach;
      return {code,name:labels[code]||code,quantity:amount,price:Number.isFinite(price)?price:null};
    });
    if(!complete)return [item.code,null];
    return [item.code,{
      productionPoints:pp,inputs,inputCost,
      profitPerUnit:item.price-inputCost,
      profitPerPP:(item.price-inputCost)/pp,
      chainPerPP:item.price/(pp+inputPP),
      chainPoints:pp+inputPP
    }];
  }));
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
  if (refuse(req, res, { params: ["item", "capture"] })) return;
  try{
    const itemCode=typeof req.query?.item==="string"?req.query.item:"";
    if(itemCode){
      if(!Object.hasOwn(labels,itemCode))return send(res,404,{error:"Unknown item."});
      const days=await itemHistory(itemCode);
      res.setHeader("Cache-Control","public, s-maxage=1800, stale-while-revalidate=3600");
      return res.status(200).json({code:itemCode,name:labels[itemCode],days,firstDay:days[0]?.day||null,lastDay:days.at(-1)?.day||null});
    }
    const items=await currentPrices();
    const now=Date.now();
    if(req.query?.capture==="1"){
      if(!isCronRequest(req))return send(res,401,{error:"Unauthorized."});
      const daily=await updateDailyArchive(now).catch(error=>({error:String(error?.message??error)}));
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
      return send(res,200,{ok:true,captured:!last||now-Number(last.timestamp)>=50*60*1000,snapshots:retained.length,items:items.length,daily,capturedAt:new Date(now).toISOString()});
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
    const config=await getGameConfig(api).catch(()=>null);
    const production=productionStats(items,config);
    const enriched=items.map(item=>{
      const previous=baselineFresh?Number(baselineSnapshot.prices?.[item.code]):NaN;
      const capturedCurrent=baselineFresh?Number(currentSnapshotPrices[item.code]):NaN;
      const change24h=Number.isFinite(previous)&&previous>0&&Number.isFinite(capturedCurrent)&&capturedCurrent>0
        ?((capturedCurrent-previous)/previous)*100:null;
      return {...item,change24h,production:production[item.code]??null};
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
