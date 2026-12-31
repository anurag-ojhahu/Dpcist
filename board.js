'use strict';
const {randomUUID}=require('node:crypto');
const sharp=require('sharp');
const formats={
  png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',
  pdf:'application/pdf',
  doc:'application/msword',
  docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
};
function reject(message,status=400){throw Object.assign(Error(message),{status})}
async function documentFile(file){
  if(typeof file?.data!=='string'||file.data.length>4000000)reject('Choose a document up to 3 MB.');
  const bytes=Buffer.from(file.data,'base64');
  const ext=String(file.name).split('.').pop().toLowerCase();
  let valid=false;
  if(['png','jpg','jpeg'].includes(ext)){
    try{
      const image=sharp(bytes,{limitInputPixels:40000000,failOn:'error'});
      const {format}=await image.metadata();
      if(format===(ext==='jpg'?'jpeg':ext)){
        await image.resize(1,1).raw().toBuffer();
        valid=true;
      }
    }catch{ /* Reject unreadable images below. */ }
  }else valid=ext==='pdf' ? bytes.subarray(0,5).toString()==='%PDF-' && bytes.subarray(-1024).includes('%%EOF') :
    (ext==='docx' ? bytes.length>=4 && bytes.readUInt32BE(0)===0x504b0304 && bytes.includes('word/document.xml') && bytes.includes('[Content_Types].xml') && !bytes.includes('vbaProject.bin') :
    ext==='doc' && bytes.subarray(0,8).equals(Buffer.from('d0cf11e0a1b11ae1','hex')) && bytes.includes(Buffer.from('WordDocument','utf16le')));
  if(!valid||bytes.toString('base64')!==file.data)reject('Choose a valid PDF, DOC, DOCX, PNG, JPG or JPEG file.');
  return {ext,bytes};
}
const columns='id,kind,title,details,photo,ext,starts,ends,published,revision';
function status(row,now){
  if(!row.published)return 'Draft';
  if(row.starts>now)return 'Scheduled';
  if(row.ends && row.ends<=now)return 'Expired';
  return 'Published';
}
async function board(req,res,pathname,{db,currentUser,sameOrigin,body,saveImage,json,headers}){
  const route=/^\/api\/board\/(news|forms)(?:\/([a-f0-9-]{36})(\/(?:download|view))?)?$/.exec(pathname);
  if(!route)reject('Not found',404);
  const [,kind,id,action]=route;
  const now=Date.now();
  const reply=(value,code=200)=>json(res,code,value);
  if(req.method==='GET' && action){
    const row=await db.prepare('SELECT title,ext,document_bytes FROM bulletin WHERE kind=? AND id=? AND published=1 AND starts<=? AND (ends IS NULL OR ends>?)').get(kind,id,now,now);
    if(!row?.ext)reject('Download unavailable.',404);
    const view=action==='/view';
    if(view && ['doc','docx'].includes(row.ext))return require('./word-preview')(res,headers,row);
    const filename=(row.title.replace(/[^a-z0-9]+/gi,'-').slice(0,80)||kind)+'.'+row.ext;
    headers(res,200,formats[row.ext],{'Content-Disposition':(view?'inline':'attachment')+'; filename="'+filename+'"','Content-Length':row.document_bytes.length,'Content-Security-Policy':view?"default-src 'none'; object-src 'self'":"default-src 'none'; sandbox"});
    return res.end(Buffer.from(row.document_bytes));
  }
  if(action)reject('Method not allowed',405);
  if(req.method==='GET'&&!id){
    const query=new URL(req.url,'http://localhost').searchParams;
    const admin=query.has('admin');
    if(admin&&!await currentUser(req))reject('Please sign in',401);
    let sql='SELECT '+columns+' FROM bulletin WHERE kind=?';
    const args=[kind];
    if(!admin){
      sql+=' AND published=1 AND starts<=?';args.push(now);
      if(kind==='forms'||!query.has('archive')){sql+=' AND (ends IS NULL OR ends>?)';args.push(now)}
    }
    const rows=await db.prepare(sql+' ORDER BY starts DESC,id DESC').all(...args);
    return reply(rows.map(row=>({...row,status:status(row,now)})));
  }
  if(!['POST','DELETE'].includes(req.method))reject('Method not allowed',405);
  if(!sameOrigin(req))reject('Invalid request origin',403);
  if(!await currentUser(req))reject('Please sign in',401);
  const old=id?await db.prepare('SELECT '+columns+' FROM bulletin WHERE id=? AND kind=?').get(id,kind):null;
  if(id&&!old)reject('Entry not found',404);
  if(req.method==='DELETE'){
    if(!id)reject('Select an entry.');
    await db.prepare('DELETE FROM bulletin WHERE id=? AND kind=?').run(id,kind);
    return reply({ok:true});
  }
  const b=await body(req);
  if(typeof b.title!=='string'||!b.title.trim()||b.title.length>150||typeof b.details!=='string'||b.details.length>5000||typeof b.published!=='boolean')reject('Check the title and description.');
  const starts=b.starts??now,ends=b.ends??null;
  const validDate=n=>Number.isSafeInteger(n)&&n>0&&n<253402300800000;
  if(!validDate(starts)||(ends!==null&&(!validDate(ends)||ends<=starts)))reject('The end time must be after publication.');
  if(b.image&&kind!=='news')reject('Only news supports photographs.');
  const file=b.file?await documentFile(b.file):null;
  const ext=file?.ext||(b.removeFile?null:old?.ext||null);
  if(kind==='forms'&&!ext)reject('Choose a form to download.');
  if(old&&b.revision!==old.revision)reject('This entry changed. Reload before editing.',409);
  const photo=b.image?await saveImage(b.image):b.removePhoto?null:old?.photo||null;
  const values=[b.title.trim(),b.details.trim(),photo,ext,starts,ends,Number(b.published),randomUUID()];
  if(old){
    let sql='UPDATE bulletin SET title=?,details=?,photo=?,ext=?,starts=?,ends=?,published=?,revision=?';
    if(file||b.removeFile){sql+=',document_bytes=?';values.push(file?.bytes||null)}
    const result=await db.prepare(sql+' WHERE id=? AND revision=?').run(...values,id,old.revision);
    if(!result.changes)reject('This entry changed. Please reload.',409);
    return reply({ok:true});
  }
  const newId=randomUUID();
  await db.prepare('INSERT INTO bulletin('+columns+',document_bytes) VALUES(?,?,?,?,?,?,?,?,?,?,?)').run(newId,kind,...values,file?.bytes||null);
  return reply({id:newId},201);
}
module.exports={board};
