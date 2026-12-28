// One player's page (/player?id=…). Loaded after country.js and before app.js, and uses the helpers of alliance.js, country.js and app.js.
// The page opens with /api/player-profile?id=…; the numbers by day (&view=stats) and the wars (&view=wars) load after it.

const PL_STATS={attack:['Attack','attack'],criticalChance:['Critical chance','criticalChance','%'],criticalDamages:['Critical damage','criticalDamages','%'],armor:['Armor','armor','%'],dodge:['Dodge','dodge','%'],precision:['Precision','precision','%'],production:['Production','production']};
const PL_WEALTH=[['companies','Factories','ember'],['items','Items','leaf'],['money','Coins','gold'],['equipments','Gear','sky'],['weapons','Weapons','violet']];
const plSigned=value=>(value>0?'+':value<0?'−':'')+alCompact(Math.abs(value));
const plTime=ms=>{const minutes=Math.max(1,Math.round(ms/60000)),hours=Math.floor(minutes/60);return hours?hours+'h '+minutes%60+'m':minutes+'m';};
const plShort=value=>Math.abs(value)<100&&!Number.isInteger(value)?String(Math.round(value*10)/10):alCompact(value);

// ---- The top: who it is, health, hunger and the pill ----
function plHero(profile){
  const hero=ce('header','pp-hero'),who=ce('div','pp-who'),frame=ce('div','pp-avatar'+(profile.isActive?' is-active':'')),text=ce('div','pp-name'),chips=ce('div','cn-chips');
  if(/^https:\/\//i.test(profile.avatarUrl??'')){const glow=avatarImg(profile.avatarUrl,'pp-glow');glow.loading='eager';hero.append(glow);}
  frame.append(avatarImg(profile.avatarUrl));
  const name=ce('h2','',profile.username||'Player profile');name.dir='auto';
  text.append(name,WarEraAssets.playerRank(profile.level,profile.militaryRank,{bonus:profile.rankBonusPercent}),chips);who.append(frame,text);
  const country=profile.countryId?alLink('/country?id='+encodeURIComponent(profile.countryId),'cn-chip'):ce('span','cn-chip');
  country.append(cflagNode(profile.countryCode),ce('span','',profile.countryName||'Country unavailable'));chips.append(country);
  if(profile.muId){const unit=alLink('/military-units?id='+encodeURIComponent(profile.muId),'cn-chip'),label=ce('span','',profile.muName||'Military unit');label.dir='auto';unit.append(cimg(profile.muImage,profile.muName),label);chips.append(unit);}
  const status=ce('span','cn-chip pp-status'+(profile.isActive?' is-active':''));status.title='WarEra activity flag · not a real-time presence indicator';
  status.append(ce('i'),ce('span','',profile.isActive===true?'Active recently':profile.isActive===false?'Inactive':'Status unavailable'));chips.append(status);
  const vitals=ce('div','pp-vitals');hero.append(who,vitals);
  const draw=(health,hunger,pill)=>{
    vitals.replaceChildren(plBar('health','rose','Health',health),plBar('hunger','gold','Hunger',hunger));
    if(pill)vitals.append(plPillNow(pill));
  };
  const bar=skill=>skill&&{now:skill.currentBarValue,max:skill.total,perHour:skill.hourlyBarRegen};
  draw(bar(profile.skills?.health),bar(profile.skills?.hunger));
  return {hero,draw};
}

function plBar(icon,tone,label,bar){
  const host=ce('div','pp-bar is-'+tone),head=ce('div','pp-bar-head'),track=ce('div','pp-track'),fill=ce('i'),foot=ce('div','pp-bar-foot'),known=Number.isFinite(bar?.now)&&bar.max>0;
  const share=known?Math.min(1,Math.max(0,bar.now/bar.max)):0,value=ce('strong','',known?plShort(bar.now)+' / '+plShort(bar.max):'—');value.dir='ltr';
  head.append(ce('span','',label),value);fill.style.width=share*100+'%';track.append(fill);
  track.setAttribute('role','meter');track.setAttribute('aria-label',label);track.setAttribute('aria-valuemin',0);track.setAttribute('aria-valuemax',bar?.max??0);track.setAttribute('aria-valuenow',bar?.now??0);
  if(known){
    if(bar.perHour>0)foot.append(ce('span','','+'+plShort(bar.perHour)+' per hour'));
    foot.append(ce('span','',share>=1?'Full':bar.perHour>0?'Full in about '+plTime((bar.max-bar.now)/bar.perHour*3600000):''));
    if(share<.25)host.classList.add('is-low-bar');
  }
  const body=ce('div','pp-bar-body');body.append(head,track,foot);host.append(cnIcon(icon,tone),body);
  return host;
}

function plPillImage(){const img=ce('img');img.src='https://media.warera.io/images/itemsv2/cocain.webp?v=4';img.alt='';img.referrerPolicy='no-referrer';img.onerror=()=>img.replaceWith(buildSkillIcon('pill'));return img;}
function plPillNow({now}){
  const left=now?Date.parse(now.until)-Date.now():0,state=left>0?now.state:'none',host=ce('div','pp-pill-now is-'+state),text=ce('div');
  text.append(ce('strong','',state==='active'?'On a pill':state==='debuff'?'Weak after a pill':'No pill now'),
    ce('span','',state==='active'?'+60% attack, ends in '+plTime(left):state==='debuff'?'−60% attack, ends in '+plTime(left):'Attack is normal'));
  host.append(plPillImage(),text);
  return host;
}

// ---- The six numbers ----
function plTiles(){
  const host=ce('div','cn-tiles');
  return {host,draw({ranks,damage,bounty,contracts,wealth}){
    host.replaceChildren();
    const tile=(icon,tone,key,label,values)=>{
      const {value,rank,rankBefore}=ranks[key],card=ce('article','cn-tile is-'+tone),number=ce('strong','',cnNumber(value)),head=ce('div','cn-tile-head');number.dir='ltr';if(value)number.title=cfmt(value);
      head.append(cnIcon(icon,tone));
      if(rank){
        const place=ce('span','cn-rank'+(rank<=100?' is-top':'')),spot=ce('b','','#'+rank.toLocaleString('en')),moved=rankBefore?rankBefore-rank:0;spot.dir='ltr';if(rank<=100)place.append(buildSkillIcon('trophy'));place.append(spot);place.title='World rank';
        const side=ce('div','pp-rank');side.append(place);
        if(moved){const move=ce('small',moved>0?'is-up':'is-down',(moved>0?'▲ ':'▼ ')+Math.abs(moved).toLocaleString('en'));move.dir='ltr';move.title='Places in 7 days';side.append(move);}
        head.append(side);
      }
      card.append(head,number,ce('span','cn-tile-label',label));
      if(values?.length>2){const line=ce('div','cn-tile-line'),low=Math.min(...values,0);line.append(alCurveSvg(values.map(value=>value-low),(Math.max(...values)-low)*1.1||1,'cn-line'));card.append(line);}
      host.append(card);
    };
    const values=rows=>rows?.map(row=>row.value);
    tile('swords','fire','damage','Total damage',values(damage));
    tile('fire','rose','weeklyDamage','Damage this week');
    tile('wallet','leaf','wealth','Wealth',values(wealth));
    tile('bounty','gold','bounty','Bounty earned',values(bounty));
    tile('contract','violet','contracts','Contracts earned',values(contracts));
    tile('chest','sky','cases','Cases opened');
  }};
}

// ---- Gear ----
function plGear(profile){
  const items=(Array.isArray(profile.equipment)?profile.equipment:[]).filter(item=>item?.code);if(!items.length)return null;
  const part=cnSection('gear','sky','EQUIPPED GEAR','What the player wears now, and how much of each piece is left.'),grid=ce('div','pp-gear');
  items.forEach(item=>{
    const icon=WarEraAssets.itemIcon(item.code,{size:'lg',rarity:item.rarity,alt:'',title:false});if(!icon)return;
    const rarity=WarEraAssets.rarityOf(item.code,item.rarity)||'common',card=ce('article','pp-item is-'+rarity),stats=ce('div','pp-item-stats');
    const title=item.slot==='ammo'||item.slot==='weapon'?WarEraAssets.label(item.code):item.slot||WarEraAssets.label(item.code);
    for(const [key,value] of Object.entries(item.skills??{})){const known=PL_STATS[key];if(!known||!Number.isFinite(value))continue;const line=ce('span');line.title=known[0];line.append(buildSkillIcon(known[1]),ce('b','',value+(known[2]??'')));stats.append(line);}
    card.append(icon,ce('strong','',title.replace(/^./,letter=>letter.toUpperCase())),ce('small','',rarity.replace(/^./,letter=>letter.toUpperCase())),stats);
    if(Number.isFinite(item.state)&&item.maxState>0){const share=item.state/item.maxState,track=ce('div','pp-wear'+(share<.25?' is-low-bar':'')),fill=ce('i');fill.style.width=share*100+'%';track.title='Condition '+Math.round(share*100)+'%';track.append(fill);card.append(track,ce('span','pp-wear-text',Math.round(share*100)+'%'));}
    grid.append(card);
  });
  part.body.replaceChildren(grid);
  return part;
}

// ---- Columns made of parts, above and under a zero line ----
// rows: [{day, open, parts: [number]}]; series: [{label, tone(value)}], one for each part.
function plColumns(rows,series){
  const up=Math.max(...rows.map(row=>row.parts.reduce((sum,value)=>sum+Math.max(value,0),0)),0),down=Math.max(...rows.map(row=>row.parts.reduce((sum,value)=>sum-Math.min(value,0),0)),0),most=Math.max(up,down)||1;
  const unit=10**Math.floor(Math.log10(most)),step=[.2,.25,.5,1,2,2.5,5].map(x=>x*unit).find(x=>(up+down)/x<=5)??5*unit,high=Math.ceil(up/step)*step||(down?0:step),low=-Math.ceil(down/step)*step,range=high-low,y=value=>(value-low)/range*100;
  const chart=ce('div','al-chart pp-chart'),plot=ce('div','al-plot'),tip=ce('div','al-tip'),columns=ce('div','al-columns'),axis=ce('div','al-axis'+(rows.length>10?' is-tight':'')),every=Math.ceil(rows.length/7);chart.dir='ltr';tip.hidden=true;
  for(let value=low;value<=high+step/2;value+=step){const line=ce('span','al-grid'+(Math.abs(value)<step/2?' is-zero':''),Math.abs(value)<step/2?'0':low<0?plSigned(value):plShort(value));line.style.bottom=y(value)+'%';plot.append(line);}
  const show=(column,row)=>{
    tip.replaceChildren(ce('span','',alDay(row.day,{weekday:'long',day:'numeric',month:'long'})));
    row.parts.forEach((value,index)=>{const line=ce('span','pp-tip-line'),number=ce('b','',low<0?plSigned(value):plShort(value));line.append(ce('i','is-'+series[index].tone(value)),ce('span','',series[index].label),number);tip.append(line);});
    if(row.open)tip.append(ce('span','','Today so far'));tip.hidden=false;
    const half=tip.offsetWidth/2,centre=column.offsetLeft+column.offsetWidth/2+columns.offsetLeft;
    tip.style.left=Math.min(Math.max(centre,half),plot.offsetWidth-half)+'px';tip.style.bottom='calc('+y(row.parts.reduce((sum,value)=>sum+Math.max(value,0),0))+'% + 10px)';
  };
  rows.forEach((row,index)=>{
    const column=ce('button','al-column'+(row.open?' is-open':''));column.type='button';
    column.setAttribute('aria-label',alDay(row.day)+' · '+row.parts.map((value,at)=>series[at].label+' '+(low<0?plSigned(value):plShort(value))).join(' · '));
    let top=0,under=0;
    row.parts.forEach((value,at)=>{
      if(!value)return;
      const bar=ce('i','is-'+series[at].tone(value)+(value<0?' is-under':'')),size=Math.abs(value);
      bar.style.bottom=y(value<0?under-size:top)+'%';bar.style.height=size/range*100+'%';bar.style.animationDelay=Math.min(index*18,500)+'ms';
      if(value<0)under-=size;else top+=size;
      column.append(bar);
    });
    for(const type of ['mouseenter','focus','click'])column.addEventListener(type,()=>show(column,row));
    column.addEventListener('blur',()=>{tip.hidden=true;});columns.append(column);
    const place=rows.length-1-index,label=ce('span',place%(every*2)?'is-minor':'',place%every?'':alDay(row.day));label.dir='auto';axis.append(label);
  });
  columns.addEventListener('mouseleave',()=>{tip.hidden=true;});
  plot.append(columns,tip);chart.append(plot,axis);
  return chart;
}
function plLegend(items){const list=ce('ul','cn-legend');items.forEach(([tone,label,value])=>{const item=ce('li');item.append(ce('i','is-'+tone),ce('span','',label));if(value!==undefined)item.append(ce('b','',value));list.append(item);});return list;}

// ---- Bounties and contracts ----
function plEarned(part,{bounty,contracts,today}){
  if(!bounty&&!contracts){part.body.replaceChildren(ce('p','al-empty','This part could not be loaded. Try again in a minute.'));return;}
  // A day counts when at least one of the two is saved.
  const days=[...new Set([...(bounty??[]),...(contracts??[])].map(row=>row.day))].sort(),of=rows=>new Map((rows??[]).map(row=>[row.day,row.value])),first=of(bounty),second=of(contracts);
  const rows=days.map(day=>({day,open:day===today,parts:[first.get(day)??0,second.get(day)??0]}));
  if(!rows.some(row=>row.parts[0]||row.parts[1])){part.body.replaceChildren(ce('p','al-empty','No bounty or contract money in the last 30 days.'));return;}
  const sum=index=>rows.reduce((total,row)=>total+row.parts[index],0),both=row=>row.parts[0]+row.parts[1],best=rows.reduce((top,row)=>both(row)>both(top)?row:top),paid=rows.filter(both).length,total=sum(0)+sum(1);
  const chart=ce('div'),share=ce('div','cn-split');
  [['gold',sum(0)],['violet',sum(1)]].forEach(([tone,value])=>{if(!value)return;const block=ce('i','is-'+tone,value/total>=.09?Math.round(value/total*100)+'%':'');block.style.flexGrow=value;share.append(block);});
  part.body.replaceChildren(cnFigures([
    ['Bounties in '+rows.length+' days',plShort(sum(0)),'coins'],['Contracts in '+rows.length+' days',plShort(sum(1)),'coins'],
    ['Best day',plShort(both(best)),alDay(best.day)],['Days with war money',paid+' / '+rows.length]
  ]),share,plLegend([['gold','Bounties'],['violet','Contracts']]),chart);
  cnRange(part.tools,days=>chart.replaceChildren(plColumns(rows.slice(-days),[{label:'Bounties',tone:()=>'gold'},{label:'Contracts',tone:()=>'violet'}])))(30);
}

// ---- Money won or lost each day ----
function plMoney(part,{wealth,wealthParts,today,ranks}){
  if(!wealth?.length){part.body.replaceChildren(ce('p','al-empty','WarEra has no saved days for this player yet.'));return;}
  const full=wealth.filter(row=>row.day!==today),now=wealth.find(row=>row.day===today),week=full.slice(-7),won=full.filter(row=>row.value>0).length,lost=full.filter(row=>row.value<0).length,chart=ce('div');
  const figure=(label,value,note)=>[label,value===undefined?'—':plSigned(value),note,value];
  const record=ce('div','pp-winlose'),bar=ce('div','pp-winlose-bar');
  [['leaf','up',won,'winning days'],['rose','down',lost,'losing days']].forEach(([tone,icon,count,label])=>{const box=ce('div','is-'+tone),text=ce('span');text.append(ce('strong','',count),document.createTextNode(' '),ce('span','',label));box.append(cnIcon(icon,tone),text);record.append(box);const fill=ce('i','is-'+tone);fill.style.flexGrow=count;if(count)bar.append(fill);});
  record.firstChild.after(bar);
  const figures=cnFigures([
    figure('Today so far',now?.value,now?now.value<0?'Losing':now.value>0?'Winning':'No change':''),
    week.length&&figure('Last '+week.length+' full days',cnSum(week),'coins'),
    full.length&&figure('Daily average',cnSum(full)/full.length,alCount(full.length,'over 1 day','over {} days')),
    full.length&&['Best and worst day',plSigned(Math.max(...full.map(row=>row.value)))+' / '+plSigned(Math.min(...full.map(row=>row.value))),'coins']
  ]);
  figures.querySelectorAll('.cn-figure').forEach((box,index)=>{const value=[now?.value,cnSum(week),full.length?cnSum(full):0][index];if(value)box.classList.add(value>0?'is-win':'is-loss');});
  part.body.replaceChildren(record,figures,chart);
  if(wealthParts&&ranks.wealth.value){
    const parts=PL_WEALTH.map(([key,label,tone])=>({label,tone,value:wealthParts[key]})).filter(row=>row.value>0),total=parts.reduce((sum,row)=>sum+row.value,0),host=ce('div','cn-treasury'),head=ce('div','cn-treasury-head'),split=ce('div','cn-split'),amount=ce('strong','',alCompact(total));amount.dir='ltr';
    head.append(cnIcon('wallet','gold'),ce('span','','What the wealth is made of'),amount);
    parts.forEach(({label,tone,value})=>{const block=ce('i','is-'+tone,value/total>=.09?Math.round(value/total*100)+'%':'');block.style.flexGrow=value;block.title=label;split.append(block);});
    host.append(head,split,plLegend(parts.map(({label,tone,value})=>[tone,label,alCompact(value)])));part.body.append(host);
  }
  cnRange(part.tools,days=>chart.replaceChildren(plColumns(wealth.slice(-days).map(row=>({day:row.day,open:row.day===today,parts:[row.value]})),[{label:'Change',tone:value=>value<0?'rose':'leaf'}])))(30);
}

// ---- Pills ----
function plPills(part,{pill,today}){
  const {now,hours,days,since}=pill,count=state=>days.filter(row=>row.state===state).length,taken=count('taken'),none=days.filter(row=>row.state==='none'&&row.day!==today).length,unknown=count('unknown'),known=taken+none;   // today is not over
  const layout=ce('div','pp-pills'),left=ce('div','pp-pill-side'),ring=ce('div','cn-ring'),centre=ce('div','cn-ring-centre'),left_=now?Date.parse(now.until)-Date.now():0,state=left_>0?now.state:'none';
  // The ring empties as the boost or the weakness runs out.
  const whole=(state==='active'?hours.buff:hours.debuff)*3600000,share=state==='none'?0:Math.min(1,left_/whole);
  centre.append(plPillImage(),ce('strong','',state==='none'?'—':plTime(left_)),ce('span','',state==='active'?'left of the boost':state==='debuff'?'left of the weakness':'No pill now'));
  ring.append(cnRing([{tone:state==='active'?'on':'low',value:share},{tone:'rest',value:1-share}],1),centre);left.append(ring);
  if(known){const rate=ce('p','cn-took');rate.append(ce('strong','',taken+' / '+known),ce('span','','known days with a pill'));left.append(rate);}
  const right=ce('div'),grid=ce('div','pp-days');
  days.forEach((row,index)=>{
    const open=row.day===today,cell=ce('div','pp-day is-'+row.state+(open?' is-today':'')),when=row.at.map(at=>new Date(at).toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'})).join(', ');
    const label=row.state==='taken'?'Took a pill at '+when:row.state==='none'?(open?'No pill yet today':'No pill'):'Not known';
    cell.title=alDay(row.day)+' · '+label;cell.style.animationDelay=index*22+'ms';
    const capsule=ce('span','pp-capsule');if(row.state==='unknown')capsule.textContent='?';
    cell.append(ce('small','',alDay(row.day)),capsule,ce('b','',row.state==='taken'?when:row.state==='none'?'None':''));grid.append(cell);
  });
  right.append(plLegend([['on','Took a pill',taken],['off','No pill',none],['unknown','Not known',unknown]]),grid);
  layout.append(left,right);part.body.replaceChildren(layout);
  if(unknown)part.body.append(ce('p','pp-hint',since?'WarEra keeps no history of pills. This site saves them by itself for every player of the game, since '+alDay(since.slice(0,10))+'.':'WarEra keeps no history of pills. Saving them for every player has not started yet.'));
}

// ---- Wars ----
const PL_WAR={war:'War',resistance:'Revolt',civilWar:'Civil war',tournament:'Tournament'};
function plWar(war,top){
  const card=alLink('/war?battle='+encodeURIComponent(war.id),'pp-war'+(war.isActive?' is-live':'')),sides=ce('div','pp-war-sides'),numbers=ce('div','pp-war-numbers'),track=ce('div','al-member-track'),fill=ce('i');
  const side=key=>{const {countryName,countryCode,avatarUrl}=war[key],box=ce('div',war.winner===key?'is-winner':'');box.append(avatarUrl?cimg(avatarUrl,countryName):cflagNode(countryCode),ce('strong','',countryName||'Country unavailable'));if(war.winner===key){const cup=buildSkillIcon('trophy');box.append(cup);}return box;};
  const score=ce('b','',war.attacker.rounds+' : '+war.defender.rounds);score.dir='ltr';score.title='Rounds won';sides.append(side('attacker'),score,side('defender'));
  const meta=ce('div','pp-war-meta');if(war.isActive)meta.append(ce('i','al-live-dot'));meta.append(ce('span','',war.isActive?'Running now':alDay(war.firstHitAt.slice(0,10))),ce('span','',PL_WAR[war.type]||'War'));
  const number=(icon,tone,value,label)=>{const box=ce('div','is-'+tone),text=ce('b','',value);box.title=label;box.append(buildSkillIcon(icon),text,ce('span','',label));numbers.append(box);};
  number('fire','fire',alCompact(war.damage),'Damage');number('swords','sky',war.hits.toLocaleString('en'),'Hits');
  if(war.bounty>=.05)number('bounty','gold',plShort(war.bounty),'Bounty');
  if(war.contract>=.05)number('contract','violet',plShort(war.contract),'Contract');
  if(war.cases)number('chest','leaf',war.cases,'Cases');
  fill.style.width=war.damage/top*100+'%';track.append(fill);card.append(meta,sides,track,numbers);
  if(war.loot.length){const loot=ce('div','pp-loot');war.loot.slice(0,6).forEach(code=>{const icon=WarEraAssets.itemIcon(code,{alt:'',title:WarEraAssets.label(code).replace(/\d$/,'')});if(icon)loot.append(icon);});card.append(loot);}
  return card;
}

// Reads the battles of two weeks a few pages at a time and draws again after each answer.
async function plWars(part,url,view){
  const wars=[];let cursor=null,missing=0,checked=0,first=true,open=false;
  const draw=done=>{
    wars.sort((a,b)=>b.isActive-a.isActive||b.firstHitAt.localeCompare(a.firstHitAt));
    const sum=key=>wars.reduce((total,war)=>total+war[key],0),strip=ce('div','cn-record'),status=ce('p','cn-pill-status',done?'':'Looking through the battles… '+checked);
    [['swords','fire',wars.length,'wars in 14 days'],['fire','rose',alCompact(sum('damage')),'damage in them'],['coin','gold',plShort(sum('bounty')+sum('contract')),'coins paid'],['chest','leaf',sum('cases'),'cases won']].forEach(([icon,tone,value,label])=>{const box=ce('div','cn-record-item'),text=ce('div');text.append(ce('strong','',value),ce('span','',label));box.append(cnIcon(icon,tone),text);strip.append(box);});
    if(!wars.length){part.body.replaceChildren(ce('p',done?'al-empty':'al-loading',done?missing?'This part could not be loaded. Try again in a minute.':'No war in the last 14 days.':'Looking through the battles… '+checked));return;}
    const top=Math.max(...wars.map(war=>war.damage)),grid=ce('div','pp-wars'),cards=wars.map(war=>plWar(war,top));grid.append(...cards);
    const fold=alFold(grid,cards,6);fold.classList.toggle('is-first',first);first=false;
    const more=fold.querySelector('.al-more');if(more){if(open)more.click();more.addEventListener('click',()=>{open=!open;});}
    part.body.replaceChildren(strip,fold);if(!done)part.body.append(status);
    if(done&&missing)part.body.append(ce('p','al-empty','Some battles did not load, so the real total is higher.'));
  };
  try{
    do{
      const response=await fetch(url+'&view=wars'+(cursor?'&cursor='+encodeURIComponent(cursor):'')),body=await response.json();if(view!==viewId)return;
      if(!response.ok)throw new Error(body.error);
      const seen=new Set(wars.map(war=>war.id));wars.push(...body.items.filter(war=>!seen.has(war.id)));missing+=body.missing;checked+=body.checked;cursor=body.nextCursor;draw(!cursor);
    }while(cursor);
  }catch{if(view===viewId){missing++;draw(true);}}
}

async function renderPlayerProfile(profile,view){
  const url='/api/player-profile?id='+encodeURIComponent(profile.id),back=ce('button','action-button community-back','← BACK'),page=ce('div','cn-page pp-page');
  back.type='button';back.addEventListener('click',()=>cgo('/player'));
  const hero=plHero(profile),tiles=plTiles(),gear=plGear(profile);
  const damage=cnSection('fire','fire','DAMAGE PER DAY','The real damage of each day. A day ends at 00:00 UTC.');
  const earned=cnSection('bounty','gold','BOUNTIES AND CONTRACTS','Coins the wars paid this player each day.');
  const pills=cnSection('pill','rose','PILL DAYS','The days with a pill and the days without one.');
  const money=cnSection('wallet','leaf','WINNING OR LOSING MONEY','How much the wealth changed each day: coins, items, gear and factories at market price.');
  const wars=cnSection('swords','fire','WARS THE PLAYER FOUGHT IN','The battles of the last 14 days, the newest first.');
  page.append(hero.hero,tiles.host,...(gear?[gear.section]:[]),damage.section,earned.section,pills.section,money.section,wars.section);
  moduleContent.replaceChildren(back,page);cnReveal(page);
  plWars(wars,url,view);
  try{
    const response=await fetch(url+'&view=stats'),body=await response.json();if(view!==viewId)return;if(!response.ok)throw new Error(body.error);
    if(body.health)hero.draw(body.health,body.hunger,body.pill);
    tiles.draw(body);cnDays(damage,body.damage??[],body.today,{tone:'fire',unit:'',none:'WarEra has no saved days for this player yet.'});plEarned(earned,body);plPills(pills,body);plMoney(money,body);
  }catch{if(view===viewId)for(const part of [damage,earned,pills,money])if(part.body.querySelector('.al-loading'))part.body.replaceChildren(ce('p','al-empty','This part could not be loaded. Try again in a minute.'));}
}
