// The look of the Market page (/market): the three highlights, the rows, and the card that opens under an item.
// Loaded after war.js and before app.js. app.js loads the prices, sorts them and builds the rows; nothing here changes a number or the order.

// The colours of an item, taken from its picture in the game: [light, deep].
const MK_TONES={
  iron:['#9CC8EE','#2F6AA3'],lead:['#9DB0E0','#3B4E8C'],steel:['#8FDCF5','#1F7FA6'],concrete:['#C6D2E0','#566A82'],limestone:['#EFE3C2','#8A7848'],scraps:['#A9C6D6','#3F6577'],
  petroleum:['#B79CFF','#5330B5'],oil:['#8E9BFF','#3140AE'],coca:['#98EA62','#36841A'],cocain:['#FF7485','#B51C3A'],case1:['#93E670','#2F8020'],case2:['#95AEFF','#2F4BB4'],
  bread:['#FFBC69','#B9651A'],grain:['#FFD566','#A97410'],steak:['#FF9166','#AF3C1B'],fish:['#66DEE2','#127685'],cookedFish:['#FF8B7E','#BB3636'],livestock:['#F0B196','#934E32'],
  lightAmmo:['#FFE26E','#A47C08'],ammo:['#FFCB52','#AD6F08'],heavyAmmo:['#FFAD52','#B45408'],wood:['#E9AC70','#8C5420'],woodenCase:['#E2BE8E','#80602F'],paper:['#DCE8FF','#5E79B4']
};
function mkTone(node,code){const [tone,deep]=MK_TONES[code]??['#E8B271','#8C4A1C'];node.style.setProperty('--tone',tone);node.style.setProperty('--deep',deep);return node;}
function mkArt(code,className=''){
  const src=window.WarEraAssets?.itemSrc(code),art=mkTone(ce('span','mk-art '+className),code);art.setAttribute('aria-hidden','true');
  if(src){const img=ce('img');img.src=src;img.alt='';img.loading='lazy';img.decoding='async';img.referrerPolicy='no-referrer';img.onerror=()=>img.remove();art.append(img);}
  return art;
}
const mkPercent=value=>(value>0?'+':'')+value.toFixed(1)+'%';
const mkWay=value=>value>0?'up':value<0?'down':'flat';

// The biggest rise, the biggest drop and the best factory product. A press opens that item in the list.
function mkHighlights(items,open){
  const board=ce('section','wr-spots mk-spots');board.setAttribute('aria-label','Market highlights');
  const moved=items.filter(item=>Number.isFinite(item.change24h)).sort((a,b)=>b.change24h-a.change24h),made=items.filter(item=>Number.isFinite(item.production?.profitPerPP)).sort((a,b)=>b.production.profitPerPP-a.production.profitPerPP);
  const add=(icon,tone,label,item,value,note)=>{
    const spot=ce('button','wr-spot mk-spot is-'+tone),text=ce('span','wr-spot-text'),figure=ce('span','wr-spot-figure'),number=ce('strong','',value);
    spot.type='button';number.dir='ltr';text.append(ce('small','',label),ce('b','mk-spot-name',item.name||item.code));figure.append(number,ce('small','',note));
    spot.append(mkArt(item.code),text,figure,buildSkillIcon(icon));spot.addEventListener('click',()=>open(item.code));board.append(spot);
  };
  if(moved[0]?.change24h>0)add('up','leaf','Biggest rise',moved[0],mkPercent(moved[0].change24h),'in 24 hours');
  if(moved.at(-1)?.change24h<0)add('down','rose','Biggest drop',moved.at(-1),mkPercent(moved.at(-1).change24h),'in 24 hours');
  if(made[0])add('production','gold','Best factory product',made[0],ecoFormat(made[0].production.profitPerPP,3),'profit per PP');
  return board;
}

// Colours, picture and bar of one row. `share` (0 to 1) compares its profit with the best one; null leaves the bar out.
function mkDressRow(wrap,row,item,share){
  mkTone(wrap,item.code);wrap.dataset.item=item.code;
  row.querySelector('.wa-item')?.replaceWith(mkArt(item.code));
  row.prepend(mkArt(item.code,'mk-wash'));
  const name=row.querySelector('.eco-price-identity strong'),label=ce('span','mk-name');name.replaceWith(label);label.append(name);
  if(share!==null){const bar=ce('span','mk-bar'),fill=ce('i');fill.style.width=Math.max(2,share*100).toFixed(1)+'%';bar.setAttribute('aria-hidden','true');bar.append(fill);label.append(bar);}
  const change=row.querySelector('.eco-price-change');
  if(change.matches('.up,.down')){const text=change.textContent;change.replaceChildren(buildSkillIcon(change.classList.contains('up')?'up':'down'),ce('span','',text));}
}

/* ---------- The open item ---------- */
const ecoRanges=[['7d','Week',7],['30d','Month',30],['1y','Year',365]];
const ecoHistoryCache=new Map();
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
  const tabs=ce('div','eco-range-tabs'),body=ce('div','eco-detail-body');tabs.setAttribute('role','tablist');
  body.append(ce('p','eco-detail-muted','Loading price history…'));
  panel.append(tabs,body);
  if(item.production)panel.append(mkRecipe(item));
  let days=null,range='7d';
  const paint=()=>{
    tabs.querySelectorAll('button').forEach(b=>b.setAttribute('aria-selected',String(b.dataset.range===range)));
    if(days)renderEcoRange(body,item,days,ecoRanges.find(r=>r[0]===range));
  };
  ecoRanges.forEach(([key,label])=>{
    const b=ce('button','',label);b.type='button';b.dataset.range=key;b.setAttribute('role','tab');
    b.addEventListener('click',()=>{range=key;paint();});
    tabs.append(b);
  });
  paint();
  loadEcoHistory(item.code).then(result=>{days=result;paint();}).catch(()=>body.replaceChildren(ce('p','eco-detail-muted','Price history is unavailable right now. Try again later.')));
}
function mkStat(icon,tone,label,value,way='',note=''){
  const box=ce('div','mk-stat is-'+tone),text=ce('div'),number=ce('strong',way,value);
  number.dir='ltr';text.append(ce('span','',label),number);if(note)text.append(ce('small','',note));box.append(cnIcon(icon,tone),text);return box;
}
function renderEcoRange(body,item,days,[,label,span]){
  body.replaceChildren();
  const today=new Date();
  const cutoff=new Date(Date.UTC(today.getUTCFullYear(),today.getUTCMonth(),today.getUTCDate()-span)).toISOString().slice(0,10);
  const points=days.filter(d=>d.day>=cutoff);
  if(points.length<2){body.append(ce('p','eco-detail-muted','Not enough daily trade data for this item yet.'));return;}
  const first=points[0],last=points[points.length-1];
  const changePct=(last.price-first.price)/first.price*100;
  const prices=points.map(d=>d.price),stats=ce('div','mk-stats');
  stats.append(
    mkStat('rise','gold',label+' change',mkPercent(changePct),mkWay(changePct)),
    mkStat('down','rose','Low',ecoFormat(Math.min(...prices))),
    mkStat('up','leaf','High',ecoFormat(Math.max(...prices))),
    mkStat('chest','sky','Units traded',ecoFormat(points.reduce((sum,d)=>sum+(d.volume||0),0),0))
  );
  const covered=Math.round((Date.parse(last.day)-Date.parse(first.day))/864e5)+1;
  body.append(stats,mkChart(points,changePct),ce('p','eco-detail-muted',first.day+' → '+last.day+' · daily average trade price'+(covered<span-1?' · history only goes back '+covered+' days so far':'')));
}

// The price line with the traded amount of each day under it. Pointing at a day shows its price.
let mkChartCount=0;
function mkChart(points,changePct){
  const ns='http://www.w3.org/2000/svg',w=1000,h=300,top=44,floor=196,base=292,id='mk-fill-'+(++mkChartCount);
  const prices=points.map(d=>d.price),min=Math.min(...prices),max=Math.max(...prices),spread=max-min||1,most=Math.max(1,...points.map(d=>d.volume||0));
  const x=i=>24+i*(w-48)/(points.length-1),y=v=>max===min?(top+floor)/2:floor-(v-min)/spread*(floor-top),slot=(w-48)/(points.length-1);
  const make=(tag,attributes,parent)=>{const node=document.createElementNS(ns,tag);for(const key in attributes)node.setAttribute(key,attributes[key]);parent.append(node);return node;};
  const chart=ce('div','mk-chart '+mkWay(changePct)),svg=document.createElementNS(ns,'svg');
  for(const [key,value] of Object.entries({viewBox:'0 0 '+w+' '+h,preserveAspectRatio:'none',class:'eco-spark',role:'img','aria-label':'Price chart'}))svg.setAttribute(key,value);
  const fill=make('linearGradient',{id,x1:0,y1:0,x2:0,y2:1},make('defs',{},svg));
  make('stop',{offset:0,class:'mk-stop'},fill);make('stop',{offset:1,class:'mk-stop-end'},fill);
  for(const line of [top,(top+floor)/2,floor])make('line',{x1:0,x2:w,y1:line,y2:line,class:'mk-grid'},svg);
  const bars=points.map((d,i)=>{const width=Math.min(46,slot*.62),height=Math.max(1,(d.volume||0)/most*54);return make('rect',{x:(x(i)-width/2).toFixed(1),y:(base-height).toFixed(1),width:width.toFixed(1),height:height.toFixed(1),class:'mk-volume'},svg);});
  const line=points.map((d,i)=>(i?'L':'M')+x(i).toFixed(1)+' '+y(d.price).toFixed(1)).join(' ');
  make('path',{d:line+' L'+x(points.length-1).toFixed(1)+' '+floor+' L'+x(0).toFixed(1)+' '+floor+' Z',class:'eco-spark-area',fill:'url(#'+id+')'},svg);
  make('path',{d:line,class:'eco-spark-line'},svg);
  // The dots and labels are HTML: the drawing stretches with the card, and they must stay round and readable.
  const at=(node,i)=>{node.style.left=x(i)/w*100+'%';node.style.top=y(points[i].price)/h*100+'%';return node;};
  const mark=(i,text,className)=>{const tag=at(ce('span','mk-tag '+className,text),i),side=x(i)/w;tag.style.setProperty('--shift',side<.12?'-12%':side>.88?'-88%':'-50%');tag.setAttribute('aria-hidden','true');return tag;};
  chart.append(svg,at(ce('i','mk-now'),points.length-1));
  if(max>min)chart.append(mark(prices.indexOf(max),ecoFormat(max),'is-high'),mark(prices.indexOf(min),ecoFormat(min),'is-low'));
  const guide=ce('i','mk-guide'),dot=ce('i','mk-dot'),tip=ce('div','mk-tip'),day=ce('span'),price=ce('strong'),volume=ce('small');
  price.dir='ltr';tip.append(day,price,volume);chart.append(guide,dot,tip);
  let shown=-1;
  const point=event=>{
    const box=svg.getBoundingClientRect(),i=Math.max(0,Math.min(points.length-1,Math.round(((event.clientX-box.left)/box.width*w-24)/slot)));
    if(i===shown)return;
    bars[shown]?.classList.remove('is-on');bars[i].classList.add('is-on');shown=i;
    at(dot,i);guide.style.left=dot.style.left;tip.style.left=dot.style.left;tip.style.setProperty('--shift',-x(i)/w*100+'%');
    day.textContent=points[i].day;price.textContent=ecoFormat(points[i].price);volume.textContent=ecoFormat(points[i].volume||0,0)+' units';
    chart.classList.add('is-pointed');
  };
  const leave=()=>{chart.classList.remove('is-pointed');bars[shown]?.classList.remove('is-on');shown=-1;};
  chart.addEventListener('pointermove',point);chart.addEventListener('pointerdown',point);chart.addEventListener('pointerleave',leave);chart.addEventListener('pointercancel',leave);
  return chart;
}

// What a factory puts in and what comes out, with the profit under it.
function mkRecipe(item){
  const p=item.production,box=ce('div','eco-recipe'),head=ce('div','mk-recipe-head'),flow=ce('div','mk-flow');
  head.append(cnIcon('companies','fire'),ce('strong','','Factory production'));
  const part=(art,amount,name,note)=>{const node=ce('div','mk-part'),text=ce('div'),number=ce('b','',amount);number.dir='ltr';text.append(number,ce('span','',name));if(note)text.append(ce('small','',note));node.append(art,text);return node;};
  const sign=(text,className='')=>{const node=ce('i','mk-sign '+className,text);node.setAttribute('aria-hidden','true');return node;};
  flow.append(part(cnIcon('production','sky'),ecoFormat(p.productionPoints),'Production points',p.inputs.length?'':'Raw resource, no inputs'));
  for(const input of p.inputs)flow.append(sign('+'),part(mkArt(input.code),ecoFormat(input.quantity),input.name,ecoFormat(input.quantity*(input.price||0),3)+' coins'));
  const result=part(mkArt(item.code),'1',item.name||item.code,ecoFormat(item.price)+' coins');result.classList.add('is-result');
  flow.append(sign('➜','is-arrow'),result);
  const stats=ce('div','mk-stats');
  if(p.inputs.length)stats.append(mkStat('coin','gold','Profit / unit',ecoFormat(p.profitPerUnit,3),p.profitPerUnit>0?'up':'down'));
  stats.append(mkStat('production','leaf','Profit / PP',ecoFormat(p.profitPerPP,4),p.profitPerPP>0?'up':'down'));
  if(p.inputs.length)stats.append(mkStat('companies','violet','Own raw · per PP',ecoFormat(p.chainPerPP,4),'',p.chainPoints+' PP in all'));
  box.append(head,flow,stats);return box;
}
