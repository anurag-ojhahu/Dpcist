(()=>{
  const encode=escapeHTML;
  const date=t=>new Date(t).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',day:'numeric',month:'short',year:'numeric',hour:'numeric',minute:'2-digit'});
  const target=document.querySelector('#board-list');
  const bar=document.createElement('aside');
  bar.className='flash-strip';bar.hidden=true;bar.setAttribute('aria-label','Flash news');
  const header=document.querySelector('#site-header');
  header.append(bar);
  function measureHeader(){
    document.documentElement.style.setProperty('--sticky-offset',Math.ceil(header.getBoundingClientRect().height)+12+'px');
  }
  new ResizeObserver(measureHeader).observe(header);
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
    measureHeader();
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
      const download=r.ext&&!expired?'<span class="board-files"><a class="board-view" target="_blank" rel="noopener" href="/api/board/'+kind+'/'+r.id+'/view">View '+encode(r.ext.toUpperCase())+' ↗</a><a class="board-download" download href="/api/board/'+kind+'/'+r.id+'/download">Download '+encode(r.ext.toUpperCase())+' ↓</a></span>':'';
      return '<article id="item-'+r.id+'" class="board-row">'+image+'<div><small>'+ (expired?'Archived · ':'')+date(r.starts)+' IST</small><h2>'+ (kind==='news'&&page==='updates'?'<a href="/news.html#item-'+r.id+'">'+encode(r.title)+'</a>':encode(r.title))+'</h2><p>'+encode(r.details)+'</p>'+
        (r.ends&&!expired?'<b>'+(kind==='forms'?'Submit by ':'Until ')+date(r.ends)+' IST</b>':'')+'</div>'+download+'</article>';
    }).join('')||'<p class="empty">'+(kind==='forms'?'No forms are available right now.':'No announcements yet.')+'</p>';
    if(location.hash)document.getElementById(location.hash.slice(1))?.scrollIntoView();
  }
  const updates=document.querySelector('#flash-updates');
  list('news').then(rows=>{
    strip(rows);
    if(updates && rows.length){
      updates.hidden=false;
      render(rows);
    }
  }).catch(()=>{
    if(updates){
      updates.hidden=false;
      target.textContent='News could not be loaded. Please refresh the page.';
    }
  });
  if(target&&!updates)list(target.dataset.kind==='news'?'news?archive=1':'forms').then(render).catch(()=>{target.textContent='Unable to load this list. Please refresh the page.'});
})();
