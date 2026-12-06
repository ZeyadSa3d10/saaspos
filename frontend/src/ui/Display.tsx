import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Info,
  TrendingDown,
  TrendingUp,
  XCircle,
} from 'lucide-react';
import { cn } from './cn';

export interface CardProps {
  title?: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  footer?: ReactNode;
  flat?: boolean;
  interactive?: boolean;
  flush?: boolean;
  className?: string;
  children: ReactNode;
}

export function Card({
  title,
  subtitle,
  actions,
  footer,
  flat,
  interactive,
  flush,
  className,
  children,
}: CardProps) {
  return (
    <section
      className={cn(
        'ui-card',
        flat && 'ui-card--flat',
        interactive && 'ui-card--interactive',
        className,
      )}
    >
      {(title || subtitle || actions) && (
        <header className="ui-card__header">
          <div>
            {title && <h3 className="ui-card__title">{title}</h3>}
            {subtitle && <p className="ui-card__subtitle">{subtitle}</p>}
          </div>
          {actions && <div>{actions}</div>}
        </header>
      )}
      <div className={cn('ui-card__body', flush && 'ui-card__body--flush')}>{children}</div>
      {footer && <footer className="ui-card__footer">{footer}</footer>}
    </section>
  );
}

export type Tone = 'neutral' | 'success' | 'warning' | 'danger' | 'info' | 'accent';

export function Badge({
  tone = 'neutral',
  dot,
  children,
  className,
}: {
  tone?: Tone;
  dot?: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span className={cn('ui-badge', tone !== 'neutral' && `ui-badge--${tone}`, className)}>
      {dot && <span className="ui-badge__dot" aria-hidden="true" />}
      {children}
    </span>
  );
}

const STATUS_TONES: Record<string, Tone> = {
  Active: 'success',
  Completed: 'success',
  Paid: 'success',
  Verified: 'success',
  Ready: 'success',
  Seated: 'success',
  ExpiringSoon: 'warning',
  InGrace: 'warning',
  PendingApproval: 'warning',
  AwaitingVerification: 'warning',
  Pending: 'warning',
  InKitchen: 'info',
  Confirmed: 'info',
  OutForDelivery: 'info',
  Booked: 'info',
  Served: 'accent',
  PartiallyRefunded: 'warning',
  Expired: 'danger',
  Suspended: 'danger',
  Cancelled: 'danger',
  Rejected: 'danger',
  PaymentRejected: 'danger',
  Refunded: 'neutral',
  NoShow: 'neutral',
  NotStarted: 'neutral',
  Unpaid: 'neutral',
};

export function StatusPill({ status, label }: { status: string; label?: string }) {
  return (
    <Badge tone={STATUS_TONES[status] ?? 'neutral'} dot>
      {label ?? status}
    </Badge>
  );
}

export interface StatCardProps {
  label: ReactNode;
  value: ReactNode;
  icon?: ReactNode;
  tone?: 'accent' | 'success' | 'warning' | 'danger' | 'info';
  trend?: { value: string; up?: boolean };
  hint?: ReactNode;
}

export function StatCard({ label, value, icon, tone = 'accent', trend, hint }: StatCardProps) {
  return (
    <Card className="ui-stat" flush>
      <div className="ui-stat__top">
        <span className="ui-stat__label">{label}</span>
        {icon && (
          <span className={cn('ui-stat__icon', tone !== 'accent' && `ui-stat__icon--${tone}`)} aria-hidden="true">
            {icon}
          </span>
        )}
      </div>
      <div className="ui-stat__value num">{value}</div>
      {(trend || hint) && (
        <div className="ui-stat__foot">
          {trend && (
            <span className={cn('ui-trend', trend.up ? 'ui-trend--up' : 'ui-trend--down')}>
              {trend.up ? <TrendingUp /> : <TrendingDown />}
              <span className="num">{trend.value}</span>
            </span>
          )}
          {hint && <span>{hint}</span>}
        </div>
      )}
    </Card>
  );
}

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="ui-pageheader">
      <div>
        <h1 className="ui-pageheader__title">{title}</h1>
        {description && <p className="ui-pageheader__desc">{description}</p>}
      </div>
      {actions && <div className="ui-pageheader__actions">{actions}</div>}
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  actions,
}: {
  icon?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="ui-empty">
      {icon && <div className="ui-empty__icon">{icon}</div>}
      <div className="ui-empty__title">{title}</div>
      {description && <p className="ui-empty__desc">{description}</p>}
      {actions && <div className="ui-empty__actions">{actions}</div>}
    </div>
  );
}

export function Skeleton({
  width,
  height = 16,
  circle,
  className,
}: {
  width?: string | number;
  height?: string | number;
  circle?: boolean;
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={cn('ui-skeleton', circle && 'ui-skeleton--circle', className)}
      style={{ width, height }}
    />
  );
}

export function ProgressBar({
  value,
  max = 100,
  label,
  tone = 'accent',
}: {
  value: number;
  max?: number;
  label?: ReactNode;
  tone?: 'accent' | 'success' | 'warning' | 'danger';
}) {
  const pct = max <= 0 ? 0 : Math.max(0, Math.min(100, Math.round((value / max) * 100)));
  return (
    <div className={cn('ui-progress', tone !== 'accent' && `ui-progress--${tone}`)}>
      {label && (
        <div className="ui-progress__head">
          <span>{label}</span>
          <span className="num">{pct}%</span>
        </div>
      )}
      <div className="ui-progress__track" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
        <div className="ui-progress__bar" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export interface TabItem {
  id: string;
  label: ReactNode;
  icon?: ReactNode;
  badge?: ReactNode;
}

export function Tabs({
  items,
  active,
  onChange,
}: {
  items: TabItem[];
  active: string;
  onChange: (id: string) => void;
}) {
  return (
    <div className="ui-tabs" role="tablist">
      {items.map((it) => (
        <button
          key={it.id}
          type="button"
          role="tab"
          aria-selected={it.id === active}
          className="ui-tab"
          onClick={() => onChange(it.id)}
        >
          {it.icon}
          <span>{it.label}</span>
          {it.badge}
        </button>
      ))}
    </div>
  );
}

export function Segmented<T extends string>({
  items,
  value,
  onChange,
  block,
}: {
  items: Array<{ value: T; label: ReactNode; icon?: ReactNode }>;
  value: T;
  onChange: (v: T) => void;
  block?: boolean;
}) {
  return (
    <div className={cn('ui-segmented', block && 'ui-segmented--block')} role="radiogroup">
      {items.map((it) => (
        <button
          key={it.value}
          type="button"
          role="radio"
          aria-checked={it.value === value}
          className="ui-segmented__item"
          onClick={() => onChange(it.value)}
        >
          {it.icon}
          <span>{it.label}</span>
        </button>
      ))}
    </div>
  );
}

export function Tooltip({
  text,
  position = 'top',
  children,
}: {
  text: string;
  position?: 'top' | 'bottom';
  children: ReactNode;
}) {
  return (
    <span className={cn('ui-tooltip', position === 'bottom' && 'ui-tooltip--bottom')}>
      {children}
      <span className="ui-tooltip__tip" role="tooltip">
        {text}
      </span>
    </span>
  );
}

export function Alert({
  tone = 'info',
  title,
  children,
  action,
  className,
}: {
  tone?: 'info' | 'success' | 'warning' | 'danger';
  title?: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  const Icon =
    tone === 'success'
      ? CheckCircle2
      : tone === 'warning'
        ? AlertTriangle
        : tone === 'danger'
          ? XCircle
          : Info;
  return (
    <div className={cn('ui-alert', tone !== 'info' && `ui-alert--${tone}`, className)} role="alert">
      <Icon size={18} />
      <div className="ui-alert__body">
        {title && <div className="ui-alert__title">{title}</div>}
        {children}
      </div>
      {action}
    </div>
  );
}

export function Dropdown({
  trigger,
  align = 'end',
  children,
}: {
  trigger: ReactNode;
  align?: 'start' | 'end';
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div className="ui-dropdown" ref={ref}>
      <div onClick={() => setOpen((o) => !o)}>{trigger}</div>
      {open && (
        <div className={cn('ui-dropdown__menu', align === 'start' && 'ui-dropdown__menu--start')} role="menu">
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}
