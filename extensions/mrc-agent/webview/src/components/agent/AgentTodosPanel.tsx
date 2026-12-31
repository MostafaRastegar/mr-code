'use client';

import {
  IconCircleCheck,
  IconCircleX,
  IconClock,
  IconListCheck,
  IconLoader2,
} from '@tabler/icons-react';
import type { TodoItem, TodoStatus } from './projections';

const STATUS_LABELS: Record<TodoStatus, string> = {
  pending: 'Pending',
  in_progress: 'In progress',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

function statusIcon(status: TodoStatus) {
  if (status === 'completed') return <IconCircleCheck size={16} />;
  if (status === 'in_progress') return <IconLoader2 size={16} className="forge-spin" />;
  if (status === 'cancelled') return <IconCircleX size={16} />;
  return <IconClock size={16} />;
}

export function AgentTodosPanel({ todos }: { todos: TodoItem[] }) {
  const completed = todos.filter((item) => item.status === 'completed').length;
  const inProgress = todos.filter((item) => item.status === 'in_progress').length;
  const pending = todos.filter((item) => item.status === 'pending').length;
  const cancelled = todos.filter((item) => item.status === 'cancelled').length;
  const percent = todos.length > 0 ? Math.round((completed / todos.length) * 100) : 0;
  const active = todos.find((item) => item.status === 'in_progress');

  return (
    <div className="forge-tab-panel forge-todos-panel">
      <div className="forge-panel-head">
        <div>
          <h2 className="forge-panel-title">Todo list</h2>
          <p className="forge-panel-sub">
            Latest task list and progress from the current session.
          </p>
        </div>
      </div>

      {todos.length === 0 ? (
        <div className="forge-context-card">
          <p className="forge-todo-empty">No todo list has been recorded for this session yet.</p>
        </div>
      ) : (
        <>
          <div className="forge-context-card forge-todo-summary">
            <div className="forge-context-top">
              <span>Progress</span>
              <span>{percent}% complete</span>
            </div>
            <div className="forge-todo-summary-main">
              <span className="forge-todo-summary-count">
                {completed}/{todos.length}
              </span>
              <span className="forge-todo-summary-label">tasks completed</span>
            </div>
            <div className="forge-progress" aria-hidden="true">
              <div className="forge-progress-bar" style={{ width: `${percent}%` }} />
            </div>
            <div className="forge-todo-stats">
              <span className="forge-todo-stat in_progress">
                <strong>{inProgress}</strong> In progress
              </span>
              <span className="forge-todo-stat pending">
                <strong>{pending}</strong> Pending
              </span>
              <span className="forge-todo-stat completed">
                <strong>{completed}</strong> Completed
              </span>
              <span className="forge-todo-stat cancelled">
                <strong>{cancelled}</strong> Cancelled
              </span>
            </div>
            {active && (
              <div className="forge-todo-active">
                <span className="forge-todo-active-label">
                  <IconListCheck size={13} /> Current task
                </span>
                <span className="forge-todo-active-text">{active.content}</span>
              </div>
            )}
          </div>

          <div className="forge-context-section">
            <div className="forge-context-section-head">
              <span>All tasks</span>
              <span className="agent-todo-count">{todos.length} items</span>
            </div>
            <ul className="forge-todo-full-list">
              {todos.map((item, index) => (
                <li
                  key={`${index}:${item.content}`}
                  className={`forge-todo-full-item status-${item.status}`}
                >
                  <span className="forge-todo-full-icon" aria-hidden="true">
                    {statusIcon(item.status)}
                  </span>
                  <span className="forge-todo-full-index">{index + 1}</span>
                  <span className="forge-todo-full-content">{item.content}</span>
                  <span className="forge-todo-full-meta">
                    {item.priority && (
                      <span className={`forge-todo-priority priority-${item.priority}`}>
                        {item.priority}
                      </span>
                    )}
                    <span className={`forge-todo-status-badge status-${item.status}`}>
                      {STATUS_LABELS[item.status]}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </>
      )}
    </div>
  );
}
