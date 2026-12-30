(()=>{
  const encode=escapeHTML;
  const date=t=>new Date(t).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',day:'numeric',month:'short',year:'numeric',hour:'numeric',minute:'2-digit'});
  const target=document.querySelector('#board-list');
  const bar=document.createElement('aside');
  bar.className='flash-strip';bar.hidden=true;bar.setAttribute('aria-label','Flash news');
  document.querySelector('#site-header').after(bar);
  async function list(kind){
    const res=await fetch('/api/board/'+kind,{cache:'no-store'});
    if(!res.ok)throw Error();
    return res.json();
  }
  function strip(rows){
    bar.hidden=!rows.length;
    if(!rows.length)return;
    let i=0,paused=matchMedia('(prefers-reduced-motion: reduce)').matches;
    bar.innerHTML='<strong>Flash news</strong><a class="ticker"></a>'+(rows.length>1?'<button type="button"></button>':'')+'<a class="archive" href="/news.html">All news ↗</a>';
    const ticker=bar.querySelector('.ticker'),btn=bar.querySelector('button');
    function show(){
      ticker.href='/news.html#item-'+rows[i].id;
      ticker.textContent=rows[i].title;
      ticker.title=rows[i].title;
    }
    show();
    if(btn){
      const label=()=>{btn.textContent=paused?'Play':'Pause'};
      label();btn.onclick=()=>{paused=!paused;label()};
      setInterval(()=>{
        if(paused||document.hidden||bar.matches(':hover,:focus-within'))return;
        i=(i+1)%rows.length;show();
        ticker.animate([{transform:'translateY(80%)',opacity:0},{transform:'none',opacity:1}],400);
      },7000);
    }
  }
  function render(rows){
    const kind=target.dataset.kind;
    target.innerHTML=rows.map(r=>{
      const expired=r.status==='Expired';
      const image=isSitePhoto(r.photo)?'<a href="'+encode(r.photo)+'"><img alt="'+encode(r.title)+'" src="'+encode(r.photo)+'" loading="lazy"></a>':'';
      const download=r.ext&&!expired?'<a class="board-download" download href="/api/board/'+kind+'/'+r.id+'/download">Download '+encode(r.ext.toUpperCase())+' ↓</a>':'';
      return '<article id="item-'+r.id+'" class="board-row">'+image+'<div><small>'+ (expired?'Archived · ':'')+date(r.starts)+' IST</small><h2>'+encode(r.title)+'</h2><p>'+encode(r.details)+'</p>'+
        (r.ends&&!expired?'<b>'+(kind==='forms'?'Submit by ':'Until ')+date(r.ends)+' IST</b>':'')+'</div>'+download+'</article>';
    }).join('')||'<p class="empty">'+(kind==='forms'?'No forms are available right now.':'No announcements yet.')+'</p>';
    if(location.hash)document.getElementById(location.hash.slice(1))?.scrollIntoView();
  }
  list('news').then(strip).catch(()=>{});
  if(target)list(target.dataset.kind==='news'?'news?archive=1':'forms').then(render).catch(()=>{target.textContent='Unable to load this list. Please refresh the page.'});
})();
