// Visits, page speed and errors for the private /admin page. First script of every page, so it sees errors of the others.
// No cookie, no player name, no token: only the page, and for an error its text.
(()=>{
  const framed=window.top!==window,page=()=>location.pathname.split('/').filter(Boolean)[0]||'home';
  const send=data=>{try{navigator.sendBeacon('/api/sheikhdom-stats?view=site',JSON.stringify({page:page(),...data}));}catch{/* counting never breaks the page */}};

  // ---- Errors: the same one is sent once per page load, and five at most ----
  const sent=new Set();
  const report=(message,where='')=>{
    message=String(message||'').slice(0,500);
    if(!message||sent.size>=5||sent.has(message+where))return;
    sent.add(message+where);send({type:'error',message,where});
  };
  const place=(file,line)=>file.slice(location.origin.length)+(line?':'+line:'');
  window.addEventListener('error',event=>{
    if(event.filename?.startsWith(location.origin))report(event.message,place(event.filename,event.lineno));   // others are browser extensions
  });
  window.addEventListener('unhandledrejection',event=>{
    const error=event.reason,line=String(error?.stack??'').split('\n').find(text=>text.includes(location.origin));
    if(line)report(error.message,line.slice(line.indexOf(location.origin)+location.origin.length).replace(/:\d+\)?$/,''));
  });
  // The pages show a failed request to the visitor and catch it, so it has to be seen here.
  const realFetch=window.fetch;
  window.fetch=async(...args)=>{
    const url=new URL(args[0]?.url??args[0],location.href),view=url.searchParams.get('view'),name=url.pathname+(view?'?view='+view:'');
    try{
      const response=await realFetch(...args);
      if(response.status>=500||response.status===429)report('Request failed: '+response.status,name);
      return response;
    }catch(error){
      // Leaving the page also stops its requests: then this timer never fires.
      if(error?.name!=='AbortError')setTimeout(()=>report('Request failed: no answer',name),1000);
      throw error;
    }
  };
  if(framed)return;   // the gear planner inside the main site is not another visit

  // ---- Visits ----
  let last='';
  const visit=first=>{
    const now=location.pathname+location.search;if(now===last)return;last=now;
    send({type:'view',...(first?{first:true,from:document.referrer}:{})});
  };
  visit(true);
  const push=history.pushState;
  history.pushState=function(...args){push.apply(this,args);visit();};
  window.addEventListener('popstate',()=>visit());

  // ---- Speed: when the largest part of the first page was drawn (LCP) ----
  let drawn=0;const opened=page();
  try{new PerformanceObserver(list=>{drawn=list.getEntries().at(-1).startTime;}).observe({type:'largest-contentful-paint',buffered:true});}catch{/* old Safari has none */}
  document.addEventListener('visibilitychange',()=>{
    if(document.visibilityState==='hidden'&&drawn){send({type:'speed',page:opened,ms:Math.round(drawn)});drawn=0;}
  });
})();
