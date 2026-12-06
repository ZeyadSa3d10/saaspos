import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { CheckCircle2, Edit2, Plus, Power, TicketPercent, Trash2, TrendingUp } from 'lucide-react';
import { ApiError, api } from '@/api/client';
import { useT } from '@/i18n';
import { Badge, Button, Card, ConfirmDialog, Field, Input, Modal, PageHeader, SearchInput, Select, StatCard, Switch, Table, useToast } from '@/ui';

interface CouponRow {
  id: string;
  code: string;
  discountKind: string;
  discountValue: number;
  minOrderValue?: number | null;
  maxDiscountAmount?: number | null;
  expiryUtc?: string | null;
  maxUses?: number | null;
  usedCount: number;
  description?: string | null;
  isActive: boolean;
}

export function CouponsPage() {
  const { t, formatMoney, formatDate } = useT();
  const toast = useToast();

  const [coupons, setCoupons] = useState<CouponRow[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive' | 'expired'>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<CouponRow | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<CouponRow | null>(null);

  const [code, setCode] = useState('');
  const [discountKind, setDiscountKind] = useState<'Percent' | 'Fixed'>('Percent');
  const [discountValue, setDiscountValue] = useState('');
  const [minOrderValue, setMinOrderValue] = useState('');
  const [maxDiscountAmount, setMaxDiscountAmount] = useState('');
  const [expiryDate, setExpiryDate] = useState('');
  const [maxUses, setMaxUses] = useState('');
  const [description, setDescription] = useState('');
  const [isActive, setIsActive] = useState(true);

  const load = async () => {
    setCoupons(await api.get<CouponRow[]>('/coupons'));
  };

  useEffect(() => {
    void load();
  }, []);

  const nowTs = Date.now();
  const isExpired = (c: CouponRow) => Boolean(c.expiryUtc && new Date(c.expiryUtc).getTime() < nowTs);

  const filteredCoupons = useMemo(() => {
    const q = search.trim().toLowerCase();
    return coupons.filter((c) => {
      const exp = isExpired(c);
      if (statusFilter === 'active' && (!c.isActive || exp)) return false;
      if (statusFilter === 'inactive' && c.isActive) return false;
      if (statusFilter === 'expired' && !exp) return false;
      if (!q) return true;
      return c.code.toLowerCase().includes(q) || (c.description ?? '').toLowerCase().includes(q);
    });
  }, [coupons, search, statusFilter]);

  const totalUses = useMemo(() => coupons.reduce((acc, c) => acc + c.usedCount, 0), [coupons]);
  const activeCount = useMemo(() => coupons.filter((c) => c.isActive && !isExpired(c)).length, [coupons]);

  const openCreate = () => {
    setEditing(null);
    setCode('');
    setDiscountKind('Percent');
    setDiscountValue('');
    setMinOrderValue('');
    setMaxDiscountAmount('');
    setExpiryDate('');
    setMaxUses('');
    setDescription('');
    setIsActive(true);
    setModalOpen(true);
  };

  const openEdit = (c: CouponRow) => {
    setEditing(c);
    setCode(c.code);
    setDiscountKind(c.discountKind === 'Fixed' ? 'Fixed' : 'Percent');
    setDiscountValue(String(c.discountValue));
    setMinOrderValue(c.minOrderValue != null ? String(c.minOrderValue) : '');
    setMaxDiscountAmount(c.maxDiscountAmount != null ? String(c.maxDiscountAmount) : '');
    setExpiryDate(c.expiryUtc ? c.expiryUtc.slice(0, 10) : '');
    setMaxUses(c.maxUses != null ? String(c.maxUses) : '');
    setDescription(c.description ?? '');
    setIsActive(c.isActive);
    setModalOpen(true);
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    const payload = {
      code,
      discountKind,
      discountValue: Number(discountValue),
      minOrderValue: minOrderValue ? Number(minOrderValue) : null,
      maxDiscountAmount: maxDiscountAmount ? Number(maxDiscountAmount) : null,
      expiryUtc: expiryDate ? new Date(`${expiryDate}T23:59:59Z`).toISOString() : null,
      maxUses: maxUses ? Number(maxUses) : null,
      description: description || null,
      isActive,
    };
    try {
      if (editing) await api.put(`/coupons/${editing.id}`, payload);
      else await api.post('/coupons', payload);
      toast.success(t('common.save'));
      setModalOpen(false);
      void load();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Failed');
    }
  };

  const toggle = async (c: CouponRow) => {
    await api.patch(`/coupons/${c.id}/toggle`);
    void load();
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    await api.del(`/coupons/${deleteTarget.id}`);
    toast.success(t('common.delete'));
    setDeleteTarget(null);
    void load();
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-5)' }}>
      <PageHeader
        title={t('nav.coupons')}
        description="إنشاء وإدارة أكواد الخصم الترويجية لاستخدامها في شاشة الكاشير"
        actions={<Button icon={<Plus size={16} />} onClick={openCreate}>إضافة كوبون</Button>}
      />

      <div className="grid-stats">
        <StatCard label="إجمالي الكوبونات" value={coupons.length} icon={<TicketPercent size={18} />} />
        <StatCard label="الكوبونات النشطة" value={activeCount} tone="success" icon={<CheckCircle2 size={18} />} />
        <StatCard label="إجمالي مرات الاستخدام" value={totalUses} tone="info" icon={<TrendingUp size={18} />} />
      </div>

      <Card>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-3)', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {[
              { id: 'all', label: 'الكل' },
              { id: 'active', label: 'نشط' },
              { id: 'inactive', label: 'معطل' },
              { id: 'expired', label: 'منتهي الصلاحية' },
            ].map((s) => (
              <Button
                key={s.id}
                size="sm"
                variant={statusFilter === s.id ? 'primary' : 'secondary'}
                onClick={() => setStatusFilter(s.id as typeof statusFilter)}
              >
                {s.label}
              </Button>
            ))}
          </div>
          <div style={{ minWidth: 230 }}>
            <SearchInput placeholder="ابحث بكود الكوبون..." value={search} onChange={setSearch} />
          </div>
        </div>
      </Card>

      <Card flush>
        <Table
          data={filteredCoupons}
          rowKey={(c) => c.id}
          emptyIcon={<TicketPercent size={24} />}
          columns={[
            { key: 'code', header: 'الكود', render: (c) => <Badge tone="accent"><span className="ltr">{c.code}</span></Badge> },
            {
              key: 'val',
              header: 'قيمة الخصم',
              render: (c) => (
                <strong className="num">
                  {c.discountKind === 'Percent' ? `${c.discountValue}%` : formatMoney(c.discountValue)}
                </strong>
              ),
            },
            { key: 'min', header: 'حد أدنى', render: (c) => <span className="num">{c.minOrderValue ? formatMoney(c.minOrderValue) : '—'}</span> },
            { key: 'uses', header: 'الاستخدام', render: (c) => <span className="num">{c.usedCount} / {c.maxUses ?? '∞'}</span> },
            { key: 'exp', header: 'الانتهاء', render: (c) => c.expiryUtc ? formatDate(c.expiryUtc) : 'مفتوح' },
            { key: 'st', header: t('common.status'), render: (c) => <Badge tone={c.isActive ? 'success' : 'danger'}>{c.isActive ? t('common.active') : t('common.inactive')}</Badge> },
            {
              key: 'act',
              header: t('common.actions'),
              render: (c) => (
                <div style={{ display: 'flex', gap: 6 }}>
                  <Button size="sm" variant="secondary" onClick={() => void toggle(c)}><Power size={14} /></Button>
                  <Button size="sm" variant="secondary" onClick={() => openEdit(c)}><Edit2 size={14} /></Button>
                  <Button size="sm" variant="ghost" onClick={() => setDeleteTarget(c)}><Trash2 size={14} /></Button>
                </div>
              ),
            },
          ]}
        />
      </Card>

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={editing ? 'تعديل كوبون' : 'إضافة كوبون خصم'}>
        <form onSubmit={save} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          <div className="grid-2">
            <Field label="كود الكوبون" required>
              <Input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} className="ltr" required />
            </Field>
            <Field label="نوع الخصم">
              <Select value={discountKind} onChange={(e) => setDiscountKind(e.target.value as 'Percent' | 'Fixed')}>
                <option value="Percent">نسبة مئوية (%)</option>
                <option value="Fixed">مبلغ ثابت ({t('common.egp')})</option>
              </Select>
            </Field>
            <Field label="قيمة الخصم" required>
              <Input type="number" step="0.01" value={discountValue} onChange={(e) => setDiscountValue(e.target.value)} className="ltr" required />
            </Field>
            <Field label="حد أدنى للطلب">
              <Input type="number" step="0.01" value={minOrderValue} onChange={(e) => setMinOrderValue(e.target.value)} className="ltr" />
            </Field>
            <Field label="أقصى خصم (للنسبة المئوية)">
              <Input type="number" step="0.01" value={maxDiscountAmount} onChange={(e) => setMaxDiscountAmount(e.target.value)} className="ltr" />
            </Field>
            <Field label="الحد الأقصى لعدد الاستخدامات">
              <Input type="number" value={maxUses} onChange={(e) => setMaxUses(e.target.value)} className="ltr" />
            </Field>
          </div>
          <Field label="تاريخ الانتهاء">
            <Input type="date" value={expiryDate} onChange={(e) => setExpiryDate(e.target.value)} className="ltr" />
          </Field>
          <Field label="الوصف">
            <Input value={description} onChange={(e) => setDescription(e.target.value)} />
          </Field>
          <Switch label="الكوبون نشط" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} />
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button variant="secondary" type="button" onClick={() => setModalOpen(false)}>{t('common.cancel')}</Button>
            <Button type="submit">{t('common.save')}</Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={confirmDelete}
        title="حذف الكوبون"
        message={`هل تريد حذف الكوبون "${deleteTarget?.code}"؟`}
        danger
      />
    </div>
  );
}
