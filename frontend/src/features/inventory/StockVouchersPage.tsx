import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Check, ClipboardList, Download, Package, Plus, X } from 'lucide-react';
import { ApiError, api } from '@/api/client';
import { useT } from '@/i18n';
import { Badge, Button, Card, Field, Input, Modal, PageHeader, SearchInput, Select, StatCard, Table, Tabs, useToast } from '@/ui';

interface StockVoucherRow {
  id: string;
  voucherNumber: string;
  type: string;
  status: string;
  fromBranchId?: string | null;
  fromBranchName?: string | null;
  toBranchId?: string | null;
  toBranchName?: string | null;
  supplierName?: string | null;
  notes?: string | null;
  createdUtc: string;
  confirmedUtc?: string | null;
  items: Array<{ id: string; stockItemId: string; itemName: string; unit: string; quantity: number; unitCost: number }>;
}

interface BranchStockRow {
  id: string;
  branchId: string;
  branchName: string;
  stockItemId: string;
  itemName: string;
  unit: string;
  reorderLevel: number;
  quantity: number;
}

const VOUCHER_TYPE_LABELS: Record<string, string> = {
  IssueToBranch: 'صرف لفرع',
  Transfer: 'تحويل بين فرعين',
  Purchase: 'استلام مشتريات من مورد',
  ReturnToWarehouse: 'مرتجع للمخزن',
};

const VOUCHER_STATUS_META: Record<string, { label: string; tone: 'warning' | 'success' | 'danger' }> = {
  Pending: { label: 'بانتظار الاستلام', tone: 'warning' },
  Confirmed: { label: 'تم الاستلام', tone: 'success' },
  Cancelled: { label: 'ملغي', tone: 'danger' },
};

export function StockVouchersPage() {
  const { t, formatDate } = useT();
  const toast = useToast();

  const [tab, setTab] = useState<'vouchers' | 'branchStock'>('vouchers');
  const [vouchers, setVouchers] = useState<StockVoucherRow[]>([]);
  const [branchStock, setBranchStock] = useState<BranchStockRow[]>([]);
  const [branches, setBranches] = useState<Array<{ id: string; name: string; kind: string }>>([]);
  const [stockItems, setStockItems] = useState<Array<{ id: string; name: string; unit: string; costPerUnit: number }>>([]);
  const [suppliers, setSuppliers] = useState<Array<{ id: string; name: string }>>([]);

  // Filters
  const [typeFilter, setTypeFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [branchFilter, setBranchFilter] = useState('');
  const [search, setSearch] = useState('');

  // Create Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [type, setType] = useState<'IssueToBranch' | 'Transfer' | 'Purchase' | 'ReturnToWarehouse'>('IssueToBranch');
  const [fromBranchId, setFromBranchId] = useState('');
  const [toBranchId, setToBranchId] = useState('');
  const [supplierId, setSupplierId] = useState('');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<Array<{ stockItemId: string; quantity: string; unitCost: string }>>([]);

  const load = async () => {
    const [vs, bs, br, st, sup] = await Promise.all([
      api.get<StockVoucherRow[]>('/stock-vouchers'),
      api.get<BranchStockRow[]>('/inventory/branch-stock'),
      api.get<Array<{ id: string; name: string; kind: string }>>('/branches'),
      api.get<Array<{ id: string; name: string; unit: string; costPerUnit: number }>>('/inventory/items'),
      api.get<Array<{ id: string; name: string }>>('/suppliers'),
    ]);
    setVouchers(vs);
    setBranchStock(bs);
    setBranches(br);
    setStockItems(st);
    setSuppliers(sup);
    if (st[0] && lines.length === 0) {
      setLines([{ stockItemId: st[0].id, quantity: '5', unitCost: String(st[0].costPerUnit) }]);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const filteredVouchers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return vouchers.filter((v) => {
      if (typeFilter && v.type !== typeFilter) return false;
      if (statusFilter && v.status !== statusFilter) return false;
      if (branchFilter && v.fromBranchId !== branchFilter && v.toBranchId !== branchFilter) return false;
      if (!q) return true;
      return (
        v.voucherNumber.toLowerCase().includes(q) ||
        (v.fromBranchName ?? '').toLowerCase().includes(q) ||
        (v.toBranchName ?? '').toLowerCase().includes(q) ||
        (v.supplierName ?? '').toLowerCase().includes(q) ||
        v.items.some((i) => i.itemName.toLowerCase().includes(q))
      );
    });
  }, [vouchers, typeFilter, statusFilter, branchFilter, search]);

  const filteredBranchStock = useMemo(() => {
    const q = search.trim().toLowerCase();
    return branchStock.filter((b) => {
      if (branchFilter && b.branchId !== branchFilter) return false;
      if (!q) return true;
      return b.itemName.toLowerCase().includes(q) || b.branchName.toLowerCase().includes(q);
    });
  }, [branchStock, branchFilter, search]);

  const openCreate = () => {
    const wh = branches.find((b) => b.kind === 'Warehouse') ?? branches[0];
    const target = branches.find((b) => b.id !== wh?.id) ?? branches[0];
    setFromBranchId(wh?.id ?? '');
    setToBranchId(target?.id ?? '');
    setSupplierId(suppliers[0]?.id ?? '');
    setNotes('');
    if (stockItems[0]) {
      setLines([{ stockItemId: stockItems[0].id, quantity: '5', unitCost: String(stockItems[0].costPerUnit) }]);
    }
    setModalOpen(true);
  };

  const createVoucher = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api.post('/stock-vouchers', {
        type,
        fromBranchId: type === 'Purchase' ? null : fromBranchId || null,
        toBranchId: toBranchId || null,
        supplierId: type === 'Purchase' && supplierId ? supplierId : null,
        notes: notes || null,
        items: lines.map((l) => ({ stockItemId: l.stockItemId, quantity: Number(l.quantity), unitCost: Number(l.unitCost) || 0 })),
      });
      toast.success('تم إنشاء الإذن المخزني بنجاح');
      setModalOpen(false);
      void load();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'فشل إنشاء الإذن');
    }
  };

  const confirmVoucher = async (id: string) => {
    try {
      await api.post(`/stock-vouchers/${id}/confirm`);
      toast.success('تم تأكيد استلام الإذن وتحديث أرصدة المخزون');
      void load();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'تعذر تأكيد الإذن');
    }
  };

  const cancelVoucher = async (id: string) => {
    try {
      await api.post(`/stock-vouchers/${id}/cancel`);
      toast.info('تم إلغاء الإذن');
      void load();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'تعذر إلغاء الإذن');
    }
  };

  const exportCsv = () => {
    const headers = ['رقم الإذن', 'النوع', 'من', 'إلى', 'الأصناف', 'الحالة', 'التاريخ'];
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = filteredVouchers.map((v) =>
      [
        v.voucherNumber,
        VOUCHER_TYPE_LABELS[v.type] ?? v.type,
        v.fromBranchName ?? v.supplierName ?? '',
        v.toBranchName ?? '',
        v.items.map((i) => `${i.itemName} (${i.quantity} ${i.unit})`).join(' | '),
        VOUCHER_STATUS_META[v.status]?.label ?? v.status,
        v.createdUtc,
      ]
        .map(esc)
        .join(','),
    );
    const csv = `\uFEFF${headers.map(esc).join(',')}\n${rows.join('\n')}`;
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `stock-vouchers-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-5)' }}>
      <PageHeader
        title="أذون الصرف والاستلام وأرصدة الفروع"
        description="إدارة أذون توريد المشتريات، صرف الفروع، التحويلات بين المنافذ، ومتابعة رصيد كل فرع"
        actions={
          <div style={{ display: 'flex', gap: 8 }}>
            <Button variant="secondary" icon={<Download size={15} />} onClick={exportCsv} disabled={filteredVouchers.length === 0}>
              تصدير CSV
            </Button>
            <Button icon={<Plus size={16} />} onClick={openCreate}>
              إنشاء إذن مخزني
            </Button>
          </div>
        }
      />

      <div className="grid-stats">
        <StatCard label="إجمالي الأذون" value={vouchers.length} icon={<ClipboardList size={18} />} />
        <StatCard label="أذون بانتظار الاستلام" value={vouchers.filter((v) => v.status === 'Pending').length} tone="warning" />
        <StatCard label="أذون مستلمة" value={vouchers.filter((v) => v.status === 'Confirmed').length} tone="success" />
        <StatCard label="أصناف موزعة بالفروع" value={branchStock.length} tone="info" icon={<Package size={18} />} />
      </div>

      <Card>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          <Tabs
            active={tab}
            onChange={(v) => setTab(v as 'vouchers' | 'branchStock')}
            items={[
              { id: 'vouchers', label: 'أذون الصرف والاستلام', badge: vouchers.filter((v) => v.status === 'Pending').length },
              { id: 'branchStock', label: 'أرصدة الفروع والمنافذ', badge: filteredBranchStock.length },
            ]}
          />

          <div className="grid-3" style={{ gap: 'var(--space-3)' }}>
            <SearchInput value={search} onChange={setSearch} placeholder="بحث برقم الإذن أو اسم الصنف أو الفرع..." />
            <Select value={branchFilter} onChange={(e) => setBranchFilter(e.target.value)}>
              <option value="">كل الفروع والمخازن</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>{b.name}</option>
              ))}
            </Select>
            {tab === 'vouchers' && (
              <div style={{ display: 'flex', gap: 8 }}>
                <Select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)}>
                  <option value="">كل الأنواع</option>
                  <option value="IssueToBranch">صرف لفرع</option>
                  <option value="Transfer">تحويل بين فرعين</option>
                  <option value="Purchase">استلام من مورد</option>
                  <option value="ReturnToWarehouse">مرتجع للمخزن</option>
                </Select>
                <Select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                  <option value="">كل الحالات</option>
                  <option value="Pending">بانتظار الاستلام</option>
                  <option value="Confirmed">تم الاستلام</option>
                  <option value="Cancelled">ملغي</option>
                </Select>
              </div>
            )}
          </div>
        </div>
      </Card>

      {tab === 'vouchers' ? (
        <Card flush>
          <Table
            data={filteredVouchers}
            rowKey={(v) => v.id}
            emptyIcon={<ClipboardList size={24} />}
            emptyTitle="لا توجد أذون مطابقة"
            columns={[
              { key: 'num', header: 'رقم الإذن', render: (v) => <strong className="ltr">{v.voucherNumber}</strong> },
              { key: 'tp', header: 'النوع', render: (v) => <Badge tone="info">{VOUCHER_TYPE_LABELS[v.type] ?? v.type}</Badge> },
              { key: 'route', header: 'من ← إلى', render: (v) => `${v.fromBranchName ?? v.supplierName ?? '—'} ← ${v.toBranchName ?? '—'}` },
              {
                key: 'items',
                header: 'الأصناف',
                render: (v) => v.items.map((i) => `${i.itemName} (${i.quantity} ${i.unit})`).join('، '),
              },
              {
                key: 'st',
                header: t('common.status'),
                render: (v) => {
                  const meta = VOUCHER_STATUS_META[v.status] ?? { label: v.status, tone: 'warning' as const };
                  return (
                    <Badge tone={meta.tone} dot>
                      {meta.label}
                    </Badge>
                  );
                },
              },
              { key: 'dt', header: t('common.date'), render: (v) => formatDate(v.createdUtc) },
              {
                key: 'act',
                header: t('common.actions'),
                render: (v) =>
                  v.status === 'Pending' ? (
                    <div style={{ display: 'flex', gap: 6 }}>
                      <Button size="sm" variant="primary" icon={<Check size={14} />} onClick={() => void confirmVoucher(v.id)}>
                        تأكيد استلام
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => void cancelVoucher(v.id)} title="إلغاء الإذن">
                        <X size={14} />
                      </Button>
                    </div>
                  ) : '—',
              },
            ]}
          />
        </Card>
      ) : (
        <Card flush>
          <Table
            data={filteredBranchStock}
            rowKey={(b) => b.id}
            emptyTitle="لا توجد أرصدة موزعة لهذا الاختيار"
            columns={[
              { key: 'br', header: 'الفرع / المنفذ', render: (b) => <strong>{b.branchName}</strong> },
              { key: 'it', header: 'الصنف', render: (b) => b.itemName },
              { key: 'reo', header: 'حد الطلب', render: (b) => <span className="num">{b.reorderLevel} {b.unit}</span> },
              {
                key: 'qty',
                header: 'الكمية بالفرع',
                render: (b) => (
                  <Badge tone={b.quantity <= b.reorderLevel ? 'danger' : 'success'} dot>
                    <span className="num">{b.quantity} {b.unit}</span>
                  </Badge>
                ),
              },
            ]}
          />
        </Card>
      )}

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="إنشاء إذن مخزني جديد" size="lg">
        <form onSubmit={createVoucher} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          <div className="grid-2">
            <Field label="نوع الإذن">
              <Select value={type} onChange={(e) => setType(e.target.value as typeof type)}>
                <option value="IssueToBranch">صرف من المخزن لفرع</option>
                <option value="Transfer">تحويل بين فرعين</option>
                <option value="Purchase">استلام مشتريات من مورد</option>
                <option value="ReturnToWarehouse">مرتجع للمخزن</option>
              </Select>
            </Field>
            {type === 'Purchase' ? (
              <Field label="المورد">
                <Select value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
                  <option value="">— اختر مورد —</option>
                  {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </Select>
              </Field>
            ) : (
              <Field label="من فرع / مخزن">
                <Select value={fromBranchId} onChange={(e) => setFromBranchId(e.target.value)}>
                  {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </Select>
              </Field>
            )}
            <Field label="إلى فرع / مخزن">
              <Select value={toBranchId} onChange={(e) => setToBranchId(e.target.value)}>
                {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </Select>
            </Field>
            <Field label="ملاحظات">
              <Input value={notes} onChange={(e) => setNotes(e.target.value)} />
            </Field>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong>الأصناف</strong>
              <Button
                size="sm"
                type="button"
                variant="secondary"
                onClick={() => stockItems[0] && setLines([...lines, { stockItemId: stockItems[0].id, quantity: '1', unitCost: String(stockItems[0].costPerUnit) }])}
              >
                + صنف
              </Button>
            </div>
            {lines.map((ln, idx) => (
              <div key={idx} style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr auto', gap: 8 }}>
                <Select
                  value={ln.stockItemId}
                  onChange={(e) => setLines(lines.map((x, i) => (i === idx ? { ...x, stockItemId: e.target.value } : x)))}
                >
                  {stockItems.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.unit})</option>)}
                </Select>
                <Input
                  type="number"
                  step="0.01"
                  placeholder="الكمية"
                  value={ln.quantity}
                  onChange={(e) => setLines(lines.map((x, i) => (i === idx ? { ...x, quantity: e.target.value } : x)))}
                />
                <Input
                  type="number"
                  step="0.01"
                  placeholder="التكلفة"
                  value={ln.unitCost}
                  onChange={(e) => setLines(lines.map((x, i) => (i === idx ? { ...x, unitCost: e.target.value } : x)))}
                />
                <Button size="sm" type="button" variant="ghost" onClick={() => setLines(lines.filter((_, i) => i !== idx))}>
                  <X size={14} />
                </Button>
              </div>
            ))}
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button variant="secondary" type="button" onClick={() => setModalOpen(false)}>{t('common.cancel')}</Button>
            <Button type="submit">{t('common.save')}</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
