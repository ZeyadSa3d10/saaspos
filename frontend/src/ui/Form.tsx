import {
  useId,
  useState,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';
import { AlertCircle, Check, ChevronDown, Eye, EyeOff, Search, X } from 'lucide-react';
import { cn } from './cn';

export interface FieldProps {
  label?: ReactNode;
  htmlFor?: string;
  required?: boolean;
  hint?: ReactNode;
  error?: ReactNode;
  children: ReactNode;
  className?: string;
}

export function Field({ label, htmlFor, required, hint, error, children, className }: FieldProps) {
  return (
    <div className={cn('ui-field', className)}>
      {label && (
        <label className="ui-field__label" htmlFor={htmlFor}>
          <span>{label}</span>
          {required && (
            <span className="ui-field__req" aria-hidden="true">
              *
            </span>
          )}
        </label>
      )}
      {children}
      {error ? (
        <div className="ui-field__error" role="alert">
          <AlertCircle size={14} />
          <span>{error}</span>
        </div>
      ) : (
        hint && <div className="ui-field__hint">{hint}</div>
      )}
    </div>
  );
}

export interface InputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'size'> {
  invalid?: boolean;
  size?: 'md' | 'lg';
  startIcon?: ReactNode;
  endAddon?: ReactNode;
}

export function Input({ invalid, size = 'md', startIcon, endAddon, className, disabled, ...rest }: InputProps) {
  return (
    <div
      className={cn(
        'ui-control',
        size === 'lg' && 'ui-control--lg',
        invalid && 'ui-control--invalid',
        disabled && 'ui-control--disabled',
        className,
      )}
    >
      {startIcon}
      <input className="ui-control__input" disabled={disabled} aria-invalid={invalid || undefined} {...rest} />
      {endAddon && <span className="ui-control__addon">{endAddon}</span>}
    </div>
  );
}

export interface PasswordInputProps extends Omit<InputProps, 'type' | 'endAddon'> {
  showLabel?: string;
  hideLabel?: string;
}

export function PasswordInput({
  showLabel = 'Show',
  hideLabel = 'Hide',
  invalid,
  size = 'md',
  startIcon,
  className,
  disabled,
  ...rest
}: PasswordInputProps) {
  const [visible, setVisible] = useState(false);
  return (
    <div
      className={cn(
        'ui-control',
        size === 'lg' && 'ui-control--lg',
        invalid && 'ui-control--invalid',
        disabled && 'ui-control--disabled',
        className,
      )}
    >
      {startIcon}
      <input
        type={visible ? 'text' : 'password'}
        className="ui-control__input"
        disabled={disabled}
        aria-invalid={invalid || undefined}
        {...rest}
      />
      <button
        type="button"
        className="ui-control__btn"
        aria-label={visible ? hideLabel : showLabel}
        onClick={() => setVisible((v) => !v)}
        disabled={disabled}
      >
        {visible ? <EyeOff size={18} /> : <Eye size={18} />}
      </button>
    </div>
  );
}

export interface SelectProps extends Omit<SelectHTMLAttributes<HTMLSelectElement>, 'size'> {
  invalid?: boolean;
  size?: 'md' | 'lg';
}

export function Select({ invalid, size = 'md', className, disabled, children, ...rest }: SelectProps) {
  return (
    <div
      className={cn(
        'ui-control ui-select',
        size === 'lg' && 'ui-control--lg',
        invalid && 'ui-control--invalid',
        disabled && 'ui-control--disabled',
        className,
      )}
    >
      <select className="ui-control__input" disabled={disabled} aria-invalid={invalid || undefined} {...rest}>
        {children}
      </select>
      <ChevronDown size={16} className="ui-select__chev" aria-hidden="true" />
    </div>
  );
}

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  invalid?: boolean;
}

export function Textarea({ invalid, className, disabled, ...rest }: TextareaProps) {
  return (
    <div
      className={cn(
        'ui-control ui-control--textarea',
        invalid && 'ui-control--invalid',
        disabled && 'ui-control--disabled',
        className,
      )}
    >
      <textarea
        className="ui-control__input ui-control__input--textarea"
        disabled={disabled}
        aria-invalid={invalid || undefined}
        {...rest}
      />
    </div>
  );
}

export interface CheckboxProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {
  label: ReactNode;
  hint?: ReactNode;
}

export function Checkbox({ label, hint, className, disabled, id, ...rest }: CheckboxProps) {
  const autoId = useId();
  const cid = id ?? autoId;
  return (
    <label className={cn('ui-check', disabled && 'ui-check--disabled', className)} htmlFor={cid}>
      <input id={cid} type="checkbox" className="ui-check__input" disabled={disabled} {...rest} />
      <span className="ui-check__box" aria-hidden="true">
        <Check size={14} strokeWidth={3} />
      </span>
      <span className="ui-check__text">
        <span>{label}</span>
        {hint && <span className="ui-check__hint">{hint}</span>}
      </span>
    </label>
  );
}

export function Switch({ label, hint, className, disabled, id, ...rest }: CheckboxProps) {
  const autoId = useId();
  const cid = id ?? autoId;
  return (
    <label className={cn('ui-check ui-check--switch', disabled && 'ui-check--disabled', className)} htmlFor={cid}>
      <input id={cid} type="checkbox" role="switch" className="ui-check__input" disabled={disabled} {...rest} />
      <span className="ui-switch__track" aria-hidden="true" />
      <span className="ui-check__text">
        <span>{label}</span>
        {hint && <span className="ui-check__hint">{hint}</span>}
      </span>
    </label>
  );
}

export interface SearchInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'onChange'> {
  value: string;
  onChange: (value: string) => void;
  clearLabel?: string;
}

export function SearchInput({ value, onChange, clearLabel = 'Clear', className, ...rest }: SearchInputProps) {
  return (
    <div className={cn('ui-control ui-search', className)}>
      <Search size={18} aria-hidden="true" />
      <input
        type="search"
        className="ui-control__input"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        {...rest}
      />
      {value && (
        <button type="button" className="ui-control__btn" aria-label={clearLabel} onClick={() => onChange('')}>
          <X size={16} />
        </button>
      )}
    </div>
  );
}

export interface DateRangeProps {
  from: string;
  to: string;
  onChange: (from: string, to: string) => void;
  fromLabel?: string;
  toLabel?: string;
  presets?: Array<{ label: string; from: string; to: string }>;
}

export function DateRange({ from, to, onChange, fromLabel = 'From', toLabel = 'To', presets }: DateRangeProps) {
  return (
    <div className="ui-daterange">
      {presets && presets.length > 0 && (
        <div className="ui-daterange__presets">
          {presets.map((p) => {
            const active = p.from === from && p.to === to;
            return (
              <button
                key={p.label}
                type="button"
                className={cn('ui-chip', active && 'ui-chip--active')}
                onClick={() => onChange(p.from, p.to)}
              >
                {p.label}
              </button>
            );
          })}
        </div>
      )}
      <Field label={fromLabel}>
        <Input type="date" value={from} onChange={(e) => onChange(e.target.value, to)} />
      </Field>
      <Field label={toLabel}>
        <Input type="date" value={to} onChange={(e) => onChange(from, e.target.value)} />
      </Field>
    </div>
  );
}

export function scorePassword(password: string): 0 | 1 | 2 | 3 | 4 {
  if (!password) return 0;
  let score = 0;
  if (password.length >= 10) score++;
  if (/[a-z]/.test(password) && /[A-Z]/.test(password)) score++;
  if (/\d/.test(password) && !/^\d+$/.test(password)) score++;
  if (/[^a-zA-Z0-9]/.test(password) || password.length >= 14) score++;
  return Math.max(1, Math.min(4, score)) as 1 | 2 | 3 | 4;
}

export function PasswordStrength({ password, labels }: { password: string; labels: [string, string, string, string] }) {
  const level = scorePassword(password);
  return (
    <div className="ui-strength" data-level={level}>
      <div className="ui-strength__bars" aria-hidden="true">
        <span className="ui-strength__bar" />
        <span className="ui-strength__bar" />
        <span className="ui-strength__bar" />
        <span className="ui-strength__bar" />
      </div>
      {level > 0 && <span className="ui-strength__label">{labels[level - 1]}</span>}
    </div>
  );
}
