const modules={home:{title:'Home',sub:'Sheikhdom',desc:'WarEra community toolkit.',kicker:'SHEIKHDOM',module:'Home',symbol:'✦',empty:'Welcome to Sheikhdom',detail:'Explore the Family tools and live game data.'},gear:{title:'Gear',sub:'Planner',desc:'The best gear for your fight at today\'s prices.',kicker:'GEAR WORKSPACE',module:'Gear planner',symbol:'⬡',empty:'Open the Gear planner',detail:'Use the original Gear Planner workspace.'},market:{title:'Market',sub:'',desc:'Live prices and factory profit.',kicker:'MARKET WORKSPACE',module:'Market overview',symbol:'◈',empty:'Market prices are loading',detail:'Live market prices from the WarEra API.'},build:{title:'Build',sub:'Planner',desc:'Plan your skill points from your real profile.',kicker:'BUILD WORKSPACE',module:'Player build planner',symbol:'⌘',empty:'Look up your WarEra username to start',detail:'Choose War or Eco and analyze your skill allocation.'},player:{title:'Player',sub:'Profile',desc:'Find a public player profile and inspect available stats.',kicker:'PLAYER WORKSPACE',module:'Player profile',symbol:'◎',empty:'Search for a player to load their profile',detail:'Public profile data will appear here.'},'military-units':{title:'Military Units',sub:'',desc:'Units, members and damage.',kicker:'COMMUNITY · MILITARY UNITS',module:'Military unit directory',symbol:'⚑',empty:'Loading military units',detail:'Live military unit data from WarEra.'},alliances:{title:'Alliances',sub:'',desc:'Alliances and their countries.',kicker:'COMMUNITY · ALLIANCES',module:'Alliance directory',symbol:'◈',empty:'Loading alliances',detail:'Live alliance and country data from WarEra.'},country:{title:'Country',sub:'Intelligence',desc:'Live country stats.',kicker:'COMMUNITY · COUNTRY INTELLIGENCE',module:'Country profile',symbol:'🌍',empty:'Loading country data',detail:'Live country statistics from WarEra.'},war:{title:'War',sub:'',desc:'Live battles around the world.',kicker:'WAR WORKSPACE',module:'War overview',symbol:'✳',empty:'War analysis is being prepared',detail:'War and battle data will appear here.'},analyzer:{title:'Analyzer',sub:'Tools',desc:'Bring player and game information together for analysis.',kicker:'ANALYSIS WORKSPACE',module:'Analysis overview',symbol:'⌁',empty:'Choose a player to analyze',detail:'Analysis tools will appear here.'}};
// Goes up whenever the page area gets new content. A loader that finds a newer
// number after its request belongs to a page the visitor already left, so it stops.
let viewId=0;
const navItems=[...document.querySelectorAll('.nav-item')];
async function loadHomeDashboard(){
  const gameTag=document.querySelector('#home-game-tag');
  const marketBox=document.querySelector('#home-market-movers');
  const warsBox=document.querySelector('#home-war-list');
  if(gameTag)gameTag.textContent='Loading live WarEra data…';
  if(marketBox)marketBox.innerHTML='<p class="home-muted">Loading market prices…</p>';
  if(warsBox)warsBox.innerHTML='<p class="home-muted">Loading active battles…</p>';
  const [warResult,marketResult,statsResult]=await Promise.allSettled([
    fetch('/api/war-overview',{headers:{Accept:'application/json'}}).then(async r=>{const d=await r.json();if(!r.ok)throw new Error(d.error||'War data unavailable');return d;}),
    fetch('/api/market-history',{headers:{Accept:'application/json'}}).then(async r=>{const d=await r.json();if(!r.ok)throw new Error(d.error||'Market data unavailable');return d;}),
    fetch('/api/sheikhdom-stats',{headers:{Accept:'application/json'}}).then(async r=>{const d=await r.json();if(!r.ok)throw new Error(d.error||'Unit statistics unavailable');return d;})
  ]);
  if(warResult.status==='fulfilled'){
    const d=warResult.value,items=Array.isArray(d.items)?d.items:[];
    document.querySelector('[data-home-stat="wars"]').textContent=Number(d.activeWars??new Set(items.map(x=>x.warId).filter(Boolean)).size).toLocaleString();
    document.querySelector('[data-home-stat="battles"]').textContent=items.length.toLocaleString();
    document.querySelector('[data-home-stat="countries"]').textContent=Number(d.countryCount??0).toLocaleString();
    if(gameTag)gameTag.textContent='Live · '+new Date(d.fetchedAt||Date.now()).toLocaleTimeString();
    if(warsBox){
      warsBox.replaceChildren();
      items.slice(0,5).forEach(b=>{
        const card=document.createElement('a');card.className='home-war-card';card.href=b.id?'/war?battle='+encodeURIComponent(b.id):'/war';
        const top=document.createElement('div');top.className='home-war-top';
        const type=document.createElement('span');type.textContent=(b.type||'WAR').replaceAll('_',' ').toUpperCase();
        const live=document.createElement('span');live.className='home-war-live';live.textContent='● LIVE';
        top.append(type,live);
        const attacker=b.attacker||{},defender=b.defender||{};
        const history=Array.isArray(b.roundHistory)?b.roundHistory:[];
        const leftLast=history.filter(r=>r.winner==='attacker').length;
        const rightLast=history.filter(r=>r.winner==='defender').length;
        const leftScore=attacker.wonRounds!==null&&attacker.wonRounds!==undefined?Number(attacker.wonRounds):leftLast;
        const rightScore=defender.wonRounds!==null&&defender.wonRounds!==undefined?Number(defender.wonRounds):rightLast;
        const matchup=document.createElement('div');matchup.className='home-war-matchup';
        const versus=document.createElement('span');versus.className='home-war-scoreline';
        versus.innerHTML='<b></b><span>VS</span><b></b>';
        versus.children[0].textContent=String(leftScore);
        versus.children[2].textContent=String(rightScore);
        matchup.append(makeWarCountry(attacker,b.roundDamage?.attacker,'Current round',leftLast+'–'+rightLast),versus,makeWarCountry(defender,b.roundDamage?.defender,'Current round',rightLast+'–'+leftLast));
        const total=Number(b.roundDamage?.attacker||0)+Number(b.roundDamage?.defender||0);
        const pct=total>0?Number(b.roundDamage.attacker)/total*100:0;
        const bar=document.createElement('div');bar.className='home-war-bar';
        const fill=document.createElement('i');fill.style.width=pct+'%';bar.append(fill);
        const percentages=document.createElement('div');percentages.className='home-war-percentages';
        const lp=document.createElement('span');lp.textContent=total>0?Math.round(pct)+'%':'—';
        const rp=document.createElement('span');rp.textContent=total>0?Math.round(100-pct)+'%':'—';
        percentages.append(lp,rp);
        const foot=document.createElement('div');foot.className='home-war-foot';
        foot.innerHTML='<span></span>';
        foot.children[0].textContent=b.currentRound?'ROUND '+b.currentRound+(b.roundsToWin?' / '+b.roundsToWin:''):'LIVE';
        const open=document.createElement('span');open.className='home-war-open';open.textContent='DETAILS ↗';
        foot.append(open);card.append(top,matchup,bar,percentages,foot);warsBox.append(card);
      });
      if(!items.length)warsBox.innerHTML='<p class="home-muted">No active battles were returned by WarEra.</p>';
    }
  }else{
    if(gameTag)gameTag.textContent='Live data unavailable';
    if(warsBox)warsBox.innerHTML='<p class="home-muted">WarEra battle data is temporarily unavailable.</p>';
  }
  if(marketResult.status==='fulfilled'){
    const items=Array.isArray(marketResult.value.items)?marketResult.value.items:[];
    const movers=items.filter(x=>Number.isFinite(x.change24h)).sort((a,b)=>Math.abs(b.change24h)-Math.abs(a.change24h));
    // Show up to eight market items: strongest 24h movers first, then fill
    // remaining slots with current-priced items that have no daily baseline yet.
    const displayItems=[
      ...movers,
      ...items.filter(item=>!Number.isFinite(item.change24h))
        .sort((a,b)=>a.name.localeCompare(b.name))
    ].slice(0,8);
    if(marketBox){
      marketBox.replaceChildren();
      const columns=document.createElement('div');columns.className='home-market-columns';
      ['ITEM','PRICE','24H'].forEach(label=>{const cell=document.createElement('span');cell.textContent=label;columns.append(cell);});
      marketBox.append(columns);
      displayItems.forEach(item=>{
        const link=document.createElement('a');link.className='home-market-row';link.href='/market';
        const name=document.createElement('strong');const icon=window.WarEraAssets?.itemIcon(item.code,{size:'sm',title:false,alt:''});if(icon)name.append(icon);name.append(document.createTextNode(item.name));
        const price=document.createElement('span');price.textContent=Number(item.price).toLocaleString(undefined,{maximumFractionDigits:4});
        const hasChange=Number.isFinite(item.change24h);
        const change=document.createElement('b');change.className='home-change '+(hasChange?(item.change24h>0?'up':item.change24h<0?'down':'flat'):'pending');
        change.textContent=hasChange?(item.change24h>0?'+':'')+item.change24h.toFixed(1)+'%':'—';
        link.append(name,price,change);marketBox.append(link);
      });
      if(!movers.length&&displayItems.length){const note=document.createElement('p');note.className='home-market-note';note.textContent='24-hour changes will appear here after a full day of price history is collected.';marketBox.append(note);}
      if(!displayItems.length)marketBox.innerHTML='<p class="home-muted">Market prices are temporarily unavailable.</p>';
    }
  }else if(marketBox)marketBox.innerHTML='<p class="home-muted">Market prices are temporarily unavailable.</p>';
  if(statsResult.status==='fulfilled'){
    const d=statsResult.value;
    const damage=document.querySelector('#home-total-damage');
    const wars=document.querySelector('#home-wars-together');
    if(damage)damage.textContent=d.totalDamage===null?'—':formatWarDamage(d.totalDamage);
    if(wars){const has=d.warsFoughtTogether!==null&&d.warsFoughtTogether!==undefined;wars.closest('.home-family-stat').hidden=!has;if(has)wars.textContent=Number(d.warsFoughtTogether).toLocaleString();}
  }
}

let warRefreshTimer=null;
function selectTab(key,navigate=true){
if(key==='analyzer')key='war';

if(warRefreshTimer){clearInterval(warRefreshTimer);warRefreshTimer=null;}
const m=modules[key];if(!m)return;
viewId++;
const targetPath=key==='home'?'/':'/'+key;
if(navigate&&(window.location.pathname!==targetPath||window.location.search||window.location.hash))window.history.pushState({tab:key},'',targetPath);
navItems.forEach(b=>b.classList.toggle('active',b.dataset.tab===key));
const home=key==='home';
document.querySelector('.family-hero').hidden=!home;
document.querySelector('.home-dashboard').hidden=!home;
document.querySelector('.page-heading').hidden=home;
document.querySelector('.search-panel').hidden=key==='gear';
document.querySelector('.content-grid').hidden=home;
const assetsCard=document.querySelector('.assets-card');if(assetsCard)assetsCard.hidden=key==='gear';
document.querySelector('footer').hidden=false;
if(home){loadHomeDashboard();return;}
document.querySelector('#section-name').textContent=m.title.toUpperCase();
document.querySelector('#page-title').innerHTML=m.title+' <span>'+m.sub+'</span>';
document.querySelector('#page-desc').textContent=m.desc;
document.querySelector('#module-kicker').textContent=m.kicker;
document.querySelector('#module-title').textContent=m.module;
document.querySelector('#module-symbol').textContent=m.symbol;
if(key==='gear'){document.querySelector('#module-content').innerHTML='<iframe class="gear-embedded-frame" title="Gear Planner" src="/gear/embed.html" loading="eager"></iframe>';}else{document.querySelector('#module-content').innerHTML='<div class="empty-state"><div class="empty-icon">'+m.symbol+'</div><strong>'+m.empty+'</strong><span>'+m.detail+'</span></div>';}
if(key==='gear'){const frame=document.querySelector('#module-content .gear-embedded-frame');window.addEventListener('message',function gearBridge(event){if(event.origin!==window.location.origin||!frame||frame.contentWindow!==event.source)return;if(event.data?.type==='sheikhdom-gear-height'){frame.style.height=Math.max(260,Number(event.data.height)||260)+'px';}else if(event.data?.type==='sheikhdom-gear-scroll'){const bar=document.querySelector('.topbar'),cover=bar&&getComputedStyle(bar).position==='sticky'?bar.offsetHeight:0;window.scrollTo({top:frame.getBoundingClientRect().top+window.scrollY+(Number(event.data.top)||0)-cover-12});}else if(event.data?.type==='sheikhdom-gear-navigate'&&typeof event.data.path==='string'){cgo(event.data.path);}});}
if(key==='market')loadEcoPrices();
if(key==='build')renderBuildStart();
if(key==='war'){
// Links to the old analyzer open the battle with its analysis.
const analyzeId=findBattleId(new URLSearchParams(window.location.search).get('analyze')||'');if(analyzeId)window.history.replaceState({tab:'war'},'','/war?battle='+analyzeId+'#analysis');
loadWarOverview(new URLSearchParams(window.location.search).get('battle'));warRefreshTimer=setInterval(()=>{if(window.location.pathname==='/war')refreshWarPage();},30000);}

if(key==='player'){const playerId=new URLSearchParams(window.location.search).get('id');if(playerId)loadPlayerProfile(playerId);else renderPlayerPage();}
if(key==='military-units')renderMilitaryUnitsPage(new URLSearchParams(window.location.search).get('id'));
if(key==='alliances')renderAlliancesPage(new URLSearchParams(window.location.search).get('id'));
if(key==='country')renderCountryPage(new URLSearchParams(window.location.search).get('id'));
}
navItems.forEach(link=>link.addEventListener('click',event=>{if(!link.dataset.tab||link.dataset.tab==='combat')return;event.preventDefault();selectTab(link.dataset.tab);}));
const communityToggle=document.querySelector('.community-toggle');
if(communityToggle)communityToggle.addEventListener('click',()=>{const menu=document.querySelector('#community-menu');const open=menu.classList.toggle('is-open');communityToggle.setAttribute('aria-expanded',String(open));});
document.addEventListener('click',event=>{const menu=document.querySelector('#community-menu');if(menu&&!menu.contains(event.target)){menu.classList.remove('is-open');communityToggle?.setAttribute('aria-expanded','false');}});
window.addEventListener('popstate',()=>{const key=window.location.pathname.split('/').filter(Boolean)[0]||'home';selectTab(modules[key]?key:'home',false);});





function attachPlayerAutocomplete(input,onPick){
  if(!input||input.dataset.playerAutocomplete==='true')return;
  input.dataset.playerAutocomplete='true';
  const parent=input.parentElement;
  const wrap=document.createElement('div');wrap.className='player-autocomplete';
  parent.insertBefore(wrap,input);wrap.append(input);
  const menu=document.createElement('div');menu.className='player-autocomplete-menu';menu.hidden=true;menu.setAttribute('role','listbox');wrap.append(menu);
  let timer=null,sequence=0,active=-1,items=[];
  function close(){menu.hidden=true;menu.replaceChildren();active=-1;}
  function choose(index){const player=items[index];if(!player)return;input.value=player.username||'';close();onPick(player);}
  function render(results){
    items=results.filter(p=>(p.username||'').toLocaleLowerCase().startsWith(input.value.trim().toLocaleLowerCase()));
    menu.replaceChildren();active=-1;
    if(!items.length){close();return;}
    items.forEach((player,index)=>{
      const option=document.createElement('button');option.type='button';option.className='player-autocomplete-option';option.setAttribute('role','option');
      const name=document.createElement('strong');name.textContent=player.username||'Player';
      const meta=document.createElement('small');meta.textContent='LEVEL '+(player.level??'—')+' · RANK '+(player.militaryRank??'—');
      option.append(name,meta);
      option.addEventListener('mousedown',event=>event.preventDefault());
      option.addEventListener('click',()=>choose(index));
      menu.append(option);
    });
    menu.hidden=false;
  }
  input.addEventListener('input',()=>{
    const query=input.value.trim();sequence++;const current=sequence;
    if(timer)window.clearTimeout(timer);
    if(query.length<2){close();return;}
    timer=window.setTimeout(async()=>{
      try{
        const response=await fetch('/api/player-search?q='+encodeURIComponent(query),{headers:{Accept:'application/json'}});
        const data=await response.json();
        if(current!==sequence||input.value.trim()!==query)return;
        if(!response.ok)throw new Error(data.error||'Player suggestions unavailable.');
        render(Array.isArray(data.results)?data.results:[]);
      }catch(error){if(current===sequence)close();}
    },220);
  });
  input.addEventListener('keydown',event=>{
    if(menu.hidden)return;
    const options=[...menu.querySelectorAll('.player-autocomplete-option')];
    if(event.key==='ArrowDown'){event.preventDefault();active=Math.min(active+1,options.length-1);}
    else if(event.key==='ArrowUp'){event.preventDefault();active=Math.max(active-1,0);}
    else if(event.key==='Escape'){close();return;}
    else if(event.key==='Enter'&&active>=0){event.preventDefault();choose(active);return;}
    else return;
    options.forEach((option,index)=>option.classList.toggle('is-active',index===active));
  });
  input.addEventListener('blur',()=>window.setTimeout(close,140));
  document.addEventListener('click',event=>{if(!wrap.contains(event.target))close();});
}


function ce(tag,cls,text){const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined&&text!==null)n.textContent=String(text);return n;}
/* Players without a WarEra picture get the Sheikhdom default avatar (2026-12-18). */
const DEFAULT_AVATAR='/img/avatar-default.svg';
function avatarImg(url,cls){const img=ce('img',cls||'');img.alt='';img.loading='lazy';img.referrerPolicy='no-referrer';img.src=url&&/^https:\/\//i.test(url)?url:DEFAULT_AVATAR;img.onerror=()=>{if(!img.src.endsWith(DEFAULT_AVATAR)){img.onerror=null;img.src=DEFAULT_AVATAR;}};return img;}
function cimg(url,name){if(url&&/^https:\/\//i.test(url)){const n=ce('img','community-emblem');n.src=url;n.alt='';n.loading='lazy';n.referrerPolicy='no-referrer';n.onerror=()=>n.replaceWith(ce('div','community-emblem community-emblem-fallback',(name||'?').slice(0,1)));return n;}return ce('div','community-emblem community-emblem-fallback',(name||'?').slice(0,1));}
function cstat(v,label){const n=ce('div','community-stat');const icons={'Members':'👥','Lifetime damage':'⚔','Weekly damage':'✦','Countries':'🌍','Total damage':'⚔','Population':'👥','Development':'🏗','Wealth':'◈','Terrain':'▦','Unit level':'★','Active population':'👤','Avg. daily damage (7-day average)':'◷','Country wealth':'◈','Production bonus':'⌂'};n.append(ce('span','community-stat-icon',icons[label]||'◈'),(()=>{const b=ce('b','',v===null||v===undefined?'—':Math.abs(Number(v))>=1e6?Number(v).toLocaleString('en',{notation:'compact',maximumFractionDigits:2}):Number(v).toLocaleString());if(Math.abs(Number(v))>=1e6)b.title=Number(v).toLocaleString();return b;})(),ce('span','',label));return n;}
function cflagNode(code){const valid=typeof code==='string'&&/^[A-Za-z]{2}$/.test(code);if(!valid)return ce('span','country-flag-fallback','🌐');const img=ce('img','country-flag-image');img.src='https://flagcdn.com/w40/'+code.toLowerCase()+'.png';img.alt=code.toUpperCase()+' flag';img.loading='lazy';img.onerror=()=>img.replaceWith(ce('span','country-flag-fallback',code.toUpperCase()));return img;}
function cfmt(v){return v===null||v===undefined?'—':Number(v).toLocaleString(undefined,{maximumFractionDigits:1});}
function cgo(path){const target=new URL(path,window.location.origin);history.pushState({},'',target.pathname+target.search+target.hash);const route=target.pathname.split('/').filter(Boolean)[0]||'home';selectTab(route,false);}
function cempty(host,msg){host.replaceChildren(ce('div','empty-state',msg));}
async function renderMilitaryUnitsPage(id=null){if(id){await renderMilitaryUnitDetail(id);return;}moduleContent.replaceChildren();const head=ce('div','community-page-head'),title=ce('div'),tools=ce('div','community-toolbar'),search=ce('input');search.type='search';search.placeholder='Search military units…';tools.append(search);head.append(title,tools);const grid=ce('div','community-grid'),moreWrap=ce('div','community-load-more'),more=ce('button','action-button','LOAD MORE UNITS');more.type='button';more.hidden=true;moreWrap.append(more);moduleContent.append(head,grid,moreWrap);let cursor=null,loading=false,items=[];
function draw(){grid.replaceChildren();const q=search.value.trim().toLowerCase(),shown=items.filter(x=>(x.name||'').toLowerCase().includes(q));shown.forEach(x=>{const card=ce('article','community-card');card.tabIndex=0;card.setAttribute('role','button');const top=ce('div','community-card-head');top.append(cimg(x.image,x.name));const info=ce('div');info.append(ce('h3','',x.name));if(x.description||x.recruiting)info.append(ce('p','',x.description||'Recruiting'));top.append(info);const stats=ce('div','community-stats');stats.append(cstat(x.memberCount,'Members'),cstat(x.damage,'Lifetime damage'),cstat(x.weeklyDamage,'Weekly damage'));card.append(top,stats);const open=()=>cgo('/military-units?id='+encodeURIComponent(x.id));card.onclick=open;card.onkeydown=e=>{if(e.key==='Enter'){open();}};grid.append(card);});if(!shown.length)cempty(grid,'No units match this search.');}
async function load(reset=false){if(loading)return;loading=true;more.disabled=true;more.textContent='LOADING…';if(reset){cursor=null;items=[];cempty(grid,'Loading WarEra military units…');}try{const r=await fetch('/api/community-military-units?limit=60'+(cursor?'&cursor='+encodeURIComponent(cursor):'')+(search.value.trim()?'&search='+encodeURIComponent(search.value.trim()):''));const d=await r.json();if(!r.ok)throw new Error(d.error||'Unable to load units.');items=[...new Map([...items,...(d.items||[])].filter(x=>x?.id).map(x=>[x.id,x])).values()];cursor=d.nextCursor;draw();more.hidden=!d.hasMore;more.textContent='LOAD MORE UNITS';}catch(e){if(reset)cempty(grid,e.message);showToast(e.message);}finally{loading=false;more.disabled=false;}}
let searchTimer=null;search.addEventListener('input',()=>{clearTimeout(searchTimer);searchTimer=setTimeout(()=>load(true),300);});more.onclick=()=>load();await load(true);}
function cmeter(v,max,type,icon){const n=ce('div','community-meter '+(type||''));if(icon)n.append(ce('span','community-cell-icon',icon));n.append(ce('span','community-meter-value',cfmt(v)+(max!==null&&max!==undefined?'/'+cfmt(max):'')));if(v!==null&&max>0){const track=ce('span','community-meter-track'),fill=ce('span','community-meter-fill');fill.style.width=Math.max(0,Math.min(100,v/max*100))+'%';track.append(fill);n.append(track);}return n;}
function ctime(iso){if(!iso)return 'Unavailable';const ms=new Date(iso)-Date.now();if(!Number.isFinite(ms))return 'Unavailable';if(ms<=0)return 'Available';const d=Math.floor(ms/86400000),h=Math.floor(ms%86400000/3600000),m=Math.floor(ms%3600000/60000);return (d?d+'d ':'')+h+'h '+m+'m';}
async function renderMilitaryUnitDetail(id){const view=++viewId;moduleContent.replaceChildren();const back=ce('button','action-button community-back','← ALL MILITARY UNITS'),loading=ce('div','empty-state','Loading unit and member records from WarEra…');back.onclick=()=>cgo('/military-units');moduleContent.append(back,loading);try{const r=await fetch('/api/community-military-units?id='+encodeURIComponent(id)),d=await r.json();if(view!==viewId)return;if(!r.ok)throw new Error(d.error||'Unable to load unit.');loading.remove();const u=d.unit,hero=ce('div','community-detail-head community-unit-profile-head');const owner=u.owner||{};const ownerAvatar=owner.id?avatarImg(owner.avatar,'community-emblem'):cimg(owner.avatar,owner.username||u.name);ownerAvatar.classList.add('community-owner-avatar');hero.append(ownerAvatar);const info=ce('div','community-unit-profile-info');info.append(ce('div','community-unit-owner-kicker','UNIT LEADER'),ce('h2','',owner.username||u.name),(()=>{const p=ce('p','community-unit-rank');const icon=owner.militaryRank!=null&&window.WarEraAssets?.rankIcon(owner.militaryRank);if(icon)p.append(icon);p.append(document.createTextNode('MILITARY RANK '+(owner.militaryRank??'—')+' · LEVEL '+(owner.level??'—')));return p;})(),ce('p','community-unit-name-line',u.name+' · '+(u.country?.name||'Country unavailable')+' · '+(u.recruiting?'Recruiting':'Not recruiting')));hero.append(info);if(owner.id){hero.classList.add('community-owner-clickable');hero.tabIndex=0;hero.setAttribute('role','link');hero.setAttribute('aria-label','Open '+(owner.username||'unit leader')+' player profile');hero.addEventListener('click',()=>cgo('/player?id='+encodeURIComponent(owner.id)));hero.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();cgo('/player?id='+encodeURIComponent(owner.id));}});}const stats=ce('div','community-unit-summary');stats.append(cstat(u.memberCount,'Members'),cstat(u.damage,'Lifetime damage'),cstat(u.weeklyDamage,'Weekly damage'));const section=ce('section'),wrap=ce('div','community-table-wrap'),table=ce('table','community-table'),thead=ce('thead'),tr=ce('tr');const periods=[['monthlyDamage','Month'],['weeklyDamage','Week'],['damage','Total']];let sortKey='monthlyDamage';['#','♟ MEMBER','♥ HEALTH','🍖 HUNGER','⚔ BUILD','💊 PILL','↻ SKILLS RESET'].forEach(x=>tr.append(ce('th','',x)));periods.forEach(([k,l])=>{const th=ce('th','community-dmg-th','✦ '+l.toUpperCase());th.dataset.period=k;th.tabIndex=0;th.setAttribute('role','button');th.title='Rank members by unit damage this '+l.toLowerCase();tr.append(th);});thead.append(tr);const tbody=ce('tbody');const sortBar=ce('div','community-sort');sortBar.append(ce('span','community-sort-label','RANK BY UNIT DAMAGE'));const sortButtons=periods.map(([k,l])=>{const b=ce('button','community-sort-btn',l);b.type='button';b.dataset.period=k;sortBar.append(b);return b;});function drawMembers(){sortButtons.forEach(b=>b.classList.toggle('on',b.dataset.period===sortKey));thead.querySelectorAll('.community-dmg-th').forEach(th=>th.classList.toggle('on',th.dataset.period===sortKey));tbody.replaceChildren();[...(d.members||[])].sort((a,b)=>(b[sortKey]??-1)-(a[sortKey]??-1)).forEach((m,i)=>{const row=ce('tr'),rankCell=ce('td','community-rank'+(i<3?' top'+(i+1):''),String(i+1)),td=ce('td'),identity=ce('div','community-member');identity.append(avatarImg(m.avatar));const nm=ce('div','community-member-link');nm.append(ce('strong','',m.username),ce('small','','LEVEL '+(m.level??'—')));identity.append(nm);identity.classList.add('community-member-clickable');identity.tabIndex=0;identity.setAttribute('role','link');identity.setAttribute('aria-label','Open '+m.username+' player profile');identity.addEventListener('click',()=>cgo('/player?id='+encodeURIComponent(m.id)));identity.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();cgo('/player?id='+encodeURIComponent(m.id));}});td.append(identity);const health=ce('td'),hunger=ce('td'),build=ce('td'),pill=ce('td'),reset=ce('td');health.append(cmeter(m.health?.current,m.health?.max,'','♥'));hunger.append(cmeter(m.hunger?.current,m.hunger?.max,'hunger','🍖'));build.append(ce('span','community-cell-icon',m.build==='Eco'?'¤':'⚔'),ce('strong',m.build==='War'?'community-build-war':m.build==='Eco'?'community-build-eco':'community-build-balanced',m.build));pill.append(ce('span','community-cell-icon','💊'),ce('span',m.pill?.active?'community-pill-active':'community-pill-ready',m.pill?.status||'—'));const ready=m.skillsReset?.available;reset.append(ce('span','community-cell-icon','↻'),ce('span',ready===true?'community-reset-ready':'community-reset-wait',ready===true?'Available':ready===false?ctime(m.skillsReset?.readyAt):'Unavailable'));row.append(rankCell,td,health,hunger,build,pill,reset);periods.forEach(([k])=>{const c=ce('td','community-dmg'+(k===sortKey?' on':''));c.append(ce('span','community-cell-icon','✦'),document.createTextNode(cfmt(m[k])));row.append(c);});tbody.append(row);});if(!tbody.children.length){const row=ce('tr'),cell=ce('td','','No member records were returned by WarEra.');cell.colSpan=10;row.append(cell);tbody.append(row);}}const pick=k=>{sortKey=k;drawMembers();};sortButtons.forEach(b=>b.addEventListener('click',()=>pick(b.dataset.period)));thead.querySelectorAll('.community-dmg-th').forEach(th=>{th.addEventListener('click',()=>pick(th.dataset.period));th.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();pick(th.dataset.period);}});});drawMembers();table.append(thead,tbody);wrap.append(table);section.append(ce('h3','','UNIT MEMBERS'),sortBar,wrap);moduleContent.append(back,hero,stats,section);}catch(e){if(view!==viewId)return;loading.textContent=e.message;showToast(e.message);}}
async function renderAlliancesPage(id=null){if(id){await renderAllianceDetail(id);return;}moduleContent.replaceChildren();const head=ce('div','community-page-head'),title=ce('div'),tools=ce('div','community-toolbar'),search=ce('input');search.type='search';search.placeholder='Search alliances…';tools.append(search);head.append(title,tools);const grid=ce('div','community-grid'),moreWrap=ce('div','community-load-more'),more=ce('button','action-button','LOAD MORE ALLIANCES');more.type='button';more.hidden=true;moreWrap.append(more);moduleContent.append(head,grid,moreWrap);let cursor=null,loading=false,items=[];function draw(){grid.replaceChildren();const q=search.value.trim().toLowerCase(),shown=items.filter(x=>(x.name||'').toLowerCase().includes(q));shown.forEach(x=>{const card=ce('article','community-card');card.tabIndex=0;card.setAttribute('role','button');const top=ce('div','community-card-head');top.append(cimg(x.image,x.name));const info=ce('div');info.append(ce('h3','',x.name));top.append(info);const stats=ce('div','community-stats');stats.append(cstat(x.countries,'Countries'),cstat(x.damage,'Total damage'),cstat(x.weeklyDamage,'Weekly damage'));card.append(top,stats);const open=()=>cgo('/alliances?id='+encodeURIComponent(x.id));card.onclick=open;card.onkeydown=e=>{if(e.key==='Enter')open();};grid.append(card);});if(!shown.length)cempty(grid,'No alliances match this search.');}async function load(){if(loading)return;loading=true;more.disabled=true;try{const r=await fetch('/api/community-alliances?limit=60'+(cursor?'&cursor='+encodeURIComponent(cursor):'')),d=await r.json();if(!r.ok)throw new Error(d.error||'Unable to load alliances.');items=[...new Map([...items,...(d.items||[])].filter(x=>x?.id).map(x=>[x.id,x])).values()];cursor=d.nextCursor;draw();more.hidden=!d.hasMore;}catch(e){cempty(grid,e.message);showToast(e.message);}finally{loading=false;more.disabled=false;}}search.oninput=draw;more.onclick=load;await load();}
async function renderCountryPage(id){if(!id){moduleContent.replaceChildren(ce('div','empty-state','Choose a country from an alliance to inspect its profile.'));return;}const view=++viewId;moduleContent.replaceChildren();const back=ce('button','action-button community-back','← BACK'),loading=ce('div','empty-state','Loading live country intelligence…');back.onclick=()=>history.back();moduleContent.append(back,loading);try{const r=await fetch('/api/community-country?id='+encodeURIComponent(id)),d=await r.json();if(view!==viewId)return;if(!r.ok)throw new Error(d.error||'Unable to load country.');const c=d.country;loading.remove();const hero=ce('div','community-detail-head country-profile-head');const flag=cflagNode(c.code);flag.classList.add('country-profile-flag');hero.append(flag);const info=ce('div');info.append(ce('h2','',c.name),ce('p','',c.scheme||''));hero.append(info);const stats=ce('div','community-bonus-grid');[[c.population,'Population'],[c.activePopulation,'Active population'],[c.development,'Development'],[c.damage,'Lifetime damage'],[c.weeklyDamage,'Weekly damage'],[c.averageDailyDamage,'Avg. daily damage (7-day average)'],[c.wealth,'Country wealth'],[c.productionBonus,'Production bonus']].forEach(([v,l])=>stats.append(cstat(v,l)));const chartSection=ce('section','country-chart-section');chartSection.append(ce('h3','','DAMAGE OVERVIEW'),ce('p','combat-intro','Daily figure is calculated from the latest weekly damage ranking divided by seven; it is an average, not a live daily counter.'));const chart=ce('div','country-damage-chart'),daily=ce('div','country-damage-ring');daily.style.background='radial-gradient(circle at center,#17120e 57%,transparent 59%),conic-gradient(#c8a574 0 14.2857%,#493a2b 14.2857% 100%)';daily.append(ce('strong','',c.averageDailyDamage===null?'—':cfmt(c.averageDailyDamage)),ce('span','','AVG / DAY'));const weekly=ce('div','country-damage-bars');[[c.averageDailyDamage,'Avg. daily damage'],[c.weeklyDamage,'Weekly damage'],[c.damage,'Lifetime damage']].forEach(([v,label])=>{const item=ce('div','country-damage-bar-item'),top=ce('div','');top.append(ce('span','',label),ce('b','',cfmt(v)));const track=ce('div','country-damage-track'),fill=ce('i',''),max=Math.max(c.damage||0,c.weeklyDamage||0,c.averageDailyDamage||0,1);fill.style.width=(v===null?0:Math.max(0,v/max*100))+'%';track.append(fill);item.append(top,track);weekly.append(item);});chart.append(daily,weekly);chartSection.append(chart);const extra=ce('div','community-bonus-grid');[['Average development',c.averageDevelopment],['Core development',c.coreDevelopment],['Bounty',c.bounty],['Region difference',c.regionDifference],['Ruling party',c.rulingParty],['Specialized item',c.specializedItem],['Unrest',c.unrest?.value??c.unrest?.level],['Alliance ID',c.allianceId]].forEach(([k,v])=>extra.append(cstat(v,k)));const relations=ce('section');[['ALLIES',c.allies],['COUNTRIES AT WAR',c.warsWith]].forEach(([label,rows])=>{relations.append(ce('h3','',label));const list=ce('div','community-country-list');(rows||[]).forEach(x=>{const card=ce('article','community-country community-country-clickable');const countryName=ce('strong','');countryName.append(cflagNode(x.code),document.createTextNode(' '+x.name));card.append(countryName);card.onclick=()=>cgo('/country?id='+encodeURIComponent(x.id));list.append(card);});if(!list.children.length)list.append(ce('p','combat-intro','No public entries returned.'));relations.append(list);});moduleContent.append(back,hero,stats,chartSection,ce('h3','','ADDITIONAL COUNTRY DATA'),extra,relations);}catch(e){if(view!==viewId)return;loading.textContent=e.message;showToast(e.message);}}
async function renderAllianceDetail(id){const view=++viewId;moduleContent.replaceChildren();const back=ce('button','action-button community-back','← ALL ALLIANCES'),loading=ce('div','empty-state','Loading alliance and country data…');back.onclick=()=>cgo('/alliances');moduleContent.append(back,loading);try{const r=await fetch('/api/community-alliances?id='+encodeURIComponent(id)),d=await r.json();if(view!==viewId)return;if(!r.ok)throw new Error(d.error||'Unable to load alliance.');loading.remove();const a=d.alliance,hero=ce('div','community-detail-head');hero.append(cimg(a.image,a.name));const info=ce('div');info.append(ce('h2','',a.name));hero.append(info);const stats=ce('div','community-bonus-grid');stats.append(cstat(a.damage,'Total damage'),cstat(a.weeklyDamage,'Weekly damage'),cstat(a.development,'Development'),cstat(a.averageDevelopment,'Average development'),cstat(a.population,'Population'));const bonusTitle=ce('h3','','COMBINED STRATEGIC BONUSES'),bonusGrid=ce('div','community-bonus-grid'),bonus=d.strategicBonuses?.bonuses??d.strategicBonuses,bonusValues={...(bonus?.skills&&typeof bonus.skills==='object'?bonus.skills:{}),...(bonus&&typeof bonus==='object'?Object.fromEntries(Object.entries(bonus).filter(([k,v])=>k!=='skills'&&typeof v==='number')):{})};if(Object.keys(bonusValues).length){Object.entries(bonusValues).forEach(([k,v])=>{const box=ce('div','community-bonus');box.append(ce('strong','',(v>0?'+':'')+cfmt(v)),ce('span','',k.replace(/[A-Z]/g,' $&')));bonusGrid.append(box);});}if(!bonusGrid.children.length)bonusGrid.append(ce('p','combat-intro','Combined bonuses were not returned by the current WarEra API response.'));const countryTitle=ce('h3','','MEMBER COUNTRIES'),countries=ce('div','community-country-list');(d.countries||[]).forEach(c=>{const box=ce('article','community-country'),name=ce('strong','');name.append(cflagNode(c.code),document.createTextNode(' '+c.name));box.append(name,ce('small','','⚔ Damage '+cfmt(c.damage)+' · 🏗 Development '+cfmt(c.development)+' · 👥 Population '+cfmt(c.population)));box.classList.add('community-country-clickable');box.tabIndex=0;box.setAttribute('role','link');const open=()=>cgo('/country?id='+encodeURIComponent(c.id));box.addEventListener('click',open);box.addEventListener('keydown',e=>{if(e.key==='Enter')open();});countries.append(box);});if(!countries.children.length)countries.append(ce('p','combat-intro','No member-country details were returned.'));moduleContent.append(back,hero,stats,bonusTitle,bonusGrid,countryTitle,countries);}catch(e){if(view!==viewId)return;loading.textContent=e.message;showToast(e.message);}}

function renderPlayerPage(){
  moduleContent.replaceChildren();
  const intro=document.createElement('p');intro.className='combat-intro';
  intro.textContent='Search a public WarEra username to view the player profile and available stats.';
  const form=document.createElement('form');form.className='combat-search-form';
  const label=document.createElement('label');label.textContent='WARERA USERNAME';
  const row=document.createElement('div');row.className='search-row';
  const input=document.createElement('input');input.placeholder='Enter player username';input.autocomplete='off';input.required=true;input.minLength=2;
  const button=document.createElement('button');button.type='submit';button.textContent='SEARCH PLAYER ↗';
  row.append(input,button);attachPlayerAutocomplete(input,player=>loadPlayerProfile(player.id));form.append(label,row);
  form.addEventListener('submit',async event=>{
    event.preventDefault();const query=input.value.trim();if(query.length<2)return;
    const view=viewId;
    button.disabled=true;button.textContent='SEARCHING…';
    try{
      const response=await fetch('/api/player-search?q='+encodeURIComponent(query),{headers:{Accept:'application/json'}});
      const data=await response.json();if(view!==viewId)return;if(!response.ok)throw new Error(data.error||'Player search failed.');
      const matches=Array.isArray(data.results)?data.results:[];
      const exact=matches.find(player=>(player.username||'').toLowerCase()===query.toLowerCase());
      if(exact){await loadPlayerProfile(exact.id);return;}
      if(!matches.length){showToast('No matching player found.');return;}
      renderPlayers(matches);
    }catch(error){if(view===viewId)showToast(error.message||'Player search failed.');}
    finally{button.disabled=false;button.textContent='SEARCH PLAYER ↗';}
  });
  moduleContent.append(intro,form);
}

// Shown when a battle did not load.
function renderCombatSearchForm(){
  viewId++;
  const root=btEl('div','bt'),panel=btEl('section','bt-panel'),head=btEl('div','bt-panel-head'),all=btEl('button','bt-tool'),picker=createBattlePicker();
  panel.id='battle-search';
  all.type='button';all.append(btIcon('back'),'All wars');all.addEventListener('click',openAllWars);
  head.append(btEl('h4','','Choose a battle'),all);panel.append(head,picker.el);root.append(panel);
  moduleContent.replaceChildren(root);picker.load();
}

async function loadCombatGear(username,root){
  const status=root.querySelector('#combat-gear-status');
  const results=root.querySelector('#combat-gear-results');
  const button=root.querySelector('button[type="submit"]');
  button.disabled=true;
  status.textContent='Searching WarEra player…';
  results.replaceChildren();
  try{
    const searchResponse=await fetch('/api/player-search?q='+encodeURIComponent(username),{headers:{Accept:'application/json'}});
    const searchData=await searchResponse.json();
    if(!searchResponse.ok)throw new Error(searchData.error||'Player search failed.');
    const match=(searchData.results||[]).find(player=>String(player.username||'').toLowerCase()===username.toLowerCase());
    if(!match)throw new Error('No exact username match was found. Use the full in-game username to avoid loading the wrong player.');
    status.textContent='Loading profile and equipment-market prices…';
    const [profileResponse,marketResponse]=await Promise.all([
      fetch('/api/player-profile?id='+encodeURIComponent(match.id),{headers:{Accept:'application/json'}}),
      fetch('/api/gear-market',{headers:{Accept:'application/json'}})
    ]);
    const profileData=await profileResponse.json();
    const marketData=await marketResponse.json();
    if(!profileResponse.ok)throw new Error(profileData.error||'Player profile unavailable.');
    if(!marketResponse.ok)throw new Error(marketData.error||'Live equipment market is unavailable.');
    renderCombatGearResults(results,profileData.profile,marketData);
    status.textContent='Profile loaded · Market source: '+marketData.source+' · '+marketData.priceBasis+'.';
  }catch(error){
    status.textContent=error.message||'Could not load planner data.';
  }finally{
    button.disabled=false;
  }
}

function renderCombatGearResults(root,profile,market){
  root.replaceChildren();
  const items=Array.isArray(market.items)?market.items:[];
  const equipped=Array.isArray(profile.equipment)?profile.equipment:[];
  const profileCard=document.createElement('article');
  profileCard.className='combat-gear-card';
  const heading=document.createElement('h3');
  heading.textContent=(profile.username||'Player')+' · Combat profile';
  profileCard.append(heading);
  const skills=profile.skills||{};
  const skillNames=[['attack','Attack'],['precision','Precision'],['criticalChance','Critical chance'],['criticalDamages','Critical damage'],['armor','Armor'],['dodge','Dodge'],['health','Health'],['hunger','Hunger'],['lootChance','Loot chance']];
  const grid=document.createElement('div');
  grid.className='combat-gear-stats';
  for(const [key,label] of skillNames){
    const value=skills[key]?.total??skills[key]?.value??skills[key]?.level;
    const cell=document.createElement('div');
    const name=document.createElement('span');name.textContent=label;
    const amount=document.createElement('strong');amount.textContent=value==null?'—':Number(value).toLocaleString();
    cell.append(name,amount);grid.append(cell);
  }
  profileCard.append(grid);
  const equippedTitle=document.createElement('h4');equippedTitle.textContent='Currently equipped';
  profileCard.append(equippedTitle);
  const equippedList=document.createElement('div');equippedList.className='combat-gear-equipped';
  equipped.forEach(item=>{
    const entry=document.createElement('span');
    const itemIcon=window.WarEraAssets?.itemIcon(item.code,{size:'sm',rarity:item.rarity,alt:''});
    if(itemIcon){entry.classList.add('wa-chip');entry.append(itemIcon);}
    entry.append(document.createTextNode((item.slot||'Item')+': '+(item.code||'Unknown')+(item.rarity?' · '+item.rarity:'')));
    equippedList.append(entry);
  });
  if(!equippedList.childElementCount)equippedList.textContent='No equipped items were returned by the profile API.';
  profileCard.append(equippedList);
  const planner=document.createElement('article');planner.className='combat-gear-card combat-gear-loadout';
  const plannerTitle=document.createElement('h3');plannerTitle.textContent='Build a loadout';
  const intro=document.createElement('p');intro.className='combat-gear-source';
  intro.textContent='Choose equipment by slot. Estimated cost uses the observed 7-day median sale price, not a live asking price.';
  planner.append(plannerTitle,intro);
  const slots=[['boots','Boots'],['chest','Chest'],['gloves','Gloves'],['helmet','Helmet'],['pants','Pants'],['weapon','Weapon']];
  const controls=document.createElement('div');controls.className='combat-gear-loadout-grid';
  const selections=new Map();
  const totalValue=document.createElement('strong');
  const selectedCount=document.createElement('span');
  const summary=document.createElement('div');summary.className='combat-gear-total';
  const totalLabel=document.createElement('span');totalLabel.textContent='ESTIMATED TOTAL · COINS';
  totalValue.textContent='—';selectedCount.textContent='Select items to calculate a loadout cost.';
  summary.append(totalLabel,totalValue,selectedCount);
  const formatPrice=value=>Number(value).toLocaleString(undefined,{minimumFractionDigits:0,maximumFractionDigits:3});
  function updateTotal(){
    let total=0,count=0,missing=0,trades=0;
    selections.forEach(select=>{
      const item=items.find(row=>row.code===select.value);
      if(!item)return;
      count++;
      if(Number.isFinite(item.median7d))total+=item.median7d;else missing++;
      trades+=Number(item.trades7d)||0;
    });
    totalValue.textContent=count?(missing?'Partial · '+formatPrice(total):formatPrice(total)):'—';
    selectedCount.textContent=count+' / '+slots.length+' slots selected'+(missing?' · '+missing+' missing prices':'')+' · '+trades.toLocaleString()+' trades in 7d';
  }
  slots.forEach(([slot,label])=>{
    const group=document.createElement('label');group.className='combat-gear-slot';
    const caption=document.createElement('span');caption.textContent=label.toUpperCase();
    const select=document.createElement('select');select.setAttribute('aria-label',label+' selection');
    const empty=document.createElement('option');empty.value='';empty.textContent='— Select '+label+' —';select.append(empty);
    const matching=items.filter(item=>item.slot===slot).sort((a,b)=>(a.median7d??Infinity)-(b.median7d??Infinity));
    matching.forEach(item=>{
      const option=document.createElement('option');option.value=item.code;
      option.textContent=item.name+' · '+(Number.isFinite(item.median7d)?formatPrice(item.median7d)+' coins':'No 7d price');
      select.append(option);
    });
    const current=equipped.find(item=>String(item.slot||'').toLowerCase().includes(slot)||String(item.code||'').toLowerCase().startsWith(slot));
    if(current&&matching.some(item=>item.code===current.code))select.value=current.code;
    const detail=document.createElement('small');detail.textContent=matching.length+' market item'+(matching.length===1?'':'s')+' available';
    const preview=document.createElement('span');preview.className='wa-slot-preview';
    const showPreview=()=>{preview.replaceChildren();const icon=window.WarEraAssets?.itemIcon(select.value||(slot==='weapon'?'':slot),{size:'md',alt:''});if(icon)preview.append(icon);preview.classList.toggle('is-empty',!select.value);};
    select.addEventListener('change',showPreview);
    select.addEventListener('change',()=>{
      const item=matching.find(row=>row.code===select.value);
      detail.textContent=item?formatPrice(item.median7d)+' coins · '+item.trades7d+' trades / 7d':matching.length+' market item'+(matching.length===1?'':'s')+' available';
      updateTotal();
    });
    group.append(caption,preview,select,detail);controls.append(group);selections.set(slot,select);showPreview();
    if(select.value){const selected=matching.find(item=>item.code===select.value);if(selected)detail.textContent=formatPrice(selected.median7d)+' coins · '+selected.trades7d+' trades / 7d';}
  });
  const cheapestButton=document.createElement('button');
  cheapestButton.type='button';cheapestButton.className='combat-gear-market-link';cheapestButton.textContent='AUTO-SELECT LOWEST-COST LOADOUT';
  cheapestButton.addEventListener('click',()=>{
    slots.forEach(([slot])=>{
      const select=selections.get(slot);
      const candidates=items.filter(item=>item.slot===slot&&Number.isFinite(item.median7d)).sort((a,b)=>a.median7d-b.median7d);
      if(candidates.length){select.value=candidates[0].code;select.dispatchEvent(new Event('change'));}
    });
  });
  planner.append(controls,cheapestButton,summary);
  const marketCard=document.createElement('article');marketCard.className='combat-gear-card';
  const marketHeading=document.createElement('h3');marketHeading.textContent='Equipment market · '+items.length+' items';
  marketCard.append(marketHeading);
  const source=document.createElement('p');source.className='combat-gear-source';
  source.textContent=(market.priceBasis||'7-day median of completed trades')+' · Updated '+(market.updatedAt?new Date(market.updatedAt).toLocaleString():'time unavailable');
  marketCard.append(source);
  const tableWrap=document.createElement('div');tableWrap.className='combat-gear-table-wrap';
  const table=document.createElement('table');table.className='combat-gear-table';
  const thead=document.createElement('thead');thead.innerHTML='<tr><th>Item</th><th>Slot</th><th>7d trades</th><th>7d median</th><th>30d median</th><th>Last sale</th></tr>';table.append(thead);
  const tbody=document.createElement('tbody');
  items.slice().sort((a,b)=>String(a.slot).localeCompare(String(b.slot))||(a.median7d??Infinity)-(b.median7d??Infinity)).forEach(item=>{
    const tr=document.createElement('tr');
    const values=[item.name,item.slot,Number(item.trades7d||0).toLocaleString(),item.median7d==null?'—':formatPrice(item.median7d),item.median30d==null?'—':formatPrice(item.median30d),item.lastSale==null?'—':formatPrice(item.lastSale)];
    values.forEach((value,index)=>{const td=document.createElement('td');const icon=index===0&&window.WarEraAssets?.itemIcon(item.code,{size:'sm',title:false,alt:''});if(icon){td.className='wa-cell';td.append(icon,document.createTextNode(String(value)));}else td.textContent=String(value);tr.append(td);});tbody.append(tr);
  });
  table.append(tbody);tableWrap.append(table);marketCard.append(tableWrap);
  const link=document.createElement('a');link.href=market.sourceUrl;link.target='_blank';link.rel='noopener noreferrer';
  link.textContent='Open original equipment market ↗';link.className='combat-gear-market-link';marketCard.append(link);
  root.append(profileCard,planner,marketCard);
  renderCombatDamageSimulator(root,profile);
  updateTotal();
}

function renderCombatDamageSimulator(root,profile){
  const skills=profile.skills||{};
  const num=v=>Number.isFinite(Number(v))?Number(v):0;
  const getSkill=(key,fallback)=>{const value=skills[key]?.total??skills[key]?.value;return Number.isFinite(Number(value))?Number(value):fallback;};
  // WarEra's "total" already includes overflow, military rank, ammo and pill. The simulator applies those
  // itself, so it is prefilled with the pre-multiplier parts (skill + worn gear + strategic bonuses).
  const getBase=(key,fallback)=>{const s=skills[key];if(!s||(s.value==null&&s.total==null))return fallback;if(s.value==null)return num(s.total)-num(s.overflow)-num(s.limited);return num(s.value)+num(s.weapon)+num(s.equipment)+num(s.strategic)+num(s.prestige);};
  const rankPercent=Number.isFinite(Number(profile.rankBonusPercent))?Number(profile.rankBonusPercent):num(skills.attack?.militaryRankPercent);
  const panel=document.createElement('article');panel.className='combat-gear-card combat-gear-simulator';
  const title=document.createElement('h3');title.textContent='Damage & survivability simulator';
  const note=document.createElement('p');note.className='combat-gear-source';
  note.textContent='Expected-value model checked against live WarEra game config and player stat breakdowns. Skill + worn gear values are prefilled (before rank, ammo and pill); you can adjust them. Selected market gear is not assigned invented stat bonuses. Single hits vary a little around this average.';
  panel.append(title,note);
  const fields=[
    ['attack','Attack (skill + weapon)',getBase('attack',100),0,10000,''],
    ['precision','Precision % (skill + gloves)',getBase('precision',50),0,200,'%'],
    ['critChance','Critical chance % (skill + weapon)',getBase('criticalChance',10),0,200,'%'],
    ['critDamage','Critical damage bonus % (skill + helmet)',getBase('criticalDamages',100),0,1000,'%'],
    ['rank','Military rank bonus %',rankPercent,0,500,'%'],
    ['armor','Armor points',getSkill('armor',0),0,1000,''],
    ['dodge','Dodge points',getSkill('dodge',0),0,1000,''],
    ['health','Current health',getSkill('health',100),1,100000,''],
    ['lootChance','Loot chance %',getSkill('lootChance',5),0,1000,'%'],
    ['shots','Number of attacks',20,1,10000,'']
  ];
  const form=document.createElement('div');form.className='combat-gear-sim-grid';
  const controls={};
  fields.forEach(([key,label,value,min,max,suffix])=>{
    const wrap=document.createElement('label');wrap.className='combat-gear-sim-field';
    const caption=document.createElement('span');caption.textContent=label;
    const input=document.createElement('input');input.type='number';input.min=String(min);input.max=String(max);input.step='any';input.value=String(value);input.dataset.sim=key;
    const unit=document.createElement('small');unit.textContent=suffix||' ';
    wrap.append(caption,input,unit);form.append(wrap);controls[key]=input;
  });
  const options=document.createElement('div');options.className='combat-gear-sim-options';
  const ammoLabel=document.createElement('label');ammoLabel.textContent='Ammo';
  const ammo=document.createElement('select');
  [['1','No ammo bonus'],['1.1','Light ammo (+10%)'],['1.2','Ammo (+20%)'],['1.4','Heavy ammo (+40%)']].forEach(([v,l])=>{const o=document.createElement('option');o.value=v;o.textContent=l;ammo.append(o);});
  ammoLabel.append(ammo);
  const pillLabel=document.createElement('label');pillLabel.textContent='Pill status';
  const pill=document.createElement('select');
  [['1','No pill modifier'],['1.6','Buff active (+60%)'],['0.4','Debuff active (−60%)']].forEach(([v,l])=>{const o=document.createElement('option');o.value=v;o.textContent=l;pill.append(o);});
  pillLabel.append(pill);
  // Start from the player's current ammo and pill state so the first result matches their live attack.
  const ammoNow={10:'1.1',20:'1.2',40:'1.4'}[num(skills.attack?.ammoPercent)];if(ammoNow)ammo.value=ammoNow;
  if(num(skills.attack?.buffsPercent)>0)pill.value='1.6';else if(num(skills.attack?.debuffsPercent)>0)pill.value='0.4';
  const bonusLabel=document.createElement('label');bonusLabel.textContent='Other battle bonus % (−25 with no capital link)';
  const bonus=document.createElement('input');bonus.type='number';bonus.min='-100';bonus.max='135';bonus.value='0';bonus.step='1';bonusLabel.append(bonus);
  options.append(ammoLabel,pillLabel,bonusLabel);
  const output=document.createElement('div');output.className='combat-gear-sim-output';
  const results=document.createElement('div');results.className='combat-gear-sim-results';
  const caveat=document.createElement('p');caveat.className='combat-gear-source';
  caveat.textContent='Formula: attack = (skill + weapon + 4 × precision over 100%) × ammo × pill × (1 + rank bonus) × (1 + battle bonus). A landed hit crits for × (1 + crit damage %), with +4 crit damage per crit chance point over 100%. Misses deal half damage and cannot crit. Armor and dodge use total ÷ (total + 40); a non-dodged attack costs 10 health × (1 − armor). Battle bonuses (country, orders, alliance, MU HQ…) add up and are entered as one combined percentage, which can be negative: no capital link is −25%, and the total never goes below −100%.';
  function calculate(){
    const n=key=>Math.max(0,Number(controls[key].value)||0);
    const rawPrecision=n('precision');
    const rawCrit=n('critChance');
    const attack=(n('attack')+Math.max(0,rawPrecision-100)*4)*Number(ammo.value)*Number(pill.value)*(1+n('rank')/100)*(1+Math.min(135,Math.max(-100,Number(bonus.value)||0))/100);
    const precision=Math.min(100,rawPrecision)/100;
    const crit=Math.min(100,rawCrit)/100;
    const critBonus=(n('critDamage')+Math.max(0,rawCrit-100)*4)/100;
    const armor=softcap40(n('armor'));
    const dodge=softcap40(n('dodge'));
    const expectedPerAttack=attack*((1-precision)*0.5+precision*(1+crit*critBonus));
    const shots=n('shots');
    const expectedTotal=expectedPerAttack*shots;
    const expectedHealthLoss=(1-dodge)*Math.max(0.1,Math.floor(10*(1-armor)*10+1e-9)/10);
    const expectedHealth=expectedHealthLoss*shots;
    const survival=expectedHealthLoss>0?Math.floor(n('health')/expectedHealthLoss):Infinity;
    const values=[
      ['Expected damage / attack',expectedPerAttack.toLocaleString(undefined,{maximumFractionDigits:2})],
      ['Expected damage / '+shots+' attacks',expectedTotal.toLocaleString(undefined,{maximumFractionDigits:2})],
      ['Damage on landed critical hit',(attack*(1+critBonus)).toLocaleString(undefined,{maximumFractionDigits:2})],
      ['Hit chance', (precision*100).toFixed(1)+'%'],
      ['Critical chance on landed hit',(crit*100).toFixed(1)+'%'],
      ['Effective armor',(armor*100).toFixed(1)+'%'],
      ['Effective dodge',(dodge*100).toFixed(1)+'%'],
      ['Expected health lost / attack',expectedHealthLoss.toFixed(2)],
      ['Expected health lost / '+shots+' attacks',expectedHealth.toFixed(2)],
      ['Estimated attacks until health depleted',Number.isFinite(survival)?survival.toLocaleString():'No expected health loss'],
      ['Expected normal cases / '+shots+' attacks',(n('lootChance')/100*shots).toFixed(2)] ,
      ['Expected elite cases / '+shots+' attacks',(n('lootChance')/10000*shots).toFixed(4)]
    ];
    results.replaceChildren();
    values.forEach(([label,value])=>{const cell=document.createElement('div');cell.className='combat-gear-sim-metric';const strong=document.createElement('strong');strong.textContent=value;const caption=document.createElement('span');caption.textContent=label;cell.append(strong,caption);results.append(cell);});
    output.replaceChildren(results);
  }
  [...Object.values(controls),ammo,pill,bonus].forEach(control=>control.addEventListener('input',calculate));
  [ammo,pill].forEach(control=>control.addEventListener('change',calculate));
  panel.append(form,options,output,caveat);root.append(panel);calculate();
}
async function loadCombatDetails(battleId,quiet=false,since=null){
  // quiet ('auto' for a refresh nobody asked for) keeps what is on screen until the new data is here.
  // since: skip a cached reply that is older than this time.
  const view=quiet?viewId:++viewId;
  if(!quiet)moduleContent.innerHTML='<div class="empty-state"><strong>Loading combat data…</strong><span>Fetching battle, round and latest hit records.</span></div>';
  try{
    const response=await fetch('/api/combat-details?id='+encodeURIComponent(battleId),{headers:{Accept:'application/json'}});
    const data=await response.json();
    if(view!==viewId)return;
    if(!response.ok)throw new Error(data.error || 'Could not load combat data.');
    if(since&&new Date(data.fetchedAt)<new Date(since))return;
    renderCombatDetails(data);
  }catch(error){
    if(view!==viewId)return;
    if(quiet!=='auto')showToast(error.message || 'Could not load combat data.');
    if(quiet)return;
    renderCombatSearchForm();
  }
}

// ---- Battle detail view: geometric battlefield card, live round gauges, named hit feed ----
const BT_WEAPONS={knife:'Knife',gun:'Gun',rifle:'Rifle',sniper:'Sniper',tank:'Tank',jet:'Jet'};
const BT_AMMO={lightammo:'Light ammo',ammo:'Ammo',heavyammo:'Heavy ammo'};
function btEl(tag,className,text){const el=document.createElement(tag);if(className)el.className=className;if(text!==undefined&&text!==null)el.textContent=text;return el;}
function btAgo(value){
  const t=new Date(value).getTime();if(!Number.isFinite(t))return '';
  const s=Math.max(0,Math.round((Date.now()-t)/1000));
  if(s<60)return s+'s ago';if(s<3600)return Math.floor(s/60)+'m ago';if(s<86400)return Math.floor(s/3600)+'h ago';
  return new Date(t).toLocaleDateString();
}
function btCountdown(value){
  const t=new Date(value).getTime();if(!Number.isFinite(t))return '';
  const s=Math.round((t-Date.now())/1000);if(s<=0)return 'now';
  const m=Math.floor(s/60),r=s%60;return m?m+'m '+String(r).padStart(2,'0')+'s':r+'s';
}
function btWeapon(hit){
  const code=String(hit.weapon?.code||'').toLowerCase();
  const base=Object.keys(BT_WEAPONS).find(k=>code.startsWith(k));
  return base?{base,label:BT_WEAPONS[base]}:{base:null,label:'Unarmed'};
}
function btHexFrame(content,side,extra){
  const frame=btEl('span','bt-hex bt-'+side+(extra?' '+extra:''));
  const inner=btEl('span','bt-hex-inner');inner.append(content);frame.append(inner);return frame;
}
// The flag of a country, or the logo of a tournament team.
function btFlag(sideData){
  const code=countryFlagCode(sideData?.countryCode),logo=/^https:\/\//i.test(sideData?.avatarUrl||'')?sideData.avatarUrl:null;
  const makeText=()=>btEl('span','bt-flag-text',String(sideData?.countryCode||sideData?.countryName||'?').toUpperCase().slice(0,2));
  if(!code&&!logo)return makeText();
  const img=document.createElement('img');img.className='bt-flag'+(code?'':' bt-logo');img.src=code?'https://flagcdn.com/w160/'+code+'.png':logo;img.alt=(sideData.countryName||'Country')+(code?' flag':' logo');img.loading='lazy';img.referrerPolicy='no-referrer';
  img.onerror=()=>img.replaceWith(makeText());
  return img;
}
function btAvatar(player,side){
  return btHexFrame(avatarImg(player?.avatarUrl,'bt-avatar-img'),side,'bt-avatar');
}
function btSideStats(hits){
  const sample=Array.isArray(hits)?hits:[];
  const landed=sample.filter(h=>!h.isMissed);
  const crits=landed.filter(h=>h.isCriticalHit).length;
  const dmg=sample.map(h=>Number(h.damages)).filter(Number.isFinite);
  return {
    count:sample.length,
    accuracy:sample.length?Math.round(landed.length/sample.length*100):null,
    crit:landed.length?Math.round(crits/landed.length*100):null,
    avg:dmg.length?dmg.reduce((a,b)=>a+b,0)/dmg.length:null,
    top:dmg.length?Math.max(...dmg):null
  };
}

// ---- Live updates: numbers count to their new value and rows fade in, the page itself is not redrawn ----
const btTweens=new WeakMap();
// steady: run evenly until the next update instead of a short count.
function btNumber(el,value,format,steady=false){
  const last=btTweens.get(el);
  const from=last?.now;
  if(last?.to===value&&last.format===format)return;
  cancelAnimationFrame(last?.frame);
  const state={now:value,to:value,format,frame:0};btTweens.set(el,state);
  if(!Number.isFinite(from)||!Number.isFinite(value)||from===value||matchMedia('(prefers-reduced-motion: reduce)').matches){el.textContent=format(value);return;}
  const start=performance.now();
  const step=time=>{
    const p=Math.max(0,Math.min(1,(time-start)/(steady?LIVE_POLL+400:900)));
    state.now=p<1?from+(value-from)*(steady?p:1-Math.pow(1-p,3)):value;
    el.textContent=format(state.now);
    if(p<1&&el.isConnected)state.frame=requestAnimationFrame(step);
  };
  state.now=from;state.frame=requestAnimationFrame(step);
}
// Puts the elements in this order and only touches the ones that are out of place.
function btPlace(box,els){els.forEach((el,index)=>{if(box.children[index]!==el)box.insertBefore(el,box.children[index]||null);});}

// ---- Contracts column: mercenary contracts of the battle and each unit's bids, live ----
const LIVE_POLL=3000,HITS_SHOWN=5,RATE_WINDOW=9000,TICK_LENGTH=120000;
const CT_ENDED={won:'Taken',expiredNoBids:'No bids',expiredBattle:'Battle ended',expiredRound:'Round ended',cancelled:'Cancelled'};
let contractsPanel=null;
function ctMoney(value){return value===null||value===undefined?'—':Number(value).toLocaleString(undefined,{maximumFractionDigits:2});}
// Fades a new contract or bid in. The class goes away afterwards, so moving the
// column when a new round redraws the page does not play it again.
function ctFadeIn(el){el.classList.add('ct-new');el.addEventListener('animationend',event=>{if(event.target===el&&event.animationName==='ctGlow')el.classList.remove('ct-new');});}

function createContractsPanel(battle){
  const el=btEl('aside','bt-panel ct');el.setAttribute('aria-label','Mercenary contracts');
  const head=btEl('div','bt-panel-head');
  const state=btEl('span','bt-status ct-state');
  head.append(btEl('h4','','Contracts'),state);
  const list=btEl('div','ct-list');
  const note=btEl('p','profile-empty','Loading contracts…');
  const openBox=btEl('div','ct-group'),endedTitle=btEl('span','bt-mini-label ct-ended-title','Finished'),endedBox=btEl('div','ct-group');
  endedTitle.hidden=true;
  list.append(note,openBox,endedTitle,endedBox);el.append(head,list);

  const panel={battleId:battle.id,isActive:battle.isActive===true,el,list,paint:null,roundId:null,reloadedFor:null,changedAt:null};
  const cards=new Map();
  let loaded=false;

  function setState(live,text){state.className='bt-status ct-state'+(live?' bt-live':'');state.replaceChildren(btEl('i'),text);}
  function tick(){
    cards.forEach(card=>{
      const left=card.data.status==='active'?btCountdown(card.data.expiresAt):'';
      if(left)card.status.textContent=left==='now'?'Closing…':left;
      card.bids.forEach(bid=>{bid.ago.textContent=btAgo(bid.at);});
    });
  }
  function makeBid(bid){
    const row=document.createElement(bid.unitId?'a':'div');row.className='ct-bid';
    if(bid.unitId){
      row.href='/military-units?id='+encodeURIComponent(bid.unitId);
      row.addEventListener('click',event=>{if(event.metaKey||event.ctrlKey||event.shiftKey||event.button!==0)return;event.preventDefault();cgo(row.getAttribute('href'));window.scrollTo({top:0,behavior:'smooth'});});
    }
    const name=btEl('strong','ct-unit'),ago=btEl('small','');
    const who=btEl('span','ct-who');who.append(name,ago);
    const price=btEl('span','ct-price');price.append(btEl('b','',ctMoney(bid.payout)),btEl('small','',ctMoney(bid.perK)+' / 1K'));
    const logo=btEl('span','ct-logo');
    row.append(logo,who,price);
    return {el:row,name,logo,ago,at:bid.bidAt,unit:undefined};
  }
  function makeCard(data){
    const card=btEl('article','ct-card ct-'+(data.side==='defender'?'d':'a'));
    const top=btEl('div','ct-top');
    const country=btEl('span','ct-country');country.append(btHexFrame(btFlag(data),data.side==='defender'?'d':'a','bt-flag-mini'),btEl('span','',data.countryName||'Unknown'));
    const status=btEl('span','ct-status');top.append(country,status);
    const terms=btEl('div','ct-terms');
    const damage=btEl('span','');damage.append(btEl('b','',formatWarDamage(data.minimumDamage)),' damage');
    const budget=btEl('span','');budget.append('for ',btEl('b','',ctMoney(data.budget)));
    terms.append(damage,budget);
    card.append(top,terms);
    const tags=[data.payerName?'Paid by '+data.payerName:'',data.professionalsOnly?'Professionals only':''].filter(Boolean);
    if(tags.length)card.append(btEl('small','ct-tags',tags.join(' · ')));
    const rows=btEl('div','ct-bids'),empty=btEl('p','ct-none','No bids yet');
    card.append(rows,empty);
    return {el:card,status,rows,empty,bids:new Map(),data};
  }
  function updateCard(card,data,units,animate){
    card.data=data;
    const open=data.status==='active';
    card.el.classList.toggle('is-open',open);
    card.el.classList.toggle('is-won',data.status==='won');
    if(!open)card.status.textContent=CT_ENDED[data.status]||'Closed';
    card.empty.hidden=!open||data.bids.length>0;
    // Bids arrive oldest first and every new one is lower, so the newest goes on top.
    data.bids.forEach((bid,index)=>{
      const key=bid.unitId+'|'+bid.bidAt;
      let row=card.bids.get(key);
      if(!row){
        row=makeBid(bid);card.bids.set(key,row);card.rows.prepend(row.el);
        if(animate)ctFadeIn(row.el);
      }
      const unit=units[bid.unitId]||null;
      // A name that failed to load is filled in by a later update.
      if(row.unit===undefined||(unit&&!row.unit)){
        row.unit=unit;row.name.textContent=unit?.name||'Military unit';row.logo.replaceChildren(avatarImg(unit?.avatarUrl,''));
      }
      row.el.classList.toggle('is-best',index===data.bids.length-1&&(open||data.status==='won'));
    });
  }
  function update(data){
    const units=data.units||{},contracts=Array.isArray(data.contracts)?data.contracts:[];
    const ids=new Set(contracts.map(item=>item.id));
    cards.forEach((card,id)=>{if(!ids.has(id)){card.el.remove();cards.delete(id);}});
    contracts.forEach(item=>{
      let card=cards.get(item.id);const isNew=!card;
      if(isNew){card=makeCard(item);cards.set(item.id,card);}
      const closed=!isNew&&card.data.status==='active'&&item.status!=='active';
      updateCard(card,item,units,loaded&&!isNew);
      if(loaded&&(isNew||closed))ctFadeIn(card.el);
    });
    const all=contracts.map(item=>cards.get(item.id)).sort((a,b)=>new Date(b.data.createdAt)-new Date(a.data.createdAt));
    const open=all.filter(card=>card.data.status==='active'),ended=all.filter(card=>card.data.status!=='active');
    btPlace(openBox,open.map(card=>card.el));btPlace(endedBox,ended.map(card=>card.el));
    endedTitle.hidden=!ended.length;
    note.hidden=open.length>0;
    note.textContent=ended.length?'No open contracts right now.':'No contracts for this battle yet.';
    loaded=true;tick();
  }
  // A new round or the end of the battle changes the whole page, so it is loaded
  // again, once. Anything else is painted into what is already there.
  function applyLive(live,fetchedAt){
    const key=live.isActive+'|'+(live.round?.id??'');
    if(key===panel.isActive+'|'+(panel.roundId??'')||key===panel.reloadedFor){panel.changedAt=null;panel.paint?.({...live,fetchedAt});return;}
    panel.changedAt=panel.changedAt||fetchedAt;
    const before=panel.paint;
    loadCombatDetails(panel.battleId,'auto',panel.changedAt).then(()=>{if(panel.paint!==before)panel.reloadedFor=key;});
  }
  async function poll(){
    if(!el.isConnected)return;
    let wait=LIVE_POLL;
    if(!document.hidden){
      try{
        const response=await fetch('/api/combat-details?id='+encodeURIComponent(panel.battleId)+'&view=live',{headers:{Accept:'application/json'}});
        const data=await response.json();
        if(!response.ok)throw new Error(data.error||'Live data unavailable.');
        if(!el.isConnected)return;
        if(data.live)applyLive(data.live,data.fetchedAt);
        if(data.contracts)update(data.contracts);
        else if(!loaded)note.textContent='Contracts are unavailable right now.';
        if(data.contracts)setState(panel.isActive,panel.isActive?'Live':'Ended');
        else setState(false,'Retrying');
        if(!panel.isActive&&data.contracts)return;
      }catch{
        // What is on screen stays; the label says that it is not live now.
        if(!loaded)note.textContent='Contracts are unavailable right now.';
        setState(false,'Retrying');wait=10000;
      }
    }
    setTimeout(poll,wait);
  }
  setState(false,'Loading');
  setTimeout(poll,0);
  const clock=setInterval(()=>{if(!el.isConnected){clearInterval(clock);return;}tick();},1000);
  return panel;
}

// ---- Battle tools: the buttons above a battle and the panel that each one opens ----
const BT_ICONS={
  back:'<path d="M19 12H5M11 6l-6 6 6 6"/>',
  swap:'<path d="M4 8h14M14 4l4 4-4 4M20 16H6M10 12l-4 4 4 4"/>',
  out:'<path d="M8 16L17 7M9.5 7H17v7.5"/>',
  chart:'<path d="M5 20v-7M12 20V4M19 20v-11"/>',
  close:'<path d="M6 6l12 12M18 6L6 18"/>',
  // These two carry their own metal colours.
  sword:'<defs><linearGradient id="bt-sword-metal" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff3dc"/><stop offset=".5" stop-color="#D8B47E"/><stop offset="1" stop-color="#8C6A3F"/></linearGradient></defs><path d="M21.5 2.5 16 3.6 7.9 11.7 12.3 16.1 20.4 8Z" fill="url(#bt-sword-metal)"/><path d="M20.6 3.4 10 14" stroke="#5a4226" stroke-width=".9"/><path d="M5.3 11.3a1.1 1.1 0 0 1 1.56 0l5.84 5.84a1.1 1.1 0 0 1-1.56 1.56L5.3 12.86a1.1 1.1 0 0 1 0-1.56Z" fill="#E3672E"/><path d="M6.9 15.4 8.6 17.1 5.6 20.1 3.9 18.4Z" fill="#8C6A3F"/><circle cx="4.1" cy="19.9" r="1.9" fill="#E3672E"/>',
  shield:'<defs><linearGradient id="bt-shield-metal" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f0b48f"/><stop offset=".5" stop-color="#B8714A"/><stop offset="1" stop-color="#6B4029"/></linearGradient></defs><path d="M12 2 20.5 5v6.3c0 5-3.4 8.9-8.5 10.7-5.1-1.8-8.5-5.7-8.5-10.7V5Z" fill="url(#bt-shield-metal)"/><path d="M12 4.3 18.4 6.6v4.7c0 3.9-2.5 6.9-6.4 8.4-3.9-1.5-6.4-4.5-6.4-8.4V6.6Z" fill="#1d130c"/><path d="M12 6.3 16.6 8v3.5c0 2.9-1.8 5-4.6 6.2-2.8-1.2-4.6-3.3-4.6-6.2V8Z" fill="url(#bt-shield-metal)"/><circle cx="12" cy="11.6" r="1.9" fill="#f0c9a8"/>'
};
function btIcon(name){const icon=btEl('span','bt-icon');icon.setAttribute('aria-hidden','true');icon.innerHTML='<svg viewBox="0 0 24 24">'+BT_ICONS[name]+'</svg>';return icon;}
function isPlainClick(event){return event.button===0&&!event.metaKey&&!event.ctrlKey&&!event.shiftKey&&!event.altKey;}
// An ID on its own or inside a pasted WarEra link.
function findBattleId(text){return String(text).toLowerCase().match(/(?:^|[^0-9a-f])([0-9a-f]{24})(?![0-9a-f])/)?.[1]??null;}
function openBattle(id,hash=''){
  window.history.pushState({tab:'war'},'','/war?battle='+encodeURIComponent(id)+hash);
  loadCombatDetails(id);window.scrollTo({top:0,behavior:'smooth'});
}
function openAllWars(){window.history.pushState({tab:'war'},'','/war');selectTab('war',false);window.scrollTo({top:0,behavior:'smooth'});}

let battleListCache=null;
function getBattleList(){
  if(battleListCache&&Date.now()-battleListCache.at<30000)return battleListCache.promise;
  const promise=fetch('/api/war-overview',{headers:{Accept:'application/json'}}).then(async response=>{
    const data=await response.json();
    if(!response.ok)throw new Error(data.error||'Could not load the battles.');
    return Array.isArray(data.items)?data.items:[];
  });
  battleListCache={at:Date.now(),promise};
  promise.catch(()=>{battleListCache=null;});
  return promise;
}
// One field for both ways to find a battle: a country name, or an ID / link.
function createBattlePicker(currentId=null){
  const form=btEl('form','bt-picker');form.noValidate=true;
  const row=btEl('div','bt-picker-search'),input=document.createElement('input'),open=btEl('button','','Open');
  input.type='search';input.placeholder='Country, team, battle ID or link';input.autocomplete='off';input.setAttribute('aria-label','Country, team, battle ID or link');
  open.type='submit';row.append(input,open);
  const note=btEl('p','bt-picker-note','Loading live battles…'),list=btEl('div','bt-picker-list');note.setAttribute('role','status');
  form.append(row,note,list);
  let items=null;
  const matches=()=>{
    const text=input.value.trim().toLowerCase();
    return (items||[]).filter(battle=>!text||[battle.attacker,battle.defender].some(side=>String(side?.countryName||'').toLowerCase().includes(text)));
  };
  const makeRow=battle=>{
    const attacker=battle.attacker||{},defender=battle.defender||{},current=battle.id===currentId;
    const link=btEl('a','bt-picker-row'+(current?' is-current':''));link.href='/war?battle='+encodeURIComponent(battle.id);
    if(current)link.setAttribute('aria-current','true');
    const side=(data,name)=>{const box=btEl('span','bt-picker-side bt-picker-'+name);box.append(btHexFrame(btFlag(data),name,'bt-flag-mini'),btEl('span','',data.countryName||'Unknown'));return box;};
    const damage=Number(battle.roundDamage?.attacker)+Number(battle.roundDamage?.defender);
    const middle=btEl('span','bt-picker-mid');
    middle.append(btEl('b','',(attacker.wonRounds??0)+' : '+(defender.wonRounds??0)),btEl('small','',current?'Open now':formatWarDamage(damage)));
    link.append(side(attacker,'a'),middle,side(defender,'d'));
    link.addEventListener('click',event=>{if(!isPlainClick(event))return;event.preventDefault();if(!current)openBattle(battle.id);});
    return link;
  };
  const show=()=>{
    if(!items)return;
    const id=findBattleId(input.value),found=id?items.filter(battle=>battle.id===id):matches();
    list.replaceChildren(...found.map(makeRow));
    note.textContent=id&&!found.length?'Press Open to load this battle.':found.length?found.length+(found.length===1?' live battle':' live battles'):items.length?'No live battle matches. You can still paste a battle ID.':'No live battles right now. You can still paste a battle ID.';
  };
  input.addEventListener('input',show);
  form.addEventListener('submit',event=>{
    event.preventDefault();
    const id=findBattleId(input.value),found=input.value.trim()?matches():[];
    const target=id||(found.length===1?found[0].id:null);
    if(target===currentId&&target)note.textContent='This battle is already open.';
    else if(target)openBattle(target);
    else if(found.length>1)note.textContent='Pick one of these battles.';
    else if(!input.value.trim())note.textContent='Type a country or paste a battle ID.';
  });
  const load=()=>getBattleList().then(value=>{items=value.filter(battle=>battle.id);show();}).catch(()=>{if(!items)note.textContent='The live battles did not load. You can still paste a battle ID.';});
  return {el:form,input,load};
}

// Collects every hit that WarEra shows while the battle is open. It returns only
// the last few hits per side, so this grows with time but is never the full list.
const HITS_KEPT=2000;
function createHitAnalysis(battle){
  const el=btEl('div','bt-analysis'),note=btEl('p','bt-picker-note'),columns=btEl('div','bt-analysis-sides');
  const names=['Hits','Hit rate','Crit rate','Average hit','Median hit','Best hit'];
  const sides=[['a','Attacker',battle.attacker||{}],['d','Defender',battle.defender||{}]].map(([side,label,data])=>{
    const box=btEl('section','bt-analysis-side bt-analysis-'+side),title=btEl('h5','');
    title.append(btHexFrame(btFlag(data),side,'bt-flag-mini'),data.countryName||label);
    const stats=btEl('div','bt-analysis-stats');
    const values=names.map(name=>{const cell=btEl('div','bt-hit-stat'),value=btEl('strong','','—');cell.append(value,btEl('span','',name));stats.append(cell);return value;});
    const weapons=btEl('div','bt-weapons');box.append(title,stats,btEl('span','bt-mini-label','Damage by weapon'),weapons);columns.append(box);
    return {side,values,weapons,hits:new Map()};
  });
  el.append(columns,note);
  const drawSide=view=>{
    const hits=[...view.hits.values()],stats=btSideStats(hits);
    const landed=hits.filter(hit=>!hit.isMissed&&hit.damages!==null).map(hit=>Number(hit.damages)).filter(Number.isFinite).sort((x,y)=>x-y);
    const half=landed.length>>1,median=landed.length?(landed.length%2?landed[half]:(landed[half-1]+landed[half])/2):null;
    const average=landed.length?landed.reduce((sum,value)=>sum+value,0)/landed.length:null;
    const percent=value=>value===null?'—':value+'%',damage=value=>value===null?'—':formatWarDamage(value);
    [String(hits.length),percent(stats.accuracy),percent(stats.crit),damage(average),damage(median),damage(landed.at(-1)??null)].forEach((text,index)=>{view.values[index].textContent=text;});
    const groups=new Map();
    hits.forEach(hit=>{
      const weapon=btWeapon(hit),group=groups.get(weapon.label)||{weapon,count:0,damage:0};
      group.count++;group.damage+=Number(hit.damages)||0;groups.set(weapon.label,group);
    });
    const total=[...groups.values()].reduce((sum,group)=>sum+group.damage,0);
    view.weapons.replaceChildren(...[...groups.values()].sort((x,y)=>y.damage-x.damage).map(({weapon,count,damage:sum})=>{
      const row=btEl('div','bt-weapon'),share=total?sum/total*100:0,name=btEl('span','bt-weapon-name'),src=weapon.base&&window.WarEraAssets?.itemSrc(weapon.base);
      if(src){const img=document.createElement('img');img.src=src;img.alt='';img.referrerPolicy='no-referrer';img.onerror=()=>img.remove();name.append(img);}
      name.append(weapon.label);
      const track=btEl('span','bt-weapon-track'),fill=btEl('i');fill.style.width=share.toFixed(1)+'%';track.append(fill);
      row.append(name,btEl('small','',count+(count===1?' hit':' hits')),btEl('b','',formatWarDamage(sum)+' · '+Math.round(share)+'%'),track);return row;
    }));
    if(!hits.length)view.weapons.append(btEl('p','bt-picker-note','No recent hits.'));
  };
  function add(lastHits,isActive){
    if(lastHits)[lastHits.attacker,lastHits.defender].forEach((hits,index)=>{
      const view=sides[index],before=view.hits.size;
      (Array.isArray(hits)?hits:[]).slice().reverse().forEach(hit=>view.hits.set(hit.id||[hit.userId,hit.hitAt,hit.damages].join('|'),hit));
      if(view.hits.size!==before||!before)drawSide(view);
      while(view.hits.size>HITS_KEPT)view.hits.delete(view.hits.keys().next().value);
    });
    note.textContent=isActive?'Counts the hits seen since you opened this battle. WarEra shares only the last 5 per side, so fast hits can be missed.':'The battle ended. WarEra keeps only the last few hits per side.';
  }
  return {el,add};
}

let battleTools=null;
function createBattleTools(battle){
  const el=btEl('div','bt-tools'),panels={};
  const all=btEl('a','bt-tool');all.href='/war';all.append(btIcon('back'),'All wars');
  all.addEventListener('click',event=>{if(!isPlainClick(event))return;event.preventDefault();openAllWars();});
  const status=btEl('span','bt-status'),left=btEl('div','bt-toolbar-side');left.append(all,status);
  const actions=btEl('div','bt-toolbar-actions'),bar=btEl('div','bt-toolbar');bar.append(left,actions);el.append(bar);
  const picker=createBattlePicker(battle.id),analysis=createHitAnalysis(battle);
  let opened=null;
  const open=(key,focus=true)=>{
    opened=key;
    Object.entries(panels).forEach(([name,panel])=>{panel.box.hidden=name!==key;panel.button.setAttribute('aria-expanded',String(name===key));});
    // Only on opening, so a new round does not play it again.
    if(key&&!matchMedia('(prefers-reduced-motion: reduce)').matches)panels[key].box.animate([{opacity:0,transform:'translateY(-6px)'},{opacity:1,transform:'none'}],{duration:250,easing:'ease-out'});
    // The address keeps the analysis, so a refresh or a shared link opens it again.
    const hash=key==='analysis'?'#analysis':'';
    if(window.location.hash!==hash)window.history.replaceState(window.history.state,'',window.location.pathname+window.location.search+hash);
    if(key==='picker'){picker.load();if(focus&&matchMedia('(hover: hover)').matches)picker.input.focus();}
  };
  const addPanel=(key,icon,label,title,content)=>{
    const button=btEl('button','bt-tool');button.type='button';button.append(btIcon(icon),label);
    const box=btEl('section','bt-panel bt-tool-panel');box.id='bt-tool-'+key;box.hidden=true;box.setAttribute('aria-label',title);
    button.setAttribute('aria-expanded','false');button.setAttribute('aria-controls',box.id);
    const close=btEl('button','bt-tool-close');close.type='button';close.setAttribute('aria-label','Close');close.append(btIcon('close'));
    const head=btEl('div','bt-panel-head');head.append(btEl('h4','',title),close);box.append(head,content);
    const shut=()=>{open(null);button.focus();};
    button.addEventListener('click',()=>open(opened===key?null:key));close.addEventListener('click',shut);
    box.addEventListener('keydown',event=>{if(event.key==='Escape'){event.preventDefault();shut();}});
    actions.append(button);el.append(box);panels[key]={button,box};
  };
  addPanel('picker','swap','Change battle','Change battle',picker.el);
  addPanel('analysis','chart','Analyze hits','Hit analysis',analysis.el);
  return {battleId:battle.id,el,open,addHits:analysis.add,setActive(active){status.className='bt-status'+(active?' bt-live':'');status.replaceChildren(btEl('i'),active?'Live battle':'Battle ended');}};
}

function renderCombatDetails(data){
  const battle=data.battle||{};
  // A redraw of the same battle keeps the contracts column, with its scroll position.
  const keepContracts=contractsPanel?.battleId===battle.id&&contractsPanel.el.isConnected;
  const contractsScroll=keepContracts?contractsPanel.list.scrollTop:0;
  if(!keepContracts)contractsPanel=createContractsPanel(battle);
  contractsPanel.isActive=battle.isActive===true;contractsPanel.roundId=data.round?.id??null;
  // The same goes for the buttons, with the panel that is open and what was typed in it.
  const keepTools=battleTools?.battleId===battle.id&&battleTools.el.isConnected;
  if(!keepTools)battleTools=createBattleTools(battle);
  battleTools.setActive(battle.isActive===true);
  moduleContent.replaceChildren();
  const attacker=battle.attacker||{},defender=battle.defender||{};
  const root=btEl('div','bt');

  root.append(battleTools.el);
  const main=btEl('div','bt-main'),layout=btEl('div','bt-layout');
  layout.append(main,contractsPanel.el);root.append(layout);

  // Hero: two sides, score diamond, rounds, tug-of-war bar
  const paints=[];
  const history=Array.isArray(data.roundHistory)?data.roundHistory:[];
  const winsA=attacker.wonRounds??history.filter(r=>r.winner==='attacker').length;
  const winsD=defender.wonRounds??history.filter(r=>r.winner==='defender').length;

  const hero=btEl('section','bt-hero');
  const makeSide=(sideData,side,label)=>{
    const wrap=btEl('div','bt-side bt-side-'+side);
    wrap.append(btHexFrame(btFlag(sideData),side,'bt-flag-hex'));
    const txt=btEl('div','bt-side-text');
    txt.append(btEl('span','bt-role',label),btEl('strong','bt-country',sideData.countryName||'Unknown'));
    if(Number.isFinite(Number(sideData.damages))&&sideData.damages!==null)txt.append(btEl('span','bt-total',formatWarDamage(sideData.damages)+' total dmg'));
    wrap.append(txt);return wrap;
  };
  const center=btEl('div','bt-center');
  const diamond=btEl('div','bt-diamond');
  const score=btEl('div','bt-score');score.append(btEl('b','bt-a-text',String(winsA)),btEl('span','bt-colon',':'),btEl('b','bt-d-text',String(winsD)));
  diamond.append(score);
  // A sword on the side that attacks and a shield on the side that defends.
  const makeRole=(icon,side,label)=>{const mark=btIcon(icon);mark.classList.add('bt-role-icon','bt-'+side+'-text');mark.title=label;return mark;};
  const scoreRow=btEl('div','bt-score-row');scoreRow.append(makeRole('sword','a','Attacker'),diamond,makeRole('shield','d','Defender'));center.append(scoreRow);
  center.append(btEl('span','bt-center-cap',battle.roundsToWin?'First to '+battle.roundsToWin:'Rounds won'));
  // Points of this round stand beside the score, the next tick under it.
  const points=['a','d'].map(side=>{const box=btEl('div','bt-points bt-points-'+side),value=btEl('b');box.append(value,btEl('span','','pts'));return {box,value};});
  const tick=btEl('div','bt-next'),tickText=btEl('b'),tickFill=btEl('i');
  tick.append(btEl('span','','Next tick'),tickText,tickFill);center.append(tick);
  let nextTickAt=null;
  const showTick=()=>{
    tick.hidden=!nextTickAt;tickText.textContent=btCountdown(nextTickAt);
    tick.style.setProperty('--left',Math.max(0,Math.min(100,(new Date(nextTickAt)-Date.now())/TICK_LENGTH*100))+'%');
  };
  const tickTimer=setInterval(()=>{if(!tick.isConnected){clearInterval(tickTimer);return;}showTick();},1000);
  paints.push(({round})=>{
    nextTickAt=battle.isActive?round?.nextTickAt??null:null;showTick();
    [round?.attackerPoints,round?.defenderPoints].forEach((value,index)=>{points[index].box.hidden=!round;btNumber(points[index].value,Number(value)||0,n=>Math.round(n).toLocaleString());});
  });
  // Each flag also washes in from its own edge of the card.
  [[attacker,'a'],[defender,'d']].forEach(([sideData,side])=>{const wash=btEl('span','bt-wash bt-wash-'+side);wash.setAttribute('aria-hidden','true');wash.append(btFlag(sideData));hero.append(wash);});
  // The region under attack, or the tournament. A link to the battle inside the game.
  const cup=battle.tournament,place=battle.region?.name||(cup?.name?cup.name+(cup.round?' · Round '+cup.round+(cup.rounds?' of '+cup.rounds:''):''):null);
  if(place){
    const region=btEl('a','bt-region');region.href='https://app.warera.io/battle/'+encodeURIComponent(battle.id);region.target='_blank';region.rel='noopener noreferrer';region.title='Open this battle in WarEra';
    if(countryFlagCode(battle.region?.countryCode))region.append(btHexFrame(btFlag({countryCode:battle.region.countryCode}),'a','bt-flag-mini'));
    region.append(btEl('span','',place),btIcon('out'));hero.append(region);
  }
  const top=btEl('div','bt-hero-top');top.append(makeSide(attacker,'a','Attacker'),points[0].box,center,points[1].box,makeSide(defender,'d','Defender'));
  hero.append(top);

  // Round pips
  const pips=btEl('div','bt-pips');
  history.forEach((r,i)=>{
    const pip=btEl('span','bt-pip '+(r.winner==='attacker'?'bt-pip-a':r.winner==='defender'?'bt-pip-d':'bt-pip-n'));
    pip.append(btEl('small','', 'R'+(r.number??i+1)));
    pip.title='Round '+(r.number??i+1)+(r.winner?' · won by '+(r.winner==='attacker'?attacker.countryName||'attacker':defender.countryName||'defender'):'');
    pips.append(pip);
  });
  if(battle.isActive){const now=btEl('span','bt-pip bt-pip-now');now.append(btEl('small','',data.round?.number?'R'+data.round.number:'Now'));now.title='Current round';pips.append(now);}
  if(pips.childElementCount){const pipWrap=btEl('div','bt-pips-wrap');pipWrap.append(btEl('span','bt-mini-label','Recent rounds'),pips);hero.append(pipWrap);}

  // Tug-of-war bar
  const tug=btEl('div','bt-tug');
  const tugBar=btEl('div','bt-tug-bar');tugBar.append(btEl('span','bt-tug-a'),btEl('span','bt-tug-d'),btEl('span','bt-tug-mark'));
  const tugLegend=btEl('div','bt-tug-legend');
  const tugA=btEl('span','bt-a-text'),tugD=btEl('span','bt-d-text');
  const [tugDmgA,tugPctA,tugPctD,tugDmgD]=[0,1,2,3].map(()=>btEl('span'));
  tugA.append(tugDmgA,' · ',tugPctA);tugD.append(tugPctD,' · ',tugDmgD);
  tugLegend.append(tugA,btEl('span','bt-mini-label',battle.isActive?'This round’s damage':'Last round’s damage'),tugD);
  const percent=value=>Math.round(value)+'%',dash=()=>'—';
  // Two decimals like the game, so the number keeps moving.
  const roundDamage=value=>value>=1e6&&value<1e9?(value/1e6).toFixed(2)+'M':formatWarDamage(value);
  const formatRate=value=>Number.isFinite(value)?formatWarDamage(value):'—';
  paints.push(({roundA,roundD,hasRound,share})=>{
    hero.style.setProperty('--share',share.toFixed(2)+'%');
    tug.classList.toggle('bt-tug-empty',!hasRound);
    btNumber(tugDmgA,roundA,hasRound?roundDamage:dash,true);btNumber(tugPctA,share,hasRound?percent:dash);
    btNumber(tugDmgD,roundD,hasRound?roundDamage:dash,true);btNumber(tugPctD,100-share,hasRound?percent:dash);
  });
  tug.append(tugBar,tugLegend);hero.append(tug);
  main.append(hero);

  let race=null;
  if(battle.isActive&&data.round){race=btFlagRace([attacker,defender],data.round,battle.id);main.append(race.el);}

  // Latest hits
  const hitsWrap=btEl('section','bt-hits');
  const sides=[['a','Attacker',attacker],['d','Defender',defender]].map(([side,label,sideData])=>{
    const panel=btEl('div','bt-panel bt-hit-panel bt-hit-'+side);
    const head=btEl('div','bt-panel-head');
    const title=btEl('h4','');title.append(btHexFrame(btFlag(sideData),side,'bt-flag-mini'),(sideData.countryName||label)+' · latest hits');
    head.append(title);panel.append(head);
    const stats=btEl('div','bt-hit-stats');
    const statValues=['Damage / s','Accuracy','Crit rate','Best hit'].map(name=>{
      const cell=btEl('div','bt-hit-stat'),value=btEl('strong');cell.append(value,btEl('span','',name));stats.append(cell);return value;
    });
    const list=btEl('div','bt-hit-list'),empty=btEl('p','profile-empty');
    panel.append(stats,list,empty);hitsWrap.append(panel);
    if(battle.isActive)list.classList.add('is-live');
    statValues.forEach(value=>{value.textContent='—';});
    return {side,statValues,list,empty,rows:[],queue:[],seen:new Set(),timer:0,gap:0};
  });
  // Hits come in groups of up to five every few seconds. They are played one by
  // one until the next group is due, so the list moves like the game's own feed.
  const reduceMotion=matchMedia('(prefers-reduced-motion: reduce)').matches;
  const refreshHits=()=>{
    const maxDamage=Math.max(1,...sides.flatMap(view=>view.rows.map(row=>Number(row.hit.damages))).filter(Number.isFinite));
    sides.forEach(view=>{
      const st=btSideStats(view.rows.map(row=>row.hit));
      [st.accuracy===null?'—':st.accuracy+'%',st.crit===null?'—':st.crit+'%',st.top===null?'—':formatWarDamage(st.top)].forEach((text,i)=>{view.statValues[i+1].textContent=text;});
      view.rows.forEach(row=>{
        const damage=Number(row.hit.damages);
        row.meter.style.width=(Number.isFinite(damage)?Math.max(2,damage/maxDamage*100):0).toFixed(1)+'%';
        row.ago.textContent=btAgo(row.hit.hitAt);
      });
      view.empty.textContent=view.rows.length?'':'No recent hits.';
    });
  };
  const addHit=(view,{hit,player},animate)=>{
    const before=animate&&!reduceMotion?view.rows.map(row=>row.el.getBoundingClientRect().top):null;
    const row=btHitRow(hit,player,view.side);
    view.rows.unshift(row);view.list.prepend(row.el);
    if(animate)row.el.classList.add('bt-hit-new');
    // The rows below slide to their new place instead of jumping.
    before?.forEach((top,index)=>{
      const el=view.rows[index+1].el;
      el.getAnimations().forEach(animation=>animation.id==='slide'&&animation.cancel());
      el.animate([{transform:'translateY('+(top-el.getBoundingClientRect().top)+'px)'},{transform:'none'}],{id:'slide',duration:320,easing:'cubic-bezier(.2,.75,.25,1)'});
    });
    view.rows.splice(HITS_SHOWN).forEach(old=>old.el.remove());
  };
  const playHits=view=>{
    if(!view.queue.length||!hitsWrap.isConnected)return;
    addHit(view,view.queue.shift(),true);refreshHits();
    if(view.queue.length)view.timer=setTimeout(playHits,view.gap,view);
  };
  let hitsShown=false;
  paints.push(({lastHits,players})=>{
    if(!lastHits){
      // Rows that are already there stay until the next update.
      if(!hitsShown)sides.forEach(view=>{view.empty.textContent='Latest hits are not available right now.';});
      return;
    }
    [lastHits.attacker,lastHits.defender].forEach((hits,index)=>{
      const view=sides[index];
      const fresh=(Array.isArray(hits)?hits:[]).slice(0,HITS_SHOWN).filter(hit=>{
        const key=hit.id||[hit.userId,hit.hitAt,hit.damages].join('|');
        return !view.seen.has(key)&&view.seen.add(key);
      }).reverse().map(hit=>({hit,player:players[hit.userId]||null}));
      if(!hitsShown){fresh.forEach(item=>addHit(view,item,false));return;}
      if(!fresh.length)return;
      clearTimeout(view.timer);
      view.queue.push(...fresh);
      view.gap=LIVE_POLL/view.queue.length;
      playHits(view);
    });
    if(!hitsShown){hitsShown=true;refreshHits();}
  });
  // Damage per second: how much the round total grew over the last few updates.
  // The flag race draws the same numbers.
  const samples=[];
  paints.push(({round,roundA,roundD,hasRound,at})=>{
    const time=new Date(at).getTime();
    if(hasRound&&time>(samples.at(-1)?.time??0))samples.push({time,damage:[roundA,roundD]});
    while(samples.length>2&&samples.at(-1).time-samples[1].time>=RATE_WINDOW)samples.shift();
    const first=samples[0],last=samples.at(-1),rates=[];
    sides.forEach((view,index)=>{
      const rate=battle.isActive&&samples.length>1?Math.max(0,(last.damage[index]-first.damage[index])/(last.time-first.time)*1000):NaN;
      btNumber(view.statValues[0],rate,formatRate);
      rates[index]=rate;
    });
    if(rates.every(Number.isFinite))race?.push(last.time,rates);
  });
  const hitClock=setInterval(()=>{
    if(!hitsWrap.isConnected){clearInterval(hitClock);return;}
    sides.forEach(view=>view.rows.forEach(row=>{row.ago.textContent=btAgo(row.hit.hitAt);}));
  },1000);

  paints.push(({lastHits})=>battleTools.addHits(lastHits,battle.isActive===true));

  const paint=({round,lastHits,players,fetchedAt})=>{
    const roundA=Number(round?.attackerDamages??NaN),roundD=Number(round?.defenderDamages??NaN);
    const hasRound=Number.isFinite(roundA)&&Number.isFinite(roundD)&&roundA+roundD>0;
    const state={round,roundA,roundD,hasRound,share:hasRound?roundA/(roundA+roundD)*100:50,lastHits,at:fetchedAt,players:players&&typeof players==='object'?players:{}};
    paints.forEach(run=>run(state));
  };
  main.append(hitsWrap);
  moduleContent.append(root);
  contractsPanel.list.scrollTop=contractsScroll;
  paint(data);
  contractsPanel.paint=paint;
  if(!keepTools&&window.location.hash==='#analysis')battleTools.open('analysis',false);
}

// ---- Flag race: damage per second of both sides, each flag rides at the head of its line ----
const RACE_WINDOW=180000,RACE_UP='#86B85C',RACE_DOWN='#D9482F',RACE_FLAT='#9a8b78';
const raceColor=(before,after)=>after>before?RACE_UP:after<before?RACE_DOWN:RACE_FLAT;
// The points of the open round are kept, so leaving the page and coming back does not empty the chart.
let raceHistory={key:'',points:[]};
function btFlagRace(sides,round,battleId){
  const el=btEl('section','bt-panel bt-flagrace');
  const head=btEl('div','bt-panel-head');
  const key=btEl('div','bt-key');
  [['up','Rising'],['down','Falling'],['solid','Attacker'],['dashed','Defender']].forEach(([kind,text])=>{const item=btEl('span','');item.append(btEl('i','bt-key-'+kind),text);key.append(item);});
  const title=btEl('h4','','Damage per second');
  if(round.number)title.append(btEl('small','','Round '+round.number));
  head.append(title,key);
  const stage=btEl('div','bt-stage'),canvas=document.createElement('canvas'),note=btEl('p','bt-stage-note','Collecting live damage…');
  canvas.setAttribute('aria-hidden','true');stage.append(canvas,note);
  const heads=sides.map((side,index)=>{
    const box=btEl('div','bt-runner bt-runner-'+(index?'d':'a')),flag=btEl('span','bt-runner-flag');flag.append(btFlag(side));
    const text=btEl('span','bt-runner-text'),value=btEl('b'),name=btEl('small','',side.countryName||'');text.append(value,name);
    box.hidden=true;box.append(flag,text);stage.append(box);return {box,value};
  });
  el.append(head,stage);
  const roundKey=battleId+'|'+round.id;
  if(raceHistory.key!==roundKey)raceHistory={key:roundKey,points:[]};
  const points=raceHistory.points,reduceMotion=matchMedia('(prefers-reduced-motion: reduce)').matches;
  const saved=points.at(-1)?.time??0;
  let top=0,glide={from:saved,to:saved,start:0},drawnAt=0;
  // The flags glide to each new point until the next update is due. Only the
  // times of the server are compared, so a wrong clock on the device is harmless.
  const headTime=()=>glide.from+(glide.to-glide.from)*(reduceMotion?1:Math.min(1,(performance.now()-glide.start)/(LIVE_POLL+400)));
  function push(time,rates){
    const last=points.at(-1);
    if(last&&time<=last.time)return;
    // After a long pause the old points say nothing about now.
    if(last&&time-last.time>RACE_WINDOW)points.length=0;
    points.push({time,rates:[...rates]});
    while(points.length>2&&points[1].time<time-RACE_WINDOW-LIVE_POLL*3)points.shift();
    const from=headTime();
    glide={from:from>=points[0].time?from:points.at(-2)?.time??time,to:time,start:performance.now()};
  }
  function at(time,index){
    const next=points.findIndex(point=>point.time>=time);
    if(next<0)return points.at(-1).rates[index];if(next===0)return points[0].rates[index];
    const a=points[next-1],b=points[next],span=b.time-a.time,p=(time-a.time)/span;
    // A smooth curve that never overshoots a real value.
    const slope=k=>{const u=points[k-1],v=points[k],w=points[k+1];if(!u||!w)return 0;const d=(v.rates[index]-u.rates[index])/(v.time-u.time),e=(w.rates[index]-v.rates[index])/(w.time-v.time);return d*e<=0?0:2*d*e/(d+e);};
    const m=slope(next-1)*span,n=slope(next)*span,q=p*p,c=q*p;
    return (2*c-3*q+1)*a.rates[index]+(c-2*q+p)*m+(3*q-2*c)*b.rates[index]+(c-q)*n;
  }
  function draw(frame){
    if(!el.isConnected)return;
    requestAnimationFrame(draw);
    // About 30 pictures a second are enough for this speed.
    if(frame-drawnAt<30)return;drawnAt=frame;
    const width=stage.clientWidth,height=stage.clientHeight,ready=points.length>1&&glide.to>0;
    note.hidden=ready;heads.forEach(runner=>{runner.box.hidden=!ready;});
    if(!width||!ready)return;
    const dpr=window.devicePixelRatio||1;
    if(canvas.width!==Math.round(width*dpr)||canvas.height!==Math.round(height*dpr)){canvas.width=Math.round(width*dpr);canvas.height=Math.round(height*dpr);}
    const c=canvas.getContext('2d');c.setTransform(dpr,0,0,dpr,0,0);c.clearRect(0,0,width,height);
    const small=width<560,left=small?34:46,right=width-(small?84:138),upper=22,lower=height-26;
    const now=headTime(),from=now-RACE_WINDOW;
    const shown=points.filter(point=>point.time>from-6000);
    const goal=Math.max(1000,...shown.flatMap(point=>point.rates))*1.12;top=top?top+(goal-top)*.06:goal;
    const x=time=>left+(time-from)/RACE_WINDOW*(right-left),y=value=>lower-value/top*(lower-upper);
    c.font="500 11px 'IBM Plex Sans Arabic','Segoe UI',sans-serif";c.fillStyle='#8f8374';c.lineWidth=1;
    const raw=top/4,unit=10**Math.floor(Math.log10(raw)),step=[1,2,2.5,5,10].map(m=>m*unit).find(m=>m>=raw);
    c.textAlign='right';c.textBaseline='middle';
    for(let value=0;value<=top;value+=step){c.strokeStyle=value?'rgba(200,165,122,.09)':'rgba(200,165,122,.28)';c.beginPath();c.moveTo(left,y(value));c.lineTo(right,y(value));c.stroke();c.fillText(formatWarDamage(value),left-8,y(value));}
    c.textAlign='center';c.textBaseline='top';
    [[180,'3m ago'],[120,'2m'],[60,'1m'],[0,'now']].forEach(([sec,text])=>{c.fillText(text,Math.max(left+14,x(now-sec*1000)),lower+9);});
    c.save();c.beginPath();c.rect(left,0,width,height);c.clip();
    [1,0].forEach(index=>{
      const times=[Math.max(from,shown[0].time)];shown.forEach(point=>{if(point.time>times[0]&&point.time<now)times.push(point.time);});times.push(now);
      // Neighbouring pieces of the same colour are drawn as one line.
      const curve=[[x(times[0]),y(at(times[0],index))]],runs=[];
      times.slice(1).forEach((time,i)=>{
        const start=times[i],color=raceColor(at(start,index),at(time,index));
        if(runs.at(-1)?.color!==color)runs.push({color,line:[curve.at(-1)]});
        for(let k=1;k<=6;k++){const t=start+(time-start)*k/6,point=[x(t),y(at(t,index))];curve.push(point);runs.at(-1).line.push(point);}
      });
      const trace=line=>{c.beginPath();line.forEach(([px,py],i)=>i?c.lineTo(px,py):c.moveTo(px,py));};
      // The soft area under a line carries the side's colour, green and red stay for the change.
      trace(curve);c.lineTo(x(now),lower);c.lineTo(curve[0][0],lower);c.closePath();
      const fill=c.createLinearGradient(0,upper,0,lower);fill.addColorStop(0,index?'rgba(184,113,74,.20)':'rgba(216,180,126,.18)');fill.addColorStop(1,'rgba(0,0,0,0)');c.fillStyle=fill;c.fill();
      c.lineJoin='round';c.lineCap=index?'butt':'round';c.setLineDash(index?[7,5]:[]);let length=0;
      runs.forEach(({color,line})=>{
        c.strokeStyle=color;c.lineDashOffset=length;trace(line);
        c.globalAlpha=.16;c.lineWidth=9;c.stroke();c.globalAlpha=1;c.lineWidth=index?2.5:3;c.stroke();
        line.forEach((point,i)=>{if(i)length+=Math.hypot(point[0]-line[i-1][0],point[1]-line[i-1][1]);});
      });
      c.setLineDash([]);
    });
    c.restore();
    // Flags sit on their line; when they come close they are pushed apart.
    const values=[0,1].map(index=>at(now,index)),real=values.map(y),gap=small?38:44,place=[...real];
    const distance=Math.abs(place[0]-place[1]);
    if(distance<gap){const order=real[0]<=real[1]?[0,1]:[1,0],middle=(real[0]+real[1])/2;place[order[0]]=middle-gap/2;place[order[1]]=middle+gap/2;}
    const lowest=Math.max(...place)-(lower-4),highest=(upper-2)-Math.min(...place);const shift=lowest>0?-lowest:highest>0?highest:0;
    heads.forEach((runner,index)=>{
      const before=points.findLast(point=>point.time<now)||points[0],color=raceColor(before.rates[index],values[index]);
      runner.box.style.transform='translate('+(x(now)-2).toFixed(1)+'px,'+(place[index]+shift).toFixed(1)+'px) translateY(-50%)';
      runner.value.textContent=(color===RACE_UP?'▲ ':color===RACE_DOWN?'▼ ':'')+formatWarDamage(values[index]);runner.value.style.color=color;
      runner.box.style.setProperty('--trend',color);
    });
  }
  requestAnimationFrame(draw);
  return {el,push};
}

function btHitRow(hit,player,side){
  const row=document.createElement(hit.userId?'a':'div');row.className='bt-hit'+(hit.isMissed?' is-miss':'')+(hit.isCriticalHit?' is-crit':'');
  if(hit.userId)row.href='/player?id='+encodeURIComponent(hit.userId);
  if(hit.userId)row.addEventListener('click',event=>{if(event.metaKey||event.ctrlKey||event.shiftKey||event.button!==0)return;event.preventDefault();window.history.pushState({tab:'player'},'',row.getAttribute('href'));selectTab('player',false);window.scrollTo({top:0,behavior:'smooth'});});
  row.append(btAvatar(player,side));
  const mid=btEl('div','bt-hit-mid');
  mid.append(btEl('strong','bt-hit-name',player?.username||'Player'));
  const meta=btEl('div','bt-hit-meta');
  const w=btWeapon(hit);
  const chip=btEl('span','bt-chip');
  const src=w.base&&window.WarEraAssets?.itemSrc(w.base);
  if(src){const img=document.createElement('img');img.src=src;img.alt='';img.loading='lazy';img.referrerPolicy='no-referrer';img.onerror=()=>img.remove();chip.append(img);}
  chip.append(w.label);meta.append(chip);
  const ammo=BT_AMMO[String(hit.ammo||'').toLowerCase()];if(ammo)meta.append(btEl('span','bt-chip bt-chip-soft',ammo));
  if(player?.level)meta.append(btEl('span','bt-chip bt-chip-soft','Lv '+player.level));
  mid.append(meta);
  const right=btEl('div','bt-hit-right');
  const dmg=Number(hit.damages);
  const val=btEl('strong','bt-hit-dmg',hit.isMissed?(Number.isFinite(dmg)&&dmg>0?formatWarDamage(dmg):'Miss'):(Number.isFinite(dmg)?formatWarDamage(dmg):'—'));
  const badges=btEl('span','bt-badges'),ago=btEl('small');
  if(hit.isCriticalHit)badges.append(btEl('span','bt-badge bt-badge-crit','Crit'));
  if(hit.isMissed&&Number.isFinite(dmg)&&dmg>0)badges.append(btEl('span','bt-badge bt-badge-miss','Miss'));
  badges.append(ago);
  right.append(val,badges);
  const track=btEl('span','bt-hit-meter'),meter=btEl('span');track.append(meter);
  row.append(mid,right,track);
  return {el:row,hit,meter,ago};
}

// The auto refresh. The battle search form is left alone, so a typed ID stays.
function refreshWarPage(){
  if(moduleContent.querySelector('#battle-search'))return;
  const battleId=new URLSearchParams(window.location.search).get('battle');
  // An open battle updates itself, piece by piece.
  if(battleId&&contractsPanel?.battleId===battleId&&contractsPanel.el.isConnected)return;
  if(battleId||moduleContent.querySelector('.war-analyzer-embed'))loadWarOverview(battleId,'auto');
  else loadWarOverview();
}

async function loadWarOverview(selectedBattleId=null,quiet=false){
  if(selectedBattleId){await loadCombatDetails(selectedBattleId,quiet);return;}
  // quiet ('auto' every 30s, 'button' for REFRESH) keeps what is on screen until the new data is here.
  const view=quiet?viewId:++viewId;
  if(!quiet)moduleContent.innerHTML='<div class="empty-state"><strong>Loading active battles…</strong><span>Fetching current battle and war summaries from WarEra.</span></div>';
  try{
    const response=await fetch('/api/war-overview',{headers:{Accept:'application/json'}});
    const data=await response.json();
    if(view!==viewId)return;
    if(!response.ok)throw new Error(data.error || 'Could not load war data.');
    renderWarOverview(Array.isArray(data.items)?data.items:[],data.fetchedAt,selectedBattleId);
  }catch(error){
    if(view!==viewId)return;
    if(quiet!=='auto')showToast(error.message || 'Could not load war data.');
    if(quiet)return;
    moduleContent.innerHTML='<div class="empty-state"><strong>War data unavailable</strong><span>Try again in a moment.</span></div>';
  }
}

function formatWarDamage(value){
  const n=Number(value);
  if(!Number.isFinite(n)||n<0)return '—';
  if(n>=1e9)return (n/1e9).toFixed(n>=10e9?1:2).replace(/\.?0+$/,'')+'B';
  if(n>=1e6)return (n/1e6).toFixed(n>=10e6?1:2).replace(/\.?0+$/,'')+'M';
  if(n>=1e3)return (n/1e3).toFixed(n>=10e3?1:2).replace(/\.?0+$/,'')+'K';
  return Math.round(n).toLocaleString();
}
function countryFlagCode(code){
  const value=String(code||'').trim().toLowerCase();
  if(!/^[a-z]{2}$/.test(value))return null;
  return value==='uk'?'gb':value;
}
function makeFlagFallback(code){
  const fallback=document.createElement('span');
  fallback.className='war-flag-fallback';
  fallback.textContent=String(code||'--').toUpperCase().slice(0,2);
  return fallback;
}
function makeWarCountry(side,damage,label,record){
  const country=document.createElement('div');
  country.className='war-country';
  const code=countryFlagCode(side?.countryCode),logo=/^https:\/\//i.test(side?.avatarUrl||'')?side.avatarUrl:null;
  let flag;
  if(code||logo){
    flag=document.createElement('img');
    flag.className='war-country-flag'+(code?'':' bt-logo');
    flag.src=code?'https://flagcdn.com/w80/'+code+'.png':logo;
    flag.alt=(side.countryName||'Country')+(code?' flag':' logo');flag.referrerPolicy='no-referrer';
    flag.loading='lazy';flag.width=40;flag.height=30;
    flag.onerror=()=>flag.replaceWith(makeFlagFallback(side.countryCode||side.countryName));
  }else flag=makeFlagFallback(side?.countryCode||side?.countryName);
  const name=document.createElement('strong');name.textContent=side?.countryName||'Unknown';
  const amount=document.createElement('span');amount.className='war-country-damage';amount.textContent=formatWarDamage(damage);amount.title=label+' damage';
  const textWrap=document.createElement('div');textWrap.className='war-country-text';textWrap.append(name,amount);
  
  country.append(flag,textWrap);
  return country;
}
function renderWarOverview(items,fetchedAt,selectedBattleId=null){
  // On a refresh the analyzer stays in the page, with its typed ID or its result.
  const openAnalyzer=moduleContent.querySelector('.war-analyzer-embed');
  if(openAnalyzer)[...moduleContent.children].forEach(node=>{if(node!==openAnalyzer)node.remove();});
  else moduleContent.replaceChildren();
  const show=(...nodes)=>openAnalyzer?openAnalyzer.before(...nodes):moduleContent.append(...nodes);
  const selected=selectedBattleId?items.filter(item=>item.id===selectedBattleId):items;
  const analyzer=openAnalyzer||document.createElement('section');analyzer.className='war-analyzer-embed';analyzer.id='analyzer';
  if(!openAnalyzer){
    const form=btEl('form','search-row'),input=document.createElement('input'),button=btEl('button','','Analyze hits');
    form.noValidate=true;button.type='submit';
    input.placeholder='Battle ID or link';input.autocomplete='off';input.setAttribute('aria-label','Battle ID or link');
    const hint=btEl('p','','Hit rate, crits and weapons of any battle.');hint.setAttribute('role','status');
    form.append(input,button);analyzer.append(btEl('h3','','Battle analyzer'),hint,form);
    form.addEventListener('submit',event=>{
      event.preventDefault();
      const id=findBattleId(input.value);
      if(id)openBattle(id,'#analysis');else hint.textContent='Paste a 24-character battle ID or a battle link.';
    });
  }
  const toolbar=document.createElement('div');
  toolbar.className='war-toolbar';
  const summary=document.createElement('div');
  summary.className='war-toolbar-copy';
  const stamp=document.createElement('span');
  stamp.textContent=fetchedAt?'UPDATED '+new Date(fetchedAt).toLocaleTimeString():'LIVE WARERA DATA';
  const sub=document.createElement('small');
  sub.textContent='Auto refresh every 30s';
  summary.append(stamp,sub);
  const refresh=document.createElement('button');
  refresh.type='button';refresh.className='view-player-button';refresh.textContent='↻ REFRESH';
  refresh.addEventListener('click',()=>loadWarOverview(selectedBattleId,'button'));
  toolbar.append(summary,refresh);
  if(selectedBattleId){const all=document.createElement('button');all.type='button';all.className='profile-back-button';all.textContent='← SEE ALL WARS';all.addEventListener('click',()=>{window.history.pushState({tab:'war'},'','/war');loadWarOverview();});toolbar.append(all);}
  show(toolbar);
  if(!selected.length){
    const empty=document.createElement('div');empty.className='empty-state';
    const title=document.createElement('strong');title.textContent='No active battles';
    const detail=document.createElement('span');detail.textContent='WarEra returned no active battles right now.';
    empty.append(title,detail);show(empty);if(!openAnalyzer)moduleContent.append(analyzer);return;
  }
  const list=document.createElement('div');list.className='war-front-list';
  selected.forEach(battle=>{
    const attacker=battle.attacker||{},defender=battle.defender||{};
    const leftDamage=Number(battle.roundDamage?.attacker);
    const rightDamage=Number(battle.roundDamage?.defender);
    const hasRoundDamage=battle.roundDamage?.attacker!==null&&battle.roundDamage?.attacker!==undefined&&battle.roundDamage?.defender!==null&&battle.roundDamage?.defender!==undefined&&Number.isFinite(leftDamage)&&Number.isFinite(rightDamage);
    const total=hasRoundDamage?leftDamage+rightDamage:0;
    const leftShare=total>0?Math.max(0,Math.min(100,leftDamage/total*100)):50;
    const rightShare=100-leftShare;
    const history=Array.isArray(battle.roundHistory)?battle.roundHistory:[];
    const leftLast=history.filter(round=>round.winner==='attacker').length;
    const rightLast=history.filter(round=>round.winner==='defender').length;
    const leftWins=attacker.wonRounds!==null&&attacker.wonRounds!==undefined?Number(attacker.wonRounds):leftLast;
    const rightWins=defender.wonRounds!==null&&defender.wonRounds!==undefined?Number(defender.wonRounds):rightLast;
    // The whole card opens the battle. A real link, so a new tab works too.
    const card=document.createElement(battle.id?'a':'article');card.className='war-front-card';
    if(battle.id){
      card.href='/war?battle='+encodeURIComponent(battle.id);
      card.addEventListener('click',event=>{if(event.metaKey||event.ctrlKey||event.shiftKey||event.button!==0)return;event.preventDefault();window.history.pushState({tab:'war'},'',card.getAttribute('href'));loadCombatDetails(battle.id);window.scrollTo({top:0,behavior:'smooth'});});
    }
    const top=document.createElement('div');top.className='war-front-top';
    const type=document.createElement('span');type.className='war-front-type';type.textContent=(battle.type||'BATTLE').replaceAll('_',' ').toUpperCase();
    const live=document.createElement('span');live.className='war-front-live';live.innerHTML='<i></i> LIVE';
    top.append(type,live);
    const matchup=document.createElement('div');matchup.className='war-matchup war-matchup-score';
    const vs=document.createElement('span');vs.className='war-vs war-vs-score';vs.innerHTML='<b></b><span>VS</span><b></b>';vs.children[0].textContent=String(leftWins);vs.children[2].textContent=String(rightWins);
    matchup.append(makeWarCountry(attacker,leftDamage,'Current round',leftLast+'–'+rightLast),vs,makeWarCountry(defender,rightDamage,'Current round',rightLast+'–'+leftLast));
    const barWrap=document.createElement('div');barWrap.className='war-damage-wrap';
    const bar=document.createElement('div');bar.className='war-damage-bar';
    const left=document.createElement('span');left.className='war-damage-left';left.style.width=leftShare+'%';
    const right=document.createElement('span');right.className='war-damage-right';right.style.width=rightShare+'%';
    if(!hasRoundDamage){left.style.opacity='.25';right.style.opacity='.25';}
    bar.append(left,right);barWrap.append(bar);
    const legend=document.createElement('div');legend.className='war-damage-legend';
    const lp=document.createElement('span');lp.textContent=hasRoundDamage?Math.round(leftShare)+'%':'—';
    const rp=document.createElement('span');rp.textContent=hasRoundDamage?Math.round(rightShare)+'%':'—';
    legend.append(lp,rp);
    const foot=document.createElement('div');foot.className='war-front-foot';
    
    const round=document.createElement('span');round.textContent=battle.currentRound?'ROUND '+battle.currentRound+(battle.roundsToWin?' / '+battle.roundsToWin:''):'ACTIVE';
    
    const actions=document.createElement('span');actions.className='war-front-open';actions.textContent='DETAILS ↗';
    foot.append(round,actions);card.append(top,matchup,barWrap,legend,foot);list.append(card);
  });
  show(list);
  if(openAnalyzer)return;
  moduleContent.append(analyzer);
  if(window.location.hash==='#analyzer')analyzer.scrollIntoView({behavior:'smooth',block:'start'});
}
async function loadEcoPrices(){
  const view=++viewId;
  moduleContent.innerHTML='<div class="empty-state"><strong>Loading market prices…</strong><span>Fetching current item prices from WarEra.</span></div>';
  try{
    const response=await fetch('/api/market-history',{headers:{Accept:'application/json'}});
    const data=await response.json();
    if(view!==viewId)return;
    if(!response.ok)throw new Error(data.error || 'Could not load market prices.');
    renderEcoPrices(Array.isArray(data.items)?data.items:[],data.fetchedAt,data.historyReady);
  }catch(error){
    if(view!==viewId)return;
    showToast(error.message || 'Could not load market prices.');
    moduleContent.innerHTML='<div class="empty-state"><strong>Market prices unavailable</strong><span>Try again in a moment.</span></div>';
  }
}

const ecoSortOptions=[
  ['profit','Factory profit (buy inputs)'],
  ['chain','Factory profit (own raw inputs)'],
  ['price','Highest price'],
  ['change','Biggest 24h change'],
  ['name','Name A–Z']
];
let ecoSortKey='profit';
const ecoHistoryCache=new Map();
function ecoFormat(value,digits=4){return Number(value).toLocaleString(undefined,{maximumFractionDigits:digits});}
function ecoSortValue(item,key){
  if(key==='profit')return item.production?item.production.profitPerPP:null;
  if(key==='chain')return item.production?item.production.chainPerPP:null;
  if(key==='price')return item.price;
  if(key==='change')return Number.isFinite(item.change24h)?Math.abs(item.change24h):null;
  return null;
}
function sortEcoItems(items,key){
  const list=[...items];
  if(key==='name')return list.sort((a,b)=>(a.name||a.code).localeCompare(b.name||b.code));
  return list.sort((a,b)=>{
    const av=ecoSortValue(a,key),bv=ecoSortValue(b,key);
    const an=Number.isFinite(av),bn=Number.isFinite(bv);
    if(an&&bn)return bv-av;
    if(an!==bn)return an?-1:1;
    return (a.name||a.code).localeCompare(b.name||b.code);
  });
}
function renderEcoPrices(items,fetchedAt,historyReady){
  moduleContent.replaceChildren();
  if(!items.length){
    const empty=document.createElement('div');
    empty.className='empty-state';
    const title=document.createElement('strong');
    title.textContent='No market prices returned';
    const detail=document.createElement('span');
    detail.textContent='The API did not return any supported item prices.';
    empty.append(title,detail);
    moduleContent.append(empty);
    return;
  }
  const toolbar=document.createElement('div');
  toolbar.className='eco-toolbar';
  const stamp=document.createElement('span');
  stamp.textContent=fetchedAt?'Live prices · '+new Date(fetchedAt).toLocaleString():'Live API prices';
  const controls=document.createElement('div');
  controls.className='eco-toolbar-controls';
  const sortLabel=document.createElement('label');
  sortLabel.className='eco-sort';
  const sortText=document.createElement('span');sortText.textContent='SORT';
  const sortSelect=document.createElement('select');
  ecoSortOptions.forEach(([value,label])=>{const option=document.createElement('option');option.value=value;option.textContent=label;sortSelect.append(option);});
  sortSelect.value=ecoSortKey;
  sortLabel.append(sortText,sortSelect);
  const refresh=document.createElement('button');
  refresh.type='button';
  refresh.className='view-player-button';
  refresh.textContent='REFRESH';
  refresh.addEventListener('click',loadEcoPrices);
  controls.append(sortLabel,refresh);
  toolbar.append(stamp,controls);
  const note=document.createElement('p');
  note.className='eco-sort-note';
  const list=document.createElement('div');
  list.className='eco-price-list';
  moduleContent.append(toolbar,note,list);
  const draw=()=>{
    const profitSort=ecoSortKey==='profit'||ecoSortKey==='chain';
    note.textContent=ecoSortKey==='profit'
      ?'Profit per production point (PP), buying inputs at market price. Tap an item for details.'
      :ecoSortKey==='chain'
      ?'Profit per PP if you produce the raw inputs yourself. Tap an item for details.'
      :'Tap an item for its price history.';
    list.replaceChildren();
    const sorted=sortEcoItems(items,ecoSortKey);
    const makeMarketColumn=()=>{
      const column=document.createElement('section');
      column.className='eco-price-column';
      const columns=document.createElement('div');
      columns.className='eco-price-columns';
      ['ITEM',profitSort?'PRICE · PROFIT/PP':'PRICE','24H'].forEach(label=>{const cell=document.createElement('span');cell.textContent=label;columns.append(cell);});
      column.append(columns);
      return column;
    };
    const leftColumn=makeMarketColumn();
    const rightColumn=makeMarketColumn();
    const splitAt=Math.ceil(sorted.length/2);
    sorted.forEach((item,index)=>{
      const wrap=document.createElement('div');
      wrap.className='eco-price-item';
      const row=document.createElement('button');
      row.type='button';
      row.className='eco-price-row';
      row.setAttribute('aria-expanded','false');
      const identity=document.createElement('div');
      identity.className='eco-price-identity';
      if(profitSort){const rank=document.createElement('b');rank.className='eco-rank';rank.textContent=Number.isFinite(ecoSortValue(item,ecoSortKey))?String(index+1):'–';identity.append(rank);}
      const name=document.createElement('strong');
      name.textContent=item.name || item.code;
      const itemIcon=window.WarEraAssets?.itemIcon(item.code,{size:'sm',title:false,alt:''});
      if(itemIcon)identity.append(itemIcon);
      identity.append(name);
      const valueWrap=document.createElement('div');
      valueWrap.className='eco-price-value-wrap';
      const price=document.createElement('strong');
      price.className='eco-price-value';
      price.textContent=ecoFormat(item.price);
      valueWrap.append(price);
      if(profitSort){
        const metric=ecoSortValue(item,ecoSortKey);
        const profit=document.createElement('small');
        profit.className='eco-profit '+(Number.isFinite(metric)?(metric>0?'up':'down'):'pending');
        profit.textContent=Number.isFinite(metric)?(metric>0?'+':'')+ecoFormat(metric,3)+' / PP':'not produced';
        valueWrap.append(profit);
      }
      const change=document.createElement('span');
      const hasChange=Number.isFinite(item.change24h);
      change.className='eco-price-change '+(hasChange?(item.change24h>0?'up':item.change24h<0?'down':'flat'):'pending');
      change.textContent=hasChange?(item.change24h>0?'+':'')+item.change24h.toFixed(1)+'%':'—';
      const caret=document.createElement('i');caret.className='eco-caret';caret.setAttribute('aria-hidden','true');caret.textContent='▾';
      row.append(identity,valueWrap,change,caret);
      const panel=document.createElement('div');
      panel.className='eco-detail';
      panel.hidden=true;
      row.addEventListener('click',()=>{
        const open=panel.hidden;
        panel.hidden=!open;
        row.setAttribute('aria-expanded',String(open));
        wrap.classList.toggle('open',open);
        if(open&&!panel.dataset.loaded){panel.dataset.loaded='1';renderEcoDetail(panel,item);}
      });
      wrap.append(row,panel);
      (index<splitAt?leftColumn:rightColumn).append(wrap);
    });
    list.append(leftColumn,rightColumn);
  };
  sortSelect.addEventListener('change',()=>{ecoSortKey=sortSelect.value;draw();});
  draw();
}

const ecoRanges=[['7d','Week',7],['30d','Month',30],['1y','Year',365]];
async function loadEcoHistory(code){
  if(!ecoHistoryCache.has(code)){
    ecoHistoryCache.set(code,fetch('/api/market-history?item='+encodeURIComponent(code),{headers:{Accept:'application/json'}}).then(async response=>{
      const data=await response.json();
      if(!response.ok)throw new Error(data.error||'History unavailable');
      return Array.isArray(data.days)?data.days:[];
    }));
    ecoHistoryCache.get(code).catch(()=>ecoHistoryCache.delete(code));
  }
  return ecoHistoryCache.get(code);
}
function renderEcoDetail(panel,item){
  panel.replaceChildren();
  const tabs=document.createElement('div');tabs.className='eco-range-tabs';tabs.setAttribute('role','tablist');
  const body=document.createElement('div');body.className='eco-detail-body';
  body.innerHTML='<p class="eco-detail-muted">Loading price history…</p>';
  panel.append(tabs,body);
  if(item.production)panel.append(renderEcoRecipe(item));
  let days=null,range='7d';
  const paint=()=>{
    tabs.querySelectorAll('button').forEach(b=>b.setAttribute('aria-selected',String(b.dataset.range===range)));
    if(!days){return;}
    renderEcoRange(body,item,days,ecoRanges.find(r=>r[0]===range));
  };
  ecoRanges.forEach(([key,label])=>{
    const b=document.createElement('button');b.type='button';b.dataset.range=key;b.textContent=label;b.setAttribute('role','tab');
    b.addEventListener('click',()=>{range=key;paint();});
    tabs.append(b);
  });
  paint();
  loadEcoHistory(item.code).then(result=>{days=result;paint();}).catch(()=>{
    body.innerHTML='<p class="eco-detail-muted">Price history is unavailable right now. Try again later.</p>';
  });
}
function renderEcoRange(body,item,days,[key,label,span]){
  body.replaceChildren();
  const today=new Date();
  const cutoff=new Date(Date.UTC(today.getUTCFullYear(),today.getUTCMonth(),today.getUTCDate()-span)).toISOString().slice(0,10);
  const points=days.filter(d=>d.day>=cutoff);
  if(points.length<2){
    const p=document.createElement('p');p.className='eco-detail-muted';p.textContent='Not enough daily trade data for this item yet.';body.append(p);return;
  }
  const first=points[0],last=points[points.length-1];
  const changePct=(last.price-first.price)/first.price*100;
  const prices=points.map(d=>d.price);
  const min=Math.min(...prices),max=Math.max(...prices);
  const volume=points.reduce((sum,d)=>sum+(d.volume||0),0);
  const stats=document.createElement('div');stats.className='eco-detail-stats';
  const stat=(name,value,cls)=>{const el=document.createElement('div');const n=document.createElement('span');n.textContent=name;const v=document.createElement('strong');v.textContent=value;if(cls)v.className=cls;el.append(n,v);stats.append(el);};
  stat(label+' change',(changePct>0?'+':'')+changePct.toFixed(1)+'%',changePct>0?'up':changePct<0?'down':'');
  stat('Low',ecoFormat(min));
  stat('High',ecoFormat(max));
  stat('Units traded',ecoFormat(volume,0));
  body.append(stats,ecoSparkline(points,changePct));
  const range=document.createElement('p');range.className='eco-detail-muted';
  const covered=Math.round((Date.parse(last.day)-Date.parse(first.day))/864e5)+1;
  range.textContent=first.day+' → '+last.day+' · daily average trade price'+(covered<span-1?' · history only goes back '+covered+' days so far':'');
  body.append(range);
}
function ecoSparkline(points,changePct){
  const ns='http://www.w3.org/2000/svg';
  const w=320,h=90,pad=4;
  const prices=points.map(d=>d.price);
  const min=Math.min(...prices),max=Math.max(...prices);
  const spread=max-min||1;
  const x=i=>pad+i*(w-pad*2)/(points.length-1);
  const y=v=>h-pad-(v-min)/spread*(h-pad*2);
  const svg=document.createElementNS(ns,'svg');
  svg.setAttribute('viewBox','0 0 '+w+' '+h);svg.setAttribute('preserveAspectRatio','none');
  svg.setAttribute('class','eco-spark '+(changePct>0?'up':changePct<0?'down':'flat'));
  svg.setAttribute('role','img');svg.setAttribute('aria-label','Price chart');
  const line=points.map((d,i)=>(i?'L':'M')+x(i).toFixed(1)+' '+y(d.price).toFixed(1)).join(' ');
  const area=document.createElementNS(ns,'path');area.setAttribute('d',line+' L'+x(points.length-1).toFixed(1)+' '+h+' L'+x(0).toFixed(1)+' '+h+' Z');area.setAttribute('class','eco-spark-area');
  const path=document.createElementNS(ns,'path');path.setAttribute('d',line);path.setAttribute('class','eco-spark-line');
  svg.append(area,path);
  points.forEach((d,i)=>{const t=document.createElementNS(ns,'circle');t.setAttribute('cx',x(i));t.setAttribute('cy',y(d.price));t.setAttribute('r',points.length>40?0:2);const title=document.createElementNS(ns,'title');title.textContent=d.day+': '+ecoFormat(d.price)+' coins';t.append(title);svg.append(t);});
  return svg;
}
function renderEcoRecipe(item){
  const p=item.production;
  const box=document.createElement('div');box.className='eco-recipe';
  const head=document.createElement('strong');head.textContent='Factory production';
  const recipe=document.createElement('p');
  recipe.textContent=p.inputs.length
    ?'1 '+(item.name||item.code)+' = '+p.productionPoints+' PP + '+p.inputs.map(i=>i.quantity+' '+i.name+' ('+ecoFormat(i.quantity*(i.price||0),3)+' coins)').join(' + ')
    :'1 '+(item.name||item.code)+' = '+p.productionPoints+' PP (raw resource, no inputs)';
  const stats=document.createElement('div');stats.className='eco-detail-stats';
  const stat=(name,value,cls)=>{const el=document.createElement('div');const n=document.createElement('span');n.textContent=name;const v=document.createElement('strong');v.textContent=value;if(cls)v.className=cls;el.append(n,v);stats.append(el);};
  if(p.inputs.length)stat('Profit / unit',ecoFormat(p.profitPerUnit,3),p.profitPerUnit>0?'up':'down');
  stat('Profit / PP',ecoFormat(p.profitPerPP,4),p.profitPerPP>0?'up':'down');
  if(p.inputs.length)stat('Own raw · per PP',ecoFormat(p.chainPerPP,4)+' ('+p.chainPoints+' PP)');
  box.append(head,recipe,stats);
  return box;
}


const buildSkillMeta=[
  ['attack','Attack','war'],['precision','Precision','war'],['criticalChance','Critical chance','war'],
  ['criticalDamages','Critical damage','war'],['armor','Armor','war'],['dodge','Dodge','war'],
  ['health','Health','both'],['hunger','Hunger','both'],['lootChance','Loot chance','both'],
  ['energy','Energy','eco'],['production','Production','eco'],
  ['companies','Companies','eco'],['management','Management','eco']
];
let buildProfile=null;
// Skill prices come from the official game config (totalCost per level). The
// triangular fallback (level n costs n points) is only used if the config is missing.
function buildSkillConfig(key){return buildProfile?.skillConfig?.[key]||null;}
function buildSkillMax(key){const max=buildSkillConfig(key)?.maxLevel;return Number.isInteger(max)&&max>0?max:10;}
function buildSkillPoints(level,key){const cost=buildSkillConfig(key)?.totalCost?.[level];return Number.isFinite(cost)?cost:level*(level+1)/2;}
function buildSkillUnlocked(key,level){const need=buildSkillConfig(key)?.unlockAtLevel?.[level],have=Number(buildProfile?.level);return !Number.isFinite(need)||!Number.isFinite(have)||have>=need;}
// Share of the skill's full range reached at `level`, using the real per-level values.
function cfmtSkill(v){return Number.isInteger(v)?String(v):String(Math.round(v*1000)/1000);}
function buildSkillGain(key,level){const v=buildSkillConfig(key)?.value,max=buildSkillMax(key);if(Array.isArray(v)&&Number.isFinite(v[0])&&Number.isFinite(v[level])&&Number.isFinite(v[max])&&v[max]!==v[0])return (v[level]-v[0])/(v[max]-v[0]);return level/max;}
// ---- Build planner objectives -------------------------------------------
// Mechanics from the official WarEra guides (Fight / Economic Skills Mechanics):
// misses deal half damage and cannot crit; precision above 100% becomes +4 attack
// per point; armor/dodge are effective as total/(total+40); a hit costs 10 health
// before armor and nothing when dodged; health and hunger regenerate 10% per hour;
// one food (steak, 15% health) costs 1 hunger; working costs 10 energy and gives
// Production PP; each company's automated engine adds 24 PP/day.
function buildModeNote(mode){return mode==='war'?'WAR: points go where they add the most damage per day: attack, precision, crits, plus the health, hunger, armor and dodge that let you hit more often.':mode==='looter'?'LOOTER: points go where they add the most loot drops per day: loot chance times how many hits you can make.':'ECO: points go where they add the most production per day: production times energy for work, plus company slots.';}
const buildFallbackValues={attack:[100,25],precision:[50,5],criticalChance:[10,5],criticalDamages:[100,20],armor:[0,6],dodge:[0,4],health:[100,10],hunger:[4,1],lootChance:[5,2],energy:[30,10],production:[10,3],companies:[2,1],management:[4,2]};
function buildSkillValue(key,level){const v=buildSkillConfig(key)?.value?.[level];if(Number.isFinite(v))return v;const f=buildFallbackValues[key];return f?f[0]+f[1]*level:level;}
// Bonus from equipment and other sources on top of the skill level, kept fixed while planning.
// Only additive parts are used (gear, strategic, prestige). WarEra's attack total also
// carries ammo, pill and rank multipliers, which scale every build equally.
function buildSkillExtra(key){const s=buildProfile?.skills?.[key];if(!s)return 0;const parts=['weapon','equipment','strategic','prestige'].map(f=>s[f]).filter(Number.isFinite);if(parts.length)return parts.reduce((a,b)=>a+b,0);if(key==='attack'||key==='precision'||!Number.isFinite(s.total)||!Number.isFinite(s.level))return 0;return Math.max(0,s.total-buildSkillValue(key,s.level));}
function buildStat(key,level){return buildSkillValue(key,level)+buildSkillExtra(key);}
function buildDamagePerHit(l){
  const precision=buildStat('precision',l.precision??0),attack=buildStat('attack',l.attack??0)+4*Math.max(0,precision-100);
  const hit=Math.min(100,precision)/100,crit=Math.min(100,buildStat('criticalChance',l.criticalChance??0))/100,critDamage=buildStat('criticalDamages',l.criticalDamages??0)/100;
  return attack*(hit*(1+crit*critDamage)+(1-hit)*0.5);
}
// armor / dodge reduction as the game shows it: points/(points+40) rounded to 2 decimals (82%)
function softcap40(x){x=Math.max(0,Number(x)||0);return Math.round(x/(x+40)*100)/100;}
function buildHitsPerDay(l){
  const armor=buildStat('armor',l.armor??0),dodge=buildStat('dodge',l.dodge??0),health=buildStat('health',l.health??0),hunger=buildStat('hunger',l.hunger??0);
  const healthPerDay=2.4*health*(1+0.15*hunger),costPerHit=Math.max(0.1,Math.floor(10*(1-softcap40(armor))*10+1e-9)/10)*(1-softcap40(dodge));
  return healthPerDay/costPerHit;
}
function buildDamagePerDay(l){return buildDamagePerHit(l)*buildHitsPerDay(l);}
function buildLootPerDay(l){return buildHitsPerDay(l)*buildStat('lootChance',l.lootChance??0)/100;}
function buildPpPerDay(l){return buildStat('production',l.production??0)*buildStat('energy',l.energy??0)*2.4/10+24*buildStat('companies',l.companies??0);}
function buildGoalValue(mode,l){return mode==='war'?buildDamagePerDay(l):mode==='looter'?buildLootPerDay(l):buildPpPerDay(l);}
// Best value per point budget for a group of skills: every level combination is
// tried (at most 11^4), locked skills stay at their level and cost nothing here.
function buildGroupTable(keys,pool,locked,score){
  const best=Array(pool+1).fill(null);
  const options=keys.map(key=>{if(key in locked)return [{level:locked[key],cost:0}];const out=[];for(let level=0;level<=buildSkillMax(key);level++){if(!buildSkillUnlocked(key,level))break;const cost=buildSkillPoints(level,key);if(cost>pool)break;out.push({level,cost});}return out;});
  const levels={};
  (function walk(i,cost){
    if(cost>pool)return;
    if(i===keys.length){const value=score(levels);const cur=best[cost];if(!cur||value>cur.value+1e-9)best[cost]={value,cost,levels:{...levels}};return;}
    for(const o of options[i]){if(cost+o.cost>pool)break;levels[keys[i]]=o.level;walk(i+1,cost+o.cost);}
    delete levels[keys[i]];
  })(0,0);
  // Prefix: best result that costs at most c (cheapest on ties).
  for(let c=1;c<=pool;c++)if(!best[c]||(best[c-1]&&best[c-1].value>=best[c].value-1e-9))best[c]=best[c-1];
  return best;
}
const buildDamageKeys=['attack','precision','criticalChance','criticalDamages'],buildSurviveKeys=['armor','dodge','health','hunger'],buildEcoKeys=['energy','production','companies','management'];
function buildOptimize(mode,pool,locked,availableKeys){
  const has=k=>availableKeys.includes(k),pick=list=>list.filter(has);
  const dmg=buildGroupTable(pick(buildDamageKeys),pool,locked,l=>buildDamagePerHit(l));
  const surv=buildGroupTable(pick(buildSurviveKeys),pool,locked,l=>buildHitsPerDay(l));
  const loot=has('lootChance')?buildGroupTable(['lootChance'],pool,locked,l=>buildStat('lootChance',l.lootChance??0)):[];
  const eco=buildGroupTable(pick(buildEcoKeys),pool,locked,l=>buildPpPerDay(l)+1e-6*buildStat('management',l.management??0));
  // Best damage/day split of a budget between the damage and survival groups.
  const war=Array(pool+1).fill(null);
  for(let r=0;r<=pool;r++){let b=null;for(let d=0;d<=r;d++){const a=dmg[d],s=surv[r-d];if(!a||!s)continue;const v=a.value*s.value,c=a.cost+s.cost;if(!b||v>b.value+1e-9||(Math.abs(v-b.value)<=1e-9&&c<b.cost))b={value:v,cost:c,levels:{...a.levels,...s.levels}};}war[r]=b;}
  const zero=Object.fromEntries(availableKeys.filter(k=>!(k in locked)).map(k=>[k,0]));
  const fill=(levels,spent)=>({levels:{...zero,...levels},spent});
  if(mode==='war'){
    const w=war[pool];let rest=pool-w.cost;const l=loot[rest]||{levels:{},cost:0};rest-=l.cost;const e=eco[rest]||{levels:{},cost:0};
    return fill({...e.levels,...l.levels,...w.levels},w.cost+l.cost+e.cost);
  }
  if(mode==='looter'){
    // Loot/day = hits/day x loot chance; leftover points go to damage.
    let b=null;
    for(let lc=0;lc<=pool;lc++){const l=loot[lc];if(!l)continue;for(let sc=0;sc+lc<=pool;sc++){const s=surv[sc];if(!s)continue;const primary=l.value*s.value;const d=dmg[pool-lc-sc];const secondary=d?d.value*s.value:0;
      if(!b||primary>b.primary*(1+1e-9)||(primary>=b.primary*(1-1e-9)&&secondary>b.secondary+1e-9))b={primary,secondary,levels:{...l.levels,...s.levels,...(d?.levels||{})},cost:l.cost+s.cost+(d?.cost||0)};}}
    let rest=pool-b.cost;const e=eco[rest]||{levels:{},cost:0};
    return fill({...e.levels,...b.levels},b.cost+e.cost);
  }
  // Eco: max PP/day; leftover points go to damage.
  const e=eco[pool],w=war[pool-e.cost]||{levels:{},cost:0};let rest=pool-e.cost-w.cost;const l=loot[rest]||{levels:{},cost:0};
  return fill({...w.levels,...l.levels,...e.levels},e.cost+w.cost+l.cost);
}
function renderBuildStart(){
  buildProfile=null;moduleContent.replaceChildren();
  const gate=document.createElement('section');gate.className='build-lookup-gate';
  const copy=document.createElement('div');copy.className='build-gate-copy';
  const eyebrow=document.createElement('span');eyebrow.className='build-eyebrow';eyebrow.textContent='STEP 1';
  const title=document.createElement('h2');title.textContent='Start with a player';
  const desc=document.createElement('p');desc.textContent='Type your WarEra username to load your skills.';
  copy.append(eyebrow,title,desc);
  const form=document.createElement('form');form.className='build-lookup-form';
  const label=document.createElement('label');label.textContent='WARERA USERNAME';
  const row=document.createElement('div');row.className='build-lookup-row';
  const input=document.createElement('input');input.id='build-username';input.placeholder='Enter your in-game username';input.autocomplete='off';input.required=true;input.minLength=2;
  const button=document.createElement('button');button.type='submit';button.textContent='LOAD PLAYER ↗';
  row.append(input,button);attachPlayerAutocomplete(input,player=>loadBuildProfile(player.id));form.append(label,row);
  const results=document.createElement('div');results.id='build-player-results';results.className='build-player-results';
  form.addEventListener('submit',async e=>{
    e.preventDefault();const query=input.value.trim();if(query.length<2)return;
    const view=viewId;
    button.disabled=true;button.textContent='SEARCHING…';results.replaceChildren();
    try{
      const response=await fetch('/api/player-search?q='+encodeURIComponent(query),{headers:{Accept:'application/json'}});
      const data=await response.json();if(view!==viewId)return;if(!response.ok)throw new Error(data.error||'Player search failed.');
      const matches=Array.isArray(data.results)?data.results:[];
      if(!matches.length){const msg=document.createElement('p');msg.className='build-lookup-message';msg.textContent='No matching player found. Check the username and try again.';results.append(msg);return;}
      const exact=matches.find(p=>(p.username||'').toLowerCase()===query.toLowerCase());
      if(exact){await loadBuildProfile(exact.id);return;}
      const hint=document.createElement('p');hint.className='build-lookup-message';hint.textContent='Choose the matching account from the results.';results.append(hint);
      matches.forEach(player=>{
        const pick=document.createElement('button');pick.type='button';pick.className='build-player-pick';
        const name=document.createElement('strong');name.textContent=player.username||'Player';
        const meta=document.createElement('span');meta.textContent='LEVEL '+(player.level??'—')+' · RANK '+(player.militaryRank??'—');
        pick.append(name,meta);pick.addEventListener('click',()=>loadBuildProfile(player.id));results.append(pick);
      });
    }catch(error){if(view===viewId)showToast(error.message||'Player search failed.');}
    finally{button.disabled=false;button.textContent='LOAD PLAYER ↗';}
  });
  const note=document.createElement('p');note.className='build-lookup-note';note.textContent='Public profile lookup · Never enter your game password.';
  form.append(note,results);gate.append(copy,form);moduleContent.append(gate);
}
async function loadBuildProfile(id){
  const view=++viewId;
  moduleContent.innerHTML='<div class="empty-state"><strong>Loading player skills…</strong><span>Fetching the current WarEra skill sheet.</span></div>';
  try{
    const response=await fetch('/api/player-profile?id='+encodeURIComponent(id),{headers:{Accept:'application/json'}});
    const data=await response.json();
    if(view!==viewId)return;if(!response.ok)throw new Error(data.error||'Could not load player skills.');
    buildProfile=data.profile;renderBuildProfile();
  }catch(error){if(view!==viewId)return;showToast(error.message||'Could not load player.');renderBuildStart();}
}
let buildLocks={};
let buildDirection='war';
let buildLastPlan=null;
function renderBuildProfile(){
  const p=buildProfile;moduleContent.replaceChildren();buildLocks={};buildLastPlan=null;buildDirection='war';
  const available=buildSkillMeta.filter(([key])=>Number.isFinite(p.skills?.[key]?.level));
  const investedBudget=available.reduce((sum,[key])=>sum+buildSkillPoints(p.skills[key].level,key),0);
  const buildOriginalLevels=Object.fromEntries(available.map(([key])=>[key,p.skills[key].level]));
  const currentBudget=Number.isFinite(p.leveling?.totalSkillPoints)?p.leveling.totalSkillPoints:investedBudget;
  const gate=document.createElement('div');gate.className='build-gate';
  const gateCopy=document.createElement('div');gateCopy.className='build-gate-copy';
  const eyebrow=document.createElement('span');eyebrow.className='build-eyebrow';eyebrow.textContent='PLAYER PROFILE';
  const title=document.createElement('h2');title.textContent='Your skills. Your strategy.';
  const sub=document.createElement('p');sub.textContent='Lock the attributes you want to keep, then let the planner redistribute the remaining points.';
  gateCopy.append(eyebrow,title,sub);
  const identity=document.createElement('div');identity.className='build-profile-identity';
  identity.append(avatarImg(p.avatarUrl,'build-avatar'));
  const who=document.createElement('div');const name=document.createElement('strong');name.textContent=p.username||'Player';
  const meta=document.createElement('span');meta.textContent='LEVEL '+(p.level??'—')+' · MILITARY RANK '+(p.militaryRank??'—');who.append(name,meta);identity.append(who);
  const change=document.createElement('button');change.type='button';change.className='build-change-player';change.textContent='CHANGE PLAYER';change.addEventListener('click',renderBuildStart);
  gate.append(gateCopy,identity,change);moduleContent.append(gate);
  const statStrip=document.createElement('div');statStrip.className='build-stat-strip';
  [['TOTAL POINTS',currentBudget.toLocaleString()],['POINTS USED',investedBudget.toLocaleString()],['FREE POINTS',Math.max(0,currentBudget-investedBudget).toLocaleString()]].forEach(([k,v])=>{const tile=document.createElement('div');tile.className='build-stat-tile';const val=document.createElement('strong');val.textContent=v;const lab=document.createElement('span');lab.textContent=k;tile.append(val,lab);statStrip.append(tile);});
  moduleContent.append(statStrip);
  function investedNow(){return available.reduce((sum,[key])=>sum+buildSkillPoints(p.skills[key].level,key),0);}
  const refreshSkillMeters=[];
  function refreshBudget(){
    const tiles=statStrip.querySelectorAll('.build-stat-tile');
    if(tiles[1])tiles[1].querySelector('strong').textContent=investedNow().toLocaleString();
    if(tiles[2])tiles[2].querySelector('strong').textContent=Math.max(0,currentBudget-investedNow()).toLocaleString();
    refreshSkillMeters.forEach(update=>update());
  }
  const workspace=document.createElement('div');workspace.className='build-workspace';
  const skillArea=document.createElement('div');skillArea.className='build-skill-area';
  const plan=document.createElement('aside');plan.className='build-plan-panel';
  const planTitle=document.createElement('h3');planTitle.textContent='BUILD DIRECTION';
  const modes=document.createElement('div');modes.className='build-mode-options';
  [['war','WAR','Highest damage per day'],['eco','ECO','Most production (PP) per day'],['looter','LOOTER','Most loot drops per day']].forEach(([value,labelText,desc])=>{
    const label=document.createElement('label');label.className='build-mode-option';
    const radio=document.createElement('input');radio.type='radio';radio.name='build-mode';radio.value=value;radio.checked=value==='war';
    const body=document.createElement('span');body.className='build-mode-copy';const strong=document.createElement('b');strong.textContent=labelText;const small=document.createElement('small');small.textContent=desc;body.append(strong,small);label.append(radio,body);modes.append(label);
    radio.addEventListener('change',()=>{if(radio.checked){buildDirection=value;buildLastPlan=null;note.textContent=buildModeNote(value);summary();}});
  });
  const analyze=document.createElement('button');analyze.type='button';analyze.className='build-analyze-button';analyze.textContent='ANALYZE BUILD ↗';
  const summaryBox=document.createElement('div');summaryBox.className='build-plan-summary';
  const summaryHead=document.createElement('h4');summaryHead.textContent='PLAN SUMMARY';
  const lockedCount=document.createElement('div');lockedCount.className='build-summary-line';const lockedLabel=document.createElement('span');lockedLabel.textContent='Locked skills';const lockedValue=document.createElement('b');lockedValue.textContent='0';lockedCount.append(lockedLabel,lockedValue);
  const changedCount=document.createElement('div');changedCount.className='build-summary-line';const changedLabel=document.createElement('span');changedLabel.textContent='Changed skills';const changedValue=document.createElement('b');changedValue.textContent='0';changedCount.append(changedLabel,changedValue);
  const freeCount=document.createElement('div');freeCount.className='build-summary-line';const freeLabel=document.createElement('span');freeLabel.textContent='Unspent points';const freeValue=document.createElement('b');freeValue.textContent='0';freeCount.append(freeLabel,freeValue);
  const changes=document.createElement('ul');changes.className='build-change-list';
  const note=document.createElement('p');note.className='build-plan-note';note.textContent=buildModeNote('war');
  const actions=document.createElement('div');actions.className='build-plan-actions';
  const reset=document.createElement('button');reset.type='button';reset.className='build-secondary-button';reset.textContent='RESET LOCKS';
  const unlock=document.createElement('button');unlock.type='button';unlock.className='build-secondary-button';unlock.textContent='UNLOCK ALL';
  summaryBox.append(summaryHead,lockedCount,changedCount,freeCount,changes);
  actions.append(reset,unlock);plan.append(planTitle,modes,analyze,note,summaryBox,actions);
  workspace.append(skillArea,plan);moduleContent.append(workspace);
  const groups=[{id:'war',title:'COMBAT ATTRIBUTES',desc:'Damage, precision and survivability'},{id:'eco',title:'ECONOMY ATTRIBUTES',desc:'Production, energy and economic growth'},{id:'both',title:'SUPPORT ATTRIBUTES',desc:'Useful across both strategies'}];
  groups.forEach(group=>{
    const subset=available.filter(([key,label,g])=>g===group.id);if(!subset.length)return;
    const section=document.createElement('section');section.className='build-skill-group';
    const gh=document.createElement('div');gh.className='build-group-heading';const h=document.createElement('h3');h.textContent=group.title;const d=document.createElement('p');d.textContent=group.desc;gh.append(h,d);section.append(gh);
    const grid=document.createElement('div');grid.className='build-skill-grid';
    subset.forEach(([key,label])=>{
      const skill=p.skills[key],card=document.createElement('article');card.className='build-skill-card';card.dataset.skill=key;
      const top=document.createElement('div');top.className='build-skill-top';const nm=document.createElement('div');nm.className='build-skill-name';const n=document.createElement('strong');n.textContent=label;const total=document.createElement('span');total.textContent='PROFILE TOTAL '+(skill.total??'—');nm.append(n,total);
      const lock=document.createElement('button');lock.type='button';lock.className='build-lock';lock.setAttribute('aria-pressed','false');lock.setAttribute('aria-label','Lock '+label);lock.textContent='♙';lock.addEventListener('click',()=>{buildLocks[key]=!buildLocks[key];lock.setAttribute('aria-pressed',String(!!buildLocks[key]));lock.textContent=buildLocks[key]?'🔒':'♙';card.classList.toggle('is-locked',!!buildLocks[key]);paintSkill();summary();});
      top.append(nm,lock);
      const level=document.createElement('div');level.className='build-skill-level';level.textContent=String(skill.level);
      const meter=document.createElement('div');meter.className='build-skill-meter';meter.setAttribute('role','img');meter.setAttribute('aria-label',label+' level '+skill.level+' of '+buildSkillMax(key));const segments=[];
      for(let i=0;i<buildSkillMax(key);i++){const segment=document.createElement('i');segment.className='build-meter-segment';meter.append(segment);segments.push(segment);}
      const delta=document.createElement('span');delta.className='build-skill-delta';delta.hidden=true;
      const bottom=document.createElement('div');bottom.className='build-skill-bottom';
      const minus=document.createElement('button');minus.type='button';minus.className='build-step-button';minus.textContent='−';minus.setAttribute('aria-label','Decrease '+label);
      const cost=document.createElement('span');cost.className='build-skill-cost';
      const plus=document.createElement('button');plus.type='button';plus.className='build-step-button';plus.textContent='+';plus.setAttribute('aria-label','Increase '+label);
      function paintSkill(){
        const current=p.skills[key].level,change=current-(buildOriginalLevels[key]??current);
        level.textContent=String(current);cost.textContent=buildSkillPoints(current,key)+' PTS USED';
        meter.setAttribute('aria-label',label+' level '+current+' of '+buildSkillMax(key));
        segments.forEach((segment,index)=>{const base=buildOriginalLevels[key]??current;segment.classList.toggle('is-filled',index<current);segment.classList.toggle('is-up',change>0&&index>=base&&index<current);segment.classList.toggle('is-down',change<0&&index>=current&&index<base);});
        delta.hidden=change===0;delta.textContent=change>0?'+'+change:String(change);delta.classList.toggle('is-positive',change>0);delta.classList.toggle('is-negative',change<0);
                card.classList.toggle('is-locked',!!buildLocks[key]);lock.setAttribute('aria-pressed',String(!!buildLocks[key]));
        minus.disabled=current<=0||!!buildLocks[key];plus.disabled=current>=buildSkillMax(key)||!!buildLocks[key]||!buildSkillUnlocked(key,current+1)||investedNow()+buildSkillPoints(current+1,key)-buildSkillPoints(current,key)>currentBudget;
      }
      refreshSkillMeters.push(paintSkill);
      minus.addEventListener('click',()=>{if(buildLocks[key]||p.skills[key].level<=0)return;p.skills[key].level--;buildLastPlan=null;paintSkill();refreshBudget();summary();});
      plus.addEventListener('click',()=>{if(buildLocks[key]||p.skills[key].level>=buildSkillMax(key)||!buildSkillUnlocked(key,p.skills[key].level+1))return;const extra=buildSkillPoints(p.skills[key].level+1,key)-buildSkillPoints(p.skills[key].level,key);if(investedNow()+extra>currentBudget)return;p.skills[key].level++;buildLastPlan=null;paintSkill();refreshBudget();summary();});
      bottom.append(minus,cost,plus);card.append(top,level,delta,meter,bottom);grid.append(card);paintSkill();
    });
    section.append(grid);skillArea.append(section);
  });
  function calculate(){
    const locked=Object.fromEntries(available.filter(([key])=>buildLocks[key]).map(([key])=>[key,p.skills[key].level]));
    const fixedCost=Object.entries(locked).reduce((sum,[key,level])=>sum+buildSkillPoints(level,key),0);
    const pool=currentBudget-fixedCost;
    if(pool<0)throw new Error('Locked skills exceed the available skill-point budget.');
    const plan=buildOptimize(buildDirection,pool,locked,available.map(([key])=>key));
    const target={...plan.levels,...locked};
    return {target,unspent:pool-plan.spent};
  }
  function summary(){
    const locked=available.filter(([key])=>buildLocks[key]).length;
    lockedValue.textContent=String(locked);
    if(!buildLastPlan){changedValue.textContent='0';freeValue.textContent='—';changes.replaceChildren();const li=document.createElement('li');li.textContent='Lock any attributes you want to preserve, then analyze.';changes.append(li);return;}
    const changed=available.filter(([key])=>buildLastPlan.target[key]!==buildOriginalLevels[key]);
    changedValue.textContent=String(changed.length);freeValue.textContent=String(buildLastPlan.unspent);changes.replaceChildren();
    changed.forEach(([key,label])=>{const li=document.createElement('li');const a=document.createElement('span');a.textContent=label;const b=document.createElement('b');b.textContent=buildOriginalLevels[key]+' → '+buildLastPlan.target[key];li.append(a,b);changes.append(li);});
    if(!changed.length){const li=document.createElement('li');li.textContent='No changes to current skills.';changes.append(li);}
  }
  analyze.addEventListener('click',()=>{
    try{
      buildLastPlan=calculate();
      available.forEach(([key])=>{p.skills[key].level=buildLastPlan.target[key]??0;});
      refreshBudget();
      renderBuildRecommendation(buildDirection,buildLastPlan.target,buildLastPlan.unspent,buildOriginalLevels);
      summary();
      sayBuildStatus('Build calculated. Skill cards now show the recommended levels; increases and decreases are highlighted.');
    }catch(error){sayBuildStatus(error.message);}
  });
  reset.addEventListener('click',()=>{buildLocks={};buildLastPlan=null;skillArea.querySelectorAll('.build-lock').forEach(b=>{b.setAttribute('aria-pressed','false');b.textContent='♙';});skillArea.querySelectorAll('.build-skill-card').forEach(card=>card.classList.remove('is-locked'));refreshSkillMeters.forEach(update=>update());summary();});
  unlock.addEventListener('click',()=>{reset.click();});
  function sayBuildStatus(message){let status=plan.querySelector('.build-status');if(!status){status=document.createElement('p');status.className='build-status';plan.append(status);}status.textContent=message;}
  summary();
}
function renderBuildRecommendation(mode,target,unspent,buildOriginalLevels){
  const p=buildProfile;const rows=buildSkillMeta.filter(([key])=>Number.isFinite(p.skills?.[key]?.level));
  moduleContent.querySelector('.build-recommendation')?.remove();
  const section=document.createElement('section');section.className='build-recommendation';
  const heading=document.createElement('div');heading.className='build-result-heading';
  const title=document.createElement('h3');title.textContent=(mode==='war'?'WAR':mode==='looter'?'LOOTER':'ECO')+' BUILD RECOMMENDATION';
  const tag=document.createElement('span');tag.textContent='LOCKED ATTRIBUTES PRESERVED';heading.append(title,tag);section.append(heading);
  const desc=document.createElement('p');desc.className='build-note';
  desc.textContent=buildModeNote(mode);
  section.append(desc);
  const goalNow=buildGoalValue(mode,buildOriginalLevels),goalPlan=buildGoalValue(mode,target),goalUnit=mode==='war'?'damage / day':mode==='looter'?'loot drops / day':'PP / day';
  const goal=document.createElement('div');goal.className='build-goal-line';
  const goalLabel=document.createElement('span');goalLabel.textContent='ESTIMATED '+goalUnit.toUpperCase();
  const goalValue=document.createElement('b');const fmt=v=>v>=100?Math.round(v).toLocaleString():(Math.round(v*10)/10).toLocaleString();
  const pct=goalNow>0?Math.round((goalPlan/goalNow-1)*100):null;
  goalValue.textContent=fmt(goalNow)+' → '+fmt(goalPlan)+(pct===null?'':' ('+(pct>=0?'+':'')+pct+'%)');
  goal.append(goalLabel,goalValue);section.append(goal);
  const table=document.createElement('div');table.className='build-skill-table';
  const header=document.createElement('div');header.className='build-skill-row build-skill-header';
  ['SKILL','CURRENT','BUILD','LOCKED','SKILL VALUE'].forEach(t=>{const cell=document.createElement('span');cell.textContent=t;header.append(cell);});table.append(header);
  rows.forEach(([key,label])=>{
    const row=document.createElement('div');row.className='build-skill-row';
    const skill=document.createElement('strong');skill.textContent=label;
    const cur=document.createElement('span');cur.textContent=buildOriginalLevels[key];
    const build=document.createElement('b');build.textContent=target[key]??'—';
    const lock=document.createElement('span');lock.textContent=buildLocks[key]?'LOCKED':'—';
    const values=buildSkillConfig(key)?.value,from=values?.[buildOriginalLevels[key]],to=values?.[target[key]];
    const total=document.createElement('span');total.textContent=Number.isFinite(from)&&Number.isFinite(to)?(from===to?cfmtSkill(to):cfmtSkill(from)+' → '+cfmtSkill(to)):(p.skills[key].total??'—');
    row.append(skill,cur,build,lock,total);table.append(row);
  });
  section.append(table);
  const foot=document.createElement('p');foot.className='build-note';
  foot.textContent='Estimate for a full day of regeneration, using your current equipment bonuses and the official WarEra skill table. Damage counts misses (half damage), crits, armor and dodge, and assumes steak for food. A pill, ammo and country bonuses multiply damage but do not change the best build. Locked skills stay as they are. Skill value is the base value before equipment.';
  section.append(foot);moduleContent.append(section);
}
const form=document.querySelector('#player-search');
const toast=document.querySelector('#toast');
const moduleContent=document.querySelector('#module-content');

function showToast(message){
  toast.textContent=message;
  toast.classList.add('show');
  window.setTimeout(()=>toast.classList.remove('show'),5000);
}

let lastSearchResults=[];

function renderPlayers(results){
  lastSearchResults=results;
  moduleContent.replaceChildren();
  if(!results.length){
    const empty=document.createElement('div');
    empty.className='empty-state';
    const title=document.createElement('strong');
    title.textContent='No matching players found';
    const detail=document.createElement('span');
    detail.textContent='Check the spelling and try another username.';
    empty.append(title,detail);
    moduleContent.append(empty);
    return;
  }

  const list=document.createElement('div');
  list.className='player-results';
  results.forEach(player=>{
    const card=document.createElement('article');
    card.className='player-result';
    const identity=document.createElement('div');
    identity.className='player-identity';
    if(player.avatarUrl && /^https:\/\//i.test(player.avatarUrl)){
      const avatar=document.createElement('img');
      avatar.className='player-avatar';
      avatar.src=player.avatarUrl;
      avatar.alt='';
      avatar.loading='lazy';
      identity.append(avatar);
    }else{
      identity.append(avatarImg(null,'player-avatar'));
    }
    const nameWrap=document.createElement('div');
    const name=document.createElement('strong');
    name.textContent=player.username || 'Unknown player';
    const id=document.createElement('span');
    id.textContent='ID · '+player.id;
    nameWrap.append(name);
    identity.append(nameWrap);

    const stats=document.createElement('div');
    stats.className='player-result-stats';
    const level=document.createElement('span');
    level.textContent='LEVEL '+(player.level ?? '—');
    const rank=document.createElement('span');
    rank.textContent='MILITARY RANK '+(player.militaryRank ?? '—');
    stats.append(level,rank);
    const viewButton=document.createElement('button');
    viewButton.className='view-player-button';
    viewButton.type='button';
    viewButton.textContent='VIEW PROFILE';
    viewButton.addEventListener('click',()=>loadPlayerProfile(player.id));
    card.append(identity,stats,viewButton);
    list.append(card);
  });
  moduleContent.append(list);
}

const mainPlayerInput=document.querySelector('#username');
if(mainPlayerInput)attachPlayerAutocomplete(mainPlayerInput,player=>loadPlayerProfile(player.id));

form.addEventListener('submit',async e=>{
  e.preventDefault();
  const query=document.querySelector('#username').value.trim();
  if(!query)return;
  const button=document.querySelector('#search-btn');
  button.disabled=true;
  button.textContent='SEARCHING…';
  moduleContent.innerHTML='<div class="empty-state"><strong>Searching WarEra…</strong><span>Loading public player profiles.</span></div>';
  try{
    const response=await fetch('/api/player-search?q='+encodeURIComponent(query),{headers:{Accept:'application/json'}});
    const data=await response.json();
    if(!response.ok)throw new Error(data.error || 'Player lookup failed.');
    renderPlayers(Array.isArray(data.results)?data.results:[]);
  }catch(error){
    showToast(error.message || 'Player lookup failed.');
    moduleContent.innerHTML='<div class="empty-state"><strong>Could not load players</strong><span>Try again in a moment.</span></div>';
  }finally{
    button.disabled=false;
    button.innerHTML='SEARCH PLAYER <span>↗</span>';
  }
});

const initialRoute=window.location.pathname.split('/').filter(Boolean)[0]||'home';
if(initialRoute==='analyzer')window.history.replaceState({tab:'war'},'','/war#analyzer');
selectTab(modules[initialRoute]?initialRoute:'home',false);

async function loadPlayerProfile(userId){
  const view=++viewId;
  moduleContent.innerHTML='<div class="empty-state"><strong>Loading player profile…</strong><span>Fetching public profile and equipped items.</span></div>';
  try{
    const response=await fetch('/api/player-profile?id='+encodeURIComponent(userId),{headers:{Accept:'application/json'}});
    const data=await response.json();
    if(view!==viewId)return;
    if(!response.ok)throw new Error(data.error || 'Could not load player profile.');
    renderPlayerProfile(data.profile);
  }catch(error){
    if(view!==viewId)return;
    showToast(error.message || 'Could not load player profile.');
    renderPlayers(lastSearchResults);
  }
}

function renderPlayerProfile(profile){
  moduleContent.replaceChildren();
  const header=document.createElement('div');
  header.className='public-player-header';
  const identity=document.createElement('div');
  identity.className='public-player-identity';
  if(profile.avatarUrl && /^https:\/\//i.test(profile.avatarUrl)){
    const avatar=document.createElement('img');
    avatar.className='public-player-avatar';
    avatar.src=profile.avatarUrl;
    avatar.alt=profile.username ? profile.username+' avatar' : 'Player avatar';
    avatar.loading='lazy';
    avatar.referrerPolicy='no-referrer';
    identity.append(avatar);
  }else{
    identity.append(avatarImg(null,'public-player-avatar'));
  }
  const heading=document.createElement('div');
  heading.className='public-player-heading';
  const title=document.createElement('h2');
  title.textContent=profile.username || 'Player profile';
  const rank=document.createElement('div');
  rank.className='public-player-rank';
  const rankIcon=profile.militaryRank!=null&&window.WarEraAssets?.rankIcon(profile.militaryRank);
  if(rankIcon)rank.append(rankIcon);
  rank.append(document.createTextNode('MILITARY RANK '+(profile.militaryRank ?? '—')+' · LEVEL '+(profile.level ?? '—')));
  heading.append(title,rank);
  identity.append(heading);
  header.append(identity);
  const back=document.createElement('button');
  back.className='profile-back-button';
  back.type='button';
  back.textContent='← BACK';
  back.addEventListener('click',()=>cgo('/player'));
  header.append(back);
  moduleContent.append(header);

  const meta=document.createElement('div');
  meta.className='public-player-meta';
  const country=document.createElement('div');
  country.className='public-player-country';
  const flag=cflagNode(profile.countryCode);
  flag.classList.add('public-player-flag');
  country.append(flag);
  const countryName=document.createElement('strong');
  countryName.textContent=profile.countryName || 'Country unavailable';
  country.append(countryName);
  meta.append(country);
  const status=document.createElement('div');
  const active=profile.isActive===true;
  status.className='public-player-status '+(active?'is-active':profile.isActive===false?'is-inactive':'is-unknown');
  const dot=document.createElement('i');
  const statusText=document.createElement('strong');
  statusText.textContent=active?'ACTIVE RECENTLY':profile.isActive===false?'INACTIVE':'STATUS UNAVAILABLE';
  status.append(dot,statusText);
  const statusNote=document.createElement('small');
  statusNote.textContent='WarEra activity flag · not a real-time presence indicator';
  status.append(statusNote);
  meta.append(status);
  moduleContent.append(meta);
  const equippedItems=(Array.isArray(profile.equipment)?profile.equipment:[]).filter(item=>item&&item.code);
  if(equippedItems.length&&window.WarEraAssets){
    const gearSection=document.createElement('section');gearSection.className='public-player-gear';
    const gearTitle=document.createElement('h3');gearTitle.textContent='EQUIPPED GEAR';
    const gearRow=document.createElement('div');gearRow.className='public-player-gear-row';
    equippedItems.forEach(item=>{
      const icon=window.WarEraAssets.itemIcon(item.code,{size:'lg',rarity:item.rarity,alt:''});
      if(!icon)return;
      const cell=document.createElement('div');cell.className='public-player-gear-item';
      const name=document.createElement('span');name.textContent=String(item.slot||window.WarEraAssets.label(item.code)).toUpperCase();
      const tier=document.createElement('small');tier.textContent=window.WarEraAssets.rarityOf(item.code,item.rarity)||'';
      cell.append(icon,name,tier);gearRow.append(cell);
    });
    if(gearRow.childElementCount){gearSection.append(gearTitle,gearRow);moduleContent.append(gearSection);}
  }

  const damage=profile.damageHistory||{};
  const weekly=damage.weekly;
  const monthly=damage.monthly;
  const values=[weekly,monthly].filter(v=>typeof v==='number'&&Number.isFinite(v));
  const scale=Math.max(...values,1);
  const charts=document.createElement('section');
  charts.className='public-player-damage-section';
  const chartTitle=document.createElement('h3');
  chartTitle.textContent='PLAYER DAMAGE';
  const chartIntro=document.createElement('p');
  chartIntro.className='combat-intro';
  chartIntro.textContent='Damage earned during each period, based on WarEra daily damage ranking history.';
  charts.append(chartTitle,chartIntro);
  const chartGrid=document.createElement('div');
  chartGrid.className='public-player-damage-grid';
  [['LAST 7 DAYS',weekly],['LAST 30 DAYS',monthly]].forEach(([label,value])=>{
    const card=document.createElement('article');
    card.className='public-player-damage-card';
    const ring=document.createElement('div');
    ring.className='public-player-damage-ring';
    const progress=typeof value==='number'&&Number.isFinite(value)?Math.max(0,Math.min(100,value/scale*100)):0;
    ring.style.setProperty('--damage-progress',progress+'%');
    const center=document.createElement('div');
    center.className='public-player-damage-center';
    const amount=document.createElement('strong');
    amount.textContent=value===null||value===undefined?'—':Number(value).toLocaleString(undefined,{maximumFractionDigits:0});
    const caption=document.createElement('span');
    caption.textContent='DAMAGE';
    center.append(amount,caption);
    ring.append(center);
    const period=document.createElement('h4');
    period.textContent=label;
    const foot=document.createElement('small');
    foot.textContent=value===null||value===undefined?'History unavailable':'Relative scale: '+Math.round(progress)+'%';
    card.append(ring,period,foot);
    chartGrid.append(card);
  });
  charts.append(chartGrid);
  if(values.length){
    const note=document.createElement('p');
    note.className='public-player-chart-note';
    note.textContent='The circles use a shared scale so the two periods can be compared visually.';
    charts.append(note);
  }
  moduleContent.append(charts);
}
