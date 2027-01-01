// The private /admin page. Written in English like the rest of the site; its Arabic is in admin-ar.js.
(()=>{
  const API='/api/sheikhdom-stats?view=admin',$=id=>document.getElementById(id);
  const make=(tag,cls,...content)=>{const node=document.createElement(tag);if(cls)node.className=cls;node.append(...content);return node;};
  const number=value=>Number(value).toLocaleString('en-US'),arabic=document.documentElement.lang==='ar',locale=arabic?'ar-EG-u-nu-latn':'en-GB',seconds=speed=>speed?(speed.ms/1000).toFixed(1)+(arabic?' ث':' s'):'—';
  const asIs=text=>'\u200E'+text;   // i18n.js leaves a text with this mark alone, so a player called "War" keeps the name
  const PAGES={home:'Home',gear:'Gear Planner',market:'Market',build:'Stats Optimizer','company-optimizer':'Company Optimizer',player:'Player page',war:'War',tracker:'Damage Tracker',craft:'Craft Profit','military-units':'Military Units',alliances:'Alliances',country:'Country page'};
  const SOURCES={direct:'Direct or unknown',other:'Other sites',google:'Google',discord:'Discord',facebook:'Facebook',instagram:'Instagram',reddit:'Reddit',x:'X',youtube:'YouTube',tiktok:'TikTok',telegram:'Telegram',warera:'WarEra sites'};
  const DEVICES={phone:'Phone',computer:'Computer'};
  const regions=new Intl.DisplayNames([locale],{type:'region'}),country=code=>code==='??'?'Unknown country':regions.of(code);
  const dayName=day=>new Date(day+'T12:00:00Z').toLocaleDateString(locale,{day:'numeric',month:'short',timeZone:'UTC'});
  let days=7,run=0;

  function showLogin(text=''){$('login').hidden=false;$('board').hidden=$('logout').hidden=true;$('state').textContent=text;$('key').focus();}
  async function load(){   // the session is in a cookie that no script can read
    const mine=++run;$('state').textContent='Loading…';
    for(const button of $('periods').children)button.setAttribute('aria-pressed',String(Number(button.dataset.days)===days));
    try{
      const response=await fetch(API+'&days='+days);
      if(mine!==run)return;
      if(response.status===401){showLogin();return;}
      if(response.status===429)throw new Error('Too many requests. Try again in a minute.');
      if(!response.ok)throw new Error('The stats did not load. Try again later.');
      const data=await response.json();if(mine!==run)return;
      $('login').hidden=true;$('logout').hidden=false;$('board').hidden=!data.connected;
      $('state').textContent=data.connected?'':'Storage is not connected. Connect Upstash Redis to the project on Vercel, then redeploy.';
      if(data.connected)draw(data);
    }catch(error){
      if(mine!==run)return;
      const text=error instanceof TypeError?'No connection to the site.':error.message;
      if($('board').hidden)showLogin(text);else $('state').textContent=text;
    }
  }

  function draw({days:rows,totals,pages,countries,sources,devices,players,errors}){
    const tile=(name,value,hint,cls='')=>make('div','tile '+cls,make('span','',name),make('b','',value),make('small','',hint));
    const grade=!totals.speed?'No measurements yet':totals.speed.ms<=2500?'Fast':totals.speed.ms<=4000?'Could be faster':'Slow';
    $('tiles').replaceChildren(
      tile('Visitors',number(totals.visitors),'in this period'),
      tile('Pages opened',number(totals.views),totals.visitors?(totals.views/totals.visitors).toFixed(1)+' per visitor':'—'),
      tile('Load time',seconds(totals.speed),grade+(totals.speed?' · 3 in 4 visits load faster than this':'')),
      tile('Errors',number(totals.errors),totals.errors?'Details below':'No errors',totals.errors?'is-bad':''));
    $('chart-card').hidden=rows.length<2;drawChart(rows);
    $('errors').replaceChildren(...(errors.length?errors.map(error=>make('article','error',
      make('div','error-head',make('b','',number(error.count)+'×'),make('code','',asIs(error.message))),
      make('p','',[PAGES[error.page],country(error.country),DEVICES[error.device],error.browser].map(t).join(' · ')),
      make('p','',t('Last time')+': '+new Date(error.at).toLocaleString(locale,{dateStyle:'medium',timeStyle:'short',timeZone:'Africa/Cairo'})),
      ...(error.where?[make('code','where',asIs(error.where))]:[]))):[make('p','empty','No errors in this period.')]));
    $('players').replaceChildren(players.total?make('ol','players',...players.top.map(player=>{
      const link=make('a','',make('bdi','',asIs(player.name)));link.href='/player?id='+player.id;
      return make('li','',link,make('b','',number(player.count)+'×'),make('small','',player.pages.map(page=>t(PAGES[page.name])+' '+number(page.count)).join(' · ')));
    })):make('p','empty','No player searches in this period.'));
    $('players-total').textContent=players.total>players.top.length?'Top '+players.top.length+' of '+number(players.total):'';
    bars('pages',pages,name=>PAGES[name],page=>page.speed?seconds(page.speed):'');
    bars('countries',countries,country);bars('sources',sources,name=>SOURCES[name]);bars('devices',devices,name=>DEVICES[name]);
  }
  function bars(id,rows,label,extra){
    const total=rows.reduce((sum,row)=>sum+row.count,0),list=make('ul','bars',...rows.slice(0,12).map(row=>{
      const line=make('i');line.style.width=100*row.count/rows[0].count+'%';
      return make('li','',make('span','',label(row.name)),make('span','num',...(extra?.(row)?[make('small','',extra(row)+' · ')]:[]),make('b','',number(row.count)),make('small','',' '+Math.round(100*row.count/total)+'%')),line);
    }));
    $(id).replaceChildren(rows.length?list:make('p','empty','No data yet.'));
  }
  function drawChart(rows){
    const max=Math.max(1,...rows.map(row=>row.visitors)),step=Math.ceil(rows.length/(innerWidth<760?4:7));
    $('chart').replaceChildren(make('div','plot',...rows.map((row,index)=>{
      const bar=make('i'),text=[dayName(row.day),t('Visitors')+' '+number(row.visitors),t('Pages')+' '+number(row.views),t('Errors')+' '+number(row.errors)].join(' · ');
      bar.style.height=100*row.visitors/max+'%';
      const edge=index<rows.length/4?' at-start':index>=rows.length*3/4?' at-end':'';
      const column=make('div','column'+edge,bar,make('span','tip',text));column.tabIndex=0;column.setAttribute('role','img');column.setAttribute('aria-label',text);
      if((rows.length-1-index)%step===0)column.append(make('small','day',dayName(row.day)));
      return column;
    })),make('p','max',t('Busiest day')+': '+number(Math.max(...rows.map(row=>row.visitors)))));
  }

  $('login').addEventListener('submit',async event=>{
    event.preventDefault();$('state').textContent='Signing in…';
    try{
      const {status}=await fetch(API,{method:'POST',headers:{'Content-Type':'text/plain'},body:$('key').value.trim()});
      if(status===204){$('key').value='';load();return;}
      $('state').textContent=status===401?'Wrong password.':status===429?'Too many wrong passwords. Try again in 15 minutes.':'Signing in does not work right now. Try again later.';
    }catch{$('state').textContent='No connection to the site.';}
  });
  $('logout').addEventListener('click',async()=>{
    run++;
    try{const response=await fetch(API,{method:'DELETE'});if(!response.ok)throw new Error();showLogin();}
    catch{$('state').textContent='You are still signed in. Try again.';}
  });
  $('periods').addEventListener('click',event=>{if(event.target.dataset.days){days=Number(event.target.dataset.days);load();}});
  load();
})();
