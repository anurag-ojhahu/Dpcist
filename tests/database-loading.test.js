'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const {spawnSync}=require('node:child_process');

test('MySQL startup does not load experimental SQLite',()=>{
  const adapter=path.join(__dirname,'..','db-adapter.js');
  const script=`const Module=require('node:module');const original=Module._load;Module._load=function(name,...rest){if(name==='node:sqlite')throw Error('SQLite unexpectedly loaded');return original.call(this,name,...rest)};const {openDatabase}=require(${JSON.stringify(adapter)});openDatabase('/unused').then(()=>process.exit(2),err=>{if(!err.message.includes('Configure the managed MySQL')){console.error(err.message);process.exit(1)}});`;
  const env={...process.env,DPCIST_DB:'mysql',NODE_ENV:'production',MYSQL_URL:'',DB_HOST:'',DB_USER:'',DB_PASSWORD:'',DB_NAME:''};
  const result=spawnSync(process.execPath,['-e',script],{env,encoding:'utf8'});
  assert.equal(result.status,0,result.stderr);
  assert.doesNotMatch(result.stderr,/SQLite is an experimental feature/);
});
