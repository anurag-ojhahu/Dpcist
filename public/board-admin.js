(()=>{
  const format=t=>t?new Date(t+19800000).toISOString().slice(0,16):'';
  function instant(date,time,label){
    if(!date&&!time)return null;
    if(!date||!time)throw Error('Choose both a date and a time for '+label+', or clear both.');
    return Date.parse(date+'T'+time+':00+05:30');
  }
  const fileData=async file=>file?.size?readImage(file):null;
  for(const kind of ['news','forms']){
    const news=kind==='news', title=news?'Flash News':'Downloads';
    const tab=document.createElement('button'),panel=document.createElement('section');
    panel.className='admin-panel board-panel';panel.hidden=true;panel.id='manage-'+kind;
    tab.dataset.panel=panel.id;tab.textContent=title;
    document.querySelector('[data-panel="messages"]').before(tab);
    $('#dashboard').append(panel);
    panel.innerHTML='<h2>'+title+'</h2><p>All dates and times are in India Standard Time (IST).</p>'+
      '<form><h3></h3><label>Title<input name="headline" required maxlength="150"></label>'+
      '<label>Description<textarea name="details" maxlength="5000" rows="4"></textarea></label>'+
      '<label>'+(news?'Notice (optional)':'Form')+' · PDF, DOC, DOCX, PNG, JPG or JPEG · up to 3 MB<input type="file" name="document" accept=".pdf,.doc,.docx,.png,.jpg,.jpeg"></label>'+
      '<span class="current-file"></span>'+
      (news?'<label>Photograph (optional, up to 20 MB)<input name="photo" type="file" accept="image/jpeg,image/png,image/webp"></label><div class="current-photo"></div>':'')+
      '<div class="board-dates"><label>Publish date (blank = now)<input type="date" name="starts"></label><label>Publish time (IST)<input type="time" name="startTime"></label></div>'+
      '<div class="board-dates"><label>'+(news?'Expiry date':'Submission deadline')+' (optional)<input type="date" name="ends"></label><label>End time (IST)<input type="time" name="endTime"></label></div>'+
      '<label>Visibility<select name="visibility"><option value="draft">Draft — hidden</option><option value="live">Publish on schedule</option></select></label>'+
      '<div class="board-actions"><button class="button dark" type="submit">Save</button><button type="reset">Cancel</button></div></form>'+
      '<p role="status"></p><div class="entries"></div>';
    const form=panel.querySelector('form'),f=form.elements,entries=panel.querySelector('.entries');
    const report=s=>panel.querySelector('[role=status]').textContent=s;
    let current=null,rows=[];
    function edit(row){
      current=row;
      form.querySelector('h3').textContent=row?'Edit entry':news?'Add flash news':'Add a form';
      f.headline.value=row?.title||'';f.details.value=row?.details||'';
      f.document.value='';f.document.required=!news&&!row;
      form.querySelector('.current-file').innerHTML=row?.ext?'Current: '+esc(row.ext.toUpperCase())+' · Choose a file to replace it.'+(news?'<label><input type="checkbox" name="removeFile"> Remove notice</label>':''):'';
      if(news){
        f.photo.value='';
        form.querySelector('.current-photo').innerHTML=row?.photo?'<img width="120" src="'+esc(row.photo)+'" alt="Current photo"><label><input type="checkbox" name="removePhoto"> Remove photo</label>':'';
      }
      [f.starts.value,f.startTime.value='']=format(row?.starts).split('T');
      [f.ends.value,f.endTime.value='']=format(row?.ends).split('T');
      f.visibility.value=row?.published?'live':'draft';
    }
    edit(null);
    form.onreset=e=>{e.preventDefault();edit(null);report('')};
    async function load(){
      rows=await api('/api/board/'+kind+'?admin=1');
      entries.innerHTML=rows.map((r,i)=>'<article data-index="'+i+'"><div><strong>'+esc(r.title)+'</strong><small>'+r.status+' · '+format(r.starts).replace('T',' ')+' IST'+(r.ext?' · '+r.ext.toUpperCase():'')+'</small></div><div class="board-actions"><button>Edit</button><button>'+(r.published?'Unpublish':'Publish')+'</button><button>Delete</button></div></article>').join('')||'<p>No entries yet.</p>';
    }
    const url=row=>'/api/board/'+kind+(row?'/'+row.id:'');
    let busy=false;
    async function run(fn){
      if(busy)return;
      busy=true;report('Saving…');
      const buttons=panel.querySelectorAll('button,input,textarea,select');
      buttons.forEach(b=>b.disabled=true);
      try{await fn();report('Saved.');await load()}catch(e){report(e.message)}
      finally{busy=false;buttons.forEach(b=>b.disabled=false)}
    }
    tab.addEventListener('click',()=>load().catch(e=>report(e.message)));
    form.oninput=()=>report('');
    form.onsubmit=e=>{
      e.preventDefault();
      run(async()=>{
        const doc=f.document.files[0],photo=f.photo?.files[0];
        if(doc?.size>3000000||doc?.size===0)throw Error('Choose a non-empty document up to 3 MB.');
        if(photo?.size>20000000)throw Error('Choose a photo up to 20 MB.');
        const start=instant(f.starts.value,f.startTime.value,'publication');
        const starts=start && format(start)===format(current?.starts)?current.starts:start;
        const ends=instant(f.ends.value,f.endTime.value,'the deadline');
        if(ends && ends<=(starts??Date.now()))throw Error('The end time must be after publication.');
        if(f.visibility.value==='live'&&ends&&ends<=Date.now())throw Error('Choose a future end time to publish.');
        await post(url(current),{title:f.headline.value,details:f.details.value,starts,ends,
          published:f.visibility.value==='live',revision:current?.revision,
          file:doc?{name:doc.name,data:await fileData(doc)}:null,image:await fileData(photo),
          removePhoto:f.removePhoto?.checked,removeFile:f.removeFile?.checked});
        edit(null);
      });
    };
    entries.onclick=e=>{
      const btn=e.target.closest('button');if(!btn)return;
      const row=rows[btn.closest('article').dataset.index];
      if(btn.textContent==='Edit'){edit(row);report('');f.headline.focus();return}
      if(btn.textContent==='Delete'&&!confirm('Delete “'+row.title+'” and its document?'))return;
      run(async()=>{
        if(btn.textContent==='Delete')await api(url(row),{method:'DELETE'});
        else {
          if(!row.published&&row.ends&&row.ends<=Date.now())throw Error('Edit the end time before publishing.');
          await post(url(row),{...row,published:!row.published});
        }
        if(current?.id===row.id)edit(null);
      });
    };
  }
})();
