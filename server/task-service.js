import { db } from './db.js';

// Erro de domínio: carrega o status HTTP e o handler final do Express devolve
// JSON sem stack trace.
export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

const PROJECT_STATUS = ['active', 'completed', 'archived'];
const DELIVERABLE_STATUS = ['pending', 'in_progress', 'done'];
const TASK_STATUS = ['todo', 'in_progress', 'done'];

function parseId(value, field = 'id') {
  const n = typeof value === 'number' ? value : Number(String(value ?? '').trim());
  if (!Number.isInteger(n) || n < 1) throw new ApiError(400, `Campo "${field}" inválido.`);
  return n;
}

function requiredText(value, field, max = 200) {
  if (typeof value !== 'string') throw new ApiError(400, `Campo "${field}" é obrigatório.`);
  const text = value.trim();
  if (!text) throw new ApiError(400, `Campo "${field}" é obrigatório.`);
  if (text.length > max) throw new ApiError(400, `Campo "${field}" deve ter no máximo ${max} caracteres.`);
  return text;
}

function optionalText(value, field, max = 5000) {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') throw new ApiError(400, `Campo "${field}" deve ser texto.`);
  const text = value.trim();
  if (!text) return null;
  if (text.length > max) throw new ApiError(400, `Campo "${field}" deve ter no máximo ${max} caracteres.`);
  return text;
}

function optionalEnum(value, field, allowed) {
  if (value === undefined || value === null) return undefined;
  const text = String(value).trim();
  if (!allowed.includes(text)) {
    throw new ApiError(400, `Campo "${field}" deve ser um de: ${allowed.join(', ')}.`);
  }
  return text;
}

function isoDate(value, field, { required = false } = {}) {
  if (value === undefined || value === null || value === '') {
    if (required) throw new ApiError(400, `Campo "${field}" é obrigatório.`);
    return null;
  }
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value.trim())) {
    throw new ApiError(400, `Campo "${field}" deve estar no formato YYYY-MM-DD.`);
  }
  const text = value.trim();
  const parsed = new Date(`${text}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== text) {
    throw new ApiError(400, `Campo "${field}" não é uma data válida.`);
  }
  return text;
}

function hoursValue(value) {
  if (value === undefined || value === null || value === '') {
    throw new ApiError(400, 'Campo "hours" é obrigatório.');
  }
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) throw new ApiError(400, 'Campo "hours" deve ser maior que zero.');
  if (n > 24) throw new ApiError(400, 'Campo "hours" não pode passar de 24 em um único apontamento.');
  return Math.round(n * 100) / 100;
}

// ---------------------------------------------------------------------------
// Projects
// ---------------------------------------------------------------------------

const PROJECT_WITH_COUNTS = `
  SELECT p.*,
         (SELECT COUNT(*) FROM deliverables d WHERE d.project_id = p.id) AS deliverables_count,
         (SELECT COUNT(*) FROM tasks t WHERE t.project_id = p.id) AS tasks_count
  FROM projects p`;

export function listProjects() {
  return db.prepare(`${PROJECT_WITH_COUNTS} ORDER BY p.id`).all();
}

export function getProject(id) {
  const projectId = parseId(id);
  const row = db.prepare(`${PROJECT_WITH_COUNTS} WHERE p.id = ?`).get(projectId);
  if (!row) throw new ApiError(404, 'Projeto não encontrado.');
  return row;
}

export function createProject(body = {}) {
  const name = requiredText(body.name, 'name');
  const description = optionalText(body.description, 'description');
  const status = optionalEnum(body.status, 'status', PROJECT_STATUS) ?? 'active';
  const info = db.prepare('INSERT INTO projects (name, description, status) VALUES (?, ?, ?)').run(name, description, status);
  return getProject(info.lastInsertRowid);
}

export function updateProject(id, body = {}) {
  const projectId = parseId(id);
  getProject(projectId);
  const sets = [];
  const params = [];
  if (body.name !== undefined) {
    sets.push('name = ?');
    params.push(requiredText(body.name, 'name'));
  }
  if (body.description !== undefined) {
    sets.push('description = ?');
    params.push(optionalText(body.description, 'description'));
  }
  if (body.status !== undefined) {
    sets.push('status = ?');
    params.push(optionalEnum(body.status, 'status', PROJECT_STATUS));
  }
  if (!sets.length) throw new ApiError(400, 'Nenhum campo para atualizar.');
  sets.push("updated_at = datetime('now')");
  params.push(projectId);
  db.prepare(`UPDATE projects SET ${sets.join(', ')} WHERE id = ?`).run(...params);
  return getProject(projectId);
}

// Cascade: apaga deliverable/task/timesheet do projeto (FKs ON DELETE CASCADE).
export function deleteProject(id) {
  const projectId = parseId(id);
  getProject(projectId);
  db.prepare('DELETE FROM projects WHERE id = ?').run(projectId);
  return { ok: true, id: projectId };
}

// ---------------------------------------------------------------------------
// Deliverables
// ---------------------------------------------------------------------------

export function listDeliverables(query = {}) {
  if (query.projectId === undefined || query.projectId === '') {
    throw new ApiError(400, 'Query "projectId" é obrigatória.');
  }
  const projectId = parseId(query.projectId, 'projectId');
  getProject(projectId);
  const conditions = ['project_id = ?'];
  const params = [projectId];
  if (query.status !== undefined) {
    conditions.push('status = ?');
    params.push(optionalEnum(query.status, 'status', DELIVERABLE_STATUS));
  }
  return db
    .prepare(`SELECT * FROM deliverables WHERE ${conditions.join(' AND ')} ORDER BY id`)
    .all(...params);
}

export function getDeliverable(id) {
  const deliverableId = parseId(id);
  const row = db.prepare('SELECT * FROM deliverables WHERE id = ?').get(deliverableId);
  if (!row) throw new ApiError(404, 'Entregável não encontrado.');
  return row;
}

export function createDeliverable(body = {}) {
  const projectId = parseId(body.project_id, 'project_id');
  getProject(projectId);
  const name = requiredText(body.name, 'name');
  const description = optionalText(body.description, 'description');
  const dueDate = isoDate(body.due_date, 'due_date');
  const status = optionalEnum(body.status, 'status', DELIVERABLE_STATUS) ?? 'pending';
  const info = db
    .prepare('INSERT INTO deliverables (project_id, name, description, due_date, status) VALUES (?, ?, ?, ?, ?)')
    .run(projectId, name, description, dueDate, status);
  return getDeliverable(info.lastInsertRowid);
}

export function updateDeliverable(id, body = {}) {
  const deliverableId = parseId(id);
  const current = getDeliverable(deliverableId);
  const sets = [];
  const params = [];
  if (body.name !== undefined) {
    sets.push('name = ?');
    params.push(requiredText(body.name, 'name'));
  }
  if (body.description !== undefined) {
    sets.push('description = ?');
    params.push(optionalText(body.description, 'description'));
  }
  if (body.due_date !== undefined) {
    sets.push('due_date = ?');
    params.push(isoDate(body.due_date, 'due_date'));
  }
  if (body.status !== undefined) {
    sets.push('status = ?');
    params.push(optionalEnum(body.status, 'status', DELIVERABLE_STATUS));
  }
  if (!sets.length) throw new ApiError(400, 'Nenhum campo para atualizar.');
  sets.push("updated_at = datetime('now')");
  params.push(deliverableId);
  db.prepare(`UPDATE deliverables SET ${sets.join(', ')} WHERE id = ?`).run(...params);
  void current;
  return getDeliverable(deliverableId);
}

// Tarefas do entregável continuam existindo, viram tarefas do projeto
// (tasks.deliverable_id ON DELETE SET NULL).
export function deleteDeliverable(id) {
  const deliverableId = parseId(id);
  getDeliverable(deliverableId);
  db.prepare('DELETE FROM deliverables WHERE id = ?').run(deliverableId);
  return { ok: true, id: deliverableId };
}

// ---------------------------------------------------------------------------
// Tasks
// ---------------------------------------------------------------------------

export function listTasks(query = {}) {
  if (!query.projectId && !query.deliverableId) {
    throw new ApiError(400, 'Informe "projectId" ou "deliverableId" na query.');
  }
  const conditions = [];
  const params = [];
  if (query.projectId) {
    conditions.push('project_id = ?');
    params.push(parseId(query.projectId, 'projectId'));
  }
  if (query.deliverableId) {
    conditions.push('deliverable_id = ?');
    params.push(parseId(query.deliverableId, 'deliverableId'));
  }
  if (query.status !== undefined) {
    conditions.push('status = ?');
    params.push(optionalEnum(query.status, 'status', TASK_STATUS));
  }
  return db
    .prepare(`SELECT * FROM tasks WHERE ${conditions.join(' AND ')} ORDER BY id`)
    .all(...params);
}

export function getTask(id) {
  const taskId = parseId(id);
  const row = db.prepare('SELECT * FROM tasks WHERE id = ?').get(taskId);
  if (!row) throw new ApiError(404, 'Tarefa não encontrada.');
  return row;
}

function resolveDeliverableForTask(deliverableId, projectId) {
  if (deliverableId === undefined || deliverableId === null || deliverableId === '') return null;
  const id = parseId(deliverableId, 'deliverable_id');
  const deliverable = db.prepare('SELECT id, project_id FROM deliverables WHERE id = ?').get(id);
  if (!deliverable) throw new ApiError(404, 'Entregável não encontrado.');
  if (deliverable.project_id !== projectId) {
    throw new ApiError(400, 'O entregável informado pertence a outro projeto.');
  }
  return id;
}

export function createTask(body = {}) {
  const projectId = parseId(body.project_id, 'project_id');
  getProject(projectId);
  const deliverableId = resolveDeliverableForTask(body.deliverable_id, projectId);
  const title = requiredText(body.title, 'title', 300);
  const description = optionalText(body.description, 'description');
  const status = optionalEnum(body.status, 'status', TASK_STATUS) ?? 'todo';
  const assignee = optionalText(body.assignee, 'assignee', 120);
  const dueDate = isoDate(body.due_date, 'due_date');
  const info = db
    .prepare(
      'INSERT INTO tasks (deliverable_id, project_id, title, description, status, assignee, due_date) VALUES (?, ?, ?, ?, ?, ?, ?)'
    )
    .run(deliverableId, projectId, title, description, status, assignee, dueDate);
  return getTask(info.lastInsertRowid);
}

export function updateTask(id, body = {}) {
  const taskId = parseId(id);
  const current = getTask(taskId);
  const sets = [];
  const params = [];
  if (body.title !== undefined) {
    sets.push('title = ?');
    params.push(requiredText(body.title, 'title', 300));
  }
  if (body.description !== undefined) {
    sets.push('description = ?');
    params.push(optionalText(body.description, 'description'));
  }
  if (body.status !== undefined) {
    sets.push('status = ?');
    params.push(optionalEnum(body.status, 'status', TASK_STATUS));
  }
  if (body.assignee !== undefined) {
    sets.push('assignee = ?');
    params.push(optionalText(body.assignee, 'assignee', 120));
  }
  if (body.due_date !== undefined) {
    sets.push('due_date = ?');
    params.push(isoDate(body.due_date, 'due_date'));
  }
  if (body.deliverable_id !== undefined) {
    sets.push('deliverable_id = ?');
    params.push(resolveDeliverableForTask(body.deliverable_id, current.project_id));
  }
  if (!sets.length) throw new ApiError(400, 'Nenhum campo para atualizar.');
  sets.push("updated_at = datetime('now')");
  params.push(taskId);
  db.prepare(`UPDATE tasks SET ${sets.join(', ')} WHERE id = ?`).run(...params);
  return getTask(taskId);
}

// Cascade: apaga os apontamentos da tarefa.
export function deleteTask(id) {
  const taskId = parseId(id);
  getTask(taskId);
  db.prepare('DELETE FROM tasks WHERE id = ?').run(taskId);
  return { ok: true, id: taskId };
}

// ---------------------------------------------------------------------------
// Timesheets
// ---------------------------------------------------------------------------

export function listTimesheets(query = {}) {
  if (query.taskId === undefined || query.taskId === '') {
    throw new ApiError(400, 'Query "taskId" é obrigatória.');
  }
  const taskId = parseId(query.taskId, 'taskId');
  getTask(taskId);
  return db.prepare('SELECT * FROM timesheets WHERE task_id = ? ORDER BY date, id').all(taskId);
}

export function getTimesheet(id) {
  const timesheetId = parseId(id);
  const row = db.prepare('SELECT * FROM timesheets WHERE id = ?').get(timesheetId);
  if (!row) throw new ApiError(404, 'Apontamento não encontrado.');
  return row;
}

export function createTimesheet(body = {}, user) {
  const taskId = parseId(body.task_id, 'task_id');
  getTask(taskId);
  if (!user || typeof user !== 'string') throw new ApiError(401, 'Não autenticado.');
  const date = isoDate(body.date, 'date', { required: true });
  const hours = hoursValue(body.hours);
  const notes = optionalText(body.notes, 'notes');
  const info = db
    .prepare('INSERT INTO timesheets (task_id, user, date, hours, notes) VALUES (?, ?, ?, ?, ?)')
    .run(taskId, user, date, hours, notes);
  return getTimesheet(info.lastInsertRowid);
}

export function updateTimesheet(id, body = {}) {
  const timesheetId = parseId(id);
  getTimesheet(timesheetId);
  const sets = [];
  const params = [];
  if (body.date !== undefined) {
    sets.push('date = ?');
    params.push(isoDate(body.date, 'date', { required: true }));
  }
  if (body.hours !== undefined) {
    sets.push('hours = ?');
    params.push(hoursValue(body.hours));
  }
  if (body.notes !== undefined) {
    sets.push('notes = ?');
    params.push(optionalText(body.notes, 'notes'));
  }
  if (!sets.length) throw new ApiError(400, 'Nenhum campo para atualizar.');
  params.push(timesheetId);
  db.prepare(`UPDATE timesheets SET ${sets.join(', ')} WHERE id = ?`).run(...params);
  return getTimesheet(timesheetId);
}

export function deleteTimesheet(id) {
  const timesheetId = parseId(id);
  getTimesheet(timesheetId);
  db.prepare('DELETE FROM timesheets WHERE id = ?').run(timesheetId);
  return { ok: true, id: timesheetId };
}
