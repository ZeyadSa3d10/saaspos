import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Edit2, Monitor, Plus, Power, Store, Trash2 } from 'lucide-react';
import { ApiError, api } from '@/api/client';
import { useT } from '@/i18n';
import { Alert, Badge, Button, Card, ConfirmDialog, Field, Input, Modal, PageHeader, SearchInput, Select, StatCard, Switch, useToast } from '@/ui';

interface PosStationRow {
  id: string;
  branchId: string;
  branchName: string;
  name: string;
  code: string;
  cashierPrinterName?: string | null;
  kitchenPrinterName?: string | null;
  receiptCopies: number;
  kitchenCopies: number;
  isActive: boolean;
  activeShiftId?: string | null;
  activeCashierName?: string | null;
}

export function PosStationsPage() {
  const { t } = useT();
  const toast = useToast();
  const navigate = useNavigate();

  const [stations, setStations] = useState<PosStationRow[]>([]);
  const [branches, setBranches] = useState<Array<{ id: string; name: string; role?: string }>>([]);
  const [branchFilter, setBranchFilter] = useState('');
  const [search, setSearch] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<PosStationRow | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<PosStationRow | null>(null);

  const [branchId, setBranchId] = useState('');
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [cashierPrinterName, setCashierPrinterName] = useState('');
  const [kitchenPrinterName, setKitchenPrinterName] = useState('');
  const [receiptCopies, setReceiptCopies] = useState('1');
  const [kitchenCopies, setKitchenCopies] = useState('1');
  const [isActive, setIsActive] = useState(true);

  const load = async () => {
    const [st, br] = await Promise.all([
      api.get<PosStationRow[]>('/pos-stations'),
      api.get<Array<{ id: string; name: string; role?: string }>>('/branches'),
    ]);
    setStations(st);
    setBranches(br);
    if (br[0] && !branchId) setBranchId(br[0].id);
  };

  const cashierScreens = useMemo(() => branches.filter((b) => b.role === 'CashierScreen'), [branches]);

  useEffect(() => {
    void load();
  }, []);

  const filtered = useMemo(() => {
    return stations.filter((s) => {
      if (branchFilter && s.branchId !== branchFilter) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        return s.name.toLowerCase().includes(q) || s.code.toLowerCase().includes(q) || s.branchName.toLowerCase().includes(q);
      }
      return true;
    });
  }, [stations, branchFilter, search]);

  const openCreate = () => {
    setEditing(null);
    setBranchId(branches[0]?.id ?? '');
    setName('');
    setCode('');
    setCashierPrinterName('');
    setKitchenPrinterName('');
    setReceiptCopies('1');
    setKitchenCopies('1');
    setIsActive(true);
    setModalOpen(true);
  };

  const openEdit = (s: PosStationRow) => {
    setEditing(s);
    setBranchId(s.branchId);
    setName(s.name);
    setCode(s.code);
    setCashierPrinterName(s.cashierPrinterName ?? '');
    setKitchenPrinterName(s.kitchenPrinterName ?? '');
    setReceiptCopies(String(s.receiptCopies ?? 1));
    setKitchenCopies(String(s.kitchenCopies ?? 1));
    setIsActive(s.isActive);
    setModalOpen(true);
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    const payload = {
      branchId,
      name,
      code,
      cashierPrinterName: cashierPrinterName || null,
      kitchenPrinterName: kitchenPrinterName || null,
      receiptCopies: Number(receiptCopies) || 1,
      kitchenCopies: Number(kitchenCopies) || 1,
      isActive,
    };
    try {
      if (editing) {
        await api.put(`/pos-stations/${editing.id}`, payload);
      } else {
        await api.post('/pos-stations', payload);
      }
      toast.success(t('common.save'));
      setModalOpen(false);
      void load();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Failed');
    }
  };

  const toggle = async (s: PosStationRow) => {
    await api.patch(`/pos-stations/${s.id}/toggle`);
    toast.success(t('common.save'));
    void load();
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    await api.del(`/pos-stations/${deleteTarget.id}`);
    toast.success(t('common.delete'));
    setDeleteTarget(null);
    void load();
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-5)' }}>
      <PageHeader
        title={t('nav.posStations')}
        description="إضافة وإدارة نقاط البيع وشاشات الكاشير والطابعات لكل فرع"
        actions={<Button icon={<Plus size={16} />} onClick={openCreate}>إضافة نقطة بيع</Button>}
      />

      <div className="grid-kpi">
        <StatCard label="إجمالي نقاط البيع" value={stations.length} icon={<Monitor size={18} />} tone="accent" />
        <StatCard label="نقاط نشطة" value={stations.filter((s) => s.isActive).length} tone="success" />
        <StatCard label="ورديات مفتوحة الآن" value={stations.filter((s) => s.activeShiftId).length} tone="info" />
        <StatCard label="شاشات كاشير موحدة" value={cashierScreens.length} icon={<Store size={18} />} tone="warning" />
      </div>

      {cashierScreens.length > 0 && (
        <Alert tone="info" title={`شاشات الكاشير المجمّعة (${cashierScreens.length})`}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 6, alignItems: 'center' }}>
            {cashierScreens.map((cs) => (
              <Badge key={cs.id} tone="accent">{cs.name}</Badge>
            ))}
            <Button size="sm" variant="ghost" onClick={() => navigate('/app/branches')}>
              إدارة شاشات الكاشير من المنافذ
            </Button>
          </div>
        </Alert>
      )}

      <Card>
        <div style={{ display: 'flex', gap: 'var(--space-3)', flexWrap: 'wrap' }}>
          <div style={{ flex: 1, minWidth: 220 }}>
            <SearchInput value={search} onChange={setSearch} placeholder={t('common.search')} />
          </div>
          <div style={{ minWidth: 200 }}>
            <Select value={branchFilter} onChange={(e) => setBranchFilter(e.target.value)}>
              <option value="">كل الفروع</option>
              {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </Select>
          </div>
        </div>
      </Card>

      <div className="grid-3">
        {filtered.map((s) => (
          <Card
            key={s.id}
            title={
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Monitor size={18} />
                <span>{s.name}</span>
              </div>
            }
            subtitle={<span className="ltr">{s.code} • {s.branchName}</span>}
            actions={<Badge tone={s.isActive ? 'success' : 'danger'} dot>{s.isActive ? t('common.active') : t('common.inactive')}</Badge>}
            footer={
              <div style={{ display: 'flex', gap: 6, width: '100%', flexWrap: 'wrap' }}>
                <Button size="sm" variant="secondary" icon={<Power size={14} />} onClick={() => void toggle(s)}>
                  {s.isActive ? 'إيقاف' : 'تفعيل'}
                </Button>
                <Button size="sm" variant="secondary" icon={<Edit2 size={14} />} onClick={() => openEdit(s)}>
                  {t('common.edit')}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setDeleteTarget(s)}>
                  <Trash2 size={14} />
                </Button>
              </div>
            }
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 'var(--text-sm)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: 'var(--text-3)' }}>حالة الوردية:</span>
                {s.activeCashierName ? (
                  <Badge tone="info" dot>مفتوحة — {s.activeCashierName}</Badge>
                ) : (
                  <Badge tone="neutral">متاحة</Badge>
                )}
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--text-2)' }}>
                <span>طابعة الكاشير:</span>
                <span className="ltr">{s.cashierPrinterName || 'الافتراضية'}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--text-2)' }}>
                <span>طابعة المطبخ:</span>
                <span className="ltr">{s.kitchenPrinterName || 'الافتراضية'}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--text-3)', fontSize: 'var(--text-xs)' }}>
                <span>نسخ الإيصال / المطبخ:</span>
                <span className="num">{s.receiptCopies} / {s.kitchenCopies}</span>
              </div>
            </div>
          </Card>
        ))}
      </div>

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={editing ? 'تعديل نقطة بيع' : 'إضافة نقطة بيع جديدة'}>
        <form onSubmit={save} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          <Field label="الفرع التابع له" required>
            <Select value={branchId} onChange={(e) => setBranchId(e.target.value)} required>
              {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </Select>
          </Field>
          <div className="grid-2">
            <Field label="اسم نقطة البيع" required hint="مثال: كاشير الصالة 1">
              <Input value={name} onChange={(e) => setName(e.target.value)} required />
            </Field>
            <Field label="كود الجهاز" required hint="مثال: MAD-POS1">
              <Input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} className="ltr" required />
            </Field>
            <Field label="طابعة الكاشير">
              <Input value={cashierPrinterName} onChange={(e) => setCashierPrinterName(e.target.value)} placeholder="XP-80C" className="ltr" />
            </Field>
            <Field label="طابعة المطبخ">
              <Input value={kitchenPrinterName} onChange={(e) => setKitchenPrinterName(e.target.value)} placeholder="KITCHEN-1" className="ltr" />
            </Field>
            <Field label="نسخ إيصال الكاشير">
              <Input type="number" min={1} max={5} value={receiptCopies} onChange={(e) => setReceiptCopies(e.target.value)} className="ltr" />
            </Field>
            <Field label="نسخ تذكرة المطبخ">
              <Input type="number" min={1} max={5} value={kitchenCopies} onChange={(e) => setKitchenCopies(e.target.value)} className="ltr" />
            </Field>
          </div>
          <Switch label="نقطة البيع نشطة" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} />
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
        title="حذف نقطة البيع"
        message={`هل أنت متأكد من حذف "${deleteTarget?.name}"؟`}
        danger
      />
    </div>
  );
}
