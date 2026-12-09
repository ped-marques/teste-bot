import {
  listProjects,
  getProject,
  createProject,
  updateProject,
  deleteProject,
  listDeliverables,
  getDeliverable,
  createDeliverable,
  updateDeliverable,
  deleteDeliverable,
  listTasks,
  getTask,
  createTask,
  updateTask,
  deleteTask,
  listTimesheets,
  getTimesheet,
  createTimesheet,
  updateTimesheet,
  deleteTimesheet
} from './task-service.js';

// Rotas do gestor de tarefas. Todas exigem sessão válida (middleware recebido
// do index.js) e reaproveitam o handler de erro já existente (JSON, sem stack).
export function registerTaskRoutes(app, requireAuth) {
  app.get('/api/projects', requireAuth, (req, res) => {
    res.json(listProjects());
  });

  app.post('/api/projects', requireAuth, (req, res) => {
    res.status(201).json(createProject(req.body));
  });

  app.get('/api/projects/:id', requireAuth, (req, res) => {
    res.json(getProject(req.params.id));
  });

  app.put('/api/projects/:id', requireAuth, (req, res) => {
    res.json(updateProject(req.params.id, req.body));
  });

  app.delete('/api/projects/:id', requireAuth, (req, res) => {
    res.json(deleteProject(req.params.id));
  });

  app.get('/api/deliverables', requireAuth, (req, res) => {
    res.json(listDeliverables(req.query));
  });

  app.post('/api/deliverables', requireAuth, (req, res) => {
    res.status(201).json(createDeliverable(req.body));
  });

  app.get('/api/deliverables/:id', requireAuth, (req, res) => {
    res.json(getDeliverable(req.params.id));
  });

  app.put('/api/deliverables/:id', requireAuth, (req, res) => {
    res.json(updateDeliverable(req.params.id, req.body));
  });

  app.delete('/api/deliverables/:id', requireAuth, (req, res) => {
    res.json(deleteDeliverable(req.params.id));
  });

  app.get('/api/tasks', requireAuth, (req, res) => {
    res.json(listTasks(req.query));
  });

  app.post('/api/tasks', requireAuth, (req, res) => {
    res.status(201).json(createTask(req.body));
  });

  app.get('/api/tasks/:id', requireAuth, (req, res) => {
    res.json(getTask(req.params.id));
  });

  app.put('/api/tasks/:id', requireAuth, (req, res) => {
    res.json(updateTask(req.params.id, req.body));
  });

  app.delete('/api/tasks/:id', requireAuth, (req, res) => {
    res.json(deleteTask(req.params.id));
  });

  app.get('/api/timesheets', requireAuth, (req, res) => {
    res.json(listTimesheets(req.query));
  });

  app.post('/api/timesheets', requireAuth, (req, res) => {
    res.status(201).json(createTimesheet(req.body, req.sessionUser.username));
  });

  app.get('/api/timesheets/:id', requireAuth, (req, res) => {
    res.json(getTimesheet(req.params.id));
  });

  app.put('/api/timesheets/:id', requireAuth, (req, res) => {
    res.json(updateTimesheet(req.params.id, req.body));
  });

  app.delete('/api/timesheets/:id', requireAuth, (req, res) => {
    res.json(deleteTimesheet(req.params.id));
  });
}
