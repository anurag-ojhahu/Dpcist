'use strict';

// Local-first DPCIST server. See README.md before exposing it publicly.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const readline = require('node:readline');
const { Writable } = require('node:stream');
const { openDatabase, createContact, bootstrapSuperadmin } = require('./db-adapter');
const nodemailer = require('nodemailer');
const {sendGatewayNotification}=require('./email-gateway');
const sharp = require('sharp');
const {cloudinaryStorage} = require('./cloudinary-storage');

const ROOT = __dirname;
const isGoDaddy = process.env.DPCIST_HOSTING === 'godaddy' || (!process.env.DPCIST_HOSTING && process.env.NODE_ENV === 'production');
const databaseType = process.env.DPCIST_DB || (isGoDaddy ? 'mysql' : 'sqlite');
function storageDir(name, fallback) {
  const configured=process.env[name];
  if(configured&&!path.isAbsolute(configured))throw Error(name+' must be an absolute path');
  return configured ? path.resolve(configured) : path.join(ROOT,fallback);
}
const DATA = storageDir('DPCIST_DATA_DIR','data');
const UPLOADS = process.env.DPCIST_UPLOADS_DIR ? storageDir('DPCIST_UPLOADS_DIR','uploads') : isGoDaddy ? path.join(ROOT,'public','assets','uploads') : path.join(ROOT,'uploads');
// Database, account and message data must never be placed in a public directory.
const publicDir=path.join(ROOT,'public');
if(DATA===publicDir||DATA.startsWith(publicDir+path.sep))throw Error('DPCIST_DATA_DIR must be outside the public directory');
if(databaseType==='sqlite')fs.mkdirSync(DATA, { recursive: true });
if(fs.existsSync(publicDir)&&fs.existsSync(DATA)){
  const actualData=fs.realpathSync(DATA),actualPublic=fs.realpathSync(publicDir);
  if(actualData===actualPublic||actualData.startsWith(actualPublic+path.sep))throw Error('DPCIST_DATA_DIR must not resolve inside the public directory');
}
const cloudinary = cloudinaryStorage(process.env, isGoDaddy);
if (!cloudinary) fs.mkdirSync(UPLOADS, { recursive: true });
function uploadStorageDiagnostic(){
  const source=process.env.DPCIST_UPLOADS_DIR?'DPCIST_UPLOADS_DIR':isGoDaddy?'GoDaddy default':'local default';
  let exists=false,writable=false;
  try{exists=fs.statSync(UPLOADS).isDirectory();if(exists){fs.accessSync(UPLOADS,fs.constants.W_OK);writable=true}}catch{}
  const assets=path.join(ROOT,'public','assets');
  const relative=path.relative(assets,UPLOADS);
  const underAssets=relative===''||(!relative.startsWith('..'+path.sep)&&relative!=='..'&&!path.isAbsolute(relative));
  const newUploads = !cloudinary ? 'local' : cloudinary.configured ? 'cloudinary' : 'disabled: missing Cloudinary configuration';
  return {newUploads,path:UPLOADS,source,exists,writable,underPublicAssets:underAssets};
}
let db;
async function cardImages(){const row=await db.prepare("SELECT value FROM site_settings WHERE key='hero_card_image'").get();if(!row?.value)return [];try{const value=JSON.parse(row.value);return Array.isArray(value)?value.filter(x=>typeof x==='string'):[]}catch{return [row.value]}}
async function aboutImages(){const row=await db.prepare("SELECT value FROM site_settings WHERE key='about_hero_images'").get();if(!row?.value)return [];try{const value=JSON.parse(row.value);return Array.isArray(value)?value.filter(x=>typeof x==='string'):[]}catch{return []}}
async function gurukulImages(){const row=await db.prepare("SELECT value FROM site_settings WHERE key='gurukul_hero_images'").get();if(!row?.value)return [];try{const value=JSON.parse(row.value);return Array.isArray(value)?value.filter(x=>typeof x==='string'):[]}catch{return []}}

// SMTP credentials stay in the environment. Messages remain in the database,
// and each administrator receives a separate notification without visitor data.
const mailUser=(process.env.GMAIL_USER||'').trim(), mailPass=(process.env.GMAIL_APP_PASSWORD||'').replace(/\s/g,'');
const hostedMail=isGoDaddy&&process.env.DPCIST_EMAIL_ENABLED==='1';
const mailer=!isGoDaddy&&mailUser&&mailPass ? nodemailer.createTransport({service:'gmail',auth:{user:mailUser,pass:mailPass},connectionTimeout:15000,greetingTimeout:15000,socketTimeout:30000}) : null;
let sending=false;
async function processNotifications(){
  if((!mailer&&!hostedMail)||sending)return;
  sending=true;
  try {
    for(let count=0;count<20;count++){
      const row=await db.prepare('SELECT id,recipient,attempts FROM notification_queue WHERE sent_at IS NULL AND next_attempt<=? ORDER BY id LIMIT 1').get(Math.floor(Date.now()/1000));
      if(!row)break;
      try {
        if(hostedMail)await sendGatewayNotification(row.recipient);else await mailer.sendMail({from:mailUser,to:row.recipient,subject:'DPCIST: New contact message',text:'A new message was submitted through the DPCIST website. Sign in to the admin portal to read it.'});
        await db.prepare('UPDATE notification_queue SET sent_at=? WHERE id=?').run(Math.floor(Date.now()/1000),row.id);
      } catch(error) {
        const attempts=row.attempts+1,delay=Math.min(3600,60*2**Math.min(attempts-1,6));
        await db.prepare('UPDATE notification_queue SET attempts=?,next_attempt=? WHERE id=?').run(attempts,Math.floor(Date.now()/1000)+delay,row.id);
        console.error('Contact notification could not be sent; it will be retried. Check the configured email service.');
      }
    }
  } finally {sending=false}
}

const hashToken = token => crypto.createHash('sha256').update(token).digest('hex');
function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  return `${salt.toString('hex')}:${crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 }).toString('hex')}`;
}
function verifyPassword(password, encoded) {
  try {
    const [salt, hash] = encoded.split(':');
    if (!/^[0-9a-f]{32}$/.test(salt) || !/^[0-9a-f]{128}$/.test(hash)) return false;
    const candidate = crypto.scryptSync(password, Buffer.from(salt, 'hex'), 64, { N: 16384, r: 8, p: 1 });
    return crypto.timingSafeEqual(candidate, Buffer.from(hash, 'hex'));
  } catch { return false; }
}
function fail(message, status = 400) { const err = new Error(message); err.status = status; throw err; }
function text(value) { return typeof value === 'string' ? value.trim() : ''; }
function emailValid(value) { return value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value); }
const MIME = { '.html':'text/html; charset=utf-8', '.css':'text/css; charset=utf-8', '.js':'text/javascript; charset=utf-8', '.png':'image/png', '.jpg':'image/jpeg', '.jpeg':'image/jpeg', '.webp':'image/webp', '.ico':'image/x-icon', '.svg':'image/svg+xml' };
function headers(res, status, type, extra = {}) {
  res.writeHead(status, { 'Content-Type': type, 'X-Content-Type-Options':'nosniff', 'X-Frame-Options':'DENY', 'Referrer-Policy':'strict-origin-when-cross-origin', 'Cache-Control':'no-store', ...extra });
}
function json(res, status, value, extra) { headers(res, status, 'application/json; charset=utf-8', extra); res.end(JSON.stringify(value)); }
function staticFile(res, file) {
  let stat;
  try { stat = fs.statSync(file); } catch { headers(res, 404, 'text/plain; charset=utf-8'); return res.end('Not found'); }
  if (!stat.isFile()) { headers(res, 404, 'text/plain; charset=utf-8'); return res.end('Not found'); }
  headers(res, 200, MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', { 'Content-Length':stat.size });
  const stream = fs.createReadStream(file); stream.on('error', () => res.destroy()); stream.pipe(res);
}
async function currentUser(req) {
  const match = /(?:^|;\s*)session=([^;]+)/.exec(req.headers.cookie || '');
  if (!match) return null;
  return db.prepare('SELECT u.id,u.email,u.role FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=? AND s.expires>?').get(hashToken(match[1]), Math.floor(Date.now()/1000));
}
function sameOrigin(req) {
  try { const u = new URL(req.headers.origin); return ['http:', 'https:'].includes(u.protocol) && u.host === req.headers.host; } catch { return false; }
}
async function body(req) {
  const chunks = []; let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 28000000) fail('Request too large or empty', 413);
    chunks.push(chunk);
  }
  if (!size) fail('Request too large or empty');
  try { const data = JSON.parse(Buffer.concat(chunks).toString('utf8')); if (!data || typeof data !== 'object' || Array.isArray(data)) throw Error(); return data; }
  catch { fail('Invalid request'); }
}
async function saveImage(encoded) {
  if (typeof encoded !== 'string' || !encoded.length || encoded.length > 26666668 || encoded.length % 4 !== 0 || /[^A-Za-z0-9+/=]/.test(encoded)) fail('Please choose a valid image under 20 MB.');
  const data = Buffer.from(encoded, 'base64');
  if (data.toString('base64') !== encoded) fail('Please choose a valid image under 20 MB.');
  if (data.length > 20000000) fail('Image must be under 20 MB.');
  let ext;
  if (data.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) ext = 'png';
  else if (data.subarray(0, 3).equals(Buffer.from([255,216,255]))) ext = 'jpg';
  else if (data.subarray(0, 4).toString() === 'RIFF' && data.subarray(8, 12).toString() === 'WEBP') ext = 'webp';
  else fail('Please choose a PNG, JPEG or WebP image.');
  let processed;
  try {
    const photo=sharp(data,{limitInputPixels:40000000,failOn:'error'}).rotate();
    processed=await (cloudinary
      ? photo.resize(2400,2400,{fit:'inside',withoutEnlargement:true}).webp({quality:85})
      : photo.toFormat(ext==='jpg'?'jpeg':ext)).toBuffer();
  }
  catch { fail('The image could not be decoded or is too large. Please choose another image.'); }
  if (cloudinary) {
    if (processed.length>10000000) fail('Please choose a smaller image. The optimized photo exceeds 10 MB.');
    return cloudinary.upload(processed);
  }
  if(processed.length>20000000)fail('The processed image is too large. Please choose a smaller image.');
  const filename = `${crypto.randomBytes(16).toString('hex')}.${ext}`;
  fs.writeFileSync(path.join(UPLOADS, filename), processed, { flag:'wx' });
  return '/uploads/' + filename;
}
async function insertWithImage(image, insert) {
  try { await insert(); } catch (err) {
    // A failed database acknowledgement does not prove the write was rolled back.
    // Keep remote copies for recovery; never unlink a local namesake.
    if (image?.startsWith('/uploads/')) {
      try { fs.unlinkSync(path.join(UPLOADS, path.basename(image))); } catch {}
    }
    throw err;
  }
}
const attempts = new Map();
function checkAttempts(ip) {
  const now = Date.now();
  for (const [key, times] of attempts) if (!times.some(t => now - t < 600000)) attempts.delete(key);
  const recent = (attempts.get(ip) || []).filter(t => now - t < 600000);
  if (recent.length >= 10) fail('Too many attempts. Try again later.', 429);
  recent.push(now); attempts.set(ip, recent);
}
const cookieSecure = (isGoDaddy || process.env.SECURE_COOKIE === '1') ? '; Secure' : '';
async function handle(req, res) {
  const pathname = new URL(req.url, 'http://localhost').pathname;
  if(pathname.startsWith('/api/board/'))return require('./board').board(req,res,pathname,{db,currentUser,sameOrigin,body,saveImage,json,headers});
  if (req.method === 'GET') {
    if (pathname === '/api/posts') return json(res, 200, await db.prepare('SELECT * FROM posts ORDER BY id DESC').all());
    if (pathname === '/api/hero') return json(res, 200, await db.prepare('SELECT * FROM hero_images ORDER BY id DESC').all());
    if (pathname === '/api/hero-card') {const images=await cardImages();return json(res,200,{image:images[0]||null,images});}
    if (pathname === '/api/about-hero') return json(res,200,{images:await aboutImages()});
    if (pathname === '/api/gurukul-hero') return json(res,200,{images:await gurukulImages()});
    if (pathname === '/api/gurukul-panel') {const row=await db.prepare('SELECT value FROM site_settings WHERE key=?').get('gurukul_panel_image');return json(res,200,{image:row?.value||null});}
    if (pathname === '/api/testimonials') {const rows=await db.prepare('SELECT key,value FROM site_settings WHERE key LIKE ? ORDER BY key DESC').all('testimonial:%');return json(res,200,rows.map(row=>{try{return {...JSON.parse(row.value),id:row.key.slice(12)}}catch{return null}}).filter(Boolean));}
    if (pathname === '/api/site-settings') { const row=await db.prepare("SELECT value FROM site_settings WHERE key='site_settings'").get(); return json(res,200,row ? JSON.parse(row.value) : {}); }
    if (pathname === '/api/contact-email') {const row=await db.prepare('SELECT value FROM site_settings WHERE key=?').get('contact_email');return json(res,200,{email:row?.value||'yapungdolo@gmail.com'});}
    if (pathname === '/api/page-content') { const page=new URL(req.url,'http://localhost').searchParams.get('page'); if(!/^(home|about|gurukul|updates|gallery|involved|contact)$/.test(page||'')) return json(res,400,{error:'Invalid page'}); const row=await db.prepare("SELECT value FROM site_settings WHERE key=?").get('page_content:'+page); return json(res,200,row?JSON.parse(row.value):{text:{},images:{}}); }
    if (pathname === '/api/me') { const user = await currentUser(req); return user ? json(res, 200, user) : json(res, 401, {error:'Please sign in'}); }
    if (pathname === '/api/messages' || pathname === '/api/users') {
      const user = await currentUser(req);
      if (!user || (pathname === '/api/users' && user.role !== 'superadmin')) return json(res, 403, {error:'Access denied'});
      return json(res, 200, pathname === '/api/users' ? await db.prepare('SELECT id,email,role FROM users ORDER BY id DESC').all() : await db.prepare('SELECT * FROM messages ORDER BY id DESC').all());
    }
    if (pathname.startsWith('/api/')) return json(res, 404, {error:'Not found'});
    if (pathname.startsWith('/uploads/')) {
      const filename = pathname.slice('/uploads/'.length);
      if (!/^[a-f0-9]{32}\.(png|jpg|webp)$/.test(filename)) { headers(res, 404, 'text/plain'); return res.end('Not found'); }
      return staticFile(res, path.join(UPLOADS, filename));
    }
    const filename = pathname === '/' ? 'index.html' : pathname === '/admin' ? 'admin.html' : pathname.slice(1);
    if (!filename || filename.includes('/') || filename.includes('..')) { headers(res, 404, 'text/plain'); return res.end('Not found'); }
    return staticFile(res, path.join(ROOT, 'public', filename));
  }
  if (!['POST','DELETE'].includes(req.method)) return json(res, 405, {error:'Method not allowed'});
  if (!sameOrigin(req)) return json(res, 403, {error:'Invalid request origin'});
  if (req.method === 'DELETE') {
    const user = await currentUser(req); if (!user) return json(res, 401, {error:'Please sign in'});
    if(pathname==='/api/gurukul-panel'){await db.prepare('DELETE FROM site_settings WHERE key=?').run('gurukul_panel_image');return json(res,200,{ok:true});}
    const testimonialDelete=/^\/api\/testimonials\/([a-f0-9]{40})$/.exec(pathname);
    if(testimonialDelete){const result=await db.prepare('DELETE FROM site_settings WHERE key=?').run('testimonial:'+testimonialDelete[1]);return result.changes?json(res,200,{ok:true}):json(res,404,{error:'Testimonial not found.'});}
    if (pathname === '/api/hero-card') { await db.prepare("DELETE FROM site_settings WHERE key='hero_card_image'").run(); return json(res, 200, {ok:true}); }
    const match = /^\/api\/(posts|messages|users|hero)\/(\d+)$/.exec(pathname);
    if (!match) return json(res, 404, {error:'Not found'});
    const [,type,id] = match;
    if (type === 'users' && user.role !== 'superadmin') return json(res, 403, {error:'Access denied'});
    const queries = { users:"DELETE FROM users WHERE id=? AND role='admin'", posts:'DELETE FROM posts WHERE id=?', messages:'DELETE FROM messages WHERE id=?', hero:'DELETE FROM hero_images WHERE id=?' };
    await db.prepare(queries[type]).run(id); return json(res, 200, {ok:true});
  }
  const b = await body(req);
  if (pathname === '/api/bootstrap') {
    checkAttempts(req.socket.remoteAddress || 'unknown');
    const secret=process.env.DPCIST_SETUP_SECRET || '', supplied=typeof b.secret==='string'?b.secret:'';
    if(secret.length<32 || supplied.length>512 || !crypto.timingSafeEqual(crypto.createHash('sha256').update(secret).digest(),crypto.createHash('sha256').update(supplied).digest())) return json(res,403,{error:'Setup unavailable or invalid setup secret.'});
    const email=text(b.email).toLowerCase(),password=typeof b.password==='string'?b.password:'';
    if(!emailValid(email)||password.length<12||password.length>256) return json(res,400,{error:'Enter a valid email and a password between 12 and 256 characters.'});
    try {await bootstrapSuperadmin(db,email,hashPassword(password));} catch(e) {if(e.message==='Setup unavailable')return json(res,403,{error:'Setup unavailable or invalid setup secret.'});throw e;}
    return json(res,201,{ok:true});
  }
  if (pathname === '/api/login') {
    const ip = req.socket.remoteAddress || 'unknown'; checkAttempts(ip);
    const user = await db.prepare('SELECT * FROM users WHERE email=?').get(text(b.email).toLowerCase());
    if (!user || !verifyPassword(typeof b.password === 'string' ? b.password : '', user.password)) return json(res, 401, {error:'Invalid email or password'});
    attempts.delete(ip); const token = crypto.randomBytes(32).toString('base64url');
    await db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(hashToken(token), user.id, Math.floor(Date.now()/1000)+28800);
    return json(res, 200, {role:user.role}, {'Set-Cookie':`session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800${cookieSecure}`});
  }
  if (pathname === '/api/contact') {
    const name = text(b.name), email = text(b.email), message = text(b.message);
    if (name.length < 1 || name.length > 100 || !emailValid(email) || message.length < 5 || message.length > 4000) fail('Please enter a valid name, email and message.');
    await createContact(db,name,email,message,emailValid);
    setImmediate(()=>processNotifications().catch(()=>console.error('Notification processing failed; it will be retried.')));
    return json(res, 201, {ok:true});
  }
  const user = await currentUser(req); if (!user) return json(res, 401, {error:'Please sign in'});
  if(pathname==='/api/contact-email'){const email=text(b.email);if(!emailValid(email))fail('Enter a valid email address.');await db.prepare('INSERT INTO site_settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run('contact_email',email);return json(res,200,{ok:true});}
  if(pathname==='/api/gurukul-panel'){if(!b.image)fail('Please choose an image.');const image=await saveImage(b.image);await insertWithImage(image,()=>db.prepare('INSERT INTO site_settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run('gurukul_panel_image',image));return json(res,201,{ok:true});}
  if(pathname==='/api/testimonials'){
    const name=text(b.name),role=text(b.role),quote=text(b.quote);
    if(!name||name.length>100||role.length>150||!quote||quote.length>1500)fail('Enter a name and testimonial (up to 1,500 characters).');
    const image=b.image?await saveImage(b.image):null;
    const id=Date.now().toString(16).padStart(12,'0')+crypto.randomBytes(14).toString('hex');
    await insertWithImage(image,()=>db.prepare('INSERT INTO site_settings(key,value) VALUES(?,?)').run('testimonial:'+id,JSON.stringify({name,role,quote,image})));
    return json(res,201,{ok:true,id});
  }
  const testimonialEdit=/^\/api\/testimonials\/([a-f0-9]{40})\/edit$/.exec(pathname);
  if(testimonialEdit){
    const name=text(b.name),role=text(b.role),quote=text(b.quote);
    if(!name||name.length>100||role.length>150||!quote||quote.length>1500)fail('Enter a name and testimonial (up to 1,500 characters).');
    if(b.removeImage!==undefined&&typeof b.removeImage!=='boolean')fail('Invalid photo option.');
    if(b.removeImage&&b.image)fail('Choose either a replacement photo or remove the photo.');
    const key='testimonial:'+testimonialEdit[1],row=await db.prepare('SELECT value FROM site_settings WHERE key=?').get(key);
    if(!row)return json(res,404,{error:'Testimonial not found.'});
    const old=JSON.parse(row.value),newImage=b.image?await saveImage(b.image):null,image=b.removeImage?null:(newImage||old.image||null);
    await insertWithImage(newImage,()=>db.prepare('UPDATE site_settings SET value=? WHERE key=?').run(JSON.stringify({name,role,quote,image}),key));
    return json(res,200,{ok:true});
  }
  if (pathname === '/api/page-image/remove') {
    if (!/^(home|about|gurukul|updates|gallery|involved|contact)$/.test(b.page||'') || !/^[0-9.]+$/.test(b.key||'')) fail('Invalid page or image.');
    const key='page_content:'+b.page, row=await db.prepare('SELECT value FROM site_settings WHERE key=?').get(key);
    if (!row) return json(res,404,{error:'Image not found.'});
    const content=JSON.parse(row.value);
    if (!content.images || !Object.hasOwn(content.images,b.key)) return json(res,404,{error:'Image not found.'});
    delete content.images[b.key];
    await db.prepare('UPDATE site_settings SET value=? WHERE key=?').run(JSON.stringify(content),key);
    return json(res,200,{ok:true});
  }
  if (pathname === '/api/page-image') { if(user.role!=='superadmin')return json(res,403,{error:'Superadmin access required'}); if(!b.image)fail('Please choose an image.'); return json(res,201,{image:await saveImage(b.image)}); }
  if (pathname === '/api/page-content') {
    if(user.role!=='superadmin')return json(res,403,{error:'Superadmin access required'});
    if(!/^(home|about|gurukul|updates|gallery|involved|contact)$/.test(b.page||''))fail('Invalid page');
    const clean={text:{},images:{}};
    for(const type of ['text','images']){const values=b[type];if(!values||typeof values!=='object'||Array.isArray(values)||Object.keys(values).length>500)fail('Invalid page content');for(const [key,value] of Object.entries(values)){if(!/^[0-9.]+$/.test(key)||key.length>150||typeof value!=='string'||value.length>(type==='text'?3000:255))fail('Invalid page content');if(type==='images'&&!/^\/uploads\/[a-f0-9]{32}\.(png|jpg|webp)$/.test(value)&&!cloudinary?.isImage(value))fail('Invalid image');clean[type][key]=value}}
    await db.prepare("INSERT INTO site_settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run('page_content:'+b.page,JSON.stringify(clean));return json(res,200,{ok:true});
  }
  if (pathname === '/api/site-settings') {
    if (user.role !== 'superadmin') return json(res,403,{error:'Superadmin access required'});
    const clean={};
    for(const field of ['primary','accent']){if(typeof b[field]!=='string'||!/^#[0-9a-fA-F]{6}$/.test(b[field])) fail('Choose valid colours.');clean[field]=b[field];}
    for(const field of ['footerDescription','location','email']){if(typeof b[field]!=='string'||b[field].length>300) fail('Invalid footer details.');clean[field]=b[field].trim();}
    if(clean.email&&!emailValid(clean.email)) fail('Enter a valid footer email.');
    await db.prepare("INSERT INTO site_settings(key,value) VALUES('site_settings',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(JSON.stringify(clean));return json(res,200,{ok:true});
  }
  if (pathname === '/api/logout') {
    const match = /(?:^|;\s*)session=([^;]+)/.exec(req.headers.cookie || ''); if (match) await db.prepare('DELETE FROM sessions WHERE token=?').run(hashToken(match[1]));
    return json(res, 200, {ok:true}, {'Set-Cookie':`session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${cookieSecure}`});
  }
  if (pathname === '/api/hero') {
    const title = text(b.title); if (!title || title.length > 150 || !b.image) fail('Please provide a photo and description.');
    const image = await saveImage(b.image); await insertWithImage(image, () => db.prepare('INSERT INTO hero_images(title,image) VALUES(?,?)').run(title,image));
    return json(res, 201, {ok:true});
  }
  if (pathname === '/api/hero-card') {
    if (!b.image) fail('Please choose an image.');
    const images=await cardImages();
    if(images.length>=30)fail('Maximum 30 images.');
    const image = await saveImage(b.image);
    images.push(image);
    await insertWithImage(image, () => db.prepare("INSERT INTO site_settings(key,value) VALUES('hero_card_image',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(JSON.stringify(images)));
    return json(res, 201, {ok:true});
  }
  if(pathname==='/api/hero-card/remove'){const images=await cardImages();if(typeof b.image!=='string'||!images.includes(b.image))fail('Image not found.');await db.prepare("INSERT INTO site_settings(key,value) VALUES('hero_card_image',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(JSON.stringify(images.filter(x=>x!==b.image)));return json(res,200,{ok:true});}
  if(pathname==='/api/about-hero'){if(!b.image)fail('Please choose an image.');const images=await aboutImages();if(images.length>=30)fail('Maximum 30 images.');const image=await saveImage(b.image);images.push(image);await insertWithImage(image,()=>db.prepare("INSERT INTO site_settings(key,value) VALUES('about_hero_images',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(JSON.stringify(images)));return json(res,201,{ok:true});}
  if(pathname==='/api/about-hero/remove'){const images=await aboutImages();if(typeof b.image!=='string'||!images.includes(b.image))fail('Image not found.');await db.prepare("INSERT INTO site_settings(key,value) VALUES('about_hero_images',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(JSON.stringify(images.filter(x=>x!==b.image)));return json(res,200,{ok:true});}
  if(pathname==='/api/gurukul-hero'){if(!b.image)fail('Please choose an image.');const images=await gurukulImages();if(images.length>=30)fail('Maximum 30 images.');const image=await saveImage(b.image);images.push(image);await insertWithImage(image,()=>db.prepare("INSERT INTO site_settings(key,value) VALUES('gurukul_hero_images',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(JSON.stringify(images)));return json(res,201,{ok:true});}
  if(pathname==='/api/gurukul-hero/remove'){const images=await gurukulImages();if(typeof b.image!=='string'||!images.includes(b.image))fail('Image not found.');await db.prepare("INSERT INTO site_settings(key,value) VALUES('gurukul_hero_images',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(JSON.stringify(images.filter(x=>x!==b.image)));return json(res,200,{ok:true});}
  if (pathname === '/api/posts') {
    const title = text(b.title), description = text(b.body), category = b.category;
    if (title.length > 150 || description.length > 5000 || !['gallery','update'].includes(category)) fail('Invalid title, description or category.');
    if (!title && !description && !b.image) fail('Please add a photo or some text.');
    if (category === 'gallery' && !b.image) fail('Please select an image for the gallery.');
    const image = b.image ? await saveImage(b.image) : null;
    await insertWithImage(image, () => db.prepare('INSERT INTO posts(title,body,image,category) VALUES(?,?,?,?)').run(title,description,image,category));
    return json(res, 201, {ok:true});
  }
  const postEdit = /^\/api\/posts\/(\d+)\/edit$/.exec(pathname);
  if (postEdit) {
    const title=text(b.title), description=text(b.body);
    if (typeof b.title!=='string' || typeof b.body!=='string' || title.length>150 || description.length>5000) fail('Invalid title or description.');
    const existing=await db.prepare('SELECT * FROM posts WHERE id=?').get(postEdit[1]);
    if (!existing) return json(res,404,{error:'Post not found.'});
    if (!title && !description && !existing.image) fail('Please add some text.');
    await db.prepare('UPDATE posts SET title=?,body=? WHERE id=?').run(title,description,postEdit[1]);
    return json(res,200,{ok:true});
  }
  const postImageRemove = /^\/api\/posts\/(\d+)\/remove-image$/.exec(pathname);
  if (postImageRemove) {
    const existing=await db.prepare('SELECT * FROM posts WHERE id=?').get(postImageRemove[1]);
    if (!existing || !existing.image) return json(res,404,{error:'Photo not found.'});
    if (existing.category==='gallery' || (!existing.title && !existing.body)) {
      await db.prepare('DELETE FROM posts WHERE id=?').run(postImageRemove[1]);
    } else {
      await db.prepare('UPDATE posts SET image=NULL WHERE id=?').run(postImageRemove[1]);
    }
    return json(res,200,{ok:true});
  }
  if (pathname === '/api/users' && user.role === 'superadmin') {
    const email = text(b.email).toLowerCase(), password = typeof b.password === 'string' ? b.password : '';
    if (!emailValid(email) || password.length < 12) fail('Enter a valid email and a password of at least 12 characters.');
    try { await db.prepare('INSERT INTO users(email,password,role) VALUES(?,?,?)').run(email,hashPassword(password),'admin'); }
    catch (err) { if ((err.code === 'ERR_SQLITE_ERROR' && /UNIQUE constraint failed/.test(err.message)) || err.code === 'ER_DUP_ENTRY') fail('An account with that email already exists.'); throw err; }
    return json(res, 201, {ok:true});
  }
  return json(res, 404, {error:'Not found'});
}

async function askPassword(rl, label, output) {
  output.muted = false; process.stdout.write(label); output.muted = true;
  const answer = await new Promise(resolve => rl.question('', resolve)); output.muted = false; process.stdout.write('\n'); return answer;
}
async function createSuperadmin() {
  if (await db.prepare("SELECT 1 FROM users WHERE role='superadmin'").get()) throw Error('A superadmin already exists. Use the portal to manage administrators.');
  const output = new Writable({ write(chunk, encoding, callback) { if (!this.muted) process.stdout.write(chunk, encoding); callback(); } });
  const rl = readline.createInterface({input:process.stdin, output, terminal:process.stdin.isTTY});
  try {
    const email = text(await new Promise(resolve => rl.question('Superadmin email: ', resolve))).toLowerCase();
    const password = await askPassword(rl, 'Password (at least 12 characters): ', output);
    const confirm = await askPassword(rl, 'Confirm password: ', output);
    if (!emailValid(email) || password.length < 12 || password !== confirm) throw Error('Invalid email, short password, or passwords do not match.');
    await db.prepare("INSERT INTO users(email,password,role) VALUES(?,?,'superadmin')").run(email, hashPassword(password));
    console.log('Superadmin created.');
  } finally { rl.close(); }
}
async function main(){
  if(isGoDaddy && databaseType!=='mysql') throw Error('GoDaddy hosting requires MySQL.');
  db=await openDatabase(DATA);
  if (process.argv[2] === 'create-superadmin') {try{await createSuperadmin()}finally{if(db.pool)await db.pool.end();else db.close()}return}
  if (process.argv[2]) throw Error('Usage: node server.js [create-superadmin]');
  const port = Number(process.env.PORT || 8000), host = process.env.HOST || (isGoDaddy?'0.0.0.0':'127.0.0.1');
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('Invalid PORT');
  const server = http.createServer((req,res) => { handle(req,res).catch(err => { if (res.headersSent) return res.destroy(); if (!err.status) console.error('Request failed:', err.message); json(res,err.status || 500,{error:err.status ? err.message : 'Server error. Please try again.'}); }); });
  server.on('error', err => { console.error('Unable to start server:', err.message); process.exitCode = 1; });
  server.listen(port, host, () => {console.log(`Open http://localhost:${port} | Admin: http://localhost:${port}/admin`);console.log('Upload storage diagnostic:',JSON.stringify(uploadStorageDiagnostic()));if(!mailer&&!hostedMail)console.warn('Email notifications are not configured. Contact messages will remain queued.');processNotifications().catch(()=>console.error('Notification processing failed; it will be retried.'));});
  setInterval(()=>processNotifications().catch(()=>console.error('Notification processing failed; it will be retried.')),30000).unref();
}
main().catch(err=>{console.error('Startup failed:',err.message);process.exitCode=1});
