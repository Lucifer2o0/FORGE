// Suggestions under a search field. Shared by index.html and the Gear pages.
// source(query) returns the suggestions, or a promise of them:
//   {label, meta, icons:[node], ...anything that pick(item) needs}
// With `empty`, the list opens at once with "Searching…" and shows `empty` when nothing matches.

// The last player loaded in a tool and each player's own WarEra API token, kept in this browser only
// (localStorage). The server passes a token on to WarEra and never stores it.
function savedPlayer(){
  try{return {id:localStorage.getItem('sheikhdom.playerId')||'',username:localStorage.getItem('sheikhdom.player')||''};}
  catch{return {id:'',username:''};}   // private mode
}
function savePlayer({id,username}){
  if(!id||!username)return;
  try{localStorage.setItem('sheikhdom.playerId',id);localStorage.setItem('sheikhdom.player',username);}catch{/* private mode */}
}
function savedToken(id){try{return id&&localStorage.getItem('sheikhdom.wtoken.'+id)||'';}catch{return '';}}
// An empty token forgets the saved one.
function saveToken(id,token){
  if(!id)return;
  try{if(token)localStorage.setItem('sheikhdom.wtoken.'+id,token);else localStorage.removeItem('sheikhdom.wtoken.'+id);}catch{/* private mode: used once */}
}

const suggestionCache=new Map();
// The same address asked again within a minute reuses the first reply.
function getSuggestionData(url){
  const kept=suggestionCache.get(url);
  if(kept&&Date.now()-kept.at<60000)return kept.promise;
  const promise=fetch(url,{headers:{Accept:'application/json'}}).then(async response=>{
    const data=await response.json();
    if(!response.ok)throw new Error(data.error||'Suggestions are unavailable.');
    return data;
  });
  suggestionCache.set(url,{at:Date.now(),promise});
  promise.catch(()=>suggestionCache.delete(url));
  return promise;
}

function suggestionImage(url,fallback){
  const img=document.createElement('img');img.alt='';img.referrerPolicy='no-referrer';
  img.onerror=()=>{img.onerror=null;img.src=fallback;};
  img.src=/^https:\/\//i.test(url||'')?url:fallback;
  return img;
}

async function suggestPlayers(query){
  const data=await getSuggestionData('/api/player-search?q='+encodeURIComponent(query));
  return (data.results||[]).filter(player=>player.username).map(player=>({
    id:player.id,label:player.username,meta:'Level '+(player.level??'—'),
    icons:[suggestionImage(player.avatarUrl,'/img/avatar-default.svg')]
  }));
}

// Names that start with the typed text come first.
function matchByName(items,query,name=item=>item.label){
  const text=query.trim().toLowerCase(),rank=item=>String(name(item)||'').toLowerCase().indexOf(text);
  return items.filter(item=>rank(item)>=0).sort((a,b)=>(rank(a)>0)-(rank(b)>0));
}

let autocompleteCount=0;
function attachAutocomplete(input,{source,pick,minLength=2,delay=220,empty=''}){
  const wrap=document.createElement('div'),menu=document.createElement('div');
  wrap.className='ac';input.before(wrap);wrap.append(input,menu);
  menu.className='ac-menu';menu.id='ac-menu-'+(++autocompleteCount);menu.hidden=true;menu.setAttribute('role','listbox');menu.setAttribute('aria-label','Suggestions');
  input.autocomplete='off';input.spellcheck=false;
  input.setAttribute('role','combobox');input.setAttribute('aria-autocomplete','list');input.setAttribute('aria-controls',menu.id);input.setAttribute('aria-expanded','false');
  let timer=null,run=0,active=-1,items=[];

  function close(){
    clearTimeout(timer);run++;active=-1;items=[];
    menu.hidden=true;menu.replaceChildren();
    input.setAttribute('aria-expanded','false');input.removeAttribute('aria-activedescendant');
  }
  function choose(item){input.value=item.label;close();pick(item);}
  function mark(index){
    active=index;
    [...menu.children].forEach((option,i)=>option.setAttribute('aria-selected',String(i===index)));
    if(index<0){input.removeAttribute('aria-activedescendant');return;}
    input.setAttribute('aria-activedescendant',menu.children[index].id);
    menu.children[index].scrollIntoView({block:'nearest'});
  }
  function makeName(label,query){
    const name=document.createElement('span'),at=label.toLowerCase().indexOf(query.toLowerCase());name.className='ac-name';
    if(at<0){name.textContent=label;return name;}
    const hit=document.createElement('b');hit.textContent=label.slice(at,at+query.length);
    name.append(label.slice(0,at),hit,label.slice(at+query.length));
    return name;
  }
  function say(text){
    const note=document.createElement('div');note.className='ac-note';note.textContent=text;
    items=[];active=-1;menu.replaceChildren(note);menu.hidden=false;input.setAttribute('aria-expanded','true');
  }
  function show(found,query){
    items=found.slice(0,8);
    if(!items.length){if(empty)say(empty);else close();return;}
    menu.replaceChildren(...items.map((item,index)=>{
      const option=document.createElement('div'),icons=document.createElement('span'),meta=document.createElement('small');
      option.className='ac-option';option.id=menu.id+'-'+index;option.setAttribute('role','option');option.setAttribute('aria-selected','false');
      icons.className='ac-icons';icons.append(...(item.icons||[]));meta.textContent=item.meta||'';
      option.append(icons,makeName(item.label,query),meta);
      option.addEventListener('mousedown',event=>event.preventDefault());
      option.addEventListener('click',()=>choose(item));
      return option;
    }));
    const opening=menu.hidden;
    active=-1;menu.hidden=false;input.setAttribute('aria-expanded','true');
    if(opening)menu.scrollIntoView({block:'nearest'});
  }
  function update(wait){
    clearTimeout(timer);
    const query=input.value.trim(),current=++run;
    if(query.length<minLength){close();return;}
    if(empty&&!items.length)say('Searching…');
    timer=setTimeout(async()=>{
      try{
        const found=await source(query);
        if(current===run&&document.activeElement===input)show(found,query);
      }catch{if(current===run)close();}
    },wait);
  }
  input.addEventListener('input',()=>update(delay));
  input.addEventListener('keydown',event=>{
    if(event.key==='ArrowDown'&&menu.hidden){event.preventDefault();update(0);return;}
    if(menu.hidden||!items.length)return;
    if(event.key==='ArrowDown'){event.preventDefault();mark((active+1)%items.length);}
    else if(event.key==='ArrowUp'){event.preventDefault();mark(active<=0?items.length-1:active-1);}
    // Escape closes only the list, not the panel that holds the field.
    else if(event.key==='Escape'){event.preventDefault();event.stopPropagation();close();}
    else if(event.key==='Enter'&&active>=0){event.preventDefault();choose(items[active]);}
  });
  input.addEventListener('blur',close);
  input.form?.addEventListener('submit',close);
  return menu;
}
