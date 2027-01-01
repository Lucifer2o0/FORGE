// Runs in <head> of index.html, which is every page except gear. Its markup starts with the home page, so elsewhere that
// stays hidden until app.js opens the right page, and the big emblem is not downloaded (loading="lazy" on the image).
(()=>{
  const page=location.pathname.split('/')[1],preload=options=>document.head.append(Object.assign(document.createElement('link'),{rel:'preload',...options}));
  if(!page||page.includes('.')){
    preload({as:'image',imageSrcset:'/img/logo-512.webp 512w, /img/logo-800.webp 800w',imageSizes:'(max-width:1100px) min(78vw,380px), 490px',fetchPriority:'high'});   // the same as on the image
    return;
  }
  document.documentElement.classList.add('route-wait');
  const data=page==='war'&&!location.search?'/api/war-overview':page==='market'?'/api/market-history':'';
  if(data)preload({as:'fetch',crossOrigin:'anonymous',href:data});   // app.js asks for it later and gets this answer
})();
