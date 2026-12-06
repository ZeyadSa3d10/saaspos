import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  BellRing,
  Building2,
  CalendarClock,
  CheckCircle2,
  Clock,
  CreditCard,
  Eye,
  PauseCircle,
  PlayCircle,
  Plus,
  RefreshCw,
  UserCheck,
  WifiOff,
} from 'lucide-react';
import { ApiError, api } from '@/api/client';
import { useAuth, type TenantUser } from '@/auth/AuthContext';
import { useT } from '@/i18n';
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  DonutChart,
  Field,
  Input,
  Modal,
  PageHeader,
  SearchInput,
  Select,
  Skeleton,
  StatCard,
  StatusPill,
  Table,
  Tabs,
  useToast,
} from '@/ui';

interface UpcomingPaymentRow {
  tenantId: string;
  code: string;
  name: string;
  contactName?: string | null;
  phone?: string | null;
  planKey: string;
  state: string;
  isSuspended: boolean;
  urgency: string;
  firstStartedUtc: string;
  nextPaymentDate: string;
  graceEndsUtc?: string;
  daysRemaining: number;
  monthlyAmount: number;
  totalPaid: number;
  lastPaidAmount: number;
  lastPaidUtc?: string | null;
}

interface TenantOverviewRow {
  id: string;
  code: string;
  name: string;
  contactName?: string | null;
  phone?: string | null;
  mode: string;
  planKey: string;
  state: string;
  canOperate: boolean;
  isSuspended: boolean;
  suspendReason?: string | null;
  firstStartedUtc: string;
  startUtc?: string;
  endUtc: string;
  graceEndsUtc?: string;
  daysRemaining: number;
  pricePerMonth: number;
  totalPaid: number;
  paymentsCount: number;
  branchesCount: number;
  posStationsCount: number;
  usersCount: number;
  ordersCount: number;
  totalSales: number;
}

interface PlatformDashboardData {
  totalTenants: number;
  activeTenants: number;
  inGraceTenants: number;
  expiringIn7Days: number;
  expiringIn30Days: number;
  suspendedTenants: number;
  expiredTenants: number;
  mrr: number;
  totalCollectedRevenue: number;
  totalBranches: number;
  totalPosStations: number;
  totalUsers: number;
  totalOrdersCount: number;
  totalOrdersSales: number;
  alerts: Array<{ tenantId: string; code: string; name: string; state: string; daysRemaining: number; endUtc: string }>;
  upcomingPayments: UpcomingPaymentRow[];
  tenantsOverview: TenantOverviewRow[];
  staleDevices: Array<{ id: string; tenantId: string; tenantName: string; name: string; lastSyncUtc: string }>;
  planBreakdown: Array<{ plan: string; count: number }>;
  recentPayments: Array<{
    id: string;
    tenantId: string;
    tenantName: string;
    tenantCode: string;
    planKey: string;
    months: number;
    amount: number;
    method: string;
    reference?: string | null;
    periodStartUtc: string;
    periodEndUtc: string;
    recordedBy: string;
    createdUtc: string;
  }>;
}

export function PlatformDashboardPage() {
  const { t, formatMoney, formatDate, statusLabel } = useT();
  const { startImpersonationSession } = useAuth();
  const toast = useToast();

  const [data, setData] = useState<PlatformDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [alertTab, setAlertTab] = useState<'urgent' | '30d' | 'all'>('urgent');
  const [search, setSearch] = useState('');
  const [stateFilter, setStateFilter] = useState('');

  // Quick action modals
  const [suspendTarget, setSuspendTarget] = useState<{ id: string; name: string } | null>(null);
  const [impTarget, setImpTarget] = useState<{ id: string; name: string } | null>(null);
  const [renewTarget, setRenewTarget] = useState<{ id: string; name: string; pricePerMonth: number } | null>(null);
  const [renewMonths, setRenewMonths] = useState('1');
  const [renewAmount, setRenewAmount] = useState('0');
  const [renewMethod, setRenewMethod] = useState('bank_transfer');
  const [renewRef, setRenewRef] = useState('');

  const load = async () => {
    setLoading(true);
    try {
      setData(await api.get<PlatformDashboardData>('/platform/dashboard'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const filteredUpcoming = useMemo(() => {
    if (!data) return [];
    return data.upcomingPayments.filter((p) => {
      if (alertTab === 'urgent') {
        return ['overdue', 'grace', 'due_7d', 'suspended'].includes(p.urgency);
      }
      if (alertTab === '30d') {
        return p.daysRemaining <= 30 || p.isSuspended;
      }
      return true;
    });
  }, [data, alertTab]);

  const filteredTenants = useMemo(() => {
    if (!data) return [];
    return data.tenantsOverview.filter((row) => {
      if (stateFilter && row.state !== stateFilter) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        return (
          row.name.toLowerCase().includes(q) ||
          row.code.toLowerCase().includes(q) ||
          (row.phone?.includes(q) ?? false) ||
          (row.contactName?.toLowerCase().includes(q) ?? false)
        );
      }
      return true;
    });
  }, [data, search, stateFilter]);

  const handleSuspend = async (reason: string) => {
    if (!suspendTarget) return;
    try {
      await api.post(`/platform/tenants/${suspendTarget.id}/suspend`, { reason });
      toast.info(`تم إيقاف "${suspendTarget.name}" فورًا`);
      setSuspendTarget(null);
      void load();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Failed');
    }
  };

  const handleUnsuspend = async (id: string, name: string) => {
    try {
      await api.post(`/platform/tenants/${id}/unsuspend`);
      toast.success(`تم إعادة تفعيل "${name}"`);
      void load();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Failed');
    }
  };

  const openRenewModal = (id: string, name: string, pricePerMonth: number) => {
    setRenewTarget({ id, name, pricePerMonth });
    setRenewMonths('1');
    setRenewAmount(String(pricePerMonth));
    setRenewMethod('bank_transfer');
    setRenewRef('');
  };

  const handleRenew = async (e: FormEvent) => {
    e.preventDefault();
    if (!renewTarget) return;
    try {
      await api.post(`/platform/tenants/${renewTarget.id}/renew`, {
        months: Number(renewMonths),
        amount: Number(renewAmount),
        method: renewMethod,
        reference: renewRef || null,
      });
      toast.success(`تم تجديد اشتراك "${renewTarget.name}"`);
      setRenewTarget(null);
      void load();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Failed');
    }
  };

  const handleImpersonate = async (reason: string) => {
    if (!impTarget) return;
    try {
      const session = await api.post<{ accessToken: string; refreshToken: string; expiresInSeconds: number; user: TenantUser }>(
        `/platform/tenants/${impTarget.id}/impersonate`,
        { reason },
      );
      startImpersonationSession(session);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Failed');
    }
  };

  const urgencyBadge = (u: string, days: number) => {
    if (u === 'suspended') return <Badge tone="danger" dot>موقوفة</Badge>;
    if (u === 'overdue') return <Badge tone="danger" dot>متأخر ({Math.abs(days)} يوم)</Badge>;
    if (u === 'grace') return <Badge tone="warning" dot>فترة سماح</Badge>;
    if (u === 'due_7d') return <Badge tone="danger" dot>خلال {days} يوم</Badge>;
    if (u === 'due_30d') return <Badge tone="warning" dot>خلال {days} يوم</Badge>;
    return <Badge tone="success">بعد {days} يوم</Badge>;
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-6)' }}>
      <PageHeader
        title={t('nav.platformDashboard')}
        description="تحكم كامل في الشركات والاشتراكات، مواعيد الدفع القادمة، الإيرادات، والإيقاف الفوري"
        actions={
          <>
            <Button variant="secondary" icon={<RefreshCw size={16} />} onClick={() => void load()}>
              {t('common.refresh')}
            </Button>
            <Link to="/platform/tenants">
              <Button icon={<Plus size={16} />}>{t('platform.newTenant')}</Button>
            </Link>
          </>
        }
      />

      {loading || !data ? (
        <div className="grid-kpi">
          {[0, 1, 2, 3].map((i) => (
            <Card key={i}>
              <Skeleton height={80} />
            </Card>
          ))}
        </div>
      ) : (
        <>
          {/* Primary KPIs */}
          <div className="grid-kpi">
            <StatCard
              label="الإيراد الشهري المتكرر (MRR)"
              value={formatMoney(data.mrr)}
              icon={<CreditCard size={20} />}
              tone="accent"
              hint={`إجمالي المحصل: ${formatMoney(data.totalCollectedRevenue)}`}
            />
            <StatCard
              label="الشركات النشطة"
              value={`${data.activeTenants} / ${data.totalTenants}`}
              icon={<CheckCircle2 size={20} />}
              tone="success"
              hint={`${data.totalBranches} فرع • ${data.totalPosStations} نقطة بيع • ${data.totalUsers} مستخدم`}
            />
            <StatCard
              label="تنبيهات مواعيد الدفع (≤ 30 يوم)"
              value={data.expiringIn30Days + data.inGraceTenants + data.expiredTenants}
              icon={<BellRing size={20} />}
              tone="warning"
              hint={`خلال 7 أيام: ${data.expiringIn7Days} • فترة سماح: ${data.inGraceTenants}`}
            />
            <StatCard
              label="شركات موقوفة / منتهية"
              value={data.suspendedTenants + data.expiredTenants}
              icon={<AlertTriangle size={20} />}
              tone="danger"
              hint={`طلبات المنصة: ${data.totalOrdersCount} (${formatMoney(data.totalOrdersSales)})`}
            />
          </div>

          {/* Upcoming Payment Alerts + Plan Breakdown */}
          <div className="grid-2">
            <Card
              title={
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <CalendarClock size={18} />
                  <span>تنبيهات ومواعيد الدفع القادمة</span>
                </div>
              }
              actions={
                <Badge tone={data.expiringIn7Days + data.inGraceTenants + data.expiredTenants > 0 ? 'warning' : 'success'}>
                  {filteredUpcoming.length} شركة
                </Badge>
              }
            >
              <div style={{ marginBottom: 'var(--space-3)' }}>
                <Tabs
                  active={alertTab}
                  onChange={(v) => setAlertTab(v as typeof alertTab)}
                  items={[
                    {
                      id: 'urgent',
                      label: 'عاجل (متأخر / ≤7 أيام)',
                      badge: data.upcomingPayments.filter((p) => ['overdue', 'grace', 'due_7d', 'suspended'].includes(p.urgency)).length,
                    },
                    {
                      id: '30d',
                      label: 'خلال 30 يوم',
                      badge: data.upcomingPayments.filter((p) => p.daysRemaining <= 30 || p.isSuspended).length,
                    },
                    {
                      id: 'all',
                      label: 'كل المواعيد',
                      badge: data.upcomingPayments.length,
                    },
                  ]}
                />
              </div>

              <Table
                data={filteredUpcoming}
                rowKey={(r) => r.tenantId}
                emptyTitle="لا توجد دفعات مستحقة حاليًا"
                columns={[
                  {
                    key: 'name',
                    header: 'الشركة',
                    render: (r) => (
                      <div>
                        <Link to={`/platform/tenants/${r.tenantId}`}>
                          <strong>{r.name}</strong>
                        </Link>
                        <div className="ltr" style={{ fontSize: 11, color: 'var(--text-3)' }}>
                          {r.code} {r.phone ? `• ${r.phone}` : ''}
                        </div>
                      </div>
                    ),
                  },
                  {
                    key: 'next',
                    header: 'ميعاد الدفع القادم',
                    render: (r) => (
                      <div>
                        <div className="num">{formatDate(r.nextPaymentDate, false)}</div>
                        {urgencyBadge(r.urgency, r.daysRemaining)}
                      </div>
                    ),
                  },
                  {
                    key: 'amt',
                    header: 'المستحق / المدفوع',
                    render: (r) => (
                      <div className="num" style={{ fontSize: 'var(--text-xs)' }}>
                        <div><strong>{formatMoney(r.monthlyAmount)}</strong>/شهر</div>
                        <div style={{ color: 'var(--text-3)' }}>إجمالي المدفوع: {formatMoney(r.totalPaid)}</div>
                      </div>
                    ),
                  },
                  {
                    key: 'act',
                    header: '',
                    align: 'end',
                    render: (r) => (
                      <div style={{ display: 'flex', gap: 4 }}>
                        <Button size="sm" variant="soft" onClick={() => openRenewModal(r.tenantId, r.name, r.monthlyAmount)}>
                          تجديد
                        </Button>
                        <Link to={`/platform/tenants/${r.tenantId}`}>
                          <Button size="sm" variant="secondary">عرض</Button>
                        </Link>
                      </div>
                    ),
                  },
                ]}
              />
            </Card>

            <Card title="توزيع الباقات على المنصة" subtitle="حسب الباقة الحالية لكل شركة">
              <DonutChart
                data={data.planBreakdown.map((p) => ({ label: p.plan.toUpperCase(), value: p.count }))}
                centerValue={String(data.totalTenants)}
                centerCaption="إجمالي الشركات"
              />
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 'var(--space-4)', fontSize: 'var(--text-sm)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>إجمالي الفروع النشطة بالمنصة:</span>
                  <strong className="num">{data.totalBranches}</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>إجمالي نقاط البيع (POS Stations):</span>
                  <strong className="num">{data.totalPosStations}</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>إجمالي الموظفين والكاشيرات:</span>
                  <strong className="num">{data.totalUsers}</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>إجمالي الفواتير عبر المنصة:</span>
                  <strong className="num">{data.totalOrdersCount} ({formatMoney(data.totalOrdersSales)})</strong>
                </div>
              </div>
            </Card>
          </div>

          {/* All Companies Instant Control Table */}
          <Card
            title="التحكم السريع في كل الشركات"
            subtitle="إيقاف/تفعيل أي شركة فورًا، تجديد الاشتراك، أو الدخول للاطلاع على كافة تفاصيل الاشتراك من أول يوم"
            actions={
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <SearchInput value={search} onChange={setSearch} placeholder="بحث بالاسم أو الكود أو الهاتف..." />
                <Select value={stateFilter} onChange={(e) => setStateFilter(e.target.value)}>
                  <option value="">كل الحالات</option>
                  <option value="Active">{statusLabel('Active')}</option>
                  <option value="ExpiringSoon">{statusLabel('ExpiringSoon')}</option>
                  <option value="InGrace">{statusLabel('InGrace')}</option>
                  <option value="Suspended">{statusLabel('Suspended')}</option>
                  <option value="Expired">{statusLabel('Expired')}</option>
                </Select>
              </div>
            }
            flush
          >
            <Table
              data={filteredTenants}
              rowKey={(r) => r.id}
              emptyIcon={<Building2 size={24} />}
              columns={[
                {
                  key: 'comp',
                  header: 'الشركة',
                  render: (r) => (
                    <div>
                      <Link to={`/platform/tenants/${r.id}`}>
                        <strong>{r.name}</strong>
                      </Link>
                      <div className="ltr" style={{ fontSize: 11, color: 'var(--text-3)' }}>
                        {r.code} • {r.mode} {r.phone ? `• ${r.phone}` : ''}
                      </div>
                      {r.isSuspended && r.suspendReason && (
                        <div style={{ fontSize: 11, color: 'var(--danger-text)', marginTop: 2 }}>سبب الإيقاف: {r.suspendReason}</div>
                      )}
                    </div>
                  ),
                },
                {
                  key: 'sub',
                  header: 'بداية الاشتراك ← ميعاد الدفع',
                  render: (r) => (
                    <div style={{ fontSize: 'var(--text-xs)' }}>
                      <div>من: <strong className="num">{formatDate(r.firstStartedUtc, false)}</strong></div>
                      <div>القادم: <strong className="num">{formatDate(r.endUtc, false)}</strong> ({t('common.daysLeft', { days: r.daysRemaining })})</div>
                    </div>
                  ),
                },
                {
                  key: 'money',
                  header: 'القسط / إجمالي المدفوع',
                  render: (r) => (
                    <div className="num" style={{ fontSize: 'var(--text-xs)' }}>
                      <div><Badge tone="accent">{r.planKey.toUpperCase()}</Badge> {formatMoney(r.pricePerMonth)}/شهر</div>
                      <div style={{ marginTop: 2 }}>المدفوع: <strong>{formatMoney(r.totalPaid)}</strong> ({r.paymentsCount} دفعة)</div>
                    </div>
                  ),
                },
                {
                  key: 'ops',
                  header: 'التشغيل',
                  render: (r) => (
                    <div className="num" style={{ fontSize: 'var(--text-xs)', color: 'var(--text-2)' }}>
                      <div>{r.branchesCount} فروع • {r.posStationsCount} كاشير • {r.usersCount} موظف</div>
                      <div>{r.ordersCount} فاتورة ({formatMoney(r.totalSales)})</div>
                    </div>
                  ),
                },
                {
                  key: 'st',
                  header: t('common.status'),
                  render: (r) => <StatusPill status={r.state} label={statusLabel(r.state)} />,
                },
                {
                  key: 'act',
                  header: 'تحكم فوري',
                  align: 'end',
                  render: (r) => (
                    <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                      <Link to={`/platform/tenants/${r.id}`}>
                        <Button size="sm" variant="secondary" icon={<Eye size={14} />}>التفاصيل</Button>
                      </Link>
                      <Button size="sm" variant="soft" icon={<RefreshCw size={14} />} onClick={() => openRenewModal(r.id, r.name, r.pricePerMonth)}>
                        تجديد
                      </Button>
                      <Button size="sm" variant="secondary" icon={<UserCheck size={14} />} onClick={() => setImpTarget({ id: r.id, name: r.name })} title={t('platform.impersonate')}>
                        دخول
                      </Button>
                      {r.isSuspended ? (
                        <Button size="sm" variant="primary" icon={<PlayCircle size={14} />} onClick={() => void handleUnsuspend(r.id, r.name)}>
                          تفعيل
                        </Button>
                      ) : (
                        <Button size="sm" variant="danger" icon={<PauseCircle size={14} />} onClick={() => setSuspendTarget({ id: r.id, name: r.name })}>
                          إيقاف
                        </Button>
                      )}
                    </div>
                  ),
                },
              ]}
            />
          </Card>

          {data.staleDevices.length > 0 && (
            <Card title="أجهزة أوفلاين لم تزامن منذ أكثر من 3 أيام" actions={<WifiOff size={18} />} flush>
              <Table
                data={data.staleDevices}
                rowKey={(d) => d.id}
                columns={[
                  { key: 'tn', header: 'الشركة', render: (d) => d.tenantName },
                  { key: 'name', header: 'الجهاز', render: (d) => d.name },
                  { key: 'last', header: 'آخر مزامنة', render: (d) => formatDate(d.lastSyncUtc) },
                  {
                    key: 'open',
                    header: '',
                    align: 'end',
                    render: (d) => (
                      <Link to={`/platform/tenants/${d.tenantId}`}>
                        <Button size="sm" variant="secondary">عرض</Button>
                      </Link>
                    ),
                  },
                ]}
              />
            </Card>
          )}

          <Card title="سجل أحدث مدفوعات الاشتراكات" actions={<Clock size={18} />} flush>
            <Table
              data={data.recentPayments}
              rowKey={(p) => p.id}
              columns={[
                {
                  key: 'tenant',
                  header: 'الشركة',
                  render: (p) => (
                    <Link to={`/platform/tenants/${p.tenantId}`}>
                      <strong>{p.tenantName || p.tenantCode}</strong>
                    </Link>
                  ),
                },
                { key: 'plan', header: t('platform.plan'), render: (p) => <Badge tone="accent">{p.planKey.toUpperCase()}</Badge> },
                { key: 'months', header: 'المدة', render: (p) => <span className="num">{p.months} شهر</span> },
                { key: 'period', header: 'الفترة المغطاة', render: (p) => <span className="num" style={{ fontSize: 12 }}>{formatDate(p.periodStartUtc, false)} → {formatDate(p.periodEndUtc, false)}</span> },
                { key: 'amount', header: 'المبلغ المدفوع', render: (p) => <strong className="num">{formatMoney(p.amount)}</strong> },
                { key: 'method', header: 'طريقة الدفع', render: (p) => `${p.method}${p.reference ? ` (${p.reference})` : ''}` },
                { key: 'date', header: 'تاريخ الدفع', render: (p) => formatDate(p.createdUtc) },
              ]}
            />
          </Card>
        </>
      )}

      {/* Quick Renew Modal */}
      <Modal open={Boolean(renewTarget)} onClose={() => setRenewTarget(null)} title={renewTarget ? `تجديد اشتراك: ${renewTarget.name}` : ''}>
        {renewTarget && (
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
                  setRenewAmount(String((Number(m) || 0) * renewTarget.pricePerMonth));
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
              <Input value={renewRef} onChange={(e) => setRenewRef(e.target.value)} placeholder="TRX-..." className="ltr" />
            </Field>
            <Button type="submit">{t('common.confirm')}</Button>
          </form>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(suspendTarget)}
        onClose={() => setSuspendTarget(null)}
        onConfirm={handleSuspend}
        title={t('platform.suspend')}
        message={`هل تريد إيقاف شركة "${suspendTarget?.name}" الآن؟ سيتم منع كل المستخدمين والكاشيرات من الدخول فورًا.`}
        danger
        requireReason
        reasonLabel={t('common.reasonRequired')}
      />

      <ConfirmDialog
        open={Boolean(impTarget)}
        onClose={() => setImpTarget(null)}
        onConfirm={handleImpersonate}
        title={t('platform.impersonate')}
        message={`الدخول كمدير لشركة "${impTarget?.name}" لمدة 30 دقيقة (كل إجراء مسجل في الرقابة).`}
        requireReason
        reasonLabel={t('common.reasonRequired')}
      />
    </div>
  );
}
