// Craft Profit (/craft): what a piece of gear costs to craft, what it sells for, and what to do with the piece that came out.
// Loaded after company.js and tracker.js, whose buttons, titles and tables it uses.

// Scraps and steel of one craft, from the game's own craft window (the public game config does not hold them).
// That is for a random piece of the rarity. Choosing the piece takes the same scraps and twice the steel.
const CR_COST={Common:[6,1],Uncommon:[18,2],Rare:[54,4],Epic:[162,8],Legendary:[486,16],Mythic:[1458,32]};
const CR_STATS={attack:'Attack',criticalChance:'Crit chance',criticalDamages:'Crit damage',armor:'Armor',precision:'Precision',dodge:'Dodge'};
const CR_SHOWN=10;
// What each case gives, in % from Common to Mythic.
// From the game's own case windows (the public game config does not hold them).
const CR_CASES={case1:['Basic case',[62,30,7.1,.85,.04,.01]],case2:['Elite case',[0,50,32,15,2.5,.5]]};
const CR_CASE_ASK={case1:'What can come out of a basic case?',case2:'What can come out of an Elite case?'};
const CR_CLOSE=.05;   // the prices are estimates, so a smaller difference is called even
const CR_MOST_CASES=1000;
const crWeight=item=>item.slot==='weapon'?30:14;
// The pieces of a rarity with the worth of every stat roll: its price, or its scraps when those are worth more.
const crPieces=(market,rarity,back)=>market.items.filter(item=>item.rarity===rarity&&item.price>0)
  .map(item=>({item,values:(item.rolls?.length?item.rolls.map(roll=>roll.at(-2)):[item.price]).map(price=>Math.max(price,back))}));

// Every craft the game offers: 36 chosen pieces and a random one for each rarity. null without scraps and steel prices.
// A new piece gives all its scraps back when dismantled, so no result is worth less than them and a craft never loses more than its steel.
// A random craft is a weapon 30% of the time: 102 of 355 Common and 126 of 427 Epic crafts in the game's log on 2027-01-01.
// shortcut: every stat value counts as equally likely; change it if the real odds are measured.
function crPlan(market){
  const {scraps,steel}=market.products??{};if(!(scraps>0&&steel>0))return null;
  const mean=values=>values.reduce((sum,value)=>sum+value,0)/values.length;
  return Object.entries(CR_COST).flatMap(([rarity,[needScraps,needSteel]])=>{
    const back=needScraps*scraps;
    const entry=(item,steelCount,results)=>{
      const share=results.reduce((sum,{item})=>sum+crWeight(item),0),mix=of=>results.reduce((sum,{item,values})=>sum+crWeight(item)*of(values),0)/share;
      const steelCost=steelCount*steel,cost=back+steelCost,average=mix(mean);
      return {key:item?.code??'random-'+rarity,rarity,item,scraps:needScraps,steel:steelCount,back,steelCost,cost,average,net:average-cost,
        chance:mix(values=>values.filter(value=>value>cost).length/values.length)};
    };
    const pieces=crPieces(market,rarity,back);
    if(!pieces.length)return [];
    return [...pieces.map(piece=>entry(piece.item,needSteel*2,[piece])),entry(null,needSteel,pieces)];
  });
}
// The price of one stat roll: {price, sales}; sales 0 is an estimate. null when it is not known.
function crRoll(item,stats){
  const roll=item.rolls?.find(roll=>stats.every((value,i)=>roll[i]===value));
  return roll?{price:roll.at(-2),sales:roll.at(-1)}:null;
}

// The best use of `owned` scraps: {sell, best}. An entry's net already counts its scraps at market price, so it is what one craft adds to selling them.
function crUse(plan,owned){
  const unit=plan[0].back/plan[0].scraps,sell=owned*unit;
  const options=plan.filter(entry=>entry.scraps<=owned).map(entry=>{
    const crafts=Math.floor(owned/entry.scraps);
    return {entry,crafts,steel:crafts*entry.steel,steelCost:crafts*entry.steelCost,left:owned-crafts*entry.scraps,total:sell+crafts*entry.net};
  });
  return {sell,best:options.sort((a,b)=>b.total-a.total)[0]??null};
}

// Opening a case or selling it closed: {price, average, drops:[{rarity, odds, average, back}], results:[[worth, chance]]}. null without its price or the scraps price.
function crCase(market,code){
  const price=market.products?.[code],scraps=market.products?.scraps;if(!(price>0&&scraps>0))return null;
  const results=[];
  const drops=Object.entries(CR_COST).flatMap(([rarity,[needScraps]],i)=>{
    const odds=CR_CASES[code][1][i],back=needScraps*scraps;if(!odds)return [];
    const pieces=crPieces(market,rarity,back),share=pieces.reduce((sum,{item})=>sum+crWeight(item),0);
    const own=pieces.length?pieces.flatMap(({item,values})=>values.map(value=>[value,crWeight(item)/share/values.length])):[[back,1]];
    own.forEach(([value,chance])=>results.push([value,chance*odds/100]));
    return [{rarity,odds,back,average:own.reduce((sum,[value,chance])=>sum+value*chance,0)}];
  });
  return {price,drops,results,average:results.reduce((sum,[value,chance])=>sum+value*chance,0)};
}
// The chance that opening `count` cases gives more than selling them. Adds the results up on a line from 0 to the selling price;
// a result between two steps is shared between them, which keeps the average exact.
function crCaseChance({price,results},count){
  const steps=1000,step=price*count/steps;
  let one=new Float64Array(steps+1),total=new Float64Array(steps+1);total[0]=1;
  for(const [value,chance] of results){
    const at=value/step,low=Math.floor(at);
    if(low<=steps)one[low]+=chance*(1-at+low);
    if(low<steps)one[low+1]+=chance*(at-low);
  }
  const add=(a,b)=>{const sum=new Float64Array(steps+1);for(let i=0;i<=steps;i++)if(a[i])for(let j=0;i+j<=steps;j++)sum[i+j]+=a[i]*b[j];return sum;};
  for(let left=count;left;left>>=1){if(left&1)total=add(total,one);if(left>1)one=add(one,one);}
  return Math.min(1,Math.max(0,1-total.reduce((sum,chance)=>sum+chance,0)));
}

/* ---------- Page ---------- */
const crMoney=value=>(Math.abs(value)<0.005?0:value).toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2});
const crSigned=value=>(value>=0.005?'+':'')+crMoney(value);
const crName=entry=>entry.item?entry.item.name:'Random '+entry.rarity;
const crTone=rarity=>'wa-r-'+rarity.toLowerCase();
function crArt(entry){
  const art=entry.item&&WarEraAssets.itemIcon(entry.item.code,{alt:' ',title:false});
  if(art)return art;
  const box=ce('span','wa-item cr-any '+crTone(entry.rarity),'?');box.setAttribute('aria-hidden','true');return box;
}
function crTable(lines){
  const table=ce('dl','tr-table');
  lines.forEach(([name,value,total])=>{const line=ce('div',total?'is-total':''),amount=ce('dd','',value);amount.dir='ltr';line.append(ce('dt','',name),amount);table.append(line);});
  return table;
}

async function loadCraft(){
  const view=++viewId;
  moduleContent.replaceChildren(ce('div','empty-state','Loading gear prices…'));
  let plan=null,market=null;
  try{market=await getSuggestionData('/api/gear-market');plan=crPlan(market);}catch{/* said below */}
  if(view!==viewId)return;
  if(!plan?.length){
    const box=ce('div','empty-state');box.append(ce('p','','Gear prices are unavailable right now. Try again later.'),coButton('build-secondary-button','TRY AGAIN',loadCraft));
    moduleContent.replaceChildren(box);return;
  }
  renderCraft(plan,market);
}

// One slim row: the case, how many, and the answer. What can come out stays folded.
function crCaseCard(market){
  const cases=Object.keys(CR_CASES).map(code=>[code,crCase(market,code)]).filter(([,value])=>value);if(!cases.length)return null;
  const card=ce('section','co-panel co-card cr-cases'),row=ce('div','cr-case-row'),kinds=ce('div','cr-case-kinds'),field=ce('label','cr-case-count'),input=ce('input'),answer=ce('div','cr-case-answer'),more=ce('details','cr-case-more'),drops=ce('div','cr-drops'),summary=ce('summary');
  let [code,chosen]=cases[0];
  kinds.setAttribute('role','group');kinds.setAttribute('aria-label','Case');answer.setAttribute('aria-live','polite');
  const buttons=cases.map(([key,value])=>{const button=coButton('cr-case','',()=>{code=key;chosen=value;draw();});mkTone(button,key).append(mkArt(key),ce('span','',CR_CASES[key][0]));kinds.append(button);return button;});
  input.type='number';input.min='1';input.max=CR_MOST_CASES;input.step='1';input.inputMode='numeric';input.value='10';field.append(ce('span','','How many'),input);
  function draw(){
    buttons.forEach((button,i)=>button.setAttribute('aria-pressed',String(cases[i][0]===code)));
    drops.replaceChildren(...chosen.drops.map(drop=>{
      const box=ce('div','cr-drop '+crTone(drop.rarity)),odds=ce('strong','',drop.odds+'%'),worth=ce('b','',crMoney(drop.average)),back=ce('b','',crMoney(drop.back)),lines=ce('dl');odds.dir=worth.dir=back.dir='ltr';
      for(const [label,value] of [['Average worth',worth],['Its scraps',back]]){const line=ce('div'),amount=ce('dd');amount.append(value);line.append(ce('dt','',label),amount);lines.append(line);}
      box.append(ce('span','',drop.rarity),odds,lines);return box;
    }));
    summary.textContent=CR_CASE_ASK[code];
    const count=Math.min(CR_MOST_CASES,Math.floor(Number(input.value)));
    if(!(count>0)){answer.className='cr-case-answer';answer.replaceChildren(ce('p','tr-empty','Type how many cases you have.'));return;}
    const sell=chosen.price*count,open=chosen.average*count,gap=open-sell,way=Math.abs(gap)<sell*CR_CLOSE?'even':gap>0?'open':'sell',chance=crCaseChance(chosen,count)*100;
    answer.className='cr-case-answer is-'+way;
    const verdict=ce('div','cr-verdict'),note=ce('small');
    note.textContent=way==='even'?'Opening is only a gamble':way==='sell'?'Opening loses about '+crMoney(-gap):'Opening gains about '+crMoney(gap);
    verdict.append(ce('strong','',way==='even'?'About the same':way==='sell'?'Sell them closed':'Open them'),note);
    const fact=(label,value)=>{const box=ce('span','cr-fact'),number=ce('b','',value);number.dir='ltr';box.append(ce('small','',label),number);return box;};
    answer.replaceChildren(verdict,fact('Sell closed',crMoney(sell)),fact('Open, on average','≈'+crMoney(open)),fact('Chance opening pays more',chance<1?'<1%':chance>99?'>99%':'≈'+Math.round(chance)+'%'));
  }
  input.addEventListener('input',draw);
  input.addEventListener('change',()=>{if(Number(input.value)>CR_MOST_CASES){input.value=CR_MOST_CASES;draw();}});
  more.append(summary,drops,ce('p','co-note','Sell a piece when its price is above its scraps, and dismantle it when it is not. The odds are the game’s own. Market tax is not counted.'));
  row.append(kinds,field,answer);card.append(trTitle('Open your cases or sell them?','market'),row,more);draw();
  return card;
}

function renderCraft(plan,market){
  const ranked=[...plan].sort((a,b)=>b.net-a.net);
  let chosen=ranked[0],filter=null,all=false;
  const picker=ce('section','co-panel co-card'),rarities=ce('div','tr-tabs cr-rarities'),pieces=ce('div','cr-pieces'),result=ce('div');
  const made=ce('section','co-panel co-card'),stock=ce('section','co-panel co-card'),list=ce('section','co-panel co-card');
  rarities.setAttribute('role','group');rarities.setAttribute('aria-label','Rarity');pieces.setAttribute('role','group');pieces.setAttribute('aria-label','Piece');
  const choose=entry=>{chosen=entry;drawPicker();drawResult();drawMade();};
  const press=(button,on)=>{button.setAttribute('aria-pressed',String(on));return button;};
  const keepFocus=(box,draw)=>{const at=[...box.children].indexOf(document.activeElement);draw();if(at>=0)box.children[at]?.focus({preventScroll:true});};

  function drawPicker(){
    keepFocus(rarities,()=>rarities.replaceChildren(...Object.keys(CR_COST).filter(rarity=>plan.some(entry=>entry.rarity===rarity)).map(rarity=>
      press(coButton('tr-tab '+crTone(rarity),rarity,()=>choose(plan.find(entry=>entry.rarity===rarity&&entry.item?.slot===chosen.item?.slot)??plan.find(entry=>entry.rarity===rarity))),rarity===chosen.rarity))));
    keepFocus(pieces,()=>pieces.replaceChildren(...plan.filter(entry=>entry.rarity===chosen.rarity).map(entry=>{
      const button=press(coButton('cr-piece','',()=>choose(entry)),entry===chosen);
      button.append(crArt(entry),ce('span','',entry.item?entry.item.slot==='weapon'?entry.item.name:entry.item.slot[0].toUpperCase()+entry.item.slot.slice(1):'Random'));return button;
    })));
  }

  function drawResult(){
    const field=ce('label','cr-field'),input=ce('input'),answer=ce('div');
    input.type='number';input.min='0';input.step='any';input.inputMode='decimal';input.value=chosen.average.toFixed(2);
    field.append(ce('span','','Selling price'),input,ce('small','','Starts at the average of recent sales. Type your own price.'));
    const draw=()=>{
      const price=Number(input.value),known=input.value!==''&&price>=0,net=price-chosen.cost,box=ce('div','tr-report co-card'+(known?net>=0?' is-gain-card':' is-loss-card':'')),left=ce('div'),lines=ce('div','tr-lines');
      const number=ce('strong','tr-net',known?crSigned(net):'—');number.dir='ltr';
      left.append(ce('p','tr-word',known?net>=0?'Craft it: you gain':'Don’t craft it: you lose':'Type a selling price'),number);
      lines.append(crTable([[cfmt(chosen.scraps)+' scraps',crMoney(chosen.back)],[cfmt(chosen.steel)+' steel',crMoney(chosen.steelCost)],['Cost to craft',crMoney(chosen.cost),true]]),
        crTable([['Sell above',crMoney(chosen.cost)],['Chance of profit','≈'+Math.round(chosen.chance*100)+'%'],['Most you can lose',crMoney(chosen.steelCost)]]));
      box.append(left,lines,ce('p','co-note','The stats are luck. If they come out bad, dismantle the new piece: all its scraps come back, and only the steel is lost.'));
      answer.replaceChildren(box);
    };
    input.addEventListener('input',draw);draw();
    result.replaceChildren(field,answer);
  }

  function drawMade(){
    made.replaceChildren(trTitle('What came out?','craft'));
    if(!chosen.item){made.append(ce('p','tr-empty','Choose the piece you got above, then its stats.'));return;}
    const item=chosen.item,keys=Object.keys(item.stats??{}),row=ce('div','cr-stats'),answer=ce('div');
    if(!item.rolls?.length||!keys.length){made.append(ce('p','tr-empty','Not enough recent sales to price the stats of this piece.'));return;}
    const selects=keys.map((key,i)=>{
      const field=ce('label','cr-field'),select=ce('select');
      select.append(new Option('Choose',''),...[...new Set(item.rolls.map(roll=>roll[i]))].sort((a,b)=>a-b).map(value=>new Option(value,value)));
      field.append(ce('span','',CR_STATS[key]??key),select);row.append(field);select.addEventListener('change',draw);return select;
    });
    function draw(){
      if(selects.some(select=>!select.value)){answer.replaceChildren(ce('p','tr-empty','Choose its stats to see if you should sell it or dismantle it.'));return;}
      const roll=crRoll(item,selects.map(select=>Number(select.value)));
      if(!roll){answer.replaceChildren(ce('p','tr-empty','Not enough recent sales to price the stats of this piece.'));return;}
      const sell=roll.price>chosen.back,best=Math.max(roll.price,chosen.back),box=ce('div','tr-report co-card '+(sell?'is-gain-card':'is-loss-card')),left=ce('div'),lines=ce('div','tr-lines'),number=ce('strong','tr-net',crMoney(best));
      number.dir='ltr';left.append(ce('p','tr-word',sell?'Sell it for about':'Dismantle it: its scraps are worth'),number);
      lines.append(crTable([['Selling price',(roll.sales?'':'≈')+crMoney(roll.price)],['Value of its scraps',crMoney(chosen.back)]]),
        crTable([['After the cost of choosing it',crSigned(best-chosen.cost)],['After the cost of a random craft',crSigned(best-(chosen.cost-chosen.steelCost/2))]]));
      box.append(left,lines,ce('p','co-note',roll.sales?'Median of recent sales with the same stats.':'Few recent sales have these stats, so this price is an estimate.'));
      answer.replaceChildren(box);
    }
    draw();made.append(ce('p','tr-empty',item.name),row,answer);
  }

  function drawStock(){
    const field=ce('label','cr-field'),input=ce('input'),answer=ce('div');
    input.type='number';input.min='0';input.step='1';input.inputMode='numeric';input.placeholder='500';
    field.append(ce('span','','Your scraps'),input);
    const draw=()=>{
      const owned=Math.floor(Number(input.value));
      if(!(owned>0)){answer.replaceChildren(ce('p','tr-empty','Type how many scraps you have: sell them, or craft with them?'));return;}
      const {sell,best}=crUse(plan,owned);
      if(!best){answer.replaceChildren(ce('p','tr-empty','Too few scraps for any craft. They sell for '+crMoney(sell)+'.'));return;}
      const craft=best.total>sell,box=ce('div','tr-report co-card '+(craft?'is-gain-card':'is-loss-card')),left=ce('div'),lines=ce('div','tr-lines'),number=ce('strong','tr-net',crMoney(Math.max(best.total,sell)));
      number.dir='ltr';left.append(ce('p','tr-word',craft?'Craft with them: you end up with about':'Sell them as they are for'),number);
      const choice=ce('p','cr-choice');choice.append(crArt(best.entry),ce('b','',crName(best.entry)),ce('span','','× '+cfmt(best.crafts)));
      left.append(ce('p','tr-empty',craft?'Best craft':'The best craft would be'),choice);
      lines.append(crTable([['Selling the scraps',crMoney(sell)],['Crafting, after the steel','≈'+crMoney(best.total)],['Difference',crSigned(best.total-sell),true]]),
        crTable([['Steel to buy',cfmt(best.steel)],['Price of the steel',crMoney(best.steelCost)],['Scraps left',cfmt(best.left)]]));
      box.append(left,lines,ce('p','co-note','Crafting is luck: at worst you lose the price of the steel.'));
      answer.replaceChildren(box);
    };
    input.addEventListener('input',draw);draw();
    stock.replaceChildren(trTitle('I have scraps','craft'),field,answer);
  }

  function drawList(){
    const rows=ranked.filter(entry=>!filter||entry.rarity===filter),tabs=ce('div','tr-tabs cr-rarities'),body=ce('div','cr-list');
    tabs.setAttribute('role','group');tabs.setAttribute('aria-label','Show');
    [null,...Object.keys(CR_COST)].forEach(rarity=>tabs.append(press(coButton('tr-tab '+(rarity?crTone(rarity):''),rarity??'All',()=>{filter=rarity;all=false;drawList();list.querySelector('[aria-pressed=true]').focus({preventScroll:true});}),rarity===filter)));
    rows.slice(0,all?rows.length:CR_SHOWN).forEach(entry=>{
      const row=coButton('cr-row','',()=>{choose(entry);picker.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion:reduce)').matches?'auto':'smooth'});}),name=ce('span','cr-name'),net=ce('strong',entry.net>=0?'is-up':'is-down',crSigned(entry.net));
      net.dir='ltr';name.append(ce('b','',crName(entry)));
      const fact=(label,value)=>{const box=ce('span','cr-fact'),number=ce('b','',value);number.dir='ltr';box.append(ce('small','',label),number);return box;};
      row.append(crArt(entry),name,fact('Cost',crMoney(entry.cost)),fact('Average sale',crMoney(entry.average)),fact('Chance of profit','≈'+Math.round(entry.chance*100)+'%'),fact('Most you can lose',crMoney(entry.steelCost)),net);
      body.append(row);
    });
    list.replaceChildren(trTitle('Best gear to craft now','craft'),ce('p','tr-empty','Average profit of one craft, best first. Press a row to open it above.'),tabs,body);
    if(rows.length>CR_SHOWN)list.append(coButton('build-secondary-button cr-more',all?'Show less':'Show all '+rows.length,()=>{all=!all;drawList();list.querySelector('.cr-more').focus({preventScroll:true});}));
    list.append(ce('p','co-note','An estimate. A random craft counts as 30% a weapon and 14% each other piece, as in the game’s latest crafts. Every stat value counts as equally likely, because the game does not publish those odds. Your country’s market tax on scraps and steel is not counted.'));
  }

  picker.append(trTitle('Should I craft it?','craft'),rarities,pieces,result);
  drawPicker();drawResult();drawMade();drawStock();drawList();
  const cases=crCaseCard(market);
  moduleContent.replaceChildren(...[cases,picker,made,stock,list].filter(Boolean));
}
