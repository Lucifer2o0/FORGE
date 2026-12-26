// Company Optimizer (/company-optimizer): every factory of one player, what each
// worker brings, and the moves or product changes that would earn more.
// Loaded before app.js; uses its helpers (ce, avatarImg, viewId…) when a page opens.

/* ---------- Calculation: no page access in this part ---------- */
const CO_DAYS=30;              // every suggestion is judged over the next 30 days
const CO_MIN_GAIN=10;          // smallest gain in 30 days worth a suggestion
const CO_MIN_BETTER_DAYS=5;    // days of the last 7 on which a new product must win
const CO_FULL_EXPERIENCE=20;   // same product: +1% output a day, up to 20%
// Trait effects were measured by players (see HANDOFF.md); the game does not document them.
// These depend on who else is in the team in a way that is not known well enough, so
// nobody joins or leaves a factory where someone has one of them.
const CO_TEAM_TRAITS=new Set(['rival','mentor','oldFriends','sweethearts','nemesis','primaDonna','claustrophobe','cosmopolitan','xenophobe','misogynist','manHater','foreman','envious','creatureOfHabit']);
// These grow with time in one factory and start over after a move (Veteran: +20% after 30 days).
// How far each worker has come is not in the game's reply, so they always stay where they are.
const CO_STAY_TRAITS=/^(veteran|diamond)/i;
// The happiness or output of coworkers depends on these, so their owner is worth more than the own profit.
const CO_HELPER_TRAITS=new Set(['mentor','foreman','trainer','recruiter','luckyCharm','comic','oldFriends','sweethearts']);

function coTraitStat(worker,code,products){
  return worker.traits.reduce((sum,trait)=>{
    if(trait.code==='craftsman')return sum+(products[code].raw?-1:3);
    if(trait.code==='laborer')return sum+(products[code].raw?3:-1);
    if(trait.code==='specialist')return sum+(trait.arg===code?3:0);
    return sum;
  },0);
}
function coTeamStat(worker,coworkers){
  return coworkers.length?worker.traits.reduce((sum,trait)=>sum+(trait.code==='comic'?-1:trait.code==='bully'?2:0),0):0;
}
function coTeamBonus(worker,coworkers){
  return worker.traits.reduce((sum,trait)=>{
    if(trait.code==='loner')return sum+(coworkers.length?0:100);
    if(trait.code==='sociable')return sum+Math.min(50,25*coworkers.length);
    if(trait.code==='bandOfBrothers')return sum+15*coworkers.filter(w=>w.male).length;
    if(trait.code==='girlPower')return sum+15*coworkers.filter(w=>!w.male).length;
    return sum;
  },0);
}
function coCanMove(worker){return !worker.traits.some(t=>CO_TEAM_TRAITS.has(t.code));}
function coStays(worker){return worker.traits.some(t=>CO_STAY_TRAITS.test(t.code));}
function coCoworkers(factory,worker){return factory.workers.filter(w=>w.id!==worker.id);}
function coExperience(worker,code){return worker.experience?.[code]??0;}

// The part of a worker's output that stays the same wherever they work.
function coBaseline(factory,worker,products){
  return {
    ...worker,
    ownStat:worker.stat-coTraitStat(worker,factory.itemCode,products)-coTeamStat(worker,coCoworkers(factory,worker)),
    ownBonus:worker.bonus-(worker.managerBonus||0)-coExperience(worker,factory.itemCode)-coTeamBonus(worker,coCoworkers(factory,worker))
  };
}
function coWorkerPoints(worker,code,coworkers,experience,products,managerBonus=0){
  const stat=Math.max(0,worker.ownStat+coTraitStat(worker,code,products)+coTeamStat(worker,coworkers));
  const bonus=worker.ownBonus+managerBonus+experience+coTeamBonus(worker,coworkers);
  return stat/4*Math.max(0,1+bonus/100)*24;
}
// Average daily profit of one factory over the next CO_DAYS days.
function coFactoryValue(factory,products){
  if(factory.paused||factory.full)return 0;
  const value=products[factory.itemCode].avg;
  let points=factory.enginePoints*CO_DAYS,wages=factory.managerCost*24*CO_DAYS;
  factory.workers.forEach(worker=>{
    const start=coExperience(worker,factory.itemCode),coworkers=coCoworkers(factory,worker);
    for(let day=0;day<CO_DAYS;day++)points+=coWorkerPoints(worker,factory.itemCode,coworkers,Math.max(start,Math.min(CO_FULL_EXPERIENCE,start+day)),products,factory.managerBonus);
    wages+=worker.wage*24*CO_DAYS;
  });
  return (points*value-wages)/CO_DAYS;
}
// What each factory earns today, at the average prices of the last 7 days.
function coToday(factory,products){
  const value=products[factory.itemCode].avg;
  const engine={points:factory.paused||factory.full?0:factory.enginePoints};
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
function coOptimize(factories,products,{moves=true,changes=true,changeCost=0}={}){
  let state=factories.map(f=>({...f,managerBonus:Math.max(0,...f.workers.map(w=>w.managerBonus||0)),workers:f.workers.map(w=>coBaseline(f,w,products))}));
  const values=state.map(f=>coFactoryValue(f,products));
  const steps=[],movedWorkers=new Set(),changedFactories=new Set();
  const withWorkers=(factory,workers)=>({...factory,workers});
  while(steps.length<12){
    let best=null;
    const consider=(step,next,cost)=>{
      const daily=Object.entries(next).reduce((sum,[i,f])=>sum+coFactoryValue(f,products)-values[i],0);
      const net=daily*CO_DAYS-cost;
      if(net>=CO_MIN_GAIN&&(!best||net>best.net+1e-9))best={...step,net,daily,cost,next};
    };
    state.forEach((from,i)=>{
      if(from.paused||from.full)return;
      if(changes&&!changedFactories.has(from.id))Object.keys(products).forEach(code=>{
        if(code===from.itemCode||coBetterDays(factories[i].itemCode,code,products)<CO_MIN_BETTER_DAYS)return;
        if(from.workers.some(w=>w.traits.some(t=>t.code==='creatureOfHabit')))return;
        consider({type:'change',factory:from,to:code},{[i]:{...from,itemCode:code}},changeCost);
      });
      if(moves)from.workers.forEach(worker=>{
        if(movedWorkers.has(worker.id)||coStays(worker))return;
        state.forEach((to,j)=>{
          // A move also changes the team, so nobody in either factory may have a trait from CO_TEAM_TRAITS.
          // Region bonuses are not known, so workers only move inside one region.
          if(i===j||to.paused||to.full||from.region!==to.region||(to.managerCost&&!to.workers.length))return;
          if(![...from.workers,...to.workers].every(coCanMove))return;
          const left=from.workers.filter(w=>w!==worker);
          if(to.workers.length<to.slots)consider({type:'move',worker,from,to},{[i]:withWorkers(from,left),[j]:withWorkers(to,[...to.workers,worker])},0);
          if(j>i)to.workers.forEach(other=>{
            if(movedWorkers.has(other.id)||coStays(other))return;
            consider({type:'swap',worker,other,from,to},{[i]:withWorkers(from,[...left,other]),[j]:withWorkers(to,[...to.workers.filter(w=>w!==other),worker])},0);
          });
        });
      });
    });
    if(!best)break;
    Object.entries(best.next).forEach(([i,f])=>{state[i]=f;values[i]=coFactoryValue(f,products);});
    if(best.type==='change')changedFactories.add(best.factory.id);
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
  const coworkers=coCoworkers(factory,worker),start=coExperience(worker,factory.itemCode),value=products[factory.itemCode].avg;
  const pays=(experience,bonus=0)=>coWorkerPoints({...worker,ownBonus:worker.ownBonus+bonus},factory.itemCode,coworkers,experience,products,factory.managerBonus)*value>=worker.wage*24-1e-9;
  if(pays(start))return null;
  const top=Math.max(start,CO_FULL_EXPERIENCE);
  if(pays(top)){
    let need=1;while(!pays(Math.min(top,start+need)))need++;
    return {type:'wait',days:worker.traits.some(t=>t.code==='quickStudy')?Math.ceil(need/2):need};
  }
  // Low happiness can pass, and some traits earn their money through coworkers.
  if(worker.moodLoss<0&&pays(top,-worker.moodLoss))return {type:'mood'};
  if(worker.traits.some(t=>CO_HELPER_TRAITS.has(t.code))||coworkers.some(w=>w.traits.some(t=>t.code==='sociable'||CO_TEAM_TRAITS.has(t.code))))return {type:'team'};
  return {type:'fire'};
}

// The order in which to grow: engine, storage and break room levels and new factories.
// It buys the one that pays back soonest, then looks again with that one in place.
const CO_MAX_UPGRADES=60;
function coUpgrades(factories,products,data,workers,today){
  const {steelPrice,concretePrice,upgradeLevels,limit}=data,plan=[];
  if(!(steelPrice>0)||!upgradeLevels)return plan;
  const levelOf=(type,level)=>upgradeLevels[type].find(l=>l.level===level);
  const best=Object.entries(products).sort((a,b)=>b[1].avg-a[1].avg)[0];
  let owned=data.factories.length;
  const state=factories.filter(f=>!f.paused).map(f=>({
    id:f.id,name:f.name||'Factory',itemCode:f.itemCode,levels:{engine:f.engineLevel,storage:f.storageLevel,breakRoom:f.breakRoomLevel},
    workerPoints:f.workers.reduce((sum,w)=>sum+w.stat/4*(1+w.bonus/100)*24,0),
    // More room only helps where every slot has a worker who pays off, and it costs a lone Loner the bonus.
    canHire:Boolean(workers)&&f.workers.length>=f.slots&&today.get(f.id).workers.every(w=>w.profit>=0)&&!(f.workers.length===1&&f.workers[0].traits.some(t=>t.code==='loner'))
  }));
  // Engine money a day when the storage is emptied once a day: a full storage stops the engine.
  const engineMoney=f=>{
    const points=levelOf('engine',f.levels.engine)?.value??0,room=levelOf('storage',f.levels.storage)?.value??Infinity,made=points+f.workerPoints;
    return points*Math.min(1,room/Math.max(made,1))*products[f.itemCode].avg;
  };
  const upgraded=(f,type)=>({...f,levels:{...f.levels,[type]:f.levels[type]+1},workerPoints:f.workerPoints+(type==='breakRoom'?workers.points:0)});
  while(plan.length<CO_MAX_UPGRADES){
    let pick=null;
    const consider=step=>{if(step.gain>.005){step.days=step.cost/step.gain;if(!pick||step.days<pick.days-1e-9)pick=step;}};
    state.forEach((f,index)=>['engine','storage','breakRoom'].forEach(type=>{
      const next=levelOf(type,f.levels[type]+1);
      if(!next||(type==='breakRoom'&&!f.canHire))return;
      const after=upgraded(f,type);
      consider({type,index,after,factory:f,level:next.level,amount:next.steel,material:'steel',cost:next.steel*steelPrice,gain:engineMoney(after)-engineMoney(f)+(type==='breakRoom'?workers.profit:0)});
    }));
    // A new factory needs a free place, and each one costs more than the one before.
    const locked=owned>=limit.total,waiting=plan.some(step=>step.locked);
    if(best&&concretePrice>0&&limit.buildCost>0&&!waiting&&owned<=limit.total&&(!locked||limit.nextCost)){
      // Its first engine levels are cheap, so they are bought with it as far as that shortens the wait.
      const amount=limit.buildCost*(owned+1),fresh={id:'new-'+(owned+1),name:'New factory '+(owned+1),itemCode:best[0],levels:{engine:1,storage:1,breakRoom:1},workerPoints:0,canHire:false};
      let after=fresh,steel=0,cost=amount*concretePrice;
      for(let next;(next=levelOf('engine',after.levels.engine+1));){
        const bigger=upgraded(after,'engine'),total=cost+next.steel*steelPrice;
        if(total/engineMoney(bigger)>=cost/engineMoney(after))break;
        after=bigger;steel+=next.steel;cost=total;
      }
      consider({type:'build',after,factory:after,locked,level:after.levels.engine,amount,material:'concrete',steel,cost,gain:engineMoney(after)});
    }
    if(!pick)break;
    if(pick.type==='build'){if(!pick.locked){state.push(pick.after);owned++;}}
    else state[pick.index]=pick.after;
    plan.push(pick);
  }
  return plan;
}

/* ---------- Page ---------- */
const CO_TOKEN_KEY='sheikhdom.wtoken.'; // same key as the Gear planner, for this tab only
function coSavedToken(id){try{return sessionStorage.getItem(CO_TOKEN_KEY+id)||'';}catch{return '';}}
function coSaveToken(id,token){try{if(token)sessionStorage.setItem(CO_TOKEN_KEY+id,token);else sessionStorage.removeItem(CO_TOKEN_KEY+id);}catch{/* private mode: used once */}}
function coNumber(value,digits=1){return Number(value).toLocaleString(undefined,{minimumFractionDigits:digits,maximumFractionDigits:digits});}
function coSigned(value,digits=1){return (value>0?'+':value<0?'−':'')+coNumber(Math.abs(value),digits);}
function coButton(cls,text,onClick){const b=ce('button',cls,text);b.type='button';b.addEventListener('click',onClick);return b;}
function coItemIcon(code,size='sm'){return window.WarEraAssets?.itemIcon(code,{size,title:false,alt:''})||'';}
// The last name and token typed here, so they are still there after leaving the page or a refresh.
const CO_ENTRY_KEY='sheikhdom.company';
function coSavedEntry(){try{return JSON.parse(sessionStorage.getItem(CO_ENTRY_KEY))||{};}catch{return {};}}
function coSaveEntry(entry){try{sessionStorage.setItem(CO_ENTRY_KEY,JSON.stringify(entry));}catch{/* private mode: kept until the page changes */}}
const CO_ICONS={
  eyeOpen:'<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
  eyeClosed:'<path d="M2.5 9.5c2 3.200 5.4 5.5 9.5 5.5s7.5-2.3 9.5-5.5"/><path d="m4.8 12.6-2 2.6M9.3 14.7l-.8 3.2M14.7 14.7l.8 3.2M19.2 12.6l2 2.6"/>',
  engine:'<circle cx="12" cy="12" r="3.2"/><path d="M12 3v3.5M12 17.5V21M3 12h3.5M17.5 12H21M5.6 5.6l2.5 2.5M15.9 15.9l2.5 2.5M18.4 5.6l-2.5 2.5M8.1 15.9l-2.5 2.5"/>',
  worker:'<circle cx="12" cy="8" r="4"/><path d="M4.5 20.5c.6-4.200 3.5-6.5 7.5-6.5s6.9 2.300 7.5 6.5"/>',
  manager:'<rect x="3.5" y="8" width="17" height="11.5" rx="1.5"/><path d="M9 8V5h6v3M3.5 13h17"/>',
  key:'<circle cx="8" cy="15.5" r="4.5"/><path d="M11.5 12.5 20 4M16 8l3 3"/>',
  info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v5.5M12 7.5v.01"/>',
  storage:'<path d="M3.5 8 12 3.5 20.5 8v8L12 20.5 3.5 16Z"/><path d="M3.5 8 12 12.5 20.5 8M12 12.5v8"/>',
  build:'<path d="M3.5 20.5V10l5.5 3.500V10l5.500 3.500V4h6v16.500ZM11 17h3"/>',
  check:'<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  move:'<path d="M4 12h15M13 6l6 6-6 6"/>',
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
const CO_TRAITS={
  craftsman:['Craftsman','Better at products, worse at raw goods'],laborer:['Laborer','Better at raw goods, worse at products'],
  specialist:['Specialist','Better at one product'],loner:['Loner','Doubles output when working alone'],
  sociable:['Sociable','+25% output for each coworker'],modest:['Modest','Asks for a lower wage'],greedy:['Greedy','Asks for a higher wage'],
  loyal:['Loyal','Loses less happiness'],quickStudy:['Quick study','Learns faster'],trainer:['Trainer','More training sessions'],luckyCharm:['Lucky charm','More luck'],
  bandOfBrothers:['Band of brothers','+15% output for each male coworker'],girlPower:['Girl power','+15% output for each female coworker'],
  oldFriends:['Old friends','+15% output next to a certain coworker'],comic:['Comic','Makes a little less with coworkers'],
  veteran:['Veteran','+20% output after 30 days in one factory; a move starts it over'],
  handy:['Handy','+40% output with a tool'],improviser:['Improviser','+25% output without a tool']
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
  const more=ce('details','co-token');more.open=openToken||Boolean(saved.token);
  const summary=ce('summary');summary.append(ce('span','','Add your API token to see workers'),ce('i','co-chevron'));
  const tokenLabel=ce('label');tokenLabel.append(coIcon('key'),'WARERA API TOKEN');tokenLabel.htmlFor='co-token';
  const tokenRow=ce('div','co-token-row'),field=ce('div','co-token-field'),tokenInput=ce('input');
  tokenInput.id='co-token';tokenInput.type='password';tokenInput.autocomplete='off';tokenInput.spellcheck=false;tokenInput.placeholder='wae_…';tokenInput.value=saved.token||'';
  const eye=coButton('co-eye','',()=>{tokenInput.type=tokenInput.type==='password'?'text':'password';paintEye();});
  function paintEye(){const shown=tokenInput.type==='text';eye.replaceChildren(coIcon(shown?'eyeOpen':'eyeClosed'));eye.setAttribute('aria-label',shown?'Hide token':'Show token');eye.title=shown?'Hide token':'Show token';}
  paintEye();field.append(tokenInput,eye);
  const check=coButton('co-check','CHECK',checkToken),state=ce('p','co-token-state');state.setAttribute('role','status');
  tokenRow.append(field,check);
  const inner=ce('div','co-token-body');
  inner.append(tokenLabel,tokenRow,state,ce('p','build-lookup-note','Copy it from the game. It stays here while this tab is open, and our server never stores it.'));
  more.append(summary,inner);
  const button=ce('button','co-submit','LOAD FACTORIES ↗');button.type='submit';
  const results=ce('div','build-player-results');
  form.append(label,row,more,button,results);

  // Picking a name only fills it in, so there is still time to add the token.
  let picked=saved.id?{id:saved.id,label:saved.username}:null,linked=saved.linked===true,checks=0;
  const remember=()=>coSaveEntry({username:input.value.trim(),id:picked&&picked.label===input.value.trim()?picked.id:null,token:tokenInput.value.trim(),linked});
  const setState=(kind,text)=>{state.className='co-token-state'+(kind?' is-'+kind:'');state.replaceChildren(...(kind==='ok'?[coIcon('check')]:[]),text);};
  const showLinked=()=>setState('ok','Profile Linked');
  if(linked&&tokenInput.value)showLinked();
  attachAutocomplete(input,{source:suggestPlayers,delay:120,empty:'No player name starts with these letters.',pick:player=>{picked=player;remember();(more.open?tokenInput:button).focus();}});
  input.addEventListener('input',()=>{remember();});
  tokenInput.addEventListener('input',()=>{linked=false;checks++;check.disabled=false;setState('','');remember();});
  // Enter in the token field checks the token instead of loading the page.
  tokenInput.addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();checkToken();}});

  async function checkToken(){
    const token=tokenInput.value.trim(),run=++checks;
    if(!token){setState('bad','Paste your API token first.');tokenInput.focus();return;}
    linked=false;check.disabled=true;setState('','Checking…');
    try{
      const response=await fetch('/api/player-profile?view=token&t=1',{headers:{Accept:'application/json','x-warera-token':token}});
      const data=await response.json();if(run!==checks||!form.isConnected)return;
      if(!response.ok)throw new Error(data.error);
      const typed=input.value.trim(),owner=data.owner;
      if(data.state==='ok'&&owner&&typed&&!owner.username.toLowerCase().startsWith(typed.toLowerCase()))setState('bad','This token belongs to '+owner.username+', not '+typed+'.');
      else if(data.state==='ok'){
        if(owner){picked={id:owner.id,label:owner.username};input.value=owner.username;}
        linked=true;showLinked();remember();
      }else setState('bad',data.state==='rejected'?'The game refused this token. Copy it again from the game.':'The game did not answer. Try again in a moment.');
    }catch(error){if(run===checks)setState('bad',error.message||'The token could not be checked. Try again in a moment.');}
    finally{if(run===checks)check.disabled=false;}
  }
  const load=player=>{picked={id:player.id,label:player.label||player.username};input.value=picked.label;remember();loadCompanies(player.id,tokenInput.value.trim());};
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
      matches.forEach(player=>{const pick=coButton('build-player-pick','',()=>load(player));pick.append(ce('strong','',player.username||'Player'),ce('span','','LEVEL '+(player.level??'—')));results.append(pick);});
    }catch(error){if(view===viewId)showToast(error.message||'Player search failed.');}
    finally{button.disabled=false;}
  });
  gate.append(copy,form);moduleContent.append(coSpark(gate));
}

async function loadCompanies(id,typedToken=''){
  const view=++viewId,token=typedToken||coSavedToken(id);
  moduleContent.replaceChildren(ce('div','empty-state','Loading factories…'));
  try{
    const headers={Accept:'application/json'};if(token)headers['x-warera-token']=token;
    const response=await fetch('/api/player-profile?view=factories&id='+encodeURIComponent(id)+(token?'&t=1':''),{headers});
    const data=await response.json();if(view!==viewId)return;if(!response.ok)throw new Error(data.error||'Could not load the factories.');
    if(data.workers==='ok'){coSaveToken(id,token);coSaveEntry({username:data.player.username,id,token,linked:true});}
    renderCompanies(data);
  }catch(error){if(view!==viewId)return;showToast(error.message||'Could not load the factories.');renderCompanyStart();}
}

function renderCompanies(data){
  const {player,products}=data,hasWorkers=data.workers==='ok';
  // A factory whose product has no price history cannot be counted; it is listed by name.
  const factories=data.factories.filter(f=>products[f.itemCode]),unpriced=data.factories.filter(f=>!products[f.itemCode]);
  const active=factories.filter(f=>!f.paused),today=new Map(factories.map(f=>[f.id,coToday(f,products)]));
  const sum=key=>[...today.values()].reduce((total,t)=>total+t[key],0);
  const options={moves:hasWorkers,changes:true,changeCost:data.changeCost};
  moduleContent.replaceChildren();

  const head=ce('div','co-head'),identity=ce('div','build-profile-identity'),who=ce('div');
  who.append(ce('strong','',player.username),ce('span','',active.length+' of '+data.factories.length+' factories running'));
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
  const grid=ce('div','co-factories');
  main.append(coTitle('Factories','factory'),grid);

  function draw(){
    const plan=coOptimize(factories,products,options);
    after.textContent=coNumber(sum('profit')+plan.gain);
    grid.replaceChildren(...[...factories].sort((a,b)=>a.paused-b.paused).map(f=>coFactoryCard(f,today.get(f.id),products,hasWorkers,plan)));
    coDrawPlan(plans,plan,products,options,data,draw);
  }
  draw();
  moduleContent.append(coUpgradeTable(factories,products,data,today));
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

function coFactoryCard(factory,today,products,hasWorkers,{steps,state}){
  const card=ce('article','co-factory'+(factory.paused?' is-paused':today.profit<0?' co-card is-down':' co-card is-up')),head=ce('header'),name=ce('div','co-factory-name');
  name.append(ce('strong','',factory.name||'Factory'),ce('span','',products[factory.itemCode].name+' · Engine level '+factory.engineLevel));
  const profit=ce('div','co-factory-profit');
  if(factory.paused)profit.append(ce('b','co-paused','Paused'));
  else profit.append(ce('b',today.profit<0?'is-loss':'',coSigned(today.profit)),ce('span','','per day'));
  card.id='co-factory-'+factory.id;
  head.append(coItemIcon(factory.itemCode),name,profit);card.append(head);
  if(factory.paused){card.append(ce('p','co-factory-note','It makes nothing while you own more factories than your Companies skill allows.'));return card;}
  card.append(coTrend(coLastDays(factory,today,products),factory.name||'Factory'));
  if(factory.full)card.append(ce('p','co-factory-note is-loss','Storage is full, so nothing is made until you empty it.'));
  const table=ce('table'),body=ce('tbody'),headRow=ce('tr'),thead=ce('thead');
  ['Source','Points','Earns','Wage','Profit'].forEach(text=>{const th=ce('th','',text);th.scope='col';headRow.append(th);});
  thead.append(headRow);table.append(thead,body);
  const addRow=(icon,first,cells)=>{const tr=ce('tr'),th=ce('th'),row=ce('div','co-source'),text=ce('div');th.scope='row';text.append(...first);row.append(coIcon(icon),text);th.append(row);tr.append(th);cells.forEach(([text,c])=>tr.append(ce('td',c||'',text)));body.append(tr);return tr;};
  // A small bar under each profit, on one scale for the whole card.
  const most=Math.max(...[today.engine.earns,today.manager,...today.workers.map(w=>Math.abs(w.profit))],.01);
  const addBar=(tr,value)=>{const bar=ce('i','co-bar '+(value<0?'is-down':'is-up'));bar.style.setProperty('--w',Math.abs(value)/most);tr.lastElementChild.append(bar);};
  addBar(addRow('engine',[ce('b','','Engine')],[[coNumber(today.engine.points,0)],[coNumber(today.engine.earns)],['—'],[coSigned(today.engine.earns)]]),today.engine.earns);
  today.workers.forEach(({worker,points,earns,wage,profit:gain})=>{
    const first=[ce('b','',worker.name)];
    if(worker.traits.length){const traits=ce('small','',worker.traits.map(t=>coTraitName(t.code)).join(' · '));traits.title=worker.traits.map(t=>CO_TRAITS[t.code]?coTraitName(t.code)+': '+CO_TRAITS[t.code][1]:'').filter(Boolean).join('\n');first.push(traits);}
    const step=steps.find(s=>s.worker?.id===worker.id||s.other?.id===worker.id);
    const advice=coAdvice(worker,gain,step,state,products),line=ce('small','co-advice is-'+advice.type);
    line.append(ce('b','',advice.label),advice.text);first.push(line);
    addBar(addRow('worker',first,[[coNumber(points,0)],[coNumber(earns)],[coNumber(wage)],[coSigned(gain),gain<0?'is-loss':'']]),gain);
  });
  if(today.manager)addBar(addRow('manager',[ce('b','','Manager')],[['—'],['—'],[coNumber(today.manager)],[coSigned(-today.manager),'is-loss']]),-today.manager);
  card.append(table);
  const free=factory.slots-factory.workers.length;
  if(!hasWorkers)card.append(ce('p','co-factory-note','Workers are hidden without your API token.'));
  else if(free>0)card.append(ce('p','co-factory-note',free===1?'1 empty worker slot':free+' empty worker slots'));
  return card;
}

// The advice under every worker: a short label, and the reason where one helps.
function coAdvice(worker,gain,step,state,products){
  if(step)return {type:'move',label:'Move',text:'→ '+(step.worker.id===worker.id?step.to:step.from).name};
  const factory=state.find(f=>f.workers.some(w=>w.id===worker.id)),verdict=factory&&(gain<0||factory.full)?coVerdict(factory,factory.workers.find(w=>w.id===worker.id),products):null;
  if(verdict)return {type:verdict.type,...{
    wait:{label:'Wait '+verdict.days+(verdict.days===1?' day':' days'),text:'Then they cover their wage'},
    mood:{label:'Wait',text:'Raise their happiness first'},
    team:{label:'Wait',text:'Costs more than they make, but may help the team'},
    full:{label:'Wait',text:'Empty the storage first'},
    fire:{label:'Let go',text:'Never covers the wage'}
  }[verdict.type]};
  return {type:'keep',label:'Keep',text:coStays(worker)?'Do not move: '+coTraitName(worker.traits.find(t=>CO_STAY_TRAITS.test(t.code)).code)+' starts over':''};
}

function coReasons(step,products){
  const name=code=>products[code].name,out=[];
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
  explain(step.worker,step.from,step.to,step.to.workers.length-(step.other?1:0));
  if(step.other)explain(step.other,step.to,step.from,step.from.workers.length-1);
  const stays=step.from.workers.find(w=>w!==step.worker&&w.traits.some(t=>t.code==='loner'));
  if(!step.other&&stays&&step.from.workers.length===2)out.push(stays.name+' is a loner and doubles output when left alone.');
  // Someone already in the new factory may gain from one more coworker.
  if(!step.other)step.to.workers.filter(w=>w.traits.some(t=>t.code==='sociable')&&step.to.workers.length<3).forEach(w=>out.push(w.name+' there is sociable and makes more with another coworker.'));
  if(!out.length)out.push(name(step.to.itemCode)+' earns more for each point than '+name(step.from.itemCode)+'.');
  if(losing.length)out.push(losing.join(' and ')+(losing.length>1?' lose their experience and earn':' loses experience and earns')+' it back by 1% a day. Already counted.');
  return out;
}

function coDrawPlan(aside,plan,products,options,data,redraw){
  const focused=document.activeElement?.id;
  aside.replaceChildren(coTitle('Suggestions','bulb'));
  const total=ce('p','co-plan-total');total.append(ce('b','',coSigned(plan.gain)),' per day if you do all of them');
  if(plan.steps.length)aside.append(total);
  const toggles=ce('div','co-toggles');
  [['moves','Move workers'],['changes','Change products']].forEach(([key,text])=>{
    const label=ce('label'),box=ce('input');box.type='checkbox';box.id='co-'+key;box.checked=options[key];box.disabled=key==='moves'&&data.workers!=='ok';
    box.addEventListener('change',()=>{options[key]=box.checked;redraw();});label.append(box,text);toggles.append(label);
  });
  aside.append(toggles);
  const list=ce('ol','co-steps');
  plan.steps.forEach(step=>{
    const li=ce('li'),mark=coIcon(step.type),title=ce('strong'),route=ce('span','co-route');
    if(step.type==='change'){title.textContent='Make '+products[step.to].name+' in '+step.factory.name;route.textContent='Instead of '+products[step.factory.itemCode].name;}
    else if(step.type==='swap'){title.textContent='Swap '+step.worker.name+' and '+step.other.name;route.textContent=step.from.name+' ⇄ '+step.to.name;}
    else{title.textContent='Move '+step.worker.name+' to '+step.to.name;route.textContent='From '+step.from.name;}
    const text=ce('div','co-step-text');text.append(title,route);
    const gain=ce('div','co-step-gain');gain.append(ce('b','',coSigned(step.net/CO_DAYS)),ce('span','','per day'));
    li.append(mark,text,gain);coReasons(step,products).forEach(reason=>li.append(ce('p','',reason)));
    if(step.cost)li.append(ce('p','co-cost','Costs about '+coNumber(step.cost)+' once, already taken off.'));
    list.append(li);
  });
  if(plan.steps.length)aside.append(list,coNote('Do them in this order. Each gain is the average of the next 30 days.'));
  else aside.append(ce('p','co-empty',!options.moves&&!options.changes?'Turn on at least one kind of suggestion.':data.workers!=='ok'?'No product change pays off for the engines alone.':'No change would earn at least '+CO_MIN_GAIN+' more in the next '+CO_DAYS+' days.'));
  if(options.moves&&data.workers==='ok'){
    const fixed=new Set(data.factories.filter(f=>!f.paused).flatMap(f=>f.workers.flatMap(w=>w.traits.filter(t=>CO_TEAM_TRAITS.has(t.code)).map(t=>coTraitName(t.code)))));
    if(fixed.size)aside.append(coNote('Teams with '+[...fixed].join(', ')+' stay together: what a move does to that trait is not known.'));
  }
  if(data.workers!=='ok'){
    const messages={rejected:'The game refused this token. Check it and try again.','other-player':'This token belongs to another player.',unavailable:'The game did not answer with your token. Try again in a moment.'};
    const box=ce('div','co-locked');
    box.append(ce('p','',messages[data.workers]||'Add your API token to see workers and where to move them.'),coButton('build-secondary-button','ADD API TOKEN',()=>{coSaveEntry({...coSavedEntry(),username:data.player.username,id:data.player.id});renderCompanyStart(true);}));
    aside.append(box);
  }
  if(focused?.startsWith('co-'))document.getElementById(focused)?.focus();
}

function coUpgradeTable(factories,products,data,today){
  // A new worker is counted as an average one of this player's workers.
  const staff=factories.filter(f=>!f.paused&&!f.full).flatMap(f=>today.get(f.id).workers),average=key=>staff.reduce((sum,w)=>sum+w[key],0)/staff.length;
  const workers=staff.length?{profit:average('profit'),points:average('points')}:null;
  const section=ce('section','co-panel co-products co-upgrades co-card'),rows=coUpgrades(factories,products,data,workers,today),limit=data.limit;
  section.append(coTitle('Factory upgrades','gear'));
  if(!rows.length){section.append(ce('p','co-empty',data.steelPrice>0?'Nothing left to upgrade in the running factories.':'There is no steel price right now, so upgrades cannot be compared. Try again later.'));return section;}
  const table=ce('table'),thead=ce('thead'),headRow=ce('tr'),body=ce('tbody');
  ['Upgrade','Needs','Cost','Adds per day','Pays back in'].forEach(text=>{const th=ce('th','',text);th.scope='col';headRow.append(th);});
  thead.append(headRow);table.append(thead,body);
  const names={engine:'Engine',storage:'Storage',breakRoom:'Break room'},icons={engine:'engine',storage:'storage',breakRoom:'worker',build:'build'};
  const what=u=>u.type==='build'?'Build it for '+products[u.factory.itemCode].name+(u.level>1?', engine to '+u.level:''):names[u.type]+' '+(u.level-1)+' → '+u.level;
  const first=8;let open=false;
  const draw=()=>{
    body.replaceChildren(...rows.slice(0,open?rows.length:first).map((u,i)=>{
      const tr=ce('tr','is-'+u.type),name=ce('th'),cell=ce('div','co-product-name'),label=ce('div'),kind=ce('small','co-kind'),days=Math.ceil(u.days);name.scope='row';
      kind.append(coIcon(icons[u.type]),what(u));
      label.append(ce('b','',u.factory.name),kind);
      if(u.locked)label.append(ce('small','co-needs','Needs Companies level '+(limit.level+1)+': '+limit.nextCost+' skill points, you have '+limit.freePoints));
      cell.append(ce('span','co-order',String(i+1)),coItemIcon(u.factory.itemCode,''),label);name.append(cell);
      tr.append(name,ce('td','',coNumber(u.amount,0)+' '+u.material+(u.type==='build'&&u.steel?' + '+coNumber(u.steel,0)+' steel':'')),ce('td','',coNumber(u.cost,0)),ce('td','co-adds',coSigned(u.gain)),ce('td','co-avg',coNumber(days,0)+(days===1?' day':' days')));
      return tr;
    }));
    more.textContent=open?'SHOW FEWER':'SHOW ALL '+rows.length+' UPGRADES →';
  };
  const more=coButton('build-secondary-button','',()=>{open=!open;draw();});draw();
  section.append(ce('p','co-note','Do them from top to bottom. Each step is the one that pays back soonest at that point.'),table);
  if(rows.length>first)section.append(more);
  const paused=factories.filter(f=>f.paused).length;
  if(paused&&limit.nextCost)section.append(coNote('No new factory while '+paused+(paused===1?' is':' are')+' paused. Companies level '+(limit.level+1)+' turns one back on for '+limit.nextCost+' skill points; you have '+limit.freePoints+'.'));
  section.append(coNote('Storage counts what the engine loses if you empty the factory once a day.'));
  section.append(coNote(data.workers!=='ok'?'Break rooms need your API token, to see what your workers earn.':!workers?'Break rooms are left out until you have a worker.':workers.profit<=0?'Break rooms are left out: your average worker does not cover the wage yet.':'Break rooms are for factories with no empty slot, and count a new worker like your average one, '+coSigned(workers.profit)+' per day.'));
  return section;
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
