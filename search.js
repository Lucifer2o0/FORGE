// The search in the header: players, countries and alliances in one field, each kind under its own title.
// Shared by index.html and the Gear pages. Uses getSuggestionData and suggestionImage (autocomplete.js).
(root=>{
  const SHOWN=3;   // of each kind, until its "Show all" is pressed
  const PLAYER_MIN=2;   // letters the player search needs

  // Compares names without capitals, accents and the spellings of the same Arabic letter.
  const plain=text=>String(text||'').normalize('NFD').replace(/[\u0300-\u036f\u064b-\u0655\u0640\u200e\u200f]/g,'').toLowerCase()
    .replace(/[أإآٱ]/g,'ا').replace(/ة/g,'ه').replace(/ى/g,'ي').replace(/\s+/g,' ').trim();
  // 0 is the whole name, then its short form (UK), then a name or a word that starts with the text, then any other match.
  function matchRank(names,query){
    const text=plain(query);let best=Infinity;
    for(const name of names.map(plain)){
      const at=name.indexOf(text);
      if(!text||at<0)continue;
      best=Math.min(best,name===text?0:at===0?1:/[\s-]/.test(name[at-1])||name.slice(0,at)==='ال'?2:3);
    }
    const short=names.some(name=>{const words=plain(name).split(/[\s-]+/);return words.length>1&&words.map(word=>word[0]).join('')===text;});
    return short?Math.min(best,.5):best;
  }
  // `names(item)` are all the names an item answers to.
  function findByName(items,query,names){
    return items.map(item=>({item,rank:matchRank(names(item),query)})).filter(found=>found.rank<Infinity)
      .sort((a,b)=>a.rank-b.rank).map(found=>found.item);
  }
  root.findByName=findByName;
  const opener=root.document?.querySelector('.site-search-open');
  if(!opener)return;

  const el=(tag,className,text)=>{const node=document.createElement(tag);if(className)node.className=className;if(text)node.textContent=text;return node;};
  const arabicName=name=>root.FORGE_AR?.[name]||'';
  const LRM='\u200E';   // i18n.js leaves a text with this mark alone, so a player called "War" keeps the name

  function flag(code){
    const fallback=()=>el('span','ss-flag ss-flag-text',(code||'?').toUpperCase());
    if(!/^[a-z]{2}$/i.test(code||''))return fallback();
    const img=el('img','ss-flag');img.alt='';img.src='https://flagcdn.com/w80/'+code.toLowerCase()+'.png';
    img.onerror=()=>img.replaceWith(fallback());
    return img;
  }
  const count=(value,one,many)=>value===null||value===undefined?'':Number(value).toLocaleString('en')+' '+(value===1?one:many);

  const KINDS=[
    {title:'Players',minLength:PLAYER_MIN,
      load:query=>getSuggestionData('/api/player-search?q='+encodeURIComponent(query)).then(data=>findByName(data.results||[],query,player=>[player.username])),
      row:player=>({label:player.username,name:LRM+player.username,path:'/player?id='+player.id,picture:suggestionImage(player.avatarUrl,'/img/avatar-default.svg'),
        under:root.WarEraAssets?.playerRank(player.level,player.militaryRank,{mini:true})})},
    {title:'Countries',minLength:1,
      load:query=>getSuggestionData('/api/community-country?view=list').then(data=>findByName(data.items||[],query,country=>[country.name,arabicName(country.name),country.code])),
      row:country=>({label:country.name,name:root.t(country.name),path:'/country?id='+country.id,picture:flag(country.code),meta:count(country.population,'citizen','citizens')})},
    {title:'Alliances',minLength:1,
      load:query=>getSuggestionData('/api/community-alliances?limit=100').then(data=>findByName(data.items||[],query,alliance=>[alliance.name])),
      row:alliance=>({label:alliance.name,name:LRM+alliance.name,path:'/alliances?id='+alliance.id,picture:suggestionImage(alliance.image,'/img/logo-32.png'),meta:count(alliance.countries,'country','countries')})}
  ];

  const box=el('dialog','site-search'),inner=el('div','ss-in'),bar=el('div','ss-bar'),input=el('input','ss-input'),shut=el('button','ss-close','✕'),list=el('div','ss-list');
  box.setAttribute('aria-label','Search');
  input.type='text';input.inputMode='search';input.enterKeyHint='search';input.maxLength=40;input.autocomplete='off';input.spellcheck=false;input.autofocus=true;input.setAttribute('autocapitalize','none');
  input.placeholder='Player, country or alliance';input.setAttribute('aria-label','Player, country or alliance');
  input.setAttribute('role','combobox');input.setAttribute('aria-autocomplete','list');input.setAttribute('aria-expanded','false');input.setAttribute('aria-controls','ss-list');
  shut.type='button';shut.setAttribute('aria-label','Close');
  list.id='ss-list';list.setAttribute('role','listbox');list.setAttribute('aria-label','Suggestions');
  const glass=el('span','ni ni-search');glass.setAttribute('aria-hidden','true');
  bar.append(glass,input,shut);inner.append(bar,list);box.append(inner);document.body.append(box);

  let timer=0,run=0,active=-1,options=[],enterWaits=false;
  let groups=KINDS.map(()=>null);   // null: not asked, else {state:'loading'|'ready'|'failed', items}

  function go(option){
    box.close();
    // Inside the main site the page changes without a reload.
    if(typeof root.cgo==='function')root.cgo(option.path);else location.href=option.path;
    root.scrollTo({top:0,behavior:'instant'});
  }
  function mark(index){
    active=index;
    options.forEach((option,i)=>option.node.setAttribute('aria-selected',String(i===index)));
    if(index<0){input.removeAttribute('aria-activedescendant');return;}
    input.setAttribute('aria-activedescendant',options[index].node.id);
    options[index].node.scrollIntoView({block:'nearest'});
  }
  function makeName(name,query){
    const node=el('bdi','ss-name'),mark=name.startsWith(LRM)?LRM:'',text=name.slice(mark.length),at=text.toLowerCase().indexOf(query.toLowerCase());
    if(at<0){node.textContent=name;return node;}
    const end=at+query.length;
    if(at)node.append(mark+text.slice(0,at));
    node.append(el('b','',mark+text.slice(at,end)));
    if(end<text.length)node.append(mark+text.slice(end));
    return node;
  }
  function makeOption(row,query,index){
    const node=el('a','ss-option'),picture=el('span','ss-picture'),words=el('span','ss-words');
    node.href=row.path;node.id='ss-option-'+index;node.tabIndex=-1;node.setAttribute('role','option');node.setAttribute('aria-selected','false');
    picture.append(row.picture);words.append(makeName(row.name,query));
    if(row.under)words.append(row.under);
    node.append(picture,words);
    if(row.meta)node.append(el('small','',row.meta));
    node.addEventListener('click',event=>{if(event.ctrlKey||event.metaKey||event.shiftKey)return;event.preventDefault();go(row);});
    return node;
  }
  const note=text=>el('p','ss-note',text);

  function draw(query){
    const kept=options[active]?.path;
    options=[];list.replaceChildren();
    if(!query){input.setAttribute('aria-expanded','false');mark(-1);return;}
    KINDS.forEach((kind,i)=>{
      const group=groups[i];
      if(!group||group.state==='ready'&&!group.items.length)return;
      const section=el('div','ss-group'),title=el('h3','',kind.title);
      title.id='ss-title-'+i;section.setAttribute('role','group');section.setAttribute('aria-labelledby',title.id);
      section.append(title);
      if(group.state==='loading')section.append(note('Searching…'));
      else if(group.state==='failed')section.append(note('Suggestions are unavailable.'));
      else {
      const shown=group.all?group.items:group.items.slice(0,SHOWN);
      shown.forEach(item=>{
        const row=kind.row(item),node=makeOption(row,query,options.length);
        options.push({...row,node});section.append(node);
      });
      if(shown.length<group.items.length){
        const more=el('button','ss-more','Show all '+group.items.length);more.type='button';
        more.addEventListener('click',()=>{group.all=true;draw(query);input.focus();});
        section.append(more);
      }}
      list.append(section);
    });
    if(!list.childElementCount)list.append(note(query.length<PLAYER_MIN?'Type one more letter to search players.':'Nothing matches this search.'));
    input.setAttribute('aria-expanded',String(options.length>0));
    mark(kept?options.findIndex(option=>option.path===kept):-1);
    if(enterWaits&&!groups.some(group=>group?.state==='loading')){enterWaits=false;openBest();}
  }
  // Enter with nothing marked opens the name that was typed in full, or else the first suggestion.
  function openBest(){
    const text=plain(input.value),best=options.find(option=>plain(option.label)===text||plain(option.name)===text)||options[0];
    if(best)go(best);
  }
  function update(){
    clearTimeout(timer);enterWaits=false;
    const query=input.value.trim(),current=++run;
    active=-1;
    groups=KINDS.map(kind=>query.length>=kind.minLength?{state:'loading',items:[]}:null);
    const ask=i=>KINDS[i].load(query).then(items=>({state:'ready',items}),()=>({state:'failed',items:[]})).then(group=>{
      if(current!==run)return;
      groups[i]=group;draw(query);
    });
    draw(query);
    if(!query)return;
    KINDS.forEach((kind,i)=>{if(groups[i]&&kind.minLength<PLAYER_MIN)ask(i);});   // lists that are here already
    if(groups[0])timer=setTimeout(()=>ask(0),220);
  }

  input.addEventListener('input',update);
  input.addEventListener('keydown',event=>{
    if(event.isComposing)return;
    if(event.key==='Enter'){
      event.preventDefault();
      if(active>=0)go(options[active]);
      else if(groups.some(group=>group?.state==='loading'))enterWaits=true;
      else openBest();
    }else if(options.length&&(event.key==='ArrowDown'||event.key==='ArrowUp')){
      event.preventDefault();
      const step=event.key==='ArrowDown'?1:-1;
      mark(active<0?(step>0?0:options.length-1):(active+step+options.length)%options.length);
    }
  });
  opener.addEventListener('click',()=>{
    box.showModal();input.select();
    // Both lists are ready before the first letter.
    KINDS.forEach(kind=>{if(kind.minLength<PLAYER_MIN)kind.load('').catch(()=>{});});
  });
  // The keyboard of a phone covers the page, so the list ends above it.
  const view=root.visualViewport,fit=()=>inner.style.setProperty('--ss-room',view.height+'px');
  if(view){view.addEventListener('resize',fit);fit();}
  shut.addEventListener('click',()=>box.close());
  box.addEventListener('click',event=>{if(event.target===box)box.close();});
  box.addEventListener('close',()=>{clearTimeout(timer);run++;input.value='';groups=KINDS.map(()=>null);draw('');});
})(globalThis);
