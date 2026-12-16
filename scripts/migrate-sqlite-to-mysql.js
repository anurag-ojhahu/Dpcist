'use strict';
// Explicit, one-way copy. Never overwrites a populated target database.
const fs=require('node:fs');const path=require('node:path');const {DatabaseSync}=require('node:sqlite');const {openDatabase}=require('../db-adapter');
const root=path.resolve(__dirname,'..'),source=process.env.DPCIST_SOURCE_DB||path.join(root,'data','trust.db'),uploads=process.env.DPCIST_SOURCE_UPLOADS||path.join(root,'uploads');
const tables={users:['id','email','password','role'],posts:['id','title','body','image','category','created'],messages:['id','name','email','message','created'],hero_images:['id','title','image','created'],site_settings:['key','value'],notification_queue:['id','message_id','recipient','attempts','next_attempt','sent_at']};
async function main(){
  if(!fs.existsSync(source))throw Error('Source SQLite database does not exist. Set DPCIST_SOURCE_DB to an existing backup.');
  const sourceDb=new DatabaseSync(source,{readOnly:true});
  try{
    sourceDb.exec('BEGIN');const available=new Set(sourceDb.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(r=>r.name));
    for(const t of ['users','posts','messages','hero_images'])if(!available.has(t))throw Error('Source database is missing required table: '+t);
    const records={};for(const [table,cols] of Object.entries(tables))records[table]=available.has(table)?sourceDb.prepare(`SELECT ${cols.map(c=>'"'+c+'"').join(',')} FROM "${table}"`).all():[];
    const imagePaths=[];for(const table of ['posts','hero_images'])for(const row of records[table])if(row.image)imagePaths.push(row.image);
    for(const row of records.site_settings){try{const value=JSON.parse(row.value);if(['hero_card_image','about_hero_images'].includes(row.key)&&Array.isArray(value))imagePaths.push(...value);if(value&&value.images&&typeof value.images==='object')imagePaths.push(...Object.values(value.images))}catch{if(row.key==='hero_card_image')imagePaths.push(row.value)}}
    const missing=imagePaths.filter(image=>typeof image!=='string'||!/^\/uploads\/[a-f0-9]{32}\.(png|jpg|webp)$/.test(image)||!fs.existsSync(path.join(uploads,path.basename(image))));
    console.log('Source counts: '+Object.entries(records).map(([k,v])=>`${k}=${v.length}`).join(', '));console.log('Referenced images missing or invalid: '+missing.length);console.log('Sessions are intentionally not copied; administrators must sign in again.');
    if(missing.length)throw Error('Restore the missing image files before migration.');
    if(!process.argv.includes('--apply')){console.log('Dry run only. No destination was modified. Photos require separate protected transfer.');return}
    if(process.env.DPCIST_DB!=='mysql'||process.env.DPCIST_MIGRATION_CONFIRM!=='empty-database')throw Error('Set DPCIST_DB=mysql and DPCIST_MIGRATION_CONFIRM=empty-database to apply.');
    const dest=await openDatabase(path.dirname(source));
    try{
      const c=await dest.pool.getConnection();
      try{await c.beginTransaction();for(const table of [...Object.keys(tables),'sessions']){const [rows]=await c.query('SELECT COUNT(*) AS n FROM `'+table+'`');if(Number(rows[0].n)!==0)throw Error('Target is not empty; refusing migration.');}
        for(const [table,cols] of Object.entries(tables)){const sql='INSERT INTO `'+table+'` ('+cols.map(x=>'`'+x+'`').join(',')+') VALUES ('+cols.map(()=>'?').join(',')+')';for(const row of records[table])await c.execute(sql,cols.map(col=>row[col]??null));}
        await c.commit();console.log('Database copied successfully. Transfer image files separately, then verify before publishing.');
      }catch(error){await c.rollback();throw error}finally{c.release()}
    }finally{await dest.pool.end()}
  }finally{sourceDb.close()}
}
main().catch(error=>{console.error('Migration stopped:',error.message);process.exitCode=1});
