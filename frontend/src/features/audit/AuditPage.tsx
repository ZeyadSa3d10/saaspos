import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  DoorOpen,
  Download,
  FileWarning,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { ApiError, api } from '@/api/client';
import { useT } from '@/i18n';
import {
  Alert,
  Badge,
  Button,
  Card,
  Input,
  PageHeader,
  Pagination,
  SearchInput,
  Select,
  SimpleBarChart,
  StatCard,
  Table,
  Tabs,
  useToast,
} from '@/ui';

interface AuditRow {
  id: string;
  seq: number;
  userName: string;
  role: string;
  action: string;
  entity: string;
  entityId: string;
  oldJson?: string;
  newJson?: string;
  reason?: string;
  createdUtc: string;
}

interface InvoiceAuditRow {
  id: string;
  number: string;
  branchId: string;
  branchName: string;
  actionType: 'Deleted' | 'Refunded' | 'Discounted';
  valueBefore: number;
  valueAfter: number;
  refundedAmount: number;
  discountAmount: number;
  reason?: string | null;
  userName: string;
  approvedBy?: string | null;
  createdUtc: string;
}

const ENTITY_CHIPS = [
  { id: '', label: 'الكل' },
  { id: 'Order', label: 'الطلبات' },
  { id: 'MenuItem', label: 'المنيو' },
  { id: 'Branch', label: 'المنافذ' },
  { id: 'PosStation', label: 'الكاشير' },
  { id: 'User', label: 'المستخدمون' },
  { id: 'Shift', label: 'الورديات' },
  { id: 'StockItem', label: 'المخزون' },
  { id: 'Coupon', label: 'الكوبونات' },
  { id: 'Supplier', label: 'الموردون' },
];

const ACTION_TYPE_BADGES: Record<string, { label: string; tone: 'danger' | 'warning' | 'info' }> = {
  Deleted: { label: 'إلغاء / حذف', tone: 'danger' },
  Refunded: { label: 'مرتجع', tone: 'warning' },
  Discounted: { label: 'خصم', tone: 'info' },
};

export function AuditPage() {
  const { t, formatDate, formatMoney } = useT();
  const toast = useToast();

  const [tab, setTab] = useState<'activity' | 'invoices' | 'security'>('activity');

  // Activity Log state
  const [items, setItems] = useState<AuditRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [actionFilter, setActionFilter] = useState('');
  const [entityFilter, setEntityFilter] = useState('');
  const [localSearch, setLocalSearch] = useState('');
  const [verifyMsg, setVerifyMsg] = useState<{ intact: boolean; text: string } | null>(null);

  // Invoice & Security Audit state
  const [branches, setBranches] = useState<Array<{ id: string; name: string }>>([]);
  const [invBranch, setInvBranch] = useState('');
  const [invAction, setInvAction] = useState<'all' | 'Deleted' | 'Refunded' | 'Discounted'>('all');
  const [invSearch, setInvSearch] = useState('');
  const [invRows, setInvRows] = useState<InvoiceAuditRow[]>([]);
  const [drawersCount, setDrawersCount] = useState(0);

  const loadActivity = async (p = page, ent = entityFilter, act = actionFilter) => {
    const qs = new URLSearchParams({ page: String(p), pageSize: '30' });
    if (act.trim()) qs.set('action', act.trim());
    if (ent) qs.set('entity', ent);
    const res = await api.get<{ total: number; items: AuditRow[] }>(`/audit?${qs}`);
    setItems(res.items);
    setTotal(res.total);
  };

  const loadInvoices = async (branchId = invBranch) => {
    const qs = branchId ? `?branchId=${encodeURIComponent(branchId)}` : '';
    const res = await api.get<{ rows: InvoiceAuditRow[]; drawersCount: number }>(`/audit/invoices${qs}`);
    setInvRows(res.rows);
    setDrawersCount(res.drawersCount);
  };

  useEffect(() => {
    void api.get<Array<{ id: string; name: string }>>('/branches').then(setBranches).catch(() => {});
  }, []);

  useEffect(() => {
    void loadActivity(page, entityFilter, actionFilter);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, entityFilter]);

  useEffect(() => {
    void loadInvoices(invBranch);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [invBranch]);

  const verifyChain = async () => {
    try {
      const res = await api.post<{ intact: boolean; checkedCount: number; brokenAtSeq?: number }>('/audit/verify');
      setVerifyMsg({
        intact: res.intact,
        text: res.intact
          ? `سلسلة التدقيق سليمة 100% — تم فحص ${res.checkedCount} سجل بنجاح دون أي تلاعب.`
          : `تحذير أمني: تم اكتشاف كسر في سلسلة التدقيق عند التسلسل #${res.brokenAtSeq ?? 0}!`,
      });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'تعذر التحقق من السلسلة');
    }
  };

  const visibleActivity = useMemo(() => {
    const q = localSearch.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (r) =>
        r.userName.toLowerCase().includes(q) ||
        r.action.toLowerCase().includes(q) ||
        r.entity.toLowerCase().includes(q) ||
        (r.reason ?? '').toLowerCase().includes(q) ||
        (r.newJson ?? '').toLowerCase().includes(q),
    );
  }, [items, localSearch]);

  const filteredInvoices = useMemo(() => {
    const q = invSearch.trim().toLowerCase();
    return invRows.filter((r) => {
      if (invAction !== 'all' && r.actionType !== invAction) return false;
      if (!q) return true;
      return (
        r.number.toLowerCase().includes(q) ||
        r.userName.toLowerCase().includes(q) ||
        r.branchName.toLowerCase().includes(q) ||
        (r.reason ?? '').toLowerCase().includes(q)
      );
    });
  }, [invRows, invAction, invSearch]);

  const securitySummary = useMemo(() => {
    const deleted = invRows.filter((r) => r.actionType === 'Deleted').length;
    const refunded = invRows.filter((r) => r.actionType === 'Refunded').length;
    const discounted = invRows.filter((r) => r.actionType === 'Discounted').length;
    const byCashier = new Map<string, number>();
    invRows.forEach((r) => {
      byCashier.set(r.userName, (byCashier.get(r.userName) ?? 0) + 1);
    });
    const chartData = Array.from(byCashier.entries())
      .map(([label, value]) => ({ label, value }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 8);
    return { total: invRows.length, deleted, refunded, discounted, chartData };
  }, [invRows]);

  const exportActivityCsv = () => {
    const headers = ['#', 'المستخدم', 'الدور', 'الإجراء', 'الكيان', 'المعرّف', 'السبب', 'التفاصيل', 'التاريخ'];
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = visibleActivity.map((r) =>
      [r.seq, r.userName, r.role, r.action, r.entity, r.entityId, r.reason ?? '', r.newJson ?? '', r.createdUtc]
        .map(esc)
        .join(','),
    );
    const csv = `\uFEFF${headers.map(esc).join(',')}\n${rows.join('\n')}`;
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `audit-log-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-5)' }}>
      <PageHeader
        title="سجل النشاط والرقابة الأمنية"
        description="متابعة كافة الحركات وسلسلة التشفير المضادة للتلاعب ورقابة الفواتير الملغاة والمرتجعة والخصومات"
        actions={
          <div style={{ display: 'flex', gap: 8 }}>
            <Button variant="secondary" icon={<RefreshCw size={15} />} onClick={() => { void loadActivity(); void loadInvoices(); }}>
              تحديث
            </Button>
            <Button icon={<ShieldCheck size={16} />} onClick={() => void verifyChain()}>
              فحص سلامة السلسلة
            </Button>
          </div>
        }
      />

      {verifyMsg && (
        <Alert tone={verifyMsg.intact ? 'success' : 'danger'} title={verifyMsg.intact ? 'تحقق التشفير' : 'تنبيه أمني'}>
          {verifyMsg.text}
        </Alert>
      )}

      <Card>
        <Tabs
          active={tab}
          onChange={(v) => setTab(v as typeof tab)}
          items={[
            { id: 'activity', label: 'سجل النشاط العام', icon: <Activity size={15} />, badge: total },
            { id: 'invoices', label: 'رقابة الفواتير والحذف', icon: <FileWarning size={15} />, badge: invRows.length },
            { id: 'security', label: 'التدقيق الأمني للكاشيرات', icon: <ShieldAlert size={15} /> },
          ]}
        />
      </Card>

      {tab === 'activity' && (
        <>
          <Card>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2)', alignItems: 'center' }}>
                <div style={{ flex: 1, minWidth: 200 }}>
                  <SearchInput
                    value={localSearch}
                    onChange={setLocalSearch}
                    placeholder="بحث سريع داخل السجلات الظاهرة (مستخدم، سبب، تفاصيل)..."
                  />
                </div>
                <div style={{ minWidth: 200 }}>
                  <Input
                    value={actionFilter}
                    onChange={(e) => setActionFilter(e.target.value)}
                    placeholder="فلتر الإجراء الدقيق (Refund, Create...)"
                    className="ltr"
                  />
                </div>
                <Button
                  variant="secondary"
                  onClick={() => {
                    setPage(1);
                    void loadActivity(1, entityFilter, actionFilter);
                  }}
                >
                  تطبيق الفلتر
                </Button>
                <Button variant="secondary" icon={<Download size={15} />} onClick={exportActivityCsv} disabled={visibleActivity.length === 0}>
                  تصدير CSV
                </Button>
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {ENTITY_CHIPS.map((c) => (
                  <Button
                    key={c.id || 'all'}
                    size="sm"
                    variant={entityFilter === c.id ? 'primary' : 'secondary'}
                    onClick={() => {
                      setPage(1);
                      setEntityFilter(c.id);
                    }}
                  >
                    {c.label}
                  </Button>
                ))}
              </div>
            </div>
          </Card>

          <Card flush>
            <Table
              data={visibleActivity}
              rowKey={(r) => r.id}
              emptyTitle="لا توجد سجلات نشاط مطابقة"
              columns={[
                { key: 'seq', header: '#', render: (r) => <span className="num">{r.seq}</span> },
                {
                  key: 'user',
                  header: 'المستخدم',
                  render: (r) => (
                    <div>
                      <strong>{r.userName}</strong>
                      <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-3)' }}>{r.role}</div>
                    </div>
                  ),
                },
                { key: 'act', header: 'الإجراء', render: (r) => <Badge tone="accent">{r.action}</Badge> },
                {
                  key: 'ent',
                  header: 'الكيان',
                  render: (r) => (
                    <span className="ltr" style={{ fontSize: 'var(--text-xs)' }}>
                      {r.entity} • {r.entityId.slice(0, 8)}
                    </span>
                  ),
                },
                {
                  key: 'diff',
                  header: 'التغييرات',
                  render: (r) => (
                    <span className="ltr" style={{ fontSize: 11, color: 'var(--text-2)' }}>
                      {r.newJson?.slice(0, 80) ?? '—'}
                    </span>
                  ),
                },
                { key: 'reason', header: t('common.reason'), render: (r) => r.reason ?? '—' },
                { key: 'date', header: t('common.date'), render: (r) => formatDate(r.createdUtc) },
              ]}
            />
            <Pagination page={page} pageSize={30} total={total} onChange={setPage} />
          </Card>
        </>
      )}

      {tab === 'invoices' && (
        <>
          <Card>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-3)', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {[
                  { id: 'all', label: 'الكل' },
                  { id: 'Deleted', label: 'ملغاة / محذوفة' },
                  { id: 'Refunded', label: 'مرتجعات' },
                  { id: 'Discounted', label: 'خصومات' },
                ].map((f) => (
                  <Button
                    key={f.id}
                    size="sm"
                    variant={invAction === f.id ? 'primary' : 'secondary'}
                    onClick={() => setInvAction(f.id as typeof invAction)}
                  >
                    {f.label}
                  </Button>
                ))}
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                <div style={{ minWidth: 190 }}>
                  <Select value={invBranch} onChange={(e) => setInvBranch(e.target.value)}>
                    <option value="">كل المنافذ والفروع</option>
                    {branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </Select>
                </div>
                <div style={{ minWidth: 210 }}>
                  <SearchInput
                    value={invSearch}
                    onChange={setInvSearch}
                    placeholder="رقم الفاتورة أو الكاشير أو السبب..."
                  />
                </div>
              </div>
            </div>
          </Card>

          <Card flush>
            <Table
              data={filteredInvoices}
              rowKey={(r) => `${r.id}-${r.actionType}`}
              emptyTitle="لا توجد فواتير ملغاة أو مرتجعة أو عليها خصومات"
              columns={[
                { key: 'num', header: 'رقم الفاتورة', render: (r) => <strong className="ltr">{r.number}</strong> },
                { key: 'br', header: 'المنفذ', render: (r) => r.branchName || '—' },
                {
                  key: 'type',
                  header: 'نوع الحركة',
                  render: (r) => {
                    const meta = ACTION_TYPE_BADGES[r.actionType] ?? { label: r.actionType, tone: 'neutral' as const };
                    return <Badge tone={meta.tone}>{meta.label}</Badge>;
                  },
                },
                { key: 'before', header: 'القيمة قبل', render: (r) => <span className="num">{formatMoney(r.valueBefore)}</span> },
                { key: 'after', header: 'القيمة بعد', render: (r) => <strong className="num">{formatMoney(r.valueAfter)}</strong> },
                { key: 'reason', header: 'السبب / الملاحظة', render: (r) => r.reason || '—' },
                {
                  key: 'user',
                  header: 'الكاشير / المعتمد',
                  render: (r) => (
                    <div>
                      <div>{r.userName}</div>
                      {r.approvedBy && <small style={{ color: 'var(--text-3)' }}>اعتماد: {r.approvedBy}</small>}
                    </div>
                  ),
                },
                { key: 'dt', header: 'التاريخ', render: (r) => formatDate(r.createdUtc) },
              ]}
            />
          </Card>
        </>
      )}

      {tab === 'security' && (
        <>
          <div className="grid-stats">
            <StatCard label="إجمالي الفواتير المراقبة" value={securitySummary.total} icon={<ShieldAlert size={18} />} />
            <StatCard label="فواتير ملغاة / محذوفة" value={securitySummary.deleted} tone="danger" icon={<AlertTriangle size={18} />} />
            <StatCard label="عمليات المرتجع" value={securitySummary.refunded} tone="warning" icon={<FileWarning size={18} />} />
            <StatCard label="فتح الدرج بدون بيع" value={drawersCount} tone="info" icon={<DoorOpen size={18} />} />
          </div>

          <div className="grid-2">
            <Card title="الحركات الحساسة حسب الكاشير">
              {securitySummary.chartData.length === 0 ? (
                <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-3)' }}>
                  لا توجد حركات إلغاء أو مرتجع أو خصم مسجلة حتى الآن.
                </div>
              ) : (
                <SimpleBarChart data={securitySummary.chartData} height={240} />
              )}
            </Card>

            <Card title="سلامة سجل التدقيق المشفّر (Hash Chain)">
              <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
                <p style={{ fontSize: 'var(--text-sm)', color: 'var(--text-2)', margin: 0 }}>
                  يرتبط كل سجل في قاعدة البيانات بتوقيع تشفير تسلسلي يضمن عدم تعديل أو حذف أي حركة بأثر رجعي.
                </p>
                <div style={{ display: 'flex', justifyContent: 'space-between', padding: '10px 12px', background: 'var(--bg-subtle)', borderRadius: 8 }}>
                  <span>إجمالي سجلات التدقيق المسجلة:</span>
                  <strong className="num">{total}</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', padding: '10px 12px', background: 'var(--bg-subtle)', borderRadius: 8 }}>
                  <span>إجمالي الخصومات المرصودة:</span>
                  <strong className="num">{securitySummary.discounted}</strong>
                </div>
                <Button icon={<ShieldCheck size={16} />} onClick={() => void verifyChain()}>
                  تشغيل فحص السلامة الآن
                </Button>
              </div>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
