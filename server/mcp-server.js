#!/usr/bin/env node
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import {
  listProjects,
  createProject,
  updateProject,
  deleteProject,
  listDeliverables,
  createDeliverable,
  updateDeliverable,
  deleteDeliverable,
  listTasks,
  createTask,
  updateTask,
  deleteTask,
  listTimesheets,
  createTimesheet,
  updateTimesheet,
  deleteTimesheet
} from './task-service.js';

// Servidor MCP local (stdio) do gestor de tarefas. Acessa o mesmo app.db
// diretamente, sem depender do servidor HTTP. Roda em ambiente confiável:
// não exige login (uso via OpenBot na mesma máquina).
// A conexão é criada por server/db.js (importada por task-service.js), que já
// aplica PRAGMA busy_timeout e journal_mode=WAL para convivência com o servidor HTTP.

const server = new McpServer(
  { name: 'teste-bot-task-manager', version: '1.0.0' },
  {
    instructions:
      'Gestor de tarefas do projeto teste-bot: projetos, entregáveis, tarefas e apontamentos de horas. ' +
      'Use os IDs numéricos retornados pelas listagens antes de atualizar ou apagar. ' +
      'Datas no formato YYYY-MM-DD. Apontamentos de horas usam "user" (padrão: mcp).'
  }
);

function ok(data) {
  return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
}

function fail(err) {
  return { isError: true, content: [{ type: 'text', text: err?.message || String(err) }] };
}

function tool(handler) {
  return async (args) => {
    try {
      return ok(await handler(args ?? {}));
    } catch (err) {
      return fail(err);
    }
  };
}

const id = z.number().int().positive().describe('ID numérico');
const projectId = z.number().int().positive().describe('ID do projeto');
const isoDate = z.string().describe('Data no formato YYYY-MM-DD');
const statusProject = z.enum(['active', 'completed', 'archived']);
const statusDeliverable = z.enum(['pending', 'in_progress', 'done']);
const statusTask = z.enum(['todo', 'in_progress', 'done']);

// --------------------------------------------------------------------------
// Projects
// --------------------------------------------------------------------------

server.registerTool(
  'list_projects',
  { title: 'Listar projetos', description: 'Lista todos os projetos com contagem de entregáveis e tarefas.' },
  tool(() => listProjects())
);

server.registerTool(
  'create_project',
  {
    title: 'Criar projeto',
    description: 'Cria um projeto. "name" é obrigatório; status padrão é "active".',
    inputSchema: {
      name: z.string().min(1).max(200),
      description: z.string().max(5000).optional(),
      status: statusProject.optional()
    }
  },
  tool((args) => createProject(args))
);

server.registerTool(
  'update_project',
  {
    title: 'Atualizar projeto',
    description: 'Atualiza campos de um projeto existente.',
    inputSchema: {
      id,
      name: z.string().min(1).max(200).optional(),
      description: z.string().max(5000).nullable().optional(),
      status: statusProject.optional()
    }
  },
  tool(({ id: projectIdArg, ...patch }) => updateProject(projectIdArg, patch))
);

server.registerTool(
  'delete_project',
  {
    title: 'Apagar projeto',
    description: 'Apaga o projeto e, em cascata, seus entregáveis, tarefas e apontamentos.',
    inputSchema: { id }
  },
  tool(({ id: projectIdArg }) => deleteProject(projectIdArg))
);

// --------------------------------------------------------------------------
// Deliverables
// --------------------------------------------------------------------------

server.registerTool(
  'list_deliverables',
  {
    title: 'Listar entregáveis',
    description: 'Lista os entregáveis de um projeto, opcionalmente filtrando por status.',
    inputSchema: { project_id: projectId, status: statusDeliverable.optional() }
  },
  tool((args) => listDeliverables({ projectId: args.project_id, status: args.status }))
);

server.registerTool(
  'create_deliverable',
  {
    title: 'Criar entregável',
    description: 'Cria um entregável em um projeto. Status padrão: "pending".',
    inputSchema: {
      project_id: projectId,
      name: z.string().min(1).max(200),
      description: z.string().max(5000).optional(),
      due_date: isoDate.optional(),
      status: statusDeliverable.optional()
    }
  },
  tool((args) => createDeliverable(args))
);

server.registerTool(
  'update_deliverable',
  {
    title: 'Atualizar entregável',
    description: 'Atualiza campos de um entregável existente.',
    inputSchema: {
      id,
      name: z.string().min(1).max(200).optional(),
      description: z.string().max(5000).nullable().optional(),
      due_date: isoDate.nullable().optional(),
      status: statusDeliverable.optional()
    }
  },
  tool(({ id: deliverableId, ...patch }) => updateDeliverable(deliverableId, patch))
);

server.registerTool(
  'delete_deliverable',
  {
    title: 'Apagar entregável',
    description: 'Apaga o entregável. As tarefas dele continuam no projeto, sem entregável.',
    inputSchema: { id }
  },
  tool(({ id: deliverableId }) => deleteDeliverable(deliverableId))
);

// --------------------------------------------------------------------------
// Tasks
// --------------------------------------------------------------------------

server.registerTool(
  'list_tasks',
  {
    title: 'Listar tarefas',
    description: 'Lista tarefas por projeto e/ou entregável, com filtro opcional de status.',
    inputSchema: {
      project_id: projectId.optional(),
      deliverable_id: z.number().int().positive().optional(),
      status: statusTask.optional()
    }
  },
  tool((args) =>
    listTasks({ projectId: args.project_id, deliverableId: args.deliverable_id, status: args.status })
  )
);

server.registerTool(
  'create_task',
  {
    title: 'Criar tarefa',
    description:
      'Cria uma tarefa. "project_id" é obrigatório; entregável é opcional. Status padrão: "todo".',
    inputSchema: {
      project_id: projectId,
      deliverable_id: z.number().int().positive().optional(),
      title: z.string().min(1).max(300),
      description: z.string().max(5000).optional(),
      status: statusTask.optional(),
      assignee: z.string().max(120).optional(),
      due_date: isoDate.optional()
    }
  },
  tool((args) => createTask(args))
);

server.registerTool(
  'update_task',
  {
    title: 'Atualizar tarefa',
    description: 'Atualiza campos de uma tarefa existente (inclusive mover de entregável).',
    inputSchema: {
      id,
      title: z.string().min(1).max(300).optional(),
      description: z.string().max(5000).nullable().optional(),
      status: statusTask.optional(),
      assignee: z.string().max(120).nullable().optional(),
      due_date: isoDate.nullable().optional(),
      deliverable_id: z.number().int().positive().nullable().optional()
    }
  },
  tool(({ id: taskId, ...patch }) => updateTask(taskId, patch))
);

server.registerTool(
  'delete_task',
  {
    title: 'Apagar tarefa',
    description: 'Apaga a tarefa e os apontamentos de horas dela.',
    inputSchema: { id }
  },
  tool(({ id: taskId }) => deleteTask(taskId))
);

// --------------------------------------------------------------------------
// Timesheets
// --------------------------------------------------------------------------

server.registerTool(
  'list_timesheets',
  {
    title: 'Listar apontamentos',
    description: 'Lista os apontamentos de horas de uma tarefa.',
    inputSchema: { task_id: z.number().int().positive() }
  },
  tool(({ task_id: taskId }) => listTimesheets({ taskId }))
);

server.registerTool(
  'log_timesheet',
  {
    title: 'Apontar horas',
    description:
      'Registra horas em uma tarefa. "date" (YYYY-MM-DD) e "hours" (> 0, até 24) são obrigatórios. "user" padrão: "mcp".',
    inputSchema: {
      task_id: z.number().int().positive(),
      date: isoDate,
      hours: z.number().positive().max(24),
      notes: z.string().max(5000).optional(),
      user: z.string().max(120).optional()
    }
  },
  tool((args) => createTimesheet(args, args.user?.trim() || 'mcp'))
);

server.registerTool(
  'update_timesheet',
  {
    title: 'Atualizar apontamento',
    description: 'Atualiza data, horas ou notas de um apontamento.',
    inputSchema: {
      id,
      date: isoDate.optional(),
      hours: z.number().positive().max(24).optional(),
      notes: z.string().max(5000).nullable().optional()
    }
  },
  tool(({ id: timesheetId, ...patch }) => updateTimesheet(timesheetId, patch))
);

server.registerTool(
  'delete_timesheet',
  {
    title: 'Apagar apontamento',
    description: 'Apaga um apontamento de horas.',
    inputSchema: { id }
  },
  tool(({ id: timesheetId }) => deleteTimesheet(timesheetId))
);

const transport = new StdioServerTransport();
await server.connect(transport);
console.error('[mcp] gestor de tarefas pronto (stdio)');
