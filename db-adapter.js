'use strict';
const path=require('node:path');

const bulletinSchema = 'CREATE TABLE IF NOT EXISTS bulletin(id VARCHAR(36) PRIMARY KEY,kind VARCHAR(8) NOT NULL,title VARCHAR(150) NOT NULL,details TEXT NOT NULL,photo VARCHAR(255),ext VARCHAR(4),starts BIGINT NOT NULL,ends BIGINT,published INTEGER NOT NULL,revision VARCHAR(36) NOT NULL,document_bytes MEDIUMBLOB)';
const sqliteSchema=`PRAGMA foreign_keys=ON;
${bulletinSchema};
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, email TEXT NOT NULL UNIQUE, password TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('admin','superadmin')));
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS posts(id INTEGER PRIMARY KEY, title TEXT NOT NULL, body TEXT NOT NULL, image TEXT, category TEXT NOT NULL CHECK(category IN ('update','gallery')), created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS messages(id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL, message TEXT NOT NULL, created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS hero_images(id INTEGER PRIMARY KEY, title TEXT NOT NULL, image TEXT NOT NULL, created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS site_settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS notification_queue(id INTEGER PRIMARY KEY, message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE, recipient TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, next_attempt INTEGER NOT NULL DEFAULT 0, sent_at INTEGER, UNIQUE(message_id,recipient));`;
const mysqlSchema=[
  bulletinSchema+' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4',
  "CREATE TABLE IF NOT EXISTS users(id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,email VARCHAR(254) NOT NULL UNIQUE,password VARCHAR(200) NOT NULL,role VARCHAR(20) NOT NULL) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",
  'CREATE TABLE IF NOT EXISTS sessions(token CHAR(64) PRIMARY KEY,user_id INT NOT NULL,expires BIGINT NOT NULL,FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4',
  'CREATE TABLE IF NOT EXISTS posts(id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,title VARCHAR(150) NOT NULL,body TEXT NOT NULL,image VARCHAR(255),category VARCHAR(20) NOT NULL,created DATETIME DEFAULT CURRENT_TIMESTAMP) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4',
  'CREATE TABLE IF NOT EXISTS messages(id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,name VARCHAR(100) NOT NULL,email VARCHAR(254) NOT NULL,message TEXT NOT NULL,created DATETIME DEFAULT CURRENT_TIMESTAMP) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4',
  'CREATE TABLE IF NOT EXISTS hero_images(id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,title VARCHAR(150) NOT NULL,image VARCHAR(255) NOT NULL,created DATETIME DEFAULT CURRENT_TIMESTAMP) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4',
  'CREATE TABLE IF NOT EXISTS site_settings(`key` VARCHAR(100) PRIMARY KEY,value MEDIUMTEXT NOT NULL) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4',
  'CREATE TABLE IF NOT EXISTS notification_queue(id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,message_id INT NOT NULL,recipient VARCHAR(254) NOT NULL,attempts INT NOT NULL DEFAULT 0,next_attempt BIGINT NOT NULL DEFAULT 0,sent_at BIGINT,UNIQUE KEY notification_recipient(message_id,recipient),FOREIGN KEY(message_id) REFERENCES messages(id) ON DELETE CASCADE) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4'
];
function translate(sql){return sql.replace(/\bkey\b/gi,'`key`').replace(/ON CONFLICT\(`key`\) DO UPDATE SET value=excluded\.value/gi,'ON DUPLICATE KEY UPDATE value=VALUES(value)').replace(/INSERT OR IGNORE/gi,'INSERT IGNORE')}
async function openDatabase(dataDir){
  const type=process.env.DPCIST_DB||((process.env.NODE_ENV==='production'||process.env.DPCIST_HOSTING==='godaddy')?'mysql':'sqlite');
  if(type==='sqlite'){
    if(process.env.NODE_ENV==='production')throw Error('Production requires MySQL; refusing to start with an ephemeral local database.');
    const {DatabaseSync}=require('node:sqlite');
    const db=new DatabaseSync(path.join(dataDir,'trust.db'));db.exec(sqliteSchema);db.kind='sqlite';return db;
  }
  if(type!=='mysql')throw Error('DPCIST_DB must be sqlite or mysql');
  const url=process.env.MYSQL_URL; let connection;
  if(url){const parsed=new URL(url);if(!['mysql:','mysqls:'].includes(parsed.protocol))throw Error('MYSQL_URL must use mysql:// or mysqls://');connection={host:parsed.hostname,port:Number(parsed.port||3306),user:decodeURIComponent(parsed.username),password:decodeURIComponent(parsed.password),database:decodeURIComponent(parsed.pathname.slice(1)),...(parsed.protocol==='mysqls:'?{ssl:{minVersion:'TLSv1.2'}}:{})};}
  else {const {DB_HOST,DB_PORT,DB_USER,DB_PASSWORD,DB_NAME}=process.env;if(!DB_HOST||!DB_USER||!DB_PASSWORD||!DB_NAME)throw Error('Configure the managed MySQL DB_HOST, DB_USER, DB_PASSWORD and DB_NAME privately.');connection={host:DB_HOST,port:Number(DB_PORT||3306),user:DB_USER,password:DB_PASSWORD,database:DB_NAME,allowPublicKeyRetrieval:true,...(process.env.DB_SSL==='1'?{ssl:{minVersion:'TLSv1.2'}}:{})};}
  if(!Number.isInteger(connection.port)||connection.port<1||connection.port>65535)throw Error('Invalid MySQL port');
  const mysql=require('mysql2/promise');const pool=mysql.createPool({...connection,dateStrings:true,connectionLimit:5,charset:'utf8mb4'});
  try{for(const sql of mysqlSchema)await pool.execute(sql)}catch(error){await pool.end();throw error}
  return {kind:'mysql',pool,prepare(sql){const query=translate(sql);return {async get(...params){const [rows]=await pool.execute(query,params);return rows[0]},async all(...params){const [rows]=await pool.execute(query,params);return rows},async run(...params){const [r]=await pool.execute(query,params);return {lastInsertRowid:r.insertId,changes:r.affectedRows}}}}};
}
async function createContact(db,name,email,message,validEmail){
  if(db.kind==='sqlite'){
    db.exec('BEGIN IMMEDIATE');try{const result=db.prepare('INSERT INTO messages(name,email,message) VALUES(?,?,?)').run(name,email,message);const recipients=db.prepare("SELECT DISTINCT email FROM users WHERE role IN ('admin','superadmin')").all();const enqueue=db.prepare('INSERT OR IGNORE INTO notification_queue(message_id,recipient) VALUES(?,?)');for(const recipient of recipients)if(validEmail(recipient.email))enqueue.run(result.lastInsertRowid,recipient.email);db.exec('COMMIT')}catch(error){db.exec('ROLLBACK');throw error}return;
  }
  const c=await db.pool.getConnection();try{await c.beginTransaction();const [result]=await c.execute('INSERT INTO messages(name,email,message) VALUES(?,?,?)',[name,email,message]);const [recipients]=await c.execute("SELECT DISTINCT email FROM users WHERE role IN ('admin','superadmin')");for(const {email:recipient} of recipients)if(validEmail(recipient))await c.execute('INSERT IGNORE INTO notification_queue(message_id,recipient) VALUES(?,?)',[result.insertId,recipient]);await c.commit()}catch(error){await c.rollback();throw error}finally{c.release()}
}
async function bootstrapSuperadmin(db,email,password){
  if(db.kind==='sqlite'){
    db.exec('BEGIN IMMEDIATE');try{if(db.prepare('SELECT COUNT(*) AS n FROM users').get().n)throw Error('Setup unavailable');db.prepare("INSERT INTO users(email,password,role) VALUES(?,?,'superadmin')").run(email,password);db.exec('COMMIT')}catch(e){db.exec('ROLLBACK');throw e}return;
  }
  const c=await db.pool.getConnection();let locked=false;try{const [r]=await c.query("SELECT GET_LOCK(CONCAT(DATABASE(), ':dpcist-bootstrap'), 5) AS acquired");if(r[0].acquired!==1)throw Error('Setup unavailable');locked=true;await c.beginTransaction();try{const [rows]=await c.query('SELECT COUNT(*) AS n FROM users');if(Number(rows[0].n)!==0)throw Error('Setup unavailable');await c.execute("INSERT INTO users(email,password,role) VALUES(?,?,'superadmin')",[email,password]);await c.commit()}catch(e){await c.rollback();throw e}}finally{try{if(locked)await c.query("SELECT RELEASE_LOCK(CONCAT(DATABASE(), ':dpcist-bootstrap'))")}finally{c.release()}}
}
module.exports={openDatabase,createContact,bootstrapSuperadmin};
