import { useState, type ReactNode } from 'react';
import { IconChevronDown, IconChevronRight, IconRefresh, IconX } from '@tabler/icons-react';

export function IconButton(props: {
  title: string;
  onClick: (event: React.MouseEvent) => void;
  children: ReactNode;
  danger?: boolean;
  disabled?: boolean;
  className?: string;
  active?: boolean;
  loading?: boolean;
}) {
  const { title, onClick, children, danger, disabled, className, active, loading } = props;
  return (
    <button
      type="button"
      className={`ct-icon-btn${danger ? ' danger' : ''}${active ? ' active' : ''}${loading ? ' loading' : ''}${className ? ` ${className}` : ''}`}
      title={title}
      aria-label={title}
      aria-busy={loading || undefined}
      disabled={disabled || loading}
      onClick={(event) => {
        event.stopPropagation();
        onClick(event);
      }}
    >
      {loading ? <IconRefresh size={14} className="ct-spin" /> : children}
    </button>
  );
}

export function ActionButton(props: {
  label: string;
  onClick: (event: React.MouseEvent) => void;
  icon?: ReactNode;
  danger?: boolean;
  primary?: boolean;
  disabled?: boolean;
  title?: string;
  loading?: boolean;
}) {
  const { label, onClick, icon, danger, primary, disabled, title, loading } = props;
  return (
    <button
      type="button"
      className={`ct-btn${danger ? ' danger' : ''}${primary ? ' primary' : ''}${loading ? ' loading' : ''}`}
      title={title || label}
      aria-busy={loading || undefined}
      disabled={disabled || loading}
      onClick={(event) => {
        event.stopPropagation();
        onClick(event);
      }}
    >
      {loading ? <IconRefresh size={13} className="ct-spin" /> : icon}
      <span>{label}</span>
    </button>
  );
}

export function StateDot({ state }: { state: string }) {
  const normalized = (state || '').toLowerCase();
  const cls =
    normalized === 'running'
      ? 'running'
      : normalized === 'paused' || normalized === 'restarting' || normalized === 'starting' || normalized === 'stopping'
        ? 'pending'
        : normalized === 'exited' || normalized === 'dead' || normalized === 'stopped' || normalized === 'removing'
          ? 'stopped'
          : normalized === 'created' || normalized === 'configured'
            ? 'created'
            : 'idle';
  return <span className={`ct-dot ${cls}`} title={state} />;
}

export function Section(props: {
  title: string;
  icon: ReactNode;
  count?: number;
  defaultOpen?: boolean;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(props.defaultOpen !== false);
  return (
    <section className="ct-section">
      <div className="ct-section-header" onClick={() => setOpen((value) => !value)}>
        <span className="ct-section-chevron">
          {open ? <IconChevronDown size={14} /> : <IconChevronRight size={14} />}
        </span>
        <span className="ct-section-icon">{props.icon}</span>
        <span className="ct-section-title">{props.title}</span>
        {typeof props.count === 'number' && <span className="ct-count">{props.count}</span>}
        {props.actions && (
          <span className="ct-section-actions" onClick={(event) => event.stopPropagation()}>
            {props.actions}
          </span>
        )}
      </div>
      {open && <div className="ct-section-body">{props.children}</div>}
    </section>
  );
}

export function Modal(props: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  return (
    <div className="ct-modal-backdrop" onMouseDown={props.onClose}>
      <div
        className={`ct-modal${props.wide ? ' wide' : ''}`}
        role="dialog"
        aria-label={props.title}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="ct-modal-header">
          <span>{props.title}</span>
          <IconButton title="Close" onClick={props.onClose}>
            <IconX size={14} />
          </IconButton>
        </div>
        <div className="ct-modal-body">{props.children}</div>
        {props.footer && <div className="ct-modal-footer">{props.footer}</div>}
      </div>
    </div>
  );
}

export interface ToastItem {
  id: number;
  kind: 'info' | 'success' | 'warning' | 'error';
  message: string;
}

export function Toasts(props: { toasts: ToastItem[]; onDismiss: (id: number) => void }) {
  if (props.toasts.length === 0) return null;
  return (
    <div className="ct-toasts">
      {props.toasts.map((toast) => (
        <div key={toast.id} className={`ct-toast ${toast.kind}`}>
          <span className="ct-toast-message">{toast.message}</span>
          <button type="button" className="ct-toast-close" onClick={() => props.onDismiss(toast.id)}>
            <IconX size={12} />
          </button>
        </div>
      ))}
    </div>
  );
}

export function Field(props: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  type?: string;
  hint?: string;
}) {
  return (
    <label className="ct-field">
      <span className="ct-field-label">{props.label}</span>
      <input
        className="ct-input"
        type={props.type || 'text'}
        value={props.value}
        placeholder={props.placeholder}
        onChange={(event) => props.onChange(event.target.value)}
      />
      {props.hint && <span className="ct-field-hint">{props.hint}</span>}
    </label>
  );
}
