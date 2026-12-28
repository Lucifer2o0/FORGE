// One country's page (/country?id=…). Loaded after alliance.js and before app.js, and uses the helpers of both.
// The page opens with /api/community-country?id=…; the charts load after it, each from its own &view=.

const CN_GOVERNMENTS={plutocracy:'Plutocracy',federation:'Federation',autocracy:'Autocracy',republic:'Republic',homelandFront:'Homeland Front',provisional:'Provisional government'};
const CN_INCOME=[['employeeIncomeTax','Tax on workers','ember'],['development','Development','sky'],['strategicResourcesBonus','Strategic resources','violet'],['govType','Form of government','gold'],['managerIncomeTax','Tax on managers','leaf']];
const cnReduced=()=>matchMedia('(prefers-reduced-motion:reduce)').matches;
const cnNumber=value=>value===null||value===undefined?'—':alCompact(value);

function cnIcon(icon,tone){const box=ce('span','cn-icon is-'+tone);box.append(buildSkillIcon(icon));return box;}

function cnSection(icon,tone,title,note,cls=''){
  const part=alSection(title,note,'cn-panel is-'+tone+' '+cls),head=ce('div','cn-head'),text=ce('div'),tools=ce('div','cn-tools');
  text.append(...[...part.section.children].filter(node=>node!==part.body));
  head.append(cnIcon(icon,tone),text,tools);part.section.prepend(head);
  return {...part,tools};
}

// The flag cut into thin strips that move one after the other, like cloth in the wind.
function cnFlag(code,name){
  const host=ce('div','cn-flag');host.append(cflagNode(code));
  if(!/^[a-z]{2}$/i.test(code??''))return host;
  const picture=new Image();
  picture.onload=()=>{
    const cloth=ce('div','cn-cloth'),count=24;cloth.setAttribute('role','img');cloth.setAttribute('aria-label',name);
    for(let index=0;index<count;index++){
      const strip=ce('i');strip.style.backgroundImage='url("'+picture.src+'")';strip.style.backgroundPosition=index/(count-1)*100+'% 0';
      strip.style.animationDelay=index*.075-4+'s';strip.style.setProperty('--sway',2+index/count*7+'px');cloth.append(strip);
    }
    host.replaceChildren(cloth);
  };
  picture.src='https://flagcdn.com/w320/'+code.toLowerCase()+'.png';
  return host;
}

function cnHero(country){
  const hero=ce('header','cn-hero'),identity=ce('div','cn-identity'),text=ce('div'),chips=ce('div','cn-chips');
  if(/^[a-z]{2}$/i.test(country.code??'')){const glow=ce('img','cn-glow');glow.alt='';glow.src='https://flagcdn.com/w160/'+country.code.toLowerCase()+'.png';glow.onerror=()=>glow.remove();hero.append(glow);}
  text.append(ce('h2','',country.name),chips);identity.append(cnFlag(country.code,country.name),text);
  if(country.alliance){const link=alLink('/alliances?id='+encodeURIComponent(country.alliance.id),'cn-chip');link.append(cimg(country.alliance.image,country.alliance.name),ce('span','',country.alliance.name));chips.append(link);}
  if(CN_GOVERNMENTS[country.govType]){const chip=ce('span','cn-chip');chip.append(buildSkillIcon('bank'),ce('span','',CN_GOVERNMENTS[country.govType]));chips.append(chip);}
  if(country.party){const chip=ce('span','cn-chip'),name=ce('span','',country.party);name.dir='auto';chip.title='Ruling party';chip.append(buildSkillIcon('flag'),name);chips.append(chip);}
  AL_RESOURCES.filter(({id})=>country.resources[id]).forEach(({id,name})=>{
    const chip=ce('span','cn-chip cn-resource'),img=ce('img');chip.dataset.resource=id;img.src='https://media.warera.io/images/itemsv2/'+id+'.webp?v=4';img.alt='';img.referrerPolicy='no-referrer';img.onerror=()=>img.remove();
    chip.append(img,ce('span','',name));if(country.resources[id]>1)chip.append(ce('b','','×'+country.resources[id]));chips.append(chip);
  });
  const president=country.president;
  if(president){
    const link=alLink('/player?id='+encodeURIComponent(president.id),'cn-president'),info=ce('div'),frame=ce('div','cn-crowned');
    frame.append(avatarImg(president.avatar),buildSkillIcon('crown'));
    info.append(ce('small','','President'),ce('strong','',president.username),WarEraAssets.playerRank(president.level,president.militaryRank,{mini:true}));link.append(frame,info);text.append(link);
  }
  const live=ce('div','al-live'),number=ce('strong','al-live-number','—'),note=ce('span','al-live-note','Loading…'),rate=ce('span','al-live-rate'),head=ce('div','al-live-head');
  head.append(ce('i','al-live-dot'),ce('span','','LIVE DAMAGE'));number.dir='ltr';rate.hidden=true;live.append(head,number,rate,note);
  hero.append(identity,live);
  return {hero,counter:{live,number,rate,note}};
}

// ---- The six numbers under the name ----
function cnTiles(country){
  const host=ce('div','cn-tiles'),lines={};
  const tile=(icon,tone,{value,rank},label,line)=>{
    const card=ce('article','cn-tile is-'+tone),number=ce('strong','',cnNumber(value)),head=ce('div','cn-tile-head');number.dir='ltr';if(value)number.title=cfmt(value);
    head.append(cnIcon(icon,tone));
    if(rank){const place=ce('span','cn-rank'+(rank<=10?' is-top':'')),number=ce('b','','#'+rank);number.dir='ltr';place.append(number,ce('span','','world'));place.title='World rank '+rank+' of '+country.countries;if(rank<=10)place.prepend(buildSkillIcon('trophy'));head.append(place);}
    card.append(head,number,ce('span','cn-tile-label',label));
    if(line){lines[line]=ce('div','cn-tile-line');card.append(lines[line]);}
    host.append(card);
  };
  tile('swords','fire',country.damage,'Total damage','damage');
  tile('fire','rose',country.weeklyDamage,'Damage this week');
  tile('people','leaf',country.active,'Active players','players');
  tile('development','sky',country.development,country.occupied?'Its land is occupied':'Development','development');
  tile('coin','gold',country.wealth,'Country wealth','wealth');
  tile('flag','violet',{...country.regions,value:country.regions.value===null?null:Math.abs(country.regions.value)},country.regions.value<0?'Regions lost':'Regions gained');
  return {host,draw(history){
    for(const [key,values] of [['damage',history.damage.map(row=>row.value)],['players',history.players],['development',history.development],['wealth',history.wealth]]){
      const low=key==='damage'?0:Math.min(...values)*.98;if(values.length>2)lines[key].append(alCurveSvg(values.map(value=>value-low),(Math.max(...values)-low)*1.1||1,'cn-line'));
    }
  }};
}

// ---- Damage and money by day ----
// Buttons that change how many days a chart shows.
function cnRange(tools,draw,ranges=[7,30]){
  const buttons=ranges.map(days=>{const button=ce('button','cn-range',days+' days');button.type='button';button.addEventListener('click',()=>pick(days));tools.append(button);return button;});
  const pick=days=>{buttons.forEach((button,index)=>button.setAttribute('aria-pressed',String(ranges[index]===days)));draw(days);};
  return pick;
}

function cnFigures(items){
  const host=ce('div','cn-figures');
  items.filter(Boolean).forEach(([label,value,note,trend])=>{
    const box=ce('div','cn-figure'),number=ce('strong','',value);number.dir='ltr';box.append(ce('span','',label),number);
    if(note)box.append(ce('small',trend>0?'is-up':trend<0?'is-down':'',note));host.append(box);
  });
  return host;
}

// Columns with the best day named and a line at the average of the full days.
function cnColumns(rows,tone){
  const chart=alColumns(rows,{tone}),columns=[...chart.querySelectorAll('.al-column')],full=rows.filter(row=>!row.open);
  const best=rows.reduce((top,row)=>row.value>top.value?row:top,rows[0]),index=rows.indexOf(best),fill=columns[index]?.firstChild;
  if(!best?.value||!full.length)return chart;
  const share=parseFloat(fill.style.height)/best.value,mean=full.reduce((sum,row)=>sum+row.value,0)/full.length;
  columns[index].classList.add('is-best');
  const crown=ce('b','cn-best',alCompact(best.value));crown.style.bottom='calc('+best.value*share+'% + 6px)';columns[index].append(crown);
  const line=ce('span','cn-mean'),label=ce('b');label.append(ce('span','','Average'),document.createTextNode(' '+alCompact(mean)));line.style.bottom=mean*share+'%';line.append(label);chart.querySelector('.al-plot').append(line);
  return chart;
}

const cnSum=rows=>rows.reduce((sum,row)=>sum+row.value,0);
function cnDays(part,rows,today,{tone,unit,none='WarEra has no saved days for this country yet.'}){
  if(!rows.length){part.body.replaceChildren(ce('p','al-empty',none));return;}
  const chart=ce('div'),full=rows.filter(row=>row.day!==today),now=rows.find(row=>row.day===today),week=full.slice(-7),before=full.slice(-14,-7),best=full.length?full.reduce((top,row)=>row.value>top.value?row:top):null;
  const change=before.length===7&&cnSum(before)?(cnSum(week)/cnSum(before)-1)*100:null;
  const figures=cnFigures([
    ['Today so far',now?alCompact(now.value):'—',unit],
    week.length===7&&['Last 7 full days',alCompact(cnSum(week)),change===null?'':(change>=0?'▲ ':'▼ ')+Math.abs(change).toFixed(1)+'% vs the 7 days before',change],
    full.length&&['Daily average',alCompact(cnSum(full)/full.length),alCount(full.length,'over 1 day','over {} days')],
    best&&['Best day',alCompact(best.value),alDay(best.day)]
  ]);
  part.body.replaceChildren(figures,chart);
  cnRange(part.tools,days=>{const shown=rows.slice(-days).map(row=>({...row,open:row.day===today}));chart.replaceChildren(tone==='coin'&&days===7?alFlow(shown):cnColumns(shown,tone));})(tone==='coin'?7:30);
}

// What the state itself takes in each day, split by where it comes from.
function cnTreasury(country){
  const host=ce('div','cn-treasury'),income=country.income;if(!income?.total)return host;
  const parts=CN_INCOME.map(([key,label,tone])=>({label,tone,value:income[key]??0})).filter(part=>part.value>0),bar=ce('div','cn-split'),legend=ce('ul','cn-legend');
  const head=ce('div','cn-treasury-head'),total=ce('strong','',alCompact(income.total));total.dir='ltr';
  head.append(cnIcon('bank','gold'),ce('span','','State income per day'),total);if(country.incomeTax!==null)head.append(ce('small','','Income tax '+country.incomeTax+'%'));
  parts.forEach(({label,tone,value})=>{
    const share=value/income.total*100,block=ce('i','is-'+tone,share>=9?Math.round(share)+'%':''),item=ce('li');
    block.style.flexGrow=value;block.title=label;bar.append(block);
    item.append(ce('i','is-'+tone),ce('span','',label),ce('b','',alCompact(value)));legend.append(item);
  });
  host.append(head,bar,legend);
  return host;
}

// ---- Pills ----
function cnRing(parts,total){
  const make=(tag,attributes)=>{const node=document.createElementNS('http://www.w3.org/2000/svg',tag);for(const [key,value] of Object.entries(attributes))node.setAttribute(key,value);return node;};
  const svg=make('svg',{viewBox:'0 0 120 120','aria-hidden':'true'});svg.append(make('circle',{cx:60,cy:60,r:50,class:'cn-ring-track'}));
  let from=0;const shown=parts.filter(part=>part.value>0),gap=shown.length>1?.9:0;
  shown.forEach(({tone,value})=>{const share=value/total*100;svg.append(make('circle',{cx:60,cy:60,r:50,pathLength:100,class:'cn-ring-part is-'+tone,'stroke-dasharray':Math.max(share-gap,.4)+' 100','stroke-dashoffset':-from}));from+=share;});
  return svg;
}

const CN_PILL={active:['is-on','On a pill'],debuff:['is-low','Weak after it'],none:['is-off','No pill now']};
// Reads the country's players a few hundred at a time and draws again after each answer.
async function cnPills(part,url,view,population){
  let cursor=null,first=true;const all={players:0,missing:0,online:0,debuff:0,ends:[],fighters:[],hours:{}};
  const layout=ce('div','cn-pills'),ringBox=ce('div','cn-pill-ring'),hoursBox=ce('div','cn-pill-hours'),fightersBox=ce('div','cn-fighters'),status=ce('p','cn-pill-status');
  const draw=done=>{
    const now=Date.now(),ends=all.ends.filter(end=>end>now),on=ends.length,low=all.debuff+all.ends.length-on,off=all.players-on-low,parts=[['active',on],['debuff',low],['none',off]].map(([key,value])=>({tone:CN_PILL[key][0].slice(3),label:CN_PILL[key][1],value}));
    const centre=ce('div','cn-ring-centre'),img=ce('img'),ring=ce('div','cn-ring'),legend=ce('ul','cn-legend');
    img.src='https://media.warera.io/images/itemsv2/cocain.webp?v=4';img.alt='';img.referrerPolicy='no-referrer';img.onerror=()=>img.replaceWith(buildSkillIcon('pill'));
    centre.append(img,ce('strong','',on.toLocaleString('en')),ce('span','','on a pill now'));ring.append(cnRing(parts,Math.max(all.players,1)),centre);
    parts.forEach(({tone,label,value})=>{const item=ce('li');item.append(ce('i','is-'+tone),ce('span','',label),ce('b','',value.toLocaleString('en')),ce('small','',(all.players?value/all.players*100:0).toFixed(0)+'%'));legend.append(item);});
    const took=ce('p','cn-took');took.append(ce('strong','',(on+low).toLocaleString('en')),ce('span','','took a pill in the last '+(all.hours.buff+all.hours.debuff)+' hours'));
    ringBox.replaceChildren(ring,legend,took);

    const slots=Array.from({length:Math.ceil(all.hours.buff||8)},(_,hour)=>ends.filter(end=>Math.floor((end-now)/3600000)===hour).length),most=Math.max(...slots,1),bars=ce('div','cn-hours');bars.dir='ltr';
    slots.forEach((count,hour)=>{const slot=ce('div','cn-hour'),fill=ce('i');fill.style.height=count/most*100+'%';slot.title=alCount(count,'1 player','{} players');slot.append(ce('b','',count||''),fill,ce('span','',hour+1+'h'));bars.append(slot);});
    hoursBox.replaceChildren(ce('h4','','When the pills run out'),ce('p','al-note','How many players lose their boost in each coming hour.'),bars);

    const top=all.fighters.sort((a,b)=>b.damage-a.damage).slice(0,8),list=ce('ol','cn-top');
    top.forEach((player,index)=>{
      const row=ce('li'),link=alLink('/player?id='+encodeURIComponent(player.id),'cn-fighter'),name=ce('div'),[tone,label]=CN_PILL[player.pill??'none'],chip=ce('span','cn-pill-chip '+tone,label);
      name.append(ce('strong','',player.username),WarEraAssets.playerRank(player.level,player.militaryRank,{mini:true}));
      const damage=ce('b','cn-fighter-damage',alCompact(player.damage));damage.title=cfmt(player.damage);
      link.append(ce('span','cn-place',index+1),avatarImg(player.avatar),name,chip,damage);row.append(link);list.append(row);
    });
    fightersBox.replaceChildren(ce('h4','','Top fighters this week'),top.length?list:ce('p','al-empty','Nobody has dealt damage this week yet.'));
    status.textContent=done?all.online.toLocaleString('en')+' of '+all.players.toLocaleString('en')+' players were online in the last 24 hours':'Counting the players… '+all.players.toLocaleString('en')+' of '+(population??0).toLocaleString('en');
    if(done&&all.missing)status.append(ce('span','',' · '),ce('span','',alCount(all.missing,'1 player did not load','{} players did not load')));
    layout.classList.toggle('is-counting',!done);
    if(first){first=false;layout.append(ringBox,hoursBox,fightersBox);part.body.replaceChildren(layout,status);}
  };
  try{
    do{
      const response=await fetch(url+'&view=pills'+(cursor?'&cursor='+encodeURIComponent(cursor):'')),body=await response.json();if(view!==viewId)return;
      if(!response.ok)throw new Error(body.error);
      for(const key of ['players','missing','online','debuff'])all[key]+=body[key];
      all.ends.push(...body.ends);all.fighters.push(...body.fighters);all.hours=body.hours;cursor=body.nextCursor;draw(!cursor);
    }while(cursor);
  }catch{
    if(view!==viewId)return;
    if(first)part.body.replaceChildren(ce('p','al-empty','This part could not be loaded. Try again in a minute.'));
    else{layout.classList.remove('is-counting');status.textContent='Only '+all.players.toLocaleString('en')+' of '+(population??0).toLocaleString('en')+' players loaded, so the real numbers are higher.';}
  }
}

// ---- Allies and enemies ----
function cnDiplomacy(body,country){
  const {allies,enemies}=country,week=rows=>rows.reduce((sum,row)=>sum+row.weeklyDamage,0),strength=[week(allies),week(enemies)],limit=matchMedia('(max-width:620px)').matches?6:12;
  const side=(tone,icon,rows,label,facts,tag,none)=>{
    const box=ce('div','cn-side is-'+tone),head=ce('div','cn-side-head'),text=ce('div'),count=ce('strong','',rows.length),notes=ce('div','cn-side-facts'),list=ce('div','cn-flags');
    text.append(count,ce('span','',label));head.append(cnIcon(icon,tone),text);
    facts.filter(([value])=>value).forEach(([value,one,many])=>notes.append(ce('span','',alCount(value,one,many))));
    const cards=rows.map(row=>{const link=alLink('/country?id='+encodeURIComponent(row.id),'cn-country'),name=ce('div'),extra=tag(row);name.append(ce('strong','',row.name));if(extra)name.append(ce('small','',extra));link.title=row.name;link.append(cflagNode(row.code),name);return link;});
    list.append(...cards);box.append(head,notes,cards.length?alFold(list,cards,limit):ce('p','al-empty',none));
    return box;
  };
  const versus=ce('div','cn-versus'),total=strength[0]+strength[1];
  if(total){
    const labels=ce('div','cn-versus-labels'),bar=ce('div','cn-versus-bar'),own=ce('i');own.style.width=strength[0]/total*100+'%';bar.append(own);
    [['is-leaf',strength[0]],['is-rose',strength[1]]].forEach(([tone,value])=>{const number=ce('b',tone,alCompact(value));number.title=cfmt(value);labels.append(number);});
    labels.firstChild.after(ce('span','','Damage this week: allies against enemies'));versus.append(labels,bar);
  }
  const sides=ce('div','cn-sides');
  sides.append(
    side('leaf','ally',allies,allies.length===1?'allied country':'allied countries',[[allies.filter(row=>row.alliance).length,'1 in its alliance','{} in its alliance'],[allies.filter(row=>row.pact).length,'1 defensive pact','{} defensive pacts']],row=>row.pact?'Pact'+(row.pactBonus?' +'+row.pactBonus+'%':''):'','It has no allies now.'),
    side('rose','skull',enemies,enemies.length===1?'enemy country':'enemy countries',[[enemies.filter(row=>row.war).length,'1 at war with it','{} at war with it'],[enemies.filter(row=>row.sworn).length,'1 sworn enemy','{} sworn enemies']],row=>row.sworn?'Sworn enemy':'','It has no enemies now.'));
  body.replaceChildren(versus,sides);
}

// ---- Battles ----
function cnBattles(part,{active,record}){
  const strip=ce('div','cn-record'),done=record.won+record.lost;
  [['swords','fire',record.attacks+record.defences,'battles in 7 days'],['trophy','gold',record.won,'battles won'],['skull','rose',record.lost,'battles lost'],['shield','sky',record.defences,'times attacked']].forEach(([icon,tone,value,label])=>{const box=ce('div','cn-record-item'),text=ce('div');text.append(ce('strong','',value),ce('span','',label));box.append(cnIcon(icon,tone),text);strip.append(box);});
  const list=ce('div','al-battles');list.append(...active.map(alBattle));
  part.body.replaceChildren(strip,active.length?list:ce('p','al-empty','It is in no battle now.'));
  if(done){const rate=ce('div','cn-winrate'),fill=ce('i');fill.style.width=record.won/done*100+'%';rate.append(fill);rate.title='Won '+Math.round(record.won/done*100)+'%';strip.after(rate);}
  if(active.length){const count=ce('span','cn-live-count');count.append(ce('i','al-live-dot'),ce('span','',alCount(active.length,'1 running now','{} running now')));part.tools.append(count);}
}

async function renderCountryPage(id){
  if(!id){moduleContent.replaceChildren(ce('div','empty-state','Choose a country from an alliance to inspect its profile.'));return;}
  const view=++viewId,url='/api/community-country?id='+encodeURIComponent(id);
  const back=ce('button','action-button community-back','← BACK'),loading=ce('div','empty-state','Loading live country intelligence…');
  back.onclick=()=>history.back();moduleContent.replaceChildren(back,loading);
  let country;
  try{
    const response=await fetch(url),data=await response.json();if(view!==viewId)return;
    if(!response.ok)throw new Error(data.error||'Unable to load country.');
    country=data.country;
  }catch(error){if(view!==viewId)return;loading.textContent=error.message;showToast(error.message);return;}

  const page=ce('div','cn-page'),{hero,counter}=cnHero(country),tiles=cnTiles(country);
  const damage=cnSection('fire','fire','DAMAGE PER DAY','The real damage of its players each day. A day ends at 00:00 UTC.');
  const pills=cnSection('pill','rose','PILLS','A pill gives +60% attack, then takes 60% away.');
  const money=cnSection('coin','gold','MONEY EARNED FROM WARS','Bounties and contracts its players were paid each day.');
  const diplomacy=cnSection('ally','leaf','ALLIES AND ENEMIES','Its alliance and pacts against the countries at war with it.'),battles=cnSection('swords','fire','ITS BATTLES','');
  const treasury=cnTreasury(country);
  cnDiplomacy(diplomacy.body,country);if(treasury.children.length)money.section.append(treasury);
  page.append(hero,tiles.host,damage.section,pills.section,money.section,diplomacy.section,battles.section);
  moduleContent.replaceChildren(back,page);
  alLive(url,view,counter,{one:'By its players in 1 battle running now',many:'By its players in {} battles running now',none:'Its players are in no battle now'});
  cnReveal(page);

  // Each part fills in when its numbers arrive; one that fails leaves the others alone.
  const fill=async(name,parts,draw)=>{
    try{const response=await fetch(url+'&view='+name),body=await response.json();if(view!==viewId)return;if(!response.ok)throw new Error(body.error);draw(body);}
    catch{if(view===viewId)parts.forEach(part=>part.body.replaceChildren(ce('p','al-empty','This part could not be loaded. Try again in a minute.')));}
  };
  fill('history',[damage,money],body=>{tiles.draw(body);cnDays(damage,body.damage,body.today,{tone:'fire',unit:''});cnDays(money,body.bounty,body.today,{tone:'coin',unit:'coins'});});
  fill('battles',[battles],body=>cnBattles(battles,body));
  cnPills(pills,url,view,country.population);
}

// Each section rises into place when it is first scrolled to.
function cnReveal(page){
  if(cnReduced()||!('IntersectionObserver' in window))return;
  const seen=new IntersectionObserver(entries=>entries.forEach(entry=>{if(entry.isIntersecting){entry.target.classList.remove('is-waiting');seen.unobserve(entry.target);}}),{rootMargin:'0px 0px -60px'});
  page.querySelectorAll('.cn-panel').forEach(section=>{section.classList.add('is-waiting');seen.observe(section);});
}
