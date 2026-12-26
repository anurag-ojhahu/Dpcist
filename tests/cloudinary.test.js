'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {cloudinaryStorage}=require('../cloudinary-storage');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const env={CLOUDINARY_CLOUD_NAME:'my-test-cloud',CLOUDINARY_API_KEY:'123',CLOUDINARY_API_SECRET:'test-secret'};

test('only local development without any Cloudinary configuration uses local storage',async()=>{
  assert.equal(cloudinaryStorage({},false),null);
  for (const store of [cloudinaryStorage({},true),cloudinaryStorage({...env,CLOUDINARY_API_SECRET:''},false)]) {
    assert.equal(store.configured,false);
    await assert.rejects(store.upload(Buffer.alloc(1)),{status:503});
  }
});

test('authenticated uploads use unique IDs and allow only DPCIST delivery URLs', async()=>{
  const storage=cloudinaryStorage(env,true,async (url,opts)=>{
    assert.equal(url,'https://api.cloudinary.com/v1_1/my-test-cloud/image/upload');
    assert.equal(opts.redirect,'error');
    assert.equal(opts.method,'POST');
    assert.equal(opts.headers.Authorization,'Basic '+Buffer.from('123:test-secret').toString('base64'));
    assert.equal(opts.body.get('overwrite'),'false');
    assert.equal(opts.body.get('file').type,'image/webp');
    const id=opts.body.get('public_id');
    assert.match(id,/^dpcist\/[a-f0-9]{32}$/);
    return Response.json({public_id:id,secure_url:'https://res.cloudinary.com/my-test-cloud/image/upload/v1234567890/'+id+'.webp'});
  });
  const image=await storage.upload(Buffer.from('test'));
  assert.notEqual(await storage.upload(Buffer.from('test')),image);
  assert.ok(storage.isImage(image));
  assert.ok(!storage.isImage(image.replace('my-test-cloud','other')));
  assert.ok(!storage.isImage(image+'?foo'));
  const js=fs.readFileSync(path.join(__dirname,'../public/site.js'),'utf8');
  const isSitePhoto=vm.runInNewContext('('+js.match(/function isSitePhoto\(src\) \{[\s\S]*?\n\}/)[0]+')');
  assert.ok(isSitePhoto(image));
  assert.ok(isSitePhoto('/uploads/'+'a'.repeat(32)+'.jpg'));
  assert.ok(!isSitePhoto(image.replace('res.cloudinary.com','example.org')));
});

test('failed or unexpected Cloudinary responses never return credentials or a local URL',async()=>{
  for (const request of [
    async()=>{throw Error(env.CLOUDINARY_API_SECRET)},
    async()=>Response.json({error:'test-secret'},{status:401}),
    async()=>Response.json({secure_url:'http://example.org/test.webp'}),
    async(_,opts)=>Response.json({public_id:opts.body.get('public_id'),secure_url:'https://res.cloudinary.com/my-test-cloud/image/upload/v123/dpcist/'+'0'.repeat(32)+'.webp'})
  ]) {
    await assert.rejects(cloudinaryStorage(env,true,request).upload(Buffer.from('test')),
      err=>err.status===502 && !err.message.includes(env.CLOUDINARY_API_SECRET));
  }
});
