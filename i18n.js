// Site language: English or Arabic. Loaded first in <head>, after its dictionary (i18n-ar.js).
// The pages and scripts stay written in English. In Arabic every text that reaches the page is looked up in the
// dictionary, so a new English text shows up in English until its line is added there.
// The nav bar, the site name beside the logo and the home page slogan stay English on purpose (KEEP).
(root=>{
  const LRM='\u200E';
  // In a right-to-left line the signs of a number, or a number before an English word, would change places.
  const needsOrder=text=>/[a-z\d]/i.test(text)&&/[^\p{L}\s]/u.test(text)&&!/^\s*[\d.,]+\s*$/.test(text)&&!/\p{Script=Arabic}/u.test(text);
  const isolate=text=>needsOrder(text)?'\u2066'+text+'\u2069':text;
  const clean=text=>text.replace(/\s+/g,' ').trim().toLowerCase();

  // Dictionary keys may hold {} for a changing part and {#} for a changing number. A changing part is translated too when the dictionary knows it.
  function makeTranslator(dictionary){
    const exact=new Map(),patterns=[],memo=new Map();
    for(const [key,value] of Object.entries(dictionary)){
      if(/\{#?\}/.test(key))patterns.push({size:key.length,value,test:new RegExp('^'+clean(key).replace(/[.*+?^$()|[\]\\]/g,'\\$&').replaceAll('{}',key.length<45&&!key.includes(' · ')?'((?:(?! ?· ).)*?)':'(.*?)').replaceAll('{#}','([-+−≈]? ?[\\d.,]+[kmb]?)')+'$',/[a-z]{2}/i.test(key)?'i':'')});   // 5m is a time and 5M a number
      else exact.set(clean(key),value);
    }
    patterns.sort((a,b)=>b.size-a.size);   // the longest text is the most exact match
    function find(text){
      const known=exact.get(clean(text));if(known!==undefined)return known;
      if(!/[a-z]/i.test(text))return null;
      const flat=text.replace(/\s+/g,' ').trim();
      for(const {test,value} of patterns){
        const match=flat.match(test);
        if(match){let i=0;return value.replace(/\{\}/g,()=>{const part=match[++i];return find(part)??isolate(part);});}
      }
      for(const mark of [' · ',', ']){
        if(!flat.includes(mark))continue;
        const parts=flat.split(mark),done=parts.map(find);
        if(done.some(part=>part!==null))return parts.map((part,i)=>done[i]??part).join(mark===', '?'، ':mark);
      }
      return null;
    }
    // Returns the Arabic text, or null when there is none.
    return text=>{
      if(memo.has(text))return memo.get(text);
      if(memo.size>5000)memo.clear();
      const found=find(text),result=found===null?null:text.match(/^\s*/)[0]+found.replace(/(^|[\s(و])([-+−][\d.,]+%?)/g,'$1\u2066$2\u2069')+text.match(/\s*$/)[0];
      memo.set(text,result);return result;
    };
  }
  root.makeTranslator=makeTranslator;
  root.t=text=>text;
  if(!root.document)return;   // tests

  const KEY='sheikhdom.lang',page=document.documentElement,embedded=root.parent!==root;
  let lang=null;try{lang=localStorage.getItem(KEY);}catch{/* private mode */}
  function setLang(next){try{localStorage.setItem(KEY,next);}catch{/* private mode */}if(next!==(lang||'en'))location.reload();}

  if(lang==='ar'){
    page.lang='ar';page.dir='rtl';
    const KEEP='.logo,.brand,.nav-item,nav.main,.game-link,.open-link,.nav-card strong,.nav-card-name,.family-hero-name,.family-hero-title';
    const COUNTED='.home-stat b,.home-family-stat b,.community-bonus strong,.co-count,.res-sum b,.pick-card b,.stmt-tile b';   // motion.js and gear/motion.js count these up
    const translate=makeTranslator(root.FORGE_AR);
    root.t=text=>translate(text)??text;
    const ATTRIBUTES=['placeholder','title','aria-label','alt'];
    function setText(node){
      const text=node.data,parent=node.parentElement;
      if(!parent||!/[a-z\d]/i.test(text)||text.includes(LRM)||parent.closest('script,style,textarea'))return;
      const arabic=parent.closest(KEEP)?null:translate(text);
      if(arabic!==null){if(arabic!==text){node.data=arabic;parent.dataset.ar='';}return;}
      if(needsOrder(text)&&!parent.matches(COUNTED))node.data=LRM+text+LRM;
    }
    function setAttribute(el,name){
      const text=el.getAttribute(name);if(!text)return;
      const arabic=translate(text);if(arabic!==null&&arabic!==text)el.setAttribute(name,arabic);
    }
    function walk(node){
      if(node.nodeType===3){setText(node);return;}
      if(node.nodeType!==1)return;
      ATTRIBUTES.forEach(name=>setAttribute(node,name));
      node.childNodes.forEach(walk);
    }
    // Runs before the browser paints, so the English text is never seen.
    new MutationObserver(changes=>changes.forEach(change=>{
      if(change.type==='characterData')setText(change.target);
      else if(change.type==='attributes')setAttribute(change.target,change.attributeName);
      else change.addedNodes.forEach(walk);
    })).observe(page,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:ATTRIBUTES});
  }

  if(embedded)return;   // the Gear frame follows the page around it
  document.addEventListener('DOMContentLoaded',()=>{
    const button=document.createElement('button');
    button.type='button';button.className='lang-switch';button.lang=lang==='ar'?'en':'ar';
    button.textContent=lang==='ar'?'English':'عربي';
    button.setAttribute('aria-label',lang==='ar'?'Switch to English':'التغيير إلى العربية');
    button.addEventListener('click',()=>setLang(lang==='ar'?'en':'ar'));
    document.body.append(button);
    if(lang)return;
    const box=document.createElement('dialog');box.className='lang-dialog';box.setAttribute('aria-labelledby','lang-title');
    box.innerHTML='<form method="dialog"><img src="/img/logo-160.webp" alt="" width="72" height="72">'
      +'<p id="lang-title"><span>Choose your language</span><span lang="ar" dir="rtl">اختر لغة الموقع</span></p>'
      +'<div><button value="en">English</button><button value="ar" lang="ar">العربية</button></div></form>';
    box.addEventListener('close',()=>{setLang(box.returnValue||'en');box.remove();});
    document.body.append(box);box.showModal();
  });
})(globalThis);
