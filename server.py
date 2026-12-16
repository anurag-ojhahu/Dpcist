#!/usr/bin/env python3
"""Local trust website. See README before exposing it to the internet."""
import base64, hashlib, hmac, json, mimetypes, os, re, secrets, sqlite3, sys, time
from getpass import getpass
from http import cookies
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parent
(ROOT / 'data').mkdir(exist_ok=True)
(ROOT / 'uploads').mkdir(exist_ok=True)
DB = ROOT / 'data' / 'trust.db'

def db():
    c = sqlite3.connect(DB, timeout=10)
    c.row_factory = sqlite3.Row
    c.execute('PRAGMA foreign_keys=ON')
    return c

with db() as c:
    c.executescript('''CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, email TEXT NOT NULL UNIQUE, password TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('admin','superadmin')));
    CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS posts(id INTEGER PRIMARY KEY, title TEXT NOT NULL, body TEXT NOT NULL, image TEXT, category TEXT NOT NULL CHECK(category IN ('update','gallery')), created TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS messages(id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL, message TEXT NOT NULL, created TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS hero_images(id INTEGER PRIMARY KEY, title TEXT NOT NULL, image TEXT NOT NULL, created TEXT DEFAULT CURRENT_TIMESTAMP);
    ''')

def password_hash(password):
    salt = secrets.token_hex(16)
    return salt + ':' + hashlib.scrypt(password.encode(), salt=bytes.fromhex(salt), n=16384, r=8, p=1).hex()

def valid_password(password, encoded):
    salt, digest = encoded.split(':')
    return hmac.compare_digest(hashlib.scrypt(password.encode(), salt=bytes.fromhex(salt), n=16384, r=8, p=1).hex(), digest)

if len(sys.argv) > 1 and sys.argv[1] == 'create-superadmin':
    email = input('Superadmin email: ').strip().lower()
    password = getpass('Password (at least 12 characters): ')
    confirm = getpass('Confirm password: ')
    if '@' not in email or len(password) < 12 or password != confirm:
        sys.exit('Invalid email, short password, or passwords do not match.')
    with db() as c:
        if c.execute("SELECT 1 FROM users WHERE role='superadmin'").fetchone():
            sys.exit('A superadmin already exists. Use the portal to manage administrators.')
        c.execute('INSERT INTO users(email,password,role) VALUES(?,?,?)', (email, password_hash(password), 'superadmin'))
    sys.exit('Superadmin created.')

attempts = {}
class Handler(BaseHTTPRequestHandler):
    def respond(self, status, data, content_type='application/json; charset=utf-8', extra=None):
        if isinstance(data, (dict, list)): data = json.dumps(data).encode()
        if isinstance(data, str): data = data.encode()
        self.send_response(status); self.send_header('Content-Type', content_type)
        self.send_header('X-Content-Type-Options', 'nosniff'); self.send_header('X-Frame-Options', 'DENY')
        self.send_header('Referrer-Policy', 'strict-origin-when-cross-origin')
        self.send_header('Cache-Control', 'no-store'); self.send_header('Content-Length', str(len(data)))
        if extra:
            for k,v in extra.items(): self.send_header(k,v)
        self.end_headers(); self.wfile.write(data)
    def body(self):
        length = int(self.headers.get('Content-Length', '0'))
        # Images are sent as base64 JSON, which is roughly one-third larger
        # than the original file. Leave room for a 20 MB image and metadata.
        if length < 1 or length > 28_000_000: raise ValueError('Request too large or empty')
        obj = json.loads(self.rfile.read(length))
        if not isinstance(obj, dict): raise ValueError('Invalid request')
        return obj
    def user(self):
        jar = cookies.SimpleCookie()
        try: jar.load(self.headers.get('Cookie', ''))
        except cookies.CookieError: return None
        token = jar.get('session')
        if not token: return None
        with db() as c:
            return c.execute('SELECT u.id,u.email,u.role FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=? AND s.expires>?', (hashlib.sha256(token.value.encode()).hexdigest(), int(time.time()))).fetchone()
    def same_origin(self):
        origin = self.headers.get('Origin')
        return bool(origin and urlparse(origin).netloc == self.headers.get('Host'))
    def do_GET(self):
        path = urlparse(self.path).path
        with db() as c:
            if path == '/api/posts': return self.respond(200, [dict(x) for x in c.execute('SELECT * FROM posts ORDER BY id DESC')])
            if path == '/api/hero': return self.respond(200, [dict(x) for x in c.execute('SELECT * FROM hero_images ORDER BY id DESC')])
            if path == '/api/me':
                u = self.user(); return self.respond(200, dict(u)) if u else self.respond(401, {'error':'Please sign in'})
            if path in ('/api/messages', '/api/users'):
                u = self.user()
                if not u or (path.endswith('users') and u['role'] != 'superadmin'): return self.respond(403, {'error':'Access denied'})
                table = 'messages' if path.endswith('messages') else 'users'
                cols = '*' if table == 'messages' else 'id,email,role'
                return self.respond(200, [dict(x) for x in c.execute(f'SELECT {cols} FROM {table} ORDER BY id DESC')])
        if path.startswith('/uploads/'):
            name = path.removeprefix('/uploads/')
            if not re.fullmatch(r'[a-f0-9]{32}\.(png|jpg|webp)', name): return self.respond(404, 'Not found', 'text/plain')
            file = ROOT / 'uploads' / name
        else:
            name = 'admin.html' if path == '/admin' else 'index.html' if path == '/' else path.lstrip('/')
            if '/' in name or '..' in name: return self.respond(404, 'Not found', 'text/plain')
            file = ROOT / 'public' / name
        if not file.is_file(): return self.respond(404, 'Not found', 'text/plain')
        return self.respond(200, file.read_bytes(), mimetypes.guess_type(str(file))[0] or 'application/octet-stream')
    def do_POST(self):
        if not self.same_origin(): return self.respond(403, {'error':'Invalid request origin'})
        path = urlparse(self.path).path
        try:
            b = self.body()
            if path == '/api/login':
                ip = self.client_address[0]; now = time.time()
                attempts[ip] = [t for t in attempts.get(ip, []) if now-t < 600]
                if len(attempts[ip]) >= 10: return self.respond(429, {'error':'Too many attempts. Try again later.'})
                attempts[ip].append(now)
                with db() as c: u = c.execute('SELECT * FROM users WHERE email=?', (str(b.get('email','')).strip().lower(),)).fetchone()
                if not u or not valid_password(str(b.get('password','')), u['password']): return self.respond(401, {'error':'Invalid email or password'})
                attempts.pop(ip, None); token = secrets.token_urlsafe(32)
                with db() as c: c.execute('INSERT INTO sessions VALUES(?,?,?)', (hashlib.sha256(token.encode()).hexdigest(),u['id'],int(now)+28800))
                secure = '; Secure' if os.environ.get('SECURE_COOKIE') == '1' else ''
                return self.respond(200, {'role':u['role']}, extra={'Set-Cookie':f'session={token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800{secure}'})
            if path == '/api/contact':
                name=str(b.get('name','')).strip(); email=str(b.get('email','')).strip(); message=str(b.get('message','')).strip()
                if not (1 <= len(name) <= 100 and re.fullmatch(r'[^\s@]+@[^\s@]+\.[^\s@]+',email) and len(email)<=254 and 5<=len(message)<=4000): raise ValueError('Please enter a valid name, email and message.')
                with db() as c: c.execute('INSERT INTO messages(name,email,message) VALUES(?,?,?)',(name,email,message))
                return self.respond(201, {'ok':True})
            u = self.user()
            if not u: return self.respond(401, {'error':'Please sign in'})
            if path == '/api/logout':
                jar=cookies.SimpleCookie(); jar.load(self.headers.get('Cookie',''))
                if jar.get('session'):
                    with db() as c: c.execute('DELETE FROM sessions WHERE token=?',(hashlib.sha256(jar['session'].value.encode()).hexdigest(),))
                return self.respond(200, {'ok':True}, extra={'Set-Cookie':'session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0'})
            if path == '/api/hero':
                title = str(b.get('title', '')).strip()
                if not 1 <= len(title) <= 150 or not b.get('image'): raise ValueError('Please provide a photo and description.')
                imagebytes = base64.b64decode(b['image'], validate=True)
                if len(imagebytes) > 20_000_000: raise ValueError('Image must be under 20 MB.')
                ext = 'png' if imagebytes.startswith(b'\x89PNG\r\n\x1a\n') else 'jpg' if imagebytes.startswith(b'\xff\xd8\xff') else 'webp' if imagebytes[:4] == b'RIFF' and imagebytes[8:12] == b'WEBP' else None
                if not ext: raise ValueError('Please choose a PNG, JPEG or WebP image.')
                name = secrets.token_hex(16) + '.' + ext
                (ROOT / 'uploads' / name).write_bytes(imagebytes)
                with db() as c: c.execute('INSERT INTO hero_images(title,image) VALUES(?,?)', (title, '/uploads/' + name))
                return self.respond(201, {'ok':True})
            if path == '/api/posts':
                title=str(b.get('title','')).strip(); body=str(b.get('body','')).strip(); category=b.get('category')
                if not 1<=len(title)<=150 or len(body)>5000 or category not in ('gallery','update'): raise ValueError('Invalid title, description or category.')
                image=None; raw=b.get('image')
                if raw:
                    imagebytes=base64.b64decode(raw, validate=True)
                    if len(imagebytes)>20_000_000: raise ValueError('Image must be under 20 MB.')
                    ext = 'png' if imagebytes.startswith(b'\x89PNG\r\n\x1a\n') else 'jpg' if imagebytes.startswith(b'\xff\xd8\xff') else 'webp' if imagebytes[:4]==b'RIFF' and imagebytes[8:12]==b'WEBP' else None
                    if not ext: raise ValueError('Please choose a PNG, JPEG or WebP image.')
                    name=secrets.token_hex(16)+'.'+ext; (ROOT/'uploads'/name).write_bytes(imagebytes); image='/uploads/'+name
                if category=='gallery' and not image: raise ValueError('Please select an image for the gallery.')
                with db() as c: c.execute('INSERT INTO posts(title,body,image,category) VALUES(?,?,?,?)',(title,body,image,category))
                return self.respond(201, {'ok':True})
            if path == '/api/users' and u['role']=='superadmin':
                email=str(b.get('email','')).strip().lower(); pw=str(b.get('password',''))
                if '@' not in email or len(pw)<12: raise ValueError('Enter an email and a password of at least 12 characters.')
                with db() as c: c.execute('INSERT INTO users(email,password,role) VALUES(?,?,?)',(email,password_hash(pw),'admin'))
                return self.respond(201, {'ok':True})
            return self.respond(404, {'error':'Not found'})
        except (ValueError, json.JSONDecodeError, sqlite3.IntegrityError) as e: return self.respond(400, {'error':str(e) or 'Invalid request'})
    def do_DELETE(self):
        if not self.same_origin(): return self.respond(403, {'error':'Invalid request origin'})
        u=self.user()
        if not u: return self.respond(401, {'error':'Please sign in'})
        m=re.fullmatch(r'/api/(posts|messages|users|hero)/(\d+)',urlparse(self.path).path)
        if not m: return self.respond(404, {'error':'Not found'})
        table, ident=m.groups()
        if table=='users' and u['role']!='superadmin': return self.respond(403, {'error':'Access denied'})
        with db() as c:
            if table=='users': c.execute("DELETE FROM users WHERE id=? AND role='admin'",(ident,))
            elif table=='hero': c.execute('DELETE FROM hero_images WHERE id=?',(ident,))
            else: c.execute(f'DELETE FROM {table} WHERE id=?',(ident,))
        return self.respond(200, {'ok':True})

if __name__ == '__main__':
    port=int(os.environ.get('PORT','8000'))
    print(f'Open http://localhost:{port}  |  Admin: http://localhost:{port}/admin', flush=True)
    ThreadingHTTPServer(('127.0.0.1',port), Handler).serve_forever()
