import { useEffect, useState } from 'react';
import { api } from './taskApi.js';

const STATUS_LABEL = {
  active: 'Ativo', completed: 'Concluído', archived: 'Arquivado',
  pending: 'Pendente', in_progress: 'Em andamento', done: 'Concluída',
  todo: 'A fazer',
};

function todayLocal() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function StatusBadge({ status }) {
  return <span className={`status status-${status}`}>{STATUS_LABEL[status] || status}</span>;
}

function Field({ label, children }) {
  return <label className="field"><span className="field-label">{label}</span>{children}</label>;
}

function InlineError({ message }) {
  if (!message) return null;
  return <p className="error" role="alert">{message}</p>;
}

function Loading() {
  return <p className="muted" role="status">Carregando...</p>;
}

function Empty({ text }) {
  return <p className="muted">{text}</p>;
}

export default function TaskManager({ user, onBack, onSessionExpired }) {
  const [view, setView] = useState({ name: 'projects' }); // projects | project | task
  const [projects, setProjects] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // project detail state
  const [project, setProject] = useState(null);
  const [deliverables, setDeliverables] = useState([]);
  const [projectTasks, setProjectTasks] = useState([]); // tasks of project (no deliverable)
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');

  // task detail (timesheets)
  const [task, setTask] = useState(null);
  const [timesheets, setTimesheets] = useState([]);
  const [tsLoading, setTsLoading] = useState(false);
  const [tsError, setTsError] = useState('');

  function handleError(e, setErr) {
    if (e?.status === 401) { onSessionExpired?.(); return; }
    setErr(e.message || 'Erro inesperado.');
  }

  async function loadProjects() {
    setLoading(true); setError('');
    try { setProjects(await api.listProjects()); }
    catch (e) { handleError(e, setError); }
    finally { setLoading(false); }
  }

  useEffect(() => { loadProjects(); }, []);

  async function loadProjectDetail(p, { silent = false } = {}) {
    if (!silent) setDetailLoading(true);
    setDetailError('');
    try {
      const [dels, tasks] = await Promise.all([
        api.listDeliverables(p.id),
        api.listTasks({ projectId: p.id }),
      ]);
      setDeliverables(dels);
      // tarefas do projeto que não pertencem a nenhum entregável
      setProjectTasks(tasks.filter(t => !t.deliverable_id));
    } catch (e) { handleError(e, setDetailError); }
    finally { if (!silent) setDetailLoading(false); }
  }

  async function openProject(p) {
    setProject(p);
    setView({ name: 'project' });
    await loadProjectDetail(p);
  }

  async function refreshProject() {
    if (project) await loadProjectDetail(project, { silent: true });
  }

  async function openTask(t) {
    setTask(t);
    setView({ name: 'task' });
    setTsLoading(true); setTsError('');
    try { setTimesheets(await api.listTimesheets(t.id)); }
    catch (e) { handleError(e, setTsError); }
    finally { setTsLoading(false); }
  }

  async function refreshTimesheets() {
    if (!task) return;
    setTsLoading(true); setTsError('');
    try { setTimesheets(await api.listTimesheets(task.id)); }
    catch (e) { handleError(e, setTsError); }
    finally { setTsLoading(false); }
  }

  // --- Project create ---
  const [pName, setPName] = useState('');
  const [pDesc, setPDesc] = useState('');
  const [pSaving, setPSaving] = useState(false);
  async function createProject(e) {
    e.preventDefault();
    setPSaving(true); setError('');
    try {
      await api.createProject({ name: pName, description: pDesc, status: 'active' });
      setPName(''); setPDesc('');
      await loadProjects();
    } catch (e) { handleError(e, setError); }
    finally { setPSaving(false); }
  }

  async function deleteProject(id) {
    if (!confirm('Remover este projeto?')) return;
    try { await api.deleteProject(id); await loadProjects(); }
    catch (e) { handleError(e, setError); }
  }

  // --- Deliverable create ---
  const [dName, setDName] = useState('');
  const [dDesc, setDDesc] = useState('');
  const [dDue, setDDue] = useState('');
  const [dSaving, setDSaving] = useState(false);
  async function createDeliverable(e) {
    e.preventDefault();
    setDSaving(true); setDetailError('');
    try {
      await api.createDeliverable({ project_id: project.id, name: dName, description: dDesc, due_date: dDue || null, status: 'pending' });
      setDName(''); setDDesc(''); setDDue('');
      await refreshProject();
    } catch (e) { handleError(e, setDetailError); }
    finally { setDSaving(false); }
  }

  async function deleteDeliverable(id) {
    if (!confirm('Remover este entregável?')) return;
    try { await api.deleteDeliverable(id); await refreshProject(); }
    catch (e) { handleError(e, setDetailError); }
  }

  // --- Task create (project-level or deliverable-level) ---
  const [tTitle, setTTitle] = useState('');
  const [tDesc, setTDesc] = useState('');
  const [tAssignee, setTAssignee] = useState('');
  const [tDue, setTDue] = useState('');
  const [tDeliverable, setTDeliverable] = useState(''); // '' = sem entregável
  const [tSaving, setTSaving] = useState(false);
  async function createTask(e) {
    e.preventDefault();
    setTSaving(true); setDetailError('');
    try {
      await api.createTask({
        project_id: project.id,
        deliverable_id: tDeliverable || null,
        title: tTitle, description: tDesc, assignee: tAssignee, due_date: tDue || null, status: 'todo'
      });
      setTTitle(''); setTDesc(''); setTAssignee(''); setTDue(''); setTDeliverable('');
      await refreshProject();
    } catch (e) { handleError(e, setDetailError); }
    finally { setTSaving(false); }
  }

  async function updateTaskStatus(t, status) {
    try { await api.updateTask(t.id, { ...t, status }); await refreshProject(); }
    catch (e) { handleError(e, setDetailError); }
  }

  async function deleteTask(id) {
    if (!confirm('Remover esta tarefa?')) return;
    try { await api.deleteTask(id); await refreshProject(); }
    catch (e) { handleError(e, setDetailError); }
  }

  // --- Timesheet create ---
  const [tsDate, setTsDate] = useState(todayLocal);
  const [tsHours, setTsHours] = useState('');
  const [tsNotes, setTsNotes] = useState('');
  const [tsSaving, setTsSaving] = useState(false);
  async function createTimesheet(e) {
    e.preventDefault();
    setTsSaving(true); setTsError('');
    try {
      await api.createTimesheet({ task_id: task.id, user: user?.name || user?.username || '', date: tsDate, hours: Number(tsHours), notes: tsNotes });
      setTsHours(''); setTsNotes('');
      await refreshTimesheets();
    } catch (e) { handleError(e, setTsError); }
    finally { setTsSaving(false); }
  }

  async function deleteTimesheet(id) {
    if (!confirm('Remover este apontamento?')) return;
    try { await api.deleteTimesheet(id); await refreshTimesheets(); }
    catch (e) { handleError(e, setTsError); }
  }

  function goBack() {
    if (view.name === 'task') { setView({ name: 'project' }); setTask(null); refreshProject(); }
    else if (view.name === 'project') { setView({ name: 'projects' }); setProject(null); loadProjects(); }
    else onBack();
  }

  // --- RENDER: Projects list ---
  if (view.name === 'projects') {
    return (
      <div className="page page-top">
        <div className="card card-wide">
          <div className="row-between">
            <div>
              <p className="badge">Gestor de tarefas</p>
              <h1>Projetos</h1>
              <p className="subtitle">Selecione um projeto ou crie um novo.</p>
            </div>
            <button className="btn secondary small" onClick={onBack}>Voltar</button>
          </div>

          <InlineError message={error} />
          {loading ? <Loading /> : (
            projects.length === 0 ? <Empty text="Nenhum projeto ainda." /> : (
              <ul className="list">
                {projects.map(p => (
                  <li key={p.id} className="list-item">
                    <button className="list-link" onClick={() => openProject(p)}>
                      <span className="list-title">{p.name}</span>
                      <span className="muted small-text">{p.description || 'Sem descrição'}</span>
                    </button>
                    <div className="list-actions">
                      <StatusBadge status={p.status || 'active'} />
                      <button className="btn danger small" onClick={() => deleteProject(p.id)}>Remover</button>
                    </div>
                  </li>
                ))}
              </ul>
            )
          )}

          <hr className="sep" />
          <h2 className="h2">Novo projeto</h2>
          <form onSubmit={createProject} className="form">
            <Field label="Nome"><input value={pName} onChange={e => setPName(e.target.value)} required placeholder="Nome do projeto" /></Field>
            <Field label="Descrição"><input value={pDesc} onChange={e => setPDesc(e.target.value)} placeholder="Opcional" /></Field>
            <button className="btn primary" type="submit" disabled={pSaving}>{pSaving ? 'Salvando...' : 'Criar projeto'}</button>
          </form>
        </div>
      </div>
    );
  }

  // --- RENDER: Project detail ---
  if (view.name === 'project') {
    return (
      <div className="page page-top">
        <div className="card card-wide">
          <div className="row-between">
            <div>
              <p className="badge">Projeto</p>
              <h1>{project?.name}</h1>
              <p className="subtitle">{project?.description || 'Sem descrição.'}</p>
            </div>
            <button className="btn secondary small" onClick={goBack}>Voltar</button>
          </div>
          <InlineError message={detailError} />
          {detailLoading ? <Loading /> : (
            <>
              <h2 className="h2">Entregáveis</h2>
              {deliverables.length === 0 ? <Empty text="Nenhum entregável." /> : (
                <ul className="list">
                  {deliverables.map(d => (
                    <li key={d.id} className="list-item list-item-col">
                      <div className="row-between wrap">
                        <div>
                          <span className="list-title">{d.name}</span>
                          <span className="muted small-text"> {d.due_date ? `· entrega ${d.due_date}` : ''}</span>
                          {d.description && <div className="muted small-text">{d.description}</div>}
                        </div>
                        <div className="list-actions">
                          <StatusBadge status={d.status || 'pending'} />
                          <button className="btn danger small" onClick={() => deleteDeliverable(d.id)}>Remover</button>
                        </div>
                      </div>
                      <DeliverableTasks deliverable={d} projectId={project.id} onOpenTask={openTask} onChanged={refreshProject} onError={setDetailError} onSessionExpired={onSessionExpired} />
                    </li>
                  ))}
                </ul>
              )}

              <h3 className="h3">Novo entregável</h3>
              <form onSubmit={createDeliverable} className="form grid2">
                <Field label="Nome"><input value={dName} onChange={e => setDName(e.target.value)} required placeholder="Nome do entregável" /></Field>
                <Field label="Data de entrega"><input type="date" value={dDue} onChange={e => setDDue(e.target.value)} /></Field>
                <div className="grid-span-2">
                  <Field label="Descrição"><input value={dDesc} onChange={e => setDDesc(e.target.value)} placeholder="Opcional" /></Field>
                </div>
                <div className="grid-span-2"><button className="btn primary" type="submit" disabled={dSaving}>{dSaving ? 'Salvando...' : 'Adicionar entregável'}</button></div>
              </form>

              <hr className="sep" />
              <h2 className="h2">Tarefas do projeto (sem entregável)</h2>
              <TaskList tasks={projectTasks} onOpen={openTask} onStatus={updateTaskStatus} onDelete={deleteTask} />

              <h3 className="h3">Nova tarefa</h3>
              <form onSubmit={createTask} className="form grid2">
                <Field label="Título"><input value={tTitle} onChange={e => setTTitle(e.target.value)} required placeholder="Título da tarefa" /></Field>
                <Field label="Responsável"><input value={tAssignee} onChange={e => setTAssignee(e.target.value)} placeholder="Nome" /></Field>
                <Field label="Data"><input type="date" value={tDue} onChange={e => setTDue(e.target.value)} /></Field>
                <Field label="Entregável (opcional)">
                  <select value={tDeliverable} onChange={e => setTDeliverable(e.target.value)}>
                    <option value="">(sem entregável)</option>
                    {deliverables.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
                  </select>
                </Field>
                <div className="grid-span-2">
                  <Field label="Descrição"><input value={tDesc} onChange={e => setTDesc(e.target.value)} placeholder="Opcional" /></Field>
                </div>
                <div className="grid-span-2"><button className="btn primary" type="submit" disabled={tSaving}>{tSaving ? 'Salvando...' : 'Adicionar tarefa'}</button></div>
              </form>
            </>
          )}
        </div>
      </div>
    );
  }

  // --- RENDER: Task detail (timesheets) ---
  if (view.name === 'task') {
    const total = timesheets.reduce((s, x) => s + (Number(x.hours) || 0), 0);
    return (
      <div className="page page-top">
        <div className="card card-wide">
          <div className="row-between">
            <div>
              <p className="badge">Tarefa</p>
              <h1>{task?.title}</h1>
              <p className="subtitle">{task?.description || 'Sem descrição.'} {task?.assignee ? `· Resp.: ${task.assignee}` : ''}</p>
              <StatusBadge status={task?.status || 'todo'} />
            </div>
            <button className="btn secondary small" onClick={goBack}>Voltar</button>
          </div>

          <hr className="sep" />
          <h2 className="h2">Apontamentos de horas</h2>
          <p className="muted small-text">Total: <strong>{total.toFixed(2)} h</strong></p>
          <InlineError message={tsError} />
          {tsLoading ? <Loading /> : (
            timesheets.length === 0 ? <Empty text="Nenhum apontamento." /> : (
              <ul className="list">
                {timesheets.map(ts => (
                  <li key={ts.id} className="list-item">
                    <div>
                      <span className="list-title">{ts.date} · {ts.hours}h</span>
                      <span className="muted small-text"> — {ts.user || 'Usuário'}{ts.notes ? ` · ${ts.notes}` : ''}</span>
                    </div>
                    <div className="list-actions">
                      <button className="btn danger small" onClick={() => deleteTimesheet(ts.id)}>Remover</button>
                    </div>
                  </li>
                ))}
              </ul>
            )
          )}

          <h3 className="h3">Lançar horas</h3>
          <form onSubmit={createTimesheet} className="form grid2">
            <Field label="Data"><input type="date" value={tsDate} onChange={e => setTsDate(e.target.value)} required /></Field>
            <Field label="Horas"><input type="number" min="0.25" step="0.25" value={tsHours} onChange={e => setTsHours(e.target.value)} required placeholder="1.0" /></Field>
            <div className="grid-span-2">
              <Field label="Nota"><input value={tsNotes} onChange={e => setTsNotes(e.target.value)} placeholder="O que foi feito (opcional)" /></Field>
            </div>
            <div className="grid-span-2"><button className="btn primary" type="submit" disabled={tsSaving}>{tsSaving ? 'Salvando...' : 'Lançar hora'}</button></div>
          </form>
        </div>
      </div>
    );
  }

  return null;
}

function TaskList({ tasks, onOpen, onStatus, onDelete }) {
  if (!tasks || tasks.length === 0) return <Empty text="Nenhuma tarefa." />;
  return (
    <ul className="list">
      {tasks.map(t => (
        <li key={t.id} className="list-item">
          <button className="list-link" onClick={() => onOpen(t)}>
            <span className="list-title">{t.title}</span>
            <span className="muted small-text">{t.assignee ? `Resp.: ${t.assignee}` : 'Sem responsável'}{t.due_date ? ` · ${t.due_date}` : ''}</span>
          </button>
          <div className="list-actions">
            <select aria-label={`Status de ${t.title}`} value={t.status || 'todo'} onChange={e => onStatus(t, e.target.value)}>
              <option value="todo">A fazer</option>
              <option value="in_progress">Em andamento</option>
              <option value="done">Concluída</option>
            </select>
            <button className="btn danger small" onClick={() => onDelete(t.id)}>Remover</button>
          </div>
        </li>
      ))}
    </ul>
  );
}

function DeliverableTasks({ deliverable, projectId, onOpenTask, onChanged, onError, onSessionExpired }) {
  const [tasks, setTasks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [assignee, setAssignee] = useState('');
  const [saving, setSaving] = useState(false);

  function handleError(e) {
    if (e?.status === 401) { onSessionExpired?.(); return; }
    onError(e.message || 'Erro inesperado.');
  }

  async function load() {
    setLoading(true);
    try { setTasks(await api.listTasks({ deliverableId: deliverable.id })); }
    catch (e) { handleError(e); }
    finally { setLoading(false); }
  }

  useEffect(() => { if (open) load(); }, [open, deliverable.id]);

  async function addTask(e) {
    e.preventDefault();
    setSaving(true);
    try {
      await api.createTask({ project_id: projectId, deliverable_id: deliverable.id, title, assignee, status: 'todo' });
      setTitle(''); setAssignee('');
      await load();
      onChanged();
    } catch (e) { handleError(e); }
    finally { setSaving(false); }
  }

  async function setStatus(t, status) {
    try { await api.updateTask(t.id, { ...t, status }); await load(); }
    catch (e) { handleError(e); }
  }
  async function remove(id) {
    if (!confirm('Remover esta tarefa?')) return;
    try { await api.deleteTask(id); await load(); onChanged(); }
    catch (e) { handleError(e); }
  }

  return (
    <div className="deliverable-tasks">
      <button className="btn linkish" onClick={() => setOpen(o => !o)} aria-expanded={open}>
        {open ? '▾' : '▸'} Tarefas do entregável
      </button>
      {open && (
        <div className="nested">
          {loading ? <Loading /> : <TaskList tasks={tasks} onOpen={onOpenTask} onStatus={setStatus} onDelete={remove} />}
          <form onSubmit={addTask} className="form inline-form">
            <input value={title} onChange={e => setTitle(e.target.value)} required placeholder="Nova tarefa" aria-label="Título da nova tarefa" />
            <input value={assignee} onChange={e => setAssignee(e.target.value)} placeholder="Responsável" aria-label="Responsável" />
            <button className="btn primary small" type="submit" disabled={saving}>{saving ? '...' : 'Adicionar'}</button>
          </form>
        </div>
      )}
    </div>
  );
}
