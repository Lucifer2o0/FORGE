/* Gear planner motion (2026-12-18): result numbers count to their value.
   The first time from zero, after that from the number shown before (so switching builds rolls the totals). */
(()=>{
  if(window.matchMedia('(prefers-reduced-motion: reduce)').matches)return;
  const NUM='.res-sum b,.pick-card b,.stmt-tile b';
  const PARSE=/^([^\d]*?)(\d[\d,]*(?:\.\d+)?)([^\d]*)$/;
  const last=new Map(),running=new WeakMap();
  const keyOf=el=>{const box=el.closest('li,.pick-card,.stmt-tile');const lab=box&&box.querySelector('span,.pk-l');return (box?box.className:'')+'|'+(lab?lab.textContent.trim():'');};
  function animate(el){
    if(running.has(el))return;
    const text=el.textContent.trim(),m=text.match(PARSE),key=keyOf(el);
    if(!m)return;
    const [,pre,raw,post]=m,target=parseFloat(raw.replace(/,/g,''));
    const prev=last.get(key);last.set(key,{pre,target});
    if(!isFinite(target))return;
    const from=prev&&prev.pre===pre?prev.target:0;
    if(from===target)return;
    const decimals=(raw.split('.')[1]||'').length,commas=raw.includes(',');
    const fmt=v=>{let s=v.toFixed(decimals);if(commas){const [i,d]=s.split('.');s=Number(i).toLocaleString('en-US')+(d?'.'+d:'');}return pre+s+post;};
    const t0=performance.now(),dur=prev?650:Math.min(1300,650+String(Math.round(target)).length*70);
    let wrote=fmt(from);running.set(el,true);el.textContent=wrote;
    const step=now=>{
      if(el.textContent!==wrote){running.delete(el);return;}
      const p=Math.min(1,(now-t0)/dur),e=1-Math.pow(1-p,3);
      wrote=p<1?fmt(from+(target-from)*e):text;el.textContent=wrote;
      if(p<1)requestAnimationFrame(step);else running.delete(el);
    };
    requestAnimationFrame(step);
  }
  const queue=new Set();let raf=0;
  const flush=()=>{raf=0;queue.forEach(el=>{if(el.isConnected)animate(el);});queue.clear();};
  const add=el=>{queue.add(el);if(!raf)raf=requestAnimationFrame(flush);};
  function sideFire(){
    if(document.querySelector('.mo-sidefire'))return;
    const wrap=document.createElement('div');wrap.className='mo-sidefire';wrap.setAttribute('aria-hidden','true');
    const n=innerWidth<620?7:16;
    for(const side of [0,1]){const strip=document.createElement('div');
      for(let i=0;i<n;i++){const e=document.createElement('i'),r=Math.random;
        e.style.cssText=`left:${(r()*100).toFixed(1)}%;--s:${(2+r()*4.5).toFixed(1)}px;--d:${(8+r()*9).toFixed(1)}s;--delay:${(-r()*17).toFixed(1)}s;--x:${(side?-1:1)*(r()*70).toFixed(0)}px;--h:${(innerHeight*(.55+r()*.5)).toFixed(0)}px`;
        strip.append(e);}
      wrap.append(strip);}
    document.body.append(wrap);
  }
  const embedded=window.self!==window.top;
  if(embedded)document.documentElement.classList.add('mo-embed');
  function start(){
    if(!embedded)sideFire();
    const root=document.getElementById('result')||document.body;
    new MutationObserver(list=>list.forEach(m=>m.addedNodes.forEach(n=>{
      if(n.nodeType!==1)return;
      if(n.matches(NUM)){if(!running.has(n))add(n);}
      n.querySelectorAll(NUM).forEach(add);
    }))).observe(root,{childList:true,subtree:true});
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start);else start();
})();
