import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import {
  db,
  verifyPassword,
  findSessionByToken,
  purgeExpiredSessions,
  SESSION_TTL_SECONDS
} from './db.js';
import { registerTaskRoutes } from './task-routes.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

// Secure só faz sentido quando o app é servido por HTTPS. Em HTTP local (demo)
// o navegador descartaria o cookie, então é habilitado em produção.
// Pode ser forçado/desligado com COOKIE_SECURE=true|false.
function isCookieSecure() {
  if (process.env.COOKIE_SECURE === 'true') return true;
  if (process.env.COOKIE_SECURE === 'false') return false;
  return process.env.NODE_ENV === 'production';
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

function getSessionUser(req) {
  return findSessionByToken(parseCookies(req).session) || null;
}

// Middleware reaproveitado pelas rotas do gestor de tarefas.
function requireAuth(req, res, next) {
  const session = getSessionUser(req);
  if (!session) return res.status(401).json({ error: 'Não autenticado.' });
  req.sessionUser = { id: session.id, username: session.username, name: session.name };
  return next();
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
  const token = parseCookies(req).session;
  if (token) {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
  }
  clearSessionCookie(res);
  return res.json({ ok: true });
});

registerTaskRoutes(app, requireAuth);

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
