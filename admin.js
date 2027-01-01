// The private /admin page. Arabic only, so it does not use i18n.js.
(()=>{
  const KEY='sheikhdom.admin',$=id=>document.getElementById(id);
  const make=(tag,cls,...content)=>{const node=document.createElement(tag);if(cls)node.className=cls;node.append(...content);return node;};
  const number=value=>Number(value).toLocaleString('en-US'),seconds=speed=>speed?(speed.ms/1000).toFixed(1)+' ث':'—';
  const PAGES={home:'الرئيسية',gear:'Gear Planner',market:'Market',build:'Stats Optimizer','company-optimizer':'Company Optimizer',player:'صفحة لاعب',war:'War',tracker:'Damage Tracker','military-units':'Military Units',alliances:'Alliances',country:'صفحة بلد'};
  const SOURCES={direct:'مباشر أو مش معروف',other:'مواقع تانية',google:'Google',discord:'Discord',facebook:'Facebook',instagram:'Instagram',reddit:'Reddit',x:'X',youtube:'YouTube',tiktok:'TikTok',telegram:'Telegram',warera:'مواقع WarEra'};
  const DEVICES={phone:'موبايل',computer:'كمبيوتر'};
  const regions=new Intl.DisplayNames(['ar'],{type:'region'}),country=code=>code==='??'?'مش معروفة':regions.of(code);
  const dayName=day=>new Date(day+'T12:00:00Z').toLocaleDateString('ar-EG-u-nu-latn',{day:'numeric',month:'short',timeZone:'UTC'});
  let key='',days=7,run=0;
  try{key=localStorage.getItem(KEY)??'';}catch{/* storage is blocked: the password is asked every time */}
  const keep=value=>{key=value;try{if(value)localStorage.setItem(KEY,value);else localStorage.removeItem(KEY);}catch{/* same */}};

  function showLogin(text=''){$('login').hidden=false;$('board').hidden=$('logout').hidden=true;$('state').textContent=text;$('key').focus();}
  async function load(){
    const mine=++run;$('state').textContent='بيحمّل…';
    for(const button of $('periods').children)button.setAttribute('aria-pressed',String(Number(button.dataset.days)===days));
    try{
      const response=await fetch('/api/sheikhdom-stats?view=site&days='+days,{headers:{Authorization:'Bearer '+encodeURIComponent(key)}});
      if(mine!==run)return;
      if(response.status===401){keep('');showLogin('كلمة السر غلط.');return;}
      if(response.status===429)throw new Error('محاولات كتير. استنى دقيقة وجرّب تاني.');
      if(!response.ok)throw new Error('الأرقام مش متاحة دلوقتي. جرّب تاني بعد شوية.');
      const data=await response.json();if(mine!==run)return;
      $('login').hidden=true;$('logout').hidden=false;$('board').hidden=!data.connected;
      $('state').textContent=data.connected?'':'التخزين لسه مش متوصل. وصّل Upstash Redis بالمشروع على Vercel واعمل Redeploy.';
      if(data.connected)draw(data);
    }catch(error){
      if(mine!==run)return;
      const text=error instanceof TypeError?'مفيش اتصال بالموقع.':error.message;
      if($('board').hidden)showLogin(text);else $('state').textContent=text;
    }
  }

  function draw({days:rows,totals,pages,countries,sources,devices,errors}){
    const tile=(name,value,hint,cls='')=>make('div','tile '+cls,make('span','',name),make('b','',value),make('small','',hint));
    const grade=!totals.speed?'لسه مفيش قياسات':totals.speed.ms<=2500?'سريع':totals.speed.ms<=4000?'محتاج تحسين':'بطيء';
    $('tiles').replaceChildren(
      tile('الزوار',number(totals.visitors),'في الفترة كلها'),
      tile('الصفحات المفتوحة',number(totals.views),totals.visitors?(totals.views/totals.visitors).toFixed(1)+' لكل زائر':'—'),
      tile('سرعة الفتح',seconds(totals.speed),grade+(totals.speed?' · 3 من كل 4 زيارات أسرع من كده':'')),
      tile('الأخطاء',number(totals.errors),totals.errors?'⚠ التفاصيل تحت':'✓ مفيش',totals.errors?'is-bad':''));
    $('chart-card').hidden=rows.length<2;drawChart(rows);
    $('errors').replaceChildren(...(errors.length?errors.map(error=>make('article','error',
      make('div','error-head',make('b','',number(error.count)+'×'),make('code','',error.message)),
      make('p','',[PAGES[error.page],country(error.country),DEVICES[error.device],error.browser].join(' · ')),
      make('p','','آخر مرة: '+new Date(error.at).toLocaleString('ar-EG-u-nu-latn',{dateStyle:'medium',timeStyle:'short',timeZone:'Africa/Cairo'})),
      ...(error.where?[make('code','where',error.where)]:[]))):[make('p','empty','مفيش أخطاء في الفترة دي.')]));
    bars('pages',pages,name=>PAGES[name],page=>page.speed?seconds(page.speed):'');
    bars('countries',countries,country);bars('sources',sources,name=>SOURCES[name]);bars('devices',devices,name=>DEVICES[name]);
  }
  function bars(id,rows,label,extra){
    const total=rows.reduce((sum,row)=>sum+row.count,0),list=make('ul','bars',...rows.slice(0,12).map(row=>{
      const line=make('i');line.style.width=100*row.count/rows[0].count+'%';
      return make('li','',make('span','',label(row.name)),make('span','num',...(extra?.(row)?[make('small','',extra(row)+' · ')]:[]),make('b','',number(row.count)),make('small','',' '+Math.round(100*row.count/total)+'%')),line);
    }));
    $(id).replaceChildren(rows.length?list:make('p','empty','لسه مفيش بيانات.'));
  }
  function drawChart(rows){
    const max=Math.max(1,...rows.map(row=>row.visitors)),step=Math.ceil(rows.length/7);
    $('chart').replaceChildren(make('div','plot',...rows.map((row,index)=>{
      const bar=make('i'),text=dayName(row.day)+': '+number(row.visitors)+' زائر، '+number(row.views)+' صفحة، '+number(row.errors)+' خطأ';
      bar.style.height=100*row.visitors/max+'%';
      const edge=index<rows.length/4?' at-start':index>=rows.length*3/4?' at-end':'';
      const column=make('div','column'+edge,bar,make('span','tip',text));column.tabIndex=0;column.setAttribute('role','img');column.setAttribute('aria-label',text);
      if((rows.length-1-index)%step===0)column.append(make('small','day',dayName(row.day)));
      return column;
    })),make('p','max','أعلى يوم: '+number(Math.max(...rows.map(row=>row.visitors)))+' زائر'));
  }

  $('login').addEventListener('submit',event=>{event.preventDefault();keep($('key').value.trim());$('key').value='';load();});
  $('logout').addEventListener('click',()=>{run++;keep('');showLogin();});
  $('periods').addEventListener('click',event=>{if(event.target.dataset.days){days=Number(event.target.dataset.days);load();}});
  if(key)load();else showLogin();
})();
