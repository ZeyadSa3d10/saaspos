import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Building2,
  Edit2,
  Monitor,
  Percent,
  Plus,
  Printer,
  ShoppingBag,
  Store,
  ToggleLeft,
  ToggleRight,
  Trash2,
  Users,
  Utensils,
} from 'lucide-react';
import { ApiError, api } from '@/api/client';
import { useAuth } from '@/auth/AuthContext';
import { useT } from '@/i18n';
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  Field,
  Input,
  Modal,
  PageHeader,
  PasswordInput,
  SearchInput,
  Select,
  StatCard,
  Switch,
  useToast,
} from '@/ui';

interface BranchRow {
  id: string;
  name: string;
  code: string;
  kind: string;
  role: string;
  serviceType: string;
  hasKitchenPrinter: boolean;
  servicePercent?: number | null;
  taxPercent?: number | null;
  parentBranchId?: string | null;
  cashierBranchId?: string | null;
  receiptHeader?: string | null;
  receiptFooter?: string | null;
  address?: string | null;
  phone?: string | null;
  isActive: boolean;
  tablesCount: number;
  posStationsCount: number;
  usersCount: number;
}

const SYSTEM_PRESETS = [
  { key: 'restaurant', label: 'مطاعم / كافيهات', defaultKind: 'Restaurant', serviceType: 'TableService', printer: true },
  { key: 'retail', label: 'سوبرماركت / متجر', defaultKind: 'Supermarket', serviceType: 'CounterSale', printer: false },
  { key: 'vitrine', label: 'باترينة / حلواني', defaultKind: 'Patisserie', serviceType: 'CounterSale', printer: false },
  { key: 'butchery', label: 'جزارة', defaultKind: 'Butchery', serviceType: 'CounterSale', printer: false },
  { key: 'central', label: 'سنترال / صيانة', defaultKind: 'Central', serviceType: 'CounterSale', printer: false },
  { key: 'supply', label: 'مخزن توريد', defaultKind: 'Warehouse', serviceType: 'CounterSale', printer: false },
] as const;

const ROLE_OPTIONS = [
  { value: 'Independent', label: 'منفذ مستقل' },
  { value: 'Main', label: 'منفذ رئيسي' },
  { value: 'Sub', label: 'منفذ فرعي' },
  { value: 'CashierScreen', label: 'شاشة كاشير' },
];

const KIND_LABELS: Record<string, string> = {
  Restaurant: 'مطعم',
  Cafe: 'كافيه',
  Supermarket: 'سوبرماركت',
  Shop: 'متجر',
  CallCenter: 'كول سنتر',
  Patisserie: 'باترينة / حلواني',
  Butchery: 'جزارة',
  Central: 'سنترال / صيانة',
  Warehouse: 'مخزن توريد',
};

const ROLE_LABELS: Record<string, string> = {
  Independent: 'منفذ مستقل',
  Main: 'منفذ رئيسي',
  Sub: 'منفذ فرعي',
  CashierScreen: 'شاشة كاشير',
};

export function BranchesPage() {
  const { t } = useT();
  const { refreshMe } = useAuth();
  const toast = useToast();
  const nav = useNavigate();

  const [branches, setBranches] = useState<BranchRow[]>([]);
  const [search, setSearch] = useState('');
  const [kindFilter, setKindFilter] = useState('');

  // Add/Edit Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<BranchRow | null>(null);
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [kind, setKind] = useState('Restaurant');
  const [role, setRole] = useState('Independent');
  const [serviceType, setServiceType] = useState('TableService');
  const [hasKitchenPrinter, setHasKitchenPrinter] = useState(true);
  const [servicePercent, setServicePercent] = useState('12');
  const [taxPercent, setTaxPercent] = useState('14');
  const [parentBranchId, setParentBranchId] = useState('');
  const [cashierBranchId, setCashierBranchId] = useState('');
  const [address, setAddress] = useState('');
  const [phone, setPhone] = useState('');
  const [receiptHeader, setReceiptHeader] = useState('');
  const [receiptFooter, setReceiptFooter] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [cashierUserName, setCashierUserName] = useState('');
  const [cashierPassword, setCashierPassword] = useState('');
  const [kitchenUserName, setKitchenUserName] = useState('');
  const [kitchenPassword, setKitchenPassword] = useState('');
  const [saving, setSaving] = useState(false);

  // Bulk Tables Modal
  const [tablesBranch, setTablesBranch] = useState<BranchRow | null>(null);
  const [tablesCount, setTablesCount] = useState('10');
  const [tablesSection, setTablesSection] = useState('الصالة الرئيسية');
  const [tablesCapacity, setTablesCapacity] = useState('4');
  const [addingTables, setAddingTables] = useState(false);

  // Delete Confirm
  const [deleteTarget, setDeleteTarget] = useState<BranchRow | null>(null);

  const load = async () => {
    setBranches(await api.get<BranchRow[]>('/branches'));
  };

  useEffect(() => {
    void load();
  }, []);

  const filtered = useMemo(() => {
    return branches.filter((b) => {
      if (kindFilter && b.kind !== kindFilter) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        return b.name.toLowerCase().includes(q) || b.code.toLowerCase().includes(q) || (b.address?.toLowerCase().includes(q) ?? false);
      }
      return true;
    });
  }, [branches, kindFilter, search]);

  const systemOfKind = (k: string) => {
    if (k === 'Patisserie') return 'vitrine';
    if (k === 'Butchery') return 'butchery';
    if (k === 'Central') return 'central';
    if (k === 'Warehouse') return 'supply';
    if (k === 'Supermarket' || k === 'Shop') return 'retail';
    return 'restaurant';
  };

  const openCreate = () => {
    setEditing(null);
    setName('');
    setCode(`BR${branches.length + 1}`);
    setKind('Restaurant');
    setRole('Independent');
    setServiceType('TableService');
    setHasKitchenPrinter(true);
    setServicePercent('12');
    setTaxPercent('14');
    setParentBranchId('');
    setCashierBranchId('');
    setAddress('');
    setPhone('');
    setReceiptHeader('');
    setReceiptFooter('');
    setIsActive(true);
    setCashierUserName('');
    setCashierPassword('');
    setKitchenUserName('');
    setKitchenPassword('');
    setModalOpen(true);
  };

  const openEdit = (b: BranchRow) => {
    setEditing(b);
    setName(b.name);
    setCode(b.code);
    setKind(b.kind);
    setRole(b.role ?? 'Independent');
    setServiceType(b.serviceType ?? 'TableService');
    setHasKitchenPrinter(b.hasKitchenPrinter ?? true);
    setServicePercent(b.servicePercent != null ? String(b.servicePercent) : '');
    setTaxPercent(b.taxPercent != null ? String(b.taxPercent) : '');
    setParentBranchId(b.parentBranchId ?? '');
    setCashierBranchId(b.cashierBranchId ?? '');
    setAddress(b.address ?? '');
    setPhone(b.phone ?? '');
    setReceiptHeader(b.receiptHeader ?? '');
    setReceiptFooter(b.receiptFooter ?? '');
    setIsActive(b.isActive);
    setCashierUserName('');
    setCashierPassword('');
    setKitchenUserName('');
    setKitchenPassword('');
    setModalOpen(true);
  };

  const selectSystemPreset = (preset: (typeof SYSTEM_PRESETS)[number]) => {
    setKind(preset.defaultKind);
    setServiceType(preset.serviceType);
    setHasKitchenPrinter(preset.printer);
    if (preset.serviceType === 'CounterSale') {
      setServicePercent('0');
    }
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    const payload = {
      name,
      code,
      kind,
      role,
      serviceType,
      hasKitchenPrinter,
      servicePercent: servicePercent.trim() === '' ? null : Number(servicePercent),
      taxPercent: taxPercent.trim() === '' ? null : Number(taxPercent),
      parentBranchId: role === 'Sub' && parentBranchId ? parentBranchId : null,
      cashierBranchId: cashierBranchId || null,
      address: address || null,
      phone: phone || null,
      receiptHeader: receiptHeader || null,
      receiptFooter: receiptFooter || null,
      isActive,
      cashierUserName: cashierUserName.trim() || null,
      cashierPassword: cashierPassword.trim() || null,
      kitchenUserName: kitchenUserName.trim() || null,
      kitchenPassword: kitchenPassword.trim() || null,
    };
    try {
      if (editing) {
        await api.put(`/branches/${editing.id}`, payload);
      } else {
        await api.post('/branches', payload);
      }
      toast.success(t('common.save'));
      setModalOpen(false);
      void load();
      void refreshMe();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Failed');
    } finally {
      setSaving(false);
    }
  };

  const toggleStatus = async (b: BranchRow) => {
    try {
      await api.patch(`/branches/${b.id}/toggle`);
      toast.success(b.isActive ? 'تم إيقاف الفرع' : 'تم تفعيل الفرع');
      void load();
      void refreshMe();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Failed');
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await api.del(`/branches/${deleteTarget.id}`);
      toast.success(t('common.delete'));
      setDeleteTarget(null);
      void load();
      void refreshMe();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Failed');
    }
  };

  const submitBulkTables = async (e: FormEvent) => {
    e.preventDefault();
    if (!tablesBranch) return;
    setAddingTables(true);
    try {
      const res = await api.post<{ created: number }>(`/branches/${tablesBranch.id}/tables/bulk`, {
        count: Number(tablesCount),
        section: tablesSection || null,
        capacity: Number(tablesCapacity) || 4,
      });
      toast.success(`تم إضافة ${res.created} طاولة بنجاح لـ "${tablesBranch.name}"`);
      setTablesBranch(null);
      void load();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Failed');
    } finally {
      setAddingTables(false);
    }
  };

  const branchNameById = Object.fromEntries(branches.map((b) => [b.id, b.name]));

  const openBranchDashboard = (b: BranchRow) => {
    if (b.kind === 'Central') nav('/app/maintenance');
    else if (b.kind === 'Warehouse') nav('/app/vouchers');
    else nav('/app/orders');
  };

  const branchBtnLabel = (b: BranchRow) => {
    if (b.kind === 'Central') return 'لوحة السنترال';
    if (b.kind === 'Warehouse') return 'لوحة المخزن';
    return 'فواتير المنفذ';
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-5)' }}>
      <PageHeader
        title="إدارة المنافذ والفروع"
        description="التحكم في المطاعم والكافيهات ونقاط البيع والمخازن، وضبط الخدمة والضريبة وطابعات المطبخ والطاولات وحسابات الكاشير"
        actions={
          <div style={{ display: 'flex', gap: 8 }}>
            <Link to="/app/pos-stations">
              <Button variant="secondary" icon={<Monitor size={16} />}>نقاط البيع (POS)</Button>
            </Link>
            <Button icon={<Plus size={16} />} onClick={openCreate}>منفذ جديد</Button>
          </div>
        }
      />

      <div className="grid-kpi">
        <StatCard label="إجمالي الفروع والمنافذ" value={branches.length} icon={<Store size={18} />} tone="accent" />
        <StatCard label="فروع نشطة" value={branches.filter((b) => b.isActive).length} tone="success" />
        <StatCard label="إجمالي نقاط البيع" value={branches.reduce((s, b) => s + b.posStationsCount, 0)} icon={<Monitor size={18} />} tone="info" />
        <StatCard label="إجمالي الطاولات" value={branches.reduce((s, b) => s + b.tablesCount, 0)} icon={<Utensils size={18} />} tone="warning" />
      </div>

      <Card>
        <div style={{ display: 'flex', gap: 'var(--space-3)', flexWrap: 'wrap' }}>
          <div style={{ flex: 1, minWidth: 220 }}>
            <SearchInput value={search} onChange={setSearch} placeholder="ابحث باسم الفرع أو الكود أو العنوان..." />
          </div>
          <div style={{ minWidth: 200 }}>
            <Select value={kindFilter} onChange={(e) => setKindFilter(e.target.value)}>
              <option value="">كل أنواع المنافذ</option>
              {Object.entries(KIND_LABELS).map(([k, lbl]) => (
                <option key={k} value={k}>{lbl}</option>
              ))}
            </Select>
          </div>
        </div>
      </Card>

      <div className="grid-3">
        {filtered.map((b) => (
          <Card
            key={b.id}
            title={
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                {b.role === 'CashierScreen' ? <Monitor size={18} /> : <Building2 size={18} />}
                <span>{b.name}</span>
              </div>
            }
            subtitle={<span className="ltr">{b.code}</span>}
            actions={
              <button
                type="button"
                onClick={() => void toggleStatus(b)}
                title={b.isActive ? 'إيقاف الفرع' : 'تفعيل الفرع'}
                style={{
                  background: 'transparent',
                  border: 'none',
                  cursor: 'pointer',
                  color: b.isActive ? 'var(--success-text)' : 'var(--text-3)',
                  display: 'inline-flex',
                  alignItems: 'center',
                }}
              >
                {b.isActive ? <ToggleRight size={30} /> : <ToggleLeft size={30} />}
              </button>
            }
            footer={
              <div style={{ display: 'flex', gap: 6, width: '100%', flexWrap: 'wrap' }}>
                <Button size="sm" variant="primary" icon={<ShoppingBag size={14} />} onClick={() => openBranchDashboard(b)} style={{ flex: 1 }}>
                  {branchBtnLabel(b)}
                </Button>
                {b.serviceType === 'TableService' && b.role !== 'CashierScreen' && (
                  <Button
                    size="sm"
                    variant="soft"
                    onClick={() => {
                      setTablesBranch(b);
                      setTablesCount('10');
                    }}
                    title="إضافة طاولات لهذا المطعم"
                  >
                    + طاولات
                  </Button>
                )}
                <Button size="sm" variant="secondary" icon={<Edit2 size={14} />} onClick={() => openEdit(b)}>
                  {t('common.edit')}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setDeleteTarget(b)} title="حذف الفرع">
                  <Trash2 size={14} />
                </Button>
              </div>
            }
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 'var(--text-sm)' }}>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <Badge tone="accent">{KIND_LABELS[b.kind] ?? b.kind}</Badge>
                <Badge tone="neutral">{ROLE_LABELS[b.role] ?? b.role}</Badge>
                <Badge tone="info">{b.serviceType === 'CounterSale' ? 'بيع كاونتر (سريع)' : 'خدمة طاولات'}</Badge>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--text-2)', paddingTop: 6, borderTop: '1px solid var(--border)' }}>
                <span><Printer size={13} style={{ display: 'inline', marginInlineEnd: 4 }} />طابعة المطبخ:</span>
                <strong style={{ color: b.hasKitchenPrinter ? 'var(--success-text)' : 'var(--text-3)' }}>
                  {b.hasKitchenPrinter ? 'مفعلة' : 'غير مفعلة'}
                </strong>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--text-2)' }}>
                <span><Percent size={13} style={{ display: 'inline', marginInlineEnd: 4 }} />الخدمة / الضريبة:</span>
                <strong className="num">
                  {b.servicePercent != null ? `${b.servicePercent}%` : 'افتراضي'} / {b.taxPercent != null ? `${b.taxPercent}%` : 'افتراضي'}
                </strong>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--text-2)', fontSize: 'var(--text-xs)' }}>
                <span><Monitor size={12} style={{ display: 'inline', marginInlineEnd: 4 }} />نقاط البيع: <strong className="num">{b.posStationsCount}</strong></span>
                <span><Utensils size={12} style={{ display: 'inline', marginInlineEnd: 4 }} />الطاولات: <strong className="num">{b.tablesCount}</strong></span>
                <span><Users size={12} style={{ display: 'inline', marginInlineEnd: 4 }} />الموظفين: <strong className="num">{b.usersCount}</strong></span>
              </div>

              {b.parentBranchId && (
                <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--text-3)', fontSize: 'var(--text-xs)' }}>
                  <span>المنفذ الرئيسي:</span>
                  <strong>{branchNameById[b.parentBranchId] ?? '—'}</strong>
                </div>
              )}
              {b.cashierBranchId && (
                <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--text-3)', fontSize: 'var(--text-xs)' }}>
                  <span>شاشة الكاشير:</span>
                  <strong>{branchNameById[b.cashierBranchId] ?? '—'}</strong>
                </div>
              )}
              {b.address && <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-3)' }}>{b.address}</div>}
            </div>
          </Card>
        ))}
      </div>

      {/* Add / Edit Branch Modal (Gazala Mall Layout) */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `تعديل الفرع: ${editing.name}` : 'إضافة فرع / منفذ جديد'}
        size="lg"
      >
        <form onSubmit={save} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
          <div className="grid-2">
            <Field label="اسم الفرع / المنفذ" required>
              <Input
                placeholder="مثال: كافيه التجمع / مطعم مشويات"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </Field>
            <Field label="كود الفرع" required hint="مثال: MAD, ZAM, VIT">
              <Input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} className="ltr" required />
            </Field>
          </div>

          {/* System Preset Buttons (Gazala Style) */}
          <Field label="النظام الخاص بالمنفذ">
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: 8 }}>
              {SYSTEM_PRESETS.map((p) => {
                const selected = systemOfKind(kind) === p.key;
                return (
                  <button
                    key={p.key}
                    type="button"
                    onClick={() => selectSystemPreset(p)}
                    style={{
                      padding: '10px 8px',
                      borderRadius: 'var(--radius-sm)',
                      border: `1px solid ${selected ? 'var(--accent)' : 'var(--border)'}`,
                      background: selected ? 'var(--accent)' : 'var(--bg-subtle)',
                      color: selected ? '#fff' : 'var(--text-1)',
                      fontWeight: 700,
                      fontSize: 'var(--text-xs)',
                      cursor: 'pointer',
                    }}
                  >
                    {p.label}
                  </button>
                );
              })}
            </div>
          </Field>

          <div className="grid-2">
            <Field label="النوع الدقيق">
              <Select value={kind} onChange={(e) => setKind(e.target.value)}>
                {Object.entries(KIND_LABELS).map(([k, lbl]) => (
                  <option key={k} value={k}>{lbl}</option>
                ))}
              </Select>
            </Field>
            <Field label="نوع المنفذ (الهيكل)">
              <Select value={role} onChange={(e) => setRole(e.target.value)}>
                {ROLE_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>{o.label}</option>
                ))}
              </Select>
            </Field>
          </div>

          {role === 'Sub' && (
            <Field label="المنفذ الرئيسي التابع له">
              <Select value={parentBranchId} onChange={(e) => setParentBranchId(e.target.value)}>
                <option value="">-- اختر المنفذ الرئيسي --</option>
                {branches.filter((b) => b.id !== editing?.id).map((b) => (
                  <option key={b.id} value={b.id}>{b.name}</option>
                ))}
              </Select>
            </Field>
          )}

          {role !== 'CashierScreen' && (
            <Field label="شاشة الكاشير التابع لها (اختياري)" hint="للمنافذ التي تشترك في شاشة كاشير واحدة">
              <Select value={cashierBranchId} onChange={(e) => setCashierBranchId(e.target.value)}>
                <option value="">-- بدون ارتباط (كاشير مستقل) --</option>
                {branches.filter((b) => b.id !== editing?.id && b.role === 'CashierScreen').map((b) => (
                  <option key={b.id} value={b.id}>{b.name}</option>
                ))}
              </Select>
            </Field>
          )}

          {role !== 'CashierScreen' && (
            <>
              <Field label="طبيعة الخدمة والبيع">
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  {[
                    { val: 'TableService', label: 'خدمة طاولات وحساب مفتوح' },
                    { val: 'CounterSale', label: 'بيع كاونتر مباشر (سريع)' },
                  ].map((s) => {
                    const active = serviceType === s.val;
                    return (
                      <button
                        key={s.val}
                        type="button"
                        onClick={() => setServiceType(s.val)}
                        style={{
                          padding: '10px 12px',
                          borderRadius: 'var(--radius-sm)',
                          border: `1px solid ${active ? 'var(--accent)' : 'var(--border)'}`,
                          background: active ? 'var(--accent)' : 'var(--bg-subtle)',
                          color: active ? '#fff' : 'var(--text-1)',
                          fontWeight: 700,
                          fontSize: 'var(--text-xs)',
                          cursor: 'pointer',
                        }}
                      >
                        {s.label}
                      </button>
                    );
                  })}
                </div>
              </Field>

              <div className="grid-2">
                <Field label="نسبة الخدمة (% Service)" hint="اتركه فارغًا لاستخدام إعداد الشركة">
                  <Input type="number" step="0.5" min="0" max="100" value={servicePercent} onChange={(e) => setServicePercent(e.target.value)} className="ltr" />
                </Field>
                <Field label="نسبة ضريبة القيمة المضافة (% VAT)" hint="اتركه فارغًا لاستخدام إعداد الشركة">
                  <Input type="number" step="0.5" min="0" max="100" value={taxPercent} onChange={(e) => setTaxPercent(e.target.value)} className="ltr" />
                </Field>
              </div>
            </>
          )}

          <div className="grid-2">
            <Field label="رقم الهاتف"><Input value={phone} onChange={(e) => setPhone(e.target.value)} className="ltr" /></Field>
            <Field label="العنوان"><Input value={address} onChange={(e) => setAddress(e.target.value)} /></Field>
            <Field label="ترويسة الفاتورة (اختياري)"><Input value={receiptHeader} onChange={(e) => setReceiptHeader(e.target.value)} /></Field>
            <Field label="تذييل الفاتورة (اختياري)"><Input value={receiptFooter} onChange={(e) => setReceiptFooter(e.target.value)} /></Field>
          </div>

          <div style={{ display: 'flex', gap: 'var(--space-6)', flexWrap: 'wrap' }}>
            {role !== 'CashierScreen' && (
              <Switch label="تفعيل طابعة المطبخ (Kitchen POS)" checked={hasKitchenPrinter} onChange={(e) => setHasKitchenPrinter(e.target.checked)} />
            )}
            <Switch label="فرع نشط ومتاح للعمل" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} />
          </div>

          {/* Direct Cashier & Kitchen Staff Creation (like Gazala Mall) */}
          <div style={{ padding: 'var(--space-3)', borderRadius: 'var(--radius-md)', background: 'var(--bg-subtle)', border: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ fontSize: 'var(--text-xs)', fontWeight: 700, color: 'var(--text-2)' }}>
              إنشاء حسابات مباشرة لهذا الفرع (اختياري — اتركها فارغة إذا لم ترد إضافة مستخدمين الآن)
            </div>
            <div className="grid-2">
              <Field label="اسم مستخدم الكاشير">
                <Input placeholder="مثال: cashier_zamalek" value={cashierUserName} onChange={(e) => setCashierUserName(e.target.value)} className="ltr" />
              </Field>
              <Field label="كلمة مرور الكاشير">
                <PasswordInput value={cashierPassword} onChange={(e) => setCashierPassword(e.target.value)} className="ltr" />
              </Field>
            </div>
            {hasKitchenPrinter && role !== 'CashierScreen' && (
              <div className="grid-2">
                <Field label="اسم مستخدم شاشة المطبخ">
                  <Input placeholder="مثال: kitchen_zamalek" value={kitchenUserName} onChange={(e) => setKitchenUserName(e.target.value)} className="ltr" />
                </Field>
                <Field label="كلمة مرور المطبخ">
                  <PasswordInput value={kitchenPassword} onChange={(e) => setKitchenPassword(e.target.value)} className="ltr" />
                </Field>
              </div>
            )}
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button variant="secondary" type="button" onClick={() => setModalOpen(false)}>{t('common.cancel')}</Button>
            <Button type="submit" loading={saving}>{editing ? 'حفظ التعديلات' : 'إضافة الفرع'}</Button>
          </div>
        </form>
      </Modal>

      {/* Bulk Add Tables Modal (Gazala Style) */}
      <Modal
        open={Boolean(tablesBranch)}
        onClose={() => setTablesBranch(null)}
        title={tablesBranch ? `إضافة طاولات: ${tablesBranch.name}` : ''}
        size="sm"
      >
        <form onSubmit={submitBulkTables} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          <Field label="عدد الطاولات المطلوب إضافتها دفعة واحدة" required hint="سيتم ترقيمها تلقائيًا بعد آخر طاولة بالفرع">
            <Input type="number" min={1} max={50} value={tablesCount} onChange={(e) => setTablesCount(e.target.value)} className="ltr" required />
          </Field>
          <div className="grid-2">
            <Field label="القسم / الصالة">
              <Input value={tablesSection} onChange={(e) => setTablesSection(e.target.value)} />
            </Field>
            <Field label="السعة (أشخاص)">
              <Input type="number" min={1} max={20} value={tablesCapacity} onChange={(e) => setTablesCapacity(e.target.value)} className="ltr" />
            </Field>
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button variant="secondary" type="button" onClick={() => setTablesBranch(null)}>{t('common.cancel')}</Button>
            <Button type="submit" loading={addingTables}>إنشاء الطاولات الآن</Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={confirmDelete}
        title="حذف الفرع"
        message={`هل أنت متأكد من حذف الفرع "${deleteTarget?.name}"؟`}
        danger
      />
    </div>
  );
}
