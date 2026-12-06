import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Award,
  BarChart2,
  Calendar,
  Database,
  DoorOpen,
  Download,
  FileWarning,
  Filter,
  Package,
  PieChart,
  Printer,
  Receipt,
  RefreshCw,
  Save,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Store,
  TrendingDown,
  TrendingUp,
  Utensils,
  Zap,
} from 'lucide-react';
import { ApiError, api } from '@/api/client';
import { useAuth } from '@/auth/AuthContext';
import { useT } from '@/i18n';
import {
  Alert,
  Badge,
  Button,
  Card,
  DonutChart,
  Field,
  Input,
  PageHeader,
  ProgressBar,
  Select,
  SimpleBarChart,
  SimpleLineChart,
  Skeleton,
  StatCard,
  Switch,
  Table,
  Tabs,
  useToast,
} from '@/ui';

interface BranchOption {
  id: string;
  name: string;
  kind: string;
  isActive: boolean;
}

interface DailyPoint {
  date: string;
  revenue: number;
  expenses: number;
  netProfit: number;
  ordersCount: number;
}

interface BranchBreakdownRow {
  branchId: string;
  branchName: string;
  branchKind: string;
  revenue: number;
  expenses: number;
  netProfit: number;
  profitMarginPercent: number;
  totalInvoices: number;
}

interface AnalyticsData {
  totalRevenue: number;
  totalExpenses: number;
  netProfit: number;
  profitMarginPercent: number;
  restaurantRevenue: number;
  retailRevenue: number;
  totalInvoices: number;
  avgTicket: number;
  dineInOrders: number;
  takeawayOrders: number;
  deliveryOrders: number;
  pendingApprovals: number;
  pendingTransfers: number;
  dailyTrend: DailyPoint[];
  branchBreakdown: BranchBreakdownRow[];
  topProducts: Array<{ name: string; qty: number; revenue: number }>;
  paymentBreakdown: Array<{ method: string; amount: number }>;
  expenseBreakdown: Array<{ category: string; amount: number }>;
}

interface InvoiceAuditRow {
  id: string;
  number: string;
  branchId: string;
  branchName: string;
  actionType: 'Deleted' | 'Refunded' | 'Discounted';
  valueBefore: number;
  valueAfter: number;
  reason?: string | null;
  userName: string;
  approvedBy?: string | null;
  createdUtc: string;
}

interface ReceiptFormState {
  brandName: string;
  headerMessage: string;
  footerLine1: string;
  footerLine2: string;
  paperWidth: '80mm' | '58mm';
  showQr: boolean;
}

const todayStr = () => new Date().toISOString().slice(0, 10);
const lastNDaysStr = (days: number) => {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return d.toISOString().slice(0, 10);
};

const PRESET_RANGES = [
  { label: 'اليوم', from: todayStr(), to: todayStr() },
  { label: 'آخر 7 أيام', from: lastNDaysStr(7), to: todayStr() },
  { label: 'آخر 30 يوم', from: lastNDaysStr(30), to: todayStr() },
  { label: 'آخر 90 يوم', from: lastNDaysStr(90), to: todayStr() },
];

const PAYMENT_LABELS: Record<string, string> = {
  Cash: 'نقدي (كاش)',
  Card: 'بطاقة بنكية',
  VodafoneCash: 'فودافون كاش',
  InstaPay: 'إنستا باي',
};

const BRANCH_KIND_LABELS: Record<string, string> = {
  Restaurant: 'مطعم',
  Cafe: 'كافيه',
  Supermarket: 'سوبر ماركت',
  Shop: 'متجر',
  CallCenter: 'كول سنتر',
  Central: 'سنترال',
  Butchery: 'جزارة',
  Patisserie: 'حلواني',
  Warehouse: 'مخزن',
};

const CHART_COLORS = [
  'var(--chart-1)',
  'var(--chart-2)',
  'var(--chart-3)',
  'var(--chart-4)',
  'var(--chart-5)',
  'var(--chart-6)',
];

const EMPTY_ANALYTICS: AnalyticsData = {
  totalRevenue: 0,
  totalExpenses: 0,
  netProfit: 0,
  profitMarginPercent: 0,
  restaurantRevenue: 0,
  retailRevenue: 0,
  totalInvoices: 0,
  avgTicket: 0,
  dineInOrders: 0,
  takeawayOrders: 0,
  deliveryOrders: 0,
  pendingApprovals: 0,
  pendingTransfers: 0,
  dailyTrend: [],
  branchBreakdown: [],
  topProducts: [],
  paymentBreakdown: [],
  expenseBreakdown: [],
};

export function DashboardPage() {
  const { formatMoney, formatNumber, formatDate } = useT();
  const { hasPermission } = useAuth();
  const toast = useToast();

  const [activeTab, setActiveTab] = useState<'analytics' | 'security' | 'receiptSettings' | 'database'>('analytics');
  const [fromDate, setFromDate] = useState(lastNDaysStr(30));
  const [toDate, setToDate] = useState(todayStr());
  const [selectedBranchId, setSelectedBranchId] = useState('');

  const [branches, setBranches] = useState<BranchOption[]>([]);
  const [data, setData] = useState<AnalyticsData>(EMPTY_ANALYTICS);
  const [loading, setLoading] = useState(true);
  const [noReportPermission, setNoReportPermission] = useState(false);

  // Security tab state
  const [invRows, setInvRows] = useState<InvoiceAuditRow[]>([]);
  const [drawersCount, setDrawersCount] = useState(0);
  const [verifyMsg, setVerifyMsg] = useState<{ intact: boolean; text: string } | null>(null);

  // Receipt quick settings tab state
  const [receiptCfg, setReceiptCfg] = useState<ReceiptFormState>(() => {
    try {
      const raw = localStorage.getItem('receipt_print_settings');
      if (raw) {
        const parsed = JSON.parse(raw);
        return {
          brandName: parsed.brandName ?? '',
          headerMessage: parsed.headerMessage ?? 'أهلاً بكم — فاتورة ضريبية مبسطة',
          footerLine1: parsed.footerLine1 ?? 'شكراً لزيارتكم ونتمنى لكم يوماً سعيداً',
          footerLine2: parsed.footerLine2 ?? '',
          paperWidth: parsed.paperWidth === '58mm' ? '58mm' : '80mm',
          showQr: parsed.showQr ?? true,
        };
      }
    } catch { /* ignore */ }
    return {
      brandName: '',
      headerMessage: 'أهلاً بكم — فاتورة ضريبية مبسطة',
      footerLine1: 'شكراً لزيارتكم ونتمنى لكم يوماً سعيداً',
      footerLine2: '',
      paperWidth: '80mm',
      showQr: true,
    };
  });

  // Backup tab state
  const [exporting, setExporting] = useState(false);
  const [backupCounts, setBackupCounts] = useState<Record<string, number> | null>(null);

  const loadAnalytics = useCallback(async () => {
    setLoading(true);
    try {
      const br = await api.get<BranchOption[]>('/branches').catch(() => []);
      setBranches(br);

      const qs = new URLSearchParams({
        from: new Date(`${fromDate}T00:00:00`).toISOString(),
        to: new Date(`${toDate}T23:59:59`).toISOString(),
      });
      if (selectedBranchId) qs.set('branchId', selectedBranchId);

      const res = await api.get<AnalyticsData>(`/reports/analytics?${qs}`);
      setData(res);
      setNoReportPermission(false);
    } catch (err) {
      if (err instanceof ApiError && err.status === 403) {
        setNoReportPermission(true);
      }
      setData(EMPTY_ANALYTICS);
    } finally {
      setLoading(false);
    }
  }, [fromDate, toDate, selectedBranchId]);

  const loadSecurity = useCallback(async () => {
    if (!hasPermission('audit.view')) return;
    try {
      const qs = selectedBranchId ? `?branchId=${encodeURIComponent(selectedBranchId)}` : '';
      const res = await api.get<{ rows: InvoiceAuditRow[]; drawersCount: number }>(`/audit/invoices${qs}`);
      setInvRows(res.rows);
      setDrawersCount(res.drawersCount);
    } catch {
      setInvRows([]);
    }
  }, [hasPermission, selectedBranchId]);

  useEffect(() => {
    void loadAnalytics();
  }, [loadAnalytics]);

  useEffect(() => {
    if (activeTab === 'security') {
      void loadSecurity();
    }
  }, [activeTab, loadSecurity]);

  const selectedBranch = useMemo(
    () => branches.find((b) => b.id === selectedBranchId) ?? null,
    [branches, selectedBranchId],
  );
  const isBranchView = Boolean(selectedBranchId);

  const dailySeriesForChart = useMemo(() => {
    const items = data.dailyTrend.slice(-14);
    return items.map((d) => ({
      label: d.date,
      value: d.revenue,
    }));
  }, [data.dailyTrend]);

  const dailyProfitBarData = useMemo(() => {
    const items = data.dailyTrend.slice(-14);
    return items.map((d) => ({
      label: d.date,
      value: Math.max(0, d.netProfit),
      color: 'var(--success-text)',
    }));
  }, [data.dailyTrend]);

  const branchBarData = useMemo(
    () =>
      data.branchBreakdown.map((b, i) => ({
        label: b.branchName,
        value: b.revenue,
        color: CHART_COLORS[i % CHART_COLORS.length],
      })),
    [data.branchBreakdown],
  );

  const branchNetProfitData = useMemo(
    () =>
      data.branchBreakdown.map((b) => ({
        label: b.branchName,
        value: Math.max(0, b.netProfit),
        color: b.netProfit >= 0 ? 'var(--chart-4)' : 'var(--danger-text)',
      })),
    [data.branchBreakdown],
  );

  const securityStats = useMemo(() => {
    const deleted = invRows.filter((r) => r.actionType === 'Deleted').length;
    const refunded = invRows.filter((r) => r.actionType === 'Refunded').length;
    const discounted = invRows.filter((r) => r.actionType === 'Discounted').length;
    return { total: invRows.length, deleted, refunded, discounted };
  }, [invRows]);

  const verifyAuditChain = async () => {
    try {
      const res = await api.post<{ intact: boolean; checkedCount: number; brokenAtSeq?: number }>('/audit/verify');
      setVerifyMsg({
        intact: res.intact,
        text: res.intact
          ? `سلسلة التدقيق سليمة 100% — تم فحص ${res.checkedCount} سجل بنجاح.`
          : `تحذير أمني: كسر في السلسلة عند التسلسل #${res.brokenAtSeq ?? 0}!`,
      });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'تعذر التحقق من السلسلة');
    }
  };

  const saveQuickReceipt = (e: FormEvent) => {
    e.preventDefault();
    try {
      const raw = localStorage.getItem('receipt_print_settings');
      const prev = raw ? JSON.parse(raw) : {};
      const next = { ...prev, ...receiptCfg };
      localStorage.setItem('receipt_print_settings', JSON.stringify(next));
      localStorage.setItem('pos_paper_width', receiptCfg.paperWidth);
      toast.success('تم حفظ إعدادات الفاتورة بنجاح');
    } catch {
      toast.error('تعذر حفظ الإعدادات');
    }
  };

  const downloadBackup = async () => {
    setExporting(true);
    try {
      const res = await api.get<{ company: { code: string }; counts: Record<string, number> }>('/settings/export');
      setBackupCounts(res.counts);
      const blob = new Blob([JSON.stringify(res, null, 2)], { type: 'application/json;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `saaspos-backup-${res.company.code}-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success('تم تحميل النسخة الاحتياطية بنجاح');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'فشل تصدير النسخة الاحتياطية');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-5)' }}>
      <PageHeader
        title="التحليلات الشاملة"
        description="حلل أداء شركتك كاملاً أو فلتر بيانات منفذ / فرع محدد بدقة خلال أي فترة زمنية"
        actions={
          <Button variant="secondary" icon={<RefreshCw size={15} />} onClick={() => void loadAnalytics()} loading={loading}>
            تحديث البيانات
          </Button>
        }
      />

      {(data.pendingApprovals > 0 || data.pendingTransfers > 0) && (
        <Alert
          tone="warning"
          title={`يوجد ${data.pendingApprovals} طلبات بانتظار الاعتماد • ${data.pendingTransfers} تحويلات بنكية بانتظار المراجعة`}
          action={
            <Link to="/app/orders">
              <Button size="sm" variant="secondary">
                مراجعة الطلبات
              </Button>
            </Link>
          }
        />
      )}

      {noReportPermission && (
        <Alert tone="info" title="صلاحية التقارير غير مفعلة لحسابك">
          يمكنك استخدام شاشة الكاشير والعمليات اليومية مباشرة من القائمة الجانبية.
        </Alert>
      )}

      {/* Standardized Filter Panel (Gazala style) */}
      <Card>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 'var(--text-sm)' }}>
            <Filter size={16} />
            <span>خيارات التصفية والبحث</span>
          </div>

          <div className="grid-2" style={{ gap: 'var(--space-3)' }}>
            <div className="grid-2" style={{ gap: 'var(--space-3)' }}>
              <Field label="المنفذ / الفرع">
                <Select value={selectedBranchId} onChange={(e) => setSelectedBranchId(e.target.value)}>
                  <option value="">كل الفروع والمنافذ</option>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="فترات سريعة">
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {PRESET_RANGES.map((r) => {
                    const active = fromDate === r.from && toDate === r.to;
                    return (
                      <Button
                        key={r.label}
                        size="sm"
                        type="button"
                        variant={active ? 'primary' : 'secondary'}
                        onClick={() => {
                          setFromDate(r.from);
                          setToDate(r.to);
                        }}
                      >
                        {r.label}
                      </Button>
                    );
                  })}
                </div>
              </Field>
            </div>

            <div className="grid-2" style={{ gap: 'var(--space-3)' }}>
              <Field label="من تاريخ">
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <Calendar size={15} style={{ color: 'var(--text-3)' }} />
                  <Input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className="ltr" />
                </div>
              </Field>
              <Field label="إلى تاريخ">
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <Calendar size={15} style={{ color: 'var(--text-3)' }} />
                  <Input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className="ltr" />
                </div>
              </Field>
            </div>
          </div>
        </div>
      </Card>

      {/* Main 4 Gazala Tabs */}
      <Card>
        <Tabs
          active={activeTab}
          onChange={(v) => setActiveTab(v as typeof activeTab)}
          items={[
            { id: 'analytics', label: 'التحليلات المالية والمخزنية', icon: <BarChart2 size={15} /> },
            { id: 'security', label: 'الرقابة والتدقيق الأمني', icon: <ShieldAlert size={15} /> },
            { id: 'receiptSettings', label: 'إعدادات طباعة الفواتير', icon: <Receipt size={15} /> },
            { id: 'database', label: 'إدارة قاعدة البيانات', icon: <Database size={15} /> },
          ]}
        />
      </Card>

      {activeTab === 'analytics' && (
        <>
          {loading ? (
            <div className="grid-kpi">
              {[0, 1, 2, 3, 4].map((i) => (
                <Card key={i}>
                  <Skeleton height={88} />
                </Card>
              ))}
            </div>
          ) : (
            <>
              {/* KPIs */}
              <div className="grid-stats">
                <StatCard
                  label={isBranchView ? 'إيرادات المنفذ' : 'إجمالي الإيرادات'}
                  value={formatMoney(data.totalRevenue)}
                  icon={<TrendingUp size={18} />}
                  tone="success"
                  hint={isBranchView ? selectedBranch?.name : `${formatNumber(data.totalInvoices)} فاتورة`}
                />
                <StatCard
                  label={isBranchView ? 'مصروفات المنفذ' : 'إجمالي المصروفات'}
                  value={formatMoney(data.totalExpenses)}
                  icon={<TrendingDown size={18} />}
                  tone="danger"
                />
                <StatCard
                  label={isBranchView ? 'صافي ربح المنفذ' : 'صافي الربح'}
                  value={formatMoney(data.netProfit)}
                  icon={<Zap size={18} />}
                  tone="warning"
                  hint={`هامش الربح: ${data.profitMarginPercent.toFixed(1)}%`}
                />
                {!isBranchView ? (
                  <>
                    <StatCard
                      label="إيرادات المطاعم والكافيهات"
                      value={formatMoney(data.restaurantRevenue)}
                      icon={<Utensils size={18} />}
                      tone="info"
                    />
                    <StatCard
                      label="إيرادات التجزئة والمنافذ"
                      value={formatMoney(data.retailRevenue)}
                      icon={<Package size={18} />}
                      tone="accent"
                    />
                  </>
                ) : (
                  <StatCard
                    label="عدد الفواتير / متوسط الفاتورة"
                    value={formatNumber(data.totalInvoices)}
                    icon={<Receipt size={18} />}
                    tone="info"
                    hint={`متوسط الفاتورة: ${formatMoney(data.avgTicket)}`}
                  />
                )}
              </div>

              {/* Order Types (Global View) */}
              {!isBranchView && (
                <div className="grid-3">
                  <StatCard
                    label="طلبات داخلية (صالة)"
                    value={formatNumber(data.dineInOrders)}
                    icon={<Utensils size={18} />}
                    tone="accent"
                  />
                  <StatCard
                    label="تيك أواي (سفري)"
                    value={formatNumber(data.takeawayOrders)}
                    icon={<ShoppingBag size={18} />}
                    tone="info"
                  />
                  <StatCard
                    label="طلبات الدليفري (التوصيل)"
                    value={formatNumber(data.deliveryOrders)}
                    icon={<Zap size={18} />}
                    tone="warning"
                  />
                </div>
              )}

              {/* Daily Trend Charts */}
              {dailySeriesForChart.length > 0 && (
                <div className="grid-2">
                  <Card
                    title={isBranchView ? `تطور الإيرادات اليومية — ${selectedBranch?.name ?? ''}` : 'تطور الإيرادات اليومية للشركة'}
                    actions={<TrendingUp size={16} />}
                  >
                    <SimpleLineChart data={dailySeriesForChart} height={240} />
                  </Card>
                  <Card title="صافي الربح اليومي (آخر 14 يوم)" actions={<Zap size={16} />}>
                    <SimpleBarChart data={dailyProfitBarData} height={240} formatValue={formatMoney} />
                  </Card>
                </div>
              )}

              {/* Global Only: Branch Breakdowns */}
              {!isBranchView && data.branchBreakdown.length > 0 && (
                <>
                  <div className="grid-2">
                    <Card title="إيرادات كل منفذ / فرع" actions={<BarChart2 size={16} />}>
                      <SimpleBarChart data={branchBarData} height={250} formatValue={formatMoney} />
                    </Card>

                    <Card title="توزيع حصة كل منفذ من الإيراد" actions={<PieChart size={16} />}>
                      <DonutChart
                        data={branchBarData.filter((b) => b.value > 0)}
                        centerValue={formatMoney(data.totalRevenue)}
                        centerCaption="إجمالي الإيراد"
                        formatValue={formatMoney}
                      />
                    </Card>
                  </div>

                  <Card title="صافي ربح كل منفذ بعد المصروفات" actions={<Store size={16} />}>
                    <SimpleBarChart data={branchNetProfitData} height={220} formatValue={formatMoney} />
                  </Card>
                </>
              )}

              {/* Top Products */}
              {data.topProducts.length > 0 && (
                <Card
                  title={isBranchView ? 'أكثر المنتجات مبيعاً بالمنفذ' : 'أكثر المنتجات مبيعاً على مستوى الشركة'}
                  actions={<Award size={16} />}
                >
                  <div className="grid-2" style={{ alignItems: 'start' }}>
                    <SimpleBarChart
                      data={data.topProducts.slice(0, 8).map((p, i) => ({
                        label: p.name.length > 14 ? `${p.name.slice(0, 12)}..` : p.name,
                        value: p.revenue,
                        color: CHART_COLORS[i % CHART_COLORS.length],
                      }))}
                      height={240}
                      formatValue={formatMoney}
                    />
                    <Table
                      data={data.topProducts}
                      rowKey={(r) => r.name}
                      columns={[
                        { key: 'name', header: 'المنتج', render: (r) => <strong>{r.name}</strong> },
                        { key: 'qty', header: 'الكمية', render: (r) => <Badge tone="accent" className="num">{formatNumber(r.qty)}</Badge> },
                        { key: 'rev', header: 'الإيراد', align: 'end', render: (r) => <strong className="num">{formatMoney(r.revenue)}</strong> },
                      ]}
                    />
                  </div>
                </Card>
              )}

              {/* Payments & Expenses Donuts */}
              <div className="grid-2">
                <Card title="توزيع المتحصلات حسب طريقة الدفع" actions={<Receipt size={16} />}>
                  {data.paymentBreakdown.length === 0 ? (
                    <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-3)' }}>لا توجد مدفوعات مسجلة في هذه الفترة</div>
                  ) : (
                    <DonutChart
                      data={data.paymentBreakdown.map((p) => ({
                        label: PAYMENT_LABELS[p.method] ?? p.method,
                        value: p.amount,
                      }))}
                      centerValue={formatNumber(data.totalInvoices)}
                      centerCaption="فاتورة"
                      formatValue={formatMoney}
                    />
                  )}
                </Card>

                <Card title="المصروفات حسب الفئة" actions={<TrendingDown size={16} />}>
                  {data.expenseBreakdown.length === 0 ? (
                    <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-3)' }}>لا توجد مصروفات مسجلة في هذه الفترة</div>
                  ) : (
                    <DonutChart
                      data={data.expenseBreakdown.map((e) => ({
                        label: e.category,
                        value: e.amount,
                      }))}
                      centerValue={formatMoney(data.totalExpenses)}
                      centerCaption="مصروفات"
                      formatValue={formatMoney}
                    />
                  )}
                </Card>
              </div>

              {/* Outlet Performance Table */}
              {!isBranchView && data.branchBreakdown.length > 0 && (
                <Card title="جدول الأداء الشامل لكل المنافذ والفروع" actions={<Award size={16} />} flush>
                  <Table
                    data={data.branchBreakdown}
                    rowKey={(r) => r.branchId}
                    columns={[
                      {
                        key: 'name',
                        header: 'المنفذ',
                        render: (r) => (
                          <button
                            type="button"
                            onClick={() => setSelectedBranchId(r.branchId)}
                            style={{
                              background: 'none',
                              border: 'none',
                              padding: 0,
                              cursor: 'pointer',
                              color: 'var(--accent-text)',
                              fontWeight: 700,
                              textAlign: 'start',
                            }}
                          >
                            {r.branchName}
                          </button>
                        ),
                      },
                      {
                        key: 'kind',
                        header: 'النوع',
                        render: (r) => <Badge tone="neutral">{BRANCH_KIND_LABELS[r.branchKind] ?? r.branchKind}</Badge>,
                      },
                      { key: 'rev', header: 'الإيرادات', render: (r) => <strong className="num" style={{ color: 'var(--success-text)' }}>{formatMoney(r.revenue)}</strong> },
                      { key: 'exp', header: 'المصروفات', render: (r) => <span className="num" style={{ color: 'var(--danger-text)' }}>{formatMoney(r.expenses)}</span> },
                      {
                        key: 'net',
                        header: 'صافي الربح',
                        render: (r) => (
                          <strong className="num" style={{ color: r.netProfit >= 0 ? 'var(--success-text)' : 'var(--danger-text)' }}>
                            {formatMoney(r.netProfit)}
                          </strong>
                        ),
                      },
                      {
                        key: 'margin',
                        header: 'هامش الربح',
                        render: (r) => (
                          <div style={{ minWidth: 110 }}>
                            <ProgressBar
                              value={Math.max(0, Math.min(100, r.profitMarginPercent))}
                              max={100}
                              tone={r.netProfit >= 0 ? 'success' : 'danger'}
                              label={`${r.profitMarginPercent.toFixed(1)}%`}
                            />
                          </div>
                        ),
                      },
                      { key: 'inv', header: 'الفواتير', align: 'end', render: (r) => <Badge tone="accent" className="num">{formatNumber(r.totalInvoices)}</Badge> },
                    ]}
                  />
                </Card>
              )}
            </>
          )}
        </>
      )}

      {activeTab === 'security' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
          {verifyMsg && (
            <Alert tone={verifyMsg.intact ? 'success' : 'danger'}>
              {verifyMsg.text}
            </Alert>
          )}

          <div className="grid-stats">
            <StatCard label="الفواتير المراقبة" value={securityStats.total} icon={<ShieldAlert size={18} />} />
            <StatCard label="فواتير ملغاة" value={securityStats.deleted} tone="danger" icon={<AlertTriangle size={18} />} />
            <StatCard label="عمليات مرتجع" value={securityStats.refunded} tone="warning" icon={<FileWarning size={18} />} />
            <StatCard label="فتح الدرج بدون بيع" value={drawersCount} tone="info" icon={<DoorOpen size={18} />} />
          </div>

          <Card
            title="آخر الحركات الحساسة على الفواتير"
            actions={
              <div style={{ display: 'flex', gap: 8 }}>
                <Button size="sm" variant="secondary" icon={<ShieldCheck size={14} />} onClick={() => void verifyAuditChain()}>
                  فحص سلامة التشفير
                </Button>
                <Link to="/app/audit">
                  <Button size="sm">فتح السجل الكامل</Button>
                </Link>
              </div>
            }
            flush
          >
            <Table
              data={invRows.slice(0, 15)}
              rowKey={(r) => `${r.id}-${r.actionType}`}
              emptyTitle="لا توجد حركات حذف أو مرتجع أو خصم مرصودة"
              columns={[
                { key: 'num', header: 'رقم الفاتورة', render: (r) => <strong className="ltr">{r.number}</strong> },
                { key: 'br', header: 'المنفذ', render: (r) => r.branchName || '—' },
                {
                  key: 'type',
                  header: 'النوع',
                  render: (r) => (
                    <Badge tone={r.actionType === 'Deleted' ? 'danger' : r.actionType === 'Refunded' ? 'warning' : 'info'}>
                      {r.actionType === 'Deleted' ? 'ملغاة' : r.actionType === 'Refunded' ? 'مرتجع' : 'خصم'}
                    </Badge>
                  ),
                },
                { key: 'after', header: 'القيمة', render: (r) => <span className="num">{formatMoney(r.valueAfter)}</span> },
                { key: 'user', header: 'الكاشير', render: (r) => r.userName },
                { key: 'reason', header: 'السبب', render: (r) => r.reason || '—' },
                { key: 'dt', header: 'التاريخ', render: (r) => formatDate(r.createdUtc) },
              ]}
            />
          </Card>
        </div>
      )}

      {activeTab === 'receiptSettings' && (
        <Card
          title="إعدادات طباعة الفواتير وبون المطبخ"
          actions={
            <Link to="/app/settings">
              <Button size="sm" variant="secondary">
                فتح الإعدادات المتقدمة
              </Button>
            </Link>
          }
        >
          <form onSubmit={saveQuickReceipt} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
            <div className="grid-2">
              <Field label="اسم النشاط / العلامة التجارية أعلى الفاتورة">
                <Input value={receiptCfg.brandName} onChange={(e) => setReceiptCfg({ ...receiptCfg, brandName: e.target.value })} />
              </Field>
              <Field label="مقاس الورق الحراري">
                <Select
                  value={receiptCfg.paperWidth}
                  onChange={(e) => setReceiptCfg({ ...receiptCfg, paperWidth: e.target.value as '80mm' | '58mm' })}
                >
                  <option value="80mm">80mm (قياسي)</option>
                  <option value="58mm">58mm (صغير)</option>
                </Select>
              </Field>
              <Field label="عبارة الترويسة (Header)">
                <Input value={receiptCfg.headerMessage} onChange={(e) => setReceiptCfg({ ...receiptCfg, headerMessage: e.target.value })} />
              </Field>
              <Field label="عبارة التذييل (Footer)">
                <Input value={receiptCfg.footerLine1} onChange={(e) => setReceiptCfg({ ...receiptCfg, footerLine1: e.target.value })} />
              </Field>
            </div>
            <Switch label="إظهار رمز QR أسفل الفاتورة" checked={receiptCfg.showQr} onChange={(e) => setReceiptCfg({ ...receiptCfg, showQr: e.target.checked })} />
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <Button type="submit" icon={<Save size={15} />}>
                حفظ إعدادات الطباعة
              </Button>
            </div>
          </form>
        </Card>
      )}

      {activeTab === 'database' && (
        <Card
          title="إدارة قاعدة البيانات والنسخ الاحتياطي"
          actions={
            <Button icon={<Download size={16} />} loading={exporting} onClick={() => void downloadBackup()}>
              تصدير نسخة احتياطية JSON
            </Button>
          }
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
            <Alert tone="info">
              يمكنك تحميل نسخة احتياطية كاملة لجميع بيانات الفروع والأصناف والعملاء والموردين والكوبونات في أي وقت.
            </Alert>
            {backupCounts && (
              <div className="grid-stats">
                <StatCard label="المنافذ والفروع" value={backupCounts.branches ?? 0} icon={<Store size={18} />} />
                <StatCard label="نقاط البيع" value={backupCounts.posStations ?? 0} icon={<Printer size={18} />} tone="info" />
                <StatCard label="أصناف المنيو" value={backupCounts.menuItems ?? 0} icon={<Utensils size={18} />} tone="success" />
                <StatCard label="العملاء والمخزون" value={(backupCounts.customers ?? 0) + (backupCounts.stockItems ?? 0)} icon={<Database size={18} />} tone="warning" />
              </div>
            )}
          </div>
        </Card>
      )}
    </div>
  );
}
