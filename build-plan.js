// Calculation for the Stats Optimizer (/build): what a skill build is worth in each direction.
// War and Looter use the Gear planner's engine (gear/engine.js), Eco the Company Optimizer's day (company.js).
// Loaded before app.js; no page access here.

const BP_ECO=['energy','production','companies','management'];
const BP_SAME_PROFIT=.01;  // Looter: profits this close count as equal, more income from the factories then wins
const BP_WORKER_BONUS=2;   // each Management point adds 2% to the output of your own workers

// What the game gives for logging in and finishing the missions, a day: the 7 day calendar of the game client, and
// mission.reward of gameConfig for the daily, weekly and monthly sets (read 2027-01-01).
const BP_REWARDS={money:155/7+25+80/7+50*12/365,cases:12/7+1+3/7+5*12/365};
function bpRewards(market){return BP_REWARDS.money+BP_REWARDS.cases*(market.case1||0);}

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

// The best build for a fight: skills, mastery, gear, food and factory points are searched together, because each changes
// what the others are worth. A walk takes small random steps, and a worse step is taken less and less often. Most walks
// start from nothing, the last ones from the best build so far. The random numbers are always the same ones, so the
// same player gets the same build. test/build-plan.test.js checks it against every split of a small budget.
// ecos: what points left for the factories bring in, [{cost,income}]. worth(result,profit,income) scores a build,
// heat is how much worth a walk may lose at first.
const BP_WALKS=10,BP_STEPS=2e5;
async function bpWalk(setup,c,masteryPoints,ecos,worth,heat,from,walks=BP_WALKS){
  let seed=1;const rnd=n=>{seed=Math.imul(seed^seed>>>15,1|seed)+0x6D2B79F5|0;let t=Math.imul(seed^seed>>>7,61|seed)^seed;return ((t^t>>>14)>>>0)/4294967296*n;},int=n=>Math.floor(rnd(n));
  const skills=setup.skills;
  const lists=['weapon','helmet','gloves','chest','pants','boots'].map(slot=>c.market.gear[slot].length?[...c.market.gear[slot]].sort((a,b)=>a.price-b.price):[null]);
  const foods=Object.keys(GearEngine.GAME.food).filter(code=>c.market.food[code]>0),free=skills.map((s,i)=>i).filter(i=>!skills[i].locked);
  const cc={...c,objective:'profit',p:{...c.p}};
  const selection=s=>{const items=s.gear.map((n,i)=>lists[i][n]);return [...items,items[0]&&!GearEngine.isKnife(items[0])?'light':null,foods[s.food]];};
  const value=s=>{
    skills.forEach((skill,i)=>{cc.p[skill.f.p]=skill.opts[s.level[i]].value+skill.fixed+s.mastery[i]*skill.step;});
    const result=GearEngine.evalSel(...selection(s),cc,false);
    return worth(result,GearEngine.objScore(result,cc,true),ecos[s.eco].income);
  };
  const fits=s=>skills.reduce((sum,skill,i)=>sum+skill.opts[s.level[i]].cost,ecos[s.eco].cost)<=setup.pool&&s.mastery.reduce((sum,levels)=>sum+bpMasteryCost(levels),0)<=masteryPoints;
  const nothing={level:skills.map(()=>0),mastery:skills.map(s=>setup.lockedMastery[s.f.key]),gear:lists.map(()=>0),food:0,eco:0};
  nothing.value=value(nothing);
  let top=from?{...from,value:value(from)}:nothing;
  const done=()=>{
    const pick=Object.fromEntries(skills.map((s,i)=>[s.f.key,s.opts[top.level[i]]])),mastery=Object.fromEntries(skills.map((s,i)=>[s.f.key,top.mastery[i]]));
    value(top);const result=GearEngine.evalSel(...selection(top),cc,true);
    return {state:top,pick,mastery,result,c:cc};
  };
  for(let walk=from?walks-2:0;walk<walks;walk++){
    const again=walk>=walks-2,hot=again?heat/10:heat;
    let now=again?top:nothing;
    for(let i=0;i<BP_STEPS;i++){
      if(i%2e4===0)await bpPause();
      const next={level:[...now.level],mastery:[...now.mastery],gear:[...now.gear],food:now.food,eco:now.eco},kind=rnd(1);
      const move=(list,n,max)=>{const at=free[int(free.length)];if(at===undefined)return;list[at]=Math.max(0,Math.min(max(at),list[at]+n));};
      const last=at=>skills[at].opts.length-1;
      if(kind<.5){move(next.level,1,last);if(rnd(1)<.8)move(next.level,rnd(1)<.2?-2:-1,last);if(rnd(1)<.3)move(next.level,rnd(1)<.5?1:-1,last);}
      else if(kind<.6){move(next.mastery,1,()=>BP_MASTERY_MAX);for(let n=int(4);n>0;n--)move(next.mastery,-1,()=>BP_MASTERY_MAX);}
      else if(kind<.63)next.food=int(foods.length);
      else if(kind<.7){next.eco=int(ecos.length);move(next.level,rnd(1)<.5?1:-1,last);}
      else{const slot=int(6),size=lists[slot].length;next.gear[slot]=rnd(1)<.3?int(size):Math.max(0,Math.min(size-1,next.gear[slot]+int(9)-4));}
      if(!fits(next))continue;
      next.value=value(next);
      if(next.value>=now.value||rnd(1)<Math.exp((next.value-now.value)/(hot*(1-i/BP_STEPS)**3+1e-9)))now=next;
      if(now.value>top.value)top=now;
    }
  }
  return done();
}

// Best fight skills and gear together. Looter: the most profit over the day, factories and own work included. War: the most damage of the builds that do not make the
// day lose money, with the factories and own work counted (ecos for the plan, ecoNow for the skills now).
// pill: the 8 hours of a pill, started with full bars. rewards: gold a day from outside the build that War may spend.
async function bpFight(mode,profile,market,pool,locked,masteryPoints,ecos,ecoNow,{pill=false,rewards=0}={}){
  if(pill&&!(market.pill>0))throw new Error('The pill has no price right now. Try again without it.');
  const player=GearEngine.normPlayer(profile),setup=bpFightSetup(profile,player,pool,locked);
  const every=list=>Object.fromEntries(list.map(id=>[id,true]));
  const base=GearEngine.dayPlan({
    p:player.s,rank:(player.rankBonus||0)/100,country:0,bounty:0,pill,food:'auto',market,hitStep:.03,
    use:every(GearEngine.SLOTS.map(slot=>slot.id)),rar:every(GearEngine.RARITY.map(rarity=>rarity.id)),scale:0,ecoNet:0,daily:!pill
  });
  await bpPause();
  const c={...base,...(mode==='war'?{objective:'dmgprofit',scaleRef:{floor:-ecoNow-rewards}}:{objective:'profit'})},now={c,result:GearEngine.optimize(c)};
  base.spoilsCurve=now.c.spoilsCurve;
  const walk=(worth,heat,from)=>bpWalk(setup,base,masteryPoints,ecos,worth,heat,from,pill||rewards?BP_WALKS*3:BP_WALKS);   // a richer day has more builds that come close, so it searches longer
  let plan;
  // A gold the day cannot pay weighs far more than the damage it buys, so only a player who loses in any case ends below 0.
  if(mode==='war')plan=await walk((r,profit,income)=>r.dmg-5e3*Math.max(0,-income-profit-rewards),4e4);
  else{
    plan=await walk((r,profit,income)=>profit+income,50);
    // Looter: of the builds that earn about the same, the one that gets the most from factories and own work: it is
    // sure money, and real looters keep Companies at 2 to 4.
    const most=GearEngine.objScore(plan.result,plan.c,true)+ecos[plan.state.eco].income,near=most-Math.abs(most)*BP_SAME_PROFIT;
    plan=await walk((r,profit,income)=>profit+2*income-5*Math.max(0,near-profit-income),20,plan.state);
  }
  return {
    levels:Object.fromEntries(setup.skills.map(s=>[s.f.key,plan.pick[s.f.key].level])),
    spent:setup.skills.reduce((sum,s)=>sum+plan.pick[s.f.key].cost,0),mastery:plan.mastery,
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
// options: {pill, rewards}, both off unless the player ticks them. Rewards are the same for every build, so only War uses them.
async function bpPlan(mode,profile,{market,factories},total,locked,options={}){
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
  // Every useful number of points for the factories and what it brings in: it adds to a Looter's profit and pays for War damage.
  const ecos=[];
  for(let cost=0;cost<=pool;cost++){
    const income=bpEco(profile,factories,cost,locked,0);
    if(!ecos.length||income.plan.total>ecos.at(-1).income)ecos.push({cost:income.spent,income:income.plan.total});
  }
  const rewards=mode==='war'&&options.rewards?bpRewards(market):0;
  const fight=await bpFight(mode,profile,market,pool,locked,masteryPool,ecos,bpEco(profile,factories,0,locked,0).now.total,{pill:!!options.pill,rewards});
  // Points that would not help the fight go to the factories.
  const eco=bpEco(profile,factories,pool-fight.spent,locked,masteryPool-bpMasterySpent(fight.mastery));
  return {levels:{...fight.levels,...eco.levels},mastery:{...fight.mastery,...eco.mastery},fight,rewards,pill:!!options.pill,eco:{now:eco.now,plan:eco.plan}};
}
