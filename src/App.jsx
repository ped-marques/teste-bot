import { useEffect, useState } from 'react';
import TaskManager from './TaskManager.jsx';

export default function App() {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [screen, setScreen] = useState('home'); // home | tasks

  function handleSessionExpired() {
    setUser(null);
    setScreen('home');
    setPassword('');
    setError('Sua sessão expirou. Faça login novamente.');
  }

  useEffect(() => {
    fetch('/api/me', { credentials: 'same-origin' })
      .then(async (r) => {
        if (!r.ok) return null;
        const data = await r.json();
        return data.user;
      })
      .then((u) => setUser(u))
      .catch(() => setUser(null))
      .finally(() => setLoading(false));
  }, []);

  async function handleLogin(e) {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const r = await fetch('/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ username, password })
      });
      const data = await r.json();
      if (!r.ok) {
        setError(data.error || 'Falha no login.');
        return;
      }
      setUser(data.user);
      setPassword('');
      setScreen('home');
    } catch {
      setError('Não foi possível conectar ao servidor.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleLogout() {
    await fetch('/api/logout', { method: 'POST', credentials: 'same-origin' }).catch(() => {});
    setUser(null);
    setUsername('');
    setPassword('');
    setError('');
    setScreen('home');
  }

  if (loading) {
    return (
      <div className="page">
        <div className="card"><p role="status">Carregando...</p></div>
      </div>
    );
  }

  if (user) {
    if (screen === 'tasks') {
      return <TaskManager user={user} onBack={() => setScreen('home')} onSessionExpired={handleSessionExpired} />;
    }
    return (
      <div className="page">
        <div className="card">
          <p className="badge">Acesso liberado</p>
          <h1>Usuário logado</h1>
          <p className="welcome">Bem-vindo, <strong>{user.name}</strong>!</p>
          <div className="info">
            <div><span className="label">Usuário</span><span>{user.username}</span></div>
            <div><span className="label">Nome</span><span>{user.name}</span></div>
          </div>
          <button className="btn primary" onClick={() => setScreen('tasks')}>Abrir gestor de tarefas</button>
          <button className="btn secondary" onClick={handleLogout}>Sair</button>
        </div>
      </div>
    );
  }

  return (
    <div className="page">
      <div className="card">
        <p className="badge">Teste Bot</p>
        <h1>Entrar</h1>
        <p className="subtitle">Faça login para acessar a área do usuário.</p>
        <form onSubmit={handleLogin} className="form">
          <label>
            Usuário
            <input
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="admin"
              autoComplete="username"
              required
              autoFocus
            />
          </label>
          <label>
            Senha
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••"
              autoComplete="current-password"
              required
            />
          </label>
          {error && <p className="error" role="alert">{error}</p>}
          <button className="btn primary" type="submit" disabled={submitting}>
            {submitting ? 'Entrando...' : 'Entrar'}
          </button>
        </form>
        <p className="hint">Dica: <code>admin</code> / <code>123456</code></p>
      </div>
    </div>
  );
}
