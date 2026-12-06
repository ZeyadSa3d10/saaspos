import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowUpDown,
  Box,
  ClipboardCheck,
  Edit2,
  History,
  LayoutDashboard,
  Package,
  Plus,
  Store,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import { ApiError, api } from '@/api/client';
import { useT } from '@/i18n';
import {
  Badge,
  Button,
  Card,
  Checkbox,
  ConfirmDialog,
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

interface StockItem {
  id: string;
  name: string;
  unit: string;
  quantity: number;
  reorderLevel: number;
  costPerUnit: number;
}

interface StockMove {
  id: string;
  stockItemId: string;
  branchId?: string | null;
  delta: number;
  reason: string;
  note?: string;
  createdUtc: string;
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

interface VoucherSummaryRow {
  id: string;
  status: string;
}

const REASON_LABELS: Record<string, string> = {
  Purchase: 'توريد / مشتريات',
  SaleDeduction: 'خصم بيع',
  Waste: 'هالك / تالف',
  Adjustment: 'تسوية / تحويل',
  Count: 'جرد فعلي',
  RefundRestore: 'رد مرتجع',
};

export function InventoryPage() {
  const { formatMoney, formatDate, formatNumber } = useT();
  const toast = useToast();

  const [tab, setTab] = useState<'overview' | 'items' | 'ledger'>('overview');
  const [items, setItems] = useState<StockItem[]>([]);
  const [moves, setMoves] = useState<StockMove[]>([]);
  const [branchStocks, setBranchStocks] = useState<BranchStockRow[]>([]);
  const [pendingVouchersCount, setPendingVouchersCount] = useState(0);

  // Filters
  const [search, setSearch] = useState('');
  const [lowStockOnly, setLowStockOnly] = useState(false);
  const [ledgerItemFilter, setLedgerItemFilter] = useState('');

  // Modals
  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<StockItem | null>(null);
  const [name, setName] = useState('');
  const [unit, setUnit] = useState('كجم');
  const [reorder, setReorder] = useState('5');
  const [cost, setCost] = useState('100');
  const [initQty, setInitQty] = useState('0');
  const [deleteTarget, setDeleteTarget] = useState<StockItem | null>(null);

  const [moveTarget, setMoveTarget] = useState<StockItem | null>(null);
  const [moveReason, setMoveReason] = useState('Purchase');
  const [moveDelta, setMoveDelta] = useState('10');
  const [moveNote, setMoveNote] = useState('');

  const [historyTarget, setHistoryTarget] = useState<StockItem | null>(null);
  const [itemMoves, setItemMoves] = useState<StockMove[]>([]);

  const load = async () => {
    const [st, mv, bs, vs] = await Promise.all([
      api.get<StockItem[]>('/inventory/items'),
      api.get<StockMove[]>('/inventory/movements'),
      api.get<BranchStockRow[]>('/inventory/branch-stock').catch(() => []),
      api.get<VoucherSummaryRow[]>('/stock-vouchers?status=Pending').catch(() => []),
    ]);
    setItems(st);
    setMoves(mv);
    setBranchStocks(bs);
    setPendingVouchersCount(vs.length);
  };

  useEffect(() => {
    void load();
  }, []);

  const stats = useMemo(() => {
    const totalItems = items.length;
    const lowStock = items.filter((i) => i.quantity <= i.reorderLevel).length;
    const totalValue = items.reduce((sum, i) => sum + Math.max(0, i.quantity) * i.costPerUnit, 0);
    return { totalItems, lowStock, totalValue };
  }, [items]);

  const branchCards = useMemo(() => {
    const map = new Map<string, { branchId: string; branchName: string; totalItems: number; lowStock: number; totalQty: number }>();
    branchStocks.forEach((b) => {
      const cur = map.get(b.branchId) ?? {
        branchId: b.branchId,
        branchName: b.branchName,
        totalItems: 0,
        lowStock: 0,
        totalQty: 0,
      };
      cur.totalItems += 1;
      cur.totalQty += b.quantity;
      if (b.quantity <= b.reorderLevel) cur.lowStock += 1;
      map.set(b.branchId, cur);
    });
    return Array.from(map.values());
  }, [branchStocks]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((i) => {
      if (lowStockOnly && i.quantity > i.reorderLevel) return false;
      if (!q) return true;
      return i.name.toLowerCase().includes(q) || i.unit.toLowerCase().includes(q);
    });
  }, [items, search, lowStockOnly]);

  const filteredMoves = useMemo(() => {
    if (!ledgerItemFilter) return moves;
    return moves.filter((m) => m.stockItemId === ledgerItemFilter);
  }, [moves, ledgerItemFilter]);

  const openCreateItem = () => {
    setEditingItem(null);
    setName('');
    setUnit('كجم');
    setReorder('5');
    setCost('100');
    setInitQty('0');
    setItemModalOpen(true);
  };

  const openEditItem = (item: StockItem) => {
    setEditingItem(item);
    setName(item.name);
    setUnit(item.unit);
    setReorder(String(item.reorderLevel));
    setCost(String(item.costPerUnit));
    setInitQty(String(item.quantity));
    setItemModalOpen(true);
  };

  const saveItem = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const payload = {
        name,
        unit,
        reorderLevel: Number(reorder),
        costPerUnit: Number(cost),
        initialQuantity: Number(initQty),
      };
      if (editingItem) {
        await api.put(`/inventory/items/${editingItem.id}`, payload);
        toast.success('تم تعديل صنف المخزون');
      } else {
        await api.post('/inventory/items', payload);
        toast.success('تم إضافة الصنف للمخزون');
      }
      setItemModalOpen(false);
      void load();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'فشل حفظ الصنف');
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await api.del(`/inventory/items/${deleteTarget.id}`);
      toast.success('تم حذف الصنف');
      setDeleteTarget(null);
      void load();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'فشل الحذف');
    }
  };

  const submitMove = async (e: FormEvent) => {
    e.preventDefault();
    if (!moveTarget) return;
    try {
      await api.post('/inventory/move', {
        stockItemId: moveTarget.id,
        delta: Number(moveDelta),
        reason: moveReason,
        note: moveNote || null,
      });
      toast.success('تم تسجيل الحركة وتحديث الرصيد');
      setMoveTarget(null);
      setMoveNote('');
      void load();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'تعذر تسجيل الحركة');
    }
  };

  const openItemHistory = async (item: StockItem) => {
    setHistoryTarget(item);
    const list = await api.get<StockMove[]>(`/inventory/movements?stockItemId=${item.id}`);
    setItemMoves(list);
  };

  const nameMap = Object.fromEntries(items.map((i) => [i.id, i.name]));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-5)' }}>
      <PageHeader
        title="المخزون الموحد والجرد"
        description="متابعة أرصدة المخزن الرئيسي والفروع، نواقص المخزون، وتسجيل حركات الجرد والتوريد والهالك"
        actions={
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <Link to="/app/vouchers">
              <Button variant="secondary" icon={<ClipboardCheck size={16} />}>
                أذون المخزون {pendingVouchersCount > 0 && `(${pendingVouchersCount})`}
              </Button>
            </Link>
            <Button icon={<Plus size={16} />} onClick={openCreateItem}>
              إضافة صنف مخزني
            </Button>
          </div>
        }
      />

      <Card>
        <Tabs
          active={tab}
          onChange={(v) => setTab(v as typeof tab)}
          items={[
            { id: 'overview', label: 'نظرة عامة', icon: <LayoutDashboard size={15} /> },
            { id: 'items', label: 'إدارة الأصناف والرصيد', icon: <Package size={15} />, badge: items.length },
            { id: 'ledger', label: 'سجل الحركات (Ledger)', icon: <History size={15} />, badge: moves.length },
          ]}
        />
      </Card>

      {tab === 'overview' && (
        <>
          <div className="grid-stats">
            <StatCard label="إجمالي الأصناف" value={formatNumber(stats.totalItems)} icon={<Box size={18} />} />
            <StatCard label="نواقص المخزون" value={formatNumber(stats.lowStock)} tone="danger" icon={<AlertTriangle size={18} />} />
            <StatCard label="أذون بانتظار الاستلام" value={formatNumber(pendingVouchersCount)} tone="warning" icon={<ClipboardCheck size={18} />} />
            <StatCard label="تكلفة المخزون التقديرية" value={formatMoney(stats.totalValue)} tone="success" icon={<TrendingUp size={18} />} />
          </div>

          <Card
            title="حالة المخزون الموزع على الفروع والمنافذ"
            actions={
              <Link to="/app/vouchers">
                <Button size="sm" variant="secondary">عرض أرصدة الفروع والأذون</Button>
              </Link>
            }
          >
            {branchCards.length === 0 ? (
              <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-3)' }}>
                لم يتم صرف أرصدة لفروع محددة بعد — يمكنك إنشاء إذن صرف من صفحة أذون المخزون.
              </div>
            ) : (
              <div className="grid-3">
                {branchCards.map((bc) => (
                  <Card
                    key={bc.branchId}
                    title={
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                        <Store size={15} />
                        {bc.branchName}
                      </span>
                    }
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 'var(--text-sm)' }}>
                      <span>الأصناف بالفرع:</span>
                      <strong className="num">{bc.totalItems}</strong>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 'var(--text-sm)', marginTop: 6 }}>
                      <span>النواقص بالفرع:</span>
                      <Badge tone={bc.lowStock > 0 ? 'danger' : 'success'} className="num">
                        {bc.lowStock}
                      </Badge>
                    </div>
                  </Card>
                ))}
              </div>
            )}
          </Card>

          {stats.lowStock > 0 && (
            <Card title="تنبيهات النواقص (أقل من أو يساوي حد إعادة الطلب)" flush>
              <Table
                data={items.filter((i) => i.quantity <= i.reorderLevel)}
                rowKey={(r) => r.id}
                columns={[
                  { key: 'name', header: 'الصنف', render: (r) => <strong>{r.name}</strong> },
                  {
                    key: 'qty',
                    header: 'الرصيد الحالي',
                    render: (r) => <Badge tone="danger" dot>{r.quantity} {r.unit}</Badge>,
                  },
                  { key: 'reo', header: 'حد الطلب', render: (r) => <span className="num">{r.reorderLevel} {r.unit}</span> },
                  {
                    key: 'act',
                    header: '',
                    align: 'end',
                    render: (r) => (
                      <Button size="sm" variant="secondary" onClick={() => setMoveTarget(r)}>
                        توريد / تسوية
                      </Button>
                    ),
                  },
                ]}
              />
            </Card>
          )}
        </>
      )}

      {tab === 'items' && (
        <>
          <Card>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-3)', alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ flex: 1, minWidth: 230 }}>
                <SearchInput value={search} onChange={setSearch} placeholder="بحث باسم الصنف أو الوحدة..." />
              </div>
              <Checkbox
                label="عرض النواقص فقط"
                checked={lowStockOnly}
                onChange={(e) => setLowStockOnly(e.target.checked)}
              />
            </div>
          </Card>

          <Card flush>
            <Table
              data={filteredItems}
              rowKey={(r) => r.id}
              emptyIcon={<Package size={24} />}
              emptyTitle="لا توجد أصناف مخزون مطابقة"
              columns={[
                { key: 'name', header: 'الصنف', render: (r) => <strong>{r.name}</strong> },
                {
                  key: 'qty',
                  header: 'الرصيد',
                  render: (r) => (
                    <Badge tone={r.quantity <= r.reorderLevel ? 'danger' : 'success'} dot>
                      <span className="num">{r.quantity} {r.unit}</span>
                    </Badge>
                  ),
                },
                { key: 'reorder', header: 'حد إعادة الطلب', render: (r) => <span className="num">{r.reorderLevel} {r.unit}</span> },
                { key: 'cost', header: 'تكلفة الوحدة', render: (r) => <span className="num">{formatMoney(r.costPerUnit)}</span> },
                {
                  key: 'val',
                  header: 'القيمة الإجمالية',
                  render: (r) => <strong className="num">{formatMoney(Math.max(0, r.quantity) * r.costPerUnit)}</strong>,
                },
                {
                  key: 'act',
                  header: 'إجراءات',
                  align: 'end',
                  render: (r) => (
                    <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                      <Button size="sm" variant="secondary" icon={<ArrowUpDown size={14} />} onClick={() => setMoveTarget(r)}>
                        تسوية / جرد
                      </Button>
                      <Button size="sm" variant="ghost" icon={<History size={14} />} onClick={() => void openItemHistory(r)} title="سجل حركات الصنف" />
                      <Button size="sm" variant="ghost" icon={<Edit2 size={14} />} onClick={() => openEditItem(r)} title="تعديل" />
                      <Button size="sm" variant="ghost" icon={<Trash2 size={14} />} onClick={() => setDeleteTarget(r)} title="حذف" />
                    </div>
                  ),
                },
              ]}
            />
          </Card>
        </>
      )}

      {tab === 'ledger' && (
        <>
          <Card>
            <div style={{ maxWidth: 320 }}>
              <Field label="تصفية الحركات لصنف معين">
                <Select value={ledgerItemFilter} onChange={(e) => setLedgerItemFilter(e.target.value)}>
                  <option value="">كل الأصناف</option>
                  {items.map((i) => (
                    <option key={i.id} value={i.id}>{i.name}</option>
                  ))}
                </Select>
              </Field>
            </div>
          </Card>

          <Card title="سجل حركات المخزون (Append-Only)" flush>
            <Table
              data={filteredMoves}
              rowKey={(m) => m.id}
              columns={[
                { key: 'item', header: 'الصنف', render: (m) => <strong>{nameMap[m.stockItemId] ?? m.stockItemId.slice(0, 8)}</strong> },
                { key: 'reason', header: 'السبب', render: (m) => <Badge tone="info">{REASON_LABELS[m.reason] ?? m.reason}</Badge> },
                {
                  key: 'delta',
                  header: 'التغير',
                  render: (m) => (
                    <strong className="num" style={{ color: m.delta >= 0 ? 'var(--success-text)' : 'var(--danger-text)' }}>
                      {m.delta >= 0 ? `+${m.delta}` : m.delta}
                    </strong>
                  ),
                },
                { key: 'note', header: 'ملاحظات', render: (m) => m.note ?? '—' },
                { key: 'date', header: 'التاريخ', render: (m) => formatDate(m.createdUtc) },
              ]}
            />
          </Card>
        </>
      )}

      {/* Add / Edit Item Modal */}
      <Modal
        open={itemModalOpen}
        onClose={() => setItemModalOpen(false)}
        title={editingItem ? `تعديل صنف: ${editingItem.name}` : 'إضافة صنف مخزني جديد'}
        size="sm"
      >
        <form onSubmit={saveItem} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          <Field label="اسم الصنف" required>
            <Input value={name} onChange={(e) => setName(e.target.value)} required />
          </Field>
          <Field label="وحدة القياس" required>
            <Input value={unit} onChange={(e) => setUnit(e.target.value)} required />
          </Field>
          {!editingItem && (
            <Field label="الرصيد الافتتاحي">
              <Input type="number" step="0.001" value={initQty} onChange={(e) => setInitQty(e.target.value)} className="ltr" />
            </Field>
          )}
          <Field label="حد إعادة الطلب">
            <Input type="number" step="0.001" value={reorder} onChange={(e) => setReorder(e.target.value)} className="ltr" />
          </Field>
          <Field label="التكلفة لكل وحدة">
            <Input type="number" step="0.01" value={cost} onChange={(e) => setCost(e.target.value)} className="ltr" />
          </Field>
          <Button type="submit">{editingItem ? 'حفظ التعديلات' : 'إضافة الصنف'}</Button>
        </form>
      </Modal>

      {/* Adjust / Movement Modal */}
      <Modal open={Boolean(moveTarget)} onClose={() => setMoveTarget(null)} title={moveTarget ? `حركة مخزنية — ${moveTarget.name}` : ''} size="sm">
        <form onSubmit={submitMove} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          <Field label="نوع الحركة">
            <Select value={moveReason} onChange={(e) => setMoveReason(e.target.value)}>
              <option value="Purchase">توريد / مشتريات (+)</option>
              <option value="Waste">هالك / تالف (-)</option>
              <option value="Adjustment">تسوية (+/-)</option>
              <option value="Count">جرد فعلي (تحديد الرصيد الإجمالي)</option>
            </Select>
          </Field>
          <Field label={moveReason === 'Count' ? 'الكمية الفعلية بعد الجرد' : 'الكمية'} required>
            <Input type="number" step="0.001" value={moveDelta} onChange={(e) => setMoveDelta(e.target.value)} className="ltr" required />
          </Field>
          <Field label="ملاحظات">
            <Input value={moveNote} onChange={(e) => setMoveNote(e.target.value)} />
          </Field>
          <Button type="submit">تأكيد الحركة</Button>
        </form>
      </Modal>

      {/* Item History Modal (Gazala ItemHistoryModal) */}
      <Modal
        open={Boolean(historyTarget)}
        onClose={() => setHistoryTarget(null)}
        title={historyTarget ? `سجل حركات: ${historyTarget.name}` : ''}
        size="lg"
      >
        {historyTarget && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', padding: 10, background: 'var(--bg-subtle)', borderRadius: 8 }}>
              <span>الرصيد الحالي:</span>
              <strong className="num">{historyTarget.quantity} {historyTarget.unit}</strong>
            </div>
            <Table
              data={itemMoves}
              rowKey={(m) => m.id}
              emptyTitle="لا توجد حركات مسجلة لهذا الصنف"
              columns={[
                { key: 'r', header: 'الحركة', render: (m) => <Badge tone="info">{REASON_LABELS[m.reason] ?? m.reason}</Badge> },
                {
                  key: 'd',
                  header: 'الكمية',
                  render: (m) => (
                    <strong className="num" style={{ color: m.delta >= 0 ? 'var(--success-text)' : 'var(--danger-text)' }}>
                      {m.delta >= 0 ? `+${m.delta}` : m.delta}
                    </strong>
                  ),
                },
                { key: 'n', header: 'ملاحظات', render: (m) => m.note ?? '—' },
                { key: 'dt', header: 'التاريخ', render: (m) => formatDate(m.createdUtc) },
              ]}
            />
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => void confirmDelete()}
        title="حذف صنف مخزون"
        message={`هل تريد حذف الصنف "${deleteTarget?.name ?? ''}" من المخزون؟`}
        danger
      />
    </div>
  );
}
