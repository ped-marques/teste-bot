# Teste Bot - Login + Gestor de tarefas

App Node.js + Express + SQLite (`node:sqlite`) com front em React/Vite, login por cookie de sessão, logout e um gestor de tarefas (projetos, entregáveis, tarefas e apontamentos de horas).

## Usuário de teste
- **Usuário:** `admin`
- **Senha:** `123456`

O usuário é criado automaticamente no primeiro start, com a senha já gravada como hash (scrypt + salt).

## Como rodar
1. Instale as dependências:
   ```bash
   npm install
   ```
2. Ambiente de desenvolvimento (API + front):
   ```bash
   npm run dev
   ```
   - Front: http://localhost:5173
   - API: http://localhost:3000
3. Produção (build + servidor único):
   ```bash
   npm run build
   npm start
   ```
   Acesse: http://localhost:3000

Requisitos: Node.js 22.13+ (usa o módulo nativo `node:sqlite`).

## O que faz
- Tela de login (usuário e senha)
- Validação no backend com SQLite
- Sessão por cookie `HttpOnly` (`SameSite=Lax`, 24h), validada também no servidor
- Tela "Usuário logado" com nome do usuário e botão **Sair** (logout)
- API REST do gestor de tarefas (projetos, entregáveis, tarefas, horas)
- Servidor MCP local com as mesmas operações, para uso por agentes

## Modelo de dados

| Tabela | Campos | Status possíveis |
|---|---|---|
| `projects` | `id`, `name`, `description`, `status`, `created_at`, `updated_at` | `active` (padrão), `completed`, `archived` |
| `deliverables` | `id`, `project_id`, `name`, `description`, `due_date`, `status`, `created_at`, `updated_at` | `pending` (padrão), `in_progress`, `done` |
| `tasks` | `id`, `deliverable_id` (opcional), `project_id`, `title`, `description`, `status`, `assignee`, `due_date`, `created_at`, `updated_at` | `todo` (padrão), `in_progress`, `done` |
| `timesheets` | `id`, `task_id`, `user`, `date`, `hours`, `notes`, `created_at` | — |

Datas (`due_date`, `date`) usam texto ISO `YYYY-MM-DD`. `hours` é número maior que zero e no máximo 24 por apontamento.

As tabelas são criadas de forma idempotente (`CREATE TABLE IF NOT EXISTS`) no mesmo `app.db`. Nenhuma coluna das tabelas antigas (`users`, `sessions`) foi alterada.

## API

Todas as rotas do gestor exigem sessão válida (cookie `session`). Sem sessão: `401 {"error":"Não autenticado."}`.

Padrão de resposta: listas devolvem array JSON; criação devolve `201` com o objeto; atualização devolve `200` com o objeto; exclusão devolve `200 {"ok":true,"id":N}`. Erros: `400` validação, `401` sem sessão, `404` não encontrado, `500` JSON genérico sem stack trace.

### Login e sessão

#### `POST /api/login`
Corpo `{ "username": "admin", "password": "123456" }`.
- `200`: `{ "user": { "id": 1, "username": "admin", "name": "Administrador" } }` + `Set-Cookie: session=...`
- `400`: usuário/senha ausentes
- `401`: credenciais inválidas

#### `GET /api/me`
- `200`: `{ "user": { ... } }`
- `401`: sem sessão válida

#### `POST /api/logout`
- `200`: `{ "ok": true }` (cookie expirado, sessão apagada no banco)

### Projetos

| Método | Rota | Descrição |
|---|---|---|
| GET | `/api/projects` | Lista todos, com `deliverables_count` e `tasks_count` |
| POST | `/api/projects` | Corpo `{name, description?, status?}` |
| GET | `/api/projects/:id` | Detalhe com os mesmos contadores |
| PUT | `/api/projects/:id` | Corpo `{name?, description?, status?}` |
| DELETE | `/api/projects/:id` | **Cascata**: apaga entregáveis, tarefas e apontamentos do projeto |

Corpo de exemplo:
```json
{ "name": "Projeto Alpha", "description": "Principal", "status": "active" }
```

### Entregáveis

| Método | Rota | Descrição |
|---|---|---|
| GET | `/api/deliverables?projectId=X` | `projectId` obrigatório; aceita `status` opcional |
| POST | `/api/deliverables` | Corpo `{project_id, name, description?, due_date?, status?}` |
| GET | `/api/deliverables/:id` | Detalhe |
| PUT | `/api/deliverables/:id` | Corpo `{name?, description?, due_date?, status?}` |
| DELETE | `/api/deliverables/:id` | Apaga o entregável; tarefas dele continuam no projeto com `deliverable_id: null` |

### Tarefas

| Método | Rota | Descrição |
|---|---|---|
| GET | `/api/tasks?projectId=X` ou `?deliverableId=Y` | Pelo menos um filtro; aceita `status` opcional |
| POST | `/api/tasks` | Corpo `{project_id, deliverable_id?, title, description?, status?, assignee?, due_date?}` |
| GET | `/api/tasks/:id` | Detalhe |
| PUT | `/api/tasks/:id` | Corpo `{title?, description?, status?, assignee?, due_date?, deliverable_id?}` |
| DELETE | `/api/tasks/:id` | **Cascata**: apaga os apontamentos da tarefa |

Se `deliverable_id` for informado, precisa existir e pertencer ao `project_id` (senão `400`).

### Apontamentos de horas

| Método | Rota | Descrição |
|---|---|---|
| GET | `/api/timesheets?taskId=X` | `taskId` obrigatório |
| POST | `/api/timesheets` | Corpo `{task_id, date, hours, notes?}`; `user` vem da sessão |
| GET | `/api/timesheets/:id` | Detalhe |
| PUT | `/api/timesheets/:id` | Corpo `{date?, hours?, notes?}` |
| DELETE | `/api/timesheets/:id` | Apaga o apontamento |

Exemplo:
```bash
curl -s -c jar.txt -X POST localhost:3000/api/login \
  -H 'Content-Type: application/json' \
  -d '{"username":"admin","password":"123456"}'

curl -s -b jar.txt -X POST localhost:3000/api/projects \
  -H 'Content-Type: application/json' \
  -d '{"name":"Projeto Alpha"}'
```

## Servidor MCP (gestor de tarefas)

`server/mcp-server.js` expõe as mesmas operações via MCP (transporte **stdio**), lendo e escrevendo direto no `app.db`. Não precisa do servidor HTTP rodando e não pede login (uso local e confiável). São 16 ferramentas:

- `list_projects`, `create_project`, `update_project`, `delete_project`
- `list_deliverables(project_id, status?)`, `create_deliverable`, `update_deliverable`, `delete_deliverable`
- `list_tasks(project_id?, deliverable_id?, status?)`, `create_task`, `update_task`, `delete_task`
- `list_timesheets(task_id)`, `log_timesheet`, `update_timesheet`, `delete_timesheet`

`log_timesheet` aceita `user` e usa `mcp` como padrão.

### Rodar e registrar no OpenBot

```bash
# a partir da raiz do projeto
npm run mcp
# equivalente a: node server/mcp-server.js
```

No OpenBot, cadastre um servidor MCP do tipo **stdio** com:
- comando: `node`
- argumento: `server/mcp-server.js`
- diretório de trabalho: a raiz deste projeto

Depois de conectado, as ferramentas aparecem com os nomes acima. Para conferir rapidamente pelo terminal, um cliente MCP qualquer consegue listar as 16 ferramentas e chamar `list_projects`.

## Segurança
- Senhas são gravadas como `salt:hash` (scrypt, 64 bytes, salt aleatório de 16 bytes) e comparadas com `crypto.timingSafeEqual`. Não há senha em texto puro no banco.
- Sessão em cookie `HttpOnly` com token aleatório de 32 bytes e `SameSite=Lax`, válida por 24h no cliente e no servidor.
- O cookie recebe `Secure` quando `NODE_ENV=production` (ou `COOKIE_SECURE=true`). Em HTTP local o `Secure` fica desligado de propósito, senão o navegador descarta o cookie; em produção o app deve estar atrás de HTTPS.
- Cookie malformado é tratado como "sem sessão" (401 em `/api/me`, no-op em `/api/logout`), sem erro 500 nem stack trace na resposta.
- Todas as consultas usam SQL parametrizado.
- O banco abre com `busy_timeout=5000` e `journal_mode=WAL`, para permitir uso simultâneo do servidor HTTP e do MCP sem erro de "database is locked".
- Para uso real: servir atrás de HTTPS, adicionar rate limit no login, CSP e backup do `app.db`.

### Sobre o MCP (acesso local)
- O MCP é acesso local completo às tabelas de tarefas, sem autenticação. Isso é esperado neste projeto (uso na mesma máquina, por um agente confiável).
- `log_timesheet` aceita o campo `user` com valor arbitrário e usa `mcp` como padrão. Não há amarração com a sessão do app web.
- Qualquer cliente MCP conectado ao servidor pode ler, criar, alterar e apagar todos os dados das tabelas de tarefas. Não exponha este processo para fora da máquina.
- O MCP não expõe login nem o hash de senha dos usuários; ele acessa apenas o domínio de tarefas.
