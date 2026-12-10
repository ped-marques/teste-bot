import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

export const dbPath = path.join(rootDir, 'app.db');

// Tempo de vida da sessão: vale para o cookie e para a checagem no servidor.
export const SESSION_TTL_SECONDS = 24 * 60 * 60;
export const SESSION_TTL_MODIFIER = `-${SESSION_TTL_SECONDS} seconds`;

export const db = new DatabaseSync(dbPath);
// foreign_keys: integridade das FKs.
// busy_timeout: espera até 5s quando o outro processo (HTTP ou MCP) estiver
// escrevendo, em vez de falhar na hora com "database is locked".
// journal_mode=WAL: permite leituras e uma escrita simultâneas entre processos.
db.exec('PRAGMA foreign_keys = ON;');
db.exec('PRAGMA busy_timeout = 5000;');
db.exec('PRAGMA journal_mode = WAL;');

// Schema idempotente. As tabelas de usuário/sessão são as mesmas da versão 1;
// as demais são aditivas (nenhuma coluna existente é alterada).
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
  CREATE TABLE IF NOT EXISTS projects (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    description TEXT,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed', 'archived')),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS deliverables (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    description TEXT,
    due_date TEXT,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'in_progress', 'done')),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    deliverable_id INTEGER,
    project_id INTEGER NOT NULL,
    title TEXT NOT NULL,
    description TEXT,
    status TEXT NOT NULL DEFAULT 'todo' CHECK (status IN ('todo', 'in_progress', 'done')),
    assignee TEXT,
    due_date TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
    FOREIGN KEY (deliverable_id) REFERENCES deliverables(id) ON DELETE SET NULL
  );
  CREATE TABLE IF NOT EXISTS timesheets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    task_id INTEGER NOT NULL,
    user TEXT NOT NULL,
    date TEXT NOT NULL,
    hours REAL NOT NULL CHECK (hours > 0),
    notes TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS idx_deliverables_project ON deliverables(project_id);
  CREATE INDEX IF NOT EXISTS idx_tasks_project ON tasks(project_id);
  CREATE INDEX IF NOT EXISTS idx_tasks_deliverable ON tasks(deliverable_id);
  CREATE INDEX IF NOT EXISTS idx_timesheets_task ON timesheets(task_id);
`);

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(password, stored) {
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

let lastPurgeAt = 0;

// Apaga sessões vencidas. Roda no máximo uma vez por minuto por processo.
export function purgeExpiredSessions(force = false) {
  const now = Date.now();
  if (!force && now - lastPurgeAt < 60_000) return;
  lastPurgeAt = now;
  db.prepare("DELETE FROM sessions WHERE created_at <= datetime('now', ?)").run(SESSION_TTL_MODIFIER);
}

// Devolve a sessão válida (token + usuário) ou null. Sessão vencida é apagada.
export function findSessionByToken(token) {
  if (!token || typeof token !== 'string') return null;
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
