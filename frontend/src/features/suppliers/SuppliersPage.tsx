import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  DollarSign,
  Download,
  Edit2,
  FileText,
  Plus,
  RefreshCw,
  Trash2,
  Truck,
  Wallet,
} from 'lucide-react';
import { ApiError, api } from '@/api/client';
import { useT } from '@/i18n';
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  Drawer,
  Field,
  Input,
  Modal,
  PageHeader,
  SearchInput,
  Select,
  StatCard,
  Switch,
  Table,
  useToast,
} from '@/ui';

interface SupplierRow {
  id: string;
  name: string;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
  notes?: string | null;
  balance: number;
  isActive: boolean;
}

interface SupplierTx {
  id: string;
  type: string;
  amount: number;
  balanceAfter: number;
  reference?: string | null;
  notes?: string | null;
  createdUtc: string;
}

const TX_TYPE_META: Record<string, { label: string; tone: 'warning' | 'success' | 'info' | 'neutral' }> = {
  Purchase: { label: 'فاتورة توريد', tone: 'warning' },
  Payment: { label: 'سداد دفعة', tone: 'success' },
  Return: { label: 'مرتجع للمورد', tone: 'info' },
  Adjustment: { label: 'تسوية رصيد', tone: 'neutral' },
};

export function SuppliersPage() {
  const { t, formatMoney, formatDate } = useT();
  const toast = useToast();

  const [suppliers, setSuppliers] = useState<SupplierRow[]>([]);
  const [search, setSearch] = useState('');
  const [balanceFilter, setBalanceFilter] = useState<'all' | 'due' | 'settled'>('all');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<SupplierRow | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<SupplierRow | null>(null);

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [address, setAddress] = useState('');
  const [notes, setNotes] = useState('');
  const [isActive, setIsActive] = useState(true);

  const [txTarget, setTxTarget] = useState<SupplierRow | null>(null);
  const [txList, setTxList] = useState<SupplierTx[]>([]);
  const [txType, setTxType] = useState<'Payment' | 'Purchase' | 'Return' | 'Adjustment'>('Payment');
  const [txAmount, setTxAmount] = useState('');
  const [txRef, setTxRef] = useState('');
  const [txNotes, setTxNotes] = useState('');

  const load = async () => {
    setSuppliers(await api.get<SupplierRow[]>('/suppliers'));
  };

  useEffect(() => {
    void load();
  }, []);

  const stats = useMemo(() => {
    const total = suppliers.length;
    const active = suppliers.filter((s) => s.isActive).length;
    const totalBalance = suppliers.reduce((sum, s) => sum + s.balance, 0);
    const withBalance = suppliers.filter((s) => s.balance > 0).length;
    return { total, active, totalBalance, withBalance };
  }, [suppliers]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return suppliers.filter((s) => {
      if (balanceFilter === 'due' && s.balance <= 0) return false;
      if (balanceFilter === 'settled' && s.balance > 0) return false;
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        (s.phone?.toLowerCase().includes(q) ?? false) ||
        (s.address?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [suppliers, search, balanceFilter]);

  const ledgerStats = useMemo(() => {
    const purchases = txList.filter((x) => x.type === 'Purchase').reduce((s, x) => s + x.amount, 0);
    const payments = txList.filter((x) => x.type === 'Payment' || x.type === 'Return').reduce((s, x) => s + x.amount, 0);
    return { purchases, payments };
  }, [txList]);

  const openCreate = () => {
    setEditing(null);
    setName('');
    setPhone('');
    setEmail('');
    setAddress('');
    setNotes('');
    setIsActive(true);
    setModalOpen(true);
  };

  const openEdit = (s: SupplierRow) => {
    setEditing(s);
    setName(s.name);
    setPhone(s.phone ?? '');
    setEmail(s.email ?? '');
    setAddress(s.address ?? '');
    setNotes(s.notes ?? '');
    setIsActive(s.isActive);
    setModalOpen(true);
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    const payload = {
      name,
      phone: phone || null,
      email: email || null,
      address: address || null,
      notes: notes || null,
      isActive,
    };
    try {
      if (editing) await api.put(`/suppliers/${editing.id}`, payload);
      else await api.post('/suppliers', payload);
      toast.success(t('common.save'));
      setModalOpen(false);
      void load();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'فشل حفظ المورد');
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await api.del(`/suppliers/${deleteTarget.id}`);
      toast.success('تم حذف المورد');
      setDeleteTarget(null);
      void load();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'لا يمكن حذف مورد عليه رصيد قائم');
    }
  };

  const openLedger = async (s: SupplierRow) => {
    setTxTarget(s);
    setTxAmount('');
    setTxRef('');
    setTxNotes('');
    setTxList(await api.get<SupplierTx[]>(`/suppliers/${s.id}/transactions`));
  };

  const submitTx = async (e: FormEvent) => {
    e.preventDefault();
    if (!txTarget) return;
    try {
      const res = await api.post<{ supplier: SupplierRow }>(`/suppliers/${txTarget.id}/transactions`, {
        type: txType,
        amount: Number(txAmount),
        reference: txRef || null,
        notes: txNotes || null,
      });
      toast.success('تم تسجيل الحركة في كشف الحساب');
      setTxTarget(res.supplier);
      setTxAmount('');
      setTxRef('');
      setTxNotes('');
      setTxList(await api.get<SupplierTx[]>(`/suppliers/${txTarget.id}/transactions`));
      void load();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'تعذر تسجيل الحركة');
    }
  };

  const exportSuppliersCsv = () => {
    const headers = ['اسم المورد', 'الهاتف', 'البريد', 'العنوان', 'الرصيد المستحق', 'الحالة'];
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = filtered.map((s) =>
      [s.name, s.phone ?? '', s.email ?? '', s.address ?? '', s.balance, s.isActive ? 'نشط' : 'موقوف']
        .map(esc)
        .join(','),
    );
    const csv = `\uFEFF${headers.map(esc).join(',')}\n${rows.join('\n')}`;
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `suppliers-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-5)' }}>
      <PageHeader
        title="إدارة الموردين وكشوف الحساب"
        description="متابعة الموردين وحساباتهم الآجلة وفواتير التوريد وتسجيل الدفعات النقدية"
        actions={
          <div style={{ display: 'flex', gap: 8 }}>
            <Button variant="secondary" icon={<Download size={15} />} onClick={exportSuppliersCsv} disabled={filtered.length === 0}>
              تصدير CSV
            </Button>
            <Button variant="secondary" icon={<RefreshCw size={15} />} onClick={() => void load()}>
              تحديث
            </Button>
            <Button icon={<Plus size={16} />} onClick={openCreate}>
              إضافة مورد جديد
            </Button>
          </div>
        }
      />

      <div className="grid-stats">
        <StatCard label="إجمالي الموردين" value={stats.total} icon={<Truck size={18} />} />
        <StatCard label="الموردون النشطون" value={stats.active} tone="success" icon={<CheckCircle2 size={18} />} />
        <StatCard label="موردون لهم مستحقات" value={stats.withBalance} tone="warning" icon={<DollarSign size={18} />} />
        <StatCard label="إجمالي المديونية المستحقة" value={formatMoney(stats.totalBalance)} tone="danger" icon={<Wallet size={18} />} />
      </div>

      <Card>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-3)', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {[
              { id: 'all', label: 'كل الموردين' },
              { id: 'due', label: 'عليهم رصيد مستحق' },
              { id: 'settled', label: 'رصيد مسدد / صفر' },
            ].map((f) => (
              <Button
                key={f.id}
                size="sm"
                variant={balanceFilter === f.id ? 'primary' : 'secondary'}
                onClick={() => setBalanceFilter(f.id as typeof balanceFilter)}
              >
                {f.label}
              </Button>
            ))}
          </div>
          <div style={{ minWidth: 240 }}>
            <SearchInput value={search} onChange={setSearch} placeholder="بحث بالاسم أو الهاتف أو العنوان..." />
          </div>
        </div>
      </Card>

      <Card flush>
        <Table
          data={filtered}
          rowKey={(s) => s.id}
          emptyIcon={<Truck size={24} />}
          emptyTitle="لا يوجد موردون مطابقون"
          columns={[
            {
              key: 'name',
              header: 'المورد',
              render: (s) => (
                <div>
                  <strong>{s.name}</strong>
                  {s.notes && <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-3)' }}>{s.notes}</div>}
                </div>
              ),
            },
            { key: 'phone', header: 'الهاتف', render: (s) => <span className="ltr">{s.phone ?? '—'}</span> },
            { key: 'addr', header: 'العنوان', render: (s) => s.address ?? '—' },
            {
              key: 'bal',
              header: 'الرصيد المستحق',
              render: (s) => (
                <Badge tone={s.balance > 0 ? 'warning' : 'success'}>
                  <span className="num">{formatMoney(s.balance)}</span>
                </Badge>
              ),
            },
            {
              key: 'st',
              header: 'الحالة',
              render: (s) => <Badge tone={s.isActive ? 'success' : 'neutral'}>{s.isActive ? 'نشط' : 'موقوف'}</Badge>,
            },
            {
              key: 'act',
              header: t('common.actions'),
              align: 'end',
              render: (s) => (
                <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                  <Button size="sm" variant="primary" icon={<DollarSign size={14} />} onClick={() => void openLedger(s)}>
                    كشف حساب / دفعة
                  </Button>
                  <Button size="sm" variant="secondary" onClick={() => openEdit(s)}>
                    <Edit2 size={14} />
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setDeleteTarget(s)}>
                    <Trash2 size={14} />
                  </Button>
                </div>
              ),
            },
          ]}
        />
      </Card>

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={editing ? `تعديل المورد: ${editing.name}` : 'إضافة مورد جديد'}>
        <form onSubmit={save} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          <Field label="اسم المورد / الشركة" required>
            <Input value={name} onChange={(e) => setName(e.target.value)} required />
          </Field>
          <div className="grid-2">
            <Field label="رقم الهاتف">
              <Input value={phone} onChange={(e) => setPhone(e.target.value)} className="ltr" />
            </Field>
            <Field label="البريد الإلكتروني">
              <Input value={email} onChange={(e) => setEmail(e.target.value)} className="ltr" />
            </Field>
          </div>
          <Field label="العنوان">
            <Input value={address} onChange={(e) => setAddress(e.target.value)} />
          </Field>
          <Field label="ملاحظات">
            <Input value={notes} onChange={(e) => setNotes(e.target.value)} />
          </Field>
          <Switch label="المورد نشط" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} />
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button variant="secondary" type="button" onClick={() => setModalOpen(false)}>{t('common.cancel')}</Button>
            <Button type="submit">{t('common.save')}</Button>
          </div>
        </form>
      </Modal>

      <Drawer
        open={Boolean(txTarget)}
        onClose={() => setTxTarget(null)}
        title={txTarget ? `تفاصيل وكشف حساب المورد: ${txTarget.name}` : ''}
        size="lg"
      >
        {txTarget && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
            <div className="grid-3">
              <StatCard label="إجمالي التوريدات" value={formatMoney(ledgerStats.purchases)} tone="warning" />
              <StatCard label="إجمالي المدفوعات" value={formatMoney(ledgerStats.payments)} tone="success" />
              <StatCard label="الرصيد المتبقي له" value={formatMoney(txTarget.balance)} tone={txTarget.balance > 0 ? 'danger' : 'success'} />
            </div>

            <Card title="تسجيل حركة جديدة (دفعة / فاتورة توريد / مرتجع)">
              <form onSubmit={submitTx} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 8, alignItems: 'end' }}>
                <Field label="نوع الحركة">
                  <Select value={txType} onChange={(e) => setTxType(e.target.value as typeof txType)}>
                    <option value="Payment">سداد دفعة للمورد</option>
                    <option value="Purchase">فاتورة توريد (مشتريات)</option>
                    <option value="Return">مرتجع للمورد</option>
                    <option value="Adjustment">تسوية رصيد</option>
                  </Select>
                </Field>
                <Field label="المبلغ" required>
                  <Input type="number" step="0.01" value={txAmount} onChange={(e) => setTxAmount(e.target.value)} className="ltr" required />
                </Field>
                <Field label="المرجع / رقم الفاتورة">
                  <Input value={txRef} onChange={(e) => setTxRef(e.target.value)} placeholder="INV/PAY" className="ltr" />
                </Field>
                <Field label="ملاحظات">
                  <Input value={txNotes} onChange={(e) => setTxNotes(e.target.value)} />
                </Field>
                <Button type="submit">تسجيل</Button>
              </form>
            </Card>

            <Card title="سجل الحركات المالية" flush>
              <Table
                data={txList}
                rowKey={(x) => x.id}
                emptyIcon={<FileText size={20} />}
                emptyTitle="لا توجد حركات مسجلة لهذا المورد"
                columns={[
                  { key: 'dt', header: 'التاريخ', render: (x) => formatDate(x.createdUtc) },
                  {
                    key: 'tp',
                    header: 'النوع',
                    render: (x) => {
                      const meta = TX_TYPE_META[x.type] ?? { label: x.type, tone: 'neutral' as const };
                      return <Badge tone={meta.tone}>{meta.label}</Badge>;
                    },
                  },
                  { key: 'am', header: 'المبلغ', render: (x) => <span className="num">{formatMoney(x.amount)}</span> },
                  { key: 'bl', header: 'الرصيد بعد', render: (x) => <strong className="num">{formatMoney(x.balanceAfter)}</strong> },
                  { key: 'rf', header: 'مرجع / ملاحظات', render: (x) => `${x.reference ?? ''} ${x.notes ?? ''}`.trim() || '—' },
                ]}
              />
            </Card>
          </div>
        )}
      </Drawer>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={confirmDelete}
        title="حذف مورد"
        message={`هل تريد حذف المورد "${deleteTarget?.name}"؟`}
        danger
      />
    </div>
  );
}
