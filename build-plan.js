// Calculation for the Stats Optimizer (/build): what a skill build is worth in each direction.
// War and Looter use the Gear planner's engine (gear/engine.js), Eco the Company Optimizer's day (company.js).
// Loaded before app.js; no page access here.

const BP_ECO=['energy','production','companies','management'];
const BP_SAME_PROFIT=.01;  // Looter: profits this close count as equal, more cases then win
const BP_WORKER_BONUS=2;   // each Management point adds 2% to the output of your own workers

function bpLevels(profile,key){
  const config=profile.skillConfig?.[key];if(!config)return [];
  const levels=[];
  for(let level=0;level<=config.maxLevel;level++){
    if(!Number.isFinite(config.value[level])||!Number.isFinite(config.totalCost[level])||config.unlockAtLevel[level]>profile.level)break;
    levels.push({level,cost:config.totalCost[level],value:config.value[level]});
  }
  return levels;
}
function bpCost(profile,key,level){return profile.skillConfig?.[key]?.totalCost[level]??0;}

// Mastery: every player level from 51 to 70 gives one mastery point. A mastery level is one more skill level on top of the
// bought ones, whatever that level would cost, also past level 10. On one skill it costs 1 point, then 2, 4 and 8.
const BP_MASTERY_MAX=4;
function bpMasteryCost(levels){return 2**levels-1;}
function bpMasteryPoints(profile){
  const used=Object.values(profile.skills).reduce((sum,skill)=>sum+bpMasteryCost(skill.mastery||0),0);
  return Math.max(used,Math.min(70,profile.level||0)-50,0);
}
function bpStep(profile,key){const values=profile.skillConfig?.[key]?.value??[];return values.length>1?values.at(-1)-values.at(-2):0;}   // every level of a skill adds the same
function bpValue(profile,key,level,mastery){return (profile.skillConfig?.[key]?.value[level]??0)+(mastery||0)*bpStep(profile,key);}

// The fight skills as the engine wants them: every level that may be picked, only one for a locked skill.
function bpFightSetup(profile,player,pool,locked){
  const setup=GearEngine.skillSetup(player);
  if(!setup)throw new Error('The game did not return its skill table. Try again in a moment.');
  setup.pool=pool;
  setup.skills.forEach(s=>{
    const key=s.f.key;
    s.step=bpStep(profile,key);
    s.fixed=s.extra-(profile.skills[key].mastery||0)*s.step;   // what stays after a reset, without mastery
    s.locked=key in locked;
    if(s.locked)s.opts=[{level:locked[key].level,cost:bpCost(profile,key,locked[key].level),value:bpValue(profile,key,locked[key].level)}];
  });
  bpSetMastery(setup,Object.fromEntries(Object.entries(locked).map(([key,{mastery}])=>[key,mastery||0])));
  setup.lockedMastery=setup.mastery;
  return setup;
}
function bpSetMastery(setup,mastery){
  setup.mastery=Object.fromEntries(setup.skills.map(s=>[s.f.key,mastery[s.f.key]||0]));
  setup.skills.forEach(s=>{s.extra=s.fixed+setup.mastery[s.f.key]*s.step;});
}
function bpMasterySpent(mastery){return Object.values(mastery).reduce((sum,levels)=>sum+bpMasteryCost(levels),0);}
// The best use of the mastery points for fixed skills and gear: the most gain per point first, then every skill gives a
// level back once to see if the others use it better.
function bpClimbMastery(setup,pick,sel,c,points){
  const score=mastery=>{
    const p={...c.p};setup.skills.forEach(s=>{p[s.f.p]=pick[s.f.key].value+s.fixed+mastery[s.f.key]*s.step;});
    const cc={...c,p};return GearEngine.objScore(GearEngine.evalSel(...sel,cc,true),cc,true);
  };
  const free=setup.skills.filter(s=>!s.locked).map(s=>s.f.key);
  const fill=(mastery,skip)=>{
    let now=score(mastery);
    for(;;){
      let best=null;
      for(const key of free){
        if(key===skip||mastery[key]>=BP_MASTERY_MAX)continue;
        const next={...mastery,[key]:mastery[key]+1};if(bpMasterySpent(next)>points)continue;
        const value=score(next),gain=(value-now)/2**mastery[key];
        if(value>now+Math.abs(now)*1e-9&&(!best||gain>best.gain))best={next,value,gain};
      }
      if(!best)return {mastery,value:now};
      mastery=best.next;now=best.value;
    }
  };
  let top=fill(setup.mastery);
  for(let better=true;better;){
    better=false;
    for(const key of free){
      if(!top.mastery[key])continue;
      const other=fill({...top.mastery,[key]:top.mastery[key]-1},key);
      if(other.value>top.value+Math.abs(top.value)*1e-9){top=other;better=true;}
    }
  }
  bpSetMastery(setup,top.mastery);
}
function bpFightResult(result,c){
  const {income,spoils,cases,spoilsKnown,profit}=GearEngine.profitOf(result,c);
  return {damage:result.dmg,hits:result.hits,cost:result.cost,income,spoils,cases,spoilsKnown,profit,sel:result.sel,ammo:result.ammo,food:result.food};
}
const bpPause=()=>new Promise(done=>setTimeout(done,0));   // lets the page draw between two searches

// A few stat rolls of every item are enough while skills and gear are still moving; the last search uses them all.
function bpCoarse(market){
  const gear={};
  for(const [slot,list] of Object.entries(market.gear)){
    const rolls={};[...list].sort((a,b)=>a.price-b.price).forEach(item=>(rolls[item.id]??=[]).push(item));
    gear[slot]=Object.values(rolls).flatMap(all=>all.length<6?all:[0,1,2,3,4].map(i=>all[Math.round(i*(all.length-1)/4)]));
  }
  return {...market,gear};
}

// The best skills for fixed gear: every split of the points between damage, survival and loot is tried, with the best
// levels inside each part. The attack skills only depend on weapon, helmet and gloves and the survival skills only on
// the rest, so `tables` keeps each part for the next set of gear.
function bpSplit(setup,sel,c,tables){
  const parts={a:[],s:[],l:[]};setup.skills.forEach(s=>parts[s.f.g].push(s));
  const zero=Object.fromEntries(setup.skills.map(s=>[s.f.key,s.opts[0]]));
  const cc={...c,p:{...c.p}};
  const run=pick=>{for(const s of setup.skills)cc.p[s.f.p]=(pick[s.f.key]||zero[s.f.key]).value+s.extra;return GearEngine.evalSel(...sel,cc,false);};
  const table=(part,items,value,aim='')=>{
    const key=part+aim+parts[part].map(s=>s.extra)+items.map(item=>JSON.stringify(item)).join();
    return tables[key]??=GearEngine.skillTable(parts[part],setup.pool,pick=>value(run(pick)));
  };
  // Attack points buy damage, or Precision first: only hits that land bring cases.
  const attacks=[table('a',sel.slice(0,3),r=>r.dmg/r.hits),table('a',sel.slice(0,3),r=>r.dmg*r.landed/r.hits**2,'both'),table('a',sel.slice(0,3),r=>r.landed/r.hits+1e-9*r.dmg/r.hits,'land')],hits=table('s',[...sel.slice(3,6),sel[7]],r=>r.hits);
  let best=null;
  for(const loot of parts.l[0].opts)for(const damage of attacks)for(let points=0;points+loot.cost<=setup.pool;points++){
    const hit=damage[setup.pool-loot.cost-points],survive=hits[points];if(!hit||!survive)continue;   // too few points for the locked skills
    const pick={...hit.pick,...survive.pick,lootChance:loot};
    const result=run(pick),score=GearEngine.objScore(result,cc,true);
    if(!best||score>best.score)best={score,pick,sel};
  }
  return best;
}
// One set of gear for every mix of rarities: weapon, helmet with gloves, and armor with boots.
function bpMixes(market){
  const typical=(slot,color)=>{const list=market.gear[slot].filter(item=>item.tier===color).sort((a,b)=>a.price-b.price);return list[list.length>>1];};
  const colors=GearEngine.RARITY.map(rarity=>rarity.color),sets=slots=>colors.map(color=>slots.map(slot=>typical(slot,color))).filter(set=>set.every(Boolean));
  const mixes=[];
  for(const [weapon] of sets(['weapon']))for(const [helmet,gloves] of sets(['helmet','gloves']))for(const armor of sets(['chest','pants','boots']))
    for(const food of Object.keys(GearEngine.GAME.food).filter(code=>market.food[code]>0))
      mixes.push([weapon,helmet,gloves,...armor,GearEngine.isKnife(weapon)?null:'light',food]);
  return mixes;
}

// Best fight skills and gear together. Every mix of rarities is tried first; the best few are then improved in turns:
// the best gear for the skills, then the best skills for that gear, until nothing gets better.
// Looter: the most profit. War: the most damage of the builds whose fights pay for themselves.
async function bpFight(mode,profile,market,pool,locked,masteryPoints){
  const player=GearEngine.normPlayer(profile),setup=bpFightSetup(profile,player,pool,locked),coarse=bpCoarse(market);
  const every=list=>Object.fromEntries(list.map(id=>[id,true]));
  const base=GearEngine.dayPlan({
    p:player.s,rank:(player.rankBonus||0)/100,country:0,bounty:0,pill:false,food:'auto',market,hitStep:.03,
    use:every(GearEngine.SLOTS.map(slot=>slot.id)),rar:every(GearEngine.RARITY.map(rarity=>rarity.id)),scale:0,ecoNet:0
  });
  const search=c=>{const result=GearEngine.optimize(c);return {c,result,sel:GearEngine.selOf(result),score:GearEngine.objScore(result,c,true)};};
  await bpPause();
  const now=search({...base,objective:mode==='war'?'dmgprofit':'profit'});
  base.spoilsCurve=now.c.spoilsCurve;
  const tables={},mixes=bpMixes(coarse);
  const best=async goal=>{
    const aim={...base,...goal,market:coarse,hitStep:.1};
    bpSetMastery(setup,setup.lockedMastery);
    await bpPause();
    const starts=mixes.map(sel=>bpSplit(setup,sel,aim,tables)).sort((a,b)=>b.score-a.score).slice(0,24);
    let top=null;const found=[];
    for(const start of starts){
      let {sel,pick,score}=start,p;
      bpSetMastery(setup,setup.lockedMastery);
      for(let round=0;round<5;round++){
        await bpPause();
        if(masteryPoints)bpClimbMastery(setup,pick,sel,aim,masteryPoints);
        ({pick,p}=GearEngine.climbSkills(setup,pick,sel,aim));
        const gear=search({...aim,p});
        const build={...gear,pick,p,mastery:setup.mastery};found.push(build);
        if(!top||gear.score>top.score)top=build;
        if(!(gear.score>score+Math.abs(score)*1e-3))break;
        const next=bpSplit(setup,gear.sel,aim,tables);
        score=gear.score;sel=gear.sel;if(next.score>score)pick=next.pick;
      }
    }
    if(mode!=='looter')return top;
    // Looter: of the builds that earn about the same, the one that brings the most cases.
    const cases=build=>build.result.landed*build.p.lootChance,near=top.score-Math.abs(top.score)*BP_SAME_PROFIT;
    return found.filter(build=>build.score>=near).reduce((a,b)=>cases(b)>cases(a)?b:a);
  };
  let goal=mode==='war'?{objective:'dmgprofit',scaleRef:{floor:0}}:{objective:'profit'},found=await best(goal);
  if(!Number.isFinite(found.score)){
    // Fights that always cost money: the smallest loss instead.
    goal={objective:'profit'};found=await best(goal);
  }
  await bpPause();
  const plan=search({...base,...goal,p:found.p});
  return {
    levels:Object.fromEntries(setup.skills.map(s=>[s.f.key,found.pick[s.f.key].level])),
    spent:setup.skills.reduce((sum,s)=>sum+found.pick[s.f.key].cost,0),mastery:found.mastery,
    now:bpFightResult(now.result,now.c),plan:bpFightResult(plan.result,plan.c)
  };
}

// Income of a day without fighting, for any eco skill values: {energy, production, companies, management}.
// data: the reply of /api/player-profile?view=factories.
function bpEcoDay(data,managementNow){
  const priced=data.factories.filter(f=>data.products[f.itemCode]).map(f=>{
    const value=data.products[f.itemCode].avg,day=coToday({...f,paused:false,full:false},data.products);
    return {engine:day.engine.earns,workers:day.profit-day.engine.earns,perPoint:f.workers.reduce((sum,w)=>sum+w.stat/4*24,0)*value*BP_WORKER_BONUS/100,value};
  });
  // Own work goes into the best product you own; without a factory, an average one. No products: the factories did not load.
  const all=Object.values(data.products).map(product=>product.avg),best=priced.length?Math.max(...priced.map(f=>f.value)):all.reduce((a,b)=>a+b,0)/(all.length||1);
  return stats=>{
    const running=priced.map(f=>({engine:f.engine,workers:f.workers+f.perPoint*(stats.management-managementNow)}))
      .map(f=>({...f,total:f.engine+f.workers})).filter(f=>f.total>0).sort((a,b)=>b.total-a.total).slice(0,Math.floor(stats.companies));
    const sum=key=>running.reduce((total,f)=>total+f[key],0);
    // Energy refills 10% an hour; one work action takes 10 energy and makes Production points.
    const work=stats.energy*2.4/10*stats.production*best,engines=sum('engine'),workers=sum('workers');
    return {work,engines,workers,running:running.length,total:work+engines+workers};
  };
}
function bpEcoStats(profile,levels,mastery){
  return Object.fromEntries(BP_ECO.map(key=>{
    const skill=profile.skills[key]??{};
    // Points from elsewhere (strategic resources) stay after a reset.
    return [key,bpValue(profile,key,levels[key]??0,mastery[key])+(skill.strategic||0)+(skill.prestige||0)];
  }));
}
// The most income that fits the points and the mastery points, then the most Management (it raises what workers make,
// and they are unknown without a token), then the fewest points.
function bpEco(profile,data,pool,locked,masteryPoints){
  const current=key=>Object.fromEntries(BP_ECO.map(skill=>[skill,profile.skills[skill]?.[key]||0]));
  const now=bpEcoStats(profile,current('level'),current('mastery')),day=bpEcoDay(data,now.management),nothing={energy:0,production:0,companies:0,management:now.management};
  const options=key=>{
    if(key in locked)return [{level:locked[key].level,mastery:locked[key].mastery||0,cost:0,points:0}];
    return bpLevels(profile,key).flatMap(({level,cost})=>Array.from({length:BP_MASTERY_MAX+1},(_,mastery)=>({level,mastery,cost,points:bpMasteryCost(mastery)})));
  };
  const better=(a,b)=>!b||a.value>b.value+1e-9||(a.value>=b.value-1e-9&&(a.spent<b.spent||(a.spent===b.spent&&a.points<b.points)));
  // Own work only needs Energy and Production, the factories only Companies and Management: the best of each pair for
  // every price first, then the best two together.
  const pair=(one,two)=>{
    const best={};
    for(const a of options(one))for(const b of options(two)){
      const spent=a.cost+b.cost,points=a.points+b.points;if(spent>pool||points>masteryPoints)continue;
      const levels={[one]:a.level,[two]:b.level},mastery={[one]:a.mastery,[two]:b.mastery},stats=bpEcoStats(profile,levels,mastery);
      const value=day({...nothing,[one]:stats[one],[two]:stats[two]}).total+(two==='management'?1e-6*(b.level+b.mastery):0),row={value,spent,points,levels,mastery};
      if(better(row,best[spent+'/'+points]))best[spent+'/'+points]=row;
    }
    return Object.values(best);
  };
  const factories=pair('companies','management');let best=null;
  for(const a of pair('energy','production'))for(const b of factories){
    const row={value:a.value+b.value,spent:a.spent+b.spent,points:a.points+b.points,a,b};
    if(row.spent<=pool&&row.points<=masteryPoints&&better(row,best))best=row;
  }
  const levels={...best.a.levels,...best.b.levels},mastery={...best.a.mastery,...best.b.mastery};
  return {levels,mastery,spent:best.spent,points:best.points,now:day(now),plan:day(bpEcoStats(profile,levels,mastery))};
}

// The whole build: {levels, mastery, fight or eco}. locked: {skill: {level, mastery}}; total: every skill point of the player.
async function bpPlan(mode,profile,{market,factories},total,locked){
  const price=(keys,cost)=>keys.filter(key=>key in locked).reduce((sum,key)=>sum+cost(key),0);
  const points=key=>bpCost(profile,key,locked[key].level),masteryOf=key=>bpMasteryCost(locked[key].mastery||0);
  const every=Object.keys(locked),mastery=bpMasteryPoints(profile);
  if(price(every,points)>total||price(every,masteryOf)>mastery)throw new Error('Locked skills exceed the available skill-point budget.');
  const pool=total-price(BP_ECO,points),masteryPool=mastery-price(BP_ECO,masteryOf);
  if(mode==='eco'){
    const eco=bpEco(profile,factories,total-price(every,points),locked,mastery-price(every,masteryOf)),player=GearEngine.normPlayer(profile);
    // Points that earn nothing more in the factories go to damage, for the day you do fight.
    const setup=bpFightSetup(profile,player,pool-eco.spent,locked),sel=[null,null,null,null,null,null,null,'bread'];
    const day={...GearEngine.dayPlan({p:player.s,rank:0,country:0,market:{food:{},ammo:{}}}),objective:'maxdmg'};
    let rest=GearEngine.skillsFor(setup,player.s,sel,day);
    if(masteryPool>eco.points){bpClimbMastery(setup,rest.pick,sel,day,masteryPool-eco.points);rest=GearEngine.skillsFor(setup,player.s,sel,day);}
    return {levels:{...Object.fromEntries(setup.skills.map(s=>[s.f.key,rest.pick[s.f.key].level])),...eco.levels},mastery:{...setup.mastery,...eco.mastery},eco:{now:eco.now,plan:eco.plan}};
  }
  const fight=await bpFight(mode,profile,market,pool,locked,masteryPool);
  // Points that would not help the fight go to the factories.
  const eco=bpEco(profile,factories,pool-fight.spent,locked,masteryPool-bpMasterySpent(fight.mastery));
  return {levels:{...fight.levels,...eco.levels},mastery:{...fight.mastery,...eco.mastery},fight};
}
