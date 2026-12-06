import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Building2, Check, Copy, Delete, Globe, KeyRound, Lock, Moon, Shield, Sun, User as UserIcon } from 'lucide-react';
import { ApiError } from '@/api/client';
import { useAuth } from '@/auth/AuthContext';
import { useLang, useT } from '@/i18n';
import { useTheme } from '@/styles/theme';
import { Alert, Badge, Button, Field, IconButton, Input, PasswordInput, Segmented, useToast } from '@/ui';

interface DemoAccount {
  label: string;
  company: string;
  user: string;
  pass: string;
  pin?: string;
}

const DEMO_ACCOUNTS: DemoAccount[] = [
  { label: 'مدير مطعم الأمل (Admin)', company: 'alamal', user: 'admin', pass: 'Admin#202700', pin: '1973' },
  { label: 'مديرة الفرع (Manager)', company: 'alamal', user: 'manager', pass: 'Manager#2027', pin: '2580' },
  { label: 'كاشير 1 (Cashier)', company: 'alamal', user: 'cashier1', pass: 'Cashier#2027', pin: '1357' },
  { label: 'كابتن صالة (Captain)', company: 'alamal', user: 'captain1', pass: 'Captain#2027', pin: '2468' },
  { label: 'شاشة المطبخ (Kitchen)', company: 'alamal', user: 'kitchen1', pass: 'Kitchen#2027' },
  { label: 'سوبرماركت النيل (Admin)', company: 'nilemart', user: 'admin', pass: 'Admin#202700', pin: '4569' },
];

export function LoginPage() {
  const { companyCode, setCompanyCode, login, pinLogin } = useAuth();
  const { t } = useT();
  const toast = useToast();
  const { lang, toggle: toggleLang } = useLang();
  const { resolved: theme, cycle: toggleTheme } = useTheme();
  const nav = useNavigate();
  const loc = useLocation();
  const from = (loc.state as { from?: string } | null)?.from ?? '/app';

  const [mode, setMode] = useState<'password' | 'pin'>('password');
  const [editingCompany, setEditingCompany] = useState(!companyCode);
  const [code, setCode] = useState(companyCode);
  const [userName, setUserName] = useState('');
  const [password, setPassword] = useState('');
  const [pin, setPin] = useState('');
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

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const user =
        mode === 'password'
          ? await login(code, userName, password)
          : await pinLogin(code, userName, pin);
      if (user.mustChangePassword) nav('/change-password', { replace: true });
      else if (user.role === 'Cashier') nav(from.startsWith('/app/pos') ? from : '/app/pos', { replace: true });
      else nav(from.startsWith('/app') ? from : '/app', { replace: true });
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.code === 'too_many_attempts') {
          setError(t('auth.tooManyAttempts', { seconds: err.retryAfterSeconds ?? 60 }));
        } else if (err.code === 'subscription_inactive') {
          setError(t('auth.subscriptionInactive'));
        } else {
          setError(t('auth.invalidCredentials'));
        }
      } else {
        setError(t('auth.invalidCredentials'));
      }
    } finally {
      setBusy(false);
    }
  };

  const pressDigit = (d: string) => {
    if (pin.length < 6) setPin((p) => p + d);
  };

  return (
    <div className="auth-page">
      <div className="auth-page__top">
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
          <div className="app-brand__mark" style={{ width: 34, height: 34 }}>
            P
          </div>
          <strong>{t('app.name')}</strong>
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
          <div style={{ textAlign: 'center', marginBlockEnd: 'var(--space-5)' }}>
            <h1 style={{ fontSize: 'var(--text-2xl)' }}>{t('auth.title')}</h1>
            <p style={{ color: 'var(--text-3)', fontSize: 'var(--text-sm)', marginBlockStart: 'var(--space-1)' }}>
              {t('auth.subtitle')}
            </p>
          </div>

          <div style={{ marginBlockEnd: 'var(--space-5)' }}>
            <Segmented
              block
              value={mode}
              onChange={(v) => {
                setMode(v);
                setError('');
              }}
              items={[
                { value: 'password', label: t('auth.passwordTab'), icon: <Lock size={15} /> },
                { value: 'pin', label: t('auth.pinTab'), icon: <KeyRound size={15} /> },
              ]}
            />
          </div>

          {error && (
            <Alert tone="danger" className="mb-4">
              {error}
            </Alert>
          )}

          <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)', marginBlockStart: error ? 'var(--space-4)' : 0 }}>
            {!editingCompany && code ? (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: 'var(--space-2) var(--space-3)',
                  background: 'var(--bg-subtle)',
                  border: '1px solid var(--border)',
                  borderRadius: 'var(--radius-sm)',
                }}
              >
                <span style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', fontSize: 'var(--text-sm)' }}>
                  <Building2 size={16} style={{ color: 'var(--accent-text)' }} />
                  <Badge tone="accent" dot>
                    <span className="ltr">{code}</span>
                  </Badge>
                </span>
                <button
                  type="button"
                  style={{ fontSize: 'var(--text-xs)', color: 'var(--accent-text)', fontWeight: 600 }}
                  onClick={() => {
                    setEditingCompany(true);
                    setCompanyCode('');
                  }}
                >
                  {t('auth.changeCompany')}
                </button>
              </div>
            ) : (
              <Field label={t('auth.companyCode')} hint={t('auth.companyCodeHint')} required>
                <Input
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="alamal"
                  className="ltr"
                  startIcon={<Building2 size={17} />}
                  required
                  autoComplete="organization"
                />
              </Field>
            )}

            <Field label={t('auth.userName')} required>
              <Input
                value={userName}
                onChange={(e) => setUserName(e.target.value)}
                placeholder="admin"
                className="ltr"
                startIcon={<UserIcon size={17} />}
                required
                autoComplete="username"
              />
            </Field>

            {mode === 'password' ? (
              <Field label={t('auth.password')} required>
                <PasswordInput
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="ltr"
                  startIcon={<Lock size={17} />}
                  required
                  autoComplete="current-password"
                />
              </Field>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
                <Field label={t('auth.pin')}>
                  <div className="pin-dots" aria-label={`PIN ${pin.length} digits`}>
                    {[0, 1, 2, 3, 4, 5].map((i) => (
                      <span key={i} className={`pin-dot ${i < pin.length ? 'is-filled' : ''}`} />
                    ))}
                  </div>
                </Field>
                <div className="pin-pad" dir="ltr">
                  {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
                    <button key={d} type="button" className="pin-key" onClick={() => pressDigit(d)}>
                      {d}
                    </button>
                  ))}
                  <button type="button" className="pin-key" onClick={() => setPin('')} aria-label="Clear">
                    C
                  </button>
                  <button type="button" className="pin-key" onClick={() => pressDigit('0')}>
                    0
                  </button>
                  <button
                    type="button"
                    className="pin-key"
                    onClick={() => setPin((p) => p.slice(0, -1))}
                    aria-label="Backspace"
                  >
                    <Delete size={18} />
                  </button>
                </div>
              </div>
            )}

            <Button type="submit" size="lg" block loading={busy} disabled={mode === 'pin' && pin.length < 4}>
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
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBlockEnd: 'var(--space-2)' }}>
              <span style={{ fontWeight: 700, color: 'var(--text-2)' }}>{t('auth.demoHint')} (اضغط للنسخ أو التعبئة):</span>
              <Link to="/platform/login" style={{ color: 'var(--accent-text)', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <Shield size={13} />
                <span>Super Admin</span>
              </Link>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {DEMO_ACCOUNTS.map((acc) => (
                <div
                  key={`${acc.company}-${acc.user}`}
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
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <strong style={{ color: 'var(--text-1)' }}>{acc.label}</strong>
                    <div style={{ display: 'flex', gap: 4 }}>
                      <Button
                        size="sm"
                        variant="soft"
                        type="button"
                        onClick={() => {
                          setMode('password');
                          setEditingCompany(false);
                          setCode(acc.company);
                          setUserName(acc.user);
                          setPassword(acc.pass);
                          setPin('');
                        }}
                      >
                        تعبئة
                      </Button>
                      {acc.pin && (
                        <Button
                          size="sm"
                          variant="secondary"
                          type="button"
                          onClick={() => {
                            setMode('pin');
                            setEditingCompany(false);
                            setCode(acc.company);
                            setUserName(acc.user);
                            setPin(acc.pin ?? '');
                          }}
                        >
                          PIN
                        </Button>
                      )}
                    </div>
                  </div>
                  <div className="ltr" style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                    <button
                      type="button"
                      onClick={() => void copyText(`${acc.company}-${acc.user}-c`, acc.company)}
                      style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '2px 6px', borderRadius: 4, border: '1px solid var(--border)', background: 'var(--bg-surface)', color: 'var(--text-2)', cursor: 'pointer' }}
                      title="نسخ كود الشركة"
                    >
                      <span>{acc.company}</span>
                      {copiedKey === `${acc.company}-${acc.user}-c` ? <Check size={11} /> : <Copy size={11} />}
                    </button>
                    <button
                      type="button"
                      onClick={() => void copyText(`${acc.company}-${acc.user}-u`, acc.user)}
                      style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '2px 6px', borderRadius: 4, border: '1px solid var(--border)', background: 'var(--bg-surface)', color: 'var(--text-2)', cursor: 'pointer' }}
                      title="نسخ اسم المستخدم"
                    >
                      <span>{acc.user}</span>
                      {copiedKey === `${acc.company}-${acc.user}-u` ? <Check size={11} /> : <Copy size={11} />}
                    </button>
                    <button
                      type="button"
                      onClick={() => void copyText(`${acc.company}-${acc.user}-p`, acc.pass)}
                      style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '2px 6px', borderRadius: 4, border: '1px solid var(--border)', background: 'var(--bg-surface)', color: 'var(--text-1)', fontWeight: 600, cursor: 'pointer' }}
                      title="نسخ كلمة المرور"
                    >
                      <span>{acc.pass}</span>
                      {copiedKey === `${acc.company}-${acc.user}-p` ? <Check size={11} /> : <Copy size={11} />}
                    </button>
                    {acc.pin && (
                      <button
                        type="button"
                        onClick={() => void copyText(`${acc.company}-${acc.user}-pin`, acc.pin!)}
                        style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '2px 6px', borderRadius: 4, border: '1px solid var(--border)', background: 'var(--bg-surface)', color: 'var(--accent-text)', cursor: 'pointer' }}
                        title="نسخ PIN"
                      >
                        <span>PIN: {acc.pin}</span>
                        {copiedKey === `${acc.company}-${acc.user}-pin` ? <Check size={11} /> : <Copy size={11} />}
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
