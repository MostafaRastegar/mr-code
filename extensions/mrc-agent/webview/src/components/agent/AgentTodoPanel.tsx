'use client';

import { useState } from 'react';
import {
  IconChevronDown,
  IconChevronRight,
  IconListCheck,
  IconMaximize,
} from '@tabler/icons-react';
import type { TodoItem, TodoStatus } from './projections';

const STATUS_LABELS: Record<TodoStatus, string> = {
  pending: 'Pending',
  in_progress: 'In progress',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

export function AgentTodoPanel({
  todos,
  onOpenFullView,
}: {
  todos: TodoItem[];
  onOpenFullView?: () => void;
}) {
  const [collapsed, setCollapsed] = useState(true);
  if (todos.length === 0) return null;
  const completed = todos.filter((item) => item.status === 'completed').length;
  const active = todos.filter(
    (item) => item.status === 'in_progress' || item.status === 'pending'
  ).length;
  const current =
    todos.find((item) => item.status === 'in_progress') ??
    todos.find((item) => item.status === 'pending');
  const percent = Math.round((completed / todos.length) * 100);

  return (
    <div
      className={`agent-todo-panel${collapsed ? ' collapsed' : ''}`}
      aria-label="Agent todo list"
    >
      <div className="agent-todo-head">
        <button
          type="button"
          className="agent-todo-toggle"
          onClick={() => setCollapsed((value) => !value)}
          aria-expanded={!collapsed}
          title={collapsed ? 'Expand todo list' : 'Collapse todo list'}
        >
          <span className="agent-todo-title">
            <IconListCheck size={14} /> Todo
          </span>
          <span className="agent-todo-count">
            {completed}/{todos.length} completed
            {active > 0 ? ` · ${active} active` : ''}
          </span>
          {collapsed ? <IconChevronRight size={14} /> : <IconChevronDown size={14} />}
        </button>
        {onOpenFullView && (
          <button
            type="button"
            className="agent-todo-open"
            onClick={onOpenFullView}
            title="Open full todo list"
            aria-label="Open full todo list"
          >
            <IconMaximize size={12} />
            <span>Open</span>
          </button>
        )}
      </div>
      <div className="agent-todo-progress" aria-hidden="true">
        <span style={{ width: `${percent}%` }} />
      </div>
      {collapsed && current && (
        <button
          type="button"
          className="agent-todo-current"
          onClick={() => onOpenFullView?.()}
          title={current.content}
          disabled={!onOpenFullView}
        >
          <span
            className="agent-todo-status"
            aria-label={STATUS_LABELS[current.status]}
          />
          <span className="agent-todo-text">{current.content}</span>
        </button>
      )}
      {!collapsed && (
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
      )}
    </div>
  );
}
