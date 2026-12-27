'use client';

import { IconListCheck } from '@tabler/icons-react';
import type { TodoItem, TodoStatus } from './projections';

const STATUS_LABELS: Record<TodoStatus, string> = {
  pending: 'Pending',
  in_progress: 'In progress',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

export function AgentTodoPanel({ todos }: { todos: TodoItem[] }) {
  if (todos.length === 0) return null;
  const completed = todos.filter((item) => item.status === 'completed').length;
  const active = todos.filter(
    (item) => item.status === 'in_progress' || item.status === 'pending'
  ).length;
  const percent = Math.round((completed / todos.length) * 100);

  return (
    <div className="agent-todo-panel" aria-label="Agent todo list">
      <div className="agent-todo-head">
        <span className="agent-todo-title">
          <IconListCheck size={14} /> Todo
        </span>
        <span className="agent-todo-count">
          {completed}/{todos.length} completed
          {active > 0 ? ` · ${active} active` : ''}
        </span>
      </div>
      <div className="agent-todo-progress" aria-hidden="true">
        <span style={{ width: `${percent}%` }} />
      </div>
      <ul className="agent-todo-list">
        {todos.map((item, index) => (
          <li
            key={`${index}:${item.content}`}
            className={`agent-todo-item status-${item.status}`}
            title={STATUS_LABELS[item.status]}
          >
            <span className="agent-todo-status" aria-label={STATUS_LABELS[item.status]} />
            <span className="agent-todo-text">{item.content}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
