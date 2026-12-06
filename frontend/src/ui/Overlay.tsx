import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { Button, IconButton } from './Button';
import { Field, Textarea } from './Form';
import { cn } from './cn';

/* ───────── Modal / Dialog ───────── */

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  size?: 'sm' | 'md' | 'lg';
  sheetOnMobile?: boolean;
  icon?: ReactNode;
  iconTone?: 'accent' | 'danger' | 'warning';
  footer?: ReactNode;
  children: ReactNode;
}

export function Modal({
  open,
  onClose,
  title,
  description,
  size = 'md',
  sheetOnMobile = true,
  icon,
  iconTone = 'accent',
  footer,
  children,
}: ModalProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    document.addEventListener('keydown', onKey);
    panelRef.current?.focus();
    return () => {
      document.removeEventListener('keydown', onKey);
      prev?.focus?.();
    };
  }, [open]);

  if (!open) return null;

  return (
    <div
      className={cn('ui-overlay', sheetOnMobile && 'ui-overlay--sheet')}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        className={cn('ui-modal', size !== 'md' && `ui-modal--${size}`)}
      >
        <div className="ui-modal__header">
          <div style={{ display: 'flex', gap: 'var(--space-3)', alignItems: 'flex-start' }}>
            {icon && (
              <div className={cn('ui-modal__icon', iconTone !== 'accent' && `ui-modal__icon--${iconTone}`)}>
                {icon}
              </div>
            )}
            <div>
              <h2 className="ui-modal__title">{title}</h2>
              {description && <p className="ui-modal__desc">{description}</p>}
            </div>
          </div>
          <IconButton label="Close" size="sm" onClick={onClose}>
            <X size={18} />
          </IconButton>
        </div>
        <div className="ui-modal__body">{children}</div>
        {footer && <div className="ui-modal__footer">{footer}</div>}
      </div>
    </div>
  );
}

/* ───────── Drawer ───────── */

export function Drawer({
  open,
  onClose,
  title,
  side = 'end',
  size = 'md',
  footer,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  side?: 'start' | 'end';
  size?: 'md' | 'lg';
  footer?: ReactNode;
  children: ReactNode;
}) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  if (!open) return null;

  return (
    <div
      className={cn('ui-overlay ui-overlay--drawer', side === 'end' && 'ui-overlay--drawer-end')}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside className={cn('ui-drawer', size === 'lg' && 'ui-drawer--lg')} role="dialog" aria-modal="true">
        <div className="ui-drawer__header">
          <h3>{title}</h3>
          <IconButton label="Close" size="sm" onClick={onClose}>
            <X size={18} />
          </IconButton>
        </div>
        <div className="ui-drawer__body">{children}</div>
        {footer && <div className="ui-drawer__footer">{footer}</div>}
      </aside>
    </div>
  );
}

/* ───────── Confirm Dialog (with optional required reason) ───────── */

export interface ConfirmDialogProps {
  open: boolean;
  onClose: () => void;
  onConfirm: (reason: string) => void | Promise<void>;
  title: ReactNode;
  message: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  requireReason?: boolean;
  reasonLabel?: string;
  reasonPlaceholder?: string;
  loading?: boolean;
}

export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  danger = false,
  requireReason = false,
  reasonLabel = 'Reason',
  reasonPlaceholder,
  loading = false,
}: ConfirmDialogProps) {
  const [reason, setReason] = useState('');
  const [err, setErr] = useState('');

  useEffect(() => {
    if (open) {
      setReason('');
      setErr('');
    }
  }, [open]);

  const submit = async () => {
    if (requireReason && !reason.trim()) {
      setErr(reasonLabel);
      return;
    }
    await onConfirm(reason.trim());
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="sm"
      title={title}
      icon={<AlertTriangle size={20} />}
      iconTone={danger ? 'danger' : 'warning'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={loading}>
            {cancelLabel}
          </Button>
          <Button variant={danger ? 'danger' : 'primary'} onClick={submit} loading={loading}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <p style={{ color: 'var(--text-2)', fontSize: 'var(--text-sm)' }}>{message}</p>
      {requireReason && (
        <div className="ui-confirm__reason">
          <Field label={reasonLabel} required error={err}>
            <Textarea
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
                setErr('');
              }}
              placeholder={reasonPlaceholder}
              invalid={Boolean(err)}
            />
          </Field>
        </div>
      )}
    </Modal>
  );
}

/* ───────── Toast System ───────── */

export type ToastTone = 'info' | 'success' | 'warning' | 'danger';
interface ToastItem {
  id: number;
  tone: ToastTone;
  title: string;
  description?: string;
}

interface ToastContextValue {
  push: (t: Omit<ToastItem, 'id'>) => void;
  success: (title: string, description?: string) => void;
  error: (title: string, description?: string) => void;
  info: (title: string, description?: string) => void;
}

const ToastCtx = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const idRef = useRef(1);

  const dismiss = useCallback((id: number) => {
    setItems((prev) => prev.filter((x) => x.id !== id));
  }, []);

  const push = useCallback(
    (t: Omit<ToastItem, 'id'>) => {
      const id = idRef.current++;
      setItems((prev) => [...prev.slice(-4), { ...t, id }]);
      setTimeout(() => dismiss(id), 4500);
    },
    [dismiss],
  );

  const success = useCallback((title: string, description?: string) => push({ tone: 'success', title, description }), [push]);
  const error = useCallback((title: string, description?: string) => push({ tone: 'danger', title, description }), [push]);
  const info = useCallback((title: string, description?: string) => push({ tone: 'info', title, description }), [push]);

  return (
    <ToastCtx.Provider value={{ push, success, error, info }}>
      {children}
      <div className="ui-toasts" aria-live="polite" aria-atomic="true">
        {items.map((t) => {
          const Icon =
            t.tone === 'success'
              ? CheckCircle2
              : t.tone === 'warning'
                ? AlertTriangle
                : t.tone === 'danger'
                  ? XCircle
                  : Info;
          return (
            <div key={t.id} className={cn('ui-toast', `ui-toast--${t.tone}`)} role="status">
              <span className="ui-toast__icon">
                <Icon size={18} />
              </span>
              <div className="ui-toast__body">
                <div className="ui-toast__title">{t.title}</div>
                {t.description && <div className="ui-toast__desc">{t.description}</div>}
              </div>
              <IconButton label="Dismiss" size="sm" onClick={() => dismiss(t.id)}>
                <X size={16} />
              </IconButton>
            </div>
          );
        })}
      </div>
    </ToastCtx.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastCtx);
  if (!ctx) throw new Error('useToast must be used within ToastProvider');
  return ctx;
}
