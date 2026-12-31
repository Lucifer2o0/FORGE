// Damage Tracker (/tracker): what one player did today or during their pill.
// Loaded before app.js; uses its helpers (ce, avatarImg, viewId…) when a page opens.

const TR_REFRESH=60000;

/* ---------- Calculation: no page access in this part ---------- */
// Same rules as the Gear planner (GAME in gear/embed.js).
const TR_HIT_HEALTH=10,TR_REGEN=0.1;   // health lost by a bare hit; health and food that come back per hour
const TR_FOODS={bread:['Bread',0.1],steak:['Steak',0.15],cookedFish:['Cooked fish',0.2]};   // share of max health
const TR_SCRAPS={Common:2,Uncommon:6,Rare:18,Epic:54,Legendary:162,Mythic:486};   // from one worn-out piece

// The market price of one item with these stats: its own roll when there is one, else the item's usual price.
function trPrice(item,market){
  const entry=market.items.find(row=>row.code===item.code);if(!entry)return null;
  const stats=Object.keys(entry.stats||{}),roll=(entry.rolls||[]).find(r=>r.length===stats.length+2&&stats.every((key,i)=>r[i]===item.stats[key]));
  return roll?roll[stats.length]:entry.price;
}
// What the hits of one window earned and what they cost, in gold. A battle that is only partly inside the
// window counts by its share of the damage. missing: names of what has no price.
function trResult(data,current,market,food,company=null){
  const missing=new Set(),earned=[],spent=[],gear=data.gear;
  const price=(value,name)=>{if(Number.isFinite(value)&&value>0)return value;missing.add(name);return 0;};
  const share=row=>row.damage/row.battle.total,sum=pick=>current.battles.reduce((total,row)=>total+pick(row.battle)*share(row),0);
  const product=(code,name)=>price(market.products?.[code],name),used=(count,code,name)=>count>0?count*product(code,name):0;
  const hits=sum(battle=>battle.hits),hours=(new Date(current.to)-new Date(current.from))/3600000;
  earned.push(['Bounty and contracts',sum(battle=>battle.gold)]);
  earned.push(['Cases',used(sum(battle=>battle.case1),'case1','Cases')+used(sum(battle=>battle.case2),'case2','Elite cases')]);
  earned.push(['Items won',sum(battle=>battle.items.reduce((total,item)=>total+price(trPrice(item,market),'Some items won'),0))]);
  // A pill taken before this window was paid for before it.
  if(data.windows.pill&&new Date(data.windows.pill.from)>=new Date(current.from))spent.push(['Pill',product('cocain','Pill')]);
  if(gear&&hits){
    if(gear.ammo)spent.push(['Ammo',used(hits,gear.ammo,'Ammo')]);
    // Each hit takes 1% of the weapon, and 1% of the rest when it is not dodged. Worn-out pieces give scraps back.
    const dodge=gear.dodgePercent/100,wear=item=>{
      const rarity=market.items.find(row=>row.code===item.code)?.rarity;
      return price(trPrice(item,market),'Some gear')-(TR_SCRAPS[rarity]||0)*(market.products?.scraps||0);
    };
    spent.push(['Gear wear',hits/100*((gear.weapon?wear(gear.weapon):0)+(1-dodge)*gear.other.reduce((total,item)=>total+wear(item),0))]);
    if(TR_FOODS[food]&&data.health&&data.hunger){
      const max=data.health.max,refill=1+TR_REGEN*hours,lost=hits*Math.max(0.1,TR_HIT_HEALTH*(1-gear.armorPercent/100))*(1-dodge);
      const count=Math.min(data.hunger.max*refill,Math.max(0,(lost-max*refill)/(TR_FOODS[food][1]*max)));
      spent.push(['Food, about '+Math.round(count),used(count,food,TR_FOODS[food][0])]);
    }
  }
  const total=list=>list.reduce((value,line)=>value+line[1],0),fight=total(earned)-total(spent);
  // Factories run all day, so the window gets its share of what they make in a day after wages (company.js).
  let factories=null;
  if(company){
    const priced=company.factories.filter(factory=>company.products[factory.itemCode]);
    if(priced.length<company.factories.length)missing.add('Some factories');
    factories=priced.reduce((sum,factory)=>sum+coToday(factory,company.products).profit,0)*hours/24;
    // Wages can be higher than the income: then the factories are a cost.
    if(factories<0)spent.push(['Factories, after wages',-factories]);else earned.push(['Factories',factories]);
  }
  // Today the game's own count of the player's wealth gives the real total. What the lines above do not explain is
  // everything else: own work, missions, trades, gifts, and the error of the estimates.
  let other=null;
  if(Number.isFinite(current.wealth)){
    other=current.wealth-total(earned)+total(spent);
    if(other<0)spent.push(['Everything else',-other]);else earned.push(['Everything else',other]);
  }
  return {fight,factories,other,earned,spent,income:total(earned),cost:total(spent),net:total(earned)-total(spent),missing:[...missing],gearKnown:Boolean(gear)};
}

/* ---------- Page ---------- */
function trLeft(iso){
  const minutes=Math.max(0,Math.ceil((new Date(iso)-Date.now())/60000)),hours=Math.floor(minutes/60);
  return hours?hours+'h '+minutes%60+'m':minutes+'m';
}
function trClock(iso){return new Date(iso).toLocaleString('en-GB',{weekday:'short',hour:'2-digit',minute:'2-digit'});}

function renderTrackerStart(){
  renderPlayerGate('Type your WarEra username to see your damage today and during your pill.',id=>cgo('/tracker?id='+encodeURIComponent(id)));
}

async function loadTracker(id){
  const view=++viewId;let choice=null,timer=null,market,company,redraw=()=>{};
  moduleContent.replaceChildren(ce('div','empty-state','Counting your damage…'));
  // Prices come on their own: the first time they can take a few seconds.
  getSuggestionData('/api/gear-market').catch(()=>null).then(prices=>{market=prices?.items?prices:null;if(view===viewId)redraw();});
  // The token saved in this browser adds the workers to the factories.
  const tokens=tokenBox({title:'Add your API token to count workers',player:()=>({id,username}),onLinked:loadFactories,onInput:()=>{if(!tokens.token)loadFactories();}});
  let username='',asked=0;
  async function loadFactories(){
    const token=tokens.token,run=++asked;let reply=null;
    try{
      const response=await fetch('/api/player-profile?view=factories&id='+encodeURIComponent(id)+(token?'&t=1':''),{headers:{Accept:'application/json',...(token?{'x-warera-token':token}:{})}});
      if(response.ok)reply=await response.json();
    }catch{/* said in the report */}
    if(view!==viewId||run!==asked)return;
    company=reply?.factories?reply:company??null;
    if(token&&reply?.factories&&token===tokens.token){
      if(reply.workers==='ok'){saveToken(id,token);tokens.accept();}
      else{if(reply.workers!=='unavailable')saveToken(id,'');tokens.reject(TOKEN_PROBLEMS[reply.workers]);}
    }
    redraw();
  }
  tokens.fill(id);tokens.node.open=Boolean(tokens.token);loadFactories();
  async function load(first){
    if(!first&&(document.hidden||document.activeElement===tokens.input))return;   // not while a token is typed
    try{
      const response=await fetch('/api/war-overview?view=session&user='+encodeURIComponent(id),{headers:{Accept:'application/json'}});
      const data=await response.json();if(view!==viewId)return;if(!response.ok)throw new Error(data.error||'Could not load your damage.');
      username=data.player.username;if(first)savePlayer({id,username});
      // A pill that has ended since the last refresh leaves today.
      if(!data.windows[choice])choice='today';
      const draw=key=>{
        const focused=document.activeElement;choice=key;renderTracker(data,market,company,tokens.node,key,draw);
        if(tokens.node.contains(focused))focused.focus({preventScroll:true});
      };
      redraw=()=>draw(choice);redraw();
    }catch(error){
      if(view!==viewId||!first)return;   // a failed refresh keeps the last numbers
      clearInterval(timer);showToast(error.message||'Could not load your damage.');renderTrackerStart();
    }
  }
  timer=setInterval(()=>{if(view===viewId)load(false);else clearInterval(timer);},TR_REFRESH);
  await load(true);
}

function renderTracker(data,market,company,tokenNode,key,draw){
  const {player,windows}=data,current=windows[key],pill=windows.pill,focused=document.activeElement?.dataset?.window,foodFocused=document.activeElement?.id==='tr-food';
  const still=Boolean(moduleContent.querySelector('.tr-tabs'));   // a refresh does not play the bars again
  moduleContent.replaceChildren();
  const top=ce('section','co-panel co-top co-card'+(still?' tr-still':'')),head=ce('div','co-head'),identity=ce('div','build-profile-identity'),who=ce('div');
  who.append(ce('strong','',player.username||'Player'),WarEraAssets.playerRank(player.level,player.militaryRank,{bonus:player.rankBonusPercent}));
  identity.append(avatarImg(player.avatarUrl,'build-avatar'),who);
  head.append(identity,coButton('build-change-player','CHANGE PLAYER',()=>cgo('/tracker')));

  const tabs=ce('div','tr-tabs');tabs.setAttribute('role','group');tabs.setAttribute('aria-label','Time to count');
  [['today','Today'],['pill',pill?.state==='debuff'?'Last pill':'This pill']].forEach(([name,label])=>{
    const button=coButton('tr-tab',label,()=>draw(name));button.dataset.window=name;button.setAttribute('aria-pressed',String(name===key));
    if(!windows[name]){button.disabled=true;button.title='No pill in use right now';}
    tabs.append(button);
  });

  const hero=ce('section','co-hero co-card'),left=ce('div','co-hero-total'),big=ce('strong','co-count',formatWarDamage(current.damage));
  big.title=cfmt(current.damage);
  left.append(trTitle('Damage dealt','tracker'),big,ce('p','tr-when',trClock(current.from)+' to '+(key==='pill'&&pill.state==='debuff'?trClock(current.to):'now')));
  if(pill){
    const active=pill.state==='active',state=ce('span','tr-pill '+(active?'is-active':'is-debuff'));
    const icon=window.WarEraAssets?.itemIcon('cocain',{size:'sm',title:false,alt:''});if(icon)state.append(icon);
    state.append((active?'Pill active, ':'Pill debuff, ')+trLeft(pill.until)+' left');left.append(state);
  }else left.append(ce('span','tr-pill','No pill in use'));
  hero.append(left,trDaily(data.daily));

  const part=row=>row.damage/row.battle.total,sum=pick=>current.battles.reduce((total,row)=>total+pick(row),0);
  const split=current.battles.some(row=>part(row)<1),hits=Math.round(sum(row=>row.battle.hits*part(row)));
  const strip=ce('div','co-totals tr-totals'),tile=(label,value)=>{const n=ce('div','co-total co-card'),text=ce('div');text.append(ce('span','',label),ce('strong','',value));n.append(text);strip.append(n);};
  tile('Hits',(split?'≈ ':'')+cfmt(hits));
  tile('Damage per hit',hits?formatWarDamage(current.damage/hits):'—');
  tile('Health now',data.health?Math.floor(data.health.now)+' / '+cfmt(data.health.max):'—');
  tile('Food now',data.hunger?Math.floor(data.hunger.now)+' / '+cfmt(data.hunger.max):'—');
  top.append(head,tabs,trReport(data,market,company,tokenNode,key,()=>draw(key)),hero,strip);
  if(current.unsure)top.append(coNote('Up to '+formatWarDamage(current.unsure)+' of this may be from outside this time. You fought in the same round before or after it, and the game only shows the round’s total.'));
  if(data.incomplete)top.append(coNote('Some battles did not load, so the real number may be higher.'));

  const list=ce('section','co-panel co-card tr-battles');list.append(trTitle('Battles you fought in','war'));
  if(!current.battles.length)list.append(ce('p','tr-empty','No damage in this time yet.'));
  current.battles.sort((a,b)=>b.damage-a.damage).forEach(row=>list.append(trBattle(row,current.damage)));
  if(current.battles.length)list.append(coNote('Gold is bounty and contract money. Gold, cases and items are for the whole battle.'));
  moduleContent.append(top,list);
  if(foodFocused)document.querySelector('#tr-food')?.focus({preventScroll:true});
  if(focused)tabs.querySelector('[data-window="'+focused+'"]')?.focus({preventScroll:true});
}

function trTitle(text,icon){const title=ce('h3','co-title'),picture=ce('span','ni ni-'+icon);picture.setAttribute('aria-hidden','true');title.append(picture,text);return title;}
// Profit or loss of the chosen time, with every part of it.
function trReport(data,market,company,tokenNode,key,redraw){
  const current=data.windows[key],over=key==='pill'&&current.state==='debuff',box=ce('section','tr-report co-card');
  const title=trTitle(over?'Pill report':key==='pill'?'This pill so far':key==='today'&&Number.isFinite(current.wealth)?'Everything today':'Profit and loss','war');
  if(market===undefined||company===undefined){box.append(title,ce('p','tr-empty','Counting your profit…'));return box;}
  if(!market){box.append(title,ce('p','tr-empty','Prices are unavailable right now, so profit cannot be counted. Try again later.'));return box;}
  let food='steak';try{food=localStorage.getItem('sheikhdom.food')||food;}catch{/* private mode */}
  if(food!=='none'&&!TR_FOODS[food])food='steak';
  const result=trResult(data,current,market,food,company),net=Math.round(result.net),loss=net<0;
  // Within 10% the estimated costs can flip the answer.
  const real=result.other!==null,close=!real&&Math.abs(net)<=Math.max(result.income,result.cost)*.1;
  if(!close&&net)box.classList.add(loss?'is-loss-card':'is-gain-card');
  const verdict=ce('div','tr-verdict'),lines=ce('div','tr-lines');
  verdict.append(title,ce('p','tr-word',real?(loss?'Your wealth is down':'Your wealth is up'):close?'Too close to call, about '+(loss?'down':'up'):loss?'You lost about':'You made a profit of about'),ce('strong','tr-net',cfmt(Math.abs(net))+' gold'),
    ce('p','tr-when','Earned '+cfmt(Math.round(result.income))+', spent '+cfmt(Math.round(result.cost))));
  if(result.factories!==null)verdict.append(ce('p','tr-when','Fighting '+coSigned(result.fight,0)+', factories '+coSigned(result.factories,0)+(real?', everything else '+coSigned(result.other,0):'')));
  const live=current.battles.filter(row=>row.battle.isActive).length;
  if(live)verdict.append(ce('p','tr-when',(live===1?'1 battle is':live+' battles are')+' still live, so you may win more items.'));
  [['Earned',result.earned,result.income],['Spent',result.spent,result.cost]].forEach(([name,list,total])=>{
    const table=ce('dl','tr-table'),row=(label,value,cls)=>{const line=ce('div',cls||'');line.append(ce('dt','',label),ce('dd','',cfmt(value)));table.append(line);};
    list.forEach(([label,value])=>row(label,value));row(name,total,'is-total');lines.append(table);
  });
  const pick=ce('label','tr-food','Food you eat '),select=ce('select');select.id='tr-food';
  [...Object.entries(TR_FOODS).map(([code,[name]])=>[code,name]),['none','No food']].forEach(([code,name])=>{const option=ce('option','',name);option.value=code;option.selected=code===food;select.append(option);});
  select.addEventListener('change',()=>{try{localStorage.setItem('sheikhdom.food',select.value);}catch{/* private mode */}redraw();});
  pick.append(select);
  box.append(verdict,lines,pick);
  if(real){
    const link=ce('a','','See every day');link.href='/player?id='+encodeURIComponent(data.player.id);
    link.addEventListener('click',event=>{if(!isPlainClick(event))return;event.preventDefault();cgo(link.getAttribute('href'));window.scrollTo({top:0});});
    box.append(coNote('The total is the game’s own count: how much your coins, items, gear and factories changed in value today. When market prices move it changes too, even if you did nothing. The game does not refresh it every minute. ',link),
      coNote('Everything else: your own work, missions, market trades, gifts, changes in market prices and any other gold in or out. They are counted together, not one by one.'));
  }else box.append(coNote(key==='today'?'Your wealth did not load, so only fighting and factories are counted.':'Only fighting and factories are counted here, because the game saves your wealth once a day. Press Today to count everything.'));
  box.append(coNote('Fighting is an estimate. Earned items and cases are counted at today’s market price. Ammo, gear wear and food are worked out from your hits and the gear you wear now, because the game does not show what you really used.'));
  if(!company)box.append(coNote('Your factories did not load, so they are not counted.'));
  else if(company.factories.length&&company.workers!=='ok')box.append(coNote('Factories: only the engines are counted. Add your API token to count your workers and their wages.'));
  if(!result.gearKnown)box.append(coNote('Your gear did not load, so its cost is not counted.'));
  if(result.missing.length)box.append(coNote('Not counted, because there is no price: '+result.missing.join(', ')+'.'));
  if(company?.factories.length)box.append(tokenNode);
  return box;
}

function trSide(side,won){
  const n=ce('span','tr-side');n.append(side.countryCode||!side.avatarUrl?cflagNode(side.countryCode):cimg(side.avatarUrl,side.countryName),ce('b','',side.countryName||'Unknown'));if(won)n.append(ce('em','is-won','WON'));return n;
}
function trBattle({battle,damage},total){
  const link=ce('a','tr-battle'),sides=ce('span','tr-sides'),bar=ce('span','tr-bar'),fill=ce('i'),facts=ce('span','tr-facts'),items=ce('span','tr-items');
  link.href='/war?battle='+encodeURIComponent(battle.id);
  link.addEventListener('click',event=>{if(!isPlainClick(event))return;event.preventDefault();cgo(link.getAttribute('href'));window.scrollTo({top:0});});
  sides.append(trSide(battle.attacker,battle.winner==='attacker'),ce('small','','vs'),trSide(battle.defender,battle.winner==='defender'));if(battle.isActive)sides.append(ce('em','','LIVE'));
  fill.style.width=damage/total*100+'%';bar.append(fill);
  const cases=battle.case1+battle.case2;
  facts.append(ce('span','',cfmt(battle.gold)+' gold'),ce('span','',cfmt(cases)+(cases===1?' case':' cases')));
  battle.items.forEach(({code})=>{const icon=window.WarEraAssets?.itemIcon(code,{size:'sm',alt:code});if(icon)items.append(icon);});
  link.append(sides,ce('strong','',formatWarDamage(damage)),bar,facts,items);
  return link;
}

// Damage of each day (UTC, as the game counts days).
function trDaily(days){
  const box=ce('div','co-chart'),plot=ce('div','co-columns tr-days'),high=Math.max(1,...days.map(day=>day.damage));
  box.append(trTitle('Damage per day','stats'));
  if(!days.length){box.append(ce('p','tr-empty','No daily history for this player.'));return box;}
  days.forEach((day,i)=>{
    const column=ce('div','co-column'),area=ce('span','co-column-area'),bar=ce('i'),number=ce('b','',formatWarDamage(day.damage)),size=day.damage/high*100;
    area.style.setProperty('--i',i);bar.style.cssText='height:'+size+'%;bottom:0';number.style.bottom='calc('+size+'% + 4px)';
    const today=day.day===new Date().toISOString().slice(0,10);
    area.append(bar,number);column.append(area,ce('span','co-column-name',today?'Today':new Date(day.day).toLocaleDateString('en-GB',{day:'numeric',month:'short',timeZone:'UTC'})));plot.append(column);
  });
  box.append(plot,ce('p','tr-when','A day starts at 00:00 UTC.'));return box;
}
