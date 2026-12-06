import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Building2, Check, Copy, Globe, Lock, Moon, Shield, Sun, User as UserIcon } from 'lucide-react';
import { ApiError } from '@/api/client';
import { useAuth } from '@/auth/AuthContext';
import { useLang, useT } from '@/i18n';
import { useTheme } from '@/styles/theme';
import { Alert, Button, Field, IconButton, Input, PasswordInput, useToast } from '@/ui';

export function PlatformLoginPage() {
  const { platformLogin } = useAuth();
  const { t } = useT();
  const toast = useToast();
  const { lang, toggle: toggleLang } = useLang();
  const { resolved: theme, cycle: toggleTheme } = useTheme();
  const nav = useNavigate();

  const [userName, setUserName] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [copiedKey, setCopiedKey] = useState('');

  const copyText = async (key: string, val: string) => {
    try {
      await navigator.clipboard.writeText(val);
      setCopiedKey(key);
      toast.success(t('common.copied'), val);
      setTimeout(() => setCopiedKey(''), 1500);
    } catch {
      toast.info(val);
    }
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const user = await platformLogin(userName, password);
      if (user.mustChangePassword) nav('/change-password', { replace: true });
      else nav('/platform', { replace: true });
    } catch (err) {
      if (err instanceof ApiError && err.code === 'too_many_attempts') {
        setError(t('auth.tooManyAttempts', { seconds: err.retryAfterSeconds ?? 60 }));
      } else {
        setError(t('auth.invalidCredentials'));
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-page">
      <div className="auth-page__top">
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
          <Shield size={20} style={{ color: 'var(--accent-text)' }} />
          <strong>{t('app.name')} — Super Admin</strong>
        </div>
        <div style={{ display: 'flex', gap: 'var(--space-1)' }}>
          <Button variant="ghost" size="sm" icon={<Globe size={16} />} onClick={toggleLang}>
            {lang === 'ar' ? 'EN' : 'العربية'}
          </Button>
          <IconButton label="Theme" size="sm" onClick={toggleTheme}>
            {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
          </IconButton>
        </div>
      </div>

      <div className="auth-page__center">
        <div className="auth-card">
          <div style={{ textAlign: 'center', marginBlockEnd: 'var(--space-6)' }}>
            <div className="ui-modal__icon" style={{ marginInline: 'auto', marginBlockEnd: 'var(--space-3)' }}>
              <Shield size={22} />
            </div>
            <h1>{t('auth.platformTitle')}</h1>
            <p style={{ color: 'var(--text-3)', fontSize: 'var(--text-sm)', marginBlockStart: 'var(--space-1)' }}>
              {t('auth.platformSubtitle')}
            </p>
          </div>

          {error && <Alert tone="danger">{error}</Alert>}

          <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)', marginBlockStart: error ? 'var(--space-4)' : 0 }}>
            <Field label={t('auth.userName')} required>
              <Input value={userName} onChange={(e) => setUserName(e.target.value)} className="ltr" startIcon={<UserIcon size={17} />} required />
            </Field>
            <Field label={t('auth.password')} required>
              <PasswordInput value={password} onChange={(e) => setPassword(e.target.value)} className="ltr" startIcon={<Lock size={17} />} required />
            </Field>
            <Button type="submit" size="lg" block loading={busy}>
              {t('auth.signIn')}
            </Button>
          </form>

          <div
            style={{
              marginBlockStart: 'var(--space-5)',
              paddingTop: 'var(--space-4)',
              borderTop: '1px solid var(--border)',
              fontSize: 'var(--text-xs)',
              color: 'var(--text-3)',
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontWeight: 700, color: 'var(--text-2)' }}>{t('auth.demoHint')}:</span>
              <Link to="/login" style={{ color: 'var(--accent-text)', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <Building2 size={13} />
                <span>دخول الشركات</span>
              </Link>
            </div>
            <div
              style={{
                padding: '8px 10px',
                borderRadius: 'var(--radius-sm)',
                background: 'var(--bg-subtle)',
                border: '1px solid var(--border)',
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong style={{ color: 'var(--text-1)' }}>Super Admin (مدير المنصة)</strong>
                <Button
                  size="sm"
                  variant="soft"
                  type="button"
                  onClick={() => {
                    setUserName('superadmin');
                    setPassword('SuperAdmin#2027');
                  }}
                >
                  تعبئة
                </Button>
              </div>
              <div className="ltr" style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                <button
                  type="button"
                  onClick={() => void copyText('sa-u', 'superadmin')}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '2px 6px', borderRadius: 4, border: '1px solid var(--border)', background: 'var(--bg-surface)', color: 'var(--text-2)', cursor: 'pointer' }}
                >
                  <span>superadmin</span>
                  {copiedKey === 'sa-u' ? <Check size={11} /> : <Copy size={11} />}
                </button>
                <button
                  type="button"
                  onClick={() => void copyText('sa-p', 'SuperAdmin#2027')}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '2px 6px', borderRadius: 4, border: '1px solid var(--border)', background: 'var(--bg-surface)', color: 'var(--text-1)', fontWeight: 600, cursor: 'pointer' }}
                >
                  <span>SuperAdmin#2027</span>
                  {copiedKey === 'sa-p' ? <Check size={11} /> : <Copy size={11} />}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
