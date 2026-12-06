import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Building2, PauseCircle, PlayCircle, Plus } from 'lucide-react';
import { ApiError, api } from '@/api/client';
import { useT } from '@/i18n';
import {
  Alert,
  Badge,
  Button,
  Card,
  ConfirmDialog,
  Field,
  Input,
  Modal,
  PageHeader,
  PasswordInput,
  SearchInput,
  Select,
  StatusPill,
  Table,
  useToast,
} from '@/ui';

interface TenantRow {
  id: string;
  code: string;
  name: string;
  contactName?: string;
  phone?: string;
  mode: string;
  planKey: string;
  firstStartedUtc: string;
  startUtc?: string;
  endUtc: string;
  daysRemaining: number;
  state: string;
  isSuspended: boolean;
  suspendReason?: string;
  pricePerMonth: number;
  totalPaid: number;
  usersCount: number;
  maxUsers?: number;
  branchesCount: number;
  maxBranches?: number;
  posStationsCount: number;
}

const PASSWORD_RULE_LABELS: Record<string, string> = {
  empty: 'كلمة المرور مطلوبة',
  too_short: 'يجب أن تكون 10 أحرف على الأقل',
  too_long: 'يجب ألا تتجاوز 128 حرفاً',
  too_repetitive: 'يجب أن تحتوي على 4 أحرف مختلفة على الأقل',
  digits_only: 'لا يمكن أن تتكون من أرقام فقط (أضف حروفاً أو رموزاً)',
  too_common: 'كلمة المرور شائعة وسهلة التخمين',
  contains_username: 'لا يمكن أن تحتوي على اسم المستخدم',
  contains_company: 'لا يمكن أن تحتوي على كود الشركة',
};

function generateStrongPassword(): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnpqrstuvwxyz';
  const digits = '23456789';
  const symbols = '@#$!%&*';
  const all = upper + lower + digits + symbols;
  const pick = (s: string) => s[Math.floor(Math.random() * s.length)];
  const chars = [pick(upper), pick(upper), pick(lower), pick(lower), pick(digits), pick(digits), pick(symbols), pick(symbols)];
  while (chars.length < 12) chars.push(pick(all));
  return chars.sort(() => Math.random() - 0.5).join('');
}

export function TenantsPage() {
  const { t, formatMoney, formatDate, statusLabel } = useT();
  const toast = useToast();

  const [rows, setRows] = useState<TenantRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  const [stateFilter, setStateFilter] = useState('');
  const [openCreate, setOpenCreate] = useState(false);

  // Create form
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [contactName, setContactName] = useState('');
  const [phone, setPhone] = useState('');
  const [mode, setMode] = useState('Online');
  const [planKey, setPlanKey] = useState('pro');
  const [months, setMonths] = useState('12');
  const [pricePerMonth, setPricePerMonth] = useState('1500');
  const [branchName, setBranchName] = useState('الفرع الرئيسي');
  const [branchCode, setBranchCode] = useState('MAIN');
  const [branchKind, setBranchKind] = useState('Restaurant');
  const [adminUserName, setAdminUserName] = useState('admin');
  const [adminFullName, setAdminFullName] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [formErr, setFormErr] = useState('');
  const [saving, setSaving] = useState(false);
  const [suspendTarget, setSuspendTarget] = useState<TenantRow | null>(null);

  const handleSuspend = async (reason: string) => {
    if (!suspendTarget) return;
    try {
      await api.post(`/platform/tenants/${suspendTarget.id}/suspend`, { reason });
      toast.info(`تم إيقاف "${suspendTarget.name}"`);
      setSuspendTarget(null);
      void load();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Failed');
    }
  };

  const handleUnsuspend = async (r: TenantRow) => {
    try {
      await api.post(`/platform/tenants/${r.id}/unsuspend`);
      toast.success(`تم إعادة تفعيل "${r.name}"`);
      void load();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Failed');
    }
  };

  const load = async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (q) qs.set('q', q);
      if (stateFilter) qs.set('state', stateFilter);
      setRows(await api.get<TenantRow[]>(`/platform/tenants?${qs}`));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [stateFilter]);

  const submitCreate = async (e: FormEvent) => {
    e.preventDefault();
    setFormErr('');
    setSaving(true);
    try {
      await api.post('/platform/tenants', {
        code,
        name,
        contactName,
        phone,
        mode,
        planKey,
        months: Number(months),
        pricePerMonth: Number(pricePerMonth),
        branchName,
        branchCode,
        branchKind,
        adminUserName,
        adminFullName: adminFullName || contactName || adminUserName,
        adminPassword,
        addOns: planKey === 'pro' ? ['online_store', 'delivery'] : [],
      });
      toast.success(`تم إنشاء الشركة "${name}" بنجاح`, `كود الشركة: ${code} • اسم المستخدم للدخول: ${adminUserName}`);
      setOpenCreate(false);
      setCode('');
      setName('');
      setAdminPassword('');
      void load();
    } catch (err) {
      if (err instanceof ApiError) {
        const rules = Array.isArray(err.details?.rules) ? (err.details.rules as string[]) : [];
        if (err.code === 'weak_password' && rules.length > 0) {
          setFormErr(`كلمة مرور المدير لا تستوفي شروط الأمان: ${rules.map((r) => PASSWORD_RULE_LABELS[r] ?? r).join('، ')}`);
        } else {
          setFormErr(err.message);
        }
      } else {
        setFormErr('حدث خطأ أثناء إنشاء الشركة');
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-5)' }}>
      <PageHeader
        title={t('nav.tenants')}
        actions={
          <Button icon={<Plus size={18} />} onClick={() => setOpenCreate(true)}>
            {t('platform.newTenant')}
          </Button>
        }
      />

      <Card>
        <div style={{ display: 'flex', gap: 'var(--space-3)', flexWrap: 'wrap', alignItems: 'center' }}>
          <SearchInput
            value={q}
            onChange={setQ}
            placeholder={t('common.search')}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void load();
            }}
          />
          <div style={{ minWidth: 180 }}>
            <Select value={stateFilter} onChange={(e) => setStateFilter(e.target.value)}>
              <option value="">{t('common.all')}</option>
              <option value="Active">{statusLabel('Active')}</option>
              <option value="ExpiringSoon">{statusLabel('ExpiringSoon')}</option>
              <option value="InGrace">{statusLabel('InGrace')}</option>
              <option value="Expired">{statusLabel('Expired')}</option>
              <option value="Suspended">{statusLabel('Suspended')}</option>
            </Select>
          </div>
          <Button variant="secondary" onClick={() => void load()}>
            {t('common.search')}
          </Button>
        </div>
      </Card>

      <Card flush>
        <Table
          loading={loading}
          data={rows}
          rowKey={(r) => r.id}
          emptyIcon={<Building2 size={24} />}
          emptyTitle={t('common.noData')}
          columns={[
            {
              key: 'name',
              header: t('platform.companyName'),
              render: (r) => (
                <Link to={`/platform/tenants/${r.id}`}>
                  <div style={{ fontWeight: 600 }}>{r.name}</div>
                  <div className="ltr" style={{ fontSize: 'var(--text-xs)', color: 'var(--text-3)' }}>
                    {r.code} • {r.mode}
                  </div>
                </Link>
              ),
            },
            {
              key: 'plan',
              header: t('platform.plan'),
              render: (r) => (
                <div>
                  <Badge tone="accent">{r.planKey.toUpperCase()}</Badge>
                  <div className="num" style={{ fontSize: 'var(--text-xs)', color: 'var(--text-3)', marginTop: 2 }}>
                    {formatMoney(r.pricePerMonth)}/m
                  </div>
                </div>
              ),
            },
            {
              key: 'limits',
              header: 'التشغيل والحدود',
              render: (r) => (
                <div className="num" style={{ fontSize: 'var(--text-xs)' }}>
                  <div>مستخدمين: {r.usersCount}/{r.maxUsers ?? '∞'} • فروع: {r.branchesCount}/{r.maxBranches ?? '∞'}</div>
                  <div style={{ color: 'var(--text-3)' }}>نقاط بيع: {r.posStationsCount}</div>
                </div>
              ),
            },
            {
              key: 'paid',
              header: 'إجمالي المدفوع',
              render: (r) => <strong className="num">{formatMoney(r.totalPaid)}</strong>,
            },
            {
              key: 'end',
              header: 'البداية ← ميعاد الدفع القادم',
              render: (r) => (
                <div style={{ fontSize: 'var(--text-xs)' }}>
                  <div>بدأت: {formatDate(r.firstStartedUtc, false)}</div>
                  <div>القادم: <strong>{formatDate(r.endUtc, false)}</strong> ({t('common.daysLeft', { days: r.daysRemaining })})</div>
                </div>
              ),
            },
            {
              key: 'status',
              header: t('common.status'),
              render: (r) => <StatusPill status={r.state} label={statusLabel(r.state)} />,
            },
            {
              key: 'open',
              header: '',
              align: 'end',
              render: (r) => (
                <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                  {r.isSuspended ? (
                    <Button size="sm" variant="primary" icon={<PlayCircle size={14} />} onClick={() => void handleUnsuspend(r)}>
                      تفعيل
                    </Button>
                  ) : (
                    <Button size="sm" variant="danger" icon={<PauseCircle size={14} />} onClick={() => setSuspendTarget(r)}>
                      إيقاف
                    </Button>
                  )}
                  <Link to={`/platform/tenants/${r.id}`}>
                    <Button size="sm" variant="secondary">
                      إدارة
                    </Button>
                  </Link>
                </div>
              ),
            },
          ]}
        />
      </Card>

      <Modal
        open={openCreate}
        onClose={() => setOpenCreate(false)}
        title={t('platform.newTenant')}
        size="lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpenCreate(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" form="create-tenant-form" loading={saving}>
              {t('common.create')}
            </Button>
          </>
        }
      >
        <form id="create-tenant-form" onSubmit={submitCreate} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
          {formErr && <Alert tone="danger">{formErr}</Alert>}
          <div className="grid-2">
            <Field label={t('auth.companyCode')} required hint="lowercase, 3-30 chars">
              <Input value={code} onChange={(e) => setCode(e.target.value)} className="ltr" placeholder="grand-cafe" required />
            </Field>
            <Field label={t('platform.companyName')} required>
              <Input value={name} onChange={(e) => setName(e.target.value)} required />
            </Field>
            <Field label="Contact Name">
              <Input value={contactName} onChange={(e) => setContactName(e.target.value)} />
            </Field>
            <Field label="Phone">
              <Input value={phone} onChange={(e) => setPhone(e.target.value)} className="ltr" />
            </Field>
            <Field label={t('platform.plan')} required>
              <Select value={planKey} onChange={(e) => setPlanKey(e.target.value)}>
                <option value="basic">Basic</option>
                <option value="pro">Pro</option>
                <option value="premium">Premium</option>
              </Select>
            </Field>
            <Field label={t('platform.mode')} required>
              <Select value={mode} onChange={(e) => setMode(e.target.value)}>
                <option value="Online">Online (Cloud)</option>
                <option value="Hybrid">Hybrid (Offline + Cloud Sync)</option>
                <option value="Offline">Offline Only</option>
              </Select>
            </Field>
            <Field label={t('platform.months')} required>
              <Input type="number" min={1} max={60} value={months} onChange={(e) => setMonths(e.target.value)} required />
            </Field>
            <Field label={t('platform.pricePerMonth')} required>
              <Input type="number" min={0} step="0.01" value={pricePerMonth} onChange={(e) => setPricePerMonth(e.target.value)} required />
            </Field>
            <Field label={t('platform.branchName')} required>
              <Input value={branchName} onChange={(e) => setBranchName(e.target.value)} required />
            </Field>
            <Field label={t('platform.branchCode')} required>
              <Input value={branchCode} onChange={(e) => setBranchCode(e.target.value)} className="ltr" required />
            </Field>
            <Field label={t('platform.branchKind')} required>
              <Select value={branchKind} onChange={(e) => setBranchKind(e.target.value)}>
                <option value="Restaurant">Restaurant</option>
                <option value="Cafe">Cafe</option>
                <option value="Supermarket">Supermarket</option>
                <option value="Shop">Shop / Retail</option>
                <option value="CallCenter">Call Center</option>
                <option value="Central">Central</option>
              </Select>
            </Field>
            <Field label="اسم المدير بالكامل (للعرض)">
              <Input value={adminFullName} onChange={(e) => setAdminFullName(e.target.value)} placeholder="اختياري — الاسم الظاهر بالنظام" />
            </Field>
            <Field label="اسم المستخدم للدخول (Username)" required hint="هذا هو الاسم المطلوب عند تسجيل الدخول">
              <Input value={adminUserName} onChange={(e) => setAdminUserName(e.target.value)} className="ltr" required />
            </Field>
            <Field
              label={t('platform.adminPass')}
              required
              hint="10 أحرف على الأقل (حروف وأرقام ورمز)، ولا تحتوي على اسم المستخدم أو كود الشركة"
            >
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <div style={{ flex: 1 }}>
                  <PasswordInput value={adminPassword} onChange={(e) => setAdminPassword(e.target.value)} className="ltr" required />
                </div>
                <Button type="button" size="sm" variant="secondary" onClick={() => setAdminPassword(generateStrongPassword())}>
                  توليد تلقائي
                </Button>
              </div>
            </Field>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(suspendTarget)}
        onClose={() => setSuspendTarget(null)}
        onConfirm={handleSuspend}
        title={t('platform.suspend')}
        message={`إيقاف "${suspendTarget?.name}" الآن؟ سيتم منع كل المستخدمين من الدخول فورًا.`}
        danger
        requireReason
        reasonLabel={t('common.reasonRequired')}
      />
    </div>
  );
}
