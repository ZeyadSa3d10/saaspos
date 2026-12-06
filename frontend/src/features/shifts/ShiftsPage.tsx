import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  Banknote,
  Calculator,
  CheckCircle2,
  Clock,
  CreditCard,
  DoorOpen,
  Download,
  FileText,
  Lock,
  Play,
  Plus,
  Printer,
  Receipt,
  RefreshCw,
  ShieldAlert,
  Store,
  Trash2,
  Wallet,
} from 'lucide-react';
import { ApiError, api } from '@/api/client';
import { useAuth } from '@/auth/AuthContext';
import { useT } from '@/i18n';
import {
  Alert,
  Badge,
  Button,
  Card,
  Field,
  Input,
  Modal,
  PageHeader,
  SearchInput,
  Select,
  StatCard,
  Table,
  Tabs,
  useToast,
} from '@/ui';

interface ShiftRow {
  id: string;
  branchId: string;
  branchName?: string;
  posStationId?: string | null;
  stationName?: string | null;
  userName?: string;
  closedByName?: string | null;
  status: string;
  openedUtc: string;
  closedUtc?: string | null;
  isForceClosed?: boolean;
  isReconciled?: boolean;
  openingCash: number;
  expectedCash?: number | null;
  countedCash?: number | null;
  variance?: number | null;
  expensesTotal?: number;
  cashIn?: number;
  card?: number;
  vodafoneCash?: number;
  instaPay?: number;
  cashRefunds?: number;
  totalSales?: number;
  ordersCount?: number;
  notes?: string | null;
}

interface ShiftExpenseRow {
  id: string;
  amount: number;
  category: string;
  description: string;
  createdUtc: string;
}

interface ShiftOrderRow {
  id: string;
  number: string;
  type: string;
  tableId?: string | null;
  total: number;
  paidAmount: number;
  createdUtc: string;
  methods: string[];
}

interface ShiftSummary {
  cashIn: number;
  card: number;
  vodafoneCash: number;
  instaPay: number;
  cashRefunds: number;
  expensesTotal: number;
  expectedCash: number;
  totalSales?: number;
  ordersCount?: number;
  drawerOpensCount?: number;
}

interface CurrentShiftData {
  shift: ShiftRow | null;
  summary?: ShiftSummary;
  expenses?: ShiftExpenseRow[];
  orders?: ShiftOrderRow[];
  openTablesCount?: number;
  userBranchIds?: string[];
}

interface StationOption {
  id: string;
  branchId: string;
  name: string;
  code: string;
  isActive: boolean;
  activeShiftId?: string | null;
}

const DENOMINATIONS = [200, 100, 50, 20, 10, 5, 1] as const;

const PAYMENT_AR: Record<string, string> = {
  Cash: 'كاش',
  Card: 'بطاقة',
  VodafoneCash: 'فودافون كاش',
  InstaPay: 'إنستا باي',
};

const ORDER_TYPE_AR: Record<string, string> = {
  DineIn: 'صالة',
  Takeaway: 'تيك أواي',
  Delivery: 'ديليفري',
};

export function ShiftsPage() {
  const { t, formatMoney, formatDate } = useT();
  const { hasPermission } = useAuth();
  const toast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();

  const [cur, setCur] = useState<CurrentShiftData>({ shift: null });
  const [history, setHistory] = useState<ShiftRow[]>([]);
  const [branches, setBranches] = useState<Array<{ id: string; name: string }>>([]);
  const [stations, setStations] = useState<StationOption[]>([]);

  const [openModal, setOpenModal] = useState(false);
  const [branchId, setBranchId] = useState('');
  const [posStationId, setPosStationId] = useState('');
  const [openingCash, setOpeningCash] = useState('1000');

  const [closeModal, setCloseModal] = useState(false);
  const [countedCash, setCountedCash] = useState('');
  const [closeNotes, setCloseNotes] = useState('');
  const [showDenom, setShowDenom] = useState(false);
  const [denomCounts, setDenomCounts] = useState<Record<number, string>>({});
  const [coinsAmount, setCoinsAmount] = useState('');

  const [expModal, setExpModal] = useState(false);
  const [expAmount, setExpAmount] = useState('');
  const [expCategory, setExpCategory] = useState('مستلزمات تشغيل');
  const [expDesc, setExpDesc] = useState('');

  const [drawerModal, setDrawerModal] = useState(false);
  const [drawerReason, setDrawerReason] = useState('');
  const [drawerPin, setDrawerPin] = useState('');

  const [zReport, setZReport] = useState<{
    shift: ShiftRow;
    summary: ShiftSummary;
    expenses: ShiftExpenseRow[];
    orders?: ShiftOrderRow[];
  } | null>(null);
  const [adminAction, setAdminAction] = useState<{ shift: ShiftRow; mode: 'forceClose' | 'reconcile' } | null>(null);
  const [adminCash, setAdminCash] = useState('');
  const [adminNotes, setAdminNotes] = useState('');

  const [shiftFilter, setShiftFilter] = useState<'all' | 'open' | 'unreconciled'>('all');
  const [historyBranchId, setHistoryBranchId] = useState('');
  const [search, setSearch] = useState('');

  const load = useCallback(async () => {
    const [c, h, b, st] = await Promise.all([
      api.get<CurrentShiftData>('/shifts/current'),
      api.get<ShiftRow[]>('/shifts'),
      api.get<Array<{ id: string; name: string }>>('/branches'),
      api.get<StationOption[]>('/pos-stations'),
    ]);
    setCur(c);
    setHistory(h);
    setBranches(b);
    const activeStations = st.filter((x) => x.isActive);
    setStations(activeStations);
    const defaultBr = c.userBranchIds?.[0] ?? b[0]?.id ?? '';
    if (defaultBr && !branchId) setBranchId(defaultBr);
    if (c.summary) setCountedCash(String(c.summary.expectedCash));
  }, [branchId]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const syncShift = () => { void load(); };
    const onStorage = (e: StorageEvent) => {
      if (e.key === 'pos.shiftChanged') syncShift();
    };
    window.addEventListener('focus', syncShift);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener('focus', syncShift);
      window.removeEventListener('storage', onStorage);
    };
  }, [load]);

  // Support /app/shifts?close=1 shortcut from POS
  useEffect(() => {
    if (searchParams.get('close') === '1' && cur.shift) {
      setCloseModal(true);
      setSearchParams({}, { replace: true });
    }
  }, [cur.shift, searchParams, setSearchParams]);

  // Sync denomination cash counter into countedCash
  useEffect(() => {
    if (!showDenom) return;
    const notesSum = DENOMINATIONS.reduce((sum, d) => sum + d * (Number(denomCounts[d]) || 0), 0);
    const total = Math.round((notesSum + (Number(coinsAmount) || 0) + Number.EPSILON) * 100) / 100;
    setCountedCash(String(total));
  }, [coinsAmount, denomCounts, showDenom]);

  const filteredHistory = useMemo(() => {
    return history.filter((s) => {
      if (shiftFilter === 'open' && s.status !== 'Open') return false;
      if (shiftFilter === 'unreconciled' && !(s.status === 'Closed' && !s.isReconciled)) return false;
      if (historyBranchId && s.branchId !== historyBranchId) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        return (
          (s.userName ?? '').toLowerCase().includes(q) ||
          (s.branchName ?? '').toLowerCase().includes(q) ||
          (s.stationName ?? '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [history, historyBranchId, search, shiftFilter]);

  const branchStations = stations.filter((s) => s.branchId === branchId && !s.activeShiftId);

  const exportShiftsCsv = () => {
    const headers = [
      'الكاشير',
      'الفرع',
      'نقطة البيع',
      'بداية الوردية',
      'الإغلاق',
      'عدد الفواتير',
      'إجمالي المبيعات',
      'العهدة',
      'المصروفات',
      'المتوقع',
      'الفعلي',
      'الفرق',
      'الحالة',
    ];
    const escape = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = filteredHistory.map((s) =>
      [
        s.userName ?? 'Staff',
        s.branchName ?? '',
        s.stationName ?? '',
        s.openedUtc,
        s.closedUtc ?? '',
        s.ordersCount ?? 0,
        s.totalSales ?? 0,
        s.openingCash,
        s.expensesTotal ?? 0,
        s.expectedCash ?? '',
        s.countedCash ?? '',
        s.variance ?? '',
        s.status === 'Open' ? 'مفتوحة' : s.isReconciled ? 'مسوّاة' : 'تحتاج تسوية',
      ]
        .map(escape)
        .join(','),
    );
    const csv = `\uFEFF${headers.map(escape).join(',')}\n${rows.join('\n')}`;
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `shifts-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const openShift = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api.post('/shifts/open', {
        branchId,
        posStationId: posStationId || null,
        openingCash: Number(openingCash) || 0,
      });
      setOpenModal(false);
      try { localStorage.setItem('pos.shiftChanged', String(Date.now())); } catch { /* ignore */ }
      toast.success('تم فتح الوردية بنجاح');
      await load();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'تعذر فتح الوردية');
    }
  };

  const viewZReport = async (id: string) => {
    const rep = await api.get<{
      shift: ShiftRow;
      summary: ShiftSummary;
      expenses: ShiftExpenseRow[];
      orders?: ShiftOrderRow[];
    }>(`/shifts/${id}/report`);
    setZReport(rep);
  };

  const closeShift = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const closed = await api.post<{ id: string }>('/shifts/close', {
        countedCash: Number(countedCash),
        notes: closeNotes || null,
      });
      setCloseModal(false);
      setCloseNotes('');
      setShowDenom(false);
      setDenomCounts({});
      setCoinsAmount('');
      setCur({ shift: null });
      try { localStorage.setItem('pos.shiftChanged', String(Date.now())); } catch { /* ignore */ }
      toast.success('تم إغلاق الوردية وإصدار تقرير Z-Report');
      await load();
      if (closed?.id) {
        await viewZReport(closed.id);
      }
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'تعذر إغلاق الوردية');
    }
  };

  const addExpense = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api.post('/shifts/expenses', {
        amount: Number(expAmount),
        category: expCategory,
        description: expDesc,
      });
      setExpModal(false);
      setExpAmount('');
      setExpDesc('');
      toast.success('تم تسجيل مصروف الوردية');
      await load();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'تعذر تسجيل المصروف');
    }
  };

  const deleteExpense = async (id: string) => {
    await api.del(`/shifts/expenses/${id}`);
    toast.info('تم حذف المصروف');
    await load();
  };

  const submitDrawerOpen = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api.post('/shifts/drawer-open', { reason: drawerReason, supervisorPin: drawerPin || null });
      toast.info('تم فتح الدرج وتسجيل العملية في سجل الرقابة');
      setDrawerModal(false);
      setDrawerReason('');
      setDrawerPin('');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'مطلوب صلاحية أو PIN المشرف');
    }
  };

  const submitAdminAction = async (e: FormEvent) => {
    e.preventDefault();
    if (!adminAction) return;
    try {
      if (adminAction.mode === 'forceClose') {
        await api.post(`/shifts/${adminAction.shift.id}/force-close`, {
          countedCash: adminCash.trim() === '' ? null : Number(adminCash),
          notes: adminNotes || null,
        });
      } else {
        await api.post(`/shifts/${adminAction.shift.id}/reconcile`, {
          countedCash: Number(adminCash),
          notes: adminNotes || null,
        });
      }
      toast.success(t('common.save'));
      const targetId = adminAction.shift.id;
      setAdminAction(null);
      setAdminCash('');
      setAdminNotes('');
      await load();
      await viewZReport(targetId);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'تعذر تنفيذ العملية');
    }
  };

  const previewVariance =
    cur.summary && countedCash !== '' ? Math.round(((Number(countedCash) || 0) - cur.summary.expectedCash + Number.EPSILON) * 100) / 100 : null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-5)' }}>
      <PageHeader
        title={t('nav.shifts')}
        description="نظام الورديات والخزينة على طريقة غزالة: عهدة الدرج، المبيعات والفواتير، المصروفات، جرد الفئات، وتقارير Z-Report"
        actions={
          <>
            <Button variant="ghost" icon={<RefreshCw size={16} />} onClick={() => void load()}>
              تحديث
            </Button>
            <Button variant="secondary" icon={<DoorOpen size={16} />} onClick={() => setDrawerModal(true)}>
              فتح الدرج (بدون بيع)
            </Button>
            {cur.shift ? (
              <>
                <Button variant="secondary" icon={<FileText size={16} />} onClick={() => void viewZReport(cur.shift!.id)}>
                  معاينة X-Report
                </Button>
                <Button variant="secondary" icon={<Plus size={16} />} onClick={() => setExpModal(true)}>
                  + مصروف وردية
                </Button>
                <Button variant="danger" icon={<Lock size={16} />} onClick={() => setCloseModal(true)}>
                  إغلاق الوردية (Z-Report)
                </Button>
              </>
            ) : (
              <Button icon={<Play size={16} />} onClick={() => setOpenModal(true)}>
                فتح وردية جديدة
              </Button>
            )}
          </>
        }
      />

      {cur.shift && cur.summary && (
        <>
          {/* Active Shift Gazala Status Banner */}
          <Card>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <Badge tone="success" dot>وردية نشطة الآن</Badge>
                {cur.shift.branchName && (
                  <Badge tone="accent">
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      <Store size={12} /> {cur.shift.branchName}
                    </span>
                  </Badge>
                )}
                {cur.shift.stationName && <Badge tone="info">{cur.shift.stationName}</Badge>}
                <span style={{ fontSize: 'var(--text-xs)', color: 'var(--text-2)' }}>
                  الكاشير: <strong>{cur.shift.userName ?? 'Staff'}</strong> • بدأت: <strong>{formatDate(cur.shift.openedUtc)}</strong>
                </span>
              </div>
              <div style={{ fontSize: 'var(--text-sm)' }}>
                العهدة الافتتاحية: <strong className="num">{formatMoney(cur.shift.openingCash)}</strong>
              </div>
            </div>
          </Card>

          {(cur.openTablesCount ?? 0) > 0 && (
            <Alert tone="warning" title={`يوجد ${cur.openTablesCount} طاولة ما زالت مفتوحة بدون تحصيل`}>
              يُفضل تحصيل حساب الطاولات المفتوحة في شاشة الكاشير قبل إغلاق الوردية لتطابق مبيعات اليوم.
            </Alert>
          )}

          {/* 6 KPI Cards */}
          <div className="grid-kpi">
            <StatCard
              label="المتوقع في الدرج الآن"
              value={formatMoney(cur.summary.expectedCash)}
              icon={<Clock size={18} />}
              tone="accent"
            />
            <StatCard
              label={`إجمالي المبيعات (${cur.summary.ordersCount ?? 0} فاتورة)`}
              value={formatMoney(cur.summary.totalSales ?? 0)}
              icon={<Receipt size={18} />}
              tone="success"
            />
            <StatCard label="مبيعات الكاش" value={formatMoney(cur.summary.cashIn)} icon={<Banknote size={18} />} tone="success" />
            <StatCard label="البطاقة (فيزا)" value={formatMoney(cur.summary.card)} icon={<CreditCard size={18} />} tone="info" />
            <StatCard
              label="فودافون كاش / إنستا باي"
              value={formatMoney(cur.summary.vodafoneCash + cur.summary.instaPay)}
              icon={<Wallet size={18} />}
              tone="info"
            />
            <StatCard
              label={cur.summary.cashRefunds > 0 ? `المصروفات (مرتجع كاش ${formatMoney(cur.summary.cashRefunds)})` : 'مصروفات الوردية'}
              value={formatMoney(cur.summary.expensesTotal)}
              tone="warning"
            />
          </div>

          {/* Active Shift Invoices + Expenses */}
          <div className="grid-2" style={{ alignItems: 'start' }}>
            <Card
              title={`فواتير الوردية الحالية (${cur.orders?.length ?? 0})`}
              actions={
                <Button size="sm" variant="secondary" icon={<Printer size={14} />} onClick={() => void viewZReport(cur.shift!.id)}>
                  تقرير الوردية
                </Button>
              }
              flush
            >
              <Table
                data={cur.orders ?? []}
                rowKey={(o) => o.id}
                emptyTitle="لم يتم تحصيل فواتير في هذه الوردية بعد"
                columns={[
                  { key: 'num', header: 'رقم الفاتورة', render: (o) => <strong className="ltr">#{o.number}</strong> },
                  { key: 'tp', header: 'النوع', render: (o) => ORDER_TYPE_AR[o.type] ?? o.type },
                  {
                    key: 'mt',
                    header: 'الدفع',
                    render: (o) => (
                      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                        {o.methods.map((m) => (
                          <Badge key={m} tone="neutral">{PAYMENT_AR[m] ?? m}</Badge>
                        ))}
                      </div>
                    ),
                  },
                  { key: 'tot', header: 'الإجمالي', render: (o) => <strong className="num">{formatMoney(o.total)}</strong> },
                  { key: 'dt', header: 'الوقت', render: (o) => formatDate(o.createdUtc) },
                ]}
              />
            </Card>

            <Card
              title={`مصروفات الوردية الحالية (${cur.expenses?.length ?? 0})`}
              actions={<Button size="sm" icon={<Plus size={14} />} onClick={() => setExpModal(true)}>إضافة مصروف</Button>}
              flush
            >
              <Table
                data={cur.expenses ?? []}
                rowKey={(e) => e.id}
                emptyTitle="لا توجد مصروفات مسجلة في الوردية"
                columns={[
                  { key: 'cat', header: 'التصنيف', render: (e) => <Badge tone="warning">{e.category}</Badge> },
                  { key: 'desc', header: 'الوصف', render: (e) => e.description },
                  { key: 'amt', header: 'المبلغ', render: (e) => <strong className="num">{formatMoney(e.amount)}</strong> },
                  { key: 'dt', header: t('common.date'), render: (e) => formatDate(e.createdUtc) },
                  {
                    key: 'act',
                    header: '',
                    render: (e) => (
                      <Button size="sm" variant="ghost" onClick={() => void deleteExpense(e.id)}>
                        <Trash2 size={14} />
                      </Button>
                    ),
                  },
                ]}
              />
            </Card>
          </div>
        </>
      )}

      {/* Shifts History */}
      <Card
        title="سجل الورديات"
        actions={
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
            <div style={{ minWidth: 180 }}>
              <SearchInput value={search} onChange={setSearch} placeholder="بحث بالكاشير أو الفرع..." />
            </div>
            {branches.length > 1 && (
              <Select value={historyBranchId} onChange={(e) => setHistoryBranchId(e.target.value)} style={{ minWidth: 140 }}>
                <option value="">كل الفروع</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>{b.name}</option>
                ))}
              </Select>
            )}
            <Tabs
              active={shiftFilter}
              onChange={(v) => setShiftFilter(v as 'all' | 'open' | 'unreconciled')}
              items={[
                { id: 'all', label: 'الكل', badge: history.length },
                { id: 'open', label: 'مفتوحة', badge: history.filter((s) => s.status === 'Open').length },
                { id: 'unreconciled', label: 'تحتاج تسوية', badge: history.filter((s) => s.status === 'Closed' && !s.isReconciled).length },
              ]}
            />
            <Button size="sm" variant="secondary" icon={<Download size={14} />} onClick={exportShiftsCsv} disabled={filteredHistory.length === 0}>
              تصدير CSV
            </Button>
          </div>
        }
        flush
      >
        <Table
          data={filteredHistory}
          rowKey={(s) => s.id}
          emptyTitle="لا توجد ورديات مسجلة"
          columns={[
            { key: 'usr', header: 'الكاشير', render: (s) => <strong>{s.userName ?? 'Staff'}</strong> },
            {
              key: 'br',
              header: 'الفرع / نقطة البيع',
              render: (s) => (
                <div>
                  <div>{s.branchName || '—'}</div>
                  {s.stationName && <small style={{ color: 'var(--text-3)' }}>{s.stationName}</small>}
                </div>
              ),
            },
            {
              key: 'open',
              header: 'الفتح / الإغلاق',
              render: (s) => (
                <div style={{ fontSize: 'var(--text-xs)' }}>
                  <div>{formatDate(s.openedUtc)}</div>
                  {s.closedUtc && <div style={{ color: 'var(--text-3)' }}>← {formatDate(s.closedUtc)}</div>}
                </div>
              ),
            },
            {
              key: 'sales',
              header: 'المبيعات',
              render: (s) => (
                <div>
                  <strong className="num">{formatMoney(s.totalSales ?? 0)}</strong>
                  <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-3)' }}>{s.ordersCount ?? 0} فاتورة</div>
                </div>
              ),
            },
            { key: 'op', header: 'العهدة', render: (s) => <span className="num">{formatMoney(s.openingCash)}</span> },
            { key: 'exp', header: 'المصروفات', render: (s) => <span className="num">{formatMoney(s.expensesTotal ?? 0)}</span> },
            { key: 'ex', header: 'المتوقع', render: (s) => <span className="num">{s.expectedCash != null ? formatMoney(s.expectedCash) : '—'}</span> },
            { key: 'cnt', header: 'الفعلي', render: (s) => <span className="num">{s.countedCash != null ? formatMoney(s.countedCash) : '—'}</span> },
            {
              key: 'var',
              header: 'العجز / الزيادة',
              render: (s) =>
                s.variance == null ? '—' : (
                  <Badge tone={s.variance === 0 ? 'success' : s.variance < 0 ? 'danger' : 'warning'}>
                    <span className="num">{formatMoney(s.variance)}</span>
                  </Badge>
                ),
            },
            {
              key: 'st',
              header: t('common.status'),
              render: (s) => (
                <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                  <Badge tone={s.status === 'Open' ? 'info' : 'neutral'} dot>
                    {s.status === 'Open' ? 'مفتوحة' : 'مغلقة'}
                  </Badge>
                  {s.isForceClosed && !s.isReconciled && <Badge tone="warning">تحتاج تسوية</Badge>}
                </div>
              ),
            },
            {
              key: 'act',
              header: t('common.actions'),
              render: (s) => (
                <div style={{ display: 'flex', gap: 4 }}>
                  <Button size="sm" variant="secondary" onClick={() => void viewZReport(s.id)} title="Z-Report">
                    <FileText size={14} />
                  </Button>
                  {hasPermission('users.manage') && s.status === 'Open' && (
                    <Button
                      size="sm"
                      variant="danger"
                      title="إغلاق إجباري"
                      onClick={() => {
                        setAdminAction({ shift: s, mode: 'forceClose' });
                        setAdminCash('');
                      }}
                    >
                      <ShieldAlert size={14} />
                    </Button>
                  )}
                  {hasPermission('users.manage') && s.status === 'Closed' && !s.isReconciled && (
                    <Button
                      size="sm"
                      variant="primary"
                      title="تسوية الوردية"
                      onClick={() => {
                        setAdminAction({ shift: s, mode: 'reconcile' });
                        setAdminCash(String(s.expectedCash ?? 0));
                      }}
                    >
                      <CheckCircle2 size={14} />
                    </Button>
                  )}
                </div>
              ),
            },
          ]}
        />
      </Card>

      {/* Open Shift Modal */}
      <Modal open={openModal} onClose={() => setOpenModal(false)} title="فتح وردية كاشير جديدة">
        <form onSubmit={openShift} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          <Field label="الفرع">
            <Select value={branchId} onChange={(e) => { setBranchId(e.target.value); setPosStationId(''); }}>
              {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </Select>
          </Field>
          <Field label={t('pos.posStation')}>
            <Select value={posStationId} onChange={(e) => setPosStationId(e.target.value)}>
              <option value="">— التلقائي / بدون تحديد جهاز —</option>
              {branchStations.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.code})</option>)}
            </Select>
          </Field>
          <Field label={t('pos.openingCash')} required>
            <Input type="number" step="0.01" value={openingCash} onChange={(e) => setOpeningCash(e.target.value)} className="ltr" required />
          </Field>
          <Button type="submit">{t('common.confirm')}</Button>
        </form>
      </Modal>

      {/* Gazala Close Shift + Cash Denomination Counter Modal */}
      <Modal open={closeModal} onClose={() => setCloseModal(false)} title="إغلاق الوردية وتسليم العهدة (Z-Report)" size="md">
        <form onSubmit={closeShift} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          {(cur.openTablesCount ?? 0) > 0 && (
            <Alert tone="warning" title={`تنبيه: ${cur.openTablesCount} طاولة ما زالت مفتوحة`}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <AlertTriangle size={14} /> يمكنك الإغلاق الآن ولكن حساب الطاولات المفتوحة سيُحسب ضمن الوردية القادمة عند تحصيله.
              </span>
            </Alert>
          )}

          {cur.summary && cur.shift && (
            <div style={{ padding: 'var(--space-3)', background: 'var(--bg-subtle)', borderRadius: 'var(--radius-md)', fontSize: 'var(--text-sm)', display: 'flex', flexDirection: 'column', gap: 4 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>العهدة الافتتاحية:</span>
                <strong className="num">{formatMoney(cur.shift.openingCash)}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--success-text)' }}>
                <span>+ مبيعات الكاش:</span>
                <strong className="num">{formatMoney(cur.summary.cashIn)}</strong>
              </div>
              {cur.summary.cashRefunds > 0 && (
                <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--danger-text)' }}>
                  <span>- مرتجعات كاش:</span>
                  <strong className="num">-{formatMoney(cur.summary.cashRefunds)}</strong>
                </div>
              )}
              <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--danger-text)' }}>
                <span>- مصروفات الوردية:</span>
                <strong className="num">-{formatMoney(cur.summary.expensesTotal)}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', paddingTop: 6, borderTop: '1px solid var(--border)', fontSize: 'var(--text-base)', fontWeight: 700 }}>
                <span>المتوقع بالدرج:</span>
                <span className="num" style={{ color: 'var(--accent-text)' }}>{formatMoney(cur.summary.expectedCash)}</span>
              </div>
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: 'var(--text-xs)', color: 'var(--text-2)' }}>أدخل الجرد الفعلي مباشرة أو استخدم عدّاد الفئات النقدية</span>
            <Button
              type="button"
              size="sm"
              variant={showDenom ? 'primary' : 'secondary'}
              icon={<Calculator size={14} />}
              onClick={() => setShowDenom((v) => !v)}
            >
              عدّاد الفئات
            </Button>
          </div>

          {showDenom && (
            <div style={{ padding: 'var(--space-3)', borderRadius: 'var(--radius-md)', border: '1px solid var(--border)', background: 'var(--bg-subtle)', display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 8 }}>
              {DENOMINATIONS.map((d) => (
                <Field key={d} label={`${d} ج.م`}>
                  <Input
                    type="number"
                    min={0}
                    placeholder="0"
                    value={denomCounts[d] ?? ''}
                    onChange={(e) => setDenomCounts((prev) => ({ ...prev, [d]: e.target.value }))}
                    className="ltr"
                  />
                </Field>
              ))}
              <Field label="فكة / كسور">
                <Input
                  type="number"
                  step="0.01"
                  min={0}
                  placeholder="0"
                  value={coinsAmount}
                  onChange={(e) => setCoinsAmount(e.target.value)}
                  className="ltr"
                />
              </Field>
            </div>
          )}

          <Field label="النقدية الفعلية بالدرج (ج.م)" required>
            <Input
              type="number"
              step="0.01"
              value={countedCash}
              onChange={(e) => {
                if (showDenom) setShowDenom(false);
                setCountedCash(e.target.value);
              }}
              className="ltr"
              required
            />
          </Field>

          {previewVariance !== null && (
            <Alert tone={previewVariance === 0 ? 'success' : previewVariance < 0 ? 'danger' : 'warning'}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700 }}>
                <span>
                  {previewVariance === 0
                    ? 'جرد الدرج متطابق تماماً'
                    : previewVariance < 0
                      ? 'عجز في الدرج'
                      : 'زيادة في الدرج'}
                </span>
                <span className="num">{previewVariance > 0 ? `+${formatMoney(previewVariance)}` : formatMoney(previewVariance)}</span>
              </div>
            </Alert>
          )}

          <Field label={t('common.notes')}>
            <Input value={closeNotes} onChange={(e) => setCloseNotes(e.target.value)} placeholder="ملاحظات تسليم الوردية (اختياري)" />
          </Field>
          <Button type="submit" variant="danger" icon={<Lock size={16} />}>
            تأكيد الإغلاق وإصدار Z-Report
          </Button>
        </form>
      </Modal>

      {/* Shift Expense Modal */}
      <Modal open={expModal} onClose={() => setExpModal(false)} title="تسجيل مصروف وردية" size="sm">
        <form onSubmit={addExpense} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          <Field label="التصنيف">
            <Select value={expCategory} onChange={(e) => setExpCategory(e.target.value)}>
              <option value="مستلزمات تشغيل">مستلزمات تشغيل</option>
              <option value="نثريات وتوصيل">نثريات وتوصيل</option>
              <option value="صيانة سريعة">صيانة سريعة</option>
              <option value="مصروفات عامة">مصروفات عامة</option>
            </Select>
          </Field>
          <Field label="المبلغ" required><Input type="number" step="0.01" value={expAmount} onChange={(e) => setExpAmount(e.target.value)} className="ltr" required /></Field>
          <Field label="الوصف" required><Input value={expDesc} onChange={(e) => setExpDesc(e.target.value)} required /></Field>
          <Button type="submit">{t('common.save')}</Button>
        </form>
      </Modal>

      {/* Open Drawer No-Sale Modal (with Supervisor PIN support for Cashier) */}
      <Modal open={drawerModal} onClose={() => setDrawerModal(false)} title="فتح الدرج بدون عملية بيع" size="sm">
        <form onSubmit={submitDrawerOpen} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          <Alert tone="info">هذا الإجراء يُسجّل تلقائياً في سجل الرقابة والمراجعة.</Alert>
          <Field label="السبب" required>
            <Input value={drawerReason} onChange={(e) => setDrawerReason(e.target.value)} placeholder="مثال: صرف فكة / تسليم عهدة" required />
          </Field>
          <Field label="رقم المشرف (PIN)">
            <Input type="password" value={drawerPin} onChange={(e) => setDrawerPin(e.target.value)} placeholder="اختياري لصاحب الصلاحية" className="ltr" />
          </Field>
          <Button type="submit" icon={<DoorOpen size={16} />}>تأكيد فتح الدرج</Button>
        </form>
      </Modal>

      {/* Admin Force Close / Reconcile */}
      <Modal open={Boolean(adminAction)} onClose={() => setAdminAction(null)} title={adminAction?.mode === 'forceClose' ? 'إغلاق إجباري للوردية' : 'تسوية الوردية'} size="sm">
        <form onSubmit={submitAdminAction} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          {adminAction && (
            <div style={{ padding: 'var(--space-3)', background: 'var(--bg-subtle)', borderRadius: 'var(--radius-md)', fontSize: 'var(--text-sm)' }}>
              <div>الكاشير: <strong>{adminAction.shift.userName ?? 'Staff'}</strong></div>
              <div>المتوقع بالدرج: <strong className="num">{formatMoney(adminAction.shift.expectedCash ?? adminAction.shift.openingCash)}</strong></div>
            </div>
          )}
          <Field label="المبلغ الفعلي (ج.م)" required={adminAction?.mode === 'reconcile'}>
            <Input type="number" step="0.01" value={adminCash} onChange={(e) => setAdminCash(e.target.value)} className="ltr" required={adminAction?.mode === 'reconcile'} />
          </Field>
          <Field label={t('common.notes')}><Input value={adminNotes} onChange={(e) => setAdminNotes(e.target.value)} /></Field>
          <Button type="submit">{t('common.confirm')}</Button>
        </form>
      </Modal>

      {/* Printable Gazala Z-Report / X-Report Modal */}
      <Modal
        open={Boolean(zReport)}
        onClose={() => setZReport(null)}
        title={zReport?.shift.status === 'Open' ? 'تقرير وردية مباشر (X-Report)' : 'تقرير إغلاق الوردية (Z-Report)'}
        size="md"
        footer={
          <>
            <Button variant="secondary" icon={<Printer size={16} />} onClick={() => window.print()}>{t('common.print')}</Button>
            <Button onClick={() => setZReport(null)}>{t('common.close')}</Button>
          </>
        }
      >
        {zReport && (
          <div className="printable-receipt" style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: 'var(--text-sm)' }}>
            <div style={{ textAlign: 'center', paddingBottom: 8, borderBottom: '1px dashed var(--border)' }}>
              <div style={{ fontWeight: 800, fontSize: 'var(--text-base)' }}>
                {zReport.shift.status === 'Open' ? 'تقرير وردية جارية (X-Report)' : 'تقرير إغلاق الوردية (Z-Report)'}
              </div>
              <div><strong>{zReport.shift.branchName || '—'}</strong>{zReport.shift.stationName ? ` • ${zReport.shift.stationName}` : ''}</div>
              <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-2)', marginTop: 4 }}>
                الكاشير: <strong>{zReport.shift.userName ?? 'Staff'}</strong>
              </div>
              <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-3)', marginTop: 2 }}>
                الفتح: {formatDate(zReport.shift.openedUtc)}
                {zReport.shift.closedUtc && <> • الإغلاق: {formatDate(zReport.shift.closedUtc)}</>}
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>عدد الفواتير المحصّلة:</span>
              <strong className="num">{zReport.summary.ordersCount ?? 0}</strong>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700 }}>
              <span>إجمالي المبيعات (كل الطرق):</span>
              <strong className="num">{formatMoney(zReport.summary.totalSales ?? 0)}</strong>
            </div>
            <hr />
            <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>مبيعات كاش:</span><strong className="num">{formatMoney(zReport.summary.cashIn)}</strong></div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>مبيعات بطاقة (فيزا):</span><strong className="num">{formatMoney(zReport.summary.card)}</strong></div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>فودافون كاش:</span><strong className="num">{formatMoney(zReport.summary.vodafoneCash)}</strong></div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>إنستا باي:</span><strong className="num">{formatMoney(zReport.summary.instaPay)}</strong></div>
            <hr />
            <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>العهدة الافتتاحية:</span><strong className="num">{formatMoney(zReport.shift.openingCash)}</strong></div>
            <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--danger-text)' }}><span>مرتجعات نقدية:</span><strong className="num">-{formatMoney(zReport.summary.cashRefunds)}</strong></div>
            <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--danger-text)' }}><span>مصروفات الوردية:</span><strong className="num">-{formatMoney(zReport.summary.expensesTotal)}</strong></div>
            {(zReport.summary.drawerOpensCount ?? 0) > 0 && (
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 'var(--text-xs)', color: 'var(--text-3)' }}>
                <span>مرات فتح الدرج بدون بيع:</span>
                <strong className="num">{zReport.summary.drawerOpensCount}</strong>
              </div>
            )}
            <hr />
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 'var(--text-base)', fontWeight: 800 }}>
              <span>المتوقع بالدرج:</span>
              <span className="num">{formatMoney(zReport.summary.expectedCash)}</span>
            </div>
            {zReport.shift.countedCash != null && (
              <>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>الجرد الفعلي بالدرج:</span>
                  <strong className="num">{formatMoney(zReport.shift.countedCash)}</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700, color: (zReport.shift.variance ?? 0) === 0 ? 'var(--success-text)' : (zReport.shift.variance ?? 0) < 0 ? 'var(--danger-text)' : 'var(--warning-text)' }}>
                  <span>العجز / الزيادة:</span>
                  <span className="num">{formatMoney(zReport.shift.variance ?? 0)}</span>
                </div>
              </>
            )}
            {zReport.shift.notes && (
              <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-2)', paddingTop: 4 }}>
                ملاحظات: {zReport.shift.notes}
              </div>
            )}
            {zReport.expenses.length > 0 && (
              <>
                <hr />
                <strong>تفاصيل المصروفات:</strong>
                {zReport.expenses.map((ex) => (
                  <div key={ex.id} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 'var(--text-xs)' }}>
                    <span>{ex.category}: {ex.description}</span>
                    <span className="num">{formatMoney(ex.amount)}</span>
                  </div>
                ))}
              </>
            )}
            {zReport.orders && zReport.orders.length > 0 && (
              <>
                <hr />
                <strong>ملخص فواتير الوردية ({zReport.orders.length}):</strong>
                <div style={{ maxHeight: 160, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 4 }}>
                  {zReport.orders.map((ord) => (
                    <div key={ord.id} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 'var(--text-xs)' }}>
                      <span className="ltr">#{ord.number}</span>
                      <span>{ord.methods.map((m) => PAYMENT_AR[m] ?? m).join(' + ')}</span>
                      <span className="num">{formatMoney(ord.total)}</span>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
