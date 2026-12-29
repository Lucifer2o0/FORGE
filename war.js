// The live board above the battle cards on /war. Loaded after player.js and before app.js, and uses the helpers of alliance.js, country.js and app.js.
// Every number comes from /api/war-overview, the same answer the cards are drawn from. The board stays in the page between
// two refreshes, so its numbers count from one reading to the next.

const WR_REFRESH=30000;
let wrTickAt=0;       // when the page last asked for new data by itself
let wrLast=null;      // the reading before this one: {at, sides: Map(battle id → {round, attacker, defender})}

const wrDamage=(battle,side)=>Math.max(0,Number(battle.roundDamage?.[side])||0);
const wrTotal=battle=>wrDamage(battle,'attacker')+wrDamage(battle,'defender');
const wrSum=(items,pick)=>items.reduce((sum,item)=>sum+(Number(pick(item))||0),0);
const wrFlag=side=>{
  if(/^[a-z]{2}$/i.test(side?.countryCode??''))return cflagNode(side.countryCode);
  if(/^https:\/\//i.test(side?.avatarUrl??'')){const logo=ce('img','country-flag-image wr-logo');logo.src=side.avatarUrl;logo.alt='';logo.referrerPolicy='no-referrer';logo.onerror=()=>logo.replaceWith(cflagNode(null));return logo;}
  return cflagNode(null);
};

// What was hit since the last reading. A round that changed in between starts again from zero, so its battle is left out.
function wrGains(items,at){
  const sides=new Map(items.map(battle=>[battle.id,{round:battle.currentRound,attacker:wrDamage(battle,'attacker'),defender:wrDamage(battle,'defender')}]));
  const seconds=wrLast?(at-wrLast.at)/1000:0,gains=new Map();
  if(wrLast&&seconds<=0)return null;   // the same reading again
  if(seconds>0&&seconds<180)for(const battle of items){
    const before=wrLast.sides.get(battle.id),now=sides.get(battle.id);
    if(before&&before.round===now.round)gains.set(battle.id,{attacker:Math.max(0,now.attacker-before.attacker),defender:Math.max(0,now.defender-before.defender)});
  }
  wrLast={at,sides};
  return {seconds,gains};
}

// Counts from the number on screen to the new one.
function wrCount(node,target,format,length=1200){
  const from=node.wrShown??0,token=node.wrToken=(node.wrToken??0)+1,paint=value=>{node.wrShown=value;node.textContent=format(value);};
  if(from===target||cnReduced()||document.hidden){paint(target);return;}
  const start=performance.now();
  const step=now=>{
    if(node.wrToken!==token||!node.isConnected)return;
    const part=Math.max(0,Math.min(1,(now-start)/length));paint(from+(target-from)*(length>2000?part:1-(1-part)**3));if(part<1)requestAnimationFrame(step);
  };
  paint(from);requestAnimationFrame(step);
}

function wrBoard(){
  const board=ce('section','wr-board'),live=ce('div','wr-live'),tiles=ce('div','wr-tiles'),spots=ce('div','wr-spots'),tape=ce('div','wr-tape'),refs={};
  board.setAttribute('aria-label','Live war numbers');
  const sparks=ce('div','wr-sparks');sparks.setAttribute('aria-hidden','true');
  for(let index=0;index<10;index++){const spark=ce('i',index%2?'is-back':'');spark.style.cssText=`top:${8+index*9}%;--d:${(2.6+index*37%23/10).toFixed(1)}s;--delay:${(-index*1.3).toFixed(1)}s`;sparks.append(spark);}
  const mark=buildSkillIcon('swords');mark.classList.add('wr-mark');
  const head=ce('div','wr-live-head');head.append(ce('i','wr-dot'),ce('span','','LIVE DAMAGE'));
  refs.damage=ce('strong','wr-number','0');refs.damage.dir='ltr';
  refs.rate=ce('span','wr-rate','Measuring the speed…');
  const tug=ce('div','wr-tug'),bar=ce('div','wr-tug-bar'),names=ce('div','wr-tug-names');
  refs.tug=ce('i');bar.append(refs.tug);refs.attack=ce('b');refs.defend=ce('b');
  const attack=ce('span'),defend=ce('span');attack.append(ce('span','','Attackers'),refs.attack);defend.append(refs.defend,ce('span','','Defenders'));
  names.append(attack,defend);tug.append(bar,names);
  live.append(sparks,mark,head,refs.damage,ce('span','wr-live-note','In the rounds being fought now'),refs.rate,tug);
  for(const [key,icon,tone,label] of [['battles','swords','fire','Live battles'],['countries','flag','sky','Countries fighting'],['hits','attack','rose','Hits landed'],['bounty','bounty','gold','Bounty left to win']]){
    const tile=ce('div','wr-tile is-'+tone),text=ce('div'),number=ce('strong','','0'),note=ce('small');number.dir='ltr';
    text.append(number,ce('span','',label),note);tile.append(cnIcon(icon,tone),text);tiles.append(tile);refs[key]=number;refs[key+'Note']=note;
  }
  board.append(live,tiles,spots,tape);
  board.wr={refs,spots,tape,chips:new Map()};
  return board;
}

function wrSpot(icon,tone,label,battle,value,note){
  const path='/war?battle='+encodeURIComponent(battle.id),spot=ce('a','wr-spot is-'+tone),text=ce('div','wr-spot-text'),pair=ce('div','wr-spot-pair'),number=ce('strong','',value);
  spot.href=path;spot.addEventListener('click',event=>{if(!isPlainClick(event))return;event.preventDefault();openBattle(battle.id);});
  number.dir='ltr';
  const [left,right]=[battle.attacker,battle.defender].map(side=>{const who=ce('span','wr-spot-side');who.append(wrFlag(side),ce('span','',side?.countryName||'Unknown'));return who;});
  pair.append(left,ce('i','','×'),right);
  text.append(ce('small','',label),pair);
  const figure=ce('div','wr-spot-figure');figure.append(number,ce('small','',note));
  spot.append(cnIcon(icon,tone),text,figure);return spot;
}

function wrSpots(items){
  const fought=items.filter(battle=>battle.id&&wrTotal(battle)>0),spots=[];
  const fiercest=[...fought].sort((a,b)=>wrTotal(b)-wrTotal(a))[0];
  const gap=battle=>Math.abs(wrDamage(battle,'attacker')/wrTotal(battle)-.5);
  // A round that has just started is not a close one yet.
  const closest=fought.filter(battle=>wrDamage(battle,'attacker')&&wrDamage(battle,'defender')&&wrTotal(battle)>=1e6).sort((a,b)=>gap(a)-gap(b))[0];
  const share=closest?wrDamage(closest,'attacker')/wrTotal(closest)*100:0,split=share.toFixed(1)+'% – '+(100-share).toFixed(1)+'%',both=closest&&closest===fiercest;
  if(fiercest)spots.push(wrSpot('fire','fire',both?'Fiercest and closest battle':'Fiercest battle',fiercest,alCompact(wrTotal(fiercest)),both?split:'damage this round'));
  if(closest&&!both)spots.push(wrSpot('hourglass','violet','Closest battle',closest,split,'share of the damage'));
  const paid=items.filter(battle=>battle.id).flatMap(battle=>['attacker','defender'].map(side=>({battle,side,...battle[side]?.bounty}))).filter(entry=>entry.left>=1&&entry.per1k>0).sort((a,b)=>b.per1k-a.per1k||b.left-a.left)[0];
  if(paid)spots.push(wrSpot('bounty','gold','Highest bounty',paid.battle,cfmtSkill(paid.per1k),'coins per 1K damage for '+(paid.battle[paid.side].countryName||'Unknown')));
  if(spots.length<3){const newest=items.filter(battle=>battle.id&&battle.createdAt).sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt))[0];if(newest)spots.push(wrSpot('clock','sky','Newest battle',newest,Math.max(1,Math.round((Date.now()-Date.parse(newest.createdAt))/60000))+'m','since it started'));}
  return spots;
}

// One chip for every fighting country, strongest first. The chips stay in place while the countries are the same, so the strip never jumps.
function wrTape(board,items,gains){
  const {tape,chips}=board.wr,sides=new Map();
  for(const battle of items)for(const side of ['attacker','defender']){
    const who=battle[side];if(!who?.countryName)continue;
    const key=who.countryId||who.countryName,entry=sides.get(key)??{who,damage:0,gain:0};
    entry.damage+=wrDamage(battle,side);entry.gain+=gains?.get(battle.id)?.[side]??0;sides.set(key,entry);
  }
  if(sides.size!==chips.size||[...sides.keys()].some(key=>!chips.has(key))){
    chips.clear();const track=ce('div','wr-tape-track');
    for(const copy of [0,1]){
      const group=ce('div','wr-tape-group');if(copy)group.setAttribute('aria-hidden','true');
      for(const [key,{who}] of [...sides].sort((a,b)=>b[1].damage-a[1].damage)){
        const chip=ce('span','wr-chip'),damage=ce('b'),gain=ce('em');damage.dir=gain.dir='ltr';
        chip.append(wrFlag(who),ce('span','',who.countryName),damage,gain);group.append(chip);
        chips.set(key,[...(chips.get(key)??[]),{chip,damage,gain}]);
      }
      track.append(group);
    }
    track.style.setProperty('--length',Math.max(30,sides.size*3.2)+'s');tape.replaceChildren(track);
  }
  for(const [key,{damage,gain}] of sides)for(const parts of chips.get(key)){
    parts.damage.textContent=alCompact(damage);
    if(gains===null)continue;
    parts.gain.textContent=gain?'+'+alCompact(gain):'';parts.chip.classList.toggle('is-hit',gain>0);
  }
}

function wrUpdate(board,items,fetchedAt,countryCount){
  const {refs}=board.wr,whole=value=>Math.round(value).toLocaleString('en'),first=refs.damage.wrShown===undefined;
  const reading=wrGains(items,Date.parse(fetchedAt)||Date.now());
  const attack=wrSum(items,battle=>wrDamage(battle,'attacker')),defend=wrSum(items,battle=>wrDamage(battle,'defender')),total=attack+defend;
  // A round that ended takes its damage with it. Then the number is set at once: it must not seem to run backwards.
  if(!first&&total<refs.damage.wrShown)refs.damage.wrShown=total;
  wrCount(refs.damage,total,whole,first?1400:WR_REFRESH*.9);
  if(reading?.gains.size){
    const gained=wrSum([...reading.gains.values()],gain=>gain.attacker+gain.defender);
    refs.rate.textContent='+'+alCompact(gained/reading.seconds)+' damage / s';refs.rate.classList.add('is-on');
  }
  const share=total?attack/total*100:50;
  refs.tug.style.width=share+'%';refs.attack.textContent=total?Math.round(share)+'%':'—';refs.defend.textContent=total?100-Math.round(share)+'%':'—';
  const resistance=items.filter(battle=>battle.type==='resistance').length;
  const countries=new Set(items.flatMap(battle=>[battle.attacker?.countryId,battle.defender?.countryId]).filter(Boolean)).size;
  const pools=items.map(battle=>(battle.attacker?.bounty?.left??0)+(battle.defender?.bounty?.left??0)),open=pools.filter(pool=>pool>=1).length;
  wrCount(refs.battles,items.length,whole);wrCount(refs.countries,countries,whole);
  wrCount(refs.hits,wrSum(items,battle=>(battle.attacker?.hitCount||0)+(battle.defender?.hitCount||0)),whole);
  wrCount(refs.bounty,wrSum(pools,pool=>pool),whole);
  refs.battlesNote.textContent=resistance?alCount(resistance,'1 of them is a resistance','{} of them are resistance'):'';
  refs.countriesNote.textContent=countryCount?'of '+countryCount+' in the game':'';
  refs.hitsNote.textContent='since these battles started';
  refs.bountyNote.textContent=open?alCount(open,'coins, in 1 battle','coins, in {} battles'):'No open bounty now';
  board.wr.spots.replaceChildren(...wrSpots(items));
  wrTape(board,items,reading?reading.gains:null);
}

// A flag that opens its country's page. A tournament team has no such page, so its logo stays a picture.
function wrFlagLink(side,flag){
  if(!side?.countryId||!countryFlagCode(side.countryCode))return flag;
  const name=side.countryName||'Country',link=alLink('/country?id='+encodeURIComponent(side.countryId),'wr-flag-link');
  link.title='Open the page of '+name;link.setAttribute('aria-label',link.title);link.append(flag);return link;
}

// The look of a battle card: both flags as a soft light behind it, an icon for its type, and the stronger side brighter.
function wrDressCard(card,battle,share){
  card.classList.add('wr-card','is-'+(battle.type==='resistance'?'resistance':'war'));
  if(share!==null&&share!==50)card.classList.add(share>50?'leads-a':'leads-d');
  for(const side of ['attacker','defender'])if(countryFlagCode(battle[side]?.countryCode)){const wash=wrFlag(battle[side]);wash.className='wr-wash is-'+side;wash.alt='';wash.setAttribute('aria-hidden','true');wash.onerror=()=>wash.remove();card.prepend(wash);}
  card.querySelector('.war-front-type').prepend(buildSkillIcon(battle.type==='resistance'?'shield':'swords'));
  card.querySelectorAll('.war-country').forEach((node,index)=>{const flag=node.firstElementChild,mark=document.createComment('');flag.replaceWith(mark);mark.replaceWith(wrFlagLink(index?battle.defender:battle.attacker,flag));});
}

// The line under the toolbar that fills up until the next refresh.
function wrTimer(){
  const line=ce('i','wr-timer');line.setAttribute('aria-hidden','true');line.style.animationDelay=-Math.min(WR_REFRESH,Date.now()-wrTickAt)+'ms';return line;
}
