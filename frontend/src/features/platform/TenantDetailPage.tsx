import { useEffect, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  CalendarClock,
  Cpu,
  CreditCard,
  KeyRound,
  Monitor,
  PauseCircle,
  PlayCircle,
  RefreshCw,
  ShieldCheck,
  Store,
  UserCheck,
  Users,
} from 'lucide-react';
import { ApiError, api } from '@/api/client';
import { useAuth, type TenantUser } from '@/auth/AuthContext';
import { useT } from '@/i18n';
import {
  Alert,
  Badge,
  Button,
  Card,
  Checkbox,
  ConfirmDialog,
  Field,
  Input,
  Modal,
  PageHeader,
  Select,
  Skeleton,
  StatCard,
  StatusPill,
  Table,
  Tabs,
  useToast,
} from '@/ui';

const ALL_FEATURES = [
  'captain',
  'qr_menu',
  'online_store',
  'delivery',
  'loyalty',
  'reservations',
  'advanced_reports',
  'fraud_detection',
  'recipe_costing',
  'owner_app',
];

interface TenantDetail {
  id: string;
  code: string;
  name: string;
  contactName?: string;
  phone?: string;
  notes?: string;
  createdUtc: string;
  mode: string;
  graceDays: number;
  planKey: string;
  addOns: string[];
  disabledFeatures: string[];
  effectiveFeatures: string[];
  limits: { maxUsers?: number | null; maxBranches?: number | null; maxCaptainDevices?: number | null };
  billingSummary: {
    firstStartedUtc: string;
    totalPaid: number;
    paymentsCount: number;
    nextPaymentDate?: string | null;
    nextDueAmount: number;
    lastPaidAmount: number;
    lastPaidUtc?: string | null;
    lastPaidMethod?: string | null;
    lastPaidReference?: string | null;
  };
  stats: {
    branchesCount: number;
    posStationsCount: number;
    usersCount: number;
    devicesCount: number;
    ordersCount: number;
    totalSales: number;
    lastOrderUtc?: string | null;
    openShiftsCount: number;
  };
  subscription?: {
    planKey: string;
    startUtc: string;
    endUtc: string;
    isSuspended: boolean;
    suspendReason?: string;
    pricePerMonth: number;
    state: string;
    daysRemaining: number;
    canOperate: boolean;
    graceEndsUtc: string;
  };
  branches: Array<{ id: string; name: string; code: string; kind: string; serviceType?: string; isActive: boolean }>;
  posStations: Array<{ id: string; branchId: string; name: string; code: string; isActive: boolean }>;
  users: Array<{ id: string; userName: string; fullName: string; role: string; isActive: boolean; lastLoginUtc?: string | null }>;
  devices: Array<{ id: string; branchId: string; name: string; shortCode: string; isActivated: boolean; isRevoked: boolean; lastSyncUtc?: string }>;
  payments: Array<{
    id: string;
    planKey: string;
    months: number;
    amount: number;
    method: string;
    reference?: string;
    periodStartUtc: string;
    periodEndUtc: string;
    recordedBy: string;
    createdUtc: string;
  }>;
  recentAudit: Array<{
    id: string;
    seq: number;
    userName: string;
    role: string;
    action: string;
    entity: string;
    reason?: string | null;
    createdUtc: string;
  }>;
}

export function TenantDetailPage() {
  const { id } = useParams();
  const { startImpersonationSession } = useAuth();
  const { t, formatMoney, formatDate, statusLabel } = useT();
  const toast = useToast();

  const [data, setData] = useState<TenantDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'payments' | 'branches' | 'users' | 'devices' | 'audit'>('payments');

  // Editable company & subscription fields
  const [companyName, setCompanyName] = useState('');
  const [contactName, setContactName] = useState('');
  const [phone, setPhone] = useState('');
  const [notes, setNotes] = useState('');
  const [mode, setMode] = useState('Online');
  const [planKey, setPlanKey] = useState('pro');
  const [pricePerMonth, setPricePerMonth] = useState('0');
  const [graceDays, setGraceDays] = useState('7');
  const [endDateInput, setEndDateInput] = useState('');
  const [addOns, setAddOns] = useState<string[]>([]);
  const [disabledFeatures, setDisabledFeatures] = useState<string[]>([]);

  const [openRenew, setOpenRenew] = useState(false);
  const [renewMonths, setRenewMonths] = useState('1');
  const [renewAmount, setRenewAmount] = useState('0');
  const [renewMethod, setRenewMethod] = useState('bank_transfer');
  const [renewRef, setRenewRef] = useState('');

  const [openSuspend, setOpenSuspend] = useState(false);
  const [openImp, setOpenImp] = useState(false);

  const [openDev, setOpenDev] = useState(false);
  const [devBranch, setDevBranch] = useState('');
  const [devName, setDevName] = useState('POS-2');
  const [devShort, setDevShort] = useState('C2');
  const [activationResult, setActivationResult] = useState<{ activationCode: string; expiresUtc: string } | null>(null);

  const load = async () => {
    if (!id) return;
    setLoading(true);
    try {
      const res = await api.get<TenantDetail>(`/platform/tenants/${id}`);
      setData(res);
      setCompanyName(res.name);
      setContactName(res.contactName ?? '');
      setPhone(res.phone ?? '');
      setNotes(res.notes ?? '');
      setMode(res.mode);
      setPlanKey(res.planKey);
      setPricePerMonth(String(res.subscription?.pricePerMonth ?? 0));
      setGraceDays(String(res.graceDays));
      setEndDateInput(res.subscription?.endUtc ? res.subscription.endUtc.slice(0, 10) : '');
      setAddOns(res.addOns);
      setDisabledFeatures(res.disabledFeatures);
      setRenewMonths('1');
      setRenewAmount(String(res.subscription?.pricePerMonth ?? 0));
      if (res.branches[0]) setDevBranch(res.branches[0].id);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [id]);

  const savePlan = async (e: FormEvent) => {
    e.preventDefault();
    if (!id) return;
    try {
      await api.patch(`/platform/tenants/${id}`, {
        name: companyName,
        contactName,
        phone,
        notes,
        mode,
        planKey,
        pricePerMonth: Number(pricePerMonth),
        graceDays: Number(graceDays),
        addOns,
        disabledFeatures,
        endUtc: endDateInput ? new Date(`${endDateInput}T23:59:59Z`).toISOString() : null,
      });
      toast.success(t('common.save'));
      void load();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Failed');
    }
  };

  const handleRenew = async (e: FormEvent) => {
    e.preventDefault();
    if (!id) return;
    await api.post(`/platform/tenants/${id}/renew`, {
      months: Number(renewMonths),
      amount: Number(renewAmount),
      method: renewMethod,
      reference: renewRef || null,
    });
    toast.success(t('platform.renew'));
    setOpenRenew(false);
    void load();
  };

  const handleSuspend = async (reason: string) => {
    if (!id) return;
    await api.post(`/platform/tenants/${id}/suspend`, { reason });
    toast.info(t('platform.suspend'));
    setOpenSuspend(false);
    void load();
  };

  const handleUnsuspend = async () => {
    if (!id) return;
    await api.post(`/platform/tenants/${id}/unsuspend`);
    toast.success(t('platform.unsuspend'));
    void load();
  };

  const handleImpersonate = async (reason: string) => {
    if (!id) return;
    try {
      const session = await api.post<{ accessToken: string; refreshToken: string; expiresInSeconds: number; user: TenantUser }>(
        `/platform/tenants/${id}/impersonate`,
        { reason },
      );
      startImpersonationSession(session);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Failed');
    }
  };

  const handleAddDevice = async (e: FormEvent) => {
    e.preventDefault();
    if (!id) return;
    const res = await api.post<{ activationCode: string; expiresUtc: string }>(`/platform/tenants/${id}/devices`, {
      branchId: devBranch,
      name: devName,
      shortCode: devShort,
    });
    setActivationResult(res);
    void load();
  };

  const revokeDevice = async (devId: string) => {
    await api.post(`/platform/devices/${devId}/revoke`);
    toast.info(t('platform.revokeDevice'));
    void load();
  };

  if (loading || !data) {
    return (
      <Card>
        <Skeleton height={240} />
      </Card>
    );
  }

  const branchNameById = Object.fromEntries(data.branches.map((b) => [b.id, b.name]));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-5)' }}>
      <PageHeader
        title={data.name}
        description={
          <span className="ltr">
            {data.code} • {data.mode} {data.phone ? `• ${data.phone}` : ''} {data.contactName ? `• ${data.contactName}` : ''}
          </span>
        }
        actions={
          <>
            <Link to="/platform">
              <Button variant="secondary" icon={<ArrowLeft size={16} className="icon-dir" />}>
                لوحة المنصة
              </Button>
            </Link>
            <Button variant="soft" icon={<RefreshCw size={16} />} onClick={() => setOpenRenew(true)}>
              {t('platform.renew')}
            </Button>
            <Button variant="secondary" icon={<UserCheck size={16} />} onClick={() => setOpenImp(true)}>
              {t('platform.impersonate')}
            </Button>
            {data.subscription?.isSuspended ? (
              <Button icon={<PlayCircle size={16} />} onClick={() => void handleUnsuspend()}>
                {t('platform.unsuspend')}
              </Button>
            ) : (
              <Button variant="danger" icon={<PauseCircle size={16} />} onClick={() => setOpenSuspend(true)}>
                {t('platform.suspend')}
              </Button>
            )}
          </>
        }
      />

      {data.subscription?.isSuspended && (
        <Alert
          tone="danger"
          title="هذه الشركة موقوفة حاليًا"
          action={
            <Button size="sm" icon={<PlayCircle size={14} />} onClick={() => void handleUnsuspend()}>
              إعادة التفعيل فورًا
            </Button>
          }
        >
          السبب: {data.subscription.suspendReason || 'موقوفة من إدارة المنصة'}
        </Alert>
      )}

      {/* Full Billing & Subscription Summary Since Day 1 */}
      <div className="grid-kpi">
        <StatCard
          label="بداية الاشتراك من أول يوم"
          value={formatDate(data.billingSummary.firstStartedUtc, false)}
          icon={<CalendarClock size={18} />}
          tone="accent"
          hint={`تاريخ التسجيل: ${formatDate(data.createdUtc, false)}`}
        />
        <StatCard
          label="ميعاد الدفع القادم"
          value={data.billingSummary.nextPaymentDate ? formatDate(data.billingSummary.nextPaymentDate, false) : '—'}
          icon={<RefreshCw size={18} />}
          tone={(data.subscription?.daysRemaining ?? 0) <= 7 ? 'danger' : (data.subscription?.daysRemaining ?? 0) <= 30 ? 'warning' : 'success'}
          hint={
            data.subscription
              ? `متبقي ${data.subscription.daysRemaining} يوم • السماح ينتهي ${formatDate(data.subscription.graceEndsUtc, false)}`
              : undefined
          }
        />
        <StatCard
          label="إجمالي المدفوع من أول يوم"
          value={formatMoney(data.billingSummary.totalPaid)}
          icon={<CreditCard size={18} />}
          tone="success"
          hint={`${data.billingSummary.paymentsCount} دفعة • القسط الشهري: ${formatMoney(data.billingSummary.nextDueAmount)}`}
        />
        <StatCard
          label="نشاط وتشغيل الشركة"
          value={`${data.stats.ordersCount} فاتورة`}
          icon={<Store size={18} />}
          tone="info"
          hint={`مبيعات: ${formatMoney(data.stats.totalSales)} • ورديات مفتوحة: ${data.stats.openShiftsCount}`}
        />
      </div>

      {/* Subscription Status + Last Payment + Limits */}
      {data.subscription && (
        <Card title="تفاصيل الاشتراك الحالي والتحكم الكامل">
          <div className="grid-3" style={{ marginBlockEnd: 'var(--space-5)', padding: 'var(--space-3)', background: 'var(--bg-subtle)', borderRadius: 'var(--radius-md)' }}>
            <div>
              <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-3)' }}>حالة الاشتراك</div>
              <div style={{ marginTop: 4 }}>
                <StatusPill status={data.subscription.state} label={statusLabel(data.subscription.state)} />
              </div>
            </div>
            <div>
              <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-3)' }}>الفترة الحالية</div>
              <div className="num" style={{ fontWeight: 600 }}>
                {formatDate(data.subscription.startUtc, false)} → {formatDate(data.subscription.endUtc, false)}
              </div>
            </div>
            <div>
              <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-3)' }}>آخر دفعة مسجلة</div>
              <div className="num" style={{ fontWeight: 600 }}>
                {data.billingSummary.lastPaidUtc
                  ? `${formatMoney(data.billingSummary.lastPaidAmount)} (${data.billingSummary.lastPaidMethod}) — ${formatDate(data.billingSummary.lastPaidUtc, false)}`
                  : 'لا توجد دفعات مسجلة'}
              </div>
            </div>
          </div>

          <form onSubmit={savePlan} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
            <div className="grid-3">
              <Field label="اسم الشركة" required>
                <Input value={companyName} onChange={(e) => setCompanyName(e.target.value)} required />
              </Field>
              <Field label="المسؤول">
                <Input value={contactName} onChange={(e) => setContactName(e.target.value)} />
              </Field>
              <Field label="رقم الهاتف">
                <Input value={phone} onChange={(e) => setPhone(e.target.value)} className="ltr" />
              </Field>
              <Field label={t('platform.plan')}>
                <Select value={planKey} onChange={(e) => setPlanKey(e.target.value)}>
                  <option value="basic">Basic</option>
                  <option value="pro">Pro</option>
                  <option value="premium">Premium</option>
                </Select>
              </Field>
              <Field label="السعر الشهري (ج.م)">
                <Input type="number" min={0} step="0.01" value={pricePerMonth} onChange={(e) => setPricePerMonth(e.target.value)} className="ltr" />
              </Field>
              <Field label="تعديل ميعاد الدفع / الانتهاء">
                <Input type="date" value={endDateInput} onChange={(e) => setEndDateInput(e.target.value)} className="ltr" />
              </Field>
              <Field label={t('platform.mode')}>
                <Select value={mode} onChange={(e) => setMode(e.target.value)}>
                  <option value="Online">Online (Cloud)</option>
                  <option value="Hybrid">Hybrid (Offline + Sync)</option>
                  <option value="Offline">Offline Only</option>
                </Select>
              </Field>
              <Field label="أيام السماح (Grace Days)">
                <Input type="number" min={0} max={60} value={graceDays} onChange={(e) => setGraceDays(e.target.value)} className="ltr" />
              </Field>
              <Field label="ملاحظات الإدارة">
                <Input value={notes} onChange={(e) => setNotes(e.target.value)} />
              </Field>
            </div>

            <Field label="المزايا المفعلة / الإضافات (Add-ons)">
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-3)', marginBlockStart: 'var(--space-2)' }}>
                {ALL_FEATURES.map((f) => {
                  const enabled = data.effectiveFeatures.includes(f) || addOns.includes(f);
                  const isDisabled = disabledFeatures.includes(f);
                  return (
                    <Checkbox
                      key={f}
                      label={<span className="ltr">{f}</span>}
                      checked={enabled && !isDisabled}
                      onChange={(e) => {
                        if (e.target.checked) {
                          setDisabledFeatures((prev) => prev.filter((x) => x !== f));
                          setAddOns((prev) => [...new Set([...prev, f])]);
                        } else {
                          setAddOns((prev) => prev.filter((x) => x !== f));
                          setDisabledFeatures((prev) => [...new Set([...prev, f])]);
                        }
                      }}
                    />
                  );
                })}
              </div>
            </Field>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
              <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-3)' }}>
                الحدود الحالية: فروع {data.stats.branchesCount}/{data.limits.maxBranches ?? '∞'} • مستخدمين {data.stats.usersCount}/{data.limits.maxUsers ?? '∞'} • نقاط بيع {data.stats.posStationsCount}
              </div>
              <Button type="submit">{t('common.save')}</Button>
            </div>
          </form>
        </Card>
      )}

      {/* Detailed Tabs */}
      <Tabs
        active={tab}
        onChange={(v) => setTab(v as typeof tab)}
        items={[
          { id: 'payments', label: 'سجل المدفوعات الكامل', badge: data.payments.length },
          { id: 'branches', label: 'الفروع ونقاط البيع', badge: data.branches.length },
          { id: 'users', label: 'الموظفين', badge: data.users.length },
          { id: 'devices', label: 'الأجهزة الأوفلاين', badge: data.devices.length },
          { id: 'audit', label: 'سجل الرقابة', badge: data.recentAudit.length },
        ]}
      />

      {tab === 'payments' && (
        <Card
          title="كل مدفوعات الاشتراك من أول يوم"
          actions={<Button size="sm" icon={<RefreshCw size={14} />} onClick={() => setOpenRenew(true)}>تسجيل دفعة / تجديد</Button>}
          flush
        >
          <Table
            data={data.payments}
            rowKey={(p) => p.id}
            emptyTitle="لا توجد دفعات مسجلة"
            columns={[
              { key: 'plan', header: t('platform.plan'), render: (p) => <Badge tone="accent">{p.planKey.toUpperCase()}</Badge> },
              { key: 'months', header: 'المدة', render: (p) => <span className="num">{p.months} شهر</span> },
              {
                key: 'period',
                header: 'الفترة المغطاة',
                render: (p) => <span className="num">{formatDate(p.periodStartUtc, false)} → {formatDate(p.periodEndUtc, false)}</span>,
              },
              { key: 'amount', header: 'المبلغ', render: (p) => <strong className="num">{formatMoney(p.amount)}</strong> },
              { key: 'method', header: 'طريقة الدفع', render: (p) => `${p.method}${p.reference ? ` (${p.reference})` : ''}` },
              { key: 'by', header: 'بواسطة', render: (p) => p.recordedBy || '—' },
              { key: 'date', header: 'تاريخ الدفع', render: (p) => formatDate(p.createdUtc) },
            ]}
          />
        </Card>
      )}

      {tab === 'branches' && (
        <div className="grid-2">
          <Card title="فروع ومنافذ الشركة" actions={<Store size={16} />} flush>
            <Table
              data={data.branches}
              rowKey={(b) => b.id}
              columns={[
                { key: 'name', header: 'الفرع', render: (b) => <strong>{b.name}</strong> },
                { key: 'code', header: 'الكود', render: (b) => <span className="ltr">{b.code}</span> },
                { key: 'kind', header: 'النوع', render: (b) => <Badge tone="accent">{b.kind}</Badge> },
                { key: 'st', header: t('common.status'), render: (b) => <Badge tone={b.isActive ? 'success' : 'danger'}>{b.isActive ? t('common.active') : t('common.inactive')}</Badge> },
              ]}
            />
          </Card>

          <Card title="نقاط البيع (POS Stations)" actions={<Monitor size={16} />} flush>
            <Table
              data={data.posStations}
              rowKey={(s) => s.id}
              columns={[
                { key: 'name', header: 'نقطة البيع', render: (s) => <strong>{s.name}</strong> },
                { key: 'code', header: 'الكود', render: (s) => <span className="ltr">{s.code}</span> },
                { key: 'br', header: 'الفرع', render: (s) => branchNameById[s.branchId] ?? '—' },
                { key: 'st', header: t('common.status'), render: (s) => <Badge tone={s.isActive ? 'success' : 'danger'}>{s.isActive ? t('common.active') : t('common.inactive')}</Badge> },
              ]}
            />
          </Card>
        </div>
      )}

      {tab === 'users' && (
        <Card title="حسابات الموظفين والكاشيرات" actions={<Users size={16} />} flush>
          <Table
            data={data.users}
            rowKey={(u) => u.id}
            columns={[
              { key: 'name', header: 'الاسم', render: (u) => <strong>{u.fullName}</strong> },
              { key: 'uname', header: t('auth.userName'), render: (u) => <span className="ltr">{u.userName}</span> },
              { key: 'role', header: 'الدور', render: (u) => <Badge tone="info">{u.role}</Badge> },
              { key: 'last', header: 'آخر دخول', render: (u) => u.lastLoginUtc ? formatDate(u.lastLoginUtc) : '—' },
              { key: 'active', header: t('common.status'), render: (u) => <Badge tone={u.isActive ? 'success' : 'danger'}>{u.isActive ? t('common.active') : t('common.inactive')}</Badge> },
            ]}
          />
        </Card>
      )}

      {tab === 'devices' && (
        <Card
          title="أجهزة الأوفلاين / التراخيص الموقعة"
          actions={
            <Button size="sm" icon={<KeyRound size={15} />} onClick={() => { setActivationResult(null); setOpenDev(true); }}>
              {t('platform.addDevice')}
            </Button>
          }
          flush
        >
          <Table
            data={data.devices}
            rowKey={(d) => d.id}
            emptyIcon={<Cpu size={22} />}
            emptyTitle="لا توجد أجهزة مسجلة"
            columns={[
              { key: 'name', header: 'الجهاز', render: (d) => `${d.name} (${d.shortCode})` },
              { key: 'br', header: 'الفرع', render: (d) => branchNameById[d.branchId] ?? '—' },
              { key: 'sync', header: 'آخر مزامنة', render: (d) => d.lastSyncUtc ? formatDate(d.lastSyncUtc) : '—' },
              {
                key: 'status',
                header: t('common.status'),
                render: (d) =>
                  d.isRevoked ? <Badge tone="danger">ملغي</Badge> : d.isActivated ? <Badge tone="success">مفعل</Badge> : <Badge tone="warning">بانتظار التفعيل</Badge>,
              },
              {
                key: 'act',
                header: '',
                align: 'end',
                render: (d) =>
                  !d.isRevoked && (
                    <Button size="sm" variant="danger" onClick={() => void revokeDevice(d.id)}>
                      {t('platform.revokeDevice')}
                    </Button>
                  ),
              },
            ]}
          />
        </Card>
      )}

      {tab === 'audit' && (
        <Card title="أحدث إجراءات الرقابة بالشركة" actions={<ShieldCheck size={16} />} flush>
          <Table
            data={data.recentAudit}
            rowKey={(a) => a.id}
            columns={[
              { key: 'seq', header: '#', render: (a) => <span className="num">{a.seq}</span> },
              { key: 'usr', header: 'المستخدم', render: (a) => `${a.userName} (${a.role})` },
              { key: 'act', header: 'الإجراء', render: (a) => <Badge tone="accent">{a.action}</Badge> },
              { key: 'ent', header: 'الكيان', render: (a) => a.entity },
              { key: 'rsn', header: 'السبب', render: (a) => a.reason ?? '—' },
              { key: 'dt', header: t('common.date'), render: (a) => formatDate(a.createdUtc) },
            ]}
          />
        </Card>
      )}

      <Modal open={openRenew} onClose={() => setOpenRenew(false)} title={t('platform.renew')}>
        <form onSubmit={handleRenew} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
          <Field label={t('platform.months')} required>
            <Input
              type="number"
              min={1}
              max={60}
              value={renewMonths}
              onChange={(e) => {
                const m = e.target.value;
                setRenewMonths(m);
                setRenewAmount(String((Number(m) || 0) * (data.subscription?.pricePerMonth ?? 0)));
              }}
              required
            />
          </Field>
          <Field label="المبلغ المدفوع (ج.م)" required>
            <Input type="number" min={0} step="0.01" value={renewAmount} onChange={(e) => setRenewAmount(e.target.value)} required />
          </Field>
          <Field label="طريقة الدفع">
            <Select value={renewMethod} onChange={(e) => setRenewMethod(e.target.value)}>
              <option value="bank_transfer">تحويل بنكي</option>
              <option value="vodafone_cash">فودافون كاش</option>
              <option value="instapay">إنستا باي</option>
              <option value="cash">كاش</option>
            </Select>
          </Field>
          <Field label={t('pos.reference')}>
            <Input value={renewRef} onChange={(e) => setRenewRef(e.target.value)} className="ltr" />
          </Field>
          <Button type="submit">{t('common.confirm')}</Button>
        </form>
      </Modal>

      <Modal open={openDev} onClose={() => setOpenDev(false)} title={t('platform.addDevice')}>
        {activationResult ? (
          <Alert tone="success" title="كود التفعيل جاهز (صالح 48 ساعة)">
            <div className="ltr" style={{ fontSize: 'var(--text-lg)', fontWeight: 700, marginTop: 8 }}>
              {activationResult.activationCode}
            </div>
          </Alert>
        ) : (
          <form onSubmit={handleAddDevice} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
            <Field label="الفرع">
              <Select value={devBranch} onChange={(e) => setDevBranch(e.target.value)}>
                {data.branches.map((b) => (
                  <option key={b.id} value={b.id}>{b.name}</option>
                ))}
              </Select>
            </Field>
            <Field label="اسم الجهاز" required>
              <Input value={devName} onChange={(e) => setDevName(e.target.value)} required />
            </Field>
            <Field label="كود قصير (لترقيم الفواتير)" required>
              <Input value={devShort} onChange={(e) => setDevShort(e.target.value)} className="ltr" required />
            </Field>
            <Button type="submit">{t('common.create')}</Button>
          </form>
        )}
      </Modal>

      <ConfirmDialog
        open={openSuspend}
        onClose={() => setOpenSuspend(false)}
        onConfirm={handleSuspend}
        title={t('platform.suspend')}
        message={`إيقاف ${data.name}؟ سيتم منع كل المستخدمين من الدخول فورًا.`}
        danger
        requireReason
        reasonLabel={t('common.reasonRequired')}
      />

      <ConfirmDialog
        open={openImp}
        onClose={() => setOpenImp(false)}
        onConfirm={handleImpersonate}
        title={t('platform.impersonate')}
        message="ستدخل كمدير لهذه الشركة لمدة 30 دقيقة. كل إجراء مسجل في الرقابة."
        requireReason
        reasonLabel={t('common.reasonRequired')}
      />
    </div>
  );
}
