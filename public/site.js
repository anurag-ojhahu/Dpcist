const $ = (s) => document.querySelector(s);
const escapeHTML = s => String(s || '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const page=document.body.dataset.page;
const links=page==='home'?[['home','Home','/'],['about','About Us','/about.html'],['gurukul','Gurukuls','/gurukul.html'],['involved','Get Involved','/involved.html'],['gallery','Photo Gallery','/gallery.html'],['contact','Contact Us','/contact.html']]:[['home','Home','/'],['about','About us','/about.html'],['gurukul','Gurukul','/gurukul.html'],['updates','Updates','/updates.html'],['gallery','Gallery','/gallery.html'],['involved','Get involved','/involved.html']];
$('#site-header').innerHTML=`<div class="topline"><span>INDIGENOUS HERITAGE · EDUCATION · COMMUNITY</span><span>ARUNACHAL PRADESH, INDIA</span></div><header class="header"><a class="brand" href="/"><img src="/trust-logo.png" alt="DPCIST trust logo"><span><strong>DPCIST</strong><small>DONYI POLO CENTRE FOR<br>INDIGENOUS SUSTAINABLE TRUST</small></span></a><button class="menu-toggle" aria-expanded="false" aria-controls="nav">Menu <span aria-hidden="true">☰</span></button><nav id="nav" aria-label="Main navigation">${links.map(([id,label,url])=>`<a href="${url}" ${page===id?'aria-current="page"':''}>${label}</a>`).join('')}<a class="nav-cta" href="${page==='home'?'/involved.html':'/contact.html'}">${page==='home'?'Donate':'Contact us'}${page==='home'?'':' <span>↗</span>'}</a></nav><a class="header-gurukul-logo" href="/gurukul.html" aria-label="Visit the Gurukul page"><img src="/gurukul-logo.png" alt="Nyubu Nyvgam Yerko Girls Gurukul logo"></a></header>`;
$('#site-footer').innerHTML=page==='home'?`<footer class="trust-footer home-footer"><div class="home-footer-grid"><div class="home-footer-brand"><img src="/gurukul-logo.png" alt="Nyubu Nyvgam Yerko Girls Gurukul"><p>Donyi Polo Centre for Indigenous<br>Sustainable Trust</p></div><nav class="home-footer-column" aria-label="About"><h2>About</h2><a href="/about.html">About Us</a><a href="/about.html#team">Team</a><a href="/about.html#awards">Awards</a><a href="/contact.html">Contact Us</a><a href="/about.html#reports">Reports</a></nav><nav class="home-footer-column" aria-label="Engage"><h2>Engage</h2><a href="/involved.html">Volunteer</a><a href="/involved.html">Donate</a><a href="/involved.html">Get Involved</a><a href="/involved.html">Collaborate</a></nav><nav class="home-footer-column" aria-label="Others"><h2>Others</h2><a href="/gallery.html">Gallery</a><a href="/updates.html">Media Coverage</a><a href="/about.html#brochure">Brochure</a></nav><div class="home-footer-social"><h2>Follow Us</h2><div><a href="#follow-us" aria-label="Facebook">f</a><a href="#follow-us" aria-label="Instagram">◎</a><a href="#follow-us" aria-label="Twitter">𝕏</a><a href="#follow-us" aria-label="LinkedIn">in</a><a href="#follow-us" aria-label="YouTube">▶</a></div><button type="button" class="home-language">◎ &nbsp; Select Language &nbsp; ▼</button></div></div></footer>`:`<footer class="trust-footer"><div class="footer-inner"><div class="footer-topline"><span>DONYI POLO CENTRE FOR INDIGENOUS SUSTAINABLE TRUST</span><a href="#top" class="back-to-top">BACK TO TOP ↑</a></div><div class="footer-main"><div class="footer-intro"><a class="footer-identity" href="/"><img src="/trust-logo.png" alt="DPCIST trust logo"><span>DPCIST<small>Rooted in heritage.<br>Committed to tomorrow.</small></span></a><p>Supporting cultural heritage, education and community in Arunachal Pradesh.</p></div><div class="footer-column"><h2>Explore</h2><a href="/about.html">About the trust</a><a href="/gurukul.html">Our Gurukul</a><a href="/updates.html">News & updates</a><a href="/gallery.html">Photo gallery</a></div><div class="footer-column"><h2>Connect</h2><a href="/involved.html">Get involved</a><a href="/contact.html">Contact us</a><a href="/admin">Admin login ↗</a></div><div class="footer-column footer-contact"><h2>Find us</h2><p>Hollongi, Arunachal Pradesh<br>India</p><a href="mailto:yapungdolo@gmail.com">yapungdolo@gmail.com ↗</a></div></div><div class="footer-bottom"><span>© ${new Date().getFullYear()} Donyi Polo Centre for Indigenous Sustainable Trust</span><span>ARUNACHAL PRADESH, INDIA</span></div></div></footer>`;
$('.menu-toggle').onclick=()=>{const open=$('#nav').classList.toggle('open');$('.menu-toggle').setAttribute('aria-expanded',open)};
{const script=document.createElement('script');script.src='/inline-editor.js';document.head.append(script)}
async function loadPosts(){const response=await fetch('/api/posts');if(!response.ok)throw Error('Unable to load');const posts=await response.json();const updates=posts.filter(p=>p.category==='update'),gallery=posts.filter(p=>p.category==='gallery');const updatesEl=$('#updates-list'),galleryEl=$('#gallery-list');if(updatesEl&&updates.length)updatesEl.innerHTML=(page==='home'?updates.slice(0,3):updates).map(p=>`<article class="update-card">${p.image?`<img src="${escapeHTML(p.image)}" alt="">`:''}<div><small>${escapeHTML(p.created.slice(0,10))} &nbsp; / &nbsp; TRUST UPDATE</small><h3>${escapeHTML(p.title)}</h3><p>${escapeHTML(p.body)}</p></div></article>`).join('');if(galleryEl&&gallery.length)galleryEl.innerHTML=gallery.map(p=>`<button class="gallery-item" data-image="${escapeHTML(p.image)}" data-title="${escapeHTML(p.title)}"><img src="${escapeHTML(p.image)}" alt="${escapeHTML(p.title)}" loading="lazy"><span>${escapeHTML(p.title)} <b>↗</b></span></button>`).join('')}
if($('#updates-list')||$('#gallery-list'))loadPosts().catch(()=>{const el=$('#updates-list')||$('#gallery-list');el.innerHTML='<p class="empty">Content could not be loaded. Please try again later.</p>'});
if($('#home-gallery'))fetch('/api/posts').then(r=>{if(!r.ok)throw Error();return r.json()}).then(posts=>{const photos=posts.filter(p=>p.category==='gallery'&&p.image).slice(0,3);if(photos.length)$('#home-gallery').innerHTML=photos.map(p=>`<a class="preview-image" href="/gallery.html"><img src="${escapeHTML(p.image)}" alt="${escapeHTML(p.title)}" loading="lazy"><span>${escapeHTML(p.title)} <b>↗</b></span></a>`).join('')}).catch(()=>{$('#home-gallery').innerHTML='<p class="empty">Our gallery is temporarily unavailable.</p>'});
if($('#gallery-list')){
  const dialog=$('#lightbox'), img=dialog.querySelector('img'), caption=dialog.querySelector('p');
  const controls=document.createElement('div');controls.className='lightbox-controls';controls.innerHTML='<button type="button" class="photo-prev" aria-label="Previous photo">← Previous</button><span class="photo-count" aria-live="polite"></span><button type="button" class="photo-next" aria-label="Next photo">Next →</button>';dialog.append(controls);
  let photos=[],index=0,start=null,opener=null;
  function showPhoto(){const photo=photos[index];img.src=photo.dataset.image;img.alt=photo.dataset.title;caption.textContent=photo.dataset.title;controls.querySelector('.photo-count').textContent=`${index+1} / ${photos.length}`;controls.querySelectorAll('button').forEach(b=>b.hidden=photos.length<2);if(dialog.open&&!matchMedia('(prefers-reduced-motion: reduce)').matches&&img.animate){img.getAnimations().forEach(a=>a.cancel());img.animate([{opacity:.45,transform:'scale(.99)'},{opacity:1,transform:'scale(1)'}],{duration:240,easing:'ease-out'})}}
  function move(step){if(photos.length<2)return;index=(index+step+photos.length)%photos.length;showPhoto()}
  $('#gallery-list').addEventListener('click',e=>{const b=e.target.closest('.gallery-item');if(!b)return;photos=[...$('#gallery-list').querySelectorAll('.gallery-item')];index=photos.indexOf(b);opener=b;showPhoto();dialog.showModal()});
  dialog.querySelector('.close').onclick=()=>dialog.close();dialog.addEventListener('close',()=>opener?.focus());controls.querySelector('.photo-prev').onclick=()=>move(-1);controls.querySelector('.photo-next').onclick=()=>move(1);
  dialog.addEventListener('keydown',e=>{if(e.key==='ArrowLeft'){e.preventDefault();move(-1)}else if(e.key==='ArrowRight'){e.preventDefault();move(1)}});
  img.addEventListener('touchstart',e=>{if(e.touches.length===1)start={x:e.touches[0].clientX,y:e.touches[0].clientY}},{passive:true});
  img.addEventListener('touchend',e=>{if(!start||!e.changedTouches.length)return;const dx=e.changedTouches[0].clientX-start.x,dy=e.changedTouches[0].clientY-start.y;start=null;if(Math.abs(dx)>45&&Math.abs(dx)>Math.abs(dy)*1.3)move(dx<0?1:-1)},{passive:true});
}
if($('#contact-form'))$('#contact-form').onsubmit=async e=>{e.preventDefault();const f=e.currentTarget,result=f.querySelector('.form-result'),button=f.querySelector('button');button.disabled=true;result.textContent='Sending…';try{const r=await fetch('/api/contact',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(Object.fromEntries(new FormData(f)))});const data=await r.json();if(!r.ok)throw Error(data.error);f.reset();result.textContent='Thank you. Your message has been received.'}catch(err){result.textContent=err.message||'Unable to send. Please try again.'}finally{button.disabled=false}};
if(page==='home'){
  const fallbackHeroImages=[
    'https://images.unsplash.com/photo-1518182170546-076616fd662b?auto=format&fit=crop&w=2000&q=80',
    'https://images.unsplash.com/photo-1542304958-3860bbd81373?auto=format&fit=crop&w=2000&q=80',
    'https://images.unsplash.com/photo-1588392382834-a891154bca4d?auto=format&fit=crop&w=2000&q=80',
    'https://images.unsplash.com/photo-1506744626753-1fa44df14d28?auto=format&fit=crop&w=2000&q=80',
    'https://images.unsplash.com/photo-1469474968028-56623f02e42e?auto=format&fit=crop&w=2000&q=80'
  ];
  function startHeroCarousel(entries){
    const hero=$('.editorial-hero');
    if(!hero)return;
    const images=(Array.isArray(entries)?entries:[]).map(entry=>typeof entry==='string'?entry:entry?.image).filter(src=>typeof src==='string'&&(src.startsWith('/')||src.startsWith('https://')));
    const slides=images.length>1?images:images.length===1?[...images,...fallbackHeroImages]:fallbackHeroImages;
    const layers=[document.createElement('div'),document.createElement('div')];
    layers.forEach(layer=>{layer.className='hero-background';layer.setAttribute('aria-hidden','true');hero.prepend(layer)});
    let index=0,active=0,timer=null,start=null;
    const reduced=matchMedia('(prefers-reduced-motion: reduce)');
    const setImage=(layer,src)=>{
      layer.style.backgroundImage=`url("${src.replace(/["\\]/g,'\\$&')}")`;
      const probe=new Image();
      probe.onerror=()=>{if(layer.style.backgroundImage.includes(src))layer.style.backgroundImage='none'};
      probe.src=src;
    };
    setImage(layers[0],slides[0]);layers[0].classList.add('visible');
    if(slides.length<2)return;
    function move(step){
      index=(index+step+slides.length)%slides.length;
      const next=1-active;
      setImage(layers[next],slides[index]);
      layers[next].classList.add('visible');
      layers[active].classList.remove('visible');
      active=next;
    }
    function schedule(){
      clearInterval(timer);timer=null;
      if(!reduced.matches&&!document.hidden)timer=setInterval(()=>move(1),7000);
    }
    const controls=document.createElement('div');
    controls.className='hero-photo-controls';
    controls.innerHTML='<button type="button" aria-label="Previous background photo">←</button><button type="button" aria-label="Next background photo">→</button>';
    hero.append(controls);
    controls.children[0].onclick=()=>{move(-1);schedule()};
    controls.children[1].onclick=()=>{move(1);schedule()};
    hero.addEventListener('touchstart',event=>{if(event.touches.length===1&&!event.target.closest('a,button'))start={x:event.touches[0].clientX,y:event.touches[0].clientY}},{passive:true});
    hero.addEventListener('touchend',event=>{
      if(!start||!event.changedTouches.length)return;
      const dx=event.changedTouches[0].clientX-start.x,dy=event.changedTouches[0].clientY-start.y;
      start=null;
      if(Math.abs(dx)>55&&Math.abs(dx)>Math.abs(dy)*1.3){move(dx<0?1:-1);schedule()}
    },{passive:true});
    document.addEventListener('visibilitychange',schedule);
    reduced.addEventListener?.('change',schedule);
    schedule();
  }
  fetch('/api/hero').then(response=>{if(!response.ok)throw Error('Could not load hero images');return response.json()}).then(startHeroCarousel).catch(()=>startHeroCarousel([]));
  const heroCardPhoto=$('.hero-aside-photo');
  if(heroCardPhoto){
    const useLocalHeroCard=()=>{if(!heroCardPhoto.src.endsWith('/cm-image-home.jpeg'))heroCardPhoto.src='/cm-image-home.jpeg'};
    heroCardPhoto.addEventListener('error',useLocalHeroCard,{once:true});
    if(heroCardPhoto.complete&&!heroCardPhoto.naturalWidth)useLocalHeroCard();
  }
}
if(page==='home')fetch('/api/hero-card').then(r=>{if(!r.ok)throw Error();return r.json()}).then(({image})=>{if(image && /^\/uploads\/[a-f0-9]{32}\.(png|jpg|webp)$/.test(image)){const card=$('.hero-aside');card.style.backgroundImage=`linear-gradient(180deg,rgba(8,42,32,.18),rgba(8,42,32,.9)),url("${image}")`;card.classList.add('has-image')}}).catch(()=>{});

// Animate ordinary same-site page navigation, while leaving anchors, downloads,
// new tabs and the browser's own navigation behaviour intact.
const reduceMotion=window.matchMedia('(prefers-reduced-motion: reduce)');
window.addEventListener('pageshow',()=>document.body.classList.remove('page-leaving'));
document.addEventListener('click',event=>{
  if(event.defaultPrevented||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey||reduceMotion.matches)return;
  const link=event.target.closest('a[href]');
  if(!link||link.hasAttribute('download')||(link.target&&link.target!=='_self'))return;
  const url=new URL(link.href,location.href);
  if(url.origin!==location.origin||url.pathname===location.pathname||!['http:','https:'].includes(url.protocol))return;
  event.preventDefault();
  if(document.body.classList.contains('page-leaving'))return;
  document.body.classList.add('page-leaving');
  window.setTimeout(()=>location.assign(url.href),260);
});
