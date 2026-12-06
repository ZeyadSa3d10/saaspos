import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Check, KeyRound, X } from 'lucide-react';
import { ApiError, api } from '@/api/client';
import { useAuth } from '@/auth/AuthContext';
import { useT } from '@/i18n';
import { Alert, Button, Field, PasswordInput, PasswordStrength, useToast } from '@/ui';

export function ChangePasswordPage() {
  const { realm, tenantUser, platformUser, refreshMe } = useAuth();
  const { t, dict } = useT();
  const toast = useToast();
  const nav = useNavigate();

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const userName = realm === 'platform' ? platformUser?.userName ?? '' : tenantUser?.userName ?? '';
  const company = tenantUser?.tenant.code ?? '';

  const checks = [
    { key: 'too_short', ok: newPassword.length >= 10 },
    { key: 'digits_only', ok: newPassword.length > 0 && !/^\d+$/.test(newPassword) },
    { key: 'too_repetitive', ok: new Set(newPassword).size >= 4 },
    { key: 'contains_username', ok: !userName || userName.length < 3 || !newPassword.toLowerCase().includes(userName.toLowerCase()) },
    ...(company ? [{ key: 'contains_company', ok: company.length < 3 || !newPassword.toLowerCase().includes(company.toLowerCase()) }] : []),
  ];

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (newPassword !== confirm) {
      setError(t('auth.passwordMismatch'));
      return;
    }
    setBusy(true);
    try {
      await api.post('/auth/change-password', { currentPassword, newPassword });
      await refreshMe();
      toast.success(t('auth.changePasswordTitle'));
      nav(realm === 'platform' ? '/platform' : '/app', { replace: true });
    } catch (err) {
      if (err instanceof ApiError) setError(err.message);
      else setError('Failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-page">
      <div className="auth-page__center">
        <div className="auth-card">
          <div style={{ textAlign: 'center', marginBlockEnd: 'var(--space-5)' }}>
            <div className="ui-modal__icon" style={{ marginInline: 'auto', marginBlockEnd: 'var(--space-3)' }}>
              <KeyRound size={22} />
            </div>
            <h1>{t('auth.changePasswordTitle')}</h1>
            <p style={{ color: 'var(--text-3)', fontSize: 'var(--text-sm)', marginBlockStart: 'var(--space-1)' }}>
              {t('auth.changePasswordSubtitle')}
            </p>
          </div>

          {error && <Alert tone="danger">{error}</Alert>}

          <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)', marginBlockStart: error ? 'var(--space-4)' : 0 }}>
            <Field label={t('auth.currentPassword')} required>
              <PasswordInput value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} className="ltr" required />
            </Field>
            <Field label={t('auth.newPassword')} required>
              <PasswordInput value={newPassword} onChange={(e) => setNewPassword(e.target.value)} className="ltr" required />
            </Field>
            <PasswordStrength password={newPassword} labels={dict.auth.strength} />

            <ul style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 'var(--text-xs)', color: 'var(--text-2)' }}>
              {checks.map((c) => (
                <li key={c.key} style={{ display: 'flex', alignItems: 'center', gap: 6, color: c.ok ? 'var(--success-text)' : 'var(--text-3)' }}>
                  {c.ok ? <Check size={14} /> : <X size={14} />}
                  <span>{(dict.auth.rules as Record<string, string>)[c.key]}</span>
                </li>
              ))}
            </ul>

            <Field label={t('auth.confirmPassword')} required>
              <PasswordInput value={confirm} onChange={(e) => setConfirm(e.target.value)} className="ltr" required />
            </Field>
            <Button type="submit" size="lg" block loading={busy}>
              {t('common.save')}
            </Button>
          </form>
        </div>
      </div>
    </div>
  );
}
