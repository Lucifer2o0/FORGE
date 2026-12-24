// Company Optimizer (/company-optimizer): every factory of one player, what each
// worker brings, and the moves or product changes that would earn more.
// Loaded before app.js; uses its helpers (ce, avatarImg, viewId…) when a page opens.

/* ---------- Calculation: no page access in this part ---------- */
const CO_DAYS=30;              // every suggestion is judged over the next 30 days
const CO_MIN_GAIN=10;          // smallest gain in 30 days worth a suggestion
const CO_MIN_BETTER_DAYS=5;    // days of the last 7 on which a new product must win
const CO_FULL_EXPERIENCE=20;   // same product: +1% output a day, up to 20%
// Traits whose effect on a move is known. A worker with any other trait stays put.
const CO_MOVE_TRAITS=new Set(['craftsman','laborer','specialist','loner','sociable']);
const CO_NEUTRAL_TRAITS=new Set(['modest','greedy','loyal','quickStudy','trainer','luckyCharm','recruiter','anchor','earlyBloomer','lateBloomer','flightRisk']);

function coTraitStat(worker,code,products){
  return worker.traits.reduce((sum,trait)=>{
    if(trait.code==='craftsman')return sum+(products[code].raw?-1:3);
    if(trait.code==='laborer')return sum+(products[code].raw?3:-1);
    if(trait.code==='specialist')return sum+(trait.arg===code?3:0);
    return sum;
  },0);
}
function coTeamBonus(worker,coworkers){
  return worker.traits.reduce((sum,trait)=>{
    if(trait.code==='loner')return sum+(coworkers?0:100);
    if(trait.code==='sociable')return sum+Math.min(50,25*coworkers);
    return sum;
  },0);
}
function coCanMove(worker){return worker.traits.every(t=>CO_MOVE_TRAITS.has(t.code)||CO_NEUTRAL_TRAITS.has(t.code));}
function coExperience(worker,code){return worker.experience?.[code]??0;}

// The part of a worker's output that stays the same wherever they work.
function coBaseline(factory,worker,products){
  return {
    ...worker,
    ownStat:worker.stat-coTraitStat(worker,factory.itemCode,products),
    ownBonus:worker.bonus-(worker.managerBonus||0)-coExperience(worker,factory.itemCode)-coTeamBonus(worker,factory.workers.length-1)
  };
}
function coWorkerPoints(worker,code,coworkers,experience,products,managerBonus=0){
  const stat=Math.max(0,worker.ownStat+coTraitStat(worker,code,products));
  const bonus=worker.ownBonus+managerBonus+experience+coTeamBonus(worker,coworkers);
  return stat/4*Math.max(0,1+bonus/100)*24;
}
// Average daily profit of one factory over the next CO_DAYS days.
function coFactoryValue(factory,products){
  if(factory.paused||factory.full)return 0;
  const value=products[factory.itemCode].avg;
  let points=factory.enginePoints*CO_DAYS,wages=factory.managerCost*24*CO_DAYS;
  factory.workers.forEach(worker=>{
    const start=coExperience(worker,factory.itemCode);
    for(let day=0;day<CO_DAYS;day++)points+=coWorkerPoints(worker,factory.itemCode,factory.workers.length-1,Math.max(start,Math.min(CO_FULL_EXPERIENCE,start+day)),products,factory.managerBonus);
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
        if(!from.workers.every(coCanMove))return;
        consider({type:'change',factory:from,to:code},{[i]:{...from,itemCode:code}},changeCost);
      });
      if(moves)from.workers.forEach(worker=>{
        if(movedWorkers.has(worker.id))return;
        state.forEach((to,j)=>{
          // A move also changes the team, so everyone in both factories must have known traits.
          // Region bonuses are not known, so workers only move inside one region.
          if(i===j||to.paused||to.full||from.region!==to.region||(to.managerCost&&!to.workers.length))return;
          if(![...from.workers,...to.workers].every(coCanMove))return;
          const left=from.workers.filter(w=>w!==worker);
          if(to.workers.length<to.slots)consider({type:'move',worker,from,to},{[i]:withWorkers(from,left),[j]:withWorkers(to,[...to.workers,worker])},0);
          if(j>i)to.workers.forEach(other=>{
            if(movedWorkers.has(other.id))return;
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
  return {steps,gain:steps.reduce((sum,s)=>sum+s.net,0)/CO_DAYS};
}

/* ---------- Page ---------- */
const CO_TOKEN_KEY='sheikhdom.wtoken.'; // same key as the Gear planner, for this tab only
function coSavedToken(id){try{return sessionStorage.getItem(CO_TOKEN_KEY+id)||'';}catch{return '';}}
function coSaveToken(id,token){try{if(token)sessionStorage.setItem(CO_TOKEN_KEY+id,token);else sessionStorage.removeItem(CO_TOKEN_KEY+id);}catch{/* private mode: used once */}}
function coNumber(value,digits=1){return Number(value).toLocaleString(undefined,{minimumFractionDigits:digits,maximumFractionDigits:digits});}
function coSigned(value,digits=1){return (value>0?'+':value<0?'−':'')+coNumber(Math.abs(value),digits);}
function coButton(cls,text,onClick){const b=ce('button',cls,text);b.type='button';b.addEventListener('click',onClick);return b;}
function coItemIcon(code){return window.WarEraAssets?.itemIcon(code,{size:'sm',title:false,alt:''})||'';}
const CO_TRAITS={
  craftsman:['Craftsman','Better at products, worse at raw goods'],laborer:['Laborer','Better at raw goods, worse at products'],
  specialist:['Specialist','Better at one product'],loner:['Loner','Doubles output when working alone'],
  sociable:['Sociable','+25% output for each coworker'],modest:['Modest','Asks for a lower wage'],greedy:['Greedy','Asks for a higher wage'],
  loyal:['Loyal','Loses less happiness'],quickStudy:['Quick study','Learns faster'],trainer:['Trainer','More training sessions'],luckyCharm:['Lucky charm','More luck']
};
function coTraitName(code){return CO_TRAITS[code]?.[0]||String(code).replace(/([A-Z])/g,' $1').replace(/^./,c=>c.toUpperCase()).trim();}

function renderCompanyStart(openToken=false,username=''){
  moduleContent.replaceChildren();
  const gate=ce('section','build-lookup-gate co-gate'),copy=ce('div','build-gate-copy');
  copy.append(ce('h2','','Your factories, one page'),ce('p','','See what every factory and worker earns, and what to change to earn more.'));
  const form=ce('form','build-lookup-form'),label=ce('label','','WARERA USERNAME');label.htmlFor='co-username';
  const row=ce('div','build-lookup-row'),input=ce('input');
  input.id='co-username';input.placeholder='Enter your in-game username';input.autocomplete='off';input.required=true;input.minLength=2;input.value=username;
  row.append(input);
  const more=ce('details','co-token');more.open=openToken;
  const summary=ce('summary');summary.append(ce('span','','Add your API token to see workers'),ce('i','co-chevron'));
  const tokenLabel=ce('label','','WARERA API TOKEN');tokenLabel.htmlFor='co-token';
  const tokenInput=ce('input');tokenInput.id='co-token';tokenInput.type='password';tokenInput.autocomplete='off';tokenInput.spellcheck=false;tokenInput.placeholder='wae_…';
  const tokenRow=ce('div','co-token-row');
  const show=coButton('build-secondary-button','SHOW',()=>{const hidden=tokenInput.type==='password';tokenInput.type=hidden?'text':'password';show.textContent=hidden?'HIDE':'SHOW';});
  tokenRow.append(tokenInput,show);
  const inner=ce('div','co-token-body');
  inner.append(tokenLabel,tokenRow,ce('p','build-lookup-note','Copy it from the game. It goes through our server to WarEra, is never stored there, and is forgotten when you close this tab.'));
  more.append(summary,inner);
  const button=ce('button','co-submit','LOAD FACTORIES ↗');button.type='submit';
  const results=ce('div','build-player-results');
  form.append(label,row,more,button,results);
  const load=player=>loadCompanies(player.id,tokenInput.value.trim());
  // Picking a name only fills it in, so there is still time to add the token.
  let picked=null;
  attachAutocomplete(input,{source:suggestPlayers,pick:player=>{picked=player;(more.open?tokenInput:button).focus();}});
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
  gate.append(copy,form);moduleContent.append(gate);
}

async function loadCompanies(id,typedToken=''){
  const view=++viewId,token=typedToken||coSavedToken(id);
  moduleContent.replaceChildren(ce('div','empty-state','Loading factories…'));
  try{
    const headers={Accept:'application/json'};if(token)headers['x-warera-token']=token;
    const response=await fetch('/api/player-profile?view=factories&id='+encodeURIComponent(id)+(token?'&t=1':''),{headers});
    const data=await response.json();if(view!==viewId)return;if(!response.ok)throw new Error(data.error||'Could not load the factories.');
    if(data.workers==='ok')coSaveToken(id,token);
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
  moduleContent.append(head);
  if(!factories.length){moduleContent.append(ce('div','empty-state',data.factories.length?'There are no prices for these factories right now. Try again later.':'This player has no factories.'));return;}

  const strip=ce('div','co-totals');
  const tile=(label,value,cls)=>{const n=ce('div','co-total '+(cls||'')),strong=ce('strong','',value);n.append(ce('span','',label),strong);strip.append(n);return strong;};
  tile(hasWorkers?'Profit per day':'Engine profit per day',coNumber(sum('profit')));
  const after=tile('With the suggestions','','is-after');
  tile('Value made per day',coNumber(sum('earns')));
  tile('Wages per day',hasWorkers?coNumber(sum('wages')):'—');
  moduleContent.append(strip);

  const work=ce('div','co-work'),main=ce('div','co-main'),aside=ce('aside','co-plan');
  work.append(main,aside);moduleContent.append(work);
  const grid=ce('div','co-factories');
  main.append(ce('h3','co-title','Factories'),grid);

  function draw(){
    const plan=coOptimize(factories,products,options);
    after.textContent=coNumber(sum('profit')+plan.gain);
    grid.replaceChildren(...[...factories].sort((a,b)=>a.paused-b.paused).map(f=>coFactoryCard(f,today.get(f.id),products,hasWorkers,plan.steps)));
    coDrawPlan(aside,plan,products,options,data,draw);
  }
  draw();
  main.append(coProductTable(products,factories));
  main.append(ce('p','co-note','Profit uses the average price of the last 7 days, after ingredients, wages and managers. Your own work is not counted. Workers only move between factories in the same region, and stay put when the effect of a trait is not known.'));
  if(unpriced.length)main.append(ce('p','co-note','Not counted, because their product has no price history: '+unpriced.map(f=>f.name||'Factory').join(', ')+'.'));
}

function coFactoryCard(factory,today,products,hasWorkers,steps){
  const card=ce('article','co-factory'+(factory.paused?' is-paused':'')),head=ce('header'),name=ce('div','co-factory-name');
  name.append(ce('strong','',factory.name||'Factory'),ce('span','',products[factory.itemCode].name+' · Engine level '+factory.engineLevel));
  const profit=ce('div','co-factory-profit');
  if(factory.paused)profit.append(ce('b','co-paused','Paused'));
  else profit.append(ce('b',today.profit<0?'is-loss':'',coSigned(today.profit)),ce('span','','per day'));
  head.append(coItemIcon(factory.itemCode),name,profit);card.append(head);
  if(factory.paused){card.append(ce('p','co-factory-note','It makes nothing while you own more factories than your Companies skill allows.'));return card;}
  if(factory.full)card.append(ce('p','co-factory-note is-loss','Storage is full, so nothing is made until you empty it.'));
  const table=ce('table'),body=ce('tbody'),headRow=ce('tr'),thead=ce('thead');
  ['Source','Points','Earns','Wage','Profit'].forEach(text=>{const th=ce('th','',text);th.scope='col';headRow.append(th);});
  thead.append(headRow);table.append(thead,body);
  const addRow=(first,cells,cls)=>{const tr=ce('tr',cls||''),th=ce('th');th.scope='row';th.append(...first);tr.append(th);cells.forEach(([text,c])=>tr.append(ce('td',c||'',text)));body.append(tr);};
  addRow([ce('b','','Engine')],[[coNumber(today.engine.points,0)],[coNumber(today.engine.earns)],['—'],[coSigned(today.engine.earns)]]);
  today.workers.forEach(({worker,points,earns,wage,profit:gain})=>{
    const first=[ce('b','',worker.name)];
    worker.traits.forEach(trait=>{const chip=ce('small','',coTraitName(trait.code));chip.title=CO_TRAITS[trait.code]?.[1]||'';first.push(chip);});
    const step=steps.find(s=>s.worker?.id===worker.id||s.other?.id===worker.id);
    if(step)first.push(ce('small','co-goes','→ '+(step.worker.id===worker.id?step.to:step.from).name));
    addRow(first,[[coNumber(points,0)],[coNumber(earns)],[coNumber(wage)],[coSigned(gain),gain<0?'is-loss':'']]);
  });
  if(today.manager)addRow([ce('b','','Manager')],[['—'],['—'],[coNumber(today.manager)],[coSigned(-today.manager),'is-loss']]);
  card.append(table);
  const free=factory.slots-factory.workers.length;
  if(!hasWorkers)card.append(ce('p','co-factory-note','Workers are hidden without your API token.'));
  else if(free>0)card.append(ce('p','co-factory-note',free===1?'1 empty worker slot':free+' empty worker slots'));
  return card;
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
  aside.replaceChildren(ce('h3','co-title','Suggestions'));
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
    const li=ce('li'),title=ce('strong'),route=ce('span','co-route');
    if(step.type==='change'){title.textContent='Make '+products[step.to].name+' in '+step.factory.name;route.textContent='Instead of '+products[step.factory.itemCode].name;}
    else if(step.type==='swap'){title.textContent='Swap '+step.worker.name+' and '+step.other.name;route.textContent=step.from.name+' ⇄ '+step.to.name;}
    else{title.textContent='Move '+step.worker.name+' to '+step.to.name;route.textContent='From '+step.from.name;}
    const text=ce('div','co-step-text');text.append(title,route);
    const gain=ce('div','co-step-gain');gain.append(ce('b','',coSigned(step.net/CO_DAYS)),ce('span','','per day'));
    li.append(text,gain);coReasons(step,products).forEach(reason=>li.append(ce('p','',reason)));
    if(step.cost)li.append(ce('p','co-cost','Costs about '+coNumber(step.cost)+' once, already taken off.'));
    list.append(li);
  });
  if(plan.steps.length)aside.append(list,ce('p','co-note','Do them in this order. Each gain is the average of the next 30 days.'));
  else aside.append(ce('p','co-empty',!options.moves&&!options.changes?'Turn on at least one kind of suggestion.':data.workers!=='ok'?'No product change pays off for the engines alone.':'Nothing to change. Your factories are already set up well.'));
  if(data.workers!=='ok'){
    const messages={rejected:'The game refused this token. Check it and try again.','other-player':'This token belongs to another player.',unavailable:'The game did not answer with your token. Try again in a moment.'};
    const box=ce('div','co-locked');
    box.append(ce('p','',messages[data.workers]||'Add your API token to see workers and where to move them.'),coButton('build-secondary-button','ADD API TOKEN',()=>renderCompanyStart(true,data.player.username)));
    aside.append(box);
  }
  if(focused?.startsWith('co-'))document.getElementById(focused)?.focus();
}

function coProductTable(products,factories){
  const section=ce('section','co-products'),used=new Map();
  factories.filter(f=>!f.paused).forEach(f=>used.set(f.itemCode,(used.get(f.itemCode)||0)+1));
  const rows=Object.entries(products).sort((a,b)=>b[1].avg-a[1].avg);
  const table=ce('table'),thead=ce('thead'),headRow=ce('tr'),body=ce('tbody');
  ['Product','7-day average','Worst day','Today','Last 7 days'].forEach(text=>{const th=ce('th','',text);th.scope='col';headRow.append(th);});
  thead.append(headRow);table.append(thead,body);
  // One scale for all products, so a higher line always means more profit.
  const every=rows.flatMap(([,p])=>p.days),low=Math.min(...every),span=Math.max(...every)-low||1,SVG='http://www.w3.org/2000/svg';
  let open=false;
  const draw=()=>{
    body.replaceChildren(...rows.filter(([code],i)=>open||i<8||used.has(code)).map(([code,p])=>{
      const tr=ce('tr',used.has(code)?'is-used':''),name=ce('th');name.scope='row';
      const label=ce('div');label.append(ce('b','',p.name));if(used.has(code))label.append(ce('small','','In '+used.get(code)+(used.get(code)===1?' factory':' factories')));
      const cell=ce('div','co-product-name');cell.append(coItemIcon(code),label);name.append(cell);
      tr.append(name,ce('td','co-avg',coNumber(p.avg,4)),ce('td','',coNumber(Math.min(...p.days),4)),ce('td','',coNumber(p.now,4)));
      const spark=document.createElementNS(SVG,'svg'),line=document.createElementNS(SVG,'polyline');
      spark.setAttribute('class','co-spark');spark.setAttribute('viewBox','0 0 84 30');spark.setAttribute('role','img');spark.setAttribute('aria-label','Daily profit per point: '+p.days.map(v=>coNumber(v,4)).join(', '));
      line.setAttribute('points',p.days.map((v,i)=>(i*84/(p.days.length-1)).toFixed(1)+','+(28-(v-low)/span*26).toFixed(1)).join(' '));spark.append(line);
      const last=ce('td');last.append(spark);tr.append(last);return tr;
    }));
    more.textContent=open?'SHOW FEWER':'SHOW ALL '+rows.length+' PRODUCTS';
  };
  const more=coButton('build-secondary-button','',()=>{open=!open;draw();});draw();
  section.append(ce('h3','co-title','Best products this week'),ce('p','co-note','Profit for each production point, after ingredients. A high worst day means the profit held all week.'),table,more);
  return section;
}
