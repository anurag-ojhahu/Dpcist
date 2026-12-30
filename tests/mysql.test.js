'use strict';
const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const os=require('node:os');const path=require('node:path');const crypto=require('node:crypto');const net=require('node:net');const {spawn}=require('node:child_process');const mysql=require('mysql2/promise');
const url=process.env.DPCIST_TEST_MYSQL_URL;
if(url){const u=new URL(url);if(!['127.0.0.1','localhost'].includes(u.hostname)||!/^\/dpcist_test(?:_|$)/.test(u.pathname))throw Error('MySQL tests require a disposable local dpcist_test database')}
test('MySQL backend supports the complete admin and publishing workflow',{skip:!url},async()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'dpcist-mysql-test-'));for(const name of ['server.js','db-adapter.js','email-gateway.js','cloudinary-storage.js','board.js'])fs.copyFileSync(path.join(__dirname,'..',name),path.join(root,name));fs.mkdirSync(path.join(root,'public'));fs.writeFileSync(path.join(root,'public','index.html'),'test');
  const port=await new Promise(resolve=>{const s=net.createServer().listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>resolve(p))})});
  const base=`http://127.0.0.1:${port}`,child=spawn(process.execPath,[path.join(root,'server.js')],{env:{...process.env,CLOUDINARY_CLOUD_NAME:'',CLOUDINARY_API_KEY:'',CLOUDINARY_API_SECRET:'',DPCIST_HOSTING:'',PORT:String(port),NODE_PATH:path.join(__dirname,'..','node_modules'),NODE_ENV:'test',DPCIST_DB:'mysql',MYSQL_URL:url,GMAIL_USER:'',GMAIL_APP_PASSWORD:'',DPCIST_DATA_DIR:'',DPCIST_UPLOADS_DIR:''},stdio:['ignore','pipe','pipe']});let errors='';child.stderr.on('data',d=>errors+=d);
  let conn;
  async function req(endpoint,method='GET',data,cookie){const r=await fetch(base+endpoint,{method,headers:{...(method==='GET'?{}:{Origin:base,'Content-Type':'application/json'}),...(cookie?{Cookie:cookie}:{})},...(data?{body:JSON.stringify(data)}:{})});const body=await r.json();return {status:r.status,body,cookie:r.headers.get('set-cookie')?.split(';')[0]}}
  try{
    let ready=false;for(let i=0;i<100;i++){try{await fetch(base);ready=true;break}catch{if(child.exitCode!==null)break;await new Promise(r=>setTimeout(r,100))}}assert.ok(ready,errors);
    conn=await mysql.createConnection(url);const salt=Buffer.from('00112233445566778899aabbccddeeff','hex'),hash=crypto.scryptSync('original-password',salt,64,{N:16384,r:8,p:1}).toString('hex');
    await conn.execute('INSERT INTO users(email,password,role) VALUES(?,?,?)',['owner@example.org',salt.toString('hex')+':'+hash,'superadmin']);
    const login=await req('/api/login','POST',{email:'owner@example.org',password:'original-password'});assert.equal(login.status,200);const session=login.cookie;
    assert.equal((await req('/api/me','GET',null,session)).body.role,'superadmin');
    const png=(await require('sharp')({create:{width:2,height:2,channels:3,background:'#57916b'}}).png().toBuffer()).toString('base64');
    assert.equal((await req('/api/hero','POST',{title:'Background',image:png},session)).status,201);const hero=await req('/api/hero');assert.equal(hero.body[0].title,'Background');
    assert.equal((await req('/api/hero-card','POST',{image:png},session)).status,201);assert.match((await req('/api/hero-card')).body.image,/^\/uploads\//);
    assert.equal((await req('/api/posts','POST',{title:'News',body:'Body',category:'update'},session)).status,201);assert.equal((await req('/api/posts')).body[0].title,'News');
    const content={page:'home',text:{'1.2.3':'Welcome'},images:{}};assert.equal((await req('/api/page-content','POST',content,session)).status,200);assert.equal((await req('/api/page-content?page=home')).body.text['1.2.3'],'Welcome');
    assert.equal((await req('/api/users','POST',{email:'admin@example.org',password:'administrator-password'},session)).status,201);
    const admin=await req('/api/login','POST',{email:'admin@example.org',password:'administrator-password'});assert.equal((await req('/api/users','GET',null,admin.cookie)).status,403);
    assert.equal((await req('/api/contact','POST',{name:'Visitor',email:'visitor@example.org',message:'Hello there'})).status,201);assert.equal((await req('/api/messages','GET',null,session)).body[0].message,'Hello there');
    const [queue]=await conn.execute('SELECT count(*) AS n FROM notification_queue WHERE sent_at IS NULL');assert.equal(queue[0].n,2);
    assert.equal((await req('/api/hero/'+hero.body[0].id,'DELETE',null,session)).status,200);assert.equal((await req('/api/logout','POST',{},session)).status,200);assert.equal((await req('/api/me','GET',null,session)).status,401);
  }finally{if(conn)await conn.end();if(child.exitCode===null){child.kill();await new Promise(resolve=>child.once('exit',resolve))}fs.rmSync(root,{recursive:true,force:true})}
});
