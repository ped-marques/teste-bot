const BASE = '';

export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

async function req(path, options = {}) {
  const r = await fetch(BASE + path, {
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new ApiError(r.status, data.error || `Erro ${r.status}`);
  return data;
}

export const api = {
  listProjects: () => req('/api/projects'),
  createProject: (body) => req('/api/projects', { method: 'POST', body: JSON.stringify(body) }),
  updateProject: (id, body) => req(`/api/projects/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
  deleteProject: (id) => req(`/api/projects/${id}`, { method: 'DELETE' }),

  listDeliverables: (projectId) => req(`/api/deliverables?projectId=${encodeURIComponent(projectId)}`),
  createDeliverable: (body) => req('/api/deliverables', { method: 'POST', body: JSON.stringify(body) }),
  updateDeliverable: (id, body) => req(`/api/deliverables/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
  deleteDeliverable: (id) => req(`/api/deliverables/${id}`, { method: 'DELETE' }),

  listTasks: (params = {}) => {
    const q = new URLSearchParams(params).toString();
    return req(`/api/tasks${q ? `?${q}` : ''}`);
  },
  createTask: (body) => req('/api/tasks', { method: 'POST', body: JSON.stringify(body) }),
  updateTask: (id, body) => req(`/api/tasks/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
  deleteTask: (id) => req(`/api/tasks/${id}`, { method: 'DELETE' }),

  listTimesheets: (taskId) => req(`/api/timesheets?taskId=${encodeURIComponent(taskId)}`),
  createTimesheet: (body) => req('/api/timesheets', { method: 'POST', body: JSON.stringify(body) }),
  updateTimesheet: (id, body) => req(`/api/timesheets/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
  deleteTimesheet: (id) => req(`/api/timesheets/${id}`, { method: 'DELETE' }),
};
