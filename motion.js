/* Motion layer (2026-12-18): scroll reveal, number count-up, pointer light on cards,
   and a soft entrance when a tool page opens. Pure presentation: no data, no layout. */
(()=>{
  const reduce=window.matchMedia('(prefers-reduced-motion: reduce)');
  if(reduce.matches)return;
  const root=document.documentElement;

  /* Scroll reveal: only elements below the first screen wait for the scroll. */
  const REVEAL='.home-section-head,.home-tool-card,.home-stat,.home-panel,.home-family>div:first-child,.home-family-stat,.home-cta,.search-panel,footer';
  const io='IntersectionObserver' in window?new IntersectionObserver(entries=>{
    entries.forEach(e=>{if(e.isIntersecting){e.target.classList.add('mo-in');io.unobserve(e.target);countIn(e.target);}});
  },{rootMargin:'0px 0px -8% 0px',threshold:.08}):null;
  function setupReveal(){
    if(!io)return;
    const groups=new Map();
    document.querySelectorAll(REVEAL).forEach(el=>{
      if(el.classList.contains('mo-reveal'))return;
      const r=el.getBoundingClientRect();
      if(r.top<innerHeight*.92&&r.bottom>0)return;
      const g=groups.get(el.parentNode)||0;groups.set(el.parentNode,g+1);
      el.style.setProperty('--mo-i',Math.min(g,5));
      el.classList.add('mo-reveal');io.observe(el);
    });
    root.classList.add('mo-ready');
  }

  /* Count-up: "37", "1.66B", "12,480", "+15%" count from zero the first time they appear. */
  const NUM='.home-stat b,.home-family-stat b,.community-bonus strong';
  const PARSE=/^([^\d\-]*)(-?[\d,]*\.?\d+)([^\d]*)$/;
  const done=new WeakMap(),running=new WeakMap();
  function animateNumber(el){
    if(running.has(el))return;
    const text=el.textContent.trim();
    if(done.get(el)===text)return;
    done.set(el,text);
    const m=text.match(PARSE);
    if(!m)return;
    const [,pre,raw,post]=m,target=parseFloat(raw.replace(/,/g,''));
    if(!isFinite(target)||target===0)return;
    const decimals=(raw.split('.')[1]||'').length,commas=raw.includes(',');
    const fmt=v=>{let s=v.toFixed(decimals);if(commas){const [i,d]=s.split('.');s=Number(i).toLocaleString('en-US')+(d?'.'+d:'');}return pre+s+post;};
    const t0=performance.now(),dur=Math.min(1400,700+String(Math.round(Math.abs(target))).length*90);
    let wrote=fmt(0);running.set(el,true);el.textContent=wrote;
    const step=now=>{
      if(el.textContent!==wrote){running.delete(el);done.set(el,el.textContent.trim());return;} // the page changed it meanwhile
      const p=Math.min(1,(now-t0)/dur),e=1-Math.pow(1-p,3);
      wrote=p<1?fmt(target*e):text;el.textContent=wrote;
      if(p<1)requestAnimationFrame(step);else running.delete(el);
    };
    requestAnimationFrame(step);
  }
  function inView(el){const r=el.getBoundingClientRect();return r.top<innerHeight&&r.bottom>0&&r.width>0;}
  function countIn(scope){
    (scope.matches?.(NUM)?[scope]:[]).concat([...scope.querySelectorAll?.(NUM)||[]]).forEach(el=>{if(inView(el))animateNumber(el);});
  }
  const pending=new Set();let raf=0;
  function queue(el){pending.add(el);if(!raf)raf=requestAnimationFrame(()=>{raf=0;pending.forEach(el=>{if(!el.isConnected)return;if(inView(el))animateNumber(el);else if(io&&!el.closest('.mo-reveal:not(.mo-in)'))watchOnce(el);});pending.clear();});}
  const numIO='IntersectionObserver' in window?new IntersectionObserver(es=>es.forEach(e=>{if(e.isIntersecting){numIO.unobserve(e.target);animateNumber(e.target);}}),{threshold:.3}):null;
  function watchOnce(el){numIO&&numIO.observe(el);}

  /* Tool pages: content rises in when a page opens or its data arrives, not on every refresh. */
  const moduleContent=document.getElementById('module-content');
  let lastKey='',lastWasLoading=true;
  function enter(nodes){
    const key=location.pathname+location.search;
    const loadingNow=moduleContent.children.length===1&&moduleContent.firstElementChild.classList.contains('empty-state');
    if(key!==lastKey||lastWasLoading){
      let i=0;nodes.forEach(n=>{if(n.nodeType!==1)return;n.style.setProperty('--mo-i',Math.min(i++,6));n.classList.remove('mo-enter');void n.offsetWidth;n.classList.add('mo-enter');});
    }
    lastKey=key;lastWasLoading=loadingNow;
  }

  /* Watch the page for new numbers and new tool content. */
  const mo=new MutationObserver(list=>{
    const added=[];
    list.forEach(m=>{
      if(m.type==='characterData'){const el=m.target.parentElement?.closest(NUM);if(el)queue(el);return;}
      if(m.target===moduleContent)m.addedNodes.forEach(n=>added.push(n));
      const host=m.target.nodeType===1?m.target.closest?.(NUM):null;if(host)queue(host);
      m.addedNodes.forEach(n=>{if(n.nodeType!==1)return;if(n.matches(NUM))queue(n);n.querySelectorAll(NUM).forEach(queue);});
    });
    if(added.length)enter(added);
  });

  /* Pointer light on cards (one listener for the whole page). */
  const CARDS='.home-tool-card,.home-war-card,.home-panel,.home-stat,.home-family-stat,.community-card,.war-front-card,.build-skill-card';
  document.addEventListener('pointermove',e=>{
    if(e.pointerType!=='mouse')return;
    const c=e.target.closest?.(CARDS);if(!c)return;
    const r=c.getBoundingClientRect();
    c.style.setProperty('--mx',(e.clientX-r.left)+'px');c.style.setProperty('--my',(e.clientY-r.top)+'px');
  },{passive:true});

  function start(){
    setupReveal();
    document.querySelectorAll(NUM).forEach(queue);
    mo.observe(document.body,{childList:true,subtree:true,characterData:true});
    if(moduleContent&&moduleContent.children.length)lastKey=location.pathname+location.search;
    /* Home sections appear after app.js routes; set the reveal up again when they do. */
    new MutationObserver(()=>requestAnimationFrame(setupReveal)).observe(document.body,{attributes:true,subtree:true,attributeFilter:['hidden']});
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start);else start();
})();
