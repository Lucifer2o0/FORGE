const modules={combat:{title:'Combat',sub:'Optimizer',desc:'Compare combat setups and understand your damage potential.',kicker:'COMBAT WORKSPACE',module:'Build overview',symbol:'⚔',empty:'Choose a player to begin',detail:'Player data and combat tools will appear here.'},eco:{title:'Eco',sub:'Overview',desc:'Explore the economic side of your WarEra profile.',kicker:'ECONOMY WORKSPACE',module:'Economic overview',symbol:'◈',empty:'Economic tools are being prepared',detail:'Market, production and economy data will appear here.'},player:{title:'Player',sub:'Profile',desc:'Find a public player profile and inspect available stats.',kicker:'PLAYER WORKSPACE',module:'Player profile',symbol:'◎',empty:'Search for a player to load their profile',detail:'Public profile data will appear here.'},wallet:{title:'Wallet',sub:'Overview',desc:'Review wallet information and available assets.',kicker:'WALLET WORKSPACE',module:'Wallet overview',symbol:'▤',empty:'Connect or search for a player',detail:'Available wallet data will appear here when the API flow is verified.'},war:{title:'War',sub:'Analysis',desc:'Review war-related information and battle context.',kicker:'WAR WORKSPACE',module:'War overview',symbol:'✳',empty:'War analysis is being prepared',detail:'War and battle data will appear here.'},analyzer:{title:'Analyzer',sub:'Tools',desc:'Bring player and game information together for analysis.',kicker:'ANALYSIS WORKSPACE',module:'Analysis overview',symbol:'⌁',empty:'Choose a player to analyze',detail:'Analysis tools will appear here.'}};
const navItems=[...document.querySelectorAll('.nav-item')];
function selectTab(key){const m=modules[key];if(!m)return;navItems.forEach(b=>b.classList.toggle('active',b.dataset.tab===key));document.querySelector('#section-name').textContent=m.title.toUpperCase();document.querySelector('#page-title').innerHTML=m.title+' <span>'+m.sub+'</span>';document.querySelector('#page-desc').textContent=m.desc;document.querySelector('#module-kicker').textContent=m.kicker;document.querySelector('#module-title').textContent=m.module;document.querySelector('#module-symbol').textContent=m.symbol;document.querySelector('#module-content').innerHTML='<div class="empty-state"><div class="empty-icon">'+m.symbol+'</div><strong>'+m.empty+'</strong><span>'+m.detail+'</span></div>';}
navItems.forEach(b=>b.addEventListener('click',()=>selectTab(b.dataset.tab)));

const form=document.querySelector('#player-search');
const toast=document.querySelector('#toast');
const moduleContent=document.querySelector('#module-content');

function showToast(message){
  toast.textContent=message;
  toast.classList.add('show');
  window.setTimeout(()=>toast.classList.remove('show'),5000);
}

function renderPlayers(results){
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
      const fallback=document.createElement('div');
      fallback.className='player-avatar avatar-fallback';
      fallback.textContent=(player.username || '?').slice(0,1).toUpperCase();
      identity.append(fallback);
    }
    const nameWrap=document.createElement('div');
    const name=document.createElement('strong');
    name.textContent=player.username || 'Unknown player';
    const id=document.createElement('span');
    id.textContent='ID · '+player.id;
    nameWrap.append(name,id);
    identity.append(nameWrap);

    const stats=document.createElement('div');
    stats.className='player-result-stats';
    const level=document.createElement('span');
    level.textContent='LEVEL '+(player.level ?? '—');
    const rank=document.createElement('span');
    rank.textContent='MILITARY RANK '+(player.militaryRank ?? '—');
    stats.append(level,rank);
    card.append(identity,stats);
    list.append(card);
  });
  moduleContent.append(list);
}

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

async function loadGameAssets(){
  try{
    const response=await fetch('/api/game-assets',{headers:{Accept:'application/json'}});
    if(!response.ok)return;
    const data=await response.json();
    (Array.isArray(data.assets)?data.assets:[]).forEach(asset=>{
      if(!asset.src || !/^https?:\/\//i.test(asset.src) && !asset.src.startsWith('/'))return;
      const slot=document.querySelector('[data-asset-code="'+CSS.escape(asset.code)+'"]');
      if(!slot)return;
      const placeholder=slot.querySelector('.asset-placeholder');
      if(!placeholder)return;
      const image=document.createElement('img');
      image.className='game-asset-image';
      image.src=asset.src;
      image.alt=asset.label;
      image.loading='lazy';
      image.referrerPolicy='no-referrer';
      image.addEventListener('error',()=>image.replaceWith(placeholder.cloneNode(true)),{once:true});
      placeholder.replaceWith(image);
    });
  }catch(error){
    console.warn('FORGE game assets could not be loaded:',error?.message ?? error);
  }
}
loadGameAssets();
