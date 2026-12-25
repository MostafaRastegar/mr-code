import { useEffect, type ReactNode } from 'react';
import { IconX } from './Icons';

interface ModalProps {
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  width?: number;
}

export function Modal({ title, onClose, children, footer, width = 520 }: ModalProps) {
  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [onClose]);

  return (
    <div className="db-modal-overlay" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="db-modal" style={{ width }} role="dialog" aria-label={title}>
        <div className="db-modal-header">
          <span className="db-modal-title">{title}</span>
          <button className="db-icon-btn" onClick={onClose} title="Close">
            <IconX size={14} />
          </button>
        </div>
        <div className="db-modal-body">{children}</div>
        {footer ? <div className="db-modal-footer">{footer}</div> : null}
      </div>
    </div>
  );
}
