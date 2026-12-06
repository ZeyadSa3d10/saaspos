import { useEffect, useState, type FormEvent } from 'react';
import {
  Building2,
  DatabaseBackup,
  Download,
  ExternalLink,
  Printer,
  Save,
  Settings,
  Store,
} from 'lucide-react';
import { ApiError, api } from '@/api/client';
import {
  Alert,
  Badge,
  Button,
  Card,
  Field,
  Input,
  PageHeader,
  Select,
  Switch,
  Tabs,
  useToast,
} from '@/ui';

interface SettingsDto {
  code: string;
  name: string;
  phone?: string;
  servicePercent: number;
  taxPercent: number;
  taxOnService: boolean;
  pricesIncludeTax: boolean;
  vodafoneCashNumber?: string;
  instaPayAddress?: string;
  paymentAccountName?: string;
  storeEnabled: boolean;
  storeOpen: boolean;
  storeTagline?: string;
  storeBranchId?: string;
  autoApproveOnlineOrders: boolean;
  startBeforePaymentVerified: boolean;
  maxDiscountPercentWithoutSupervisor: number;
}

export interface ReceiptPrintSettings {
  brandName: string;
  headerMessage: string;
  footerLine1: string;
  footerLine2: string;
  paperWidth: '80mm' | '58mm';
  fontSize: 'sm' | 'md';
  showQr: boolean;
  kitchenTitle: string;
  kitchenHeader: string;
  showTable: boolean;
  showCustomer: boolean;
}

const DEFAULT_RECEIPT_SETTINGS: ReceiptPrintSettings = {
  brandName: '',
  headerMessage: 'أهلاً بكم — فاتورة ضريبية مبسطة',
  footerLine1: 'شكراً لزيارتكم ونتمنى لكم يوماً سعيداً',
  footerLine2: 'الأسعار تشمل الخدمة والضريبة المطبقة',
  paperWidth: '80mm',
  fontSize: 'sm',
  showQr: true,
  kitchenTitle: 'بون تحضير المطبخ',
  kitchenHeader: 'تنفيذ فوري حسب الأولوية',
  showTable: true,
  showCustomer: true,
};

function loadReceiptSettings(): ReceiptPrintSettings {
  try {
    const raw = localStorage.getItem('receipt_print_settings');
    if (!raw) return DEFAULT_RECEIPT_SETTINGS;
    return { ...DEFAULT_RECEIPT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_RECEIPT_SETTINGS;
  }
}

export function SettingsPage() {
  const toast = useToast();
  const [tab, setTab] = useState<'general' | 'receipts' | 'backup'>('general');
  const [s, setS] = useState<SettingsDto | null>(null);
  const [busy, setBusy] = useState(false);

  const [receipt, setReceipt] = useState<ReceiptPrintSettings>(() => loadReceiptSettings());
  const [backupCounts, setBackupCounts] = useState<Record<string, number> | null>(null);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    void api.get<SettingsDto>('/settings').then((res) => {
      setS(res);
      setReceipt((prev) => ({
        ...prev,
        brandName: prev.brandName || res.name,
      }));
    });
  }, []);

  const saveGeneral = async (e: FormEvent) => {
    e.preventDefault();
    if (!s) return;
    setBusy(true);
    try {
      await api.put('/settings', s);
      toast.success('تم حفظ إعدادات الشركة والضرائب والمتجر');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'فشل حفظ الإعدادات');
    } finally {
      setBusy(false);
    }
  };

  const saveReceiptSettings = (e: FormEvent) => {
    e.preventDefault();
    localStorage.setItem('receipt_print_settings', JSON.stringify(receipt));
    localStorage.setItem('pos_paper_width', receipt.paperWidth);
    toast.success('تم حفظ تصميم الفاتورة وبون المطبخ على هذا الجهاز');
  };

  const resetReceiptSettings = () => {
    const reset = { ...DEFAULT_RECEIPT_SETTINGS, brandName: s?.name ?? '' };
    setReceipt(reset);
    localStorage.setItem('receipt_print_settings', JSON.stringify(reset));
    localStorage.setItem('pos_paper_width', reset.paperWidth);
    toast.info('تمت استعادة الإعدادات الافتراضية للفواتير');
  };

  const downloadBackup = async () => {
    setExporting(true);
    try {
      const data = await api.get<{
        exportedAtUtc: string;
        company: { code: string };
        counts: Record<string, number>;
      }>('/settings/export');
      setBackupCounts(data.counts);
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `saaspos-backup-${data.company.code}-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success('تم تصدير النسخة الاحتياطية بنجاح');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'فشل تصدير النسخة الاحتياطية');
    } finally {
      setExporting(false);
    }
  };

  if (!s) return null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-5)' }}>
      <PageHeader
        title="إعدادات النظام وتصميم الفواتير"
        description="إدارة بيانات الشركة والضرائب والمتجر الإلكتروني وتصميم الإيصالات الحرارية والنسخ الاحتياطي"
        actions={
          s.storeEnabled && (
            <a href={`/r/${s.code}`} target="_blank" rel="noreferrer">
              <Button variant="secondary" icon={<ExternalLink size={16} />}>
                فتح المتجر الإلكتروني
              </Button>
            </a>
          )
        }
      />

      <Card>
        <Tabs
          active={tab}
          onChange={(v) => setTab(v as typeof tab)}
          items={[
            { id: 'general', label: 'الإعدادات العامة والمتجر', icon: <Settings size={15} /> },
            { id: 'receipts', label: 'تصميم الفاتورة وبون المطبخ', icon: <Printer size={15} /> },
            { id: 'backup', label: 'النسخ الاحتياطي للبيانات', icon: <DatabaseBackup size={15} /> },
          ]}
        />
      </Card>

      {tab === 'general' && (
        <form onSubmit={saveGeneral} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-5)' }}>
          <Card
            title={
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                <Building2 size={16} />
                بيانات الشركة وقواعد التسعير والضرائب
              </span>
            }
          >
            <div className="grid-2">
              <Field label="اسم الشركة / النشاط" required>
                <Input value={s.name} onChange={(e) => setS({ ...s, name: e.target.value })} required />
              </Field>
              <Field label="رقم الهاتف">
                <Input value={s.phone ?? ''} onChange={(e) => setS({ ...s, phone: e.target.value })} className="ltr" />
              </Field>
              <Field label="نسبة الخدمة (%)">
                <Input
                  type="number"
                  step="0.01"
                  value={s.servicePercent}
                  onChange={(e) => setS({ ...s, servicePercent: Number(e.target.value) })}
                />
              </Field>
              <Field label="ضريبة القيمة المضافة (%)">
                <Input
                  type="number"
                  step="0.01"
                  value={s.taxPercent}
                  onChange={(e) => setS({ ...s, taxPercent: Number(e.target.value) })}
                />
              </Field>
              <Field label="أقصى نسبة خصم بدون رقم المشرف (PIN) %">
                <Input
                  type="number"
                  value={s.maxDiscountPercentWithoutSupervisor}
                  onChange={(e) => setS({ ...s, maxDiscountPercentWithoutSupervisor: Number(e.target.value) })}
                />
              </Field>
            </div>
            <div style={{ display: 'flex', gap: 'var(--space-6)', flexWrap: 'wrap', marginTop: 'var(--space-4)' }}>
              <Switch
                label="تطبيق الضريبة على قيمة الخدمة"
                checked={s.taxOnService}
                onChange={(e) => setS({ ...s, taxOnService: e.target.checked })}
              />
              <Switch
                label="الأسعار شاملة الضريبة (سوبر ماركت / تجزئة)"
                checked={s.pricesIncludeTax}
                onChange={(e) => setS({ ...s, pricesIncludeTax: e.target.checked, servicePercent: e.target.checked ? 0 : s.servicePercent })}
              />
            </div>
          </Card>

          <Card title="حسابات التحويل اليدوي (فودافون كاش وإنستا باي)">
            <div className="grid-3">
              <Field label="رقم فودافون كاش">
                <Input
                  value={s.vodafoneCashNumber ?? ''}
                  onChange={(e) => setS({ ...s, vodafoneCashNumber: e.target.value })}
                  className="ltr"
                />
              </Field>
              <Field label="عنوان InstaPay">
                <Input
                  value={s.instaPayAddress ?? ''}
                  onChange={(e) => setS({ ...s, instaPayAddress: e.target.value })}
                  className="ltr"
                />
              </Field>
              <Field label="اسم صاحب الحساب">
                <Input
                  value={s.paymentAccountName ?? ''}
                  onChange={(e) => setS({ ...s, paymentAccountName: e.target.value })}
                />
              </Field>
            </div>
          </Card>

          <Card
            title={
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                <Store size={16} />
                المتجر الإلكتروني وطلبات الـ QR
              </span>
            }
          >
            <Alert tone="info" className="mb-3">
              الرابط العام للمتجر:{' '}
              <strong className="ltr">
                {window.location.origin}/r/{s.code}
              </strong>
            </Alert>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)', marginTop: 'var(--space-4)' }}>
              <Switch
                label="تفعيل المتجر الإلكتروني (Storefront)"
                checked={s.storeEnabled}
                onChange={(e) => setS({ ...s, storeEnabled: e.target.checked })}
              />
              <Switch
                label="المتجر مفتوح لاستقبال الطلبات حالياً"
                checked={s.storeOpen}
                onChange={(e) => setS({ ...s, storeOpen: e.target.checked })}
              />
              <Switch
                label="الموافقة التلقائية على طلبات QR والأونلاين"
                checked={s.autoApproveOnlineOrders}
                onChange={(e) => setS({ ...s, autoApproveOnlineOrders: e.target.checked })}
              />
              <Field label="العبارة الترحيبية للمتجر">
                <Input value={s.storeTagline ?? ''} onChange={(e) => setS({ ...s, storeTagline: e.target.value })} />
              </Field>
            </div>
          </Card>

          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <Button type="submit" icon={<Save size={16} />} loading={busy}>
              حفظ الإعدادات
            </Button>
          </div>
        </form>
      )}

      {tab === 'receipts' && (
        <div className="grid-2" style={{ alignItems: 'start' }}>
          <form onSubmit={saveReceiptSettings} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
            <Card title="إعدادات فاتورة العميل الحرارية">
              <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
                <Field label="اسم العلامة التجارية أعلى الفاتورة">
                  <Input
                    value={receipt.brandName}
                    onChange={(e) => setReceipt({ ...receipt, brandName: e.target.value })}
                  />
                </Field>
                <Field label="عبارة الترويسة (Header)">
                  <Input
                    value={receipt.headerMessage}
                    onChange={(e) => setReceipt({ ...receipt, headerMessage: e.target.value })}
                  />
                </Field>
                <Field label="سطر التذييل الأول">
                  <Input
                    value={receipt.footerLine1}
                    onChange={(e) => setReceipt({ ...receipt, footerLine1: e.target.value })}
                  />
                </Field>
                <Field label="سطر التذييل الثاني">
                  <Input
                    value={receipt.footerLine2}
                    onChange={(e) => setReceipt({ ...receipt, footerLine2: e.target.value })}
                  />
                </Field>
                <div className="grid-2">
                  <Field label="مقاس الورق الحراري">
                    <Select
                      value={receipt.paperWidth}
                      onChange={(e) => setReceipt({ ...receipt, paperWidth: e.target.value as '80mm' | '58mm' })}
                    >
                      <option value="80mm">80mm (قياسي)</option>
                      <option value="58mm">58mm (صغير)</option>
                    </Select>
                  </Field>
                  <Field label="حجم الخط">
                    <Select
                      value={receipt.fontSize}
                      onChange={(e) => setReceipt({ ...receipt, fontSize: e.target.value as 'sm' | 'md' })}
                    >
                      <option value="sm">متوسط مدمج</option>
                      <option value="md">كبير وواضح</option>
                    </Select>
                  </Field>
                </div>
                <Switch
                  label="عرض رمز المتابعة / QR أسفل الفاتورة"
                  checked={receipt.showQr}
                  onChange={(e) => setReceipt({ ...receipt, showQr: e.target.checked })}
                />
              </div>
            </Card>

            <Card title="إعدادات بون المطبخ (Kitchen Ticket)">
              <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
                <Field label="عنوان بون المطبخ">
                  <Input
                    value={receipt.kitchenTitle}
                    onChange={(e) => setReceipt({ ...receipt, kitchenTitle: e.target.value })}
                  />
                </Field>
                <Field label="ملاحظة رأس البون">
                  <Input
                    value={receipt.kitchenHeader}
                    onChange={(e) => setReceipt({ ...receipt, kitchenHeader: e.target.value })}
                  />
                </Field>
                <Switch
                  label="إظهار اسم الطاولة ونوع الطلب في بون المطبخ"
                  checked={receipt.showTable}
                  onChange={(e) => setReceipt({ ...receipt, showTable: e.target.checked })}
                />
                <Switch
                  label="إظهار اسم العميل"
                  checked={receipt.showCustomer}
                  onChange={(e) => setReceipt({ ...receipt, showCustomer: e.target.checked })}
                />
              </div>
            </Card>

            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <Button type="button" variant="secondary" onClick={resetReceiptSettings}>
                استعادة الافتراضي
              </Button>
              <Button type="submit" icon={<Save size={16} />}>
                حفظ تصميم الفواتير
              </Button>
            </div>
          </form>

          <Card title="معاينة فورية للفاتورة وبون المطبخ">
            <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)', alignItems: 'center' }}>
              <div
                style={{
                  width: receipt.paperWidth === '58mm' ? 240 : 320,
                  padding: 16,
                  background: 'var(--bg-surface)',
                  border: '1px dashed var(--border-strong)',
                  borderRadius: 8,
                  fontSize: receipt.fontSize === 'md' ? 14 : 12,
                }}
              >
                <div style={{ textAlign: 'center', marginBottom: 8 }}>
                  <strong style={{ fontSize: 15 }}>{receipt.brandName || s.name}</strong>
                  {receipt.headerMessage && <div style={{ color: 'var(--text-2)', marginTop: 2 }}>{receipt.headerMessage}</div>}
                  <div style={{ color: 'var(--text-3)', fontSize: 11 }}>فاتورة #POS-1042 • منفذ غزالة</div>
                </div>
                <hr />
                <div style={{ display: 'flex', justifyContent: 'space-between', margin: '6px 0' }}>
                  <span>برجر دبل مشوي × 2</span>
                  <span className="num">240.00</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', margin: '6px 0' }}>
                  <span>عصير مانجو فريش × 1</span>
                  <span className="num">55.00</span>
                </div>
                <hr />
                <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700, marginTop: 6 }}>
                  <span>الإجمالي</span>
                  <span className="num">295.00 ج.م</span>
                </div>
                {(receipt.footerLine1 || receipt.footerLine2) && (
                  <div style={{ textAlign: 'center', marginTop: 10, paddingTop: 8, borderTop: '1px dashed var(--border)', fontSize: 11, color: 'var(--text-2)' }}>
                    {receipt.footerLine1 && <div>{receipt.footerLine1}</div>}
                    {receipt.footerLine2 && <div>{receipt.footerLine2}</div>}
                  </div>
                )}
                {receipt.showQr && (
                  <div style={{ textAlign: 'center', marginTop: 8 }}>
                    <Badge tone="neutral">QR / متابعة الطلب</Badge>
                  </div>
                )}
              </div>

              <div
                style={{
                  width: receipt.paperWidth === '58mm' ? 240 : 320,
                  padding: 14,
                  background: 'var(--bg-subtle)',
                  border: '1px solid var(--border)',
                  borderRadius: 8,
                  fontSize: 12,
                }}
              >
                <div style={{ textAlign: 'center', fontWeight: 700 }}>{receipt.kitchenTitle}</div>
                {receipt.kitchenHeader && <div style={{ textAlign: 'center', color: 'var(--text-3)', fontSize: 11 }}>{receipt.kitchenHeader}</div>}
                {receipt.showTable && <div style={{ marginTop: 6 }}>الطاولة: T-04 (صالة)</div>}
                {receipt.showCustomer && <div>العميل: عميل نقدي</div>}
                <hr />
                <div><strong>2×</strong> برجر دبل مشوي (بدون بصل)</div>
              </div>
            </div>
          </Card>
        </div>
      )}

      {tab === 'backup' && (
        <Card
          title="النسخ الاحتياطي وتصدير بيانات الشركة"
          actions={
            <Button icon={<Download size={16} />} loading={exporting} onClick={() => void downloadBackup()}>
              تحميل نسخة JSON كاملة
            </Button>
          }
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
            <Alert tone="info">
              يقوم هذا الإجراء بتصدير كافة الفروع، نقاط البيع، الأقسام، أصناف المنيو، المخزون، الكوبونات، الموردين، والعملاء في ملف JSON موثق بسجل التدقيق.
            </Alert>

            {backupCounts && (
              <div className="grid-stats">
                <Card title="المنافذ والفروع"><strong className="num">{backupCounts.branches ?? 0}</strong></Card>
                <Card title="نقاط الكاشير"><strong className="num">{backupCounts.posStations ?? 0}</strong></Card>
                <Card title="أصناف المنيو"><strong className="num">{backupCounts.menuItems ?? 0}</strong></Card>
                <Card title="أصناف المخزون والعملاء"><strong className="num">{(backupCounts.stockItems ?? 0) + (backupCounts.customers ?? 0)}</strong></Card>
              </div>
            )}
          </div>
        </Card>
      )}
    </div>
  );
}
