import { useEffect, useState } from 'react';
import {
  Check,
  Download,
  Eye,
  Filter,
  Printer,
  Receipt,
  RefreshCw,
  RotateCcw,
  Store,
  TrendingUp,
  X,
} from 'lucide-react';
import { ApiError, api } from '@/api/client';
import { useT } from '@/i18n';
import {
  Badge,
  Button,
  Card,
  Checkbox,
  ConfirmDialog,
  Drawer,
  Field,
  Input,
  Modal,
  PageHeader,
  Pagination,
  SearchInput,
  Select,
  StatCard,
  StatusPill,
  Table,
  Tabs,
  useToast,
} from '@/ui';

interface OrderPayment {
  id: string;
  method: string;
  amount: number;
  reference?: string;
  status: string;
}

interface OrderLine {
  id: string;
  name: string;
  quantity: number;
  unitPrice: number;
  value: number;
  refundedQuantity: number;
}

interface OrderRow {
  id: string;
  branchId?: string;
  branchName?: string;
  number: string;
  source: string;
  type: string;
  status: string;
  paymentStatus: string;
  customerName?: string;
  phone?: string;
  subtotal: number;
  discount: number;
  service: number;
  tax: number;
  deliveryFee: number;
  total: number;
  paidAmount: number;
  refundedAmount: number;
  createdUtc: string;
  lines: OrderLine[];
  payments: OrderPayment[];
}

interface OrderSummary {
  count: number;
  totalRevenue: number;
  refundedTotal: number;
  avgTicket: number;
}

const ORDER_TYPE_LABELS: Record<string, string> = {
  DineIn: 'صالة',
  Takeaway: 'تيك أواي',
  Delivery: 'ديليفري',
};

const PAYMENT_LABELS: Record<string, string> = {
  Cash: 'نقدي',
  Card: 'بطاقة',
  VodafoneCash: 'فودافون كاش',
  InstaPay: 'إنستا باي',
};

export function OrdersPage() {
  const { t, formatMoney, formatDate, formatNumber, statusLabel } = useT();
  const toast = useToast();

  const [tab, setTab] = useState('all');
  const [q, setQ] = useState('');
  const [branchId, setBranchId] = useState('');
  const [orderType, setOrderType] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  const [branches, setBranches] = useState<Array<{ id: string; name: string }>>([]);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [summary, setSummary] = useState<OrderSummary>({ count: 0, totalRevenue: 0, refundedTotal: 0, avgTicket: 0 });
  const [rows, setRows] = useState<OrderRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<OrderRow | null>(null);

  const [voidTarget, setVoidTarget] = useState<OrderRow | null>(null);
  const [refundTarget, setRefundTarget] = useState<OrderRow | null>(null);
  const [refundLines, setRefundLines] = useState<Record<string, boolean>>({});
  const [refundReason, setRefundReason] = useState('');
  const [supervisorPin, setSupervisorPin] = useState('');

  useEffect(() => {
    void api.get<Array<{ id: string; name: string }>>('/branches').then(setBranches).catch(() => {});
  }, []);

  const load = async (p = page) => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ page: String(p), pageSize: '25', onlineOnly: 'true' });
      if (tab === 'approvals') qs.set('status', 'PendingApproval');
      if (tab === 'transfers') qs.set('paymentStatus', 'AwaitingVerification');
      if (q.trim()) qs.set('q', q.trim());
      if (branchId) qs.set('branchId', branchId);
      if (orderType) qs.set('type', orderType);
      if (paymentMethod) qs.set('paymentMethod', paymentMethod);
      if (fromDate) qs.set('from', new Date(`${fromDate}T00:00:00`).toISOString());
      if (toDate) qs.set('to', new Date(`${toDate}T23:59:59`).toISOString());

      const res = await api.get<{ total: number; summary?: OrderSummary; items: OrderRow[] }>(`/orders?${qs}`);
      setRows(res.items);
      setTotal(res.total);
      if (res.summary) setSummary(res.summary);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load(page);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, page, branchId, orderType, paymentMethod, fromDate, toDate]);

  const resetFilters = () => {
    setQ('');
    setBranchId('');
    setOrderType('');
    setPaymentMethod('');
    setFromDate('');
    setToDate('');
    setPage(1);
  };

  const act = async (fn: () => Promise<void>) => {
    try {
      await fn();
      void load(page);
      if (selected) setSelected(await api.get<OrderRow>(`/orders/${selected.id}`));
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'فشل تنفيذ الإجراء');
    }
  };

  const openRefund = (o: OrderRow) => {
    const map: Record<string, boolean> = {};
    for (const l of o.lines) {
      if (l.quantity - l.refundedQuantity > 0) map[l.id] = true;
    }
    setRefundLines(map);
    setRefundReason('');
    setSupervisorPin('');
    setRefundTarget(o);
  };

  const submitRefund = async () => {
    if (!refundTarget) return;
    const lines = refundTarget.lines
      .filter((l) => refundLines[l.id] && l.quantity - l.refundedQuantity > 0)
      .map((l) => ({ orderLineId: l.id, quantity: l.quantity - l.refundedQuantity }));
    await act(async () => {
      await api.post(`/orders/${refundTarget.id}/refund`, {
        lines,
        reason: refundReason,
        method: 'Cash',
        supervisorPin: supervisorPin || null,
      });
      toast.success('تم إصدار المرتجع بنجاح');
      setRefundTarget(null);
    });
  };

  const exportCsv = () => {
    const headers = ['رقم الفاتورة', 'المنفذ', 'النوع', 'الحالة', 'حالة الدفع', 'الإجمالي', 'المرتجع', 'التاريخ'];
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const body = rows.map((r) =>
      [
        r.number,
        r.branchName ?? '',
        ORDER_TYPE_LABELS[r.type] ?? r.type,
        statusLabel(r.status),
        statusLabel(r.paymentStatus),
        r.total,
        r.refundedAmount,
        r.createdUtc,
      ]
        .map(esc)
        .join(','),
    );
    const csv = `\uFEFF${headers.map(esc).join(',')}\n${body.join('\n')}`;
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `invoices-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-5)' }}>
      <PageHeader
        title="طلبات المتجر الإلكتروني والـ QR"
        description="عرض واعتماد طلبات المتجر الإلكتروني والـ QR ومراجعة التحويلات البنكية فقط (طلبات الكاشير تُرسل مباشرة إلى شاشة المطبخ)"
        actions={
          <div style={{ display: 'flex', gap: 8 }}>
            <Button variant="secondary" icon={<Download size={15} />} onClick={exportCsv} disabled={rows.length === 0}>
              تصدير CSV
            </Button>
            <Button variant="secondary" icon={<RefreshCw size={15} />} onClick={() => void load(page)}>
              تحديث
            </Button>
          </div>
        }
      />

      <div className="grid-stats">
        <StatCard label="إجمالي الفواتير" value={formatNumber(summary.count)} icon={<Receipt size={18} />} />
        <StatCard label="صافي المبيعات" value={formatMoney(summary.totalRevenue)} tone="success" icon={<TrendingUp size={18} />} />
        <StatCard label="متوسط الفاتورة" value={formatMoney(summary.avgTicket)} tone="info" icon={<Store size={18} />} />
        <StatCard label="إجمالي المرتجعات" value={formatMoney(summary.refundedTotal)} tone="danger" icon={<RotateCcw size={18} />} />
      </div>

      <Card>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          <Tabs
            active={tab}
            onChange={(v) => {
              setTab(v);
              setPage(1);
            }}
            items={[
              { id: 'all', label: 'كل طلبات المتجر و QR' },
              { id: 'approvals', label: t('orders.pendingApprovals') },
              { id: 'transfers', label: t('orders.pendingTransfers') },
            ]}
          />

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 'var(--text-xs)', fontWeight: 700, color: 'var(--text-3)' }}>
            <Filter size={14} />
            <span>فلاتر الفواتير</span>
          </div>

          <div className="grid-3" style={{ gap: 'var(--space-3)' }}>
            <SearchInput value={q} onChange={setQ} placeholder="رقم الفاتورة أو اسم العميل أو الموبايل..." />
            <Select value={branchId} onChange={(e) => { setBranchId(e.target.value); setPage(1); }}>
              <option value="">كل المنافذ والفروع</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>{b.name}</option>
              ))}
            </Select>
            <Select value={orderType} onChange={(e) => { setOrderType(e.target.value); setPage(1); }}>
              <option value="">كل أنواع الطلبات</option>
              <option value="DineIn">صالة (DineIn)</option>
              <option value="Takeaway">تيك أواي (Takeaway)</option>
              <option value="Delivery">ديليفري (Delivery)</option>
            </Select>
            <Select value={paymentMethod} onChange={(e) => { setPaymentMethod(e.target.value); setPage(1); }}>
              <option value="">كل طرق الدفع</option>
              <option value="Cash">نقدي (كاش)</option>
              <option value="Card">بطاقة بنكية</option>
              <option value="VodafoneCash">فودافون كاش</option>
              <option value="InstaPay">إنستا باي</option>
            </Select>
            <Input type="date" value={fromDate} onChange={(e) => { setFromDate(e.target.value); setPage(1); }} className="ltr" />
            <Input type="date" value={toDate} onChange={(e) => { setToDate(e.target.value); setPage(1); }} className="ltr" />
          </div>

          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
            <Button variant="ghost" size="sm" onClick={resetFilters}>إعادة ضبط</Button>
            <Button variant="secondary" size="sm" onClick={() => { setPage(1); void load(1); }}>بحث وتطبيق</Button>
          </div>
        </div>
      </Card>

      <Card flush>
        <Table
          loading={loading}
          data={rows}
          rowKey={(r) => r.id}
          emptyTitle="لا توجد فواتير مطابقة للبحث"
          columns={[
            { key: 'num', header: 'رقم الفاتورة', render: (r) => <strong className="ltr">{r.number}</strong> },
            { key: 'br', header: 'المنفذ', render: (r) => r.branchName || '—' },
            {
              key: 'src',
              header: 'النوع / المصدر',
              render: (r) => (
                <Badge tone="info">
                  {ORDER_TYPE_LABELS[r.type] ?? r.type} • {r.source}
                </Badge>
              ),
            },
            {
              key: 'pm',
              header: 'الدفع',
              render: (r) =>
                r.payments.length > 0
                  ? r.payments.map((p) => PAYMENT_LABELS[p.method] ?? p.method).join(' + ')
                  : '—',
            },
            { key: 'status', header: 'حالة الطلب', render: (r) => <StatusPill status={r.status} label={statusLabel(r.status)} /> },
            { key: 'pay', header: 'التحصيل', render: (r) => <StatusPill status={r.paymentStatus} label={statusLabel(r.paymentStatus)} /> },
            {
              key: 'total',
              header: 'الإجمالي',
              align: 'end',
              render: (r) => (
                <div>
                  <strong className="num">{formatMoney(r.total)}</strong>
                  {r.refundedAmount > 0 && (
                    <div className="num" style={{ fontSize: 11, color: 'var(--danger-text)' }}>
                      مرتجع: -{formatMoney(r.refundedAmount)}
                    </div>
                  )}
                </div>
              ),
            },
            { key: 'date', header: 'التاريخ', render: (r) => formatDate(r.createdUtc) },
            {
              key: 'act',
              header: '',
              align: 'end',
              render: (r) => (
                <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                  {r.status === 'PendingApproval' && (
                    <Button size="sm" icon={<Check size={14} />} onClick={() => void act(() => api.post(`/orders/${r.id}/approve`))}>
                      اعتماد
                    </Button>
                  )}
                  <Button size="sm" variant="secondary" icon={<Eye size={14} />} onClick={() => setSelected(r)}>
                    التفاصيل
                  </Button>
                </div>
              ),
            },
          ]}
        />
        <Pagination page={page} pageSize={25} total={total} onChange={setPage} />
      </Card>

      <Drawer open={Boolean(selected)} onClose={() => setSelected(null)} title={selected ? `تفاصيل الفاتورة #${selected.number}` : ''} size="lg">
        {selected && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
            <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <StatusPill status={selected.status} label={statusLabel(selected.status)} />
                <StatusPill status={selected.paymentStatus} label={statusLabel(selected.paymentStatus)} />
                {selected.branchName && <Badge tone="accent">{selected.branchName}</Badge>}
              </div>
              <Button size="sm" variant="secondary" icon={<Printer size={14} />} onClick={() => window.print()}>
                طباعة الفاتورة
              </Button>
            </div>

            {selected.customerName && (
              <div style={{ fontSize: 'var(--text-sm)', color: 'var(--text-2)' }}>
                العميل: <strong>{selected.customerName}</strong> • <span className="ltr">{selected.phone}</span>
              </div>
            )}

            <Card title="الأصناف" flush>
              <Table
                data={selected.lines}
                rowKey={(l) => l.id}
                columns={[
                  { key: 'name', header: 'الصنف', render: (l) => l.name },
                  { key: 'qty', header: 'الكمية', render: (l) => <span className="num">{l.quantity}</span> },
                  { key: 'val', header: 'الإجمالي', align: 'end', render: (l) => <span className="num">{formatMoney(l.value)}</span> },
                ]}
              />
            </Card>

            <Card title="المدفوعات" flush>
              <Table
                data={selected.payments}
                rowKey={(p) => p.id}
                emptyTitle="غير مدفوعة"
                columns={[
                  { key: 'm', header: 'الطريقة', render: (p) => `${PAYMENT_LABELS[p.method] ?? p.method} ${p.reference ? `(${p.reference})` : ''}` },
                  { key: 'a', header: 'المبلغ', render: (p) => formatMoney(p.amount) },
                  { key: 's', header: 'الحالة', render: (p) => <StatusPill status={p.status} label={statusLabel(p.status)} /> },
                  {
                    key: 'v',
                    header: '',
                    align: 'end',
                    render: (p) =>
                      p.status === 'Pending' && (
                        <div style={{ display: 'flex', gap: 6 }}>
                          <Button
                            size="sm"
                            icon={<Check size={14} />}
                            onClick={() => void act(() => api.post(`/orders/${selected.id}/payments/${p.id}/verify`, { approve: true }))}
                          >
                            اعتماد التحويل
                          </Button>
                          <Button
                            size="sm"
                            variant="danger"
                            icon={<X size={14} />}
                            onClick={() => void act(() => api.post(`/orders/${selected.id}/payments/${p.id}/verify`, { approve: false, reason: 'لم يصل التحويل' }))}
                          >
                            رفض
                          </Button>
                        </div>
                      ),
                  },
                ]}
              />
            </Card>

            <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
              {selected.status === 'Confirmed' && (
                <Button onClick={() => void act(() => api.post(`/orders/${selected.id}/status`, { status: 'InKitchen' }))}>
                  إرسال للمطبخ
                </Button>
              )}
              {selected.status === 'Ready' && (
                <Button onClick={() => void act(() => api.post(`/orders/${selected.id}/status`, { status: 'Completed' }))}>
                  إتمام الطلب
                </Button>
              )}
              {(selected.paymentStatus === 'Paid' || selected.paymentStatus === 'PartiallyRefunded') && (
                <Button variant="secondary" icon={<RotateCcw size={15} />} onClick={() => openRefund(selected)}>
                  عمل مرتجع
                </Button>
              )}
              {selected.status !== 'Completed' && selected.status !== 'Cancelled' && selected.status !== 'Rejected' && (
                <Button variant="danger" onClick={() => setVoidTarget(selected)}>
                  إلغاء الفاتورة
                </Button>
              )}
            </div>
          </div>
        )}
      </Drawer>

      <ConfirmDialog
        open={Boolean(voidTarget)}
        onClose={() => setVoidTarget(null)}
        onConfirm={async (reason) => {
          if (!voidTarget) return;
          await act(() => api.post(`/orders/${voidTarget.id}/status`, { status: 'Cancelled', reason }));
          setVoidTarget(null);
        }}
        title="إلغاء الفاتورة"
        message={`هل تريد إلغاء الفاتورة #${voidTarget?.number}؟ سيتم رد المخزون إذا تم خصمه.`}
        danger
        requireReason
        reasonLabel={t('common.reasonRequired')}
      />

      <Modal
        open={Boolean(refundTarget)}
        onClose={() => setRefundTarget(null)}
        title="عمل مرتجع للفاتورة"
        footer={
          <>
            <Button variant="secondary" onClick={() => setRefundTarget(null)}>إلغاء</Button>
            <Button variant="danger" onClick={() => void submitRefund()}>تأكيد المرتجع</Button>
          </>
        }
      >
        {refundTarget && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
            {refundTarget.lines.map((l) => {
              const rem = l.quantity - l.refundedQuantity;
              if (rem <= 0) return null;
              return (
                <Checkbox
                  key={l.id}
                  label={`${l.name} (${rem}) — ${formatMoney(l.value)}`}
                  checked={Boolean(refundLines[l.id])}
                  onChange={(e) => setRefundLines((p) => ({ ...p, [l.id]: e.target.checked }))}
                />
              );
            })}
            <Field label="سبب المرتجع" required>
              <Input value={refundReason} onChange={(e) => setRefundReason(e.target.value)} required />
            </Field>
            <Field label={t('common.supervisorPin')}>
              <Input value={supervisorPin} onChange={(e) => setSupervisorPin(e.target.value)} className="ltr" />
            </Field>
          </div>
        )}
      </Modal>
    </div>
  );
}
