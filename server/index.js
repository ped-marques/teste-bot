import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const dbPath = path.join(rootDir, 'app.db');

// Tempo de vida da sessão: vale para o cookie e para a checagem no servidor.
const SESSION_TTL_SECONDS = 24 * 60 * 60;
const SESSION_TTL_MODIFIER = `-${SESSION_TTL_SECONDS} seconds`;

// Secure só faz sentido quando o app é servido por HTTPS. Em HTTP local (demo)
// o navegador descartaria o cookie, então é habilitado em produção.
// Pode ser forçado/desligado com COOKIE_SECURE=true|false.
function isCookieSecure() {
  if (process.env.COOKIE_SECURE === 'true') return true;
  if (process.env.COOKIE_SECURE === 'false') return false;
  return process.env.NODE_ENV === 'production';
}

const db = new DatabaseSync(dbPath);
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE NOT NULL,
    password TEXT NOT NULL,
    name TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id)
  );
`);

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  if (typeof stored !== 'string') return false;
  const [salt, hash] = stored.split(':');
  if (!salt || !hash) return false;
  try {
    const expected = Buffer.from(hash, 'hex');
    const candidate = crypto.scryptSync(password, salt, expected.length);
    return expected.length === candidate.length && crypto.timingSafeEqual(expected, candidate);
  } catch {
    return false;
  }
}

const seed = db.prepare('SELECT COUNT(*) AS count FROM users').get();
if (seed.count === 0) {
  db.prepare('INSERT INTO users (username, password, name) VALUES (?, ?, ?)').run('admin', hashPassword('123456'), 'Administrador');
}

const app = express();
app.use(express.json());

function safeDecode(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function parseCookies(req) {
  const header = req.headers.cookie || '';
  return Object.fromEntries(
    header
      .split(';')
      .map((p) => p.trim())
      .filter(Boolean)
      .map((p) => {
        const idx = p.indexOf('=');
        if (idx === -1) return [safeDecode(p), ''];
        return [safeDecode(p.slice(0, idx)), safeDecode(p.slice(idx + 1))];
      })
  );
}

let lastPurgeAt = 0;

// Apaga sessões vencidas. Roda no máximo uma vez por minuto por processo.
function purgeExpiredSessions(force = false) {
  const now = Date.now();
  if (!force && now - lastPurgeAt < 60_000) return;
  lastPurgeAt = now;
  db.prepare("DELETE FROM sessions WHERE created_at <= datetime('now', ?)").run(SESSION_TTL_MODIFIER);
}

function getSessionUser(req) {
  const cookies = parseCookies(req);
  const token = cookies.session;
  if (!token) return null;
  purgeExpiredSessions();
  const row = db
    .prepare(
      `SELECT sessions.token, users.id, users.username, users.name,
              sessions.created_at <= datetime('now', ?) AS expired
       FROM sessions JOIN users ON users.id = sessions.user_id
       WHERE sessions.token = ?`
    )
    .get(SESSION_TTL_MODIFIER, token);
  if (!row) return null;
  if (row.expired) {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    return null;
  }
  return row;
}

function sessionCookieFlags() {
  return `HttpOnly; Path=/; SameSite=Lax${isCookieSecure() ? '; Secure' : ''}`;
}

function setSessionCookie(res, token) {
  res.setHeader(
    'Set-Cookie',
    `session=${encodeURIComponent(token)}; ${sessionCookieFlags()}; Max-Age=${SESSION_TTL_SECONDS}`
  );
}

function clearSessionCookie(res) {
  res.setHeader('Set-Cookie', `session=; ${sessionCookieFlags()}; Max-Age=0`);
}

app.post('/api/login', (req, res) => {
  const { username, password } = req.body || {};
  if (!username || !password) {
    return res.status(400).json({ error: 'Informe usuário e senha.' });
  }
  const user = db
    .prepare('SELECT id, username, name, password FROM users WHERE username = ?')
    .get(String(username).trim());
  if (!user || !verifyPassword(String(password), user.password)) {
    return res.status(401).json({ error: 'Usuário ou senha inválidos.' });
  }
  purgeExpiredSessions();
  const token = crypto.randomBytes(32).toString('hex');
  db.prepare('INSERT INTO sessions (token, user_id) VALUES (?, ?)').run(token, user.id);
  setSessionCookie(res, token);
  return res.json({ user: { id: user.id, username: user.username, name: user.name } });
});

app.get('/api/me', (req, res) => {
  const session = getSessionUser(req);
  if (!session) return res.status(401).json({ error: 'Não autenticado.' });
  return res.json({ user: { id: session.id, username: session.username, name: session.name } });
});

app.post('/api/logout', (req, res) => {
  const cookies = parseCookies(req);
  const token = cookies.session;
  if (token) {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
  }
  clearSessionCookie(res);
  return res.json({ ok: true });
});

const distPath = path.join(rootDir, 'dist');
app.use(express.static(distPath));
app.get('*', (req, res) => {
  if (req.path.startsWith('/api')) return res.status(404).json({ error: 'Not found' });
  return res.sendFile(path.join(distPath, 'index.html'));
});

// Handler final: nunca devolve stack trace nem HTML de erro.
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  const status = err.status && err.status >= 400 && err.status < 600 ? err.status : 500;
  if (status >= 500) console.error(`[erro] ${req.method} ${req.path}:`, err.message);
  const message = status === 500 ? 'Erro interno.' : err.message || 'Requisição inválida.';
  return res.status(status).json({ error: message });
});

const port = process.env.PORT || 3000;
app.listen(port, () => {
  console.log(`Servidor rodando em http://localhost:${port}`);
});
