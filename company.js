// Company Optimizer (/company-optimizer): every factory of one player, what each
// worker brings, and the moves or product changes that would earn more.
// Loaded before app.js; uses its helpers (ce, avatarImg, viewId…) when a page opens.

/* ---------- Calculation: no page access in this part ---------- */
const CO_DAYS=30;              // every suggestion is judged over the next 30 days
const CO_MIN_GAIN=10;          // smallest gain in 30 days worth a suggestion
const CO_MIN_BETTER_DAYS=5;    // days of the last 7 on which a new product must win
const CO_FULL_EXPERIENCE=20;   // same product: +1% output a day, up to 20%
// Trait effects are the game's own (see HANDOFF.md).
// These grow with time in one factory and start over after a move (Veteran: +20% after 30 days).
// How far each worker has come is not in the game's reply, so they always stay where they are.
const CO_STAY_TRAITS=/^(veteran|diamond)/i;
// Worth more than the profit counted here: trainings, luck and searches have no price.
const CO_HELPER_TRAITS=new Set(['trainer','recruiter','luckyCharm']);
const CO_NATION_TRAITS=new Set(['nationalist','xenophobe','cosmopolitan']);
const CO_PARTNER_TRAITS=new Set(['oldFriends','nemesis','sweethearts']);

function coTraitStat(worker,code,products){
  return worker.traits.reduce((sum,trait)=>{
    if(trait.code==='craftsman')return sum+(products[code].raw?-1:3);
    if(trait.code==='laborer')return sum+(products[code].raw?3:-1);
    if(trait.code==='specialist')return sum+(trait.arg===code?3:0);
    return sum;
  },0);
}
// What one trait gives its owner next to these coworkers: production, output % and happiness.
function coTraitEffect(trait,worker,coworkers,factory){
  const count=coworkers.length,foreign=coworkers.filter(w=>w.country!==worker.country),men=coworkers.filter(w=>w.male).length,women=count-men;
  const paidMore=coworkers.filter(w=>w.wage>worker.wage).length,partner=coworkers.some(w=>w.id===trait.arg);
  switch(trait.code){
    case 'comic':return {stat:count?-1:0};
    case 'bully':return {stat:count?2:0};
    case 'rival':return {stat:coworkers.some(w=>w.base>worker.base)?3:-1};
    case 'cosmopolitan':return {stat:Math.min(4,2*new Set(foreign.map(w=>w.country)).size)};
    case 'xenophobe':return foreign.length?{stat:-2,happy:-5}:{};
    case 'nationalist':return {happy:count&&foreign.length<=count/2?10:0};
    case 'loner':return count?{}:{bonus:100,happy:5};
    case 'sociable':return count?{bonus:Math.min(50,25*count)}:{happy:-10};
    case 'primaDonna':return !count?{}:coworkers.every(w=>w.wage<worker.wage)?{bonus:20}:{happy:-10};
    case 'envious':return {happy:-Math.min(10,5*paidMore)};
    case 'bandOfBrothers':return {bonus:Math.min(30,15*men)};
    case 'girlPower':return {bonus:Math.min(30,15*women)};
    case 'manHater':return {bonus:-Math.min(30,15*men)};
    case 'misogynist':return {bonus:-Math.min(30,15*women)};
    case 'oldFriends':return {bonus:partner?15:0};
    case 'nemesis':return {bonus:partner?-15:0};
    case 'sweethearts':return {bonus:partner?20:0};
    case 'claustrophobe':return {bonus:factory.storageLevel<=2?-20:0};
    case 'specialist':return {happy:trait.arg===factory.itemCode?5:0};
    default:return {};
  }
}
// What a trait of one worker gives a coworker.
function coTraitGift(trait,owner,coworker){
  switch(trait.code){
    case 'mentor':return {stat:coworker.base<owner.base?2:0};
    case 'comic':return {happy:10};
    case 'foreman':return {happy:9};
    case 'bully':return {happy:-10};
    default:return {};
  }
}
// Everything the team and the factory do to one worker.
function coTeam(worker,factory){
  const coworkers=coCoworkers(factory,worker),loyal=worker.traits.some(t=>t.code==='loyal'),sum={stat:0,bonus:0,happy:0};
  const add=({stat=0,bonus=0,happy=0})=>{sum.stat+=stat;sum.bonus+=bonus;sum.happy+=happy<0&&loyal?happy/2:happy;};
  worker.traits.forEach(t=>add(coTraitEffect(t,worker,coworkers,factory)));
  coworkers.forEach(w=>w.traits.forEach(t=>add(coTraitGift(t,w,worker))));
  return sum;
}
// Traits whose effect cannot be counted, because the game's reply lacks a nationality or the partner.
function coUnknownTraits(workers){
  const nations=workers.every(w=>w.country);
  return workers.flatMap(w=>w.traits.filter(t=>(CO_NATION_TRAITS.has(t.code)&&!nations)||(CO_PARTNER_TRAITS.has(t.code)&&!t.arg)));
}
// The engine makes twice as much next to a lone worker who talks to machines.
function coEnginePoints(factory){return factory.enginePoints*(factory.workers.length===1&&factory.workers[0].traits.some(t=>t.code==='talksToMachines')?2:1);}
function coStays(worker){return worker.traits.some(t=>CO_STAY_TRAITS.test(t.code));}
function coCoworkers(factory,worker){return factory.workers.filter(w=>w.id!==worker.id);}
function coExperience(worker,code){return worker.experience?.[code]??0;}

// The part of a worker's output that stays the same wherever they work.
function coBaseline(factory,worker,products){
  const team=coTeam(worker,factory),happiness=worker.happiness??50;
  return {
    ...worker,
    ownStat:worker.stat-coTraitStat(worker,factory.itemCode,products)-team.stat,
    ownHappiness:happiness-team.happy,
    ownBonus:worker.bonus-(worker.managerBonus||0)-coExperience(worker,factory.itemCode)-team.bonus-happiness
  };
}
// 1 happiness is 1% output, and it stays between 0 and 100.
function coWorkerPoints(worker,factory,experience,products){
  const team=coTeam(worker,factory);
  const stat=Math.max(0,worker.ownStat+coTraitStat(worker,factory.itemCode,products)+team.stat);
  const bonus=worker.ownBonus+(factory.managerBonus||0)+experience+team.bonus+Math.min(100,Math.max(0,worker.ownHappiness+team.happy));
  return stat/4*Math.max(0,1+bonus/100)*24;
}
// Average daily profit of one factory over the next CO_DAYS days.
function coFactoryValue(factory,products){
  if(factory.paused||factory.full)return 0;
  const value=products[factory.itemCode].avg;
  let points=coEnginePoints(factory)*CO_DAYS,wages=factory.managerCost*24*CO_DAYS;
  factory.workers.forEach(worker=>{
    const start=coExperience(worker,factory.itemCode),habit=worker.moved&&worker.traits.some(t=>t.code==='creatureOfHabit');
    let experience=0;
    for(let day=0;day<CO_DAYS;day++)experience+=Math.max(start,Math.min(CO_FULL_EXPERIENCE,start+day));
    // A creature of habit makes 30% less for 3 days after a move.
    points+=coWorkerPoints(worker,factory,(experience-(habit?90:0))/CO_DAYS,products)*CO_DAYS;
    wages+=worker.wage*24*CO_DAYS;
  });
  return (points*value-wages)/CO_DAYS;
}
// What each factory earns today, at the average prices of the last 7 days.
function coToday(factory,products){
  const value=products[factory.itemCode].avg;
  const engine={points:factory.paused||factory.full?0:coEnginePoints(factory)};
  engine.earns=engine.points*value;
  const workers=factory.workers.map(worker=>{
    const points=factory.paused||factory.full?0:worker.stat/4*(1+worker.bonus/100)*24,earns=points*value,wage=factory.paused?0:worker.wage*24;
    return {worker,points,earns,wage,profit:earns-wage};
  });
  const manager=factory.paused?0:factory.managerCost*24;
  const earns=engine.earns+workers.reduce((s,w)=>s+w.earns,0),wages=manager+workers.reduce((s,w)=>s+w.wage,0);
  return {engine,workers,manager,earns,wages,profit:earns-wages};
}
// Profit on each of the last 7 days, had the factory run the way it does today.
function coLastDays(factory,today,products){
  const points=today.engine.points+today.workers.reduce((s,w)=>s+w.points,0);
  return products[factory.itemCode].days.map(value=>points*value-today.wages);
}
function coBetterDays(from,to,products){return products[to].days.filter((v,i)=>v>products[from].days[i]).length;}

// Takes the best single step, applies it, and looks again until nothing is worth it.
function coOptimize(factories,products,{switches=true,moves=true,changes=true,changeCost=0}={}){
  let state=factories.map(f=>({...f,managerBonus:f.workers.length?Math.max(0,...f.workers.map(w=>w.managerBonus||0)):f.managerPercent||0,workers:f.workers.map(w=>coBaseline(f,w,products))}));
  const values=state.map(f=>coFactoryValue(f,products));
  const steps=[],movedWorkers=new Set(),changedFactories=new Set(),switched=new Set();
  const withWorkers=(factory,workers)=>({...factory,workers}),arrive=worker=>({...worker,moved:true});
  while(steps.length<12){
    let best=null;
    const consider=(step,next,cost)=>{
      const daily=Object.entries(next).reduce((sum,[i,f])=>sum+coFactoryValue(f,products)-values[i],0);
      const net=daily*CO_DAYS-cost;
      if(net>=CO_MIN_GAIN&&(!best||net>best.net+1e-9))best={...step,net,daily,cost,next};
    };
    state.forEach((from,i)=>{
      if(from.full)return;
      // The game runs only so many factories at once, so turning one on means turning another off.
      if(switches&&!from.paused&&!switched.has(from.id))state.forEach((on,j)=>{
        if(!on.paused||on.full||switched.has(on.id))return;
        const off={...from,paused:true},back={...on,paused:false};
        consider({type:'switch',on,off:from,carried:[]},{[i]:off,[j]:back},0);
        if(moves&&from.workers.length&&from.region===on.region&&on.workers.length+from.workers.length<=on.slots
          &&!from.workers.some(w=>coStays(w)||movedWorkers.has(w.id))&&!coUnknownTraits([...from.workers,...on.workers]).length)
          consider({type:'switch',on,off:from,carried:from.workers},{[i]:withWorkers(off,[]),[j]:withWorkers(back,[...on.workers,...from.workers.map(arrive)])},0);
      });
      if(changes&&!from.paused&&!changedFactories.has(from.id))Object.keys(products).forEach(code=>{
        if(code===from.itemCode||coBetterDays(factories[i].itemCode,code,products)<CO_MIN_BETTER_DAYS)return;
        consider({type:'change',factory:from,to:code},{[i]:{...from,itemCode:code}},changeCost);
      });
      if(moves)from.workers.forEach(worker=>{
        if(movedWorkers.has(worker.id)||coStays(worker))return;
        state.forEach((to,j)=>{
          // Region bonuses are not known, so workers only move inside one region.
          if(i===j||to.full||(from.paused&&to.paused)||from.region!==to.region||(to.managerCost&&!to.workers.length))return;
          if(coUnknownTraits([...from.workers,...to.workers]).length)return;
          const left=from.workers.filter(w=>w!==worker);
          if(!to.paused&&to.workers.length<to.slots)consider({type:'move',worker,from,to},{[i]:withWorkers(from,left),[j]:withWorkers(to,[...to.workers,arrive(worker)])},0);
          if(j>i)to.workers.forEach(other=>{
            if(movedWorkers.has(other.id)||coStays(other))return;
            consider({type:'swap',worker,other,from,to},{[i]:withWorkers(from,[...left,arrive(other)]),[j]:withWorkers(to,[...to.workers.filter(w=>w!==other),arrive(worker)])},0);
          });
        });
      });
    });
    if(!best)break;
    Object.entries(best.next).forEach(([i,f])=>{state[i]=f;values[i]=coFactoryValue(f,products);});
    if(best.type==='change')changedFactories.add(best.factory.id);
    else if(best.type==='switch'){[best.on,best.off].forEach(f=>switched.add(f.id));best.carried.forEach(w=>movedWorkers.add(w.id));}
    else [best.worker,best.other].forEach(w=>w&&movedWorkers.add(w.id));
    steps.push(best);
  }
  return {steps,gain:steps.reduce((sum,s)=>sum+s.net,0)/CO_DAYS,state};
}

// For a worker who costs more than they make: does experience on the product (+1% a day,
// up to 20%) ever cover the wage? `factory` is one of coOptimize's `state`, so the answer
// already counts the suggested moves. Returns null when they pay for themselves there.
function coVerdict(factory,worker,products){
  if(factory.paused)return null;
  if(factory.full)return {type:'full'};
  const start=coExperience(worker,factory.itemCode),value=products[factory.itemCode].avg;
  const pays=(experience,bonus=0)=>coWorkerPoints({...worker,ownBonus:worker.ownBonus+bonus},factory,experience,products)*value>=worker.wage*24-1e-9;
  if(pays(start))return null;
  const top=Math.max(start,CO_FULL_EXPERIENCE);
  if(pays(top)){
    let need=1;while(!pays(Math.min(top,start+need)))need++;
    return {type:'wait',days:worker.traits.some(t=>t.code==='quickStudy')?Math.ceil(need/2):need};
  }
  // Low happiness can pass, and some traits earn their money through coworkers.
  if(worker.moodLoss<0&&pays(top,-worker.moodLoss))return {type:'mood'};
  if(worker.traits.some(t=>CO_HELPER_TRAITS.has(t.code))||coUnknownTraits(factory.workers).length)return {type:'team'};
  if(coFactoryValue({...factory,workers:coCoworkers(factory,worker)},products)<coFactoryValue(factory,products))return {type:'team'};
  return {type:'fire'};
}

/* Team: who to replace, who gets the next tool, who to train and where a manager pays off.
   `state` is coOptimize's, so everything here already counts the suggested moves. */
const CO_HAPPY_PER_POINT=3;        // each Responsibility point
const CO_MANAGER_POINT=2;          // output % of each Management point
const CO_TOOL_BONUS=12;            // an average tool, by its drop odds
const CO_TRAINING_POINTS=1.5;      // what an average training adds to the best stat
const CO_FRESH_POINTS=3,CO_FRESH_TRAININGS=7;   // each stat and the trainings of the best of 3 candidates
const CO_ACTION_ENERGY=10,CO_FRESH_ENERGY=20;   // one training; one search and one hire
const CO_RETIRES_SOON=7;
const CO_WAGE_FLOOR=.7;            // training cards cannot push the wage expectation lower
const coHas=(worker,code)=>worker.traits.some(t=>t.code===code);
const coWorthIt=gain=>gain*CO_DAYS>=CO_MIN_GAIN;
const coRuns=factory=>!factory.paused&&!factory.full;
function coWith(factory,worker,changes){return {...factory,workers:factory.workers.map(w=>w.id===worker.id?{...w,...changes}:w)};}
function coGain(factory,worker,changes,products){return coFactoryValue(coWith(factory,worker,changes),products)-coFactoryValue(factory,products);}
// More Production also raises the wage; Responsibility only raises happiness.
function coAddPoints(worker,stat,points){
  if(stat==='Responsibility')return {ownHappiness:worker.ownHappiness+CO_HAPPY_PER_POINT*points};
  return {ownStat:worker.ownStat+points,base:worker.base+points,wage:worker.wage*(worker.base>0?1+points/worker.base:1)};
}
function coBestStat(factory,worker,products){
  return ['Production','Responsibility'].map(stat=>({stat,gain:coGain(factory,worker,coAddPoints(worker,stat,1),products)})).sort((a,b)=>b.gain-a.gain)[0];
}
// The factory's daily profit when this worker gets one training a day, if that beats no training.
function coTrainedValue(factory,worker,sessions,energyValue,products){
  let done=0;for(let day=1;day<=CO_DAYS;day++)done+=Math.min(day,sessions);
  const points=done/CO_DAYS*CO_TRAINING_POINTS,cost=sessions*CO_ACTION_ENERGY*energyValue/CO_DAYS;
  return Math.max(coFactoryValue(coWith(factory,worker,{}),products),...['Production','Responsibility'].map(stat=>coFactoryValue(coWith(factory,worker,coAddPoints(worker,stat,points)),products)-cost));
}
// Workers whose place earns more with an average new hire, both sides trained as far as it pays.
function coReplacements(state,products,energyValue){
  const all=state.flatMap(f=>f.workers),wage=all.reduce((sum,w)=>sum+w.wage,0)/Math.max(1,all.reduce((sum,w)=>sum+w.base,0));
  return state.filter(f=>coRuns(f)&&!coUnknownTraits(f.workers).length).flatMap(factory=>{
    // Bad moods pass, so both sides count with the best mood seen in this factory, before Responsibility.
    const mood=Math.min(50,Math.max(...factory.workers.map(w=>w.ownHappiness-CO_HAPPY_PER_POINT*(w.responsibility||0))));
    return factory.workers.filter(w=>!w.moved&&!w.traits.some(t=>CO_HELPER_TRAITS.has(t.code))&&(w.retireInDays??CO_DAYS)>CO_RETIRES_SOON).map(worker=>{
      const old={...worker,ownHappiness:Math.max(worker.ownHappiness,mood+CO_HAPPY_PER_POINT*(worker.responsibility||0))};
      const fresh={...worker,traits:[],experience:{},moved:false,ownStat:CO_FRESH_POINTS,base:CO_FRESH_POINTS,wage:wage*CO_FRESH_POINTS,
        ownHappiness:mood+CO_HAPPY_PER_POINT*CO_FRESH_POINTS,ownBonus:(worker.placeBonus||0)+(worker.toolBonus||0)-50};
      const gain=coTrainedValue(coWith(factory,worker,fresh),fresh,CO_FRESH_TRAININGS,energyValue,products)-CO_FRESH_ENERGY*energyValue/CO_DAYS
        -coTrainedValue(coWith(factory,worker,old),old,worker.trainingsLeft||0,energyValue,products);
      return {worker,factory,gain};
    });
  }).filter(r=>coWorthIt(r.gain)).sort((a,b)=>b.gain-a.gain);
}
function coHasTool(worker){return Boolean(worker.tool)&&worker.tool.left!==0;}
// What the next tool earns with each worker who has none.
function coToolPlan(state,products){
  return state.filter(coRuns).flatMap(factory=>factory.workers.filter(w=>!coHasTool(w)).map(worker=>({
    worker,factory,gain:coGain(factory,worker,{ownBonus:worker.ownBonus+CO_TOOL_BONUS+(coHas(worker,'handy')?40:0)-(coHas(worker,'improviser')?25:0)},products)
  }))).filter(r=>r.gain>.005).sort((a,b)=>b.gain-a.gain);
}
// Who gains most from the next training. A training that earns less than the player's own work is left out.
function coTrainingPlan(state,products,energyValue){
  return state.filter(coRuns).flatMap(factory=>factory.workers.filter(w=>w.trainingsLeft>0&&(w.retireInDays??CO_DAYS)>1).map(worker=>{
    const best=coBestStat(factory,worker,products),gain=best.gain*CO_TRAINING_POINTS;
    return {worker,factory,stat:best.stat,gain,total:gain*(worker.retireInDays??CO_DAYS)-CO_ACTION_ENERGY*energyValue};
  })).filter(r=>r.total>0).sort((a,b)=>b.total-a.total);
}
// The best cards of each rarity for one worker: a hand holds one rarity only.
// Cards that change a trait are left out, because their worth depends on the trait.
function coTrainingCards(factory,worker,products){
  const {stat,gain:one}=coBestStat(factory,worker,products),points=n=>coGain(factory,worker,coAddPoints(worker,stat,n),products),session=one*CO_TRAINING_POINTS;
  const luck=worker.luck||0,expects=worker.wageExpectation||1,cut=drop=>expects-drop>=CO_WAGE_FLOOR-1e-9?worker.wage*drop/expects*24:0;
  const mates=coCoworkers(factory,worker),mate=mates.length?mates.reduce((sum,w)=>sum+coBestStat(factory,w,products).gain,0)/mates.length:-Infinity;
  const cards={
    Common:{Drill:one,Cram:worker.trainingsLeft>1?points(3)-session:0,'Long shot':Math.min(.4,.3+luck*.01)*points(3),Retrain:luck>=3?points(2):0,Negotiation:cut(.05)},
    Uncommon:{Drill:points(2),'Study buddy':one+mate,'Long contract':cut(.15),Negotiation:cut(.1)},
    Rare:{'Second wind':session,Negotiation:cut(.2)},
    Epic:{Drill:points(3),'Second wind':session*2},
    Legendary:{Drill:points(4),'Second wind':session*3}
  };
  return {stat,gain:one,cards:Object.entries(cards).map(([rarity,list])=>({rarity,names:Object.entries(list).filter(([,gain])=>gain>.005).sort((a,b)=>b[1]-a[1]).map(([name])=>name)})).filter(c=>c.names.length)};
}
// Keep, move or let go of every manager, and the best free place for a new one.
function coManagerPlan(factories,products){
  const state=factories.map(f=>({...f})),rows=[],done=new Set();
  const value=(f,{managerBonus,managerCost})=>coFactoryValue({...f,managerBonus,managerCost},products),none={managerBonus:0,managerCost:0};
  state.forEach((from,i)=>{
    if(!from.managerCost||done.has(i))return;
    const worth=value(from,from)-value(from,none);
    let best=worth<0&&coWorthIt(-worth)?{type:'fire',from,gain:-worth}:{type:'keep',from,gain:worth};
    let target=-1;
    state.forEach((to,j)=>{
      if(i===j||!coRuns(to)||done.has(j))return;
      const gain=value(to,from)+value(from,to)-value(to,to)-value(from,from);
      if(coWorthIt(gain)&&(best.type==='keep'||gain>best.gain)){best={type:to.managerCost?'swap':'move',from,to,gain};target=j;}
    });
    rows.push({...best,from:factories[i],to:factories[target]});done.add(i);
    const {managerBonus,managerCost}=from;
    if(target>=0){Object.assign(from,{managerBonus:state[target].managerBonus,managerCost:state[target].managerCost});Object.assign(state[target],{managerBonus,managerCost});done.add(target);}
    else if(best.type==='fire')Object.assign(from,none);
  });
  const free=state.map((f,i)=>({factory:factories[i],pay:!coRuns(f)||f.managerCost?0:(value(f,{managerBonus:CO_MANAGER_POINT,managerCost:0})-value(f,none))/24})).sort((a,b)=>b.pay-a.pay)[0];
  return {rows,free:free?.pay>=.001?free:null};
}

// What to buy next, the fastest payback first. `factories` is one of coOptimize's `state`, so the suggested
// moves are already counted. `income` is what all factories make in a day.
const CO_SLOW_DAYS=120;            // a step that takes longer to pay back is listed last
const CO_NEXT_PLACES=3;            // how many locked places for more factories are shown
// The first four factories feed each other, so growing does not depend on the market.
const CO_FIRST_PRODUCTS=['limestone','concrete','iron','steel'];
function coUpgrades(factories,products,data,income){
  const {steelPrice,concretePrice,upgradeLevels,limit}=data,plan={worker:null,now:[],save:[],points:[],slow:[],empty:[],losing:[],alone:[]};
  if(!(steelPrice>0)||!upgradeLevels)return plan;
  const levelOf=(type,level)=>upgradeLevels[type].find(l=>l.level===level),valueOf=(type,level)=>levelOf(type,level)?.value;
  const sum=(list,key)=>list.reduce((total,x)=>total+x[key],0),pays=step=>step.cost/step.gain;
  const team=f=>f.workers.map(w=>{const points=coWorkerPoints(w,f,coExperience(w,f.itemCode),products);return {points,profit:points*products[f.itemCode].avg-w.wage*24};});
  // A bigger break room is worth one more average worker of this player. Hiring itself is not a step here.
  const staff=factories.filter(coRuns).flatMap(team);
  if(sum(staff,'profit')>0)plan.worker={points:sum(staff,'points')/staff.length,profit:sum(staff,'profit')/staff.length};
  const read=f=>{
    const crew=team(f);
    // Why one more worker would not pay off here.
    const why=crew.length<f.slots?'empty':crew.some(w=>w.profit<0)?'losing':crew.length===1&&['loner','talksToMachines'].some(code=>coHas(f.workers[0],code))?'alone':'';
    if(plan.worker&&!f.paused&&why&&levelOf('breakRoom',f.breakRoomLevel+1))plan[why].push(f.name);
    return {name:f.name,itemCode:f.itemCode,engine:f.engineLevel,storage:f.storageLevel,breakRoom:f.breakRoomLevel,
      crew:crew.length,points:sum(crew,'points'),profit:sum(crew,'profit'),boost:f.enginePoints?coEnginePoints(f)/f.enginePoints:1,roomPays:Boolean(plan.worker)&&!why};
  };
  const engine=f=>(valueOf('engine',f.engine)??0)*f.boost,made=f=>engine(f)+f.points,room=f=>valueOf('storage',f.storage)??Infinity;
  // A full storage stops the engine, so it earns less when a day does not fit in it (emptied once a day).
  const earns=f=>engine(f)*Math.min(1,room(f)/Math.max(made(f),1))*products[f.itemCode].avg+f.profit;
  // The factory after a step, with a storage that takes a full day.
  const grow=(f,type,change={})=>{
    const next={...f,...change},more=next.crew-f.crew;let steel=0;
    ['engine','breakRoom'].forEach(key=>{for(let level=f[key]+1;level<=next[key];level++)steel+=levelOf(key,level).steel;});
    if(more){next.points+=more*plan.worker.points;next.profit+=more*plan.worker.profit;}
    while(made(next)>room(next)&&levelOf('storage',next.storage+1))steel+=levelOf('storage',++next.storage).steel;
    return {type,from:f,next,steel,concrete:0,cost:steel*steelPrice,gain:earns(next)-earns(f)};
  };
  const steps=f=>{
    const list=[grow(f,'storage')],crew=valueOf('breakRoom',f.breakRoom+1);
    if(levelOf('engine',f.engine+1))list.push(grow(f,'engine',{engine:f.engine+1}));
    if(f.roomPays&&crew)list.push(grow(f,'breakRoom',{breakRoom:f.breakRoom+1,crew}));
    return list;
  };
  const first=list=>list.filter(step=>step.gain>.005).sort((a,b)=>pays(a)-pays(b))[0];

  const running=factories.filter(f=>!f.paused).map(read),paused=factories.filter(f=>f.paused).map(read).sort((a,b)=>earns(b)-earns(a));
  // Factories without a price still take a place, so they count here.
  let owned=data.factories.length,active=data.factories.filter(f=>!f.paused).length,spent=limit.spent;
  const best=Object.entries(products).sort((a,b)=>b[1].avg-a[1].avg)[0]?.[0];
  // One more factory: a paused one turned back on as it is, or a new one raised as far as that pays off.
  const place=()=>{
    const need=limit.levels.find(l=>l.value+limit.extra>=active+1),back=paused[0];
    if(!need||(!back&&!(concretePrice>0&&limit.buildCost>0)))return null;
    const item=(running.length<4&&CO_FIRST_PRODUCTS.find(code=>products[code]&&!running.some(f=>f.itemCode===code)))||best;
    const from=back||{name:'New factory',itemCode:item,engine:1,storage:1,breakRoom:1,crew:0,points:0,profit:0,boost:1,roomPays:false};
    let {next,steel}=grow(from,'');
    for(let step;!back&&(step=first(steps(next)))&&pays(step)<=CO_SLOW_DAYS;){next=step.next;steel+=step.steel;}
    const concrete=back?0:limit.buildCost*(owned+1);
    return {type:back?'resume':'build',from,next,steel,concrete,cost:concrete*concretePrice+steel*steelPrice,gain:earns(next),total:need.total,points:Math.max(0,need.total-spent)};
  };
  const open=step=>{if(step.type==='resume')paused.shift();else owned++;active++;spent=Math.max(spent,step.total);running.push(step.next);};

  // Everything the player's skill points allow, then the next places they do not.
  const all=[];
  for(;;){
    const more=place(),step=first([...running.flatMap((f,at)=>steps(f).map(s=>({...s,at}))),...(more&&more.total-limit.spent<=limit.freePoints?[{...more,at:running.length}]:[])]);
    if(!step)break;
    all.push(step);if(step.at===running.length)open(step);else running[step.at]=step.next;
  }
  for(let step;plan.points.length<CO_NEXT_PLACES&&(step=place())&&step.gain>.005&&pays(step)<=CO_SLOW_DAYS;open(step))plan.points.push(step);

  // The later steps of a factory wait together with the one before them.
  const slow=new Set(),waits=new Set(),later=[];let money=data.money??Infinity,days=0;
  all.forEach(step=>{
    if(slow.has(step.at)||pays(step)>CO_SLOW_DAYS){slow.add(step.at);plan.slow.push(step);}
    else if(waits.has(step.at)||step.cost>money){waits.add(step.at);later.push(step);}
    else{money-=step.cost;income+=step.gain;plan.now.push(step);}
  });
  later.forEach(step=>{
    const short=Math.max(0,step.cost-money);
    days+=income>0?short/income:Infinity;money+=short-step.cost;income+=step.gain;
    plan.save.push({...step,days:Math.max(1,Math.ceil(days))});
  });
  return plan;
}

/* ---------- Page ---------- */
function coNumber(value,digits=1){return Number(value).toLocaleString(undefined,{minimumFractionDigits:digits,maximumFractionDigits:digits});}
function coSigned(value,digits=1){return (value>0?'+':value<0?'−':'')+coNumber(Math.abs(value),digits);}
function coButton(cls,text,onClick){const b=ce('button',cls,text);b.type='button';b.addEventListener('click',onClick);return b;}
function coItemIcon(code,size='sm'){return window.WarEraAssets?.itemIcon(code,{size,title:false,alt:''})||'';}
// What is typed here but not loaded yet, so it is still there after leaving the page or a refresh. This tab only.
const CO_ENTRY_KEY='sheikhdom.company';
function coSavedEntry(){try{return JSON.parse(sessionStorage.getItem(CO_ENTRY_KEY))||savedPlayer();}catch{return savedPlayer();}}
function coClearEntry(){try{sessionStorage.removeItem(CO_ENTRY_KEY);}catch{/* private mode */}}
function coSaveEntry(entry){try{sessionStorage.setItem(CO_ENTRY_KEY,JSON.stringify(entry));}catch{/* private mode: kept until the page changes */}}
const CO_ICONS={
  ...TOKEN_ICONS,
  engine:'<circle cx="12" cy="12" r="3.2"/><path d="M12 3v3.5M12 17.5V21M3 12h3.5M17.5 12H21M5.6 5.6l2.5 2.5M15.9 15.9l2.5 2.5M18.4 5.6l-2.5 2.5M8.1 15.9l-2.5 2.5"/>',
  worker:'<circle cx="12" cy="8" r="4"/><path d="M4.5 20.5c.6-4.200 3.5-6.5 7.5-6.5s6.9 2.300 7.5 6.5"/>',
  manager:'<rect x="3.5" y="8" width="17" height="11.5" rx="1.5"/><path d="M9 8V5h6v3M3.5 13h17"/>',
  info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v5.5M12 7.5v.01"/>',
  storage:'<path d="M3.5 8 12 3.5 20.5 8v8L12 20.5 3.5 16Z"/><path d="M3.5 8 12 12.5 20.5 8M12 12.5v8"/>',
  build:'<path d="M3.5 20.5V10l5.5 3.500V10l5.500 3.500V4h6v16.500ZM11 17h3"/>',
  move:'<path d="M4 12h15M13 6l6 6-6 6"/>',
  power:'<path d="M12 3.5v8M7 6.500a7.500 7.500 0 1 0 10 0"/>',
  swap:'<path d="M4 8h15M15 4l4 4-4 4M20 16H5M9 12l-4 4 4 4"/>',
  change:'<path d="M19.5 9A8 8 0 0 0 5 7.5L3.5 10M4.5 15A8 8 0 0 0 19 16.5l1.5-2.5M3.5 5v5h5M20.5 19v-5h-5"/>'
};
function coIcon(name){const icon=ce('span','co-icon');icon.setAttribute('aria-hidden','true');icon.innerHTML='<svg viewBox="0 0 24 24">'+CO_ICONS[name]+'</svg>';return icon;}
function coArt(name){const img=ce('img','co-art');img.src='/img/company/'+name+'.svg';img.alt='';return img;}
function coTitle(text,art){const title=ce('h3','co-title');title.append(coArt(art),text);return title;}
function coNote(...content){const note=ce('p','co-note'),text=ce('span');text.append(...content);note.append(coIcon('info'),text);return note;}
// A spark that runs around the edge of a lit card. Only the start card has one.
function coSpark(card){
  const ring=ce('span','co-ring'),glow=ce('span','co-glow');
  [ring,glow].forEach(part=>part.setAttribute('aria-hidden','true'));
  ring.append(ce('i'));card.prepend(ring,glow);return card;
}
// Every trait of the game: name, badge (good, cond = depends on something, mixed, bad) and effect.
// Its picture is the symbol with the same code in /img/company/worker-icons.svg.
const CO_TRAITS={
  handy:['Handy','cond','+40% output with a tool'],
  improviser:['Improviser','cond','+25% output without a tool'],
  nationalist:['Nationalist','cond','+10 happiness when half or more coworkers share their nationality'],
  xenophobe:['Xenophobe','bad','−2 production and −5 happiness with a foreign coworker'],
  cosmopolitan:['Cosmopolitan','cond','+2 production for each foreign nationality in the team, up to +4'],
  loner:['Loner','cond','+100% output and +5 happiness when working alone'],
  sociable:['Sociable','cond','+25% output for each coworker, up to +50%. −10 happiness when alone'],
  comic:['Comic','mixed','Coworkers get +10 happiness, −1 production for themselves'],
  mentor:['Mentor','mixed','+2 production for every weaker coworker, −1 for themselves'],
  foreman:['Foreman','mixed','Coworkers get +9 happiness'],
  rival:['Rival','cond','+3 production when a coworker makes more, −1 when nobody does'],
  primaDonna:['Prima donna','cond','+20% output when paid the most, −10 happiness otherwise'],
  bully:['Bully','bad','+2 production with coworkers, who lose 10 happiness'],
  envious:['Envious','bad','−5 happiness for each better paid coworker, down to −10'],
  oldFriends:['Old friends','cond','+15% output next to a certain coworker'],
  nemesis:['Nemesis','bad','−15% output next to a certain coworker'],
  sweethearts:['Sweethearts','cond','+20% output next to a certain coworker'],
  girlPower:['Girl power','cond','+15% output for each female coworker, up to +30%'],
  bandOfBrothers:['Band of brothers','cond','+15% output for each male coworker, up to +30%'],
  manHater:['Man hater','bad','−15% output for each male coworker, down to −30%'],
  misogynist:['Misogynist','bad','−15% output for each female coworker, down to −30%'],
  specialist:['Specialist','cond','+3 production and +5 happiness on one product'],
  craftsman:['Craftsman','cond','+3 production on products, −1 on raw goods'],
  laborer:['Laborer','cond','+3 production on raw goods, −1 on products'],
  quickStudy:['Quick study','good','Gains experience twice as fast'],
  stockpiler:['Stockpiler','good','Keeps their happiness when the storage is full'],
  talksToMachines:['Talks to machines','good','The engine makes twice as much when they work alone'],
  claustrophobe:['Claustrophobe','bad','−20% output at storage level 1 or 2'],
  earlyBloomer:['Early bloomer','good','+6 production until age 30, then −2 every 10 years'],
  veteran:['Veteran','good','+20% output after 30 days in one factory. A move starts it over'],
  creatureOfHabit:['Creature of habit','bad','−30% output for 3 days after a move'],
  diamondInTheRough:['Diamond in the rough','good','+1 to one stat every 10 days in one factory, up to +4'],
  burnout:['Burnout','bad','−1 to every stat for each 20 days in one factory, down to −3'],
  lateBloomer:['Late bloomer','good','+2 production for every 10 years past 40, up to +6'],
  wornOut:['Worn out','bad','−2 production for every 10 years past 50, down to −6'],
  patriot:['Patriot','cond','+2 production and +10 happiness in their homeland'],
  homesick:['Homesick','bad','−2 production and −10 happiness outside their country'],
  expat:['Expat','cond','+2 production abroad'],
  taxShy:['Tax shy','bad','−1% output for each 1% of income tax, down to −30%'],
  statist:['Statist','cond','+6 happiness when income tax is 20% or more'],
  greedy:['Greedy','bad','Asks for 20% more pay'],
  modest:['Modest','good','Asks for 15% less pay'],
  climber:['Climber','bad','Asks for 2% more pay every week'],
  loyal:['Loyal','mixed','Loses half as much happiness'],
  flightRisk:['Flight risk','bad','May quit below 50 happiness instead of 30'],
  anchor:['Anchor','mixed','Never quits, but −50% output at low happiness'],
  gambler:['Gambler','mixed','+3 luck, −15% output'],
  scavenger:['Scavenger','mixed','Twice the chance of toolboxes, −25% output'],
  salvager:['Salvager','good','Finds toolboxes even when the storage is full'],
  luckyCharm:['Lucky charm','good','Coworkers get +3 luck'],
  jinx:['Jinx','bad','Coworkers get −2 luck'],
  recruiter:['Recruiter','good','One more candidate search a day'],
  trainer:['Trainer','good','Two more trainings a day for coworkers']
};
function coTraitName(code){return CO_TRAITS[code]?.[0]||String(code).replace(/([A-Z])/g,' $1').replace(/^./,c=>c.toUpperCase()).trim();}

function renderCompanyStart(openToken=false){
  const saved=coSavedEntry();
  moduleContent.replaceChildren();
  const gate=ce('section','build-lookup-gate co-gate co-card'),copy=ce('div','build-gate-copy'),scene=ce('img','co-scene');
  scene.src='/img/company-scene.svg';scene.alt='';scene.width=520;scene.height=260;
  copy.append(scene,ce('h2','','Your factories, one page'),ce('p','','See what every factory and worker earns, and what to change to earn more.'));
  const form=ce('form','build-lookup-form'),label=ce('label');label.append(coIcon('worker'),'WARERA USERNAME');label.htmlFor='co-username';
  const row=ce('div','build-lookup-row'),input=ce('input');
  input.id='co-username';input.placeholder='Enter your in-game username';input.required=true;input.minLength=2;input.value=saved.username||'';
  row.append(input);
  const tokens=tokenBox({title:'Add your API token to see workers',player:()=>({id:picked?.id,username:input.value.trim()}),onInput:()=>remember(),
    onLinked:owner=>{if(owner){picked={id:owner.id,label:owner.username};input.value=owner.username;}remember();}});
  const button=ce('button','co-submit','LOAD FACTORIES ↗');button.type='submit';
  const results=ce('div','build-player-results');
  form.append(label,row,tokens.node,button,results);

  // Picking a name only fills it in, so there is still time to add the token.
  let picked=saved.id?{id:saved.id,label:saved.username}:null;
  const remember=()=>coSaveEntry({username:input.value.trim(),id:picked&&picked.label===input.value.trim()?picked.id:null,token:tokens.typed,linked:tokens.linked});
  tokens.fill(saved.id);if(saved.token)tokens.draft(saved.token,saved.linked===true);
  tokens.node.open=openToken||Boolean(tokens.token);
  attachAutocomplete(input,{source:suggestPlayers,delay:120,empty:'No player name starts with these letters.',pick:player=>{picked=player;tokens.fill(player.id);remember();(tokens.node.open?tokens.input:button).focus();}});
  input.addEventListener('input',()=>{remember();});
  const load=player=>{picked={id:player.id,label:player.label||player.username};input.value=picked.label;tokens.fill(player.id);remember();loadCompanies(player.id,tokens.token);};
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    const query=input.value.trim(),view=viewId;if(query.length<2)return;
    if(picked&&picked.label===query){load(picked);return;}
    button.disabled=true;results.replaceChildren();
    try{
      const response=await fetch('/api/player-search?q='+encodeURIComponent(query),{headers:{Accept:'application/json'}});
      const data=await response.json();if(view!==viewId)return;if(!response.ok)throw new Error(data.error||'Player search failed.');
      const matches=Array.isArray(data.results)?data.results:[],exact=matches.find(p=>(p.username||'').toLowerCase()===query.toLowerCase());
      if(exact){load(exact);return;}
      results.append(ce('p','build-lookup-message',matches.length?'Choose your account.':'No matching player found. Check the username and try again.'));
      matches.forEach(player=>{const pick=coButton('build-player-pick','',()=>load(player));const who=ce('div');who.append(ce('strong','',player.username||'Player'),WarEraAssets.playerRank(player.level,player.militaryRank,{mini:true}));pick.append(who);results.append(pick);});
    }catch(error){if(view===viewId)showToast(error.message||'Player search failed.');}
    finally{button.disabled=false;}
  });
  gate.append(copy,form);moduleContent.append(coSpark(gate));
}

async function loadCompanies(id,token){
  const view=++viewId;
  moduleContent.replaceChildren(ce('div','empty-state','Loading factories…'));
  try{
    const headers={Accept:'application/json'};if(token)headers['x-warera-token']=token;
    const response=await fetch('/api/player-profile?view=factories&id='+encodeURIComponent(id)+(token?'&t=1':''),{headers});
    const data=await response.json();if(view!==viewId)return;if(!response.ok)throw new Error(data.error||'Could not load the factories.');
    savePlayer({id,username:data.player.username});
    if(data.workers==='ok')saveToken(id,token);
    else if(data.workers!=='unavailable'&&savedToken(id)===token)saveToken(id,'');   // a saved token the game no longer takes
    if(data.workers==='ok'||!token)coClearEntry();   // a token that did not work stays in the form
    renderCompanies(data);
  }catch(error){if(view!==viewId)return;showToast(error.message||'Could not load the factories.');renderCompanyStart();}
}

function renderCompanies(data){
  const {player,products}=data,hasWorkers=data.workers==='ok';
  // A factory whose product has no price history cannot be counted; it is listed by name.
  const factories=data.factories.filter(f=>products[f.itemCode]),unpriced=data.factories.filter(f=>!products[f.itemCode]);
  const active=factories.filter(f=>!f.paused),today=new Map(factories.map(f=>[f.id,coToday(f,products)]));
  const sum=key=>[...today.values()].reduce((total,t)=>total+t[key],0);
  const options={switches:true,moves:hasWorkers,changes:true,changeCost:data.changeCost};
  moduleContent.replaceChildren();

  const head=ce('div','co-head'),identity=ce('div','build-profile-identity'),who=ce('div');
  who.append(ce('strong','',player.username),WarEraAssets.playerRank(player.level,player.militaryRank,{bonus:player.rankBonusPercent}),ce('span','',active.length+' of '+data.factories.length+' factories running'));
  identity.append(avatarImg(player.avatarUrl,'build-avatar'),who);
  head.append(identity,coButton('build-change-player','CHANGE PLAYER',()=>renderCompanyStart()));
  const top=ce('section','co-panel co-top co-card');top.append(head);moduleContent.append(top);
  if(!factories.length){top.append(ce('div','empty-state',data.factories.length?'There are no prices for these factories right now. Try again later.':'This player has no factories.'));return;}

  const hero=ce('section','co-hero co-card'),left=ce('div','co-hero-total'),days=factories.map(f=>coLastDays(f,today.get(f.id),products));
  const totals=products[factories[0].itemCode].days.map((_,i)=>days.reduce((total,list)=>total+list[i],0)),move=totals.at(-1)-totals.at(-2);
  const big=ce('strong','co-count'+(sum('profit')<0?' is-loss':''),coNumber(sum('profit')));
  const label=coTitle(hasWorkers?'Profit per day':'Engine profit per day','profit');
  left.append(label,big);
  const chip=ce('span','co-move '+(move<0?'is-down':'is-up'),(move<0?'▼ ':'▲ ')+coNumber(Math.abs(move))+' vs the day before');
  chip.title='From market prices only';
  left.append(chip,coTrend(totals,'All factories'),ce('p','co-chart-note','Last 7 days, at each day’s prices with today’s workers.'));
  hero.append(left,coProfitChart(factories,today));
  top.append(hero);

  const strip=ce('div','co-totals');
  const tile=(art,label,value,cls)=>{const n=ce('div','co-total co-card '+(cls||'')),text=ce('div'),strong=ce('strong','co-count',value);text.append(ce('span','',label),strong);n.append(coArt(art),text);strip.append(n);return strong;};
  const after=tile('coins','With the suggestions','','is-after');
  tile('gem','Value made per day',coNumber(sum('earns')));
  tile('gear','Wages per day',hasWorkers?coNumber(sum('wages')):'—');
  top.append(strip);

  const work=ce('div','co-work'),main=ce('section','co-panel co-main co-card'),aside=ce('aside','co-panel co-plan co-card'),plans=ce('div','co-plan-body');
  aside.append(plans);
  work.append(main,aside);moduleContent.append(work);
  const grid=ce('div','co-factories'),pack=coPack(grid);
  if(hasWorkers){const saved=coSaveHistory(player.id,today);factories.forEach(f=>f.workers.forEach(w=>{w.days=saved[w.id];}));}
  main.append(coTitle('Factories','factory'),grid);
  if(factories.some(f=>f.paused))main.append(coNote('Paused factories make nothing while you own more than your Companies skill allows.'));

  const team=ce('section','co-panel co-team co-card'),upgrades=ce('section','co-panel co-products co-upgrades co-card');
  // What 1 energy earns as the player's own work, so a training or a hire has to beat it.
  const energyValue=(player.production||0)/CO_ACTION_ENERGY*Math.max(0,...active.map(f=>products[f.itemCode].avg));
  function draw(){
    const plan={...coOptimize(factories,products,options),replace:new Map()};
    if(hasWorkers)coReplacements(plan.state,products,energyValue).forEach(r=>plan.replace.set(r.worker.id,r));
    after.textContent=coNumber(sum('profit')+plan.gain);
    grid.replaceChildren(...[...factories].sort((a,b)=>a.paused-b.paused).map(f=>coFactoryCard(f,today.get(f.id),products,hasWorkers,plan)));pack();
    coDrawPlan(plans,plan,products,options,data,draw);
    if(hasWorkers)coDrawTeam(team,plan,products,energyValue);
    coDrawUpgrades(upgrades,plan.state,products,data,sum('profit')+plan.gain);
  }
  if(hasWorkers&&factories.some(f=>f.workers.length))moduleContent.append(team);
  draw();
  moduleContent.append(upgrades);
  const best=coProductTable(products,factories);moduleContent.append(best);
  best.append(coNote('Profit uses the average price of the last 7 days, after ingredients, wages and managers. Your own work is not counted. Workers only move between factories in the same region.'));
  if(unpriced.length)best.append(coNote('Not counted, because their product has no price history: '+unpriced.map(f=>f.name||'Factory').join(', ')+'.'));
}

function coDayName(index,count){
  const day=new Date();day.setUTCDate(day.getUTCDate()-(count-index));
  return day.toLocaleDateString('en-GB',{day:'numeric',month:'short',timeZone:'UTC'});
}
// A line that is green where it rises and red where it falls. Every value is also in the label.
function coTrend(values,label){
  const NS='http://www.w3.org/2000/svg',box=ce('div','co-trend'),svg=document.createElementNS(NS,'svg'),last=values.length-1;
  const low=Math.min(...values),span=Math.max(...values)-low||1,x=i=>i/last*100,y=v=>88-(v-low)/span*76;
  svg.setAttribute('viewBox','0 0 100 100');svg.setAttribute('preserveAspectRatio','none');svg.setAttribute('aria-hidden','true');
  const color=i=>values[i]<values[i-1]?'is-down':'is-up';
  for(let i=1;i<=last;i++){
    const area=document.createElementNS(NS,'path'),line=document.createElementNS(NS,'path');
    area.setAttribute('d','M'+x(i-1)+' 100L'+x(i-1)+' '+y(values[i-1])+'L'+x(i)+' '+y(values[i])+'L'+x(i)+' 100Z');area.setAttribute('class','co-trend-area '+color(i));
    line.setAttribute('d','M'+x(i-1)+' '+y(values[i-1])+'L'+x(i)+' '+y(values[i]));line.setAttribute('class','co-trend-line '+color(i));
    svg.append(area,line);
  }
  const dot=ce('i','co-trend-dot'),tip=ce('span','co-tip');tip.hidden=true;
  const place=i=>{dot.style.left=x(i)+'%';dot.style.top=y(values[i])+'%';dot.className='co-trend-dot '+color(Math.max(1,i));};
  const show=i=>{place(i);tip.hidden=false;tip.replaceChildren(ce('b','',coSigned(values[i])),' '+coDayName(i,values.length));tip.style.left=Math.min(82,Math.max(18,x(i)))+'%';};
  place(last);
  box.tabIndex=0;box.setAttribute('role','img');box.setAttribute('aria-label',label+', profit per day: '+values.map((v,i)=>coDayName(i,values.length)+' '+coNumber(v)).join(', '));
  let at=last;
  box.addEventListener('pointermove',event=>{const r=box.getBoundingClientRect();at=Math.max(0,Math.min(last,Math.round((event.clientX-r.left)/r.width*last)));show(at);});
  box.addEventListener('focus',()=>show(at));
  box.addEventListener('keydown',event=>{const step={ArrowLeft:-1,ArrowRight:1}[event.key];if(step){event.preventDefault();at=Math.max(0,Math.min(last,at+step));show(at);}});
  ['pointerleave','blur'].forEach(name=>box.addEventListener(name,()=>{tip.hidden=true;at=last;place(last);}));
  box.append(svg,dot,tip);return box;
}
// One column for each factory: green above the line for a profit, red below it for a loss.
function coProfitChart(factories,today){
  const box=ce('div','co-chart'),head=ce('div','co-chart-head'),legend=ce('div','co-legend'),plot=ce('div','co-columns');
  const profit=f=>today.get(f.id).profit,running=factories.filter(f=>!f.paused).sort((a,b)=>profit(b)-profit(a)),paused=factories.filter(f=>f.paused);
  const high=Math.max(0,...running.map(profit)),low=Math.min(0,...running.map(profit)),span=high-low||1;
  legend.append(ce('span','is-up','Making money'),ce('span','is-down','Losing money'));
  head.append(coTitle('Profit by factory','factory'),legend);
  plot.style.setProperty('--zero',high/span*100+'%');
  [...running,...paused].forEach((f,i)=>{
    const value=profit(f),t=today.get(f.id),loss=value<0,column=coButton('co-column'+(f.paused?' is-paused':loss?' is-down':' is-up'),'',()=>{
      const card=document.getElementById('co-factory-'+f.id);if(!card)return;
      card.scrollIntoView({behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'center'});
      card.classList.remove('is-found');void card.offsetWidth;card.classList.add('is-found');
    });
    const area=ce('span','co-column-area'),bar=ce('i'),number=ce('b','',f.paused?'Paused':coSigned(value));
    const size=Math.abs(value)/span*100;
    area.style.setProperty('--i',i);bar.style.height=size+'%';
    if(loss){bar.style.top=high/span*100+'%';number.style.top='calc('+(high/span*100+size)+'% + 4px)';}
    else{bar.style.bottom=-low/span*100+'%';number.style.bottom='calc('+(-low/span*100+size)+'% + 4px)';}
    area.append(bar,number);
    const name=ce('span','co-column-name');name.append(coItemIcon(f.itemCode),ce('span','',f.name||'Factory'));
    column.append(area,name);
    if(!f.paused){const tip=ce('span','co-tip');tip.append(ce('b','',coSigned(value)),' per day',ce('br'),'Earns '+coNumber(t.earns)+' · Wages '+coNumber(t.wages));column.append(tip);}
    plot.append(column);
  });
  box.append(head,plot);return box;
}

function coFactoryCard(factory,today,products,hasWorkers,{steps,state,replace}){
  const card=ce('article','co-factory'+(factory.paused?' is-paused':today.profit<0?' co-card is-down':' co-card is-up')),head=ce('header'),name=ce('div','co-factory-name');
  name.append(ce('strong','',factory.name||'Factory'),ce('span','',products[factory.itemCode].name));
  const profit=ce('div','co-factory-profit');
  if(factory.paused)profit.append(ce('b','co-paused','Paused'));
  else profit.append(ce('b',today.profit<0?'is-loss':'',coSigned(today.profit)),ce('span','','per day'));
  card.id='co-factory-'+factory.id;
  head.append(coItemIcon(factory.itemCode),name,profit);card.append(head);
  if(factory.paused)return card;
  const levels=ce('div','co-levels'),level=(icon,label,value)=>{const n=ce('span','',String(value));n.title=label+' level '+value;n.prepend(coIcon(icon),ce('span','co-sr',label+' level '));levels.append(n);};
  level('engine','Engine',factory.engineLevel);level('storage','Storage',factory.storageLevel);level('worker','Break room',factory.breakRoomLevel);
  levels.append(ce('b','','Engine '+coSigned(today.engine.earns)+(today.manager?' · Manager '+coSigned(-today.manager):'')));
  card.append(coTrend(coLastDays(factory,today,products),factory.name||'Factory'),levels);
  if(factory.full)card.append(ce('p','co-factory-note is-loss','Storage is full, so nothing is made until you empty it.'));
  const list=ce('div','co-workers');
  today.workers.forEach(result=>{const {worker,profit:gain}=result;list.append(coWorkerRow(result,coAdvice(worker,gain,steps.find(s=>[s.worker,s.other,...(s.carried||[])].some(w=>w?.id===worker.id)),state,products,replace),products,factory,state));});
  if(hasWorkers)for(let i=factory.workers.length;i<factory.slots;i++)list.append(ce('p','co-slot','Empty worker slot'));
  if(list.childElementCount)card.append(list);
  if(!hasWorkers)card.append(ce('p','co-factory-note','Workers are hidden without your API token.'));
  return card;
}
// Lets every card start right under the one above it, instead of under the tallest of its row.
function coPack(grid){
  const fit=()=>[...grid.children].forEach(card=>{card.style.gridRowEnd='span '+Math.ceil(card.offsetHeight+12);});
  const watch=new ResizeObserver(fit);
  return ()=>{watch.disconnect();[...grid.children].forEach(card=>watch.observe(card));fit();};
}

/* The game gives no past output for a worker, so each visit saves today's in this browser. */
const CO_HISTORY_KEY='sheikhdom.workerdays.';
const CO_HISTORY_DAYS=30;
function coDayKey(back=0){return new Date(Date.now()-back*86400000).toISOString().slice(0,10);}
function coHistory(playerId){try{return JSON.parse(localStorage.getItem(CO_HISTORY_KEY+playerId))||{};}catch{return {};}}
function coSaveHistory(playerId,today){
  const old=coHistory(playerId),oldest=coDayKey(CO_HISTORY_DAYS-1),next={};
  today.forEach(t=>t.workers.forEach(({worker,points})=>{
    next[worker.id]={...Object.fromEntries(Object.entries(old[worker.id]||{}).filter(([day])=>day>=oldest)),[coDayKey()]:Math.round(points)};
  }));
  try{localStorage.setItem(CO_HISTORY_KEY+playerId,JSON.stringify(next));}catch{/* private mode: only today is shown */}
  return next;
}

function coGlyph(id){const icon=ce('span','co-glyph');icon.setAttribute('aria-hidden','true');icon.innerHTML='<svg viewBox="0 0 24 24"><use href="/img/company/worker-icons.svg#'+id+'"/></svg>';return icon;}
// A small number with its picture; `label` is what the number means.
function coStat(cls,glyph,label,text){const stat=ce('span',cls);stat.title=label;stat.append(coGlyph(glyph),ce('span','co-sr',label+' '),text);return stat;}

function coWho(worker){
  const who=ce('span','co-who');
  if(worker.country)who.append(cflagNode(worker.country));
  who.append(ce('strong','',worker.name));
  if(worker.age!==null)who.append(coStat('co-age',worker.male?'gender-male':'gender-female',(worker.male?'Male':'Female')+', age',String(worker.age)));
  return who;
}
function coStats(worker){
  const stats=ce('span','co-stats');
  if(worker.happiness!==null){
    const mood=worker.happiness>=50?'happy':worker.happiness>=30?'neutral':'sad';
    const value=Math.round(worker.happiness),happy=coStat('co-stat co-mood is-'+mood,'emoticon-'+mood,'Happiness',ce('b','',String(value))),track=ce('u'),bar=ce('i');
    bar.style.width=Math.min(100,Math.max(0,value))+'%';track.append(bar);happy.append(track);stats.append(happy);
  }
  stats.append(coStat('co-stat','pickaxe','Production',coNumber(worker.stat,0)));
  if(worker.luck!==null)stats.append(coStat('co-stat is-luck','clover','Luck',coNumber(worker.luck,0)));
  return stats;
}
function coRetires(worker){
  if(worker.retireInDays===null||worker.retireInDays>7)return '';
  const days=Math.ceil(worker.retireInDays);return days<1?'Retires today':'Retires in '+days+(days===1?' day':' days');
}
// One worker in a factory card. A press opens everything else about them.
function coWorkerRow(result,advice,products,factory,state){
  const {worker,profit:gain}=result,row=coButton('co-worker'+(gain<0?' is-down':''),'',()=>coWorkerCard(result,advice,products,factory,state));
  const who=coWho(worker),stats=coStats(worker),warning=worker.mayQuit?'May quit':coRetires(worker);
  row.setAttribute('aria-haspopup','dialog');
  if(warning){const mark=ce('span','co-alert','!');mark.title=warning;mark.append(ce('span','co-sr',warning));who.append(mark);}
  stats.append(ce('b','co-pill is-'+advice.type,advice.label.replace(/ days?$/,'d')));
  row.append(who,stats);return row;
}

function coWorkerCard({worker,points,earns,wage,profit:gain},advice,products,factory,state){
  const box=ce('dialog','co-dialog'),head=ce('header'),name=coWho(worker),body=ce('div','co-dialog-body');
  const close=coButton('co-close','×',()=>box.close());close.setAttribute('aria-label','Close');
  head.append(name,close);
  const numbers=ce('div','co-dialog-numbers'),tile=(label,value,cls)=>{const n=ce('div',cls||'');n.append(ce('b','',value),ce('span','',label));numbers.append(n);};
  tile('Profit per day',coSigned(gain),gain<0?'is-loss':'is-gain');tile('Output bonus',coSigned(worker.bonus,0)+'%');tile('Earns',coNumber(earns));tile('Wage',coNumber(wage));
  const flags=ce('div','co-flags');
  flags.append(ce('b','co-pill is-'+advice.type,advice.label));if(advice.text)flags.append(ce('span','',advice.text));
  if(worker.mayQuit)flags.append(ce('span','co-flag is-bad','May quit'));
  if(coRetires(worker))flags.append(ce('span','co-flag is-warn',coRetires(worker)));
  if(worker.trainingsLeft>0)flags.append(ce('span','co-flag',worker.trainingsLeft+(worker.trainingsLeft===1?' training left':' trainings left')));
  const where=ce('div','co-dialog-where');where.append(ce('span','',(factory.name||'Factory')+' · '+products[factory.itemCode].name),coStats(worker));
  body.append(where,numbers,flags);

  const traits=ce('ul','co-traits');
  worker.traits.forEach(trait=>{
    const known=Object.hasOwn(CO_TRAITS,trait.code)?CO_TRAITS[trait.code]:null,li=ce('li'),badge=ce('span','co-trait is-'+(known?known[1]:'plain')),text=ce('div');
    badge.append(known?coGlyph(trait.code):'?');
    text.append(ce('b','',coTraitName(trait.code)));
    if(known)text.append(ce('span','',trait.code==='specialist'&&products[trait.arg]?known[2].replace('one product',products[trait.arg].name):known[2]));
    li.append(badge,text);traits.append(li);
  });
  const tool=ce('li'),toolText=ce('div'),picture=worker.tool&&window.WarEraAssets?.itemIcon(worker.tool.code,{title:false,alt:'',className:'co-tool'});
  if(picture){
    if(worker.tool.left!==null)picture.style.setProperty('--left',worker.tool.left);
    toolText.append(ce('b','','Tool'),ce('span','',[worker.tool.bonus===null?'':'+'+coNumber(worker.tool.bonus,0)+'% output',worker.tool.left===null?'':Math.round(worker.tool.left*100)+'% left'].filter(Boolean).join(', ')));
    tool.append(picture,toolText);traits.append(tool);
  }else if(!worker.tool){toolText.append(ce('b','','No tool'));tool.append(ce('span','co-trait is-plain','–'),toolText);traits.append(tool);}
  body.append(traits);
  const place=state.find(f=>f.workers.some(w=>w.id===worker.id));
  if(worker.trainingsLeft>0&&place&&coRuns(place))body.append(coTrainingBox(place,place.workers.find(w=>w.id===worker.id),products));
  body.append(coOutputChart(worker,points));
  box.append(head,body);document.body.append(box);
  box.addEventListener('click',event=>{if(event.target===box)box.close();});
  box.addEventListener('close',()=>box.remove());
  // The page's own back button must not leave the card open over another page.
  window.addEventListener('popstate',()=>box.close(),{once:true});
  box.showModal();
}

function coTrainingBox(factory,worker,products){
  const box=ce('section','co-training'),{stat,gain,cards}=coTrainingCards(factory,worker,products);
  box.append(ce('h4','','Training cards'));
  if(!cards.length){box.append(ce('p','co-factory-note','No training pays off for this worker.'));return box;}
  if(gain>.005)box.append(ce('p','',stat+' first: '+coSigned(gain,2)+' per day for each point.'));
  const list=ce('dl');
  cards.forEach(({rarity,names})=>{const value=ce('dd');names.forEach((name,i)=>value.append(...(i?[' › ']:[]),ce('span','',name)));list.append(ce('dt','is-'+rarity.toLowerCase(),rarity),value);});
  box.append(list,ce('p','co-factory-note','Best card first. Cards that change a trait are not ranked: it depends on the trait.'));
  return box;
}

// Points a day over the last week or month, from the days saved in this browser.
function coOutputChart(worker,points){
  const box=ce('section','co-output'),head=ce('div','co-output-head'),switcher=ce('div','co-range'),plot=ce('div','co-days'),note=ce('p','co-factory-note');
  const saved={...worker.days,[coDayKey()]:Math.round(points)};
  const draw=count=>{
    const days=Array.from({length:count},(_,i)=>coDayKey(count-1-i)),values=days.map(day=>saved[day]??null),known=values.filter(v=>v!==null),top=Math.max(...known,1);
    switcher.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(Number(b.value)===count)));
    plot.className='co-days is-'+count;
    plot.replaceChildren(...days.map((day,i)=>{
      const value=values[i],col=ce('span',value===null?'is-empty':''),bar=ce('i'),label=new Date(day).toLocaleDateString('en-GB',{day:'numeric',month:'short',timeZone:'UTC'});
      col.title=label+': '+(value===null?'not saved':value+' points');
      bar.style.height=value===null?'3px':Math.max(3,value/top*100)+'%';col.append(bar);
      if(count===7){if(value!==null)bar.append(ce('b','',String(value)));col.append(ce('small','',i===count-1?'Today':label));}
      else if(i%7===1||i===count-1)col.append(ce('small','',i===count-1?'Today':label));
      return col;
    }));
    plot.setAttribute('role','img');plot.setAttribute('aria-label','Points a day: '+days.map((day,i)=>day+' '+(values[i]??'not saved')).join(', '));
    note.textContent='Average '+coNumber(known.reduce((a,b)=>a+b,0)/known.length,0)+' points a day. '+(known.length<count?known.length+' of '+count+' days saved: one for each day you open this page.':'');
  };
  [[7,'Week'],[30,'Month']].forEach(([count,label])=>{const b=coButton('',label,()=>draw(count));b.value=count;switcher.append(b);});
  head.append(ce('h4','','Output per day'),switcher);box.append(head,plot,note);draw(7);return box;
}

// The advice under every worker: a short label, and the reason where one helps.
function coAdvice(worker,gain,step,state,products,replace){
  if(step)return {type:'move',label:'Move',text:'→ '+(step.type==='switch'?step.on:step.worker.id===worker.id?step.to:step.from).name};
  const factory=state.find(f=>f.workers.some(w=>w.id===worker.id)),verdict=factory&&(gain<0||factory.full)?coVerdict(factory,factory.workers.find(w=>w.id===worker.id),products):null;
  if(verdict?.type!=='full'&&replace?.has(worker.id))return {type:'fire',label:'Replace',text:'A new worker would earn about '+coNumber(replace.get(worker.id).gain)+' more per day'};
  if(verdict)return {type:verdict.type,...{
    wait:{label:'Wait '+verdict.days+(verdict.days===1?' day':' days'),text:'Then they cover their wage'},
    mood:{label:'Wait',text:'Raise their happiness first'},
    team:{label:'Wait',text:'Costs more than they make, but may help the team'},
    full:{label:'Wait',text:'Empty the storage first'},
    fire:{label:'Let go',text:'Never covers the wage'}
  }[verdict.type]};
  return {type:'keep',label:'Keep',text:coStays(worker)?'Do not move: '+coTraitName(worker.traits.find(t=>CO_STAY_TRAITS.test(t.code)).code)+' starts over':''};
}

// Team traits that do more in the new teams than before the step.
function coBetterTraits(step){
  const before=[step.from,step.to],after=Object.values(step.next),found=new Set();
  const score=(teams,worker,trait)=>{
    const factory=teams.find(f=>f.workers.some(w=>w.id===worker.id));if(factory.paused)return 0;
    const coworkers=coCoworkers(factory,worker),total=e=>(e.stat||0)*5+(e.bonus||0)+(e.happy||0);
    return total(coTraitEffect(trait,worker,coworkers,factory))+coworkers.reduce((sum,w)=>sum+total(coTraitGift(trait,worker,w)),0);
  };
  before.forEach(f=>f.workers.forEach(w=>w.traits.forEach(t=>{if(!['loner','sociable','specialist'].includes(t.code)&&score(after,w,t)>score(before,w,t))found.add(coTraitName(t.code));})));
  return [...found];
}
function coReasons(step,products,hasWorkers){
  const name=code=>products[code].name,out=[];
  if(step.type==='switch'){
    out.push('Only so many factories can run at once, and '+step.on.name+' earns more than '+step.off.name+'.');
    if(!hasWorkers)out.push('Only the engines are counted. Add your API token to count the workers too.');
    else if(step.carried.length)out.push('Move these workers to it too: '+step.carried.map(w=>w.name).join(', ')+'.');
    else if(step.off.workers.length)out.push('Workers make nothing in a paused factory. Already counted.');
    return out;
  }
  if(step.type==='change'){
    const from=step.factory.itemCode,better=coBetterDays(from,step.to,products),pct=(products[step.to].avg/products[from].avg-1)*100;
    out.push(name(step.to)+' earned '+coNumber(pct)+'% more than '+name(from)+' this week, and was ahead on '+better+' of 7 days.');
    if(step.factory.workers.some(w=>coExperience(w,from)>coExperience(w,step.to)))out.push('Workers lose their '+name(from)+' experience and earn it back by 1% a day. Already counted.');
    return out;
  }
  const losing=[];
  const explain=(worker,from,to,coworkers)=>{
    const has=code=>worker.traits.some(t=>t.code===code);
    if(has('loner')&&!coworkers&&from.workers.length>1)out.push(worker.name+' is a loner and doubles output when alone.');
    if(has('sociable')&&coworkers>from.workers.length-1)out.push(worker.name+' is sociable and makes more with coworkers.');
    if(coTraitStat(worker,to.itemCode,products)>coTraitStat(worker,from.itemCode,products))out.push(worker.name+' is better at '+name(to.itemCode)+'.');
    if(from.itemCode!==to.itemCode&&coExperience(worker,from.itemCode)>coExperience(worker,to.itemCode))losing.push(worker.name);
  };
  if(step.from.paused!==step.to.paused)out.push((step.from.paused?step.worker:step.other).name+' makes nothing in a paused factory.');
  explain(step.worker,step.from,step.to,step.to.workers.length-(step.other?1:0));
  if(step.other)explain(step.other,step.to,step.from,step.from.workers.length-1);
  const stays=step.from.workers.find(w=>w!==step.worker&&w.traits.some(t=>t.code==='loner'));
  if(!step.other&&stays&&step.from.workers.length===2)out.push(stays.name+' is a loner and doubles output when left alone.');
  // Someone already in the new factory may gain from one more coworker.
  if(!step.other)step.to.workers.filter(w=>w.traits.some(t=>t.code==='sociable')&&step.to.workers.length<3).forEach(w=>out.push(w.name+' there is sociable and makes more with another coworker.'));
  const better=coBetterTraits(step);
  if(better.length)out.push('These traits do more in the new teams: '+better.join(', ')+'.');
  if(!out.length)out.push(step.from.itemCode===step.to.itemCode?'The stronger worker makes more next to the better manager.':name(step.to.itemCode)+' earns more for each point than '+name(step.from.itemCode)+'.');
  if(losing.length)out.push(losing.join(' and ')+(losing.length>1?' lose their experience and earn':' loses experience and earns')+' it back by 1% a day. Already counted.');
  return out;
}

function coDrawPlan(aside,plan,products,options,data,redraw){
  const focused=document.activeElement?.id;
  aside.replaceChildren(coTitle('Suggestions','bulb'));
  const total=ce('p','co-plan-total');total.append(ce('b','',coSigned(plan.gain)),' per day if you do all of them');
  if(plan.steps.length)aside.append(total);
  const toggles=ce('div','co-toggles');
  [['switches','Switch factories'],['moves','Move workers'],['changes','Change products']].forEach(([key,text])=>{
    const label=ce('label'),box=ce('input');box.type='checkbox';box.id='co-'+key;box.checked=options[key];box.disabled=key==='moves'&&data.workers!=='ok';
    box.addEventListener('change',()=>{options[key]=box.checked;redraw();});label.append(box,text);toggles.append(label);
  });
  aside.append(toggles);
  const list=ce('ol','co-steps');
  plan.steps.forEach(step=>{
    const li=ce('li'),mark=coIcon(step.type==='switch'?'power':step.type),title=ce('strong'),route=ce('span','co-route');
    if(step.type==='change'){title.textContent='Make '+products[step.to].name+' in '+step.factory.name;route.textContent='Instead of '+products[step.factory.itemCode].name;}
    else if(step.type==='switch'){title.textContent='Turn on '+step.on.name;route.textContent='Turn off '+step.off.name+' first';}
    else if(step.type==='swap'){title.textContent='Swap '+step.worker.name+' and '+step.other.name;route.textContent=step.from.name+' ⇄ '+step.to.name;}
    else{title.textContent='Move '+step.worker.name+' to '+step.to.name;route.textContent='From '+step.from.name;}
    const text=ce('div','co-step-text');text.append(title,route);
    const gain=ce('div','co-step-gain');gain.append(ce('b','',coSigned(step.net/CO_DAYS)),ce('span','','per day'));
    li.append(mark,text,gain);coReasons(step,products,data.workers==='ok').forEach(reason=>li.append(ce('p','',reason)));
    if(step.cost)li.append(ce('p','co-cost','Costs about '+coNumber(step.cost)+' once, already taken off.'));
    list.append(li);
  });
  if(plan.steps.length)aside.append(list,coNote('Do them in this order. Each gain is the average of the next 30 days.'));
  else aside.append(ce('p','co-empty',!Object.keys(options).some(key=>options[key]===true)?'Turn on at least one kind of suggestion.':data.workers!=='ok'?'No change pays off for the engines alone.':'No change would earn at least '+CO_MIN_GAIN+' more in the next '+CO_DAYS+' days.'));
  if(options.moves&&data.workers==='ok'){
    const fixed=new Set(data.factories.flatMap(f=>coUnknownTraits(f.workers).map(t=>coTraitName(t.code))));
    if(fixed.size)aside.append(coNote('Teams with '+[...fixed].join(', ')+' stay together: the game did not send enough to count that trait.'));
  }
  if(data.workers!=='ok'){
    const box=ce('div','co-locked');
    box.append(ce('p','',TOKEN_PROBLEMS[data.workers]||'Add your API token to see workers and where to move them.'),coButton('build-secondary-button','ADD API TOKEN',()=>{renderCompanyStart(true);}));
    aside.append(box);
  }
  if(focused?.startsWith('co-'))document.getElementById(focused)?.focus();
}

// Four small cards: replace, next tool, training and managers. Three lines each at most.
function coDrawTeam(section,{state,replace},products,energyValue){
  const cards=ce('div','co-team-cards');
  const place=f=>f.name||'Factory';
  const card=(icon,title,rows,empty,...notes)=>{
    const box=ce('article','co-team-card'),list=ce('ul'),head=ce('h4');head.append(coIcon(icon),title);box.append(head);
    rows.slice(0,3).forEach(({name,text,gain})=>{const li=ce('li'),who=ce('div');who.append(ce('strong','',name),ce('span','',text));li.append(who);if(gain!==undefined)li.append(ce('b','',coSigned(gain)));list.append(li);});
    if(rows.length)box.append(list);else box.append(ce('p','co-empty',empty));
    notes.filter(Boolean).forEach(note=>box.append(ce('p','co-factory-note',note)));cards.append(box);
  };
  const row=r=>({name:r.worker.name,text:place(r.factory),gain:r.gain}),swaps=[...replace.values()].map(row);
  card('swap','Replace',swaps,'No worker is worth replacing.',swaps.length&&'With an average new worker, trained '+CO_FRESH_TRAININGS+' times. The energy is already taken off.');

  const empty=state.flatMap(f=>f.workers).filter(w=>coHas(w,'improviser')&&(!coHasTool(w)||(w.toolBonus||0)<25)).map(w=>w.name);
  card('build','Next tool',coToolPlan(state,products).map(row),'No worker needs a tool now.',empty.length&&'Better without a tool: '+empty.join(', ')+'.');

  const training=coTrainingPlan(state,products,energyValue),now=training.filter(r=>!r.worker.trainedToday);
  card('worker','Train first',now.map(r=>({...row(r),text:place(r.factory)+' · '+r.stat})),training.length?'Everyone worth training is done for today.':'No training pays off now.',now.length&&'Gain of one training. Press a worker above to see the best cards.');

  const managers=coManagerPlan(state,products),rows=managers.rows.map(({type,from,to,gain})=>({gain,
    name:type==='keep'?'Keep the manager':type==='fire'?'Let the manager go':type==='swap'?'Swap two managers':'Move the manager',
    text:type==='swap'?place(from)+' ⇄ '+place(to):to?'From '+place(from)+' to '+place(to):place(from)}));
  if(managers.free)rows.splice(2,0,{name:'Best place for a new one',text:place(managers.free.factory)});
  card('manager','Manager',rows,'A manager would not pay off now.',managers.free&&'Pay a new one up to '+coNumber(Math.floor(managers.free.pay*1000)/1000,3)+' an hour for each Management point.');
  section.replaceChildren(coTitle('Your team','factory'),cards,coNote('Counted per day, after the suggestions above. Luck is not counted.'));
}

// A factory named with a bare number would read as a row number.
function coFactoryName(name){return /^\d+$/.test(name)?'Factory '+name:name||'Factory';}
function coDrawUpgrades(section,state,products,data,income){
  section.replaceChildren(coTitle('Factory upgrades','gear'));
  if(!(data.steelPrice>0)){section.append(ce('p','co-empty','There is no steel price right now, so upgrades cannot be counted. Try again later.'));return;}
  const plan=coUpgrades(state,products,data,income),{limit,money}=data,count=(n,word)=>coNumber(n,0)+' '+word+(n===1?'':'s');
  const days=(cost,gain)=>cost>0?count(Math.ceil(cost/gain),'day'):'At once',cost=value=>value>0?coNumber(value,0):'Free';
  const table=ce('table'),thead=ce('thead'),headRow=ce('tr'),body=ce('tbody');
  ['Upgrade','Cost','Adds per day','Pays back in'].forEach(text=>{const th=ce('th','',text);th.scope='col';headRow.append(th);});
  thead.append(headRow);table.append(thead,body);

  const icons={engine:'engine',storage:'storage',breakRoom:'worker',build:'build',resume:'power'};
  const what=({type,from,next})=>{
    const raised=(name,key)=>name+' '+from[key]+' → '+next[key];
    const text=type==='engine'?[raised('Engine','engine')]:type==='breakRoom'?[raised('Break room','breakRoom')]:type==='storage'?[]
      :[type==='build'?'Build it':'Turn it back on','engine '+next.engine,from.crew&&count(from.crew,'worker')];
    if(next.storage>from.storage)text.push(raised(text.length?'storage':'Storage','storage'));
    return text.filter(Boolean).join(', ');
  };
  const row=(step,need)=>{
    const tr=ce('tr'),name=ce('th'),cell=ce('div','co-product-name'),label=ce('div'),kind=ce('small','co-kind'),title=ce('b','',coFactoryName(step.from.name)),price=ce('td','',cost(step.cost));name.scope='row';
    const product=products[step.next.itemCode].name;if(title.textContent!==product)title.append(ce('i','',product));
    kind.append(coIcon(icons[step.type]),what(step));label.append(title,kind);
    if(need)label.append(ce('small','co-needs',need));
    cell.append(coItemIcon(step.next.itemCode,''),label);name.append(cell);
    const buy=[step.concrete&&coNumber(step.concrete,0)+' concrete',step.steel&&coNumber(step.steel,0)+' steel'].filter(Boolean).join(', ');
    if(buy)price.append(ce('small','',buy));
    tr.append(name,price,ce('td','co-adds',coSigned(step.gain)),ce('td','co-avg',days(step.cost,step.gain)));return tr;
  };
  const slow=plan.slow.map(step=>Math.ceil(step.cost/step.gain)),mastery=2**limit.extra;
  const uses=step=>step.points?'Uses '+count(step.points,'skill point'):'';
  // [title, steps, what to know about them, how many show at first, a line for each]
  const groups=[
    ['Do now',plan.now,plan.now.length||plan.save.length?money===null?'':'You have '+count(Math.floor(money),'coin'):'Nothing pays back within '+CO_SLOW_DAYS+' days.',Infinity,uses],
    ['Save up for these',plan.save,'Paid by what your factories make',3,step=>[Number.isFinite(step.days)&&'In about '+count(step.days,'day'),uses(step)].filter(Boolean).join(', ')],
    ['Needs skill points',plan.points,'You have '+limit.freePoints+'. '+(data.player.level<50?'Each level gives 4.':mastery<16?'Mastery on Companies opens a place too, for '+count(mastery,'point')+'.':''),CO_NEXT_PLACES,step=>count(step.total-limit.spent,'skill point')+(step.points===step.total-limit.spent?' in Companies':' in all')],
    ['Slow to pay back',plan.slow,count(slow.length,'upgrade')+', '+(Math.min(...slow)<Math.max(...slow)?coNumber(Math.min(...slow),0)+' to ':'')+count(Math.max(...slow),'day')+(slow.length>1?' each':''),0,uses]
  ].filter(([title,steps])=>steps.length||(title==='Do now'&&!plan.save.length));
  const total=groups.reduce((sum,[,steps])=>sum+steps.length,0);let open=false;
  const draw=()=>{
    body.replaceChildren(...groups.flatMap(([title,steps,text,first,need])=>{
      const head=ce('tr','co-stage'),th=ce('th','',title);th.scope='colgroup';if(text)th.append(ce('small','',text));head.append(th);
      if(title==='Do now'&&steps.length>1){
        const price=steps.reduce((sum,step)=>sum+step.cost,0),gain=steps.reduce((sum,step)=>sum+step.gain,0);
        head.append(ce('td','',cost(price)),ce('td','co-adds',coSigned(gain)),ce('td','co-avg',days(price,gain)));
      }else th.colSpan=4;
      return [head,...(open?steps:steps.slice(0,first)).map((step,i)=>row(step,need(step,i)))];
    }));
    more.textContent=open?'SHOW FEWER':'SHOW ALL '+total+' UPGRADES →';
  };
  const more=coButton('build-secondary-button','',()=>{open=!open;draw();});more.hidden=groups.every(([,steps,,first])=>steps.length<=first);draw();
  section.append(ce('p','co-note','What you can do now comes first.'),table,more);
  section.append(coNote('Counted after the suggestions above, with steel at '+coNumber(data.steelPrice,2)+' and concrete at '+coNumber(data.concretePrice||0,2)+'.'));
  section.append(coNote(data.workers!=='ok'?'Break rooms need your API token, to see what your workers earn.':!plan.worker?'Break rooms are left out until your workers earn more than their wages.':'A bigger break room is counted with one more worker like your average one, '+coSigned(plan.worker.profit)+' per day. Buy it only for workers with a good trait.'));
  Object.entries({empty:'there is still an empty slot',losing:'someone there costs more than they make',alone:'the only worker there does better alone'}).forEach(([why,text])=>{
    if(plan[why].length)section.append(coNote('No bigger break room for '+plan[why].map(coFactoryName).join(', ')+': '+text+'.'));
  });
}

function coProductTable(products,factories){
  const section=ce('section','co-panel co-products co-card'),used=new Map();
  factories.filter(f=>!f.paused).forEach(f=>used.set(f.itemCode,(used.get(f.itemCode)||0)+1));
  const rows=Object.entries(products).sort((a,b)=>b[1].avg-a[1].avg);
  const table=ce('table'),thead=ce('thead'),headRow=ce('tr'),body=ce('tbody');
  ['Product','7-day average','Worst day','Today','This week'].forEach(text=>{const th=ce('th','',text);th.scope='col';headRow.append(th);});
  thead.append(headRow);table.append(thead,body);
  let open=false;
  const draw=()=>{
    body.replaceChildren(...rows.filter(([code],i)=>open||i<8||used.has(code)).map(([code,p])=>{
      const tr=ce('tr',used.has(code)?'is-used':''),name=ce('th');name.scope='row';
      const label=ce('div');label.append(ce('b','',p.name));if(used.has(code))label.append(ce('small','','In '+used.get(code)+(used.get(code)===1?' factory':' factories')));
      const cell=ce('div','co-product-name');cell.append(coItemIcon(code,''),label);name.append(cell);
      tr.append(name,ce('td','co-avg',coNumber(p.avg,4)),ce('td','',coNumber(Math.min(...p.days),4)),ce('td','',coNumber(p.now,4)));
      const rise=(p.days.at(-1)/p.days[0]-1)*100,last=ce('td','co-week '+(rise<0?'is-down':'is-up'));
      last.append((rise<0?'▼ ':'▲ ')+coNumber(Math.abs(rise))+'%');tr.append(last);return tr;
    }));
    more.textContent=open?'SHOW FEWER':'SHOW ALL '+rows.length+' PRODUCTS →';
  };
  const more=coButton('build-secondary-button','',()=>{open=!open;draw();});draw();
  section.append(coTitle('Best products this week','trophy'),ce('p','co-note','Profit for each production point, after ingredients. A high worst day means the profit held all week.'),table,more);
  return section;
}
