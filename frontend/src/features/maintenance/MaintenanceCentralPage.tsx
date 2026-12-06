import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  Clock,
  DollarSign,
  Plus,
  Printer,
  RefreshCw,
  Wallet,
  Wrench,
} from 'lucide-react';
import { ApiError, api } from '@/api/client';
import { useT } from '@/i18n';
import {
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

interface MaintenanceRow {
  id: string;
  branchId: string;
  branchName: string;
  ticketNumber: string;
  customerName: string;
  customerPhone?: string | null;
  deviceOrItem: string;
  description: string;
  totalCost: number;
  paidAmount: number;
  remaining: number;
  status: string;
  createdUtc: string;
}

interface WalletRow {
  id: string;
  branchId: string;
  branchName: string;
  name: string;
  provider: string;
  accountIdentifier?: string | null;
  balance: number;
  isActive: boolean;
}

interface WalletTx {
  id: string;
  type: string;
  amount: number;
  fee: number;
  balanceAfter: number;
  reference?: string | null;
  notes?: string | null;
  createdUtc: string;
}

const TX_LABELS: Record<string, string> = {
  Deposit: 'إيداع / تحصيل',
  Withdrawal: 'سحب',
  TransferOut: 'تحويل صادر / خدمة',
};

const PROVIDER_LABELS: Record<string, string> = {
  Cash: 'خزينة نقدية',
  VodafoneCash: 'فودافون كاش',
  InstaPay: 'إنستا باي',
  Fawry: 'فوري',
  Bank: 'حساب بنكي',
};

export function MaintenanceCentralPage() {
  const { t, formatMoney, formatDate } = useT();
  const toast = useToast();

  const [tab, setTab] = useState<'maintenance' | 'wallets'>('maintenance');
  const [tickets, setTickets] = useState<MaintenanceRow[]>([]);
  const [wallets, setWallets] = useState<WalletRow[]>([]);
  const [branches, setBranches] = useState<Array<{ id: string; name: string }>>([]);

  // Maintenance filters
  const [mSearch, setMSearch] = useState('');
  const [mStatus, setMStatus] = useState('');
  const [mBranch, setMBranch] = useState('');

  // New Ticket modal
  const [openTicket, setOpenTicket] = useState(false);
  const [branchId, setBranchId] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [deviceOrItem, setDeviceOrItem] = useState('');
  const [description, setDescription] = useState('');
  const [totalCost, setTotalCost] = useState('');
  const [depositPaid, setDepositPaid] = useState('0');

  const [payTarget, setPayTarget] = useState<MaintenanceRow | null>(null);
  const [payAmt, setPayAmt] = useState('');

  // Wallet modals
  const [openWallet, setOpenWallet] = useState(false);
  const [wName, setWName] = useState('');
  const [wProvider, setWProvider] = useState('VodafoneCash');
  const [wAccount, setWAccount] = useState('');
  const [wInit, setWInit] = useState('0');

  const [txWallet, setTxWallet] = useState<WalletRow | null>(null);
  const [wTxList, setWTxList] = useState<WalletTx[]>([]);
  const [wTxType, setWTxType] = useState<'Deposit' | 'Withdrawal' | 'TransferOut'>('Deposit');
  const [wTxAmount, setWTxAmount] = useState('');
  const [wTxFee, setWTxFee] = useState('0');
  const [wTxRef, setWTxRef] = useState('');
  const [wTxNotes, setWTxNotes] = useState('');

  const load = async () => {
    const [m, w, b] = await Promise.all([
      api.get<MaintenanceRow[]>('/maintenance'),
      api.get<WalletRow[]>('/central/wallets'),
      api.get<Array<{ id: string; name: string }>>('/branches'),
    ]);
    setTickets(m);
    setWallets(w);
    setBranches(b);
    if (b[0] && !branchId) setBranchId(b[0].id);
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const ticketStats = useMemo(() => {
    const total = tickets.length;
    const open = tickets.filter((x) => x.status === 'Pending' || x.status === 'InProgress').length;
    const ready = tickets.filter((x) => x.status === 'Ready').length;
    const remaining = tickets
      .filter((x) => x.status !== 'Cancelled')
      .reduce((s, x) => s + x.remaining, 0);
    return { total, open, ready, remaining };
  }, [tickets]);

  const filteredTickets = useMemo(() => {
    const q = mSearch.trim().toLowerCase();
    return tickets.filter((m) => {
      if (mStatus && m.status !== mStatus) return false;
      if (mBranch && m.branchId !== mBranch) return false;
      if (!q) return true;
      return (
        m.ticketNumber.toLowerCase().includes(q) ||
        m.customerName.toLowerCase().includes(q) ||
        (m.customerPhone?.toLowerCase().includes(q) ?? false) ||
        m.deviceOrItem.toLowerCase().includes(q)
      );
    });
  }, [tickets, mStatus, mBranch, mSearch]);

  const createTicket = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api.post('/maintenance', {
        branchId,
        customerName,
        customerPhone: customerPhone || null,
        deviceOrItem,
        description,
        totalCost: Number(totalCost),
        depositPaid: Number(depositPaid) || 0,
      });
      toast.success('تم تسجيل تذكرة الصيانة');
      setOpenTicket(false);
      setCustomerName('');
      setCustomerPhone('');
      setDeviceOrItem('');
      setDescription('');
      setTotalCost('');
      setDepositPaid('0');
      void load();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'فشل تسجيل طلب الصيانة');
    }
  };

  const addPayment = async (e: FormEvent) => {
    e.preventDefault();
    if (!payTarget) return;
    try {
      await api.put(`/maintenance/${payTarget.id}/payment`, { amount: Number(payAmt) });
      toast.success('تم تحصيل الدفعة بنجاح');
      setPayTarget(null);
      setPayAmt('');
      void load();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'تعذر تحصيل الدفعة');
    }
  };

  const updateStatus = async (id: string, status: string) => {
    await api.put(`/maintenance/${id}/status`, { status });
    toast.success('تم تحديث حالة التذكرة');
    void load();
  };

  const createWallet = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api.post('/central/wallets', {
        branchId,
        name: wName,
        provider: wProvider,
        accountIdentifier: wAccount || null,
        initialBalance: Number(wInit) || 0,
      });
      toast.success('تم إنشاء المحفظة المالية');
      setOpenWallet(false);
      setWName('');
      setWAccount('');
      setWInit('0');
      void load();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'فشل إنشاء المحفظة');
    }
  };

  const openWalletLedger = async (w: WalletRow) => {
    setTxWallet(w);
    setWTxAmount('');
    setWTxFee('0');
    setWTxRef('');
    setWTxNotes('');
    setWTxList(await api.get<WalletTx[]>(`/central/wallets/${w.id}/transactions`));
  };

  const submitWalletTx = async (e: FormEvent) => {
    e.preventDefault();
    if (!txWallet) return;
    try {
      const res = await api.post<{ wallet: WalletRow }>(`/central/wallets/${txWallet.id}/transactions`, {
        type: wTxType,
        amount: Number(wTxAmount),
        fee: Number(wTxFee) || 0,
        reference: wTxRef || null,
        notes: wTxNotes || null,
      });
      setTxWallet(res.wallet);
      setWTxAmount('');
      setWTxRef('');
      setWTxNotes('');
      setWTxList(await api.get<WalletTx[]>(`/central/wallets/${txWallet.id}/transactions`));
      toast.success('تم تسجيل الحركة في المحفظة');
      void load();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'تعذر تنفيذ العملية');
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-5)' }}>
      <PageHeader
        title="الصيانة والسنترال والمحافظ المالية"
        description="إدارة تذاكر الصيانة والتحصيل بالأقساط + محافظ التحويل والسنترال ومتابعة الأرصدة والعمولات"
        actions={
          <div style={{ display: 'flex', gap: 8 }}>
            <Button variant="secondary" icon={<RefreshCw size={15} />} onClick={() => void load()}>
              تحديث
            </Button>
            {tab === 'maintenance' ? (
              <Button icon={<Plus size={16} />} onClick={() => setOpenTicket(true)}>
                طلب صيانة جديد
              </Button>
            ) : (
              <Button icon={<Plus size={16} />} onClick={() => setOpenWallet(true)}>
                إضافة محفظة مالية
              </Button>
            )}
          </div>
        }
      />

      <Card>
        <Tabs
          active={tab}
          onChange={(v) => setTab(v as 'maintenance' | 'wallets')}
          items={[
            {
              id: 'maintenance',
              label: 'طلبات الصيانة',
              icon: <Wrench size={15} />,
              badge: tickets.filter((x) => x.status !== 'Delivered' && x.status !== 'Cancelled').length,
            },
            {
              id: 'wallets',
              label: 'السنترال والمحافظ المالية',
              icon: <Wallet size={15} />,
              badge: wallets.length,
            },
          ]}
        />
      </Card>

      {tab === 'maintenance' ? (
        <>
          <div className="grid-stats">
            <StatCard label="إجمالي التذاكر" value={ticketStats.total} icon={<Wrench size={18} />} />
            <StatCard label="قيد العمل / الانتظار" value={ticketStats.open} tone="warning" icon={<Clock size={18} />} />
            <StatCard label="جاهز للتسليم" value={ticketStats.ready} tone="success" icon={<CheckCircle2 size={18} />} />
            <StatCard label="متبقي للتحصيل" value={formatMoney(ticketStats.remaining)} tone="info" icon={<DollarSign size={18} />} />
          </div>

          <Card>
            <div className="grid-3" style={{ gap: 'var(--space-3)' }}>
              <SearchInput value={mSearch} onChange={setMSearch} placeholder="بحث برقم التذكرة أو العميل أو الجهاز..." />
              <Select value={mBranch} onChange={(e) => setMBranch(e.target.value)}>
                <option value="">كل الفروع والمنافذ</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>{b.name}</option>
                ))}
              </Select>
              <Select value={mStatus} onChange={(e) => setMStatus(e.target.value)}>
                <option value="">كل الحالات</option>
                <option value="Pending">قيد الانتظار</option>
                <option value="InProgress">جاري العمل</option>
                <option value="Ready">جاهز للتسليم</option>
                <option value="Delivered">تم التسليم</option>
                <option value="Cancelled">ملغي</option>
              </Select>
            </div>
          </Card>

          <Card flush>
            <Table
              data={filteredTickets}
              rowKey={(m) => m.id}
              emptyIcon={<Wrench size={24} />}
              emptyTitle="لا توجد طلبات صيانة مطابقة"
              columns={[
                { key: 'tk', header: 'رقم التذكرة', render: (m) => <strong className="ltr">{m.ticketNumber}</strong> },
                { key: 'br', header: 'المنفذ', render: (m) => m.branchName || '—' },
                {
                  key: 'cust',
                  header: 'العميل',
                  render: (m) => (
                    <div>
                      <div>{m.customerName}</div>
                      {m.customerPhone && <small className="ltr" style={{ color: 'var(--text-3)' }}>{m.customerPhone}</small>}
                    </div>
                  ),
                },
                {
                  key: 'dev',
                  header: 'الجهاز / العطل',
                  render: (m) => (
                    <div>
                      <strong>{m.deviceOrItem}</strong>
                      <div style={{ fontSize: 12, color: 'var(--text-3)' }}>{m.description}</div>
                    </div>
                  ),
                },
                {
                  key: 'cost',
                  header: 'التكلفة / المدفوع / المتبقي',
                  render: (m) => (
                    <span className="num">
                      {formatMoney(m.totalCost)} / {formatMoney(m.paidAmount)} / <strong>{formatMoney(m.remaining)}</strong>
                    </span>
                  ),
                },
                {
                  key: 'st',
                  header: t('common.status'),
                  render: (m) => (
                    <Select value={m.status} onChange={(e) => void updateStatus(m.id, e.target.value)}>
                      <option value="Pending">قيد الانتظار</option>
                      <option value="InProgress">جاري العمل</option>
                      <option value="Ready">جاهز للتسليم</option>
                      <option value="Delivered">تم التسليم</option>
                      <option value="Cancelled">ملغي</option>
                    </Select>
                  ),
                },
                {
                  key: 'act',
                  header: t('common.actions'),
                  render: (m) => (
                    <div style={{ display: 'flex', gap: 6 }}>
                      {m.remaining > 0 ? (
                        <Button
                          size="sm"
                          variant="primary"
                          icon={<DollarSign size={14} />}
                          onClick={() => {
                            setPayTarget(m);
                            setPayAmt(String(m.remaining));
                          }}
                        >
                          تحصيل دفعة
                        </Button>
                      ) : (
                        <Badge tone="success">خالص</Badge>
                      )}
                      <Button size="sm" variant="ghost" icon={<Printer size={14} />} onClick={() => window.print()} title="طباعة التذكرة" />
                    </div>
                  ),
                },
              ]}
            />
          </Card>
        </>
      ) : (
        <>
          <div className="grid-stats">
            <StatCard
              label="إجمالي أرصدة المحافظ والخزائن"
              value={formatMoney(wallets.reduce((s, w) => s + w.balance, 0))}
              icon={<Wallet size={18} />}
              tone="accent"
            />
            <StatCard
              label="عدد المحافظ النشطة"
              value={wallets.filter((w) => w.isActive).length}
              tone="success"
              icon={<CheckCircle2 size={18} />}
            />
          </div>
          <div className="grid-3">
            {wallets.map((w) => (
              <Card
                key={w.id}
                title={w.name}
                subtitle={`${PROVIDER_LABELS[w.provider] ?? w.provider}${w.accountIdentifier ? ` • ${w.accountIdentifier}` : ''}`}
                actions={<Badge tone={w.isActive ? 'success' : 'danger'}>{w.isActive ? 'نشط' : 'موقوف'}</Badge>}
                footer={
                  <Button size="sm" variant="primary" onClick={() => void openWalletLedger(w)} style={{ width: '100%' }}>
                    إيداع / سحب / سجل الحركات
                  </Button>
                }
              >
                <div className="num" style={{ fontSize: 'var(--text-2xl)', fontWeight: 700, color: 'var(--accent-text)' }}>
                  {formatMoney(w.balance)}
                </div>
                <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-3)', marginTop: 4 }}>{w.branchName}</div>
              </Card>
            ))}
          </div>
        </>
      )}

      <Modal open={openTicket} onClose={() => setOpenTicket(false)} title="تسجيل طلب صيانة جديد">
        <form onSubmit={createTicket} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          <Field label="الفرع">
            <Select value={branchId} onChange={(e) => setBranchId(e.target.value)}>
              {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </Select>
          </Field>
          <div className="grid-2">
            <Field label="اسم العميل" required><Input value={customerName} onChange={(e) => setCustomerName(e.target.value)} required /></Field>
            <Field label="رقم الهاتف"><Input value={customerPhone} onChange={(e) => setCustomerPhone(e.target.value)} className="ltr" /></Field>
          </div>
          <Field label="الجهاز / الصنف" required><Input value={deviceOrItem} onChange={(e) => setDeviceOrItem(e.target.value)} required /></Field>
          <Field label="وصف العطل / المطلوب" required><Input value={description} onChange={(e) => setDescription(e.target.value)} required /></Field>
          <div className="grid-2">
            <Field label="التكلفة الكلية" required><Input type="number" step="0.01" value={totalCost} onChange={(e) => setTotalCost(e.target.value)} className="ltr" required /></Field>
            <Field label="العربون المدفوع"><Input type="number" step="0.01" value={depositPaid} onChange={(e) => setDepositPaid(e.target.value)} className="ltr" /></Field>
          </div>
          <Button type="submit">{t('common.save')}</Button>
        </form>
      </Modal>

      <Modal open={Boolean(payTarget)} onClose={() => setPayTarget(null)} title="تحصيل دفعة صيانة" size="sm">
        <form onSubmit={addPayment} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          <Field label="المبلغ" required>
            <Input type="number" step="0.01" value={payAmt} onChange={(e) => setPayAmt(e.target.value)} className="ltr" required />
          </Field>
          <Button type="submit">{t('common.confirm')}</Button>
        </form>
      </Modal>

      <Modal open={openWallet} onClose={() => setOpenWallet(false)} title="إضافة محفظة / خزينة">
        <form onSubmit={createWallet} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          <Field label="الفرع">
            <Select value={branchId} onChange={(e) => setBranchId(e.target.value)}>
              {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </Select>
          </Field>
          <Field label="اسم المحفظة" required><Input value={wName} onChange={(e) => setWName(e.target.value)} required /></Field>
          <div className="grid-2">
            <Field label="المزود">
              <Select value={wProvider} onChange={(e) => setWProvider(e.target.value)}>
                <option value="Cash">خزينة نقدية</option>
                <option value="VodafoneCash">فودافون كاش</option>
                <option value="InstaPay">إنستا باي</option>
                <option value="Fawry">فوري</option>
                <option value="Bank">حساب بنكي</option>
              </Select>
            </Field>
            <Field label="رقم الحساب / المحفظة"><Input value={wAccount} onChange={(e) => setWAccount(e.target.value)} className="ltr" /></Field>
          </div>
          <Field label="الرصيد الافتتاحي"><Input type="number" step="0.01" value={wInit} onChange={(e) => setWInit(e.target.value)} className="ltr" /></Field>
          <Button type="submit">{t('common.save')}</Button>
        </form>
      </Modal>

      <Modal open={Boolean(txWallet)} onClose={() => setTxWallet(null)} title={txWallet ? `حركات المحفظة: ${txWallet.name}` : ''} size="lg">
        {txWallet && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', padding: 'var(--space-3)', background: 'var(--bg-subtle)', borderRadius: 'var(--radius-md)' }}>
              <span>الرصيد الحالي:</span>
              <strong className="num">{formatMoney(txWallet.balance)}</strong>
            </div>
            <form onSubmit={submitWalletTx} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: 8, alignItems: 'end' }}>
              <Field label="النوع">
                <Select value={wTxType} onChange={(e) => setWTxType(e.target.value as typeof wTxType)}>
                  <option value="Deposit">إيداع / تحصيل</option>
                  <option value="Withdrawal">سحب</option>
                  <option value="TransferOut">تحويل صادر</option>
                </Select>
              </Field>
              <Field label="المبلغ" required><Input type="number" step="0.01" value={wTxAmount} onChange={(e) => setWTxAmount(e.target.value)} className="ltr" required /></Field>
              <Field label="العمولة"><Input type="number" step="0.01" value={wTxFee} onChange={(e) => setWTxFee(e.target.value)} className="ltr" /></Field>
              <Field label="مرجع"><Input value={wTxRef} onChange={(e) => setWTxRef(e.target.value)} className="ltr" /></Field>
              <Field label="ملاحظة"><Input value={wTxNotes} onChange={(e) => setWTxNotes(e.target.value)} /></Field>
              <Button type="submit">تنفيذ</Button>
            </form>
            <Table
              data={wTxList}
              rowKey={(x) => x.id}
              emptyTitle="لا توجد حركات مسجلة في هذه المحفظة"
              columns={[
                { key: 'dt', header: 'التاريخ', render: (x) => formatDate(x.createdUtc) },
                {
                  key: 'tp',
                  header: 'النوع',
                  render: (x) => <Badge tone={x.type === 'Deposit' ? 'success' : 'warning'}>{TX_LABELS[x.type] ?? x.type}</Badge>,
                },
                { key: 'am', header: 'المبلغ', render: (x) => <span className="num">{formatMoney(x.amount)}</span> },
                { key: 'fe', header: 'العمولة', render: (x) => <span className="num">{formatMoney(x.fee)}</span> },
                { key: 'bl', header: 'الرصيد بعد', render: (x) => <strong className="num">{formatMoney(x.balanceAfter)}</strong> },
                { key: 'nt', header: 'ملاحظات', render: (x) => `${x.reference ?? ''} ${x.notes ?? ''}`.trim() || '—' },
              ]}
            />
          </div>
        )}
      </Modal>
    </div>
  );
}
