// One alliance's page (/alliances?id=…). Loaded before app.js and uses its helpers (ce, cimg, cfmt, cgo, cflagNode, buildSkillIcon).
// The page opens with /api/community-alliances?id=…; the charts load after it, each from its own &view=.

// What each resource gives, as in the game: one level more needs more regions with it, up to level 3.
const AL_RESOURCES=[
  {id:'rareEarths',name:'Rare earths',skill:'production',bonus:'Production',perLevel:3},
  {id:'gold',name:'Gold',skill:'management',bonus:'Management',perLevel:1},
  {id:'lithium',name:'Lithium',skill:'energy',bonus:'Energy',perLevel:10},
  {id:'uranium',name:'Uranium',skill:'lootChance',bonus:'Loot chance',perLevel:2,unit:'%'},
  {id:'coal',name:'Coal',skill:'precision',bonus:'Precision',perLevel:5,unit:'%'},
  {id:'diamonds',name:'Diamonds',skill:'health',bonus:'Health',perLevel:10}
];
const AL_LIVE_POLL=15000;

const alCompact=value=>Number(value).toLocaleString('en',Math.abs(value)>=1e4?{notation:'compact',maximumFractionDigits:2}:{maximumFractionDigits:0});
const alDay=(day,options={day:'numeric',month:'short'})=>new Date(day+'T00:00:00Z').toLocaleDateString(document.documentElement.lang==='ar'?'ar-EG-u-nu-latn':'en-GB',{...options,timeZone:'UTC'});

// A real link that changes the page without loading the site again.
function alLink(path,cls,open){
  const link=ce('a',cls);link.href=path;
  link.addEventListener('click',event=>{if(event.ctrlKey||event.metaKey||event.shiftKey||event.button)return;event.preventDefault();if(open){open();return;}cgo(path);window.scrollTo(0,0);});
  return link;
}

// Shows the first rows of a list, the last of them fading out, until "Show more" is pressed.
function alFold(list,rows,limit){
  const host=ce('div','al-fold');host.append(list);
  if(rows.length<=limit)return host;
  const more=ce('button','action-button al-more');more.type='button';
  const draw=open=>{
    host.classList.toggle('is-cut',!open);rows.forEach((row,index)=>{row.hidden=!open&&index>=limit;});
    more.textContent=open?'Show less':'Show more ('+(rows.length-limit)+')';more.setAttribute('aria-expanded',String(open));
  };
  more.addEventListener('click',()=>{const open=host.classList.contains('is-cut');draw(open);if(!open)host.scrollIntoView({block:'nearest'});});
  draw(false);host.append(more);
  return host;
}

function alSection(title,note,cls=''){
  const section=ce('section','al-section '+cls),body=ce('div','al-body');
  section.append(ce('h3','',title));if(note)section.append(ce('p','al-note',note));
  body.append(ce('p','al-loading','Loading…'));section.append(body);
  return {section,body};
}

// Ranked bars. rows: [{icon, name, note, value, text, path, open, extra}], longest first. `open` replaces going to the path.
function alBars(rows){
  const top=Math.max(...rows.map(row=>row.value),1),host=ce('ol','al-bars');
  rows.forEach((row,index)=>{
    const item=ce('li'),line=row.path?alLink(row.path,'al-bar',row.open):ce('div','al-bar'),name=ce('span','al-bar-name'),track=ce('span','al-bar-track'),fill=ce('i');
    fill.style.width=Math.max(row.value/top*100,.5)+'%';track.append(fill);
    name.append(ce('strong','',row.name));if(row.note)name.append(ce('small','',row.note));
    const value=ce('b','al-bar-value',row.text??alCompact(row.value));if(row.title)value.title=row.title;
    line.append(ce('span','al-bar-rank',index+1),row.icon,name,value,track);if(row.extra)line.append(row.extra);item.append(line);host.append(item);
  });
  return host;
}

function alResources(data){
  const bonuses=data?.bonuses,host=ce('div');
  if(!bonuses){host.append(ce('p','combat-intro','Combined bonuses were not returned by the current WarEra API response.'));return host;}
  const grid=ce('div','al-resources');
  AL_RESOURCES.forEach(({id,name,skill,bonus,perLevel,unit=''})=>{
    const value=bonuses.skills?.[skill]??0,count=data.regionIds?.[id]?.length??0,level=Math.round(value/perLevel);
    const card=ce('article','al-resource'+(count?'':' is-missing')),picture=ce('div','al-resource-picture'),img=ce('img'),gain=ce('div','al-resource-gain'),pips=ce('div','al-pips');
    card.dataset.resource=id;
    img.src='https://media.warera.io/images/itemsv2/'+id+'.webp?v=4';img.alt='';img.referrerPolicy='no-referrer';img.onerror=()=>img.remove();
    picture.append(img,ce('b','al-resource-count','×'+count));
    gain.dataset.skill=skill;gain.append(buildSkillIcon(skill),ce('strong','',(value>0?'+':'')+cfmt(value)+unit),ce('span','',bonus));
    for(let step=1;step<=3;step++)pips.append(ce('i',step<=level?'is-on':''));
    card.append(picture,ce('h4','',name),gain,pips,ce('small','',count?'Level '+level+' of 3':'Not held'));grid.append(card);
  });
  host.append(grid);
  for(const [key,icon,label] of [['developmentPercent','development','development income'],['productionPercent','companies','production']]){
    if(!bonuses[key])continue;
    const strip=ce('div','al-strip');strip.append(buildSkillIcon(icon),ce('strong','','+'+cfmt(bonuses[key])+'%'),ce('span','',label));host.append(strip);
  }
  return host;
}

// ---- The top of the page: four small cards and the live counter ----
function alSummary(alliance){
  const host=ce('div','al-summary'),cards=ce('div','al-cards');
  [['swords','fire',alliance.damage,'Total damage'],['week','gold',alliance.weeklyDamage,'Weekly damage'],['development','sky',alliance.averageDevelopment,'Average development'],['people','leaf',alliance.population,'Population']].forEach(([icon,tone,value,label])=>{
    const card=ce('div','al-card is-'+tone),text=ce('div');
    text.append(ce('strong','',value===null||value===undefined?'—':alCompact(value)),ce('span','',label));if(value)text.firstChild.title=cfmt(value);
    card.append(buildSkillIcon(icon),text);cards.append(card);
  });
  const live=ce('div','al-live'),number=ce('strong','al-live-number','—'),note=ce('span','al-live-note','Loading…'),rate=ce('span','al-live-rate');
  const head=ce('div','al-live-head');head.append(ce('i','al-live-dot'),ce('span','','LIVE DAMAGE'));
  number.dir='ltr';rate.hidden=true;live.append(head,number,rate,note);host.append(cards,live);
  return {host,live,number,rate,note};
}

// Reads the damage of an alliance or a country in the running battles every few seconds and counts up to each new number.
const AL_LIVE_NOTES={one:'By its fighters in 1 battle running now',many:'By its fighters in {} battles running now',none:'Its fighters are in no battle now'};
function alLive(url,view,{live,number,rate,note},notes=AL_LIVE_NOTES){
  const seen=[];let shown=null,frame=0;
  const paint=value=>{shown=value;number.textContent=Math.round(value).toLocaleString('en');};
  const count=target=>{
    cancelAnimationFrame(frame);
    if(shown===null||target<=shown||matchMedia('(prefers-reduced-motion:reduce)').matches){paint(target);return;}
    const from=shown,start=performance.now(),length=AL_LIVE_POLL*.9;
    const step=now=>{const part=Math.min(1,(now-start)/length);paint(from+(target-from)*part);if(part<1&&number.isConnected)frame=requestAnimationFrame(step);};
    frame=requestAnimationFrame(step);
  };
  const read=async()=>{
    if(view!==viewId||!number.isConnected)return;
    if(!document.hidden)try{
      const response=await fetch(url+'&view=live'),body=await response.json();if(view!==viewId)return;
      if(!response.ok)throw new Error(body.error);
      const at=Date.parse(body.fetchedAt),last=seen.at(-1);
      // A battle that ends or starts moves the total by itself, so the speed is measured again from there.
      if(!last||at>last.at){
        if(last&&(body.battles!==last.battles||body.damage<last.damage))seen.length=0;
        seen.push({at,damage:body.damage,battles:body.battles});if(seen.length>9)seen.shift();
      }
      const seconds=(seen.at(-1).at-seen[0].at)/1000,gain=seen.at(-1).damage-seen[0].damage;
      rate.hidden=seconds<25||gain<=0;if(!rate.hidden)rate.textContent='+'+alCompact(gain/seconds)+' damage / s';
      note.textContent=body.battles?alCount(body.battles,notes.one,notes.many):notes.none;
      live.classList.toggle('is-quiet',!body.battles);count(seen.at(-1).damage);
    }catch{if(view!==viewId)return;if(shown===null)note.textContent='This part could not be loaded. Try again in a minute.';}
    setTimeout(read,AL_LIVE_POLL);
  };
  read();
}

// ---- Columns by day ----
// rows: [{day, value, open}]; `open` is a day that is not over.
function alColumns(rows,{small=false,tone=''}={}){
  const most=Math.max(...rows.map(row=>row.value),1),unit=10**Math.floor(Math.log10(most)),step=[.2,.25,.5,1,2,2.5,5].map(x=>x*unit).find(x=>most/x<=(small?2.5:4.5)),ceiling=Math.ceil(most/step)*step;
  const chart=ce('div','al-chart'+(small?' is-small':'')+(tone?' is-'+tone:'')),plot=ce('div','al-plot'),tip=ce('div','al-tip');chart.dir='ltr';tip.hidden=true;
  for(let value=0;value<=ceiling+step/2;value+=step){const line=ce('span','al-grid',alCompact(value));line.style.bottom=value/ceiling*100+'%';plot.append(line);}
  const columns=ce('div','al-columns'),axis=ce('div','al-axis'+(rows.length>10?' is-tight':'')),every=Math.ceil(rows.length/(small?3:7));
  const show=(column,row)=>{
    tip.replaceChildren(ce('b','',alCompact(row.value)),ce('span','',alDay(row.day,{weekday:'long',day:'numeric',month:'long'})));if(row.open)tip.append(ce('span','','Today so far'));
    tip.hidden=false;
    const half=tip.offsetWidth/2,centre=column.offsetLeft+column.offsetWidth/2+columns.offsetLeft;
    tip.style.left=Math.min(Math.max(centre,half),plot.offsetWidth-half)+'px';tip.style.bottom=`calc(${Math.max(row.value,0)/ceiling*100}% + 10px)`;
  };
  rows.forEach((row,index)=>{
    const column=ce('button','al-column'+(row.open?' is-open':'')),fill=ce('i');column.type='button';
    column.setAttribute('aria-label',alDay(row.day)+': '+alCompact(row.value));
    fill.style.height=Math.max(row.value,0)/ceiling*100+'%';fill.style.animationDelay=Math.min(index*18,500)+'ms';column.append(fill);
    for(const type of ['mouseenter','focus','click'])column.addEventListener(type,()=>show(column,row));
    column.addEventListener('blur',()=>{tip.hidden=true;});columns.append(column);
    const place=rows.length-1-index,label=ce('span',!small&&place%(every*2)?'is-minor':'',place%every?'':alDay(row.day));label.dir='auto';axis.append(label);
  });
  columns.addEventListener('mouseleave',()=>{tip.hidden=true;});
  plot.append(columns,tip);chart.append(plot,axis);
  return chart;
}

// A line through every point that never dips under or over its neighbours (monotone cubic). points: [[x, y]].
function alCurve(points){
  const slope=points.slice(1).map(([x,y],i)=>(y-points[i][1])/(x-points[i][0])),last=slope.length-1;
  const bend=points.map((_,i)=>i===0?slope[0]:i>last?slope[last]:slope[i-1]*slope[i]<=0?0:2/(1/slope[i-1]+1/slope[i]));
  return 'M'+points[0].join(' ')+points.slice(1).map(([x,y],i)=>{const [fromX,fromY]=points[i],third=(x-fromX)/3;return 'C'+[fromX+third,fromY+bend[i]*third,x-third,y-bend[i+1]*third,x,y].map(n=>+n.toFixed(2)).join(' ');}).join('');
}
function alCurveSvg(values,top,cls){
  const make=(tag,attributes)=>{const node=document.createElementNS('http://www.w3.org/2000/svg',tag);for(const [key,value] of Object.entries(attributes))node.setAttribute(key,value);return node;};
  const points=values.map((value,index)=>[(index+.5)/values.length*100,100-Math.max(value,0)/top*100]),line=alCurve(points);
  const svg=make('svg',{viewBox:'0 0 100 100',preserveAspectRatio:'none',class:cls,'aria-hidden':'true'});
  svg.append(make('path',{class:'al-curve-area',d:line+'L'+points.at(-1)[0]+' 100L'+points[0][0]+' 100Z'}),make('path',{class:'al-curve-line',d:line,pathLength:'1'}));
  return svg;
}

// Money by day: a lit line with the amount on every day. rows: [{day, value, open}], a week at most.
function alFlow(rows){
  const top=Math.max(...rows.map(row=>row.value),1)*1.22,best=rows.reduce((a,b)=>b.value>a.value?b:a),short=value=>value>=1e4?value.toLocaleString('en',{notation:'compact',maximumSignificantDigits:3}):alCompact(value);
  const host=ce('div','al-flow'),plot=ce('div','al-flow-plot'),days=ce('div','al-flow-days');host.dir='ltr';
  plot.append(alCurveSvg(rows.map(row=>row.value),top,'al-flow-curve'));
  rows.forEach((row,index)=>{
    const height=Math.max(row.value,0)/top*100+'%',day=ce('div','al-flow-day'+(row===best?' is-best':'')+(row.open?' is-open':'')),stem=ce('i','al-flow-stem'),dot=ce('i','al-flow-dot'),value=ce('b','al-flow-value',short(row.value)),label=ce('span','',alDay(row.day));
    stem.style.height=height;dot.style.bottom=height;value.style.bottom=height;value.title=cfmt(row.value);
    for(const part of [dot,value])part.style.animationDelay=250+index*110+'ms';
    day.append(stem,dot,value);plot.append(day);
    label.dir='auto';const cell=ce('div',row.open?'is-open':'');cell.append(label);if(row.open)cell.append(ce('small','','Today so far'));days.append(cell);
  });
  host.append(plot,days);
  return host;
}

// ---- Damage per day ----
function alDamage(body,{days,today}){
  const bars=[...days,...(today?[{...today,open:true}]:[])];
  if(!bars.length){body.replaceChildren(ce('p','al-empty','WarEra has no saved days for this alliance yet.'));return;}
  const best=days.reduce((top,row)=>!top||row.damage>top.damage?row:top,null),figures=ce('div','al-figures');
  const figure=(label,value,note)=>{const box=ce('div','al-figure');box.append(ce('span','',label),ce('strong','',value===null?'—':alCompact(value)));if(note)box.append(ce('small','',note));figures.append(box);};
  figure('Today so far',today?today.damage:null);
  if(days.length){
    figure('Last full day',days.at(-1).damage,alDay(days.at(-1).day));
    figure('Daily average',days.reduce((sum,row)=>sum+row.damage,0)/days.length);
    figure('Best day',best.damage,alDay(best.day));
  }
  body.replaceChildren(figures,alColumns(bars.map(row=>({day:row.day,value:row.damage,open:row.open}))));
}

// ---- Running battles, enemies and money ----
function alBattle(battle){
  const card=alLink('/war?battle='+encodeURIComponent(battle.id),'al-battle'),top=ce('div','al-battle-top'),total=battle.attacker.damage+battle.defender.damage;
  const side=key=>{const {countryName,countryCode,member}=battle[key],box=ce('div','al-battle-side'+(member?' is-member':''));box.append(cflagNode(countryCode),ce('strong','',countryName||'Country unavailable'));return box;};
  const score=ce('div','al-battle-score',battle.attacker.rounds+' : '+battle.defender.rounds);score.dir='ltr';score.title='Rounds won';
  const split=ce('div','al-battle-split'),share=ce('i');share.style.width=(total?battle.attacker.damage/total*100:50)+'%';split.append(share);
  const foot=ce('div','al-battle-foot');foot.append(ce('span','',alCompact(battle.attacker.damage)),ce('small','',battle.type==='resistance'?'Revolt':'War'),ce('span','',alCompact(battle.defender.damage)));
  top.append(side('attacker'),score,side('defender'));card.append(top,split,foot);
  return card;
}

const alCount=(count,one,many)=>count===1?one:many.replace('{}',count);
function alEnemies(body,data){
  if(!data.enemies.length){body.replaceChildren(ce('p','al-empty','Its countries attacked nobody in the last 7 days.'));return;}
  body.replaceChildren(alBars(data.enemies.slice(0,8).map(row=>({
    icon:cflagNode(row.countryCode),name:row.countryName||'Country unavailable',path:'/country?id='+encodeURIComponent(row.countryId),
    note:[row.attacks&&alCount(row.attacks,'1 attack','{} attacks'),row.revolts&&alCount(row.revolts,'1 revolt','{} revolts'),row.sworn&&alCount(row.sworn,'sworn enemy of 1 member','sworn enemy of {} members')].filter(Boolean).join(' · '),
    value:row.attacks+row.revolts
  }))));
}

function alMoney(body,{money},open){
  if(!money.items.some(row=>row.paid)){body.replaceChildren(ce('p','al-empty',money.missing?'This part could not be loaded. Try again in a minute.':'Nothing was paid on its battles in the last 7 days.'));return;}
  const today=new Date().toISOString().slice(0,10),paid=money.items.filter(row=>row.paid),full=money.days.filter(row=>row.day!==today),best=money.days.reduce((a,b)=>b.paid>a.paid?b:a);
  const facts=ce('div','al-money-facts'),fact=(icon,tone,value,label,note,title)=>{const card=ce('div','al-card is-'+tone),text=ce('div');text.append(ce('strong','',value),ce('span','',label));if(note)text.append(ce('small','',note));if(title)text.firstChild.title=title;card.append(typeof icon==='string'?buildSkillIcon(icon):icon,text);facts.append(card);};
  fact('coin','gold',alCompact(money.total),'coins in 7 days','',cfmt(money.total));
  fact('week','sky',alCompact(full.reduce((sum,row)=>sum+row.paid,0)/Math.max(full.length,1)),'Daily average','not counting today');
  fact('rise','fire',alCompact(best.paid),'Best day',alDay(best.day));
  fact(cflagNode(paid[0].countryCode),'leaf',paid[0].countryName||'Country unavailable','Paid the most',alCompact(paid[0].paid));
  const toggle=ce('button','action-button al-more'),details=ce('div','al-details');toggle.type='button';details.hidden=true;
  details.append(alBars(paid.map(row=>({icon:cflagNode(row.countryCode),name:row.countryName||'Country unavailable',path:'/country?id='+encodeURIComponent(row.countryId),open:()=>open(row.countryId),
    note:(row.paid/money.total*100).toFixed(1)+'% · '+alCount(row.battles,'in 1 battle','in {} battles'),value:row.paid,title:cfmt(row.paid),extra:alCurveSvg(row.days,Math.max(...row.days)*1.08,'al-spark')}))));
  const draw=()=>{toggle.textContent=details.hidden?'Show what each country paid ('+paid.length+')':'Hide the countries';toggle.setAttribute('aria-expanded',String(!details.hidden));};
  toggle.addEventListener('click',()=>{details.hidden=!details.hidden;draw();});draw();
  body.replaceChildren(facts,alFlow(money.days.map(row=>({day:row.day,value:row.paid,open:row.day===today}))),toggle,details);
  if(money.missing)body.append(ce('p','al-empty','Some battles did not load, so the real total is higher.'));
}

function alUnits(body,data){
  if(!data.items.length){body.replaceChildren(ce('p','al-empty','No unit of its countries has dealt damage yet.'));return;}
  const bars=alBars(data.items.map(unit=>({
    icon:cimg(unit.image,unit.name),name:unit.name,path:'/military-units?id='+encodeURIComponent(unit.id),
    note:[unit.countryName,unit.members!==null&&unit.members+' members'].filter(Boolean).join(' · '),value:unit.damage,title:cfmt(unit.damage)
  })));
  body.replaceChildren(alFold(bars,[...bars.children],6));
}

// A member's card is lit by its own flag. countries: most damage first.
function alMembers(countries,allianceDamage,open){
  const list=ce('div','al-members-grid'),limit=matchMedia('(max-width:620px)').matches?4:6,top=Math.max(...countries.map(country=>country.damage??0),1);
  const cards=countries.map((country,index)=>{
    const box=alLink('/country?id='+encodeURIComponent(country.id),'al-member',()=>open(country.id)),head=ce('div','al-member-head'),title=ce('div'),stats=ce('div','al-member-stats'),track=ce('div','al-member-track'),fill=ce('i');
    const flag=cflagNode(country.code),glow=cflagNode(country.code);
    if(flag.tagName==='IMG')flag.src=flag.src.replace('/w40/','/w160/');
    if(glow.tagName==='IMG'){glow.className='al-member-glow';glow.alt='';glow.onerror=()=>glow.remove();box.append(glow);}
    title.append(ce('strong','',country.name));if(allianceDamage&&country.damage)title.append(ce('small','',(country.damage/allianceDamage*100).toFixed(1)+'% of the alliance'));
    head.append(flag,title,ce('b','al-member-rank',index+1));
    fill.style.width=(country.damage??0)/top*100+'%';track.append(fill);
    // The game counts only the regions a country still holds, so an occupied country has no development.
    [['swords','fire',country.damage,'Damage'],['development','sky',country.development,country.occupied?'Its land is occupied':'Development'],['people','leaf',country.population,'Population']].forEach(([icon,tone,value,label])=>{
      const stat=ce('div','al-member-stat is-'+tone),text=ce('div'),number=ce('b','',value===null||value===undefined?'—':alCompact(value));if(value)number.title=cfmt(value);
      text.append(number,ce('span','',label));stat.append(buildSkillIcon(icon),text);stats.append(stat);
    });
    box.append(head,track,stats);
    return box;
  });
  list.append(...cards);if(!cards.length)list.append(ce('p','combat-intro','No member-country details were returned.'));
  const host=alFold(list,cards,limit);host.classList.add('al-members');
  return host;
}

// ---- The card of one member country ----
// `later` holds the page's other answers (units, battles): the card uses them when they are there.
async function alCountryCard(url,country,later){
  document.querySelector('.al-dialog')?.close();
  const box=ce('dialog','al-dialog'),head=ce('header','al-dialog-head'),body=ce('div','al-dialog-body'),close=ce('button','al-dialog-close','×'),title=ce('div'),joined=ce('span','','Loading…');
  close.type='button';close.setAttribute('aria-label','Close');close.addEventListener('click',()=>box.close());
  const name=ce('h3','',country.name),flag=cflagNode(country.code);if(/^[a-z]{2}$/i.test(country.code??'')&&flag.src)flag.src='https://flagcdn.com/w160/'+country.code.toLowerCase()+'.png';
  title.append(name,joined);head.append(flag,title,close);
  body.append(ce('p','al-loading','Loading…'));box.append(head,body);box.setAttribute('aria-label',country.name);document.body.append(box);
  const leave=()=>box.close();window.addEventListener('popstate',leave);
  box.addEventListener('click',event=>{if(event.target===box)box.close();});
  box.addEventListener('close',()=>{window.removeEventListener('popstate',leave);box.remove();});
  box.showModal();

  let data;
  try{const response=await fetch(url+'&view=country&country='+encodeURIComponent(country.id));data=await response.json();if(!response.ok)throw new Error(data.error);}
  catch{joined.textContent='';body.replaceChildren(ce('p','al-empty','This part could not be loaded. Try again in a minute.'));return;}
  if(!box.isConnected)return;
  const since=data.damage?.complete?'since it joined':data.damage?'since '+alDay(data.damage.from):'';
  joined.textContent='In the alliance since '+alDay(data.joinedAt.slice(0,10),{day:'numeric',month:'long',year:'numeric'});

  const hero=ce('div','al-hero'),tile=(icon,tone,value,label,note)=>{const card=ce('div','al-card is-'+tone),text=ce('div');text.append(ce('strong','',value),ce('span','',label));if(note)text.append(ce('small','',note));card.append(buildSkillIcon(icon),text);return card;};
  hero.append(tile('swords','fire',data.damage?alCompact(data.damage.total):'—','Damage in the alliance',since),tile('week','gold',data.damage?alCompact(data.damage.month):'—','Last 30 days',''));
  const units=ce('div','al-hero-units');hero.append(units);

  const signed=value=>(value>0?'+':value<0?'−':'')+alCompact(Math.abs(value)),gains=ce('div','al-gains');
  const gain=(label,value,note,change)=>{const item=ce('div','al-gain'+(change>0?' is-up':change<0?' is-down':''));item.append(ce('span','',label),ce('strong','',value),ce('small','',note));gains.append(item);};
  if(data.bounty)gain('Bounty earned',signed(data.bounty.total),'coins, by its players',data.bounty.total);
  if(data.development)gain('Development',signed(data.development.change),'now '+cfmt(data.development.now),data.development.change);
  if(data.players)gain('Active players',signed(data.players.change),'now '+cfmt(data.players.now),data.players.change);
  if(data.damage?.rank&&data.damage.startRank)gain('World damage rank','#'+data.damage.rank,data.damage.rank===data.damage.startRank?'same as before':'was #'+data.damage.startRank,data.damage.startRank-data.damage.rank);

  const today=new Date().toISOString().slice(0,10),chart=(label,growth,tone)=>{const part=ce('section');part.append(ce('h4','',label),alColumns(growth.days.map(row=>({...row,open:row.day===today})),{small:true,tone}));return part;};
  const charts=ce('div','al-dialog-charts'),week=ce('div','al-week');
  if(data.damage)charts.append(chart('Damage per day',data.damage,''));
  if(data.bounty)charts.append(chart('Bounty earned per day',data.bounty,'coin'));
  const more=alLink('/country?id='+encodeURIComponent(country.id),'action-button al-more',()=>{box.close();cgo('/country?id='+encodeURIComponent(country.id));window.scrollTo(0,0);});more.textContent='Open the country page';
  body.replaceChildren(hero,...(gains.children.length?[ce('h4','','What it gained '+(since||'since it joined')),gains]:[]),charts,week,more);
  if(data.damage&&!data.damage.complete)charts.after(ce('p','al-note','It joined before WarEra’s oldest saved day, so the numbers start there.'));

  units.append(ce('p','al-loading','Loading…'));
  later.units.then(({byCountry})=>{
    const own=byCountry[country.id]??{total:0,top:[]},top=ce('div','al-hero-top');
    own.top.forEach(unit=>{const link=alLink('/military-units?id='+encodeURIComponent(unit.id),'',()=>{box.close();cgo('/military-units?id='+encodeURIComponent(unit.id));window.scrollTo(0,0);});link.title=unit.name+' · '+alCompact(unit.damage);link.append(cimg(unit.image,unit.name));top.append(link);});
    const card=tile('people','leaf',own.total,'Military units','');card.append(top);units.replaceChildren(card);
  }).catch(()=>units.replaceChildren(tile('people','leaf','—','Military units','')));
  later.battles.then(({money})=>{
    const row=money.items.find(item=>item.countryId===country.id);
    if(row)week.append(ce('h4','','Last 7 days'),ce('p','',[alCount(row.fought,'1 battle','{} battles'),row.won+' won','paid '+alCompact(row.paid)+' coins on its wars'].join(' · ')));
  }).catch(()=>{});
}

async function renderAllianceDetail(id){
  const view=++viewId,url='/api/community-alliances?id='+encodeURIComponent(id);
  const back=ce('button','action-button community-back','← ALL ALLIANCES'),loading=ce('div','empty-state','Loading alliance and country data…');
  back.onclick=()=>cgo('/alliances');moduleContent.replaceChildren(back,loading);
  let data;
  try{
    const response=await fetch(url);data=await response.json();if(view!==viewId)return;
    if(!response.ok)throw new Error(data.error||'Unable to load alliance.');
  }catch(error){if(view!==viewId)return;loading.textContent=error.message;showToast(error.message);return;}

  const {alliance}=data,hero=ce('div','community-detail-head'),info=ce('div'),summary=alSummary(alliance);
  info.append(ce('h2','',alliance.name));hero.append(cimg(alliance.image,alliance.name),info);

  const damage=alSection('DAMAGE PER DAY','The real damage of all its countries each day, for up to 30 days. A day ends at 00:00 UTC.','al-wide');
  const bonuses=alSection('COMBINED STRATEGIC BONUSES','','al-wide'),active=alSection('BATTLES RUNNING NOW','','al-wide');
  const countries=alSection('TOP COUNTRIES BY DAMAGE','Total damage since each country started.'),units=alSection('TOP UNITS BY DAMAGE','Total damage of the military units in its countries.');
  const enemies=alSection('MOST ATTACKED ENEMIES','The countries its members attacked in the last 7 days.','al-wide'),money=alSection('MONEY PUT ON WARS','Bounties and contracts paid to the fighters on its side, by the day each battle started.','al-wide');
  const members=alSection('MEMBER COUNTRIES','','al-wide'),grid=ce('div','al-sections');
  members.section.querySelector('h3').append(ce('span','al-count',(data.countries||[]).length));

  const all=[...(data.countries||[])].sort((a,b)=>(b.damage??0)-(a.damage??0)),later={},open=countryId=>{const country=all.find(item=>item.id===countryId);if(country)alCountryCard(url,country,later);};
  bonuses.body.replaceChildren(alResources(data.strategicBonuses));
  members.body.replaceChildren(alMembers(all,alliance.damage,open));
  const ranked=all.filter(country=>country.damage>0),bars=ranked.length?alBars(ranked.map(country=>({icon:cflagNode(country.code),name:country.name,value:country.damage,title:cfmt(country.damage),path:'/country?id='+encodeURIComponent(country.id),open:()=>open(country.id),note:alliance.damage?(country.damage/alliance.damage*100).toFixed(1)+'% of the alliance':''}))):null;
  countries.body.replaceChildren(bars?alFold(bars,[...bars.children],6):ce('p','al-empty','No member-country details were returned.'));
  grid.append(damage.section,active.section,bonuses.section,members.section,countries.section,units.section,money.section,enemies.section);
  moduleContent.replaceChildren(back,hero,summary.host,grid);
  alLive(url,view,summary);

  // Each part fills in when its numbers arrive; one that fails leaves the others alone.
  const fill=async(name,parts,draw)=>{
    try{
      const response=await fetch(url+'&view='+name),body=await response.json();if(view!==viewId)return;
      if(!response.ok)throw new Error(body.error);
      draw(body);return body;
    }catch(error){if(view===viewId)parts.forEach(part=>part.body.replaceChildren(ce('p','al-empty','This part could not be loaded. Try again in a minute.')));throw error;}
  };
  fill('damage',[damage],body=>alDamage(damage.body,body)).catch(()=>{});
  later.units=fill('units',[units],body=>alUnits(units.body,body));
  later.battles=fill('battles',[active,enemies,money],body=>{
    const battles=ce('div','al-battles');battles.append(...body.active.map(alBattle));
    active.body.replaceChildren(body.active.length?battles:ce('p','al-empty','None of its countries is in a battle now.'));
    if(body.active.length)active.section.querySelector('h3').append(ce('span','al-count',body.active.length));
    alEnemies(enemies.body,body);alMoney(money.body,body,open);
  });
  later.units.catch(()=>{});later.battles.catch(()=>{});
}

// ---- The list of alliances (/alliances) ----
// Its cards are those of the military units (units.js and units.css): the colour is the tier the game gives the alliance for its total damage.
const AC_FLAGS=10;
function allianceCard(alliance){
  const card=alLink('/alliances?id='+encodeURIComponent(alliance.id),'mu-card ac-card tier-'+muTier(alliance));
  const head=ce('div','mu-head'),info=ce('div','mu-info'),name=ce('h3','',alliance.name),chips=ce('div','mu-chips'),emblem=muEmblem(alliance,card);
  name.dir='auto';name.title=alliance.name;
  if(alliance.rank===1){const crown=ce('span','ac-crown');crown.append(buildSkillIcon('crown'));emblem.append(crown);}
  if(alliance.rank)chips.append(muRankChip(alliance.rank,alliance.tier));
  if(alliance.weeklyRank){
    const week=ce('span','mu-chip ac-week'),number=ce('b','','#'+cfmt(alliance.weeklyRank));number.dir='ltr';
    week.append(buildSkillIcon('fire'),number,ce('span','','this week'));chips.append(week);
  }
  info.append(name,chips);head.append(emblem,info);
  const stats=ce('div','mu-stats');
  stats.append(muStat('flag','sky',alliance.countries,'Countries'),muStat('swords','fire',alliance.damage,'Total damage'),muStat('fire','rose',alliance.weeklyDamage,'Weekly damage'));
  card.append(head);
  const flags=alliance.flags||[];
  if(flags.length){
    const row=ce('div','ac-flags'),shown=flags.length>AC_FLAGS?flags.slice(0,AC_FLAGS-1):flags;
    for(const country of shown){const flag=ce('span','ac-flag');flag.title=country.name;flag.append(cflagNode(country.code));row.append(flag);}
    if(flags.length>shown.length){const more=ce('span','ac-flag ac-more','+'+(flags.length-shown.length));more.dir='ltr';row.append(more);}
    card.append(row);
  }
  card.append(stats);return card;
}
