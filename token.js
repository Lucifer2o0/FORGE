// The "Add your API token" box, the same in every tool that can use a token: a folded part with the field,
// show/hide, CHECK and "Profile Linked". Shared by index.html and the Gear pages, after autocomplete.js.
const TOKEN_ICONS={
  eyeOpen:'<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
  eyeClosed:'<path d="M2.5 9.5c2 3.200 5.4 5.5 9.5 5.5s7.5-2.3 9.5-5.5"/><path d="m4.8 12.6-2 2.6M9.3 14.7l-.8 3.2M14.7 14.7l.8 3.2M19.2 12.6l2 2.6"/>',
  key:'<circle cx="8" cy="15.5" r="4.5"/><path d="M11.5 12.5 20 4M16 8l3 3"/>',
  check:'<path d="m5 12.5 4.5 4.5L19 7.5"/>'
};
// What the server says about a token that gave no workers.
const TOKEN_PROBLEMS={
  rejected:'The game refused this token. Check it and try again.',
  'other-player':'This token belongs to another player.',
  unavailable:'The game did not answer with your token. Try again in a moment.'
};

// player() gives the player on the page as {id, username}; either can still be empty.
// onLinked(owner) runs when CHECK accepts the token; the owner is null for a player with no workers.
// onInput() runs when the token is typed or cleared.
function tokenBox({title,player,onLinked=()=>{},onInput=()=>{}}){
  const make=(tag,cls,...content)=>{const n=document.createElement(tag);if(cls)n.className=cls;n.append(...content);return n;};
  const icon=name=>{const n=make('span','co-icon');n.setAttribute('aria-hidden','true');n.innerHTML='<svg viewBox="0 0 24 24">'+TOKEN_ICONS[name]+'</svg>';return n;};
  const button=(cls,text,onClick)=>{const n=make('button',cls,text);n.type='button';n.addEventListener('click',onClick);return n;};
  const label=make('label','',icon('key'),'WARERA API TOKEN'),input=make('input'),state=make('p','co-token-state');
  label.htmlFor=input.id='co-token';state.setAttribute('role','status');
  input.type='password';input.autocomplete='off';input.spellcheck=false;input.placeholder='wae_…';
  const eye=button('co-eye','',()=>{input.type=input.type==='password'?'text':'password';paintEye();}),check=button('co-check','CHECK',checkToken);
  function paintEye(){const shown=input.type==='text';eye.replaceChildren(icon(shown?'eyeOpen':'eyeClosed'));eye.setAttribute('aria-label',shown?'Hide token':'Show token');eye.title=shown?'Hide token':'Show token';}
  paintEye();
  const node=make('details','co-token',make('summary','',make('span','',title),make('i','co-chevron')),make('div','co-token-body',
    label,make('div','co-token-row',make('div','co-token-field',input,eye),check),state,
    make('p','co-token-note','Copy it from the game. It is saved in this browser only, never on our server. Clear the field to forget it.')));

  let linked=false,checks=0,filled='';   // filled: the saved token put in the field, not typed
  // Every new state also drops a check that is still running.
  const setState=(kind,text,isLinked=false)=>{linked=isLinked;checks++;check.disabled=false;state.className='co-token-state'+(kind?' is-'+kind:'');state.replaceChildren(...(kind==='ok'?[icon('check')]:[]),text);};
  const accept=()=>setState('ok','Profile Linked',true);
  input.addEventListener('input',()=>{
    const {id}=player();
    if(!input.value.trim()&&id){saveToken(id,'');filled='';}
    setState('','');onInput();
  });
  // Enter in the token field checks the token instead of sending the form around it.
  input.addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();checkToken();}});

  async function checkToken(){
    const token=input.value.trim();
    if(!token){setState('bad','Paste your API token first.');input.focus();return;}
    setState('','Checking…');check.disabled=true;
    const run=checks;
    try{
      const response=await fetch('/api/player-profile?view=token&t=1',{headers:{Accept:'application/json','x-warera-token':token}});
      const data=await response.json();if(run!==checks||!node.isConnected)return;
      if(!response.ok)throw new Error(data.error);
      const typed=player().username||'',owner=data.owner;
      if(data.state!=='ok')setState('bad',data.state==='rejected'?'The game refused this token. Copy it again from the game.':'The game did not answer. Try again in a moment.');
      else if(owner&&typed&&!owner.username.toLowerCase().startsWith(typed.toLowerCase()))setState('bad','This token belongs to '+owner.username+', not '+typed+'.');
      else{
        if(owner){savePlayer(owner);saveToken(owner.id,token);filled=input.value;}
        accept();onLinked(owner);
      }
    }catch(error){if(run===checks)setState('bad',error.message||'The token could not be checked. Try again in a moment.');}
  }
  return {
    node,input,accept,
    get token(){return input.value.trim();},
    get linked(){return linked;},
    get typed(){return input.value===filled?'':input.value.trim();},   // not saved yet
    reject(text){setState('bad',text);node.open=true;},                 // must not stay hidden in the closed part
    draft(token,isLinked){input.value=token;if(isLinked)accept();else setState('','');},
    // Puts in the token saved for this player. A typed one stays, unless the page moved to another player.
    fill(id,replace=false){
      if(!replace&&input.value!==filled)return;
      input.value=filled=savedToken(id);if(filled)accept();else setState('','');
    }
  };
}
