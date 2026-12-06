import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Bell,
  Check,
  ChefHat,
  ClipboardCheck,
  Clock,
  DoorOpen,
  FileText,
  Flame,
  Minus,
  Monitor,
  Package,
  Play,
  Plus,
  Printer,
  Receipt,
  RefreshCw,
  Send,
  ShoppingBag,
  Split,
  Store,
  TicketPercent,
  Trash2,
  Unlock,
  Users,
  Utensils,
  Wallet,
  WifiOff,
  X,
} from 'lucide-react';
import { ApiError, api, flushOfflineQueue, getOfflineQueue, pushOfflineOrder } from '@/api/client';
import { useT } from '@/i18n';
import {
  Alert,
  Badge,
  Button,
  Card,
  Field,
  Input,
  Modal,
  SearchInput,
  Segmented,
  Select,
  StatusPill,
  useToast,
} from '@/ui';

interface PosBranch {
  id: string;
  name: string;
  code: string;
  kind: string;
  role?: string;
  serviceType?: string;
  servicePercent?: number | null;
  taxPercent?: number | null;
}

interface PosStationItem {
  id: string;
  branchId: string;
  name: string;
  code: string;
}

interface OpenShiftInfo {
  id: string;
  branchId: string;
  posStationId?: string | null;
  openedUtc?: string;
  openingCash: number;
  expensesTotal?: number;
}

interface ActiveTableOrderSummary {
  id: string;
  tableId: string;
  branchId: string;
  number: string;
  total: number;
  paidAmount: number;
  status: string;
  createdUtc: string;
}

interface ActiveOrderDetail {
  id: string;
  branchId: string;
  tableId?: string | null;
  number: string;
  source?: string;
  type: string;
  status: string;
  paymentStatus: string;
  customerName?: string | null;
  phone?: string | null;
  subtotal: number;
  discount: number;
  service: number;
  tax: number;
  deliveryFee: number;
  total: number;
  paidAmount: number;
  createdUtc?: string;
  lines: Array<{ id: string; menuItemId: string; name: string; unitPrice: number; quantity: number; value: number; isVoided: boolean }>;
  payments?: Array<{ method: string; amount: number }>;
}

interface ReceiptData {
  number: string;
  branchName: string;
  stationName?: string;
  createdAt?: string;
  orderTypeLabel?: string;
  tableName?: string;
  paymentStatusLabel?: string;
  isUnpaid?: boolean;
  customerName?: string;
  phone?: string;
  subtotal: number;
  discount: number;
  service: number;
  tax: number;
  delivery: number;
  total: number;
  paid: number;
  remaining: number;
  change: number;
  lines: Array<{ name: string; price: number; qty: number }>;
}

interface PosBootstrap {
  pricing: {
    servicePercent: number;
    taxPercent: number;
    taxOnService: boolean;
    pricesIncludeTax: boolean;
    maxDiscountPercentWithoutSupervisor: number;
  };
  paymentAccounts: { vodafoneCashNumber?: string; instaPayAddress?: string; paymentAccountName?: string };
  branches: PosBranch[];
  posStations: PosStationItem[];
  userBranchIds: string[];
  categories: Array<{ id: string; name: string; nameEn?: string }>;
  items: Array<{ id: string; categoryId: string; branchId?: string | null; name: string; nameEn?: string; price: number; barcode?: string; sku?: string; station: string; isAvailable: boolean }>;
  tables: Array<{ id: string; branchId: string; name: string; capacity: number }>;
  zones: Array<{ id: string; name: string; fee: number; minOrder: number }>;
  activeTableOrders?: ActiveTableOrderSummary[];
  openShift: OpenShiftInfo | null;
  pendingVouchersCount: number;
}

interface CartLine {
  item: PosBootstrap['items'][number];
  qty: number;
  notes: string;
}

interface PendingVoucher {
  id: string;
  voucherNumber: string;
  fromBranchName?: string | null;
  toBranchName?: string | null;
  notes?: string | null;
  items: Array<{ id: string; itemName: string; unit: string; quantity: number }>;
}

interface KitchenTrackerOrder {
  id: string;
  number: string;
  status: string;
  type: string;
  createdUtc: string;
  lines: Array<{ id: string; name: string; quantity: number; readyInKitchen: boolean }>;
}

export function PosPage() {
  const { t, lang, formatMoney, formatDate, statusLabel } = useT();
  const toast = useToast();
  const [searchParams] = useSearchParams();
  const requestedBranchId = searchParams.get('branchId') ?? '';
  const searchContainerRef = useRef<HTMLDivElement>(null);

  const [boot, setBoot] = useState<PosBootstrap | null>(null);
  const [branchId, setBranchId] = useState('');
  const [stationId, setStationId] = useState('');
  const [catId, setCatId] = useState('');
  const [search, setSearch] = useState('');
  const [orderType, setOrderType] = useState<'DineIn' | 'Takeaway' | 'Delivery'>('DineIn');
  const [tableId, setTableId] = useState('');
  const [activeOrder, setActiveOrder] = useState<ActiveOrderDetail | null>(null);
  const [zoneId, setZoneId] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [cart, setCart] = useState<CartLine[]>([]);

  // Discount & Coupon
  const [discKind, setDiscKind] = useState<'None' | 'Percent' | 'Fixed'>('None');
  const [discVal, setDiscVal] = useState('');
  const [discReason, setDiscReason] = useState('');
  const [supervisorPin, setSupervisorPin] = useState('');
  const [couponInput, setCouponInput] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<{ code: string; discountAmount: number } | null>(null);

  // Payments (Single & Split)
  const [payOpen, setPayOpen] = useState(false);
  const [splitMode, setSplitMode] = useState(false);
  const [payMethod, setPayMethod] = useState<'Cash' | 'Card' | 'VodafoneCash' | 'InstaPay'>('Cash');
  const [payAmount, setPayAmount] = useState('');
  const [payRef, setPayRef] = useState('');
  const [splitCash, setSplitCash] = useState('');
  const [splitCard, setSplitCard] = useState('');
  const [splitVf, setSplitVf] = useState('');
  const [splitIp, setSplitIp] = useState('');
  const [splitRef, setSplitRef] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Cashier Modals (Open Shift, Expense, Drawer, Warehouse Receipts, Outlet Stock, Kitchen Tracker, Receipt)
  const [shiftModalOpen, setShiftModalOpen] = useState(false);
  const [openingCash, setOpeningCash] = useState('1000');
  const [expModalOpen, setExpModalOpen] = useState(false);
  const [expAmount, setExpAmount] = useState('');
  const [expCat, setExpCat] = useState('مستلزمات تشغيل');
  const [expDesc, setExpDesc] = useState('');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerReason, setDrawerReason] = useState('');
  const [drawerPin, setDrawerPin] = useState('');
  const [vouchersModal, setVouchersModal] = useState(false);
  const [pendingVouchers, setPendingVouchers] = useState<PendingVoucher[]>([]);
  const [outletStockModal, setOutletStockModal] = useState(false);
  const [outletStockRows, setOutletStockRows] = useState<Array<{ id: string; itemName: string; unit: string; quantity: number; reorderLevel: number }>>([]);
  const [kitchenOrders, setKitchenOrders] = useState<KitchenTrackerOrder[]>([]);
  const [kitchenModalOpen, setKitchenModalOpen] = useState(false);
  const [invoicesModalOpen, setInvoicesModalOpen] = useState(false);
  const [invoicesScope, setInvoicesScope] = useState<'shift' | 'all'>('shift');
  const [posInvoices, setPosInvoices] = useState<ActiveOrderDetail[]>([]);
  const [invoicesLoading, setInvoicesLoading] = useState(false);

  const [receipt, setReceipt] = useState<ReceiptData | null>(null);
  const [offlineCount, setOfflineCount] = useState(() => getOfflineQueue().length);

  const loadBootstrap = useCallback(async () => {
    const data = await api.get<PosBootstrap>('/pos/bootstrap');
    setBoot(data);
    const validRequested = requestedBranchId && data.branches.some((b) => b.id === requestedBranchId) ? requestedBranchId : '';
    const defaultBranchId =
      data.openShift?.branchId ??
      (validRequested || (data.userBranchIds.length > 0 ? data.userBranchIds[0] : data.branches[0]?.id)) ??
      '';
    setBranchId((prev) => prev || defaultBranchId);
    if (data.openShift?.posStationId) {
      setStationId(data.openShift.posStationId);
    } else {
      const firstSt = data.posStations.find((s) => s.branchId === defaultBranchId);
      if (firstSt) setStationId((prev) => prev || firstSt.id);
    }
    if (data.zones[0]) setZoneId((prev) => prev || data.zones[0].id);
  }, [requestedBranchId]);

  useEffect(() => {
    void loadBootstrap();
  }, [loadBootstrap]);

  // Keep POS synced across tabs / navigation when shift closes or tables update
  useEffect(() => {
    const syncPos = () => {
      void loadBootstrap();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') syncPos();
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === 'pos.shiftChanged') syncPos();
    };
    window.addEventListener('focus', syncPos);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener('focus', syncPos);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('storage', onStorage);
    };
  }, [loadBootstrap]);

  // Reset open table/cart state if shift was closed
  useEffect(() => {
    if (boot && !boot.openShift) {
      setActiveOrder(null);
      setTableId('');
      setCart([]);
    }
  }, [boot]);

  // Poll Kitchen orders for live ready counter
  const refreshKitchen = useCallback(async () => {
    if (!branchId) return;
    try {
      const list = await api.get<KitchenTrackerOrder[]>(`/kitchen/orders?branchId=${encodeURIComponent(branchId)}`);
      setKitchenOrders(list);
    } catch { /* ignore */ }
  }, [branchId]);

  useEffect(() => {
    void refreshKitchen();
    const timer = setInterval(() => void refreshKitchen(), 12000);
    return () => clearInterval(timer);
  }, [refreshKitchen]);

  const activeBranch = useMemo(
    () => boot?.branches.find((b) => b.id === branchId),
    [boot, branchId],
  );

  const branchStations = useMemo(
    () => boot?.posStations.filter((s) => s.branchId === branchId) ?? [],
    [boot, branchId],
  );

  const branchTables = useMemo(
    () => boot?.tables.filter((tb) => tb.branchId === branchId) ?? [],
    [boot, branchId],
  );

  const activeOrderByTable = useMemo(() => {
    const map = new Map<string, ActiveTableOrderSummary>();
    (boot?.activeTableOrders ?? []).forEach((o) => {
      if (o.tableId) map.set(o.tableId, o);
    });
    return map;
  }, [boot?.activeTableOrders]);

  const catNameById = useMemo(() => {
    const map = new Map<string, string>();
    (boot?.categories ?? []).forEach((c) => map.set(c.id, lang === 'en' && c.nameEn ? c.nameEn : c.name));
    return map;
  }, [boot?.categories, lang]);

  useEffect(() => {
    if (!activeBranch) return;
    if (activeBranch.serviceType === 'CounterSale' && orderType === 'DineIn') {
      setOrderType('Takeaway');
    }
    if (!branchStations.some((s) => s.id === stationId)) {
      setStationId(branchStations[0]?.id ?? '');
    }
  }, [activeBranch, branchStations, orderType, stationId]);

  const visibleItems = useMemo(() => {
    if (!boot) return [];
    return boot.items.filter((i) => {
      if (!i.isAvailable) return false;
      if (i.branchId && branchId && i.branchId !== branchId) return false;
      if (catId && i.categoryId !== catId) return false;
      if (search.trim()) {
        const s = search.trim().toLowerCase();
        return (
          i.name.toLowerCase().includes(s) ||
          (i.nameEn?.toLowerCase().includes(s) ?? false) ||
          i.barcode?.toLowerCase() === s ||
          (i.sku?.toLowerCase().includes(s) ?? false)
        );
      }
      return true;
    });
  }, [boot, branchId, catId, search]);

  const addItem = (item: PosBootstrap['items'][number]) => {
    setCart((prev) => {
      const idx = prev.findIndex((x) => x.item.id === item.id);
      if (idx >= 0) return prev.map((x, i) => (i === idx ? { ...x, qty: x.qty + 1 } : x));
      return [...prev, { item, qty: 1, notes: '' }];
    });
  };

  const onSearchKey = (key: string) => {
    if (key !== 'Enter' || !boot || !search.trim()) return;
    const exact = boot.items.find((i) => i.barcode === search.trim() || i.sku === search.trim());
    if (exact) {
      addItem(exact);
      setSearch('');
      toast.success(`تم إضافة ${exact.name}`);
    }
  };

  const selectTable = async (tb: { id: string; name: string }) => {
    setTableId(tb.id);
    const existing = activeOrderByTable.get(tb.id);
    if (existing) {
      try {
        const det = await api.get<ActiveOrderDetail>(`/orders/${existing.id}`);
        setActiveOrder(det);
        setCart([]);
      } catch (err) {
        toast.error(err instanceof ApiError ? err.message : 'تعذر تحميل حساب الطاولة');
      }
    } else {
      setActiveOrder(null);
    }
  };

  const pricing = boot?.pricing;
  const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

  const totals = useMemo(() => {
    const subtotal = round2(cart.reduce((s, c) => s + round2(c.item.price * c.qty), 0));
    const dv = Number(discVal) || 0;
    const manualDiscount =
      discKind === 'Percent'
        ? round2((subtotal * Math.min(100, Math.max(0, dv))) / 100)
        : discKind === 'Fixed'
          ? Math.min(subtotal, Math.max(0, round2(dv)))
          : 0;
    const discount = appliedCoupon ? Math.min(subtotal, appliedCoupon.discountAmount) : manualDiscount;
    const delivery = orderType === 'Delivery' && boot ? boot.zones.find((z) => z.id === zoneId)?.fee ?? 0 : 0;

    if (!pricing) return { subtotal, discount, service: 0, tax: 0, delivery, total: subtotal - discount + delivery };

    const effServicePct = pricing.pricesIncludeTax ? 0 : activeBranch?.servicePercent ?? pricing.servicePercent;
    const effTaxPct = activeBranch?.taxPercent ?? pricing.taxPercent;

    const payable = subtotal - discount;
    if (pricing.pricesIncludeTax) {
      const tax = round2((payable * effTaxPct) / (100 + effTaxPct));
      return { subtotal, discount, service: 0, tax, delivery, total: round2(payable + delivery) };
    }
    const service = round2((payable * effServicePct) / 100);
    const taxable = pricing.taxOnService ? payable + service : payable;
    const tax = round2((taxable * effTaxPct) / 100);
    return { subtotal, discount, service, tax, delivery, total: round2(payable + service + tax + delivery) };
  }, [activeBranch, appliedCoupon, boot, cart, discKind, discVal, orderType, pricing, zoneId]);

  const activeOrderRemaining = activeOrder ? Math.max(0, round2(activeOrder.total - activeOrder.paidAmount)) : 0;
  const amountDueForCheckout = activeOrder ? round2(activeOrderRemaining + totals.total) : totals.total;

  // Keyboard shortcuts (F2 search, F9 checkout, Escape)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F2') {
        e.preventDefault();
        const input = searchContainerRef.current?.querySelector('input');
        input?.focus();
      } else if (e.key === 'F9') {
        e.preventDefault();
        if (cart.length > 0 || activeOrder) {
          setSplitMode(false);
          setPayAmount(String(amountDueForCheckout));
          setPayOpen(true);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeOrder, amountDueForCheckout, cart.length]);

  const applyCoupon = async () => {
    if (!couponInput.trim() || cart.length === 0) return;
    try {
      const res = await api.get<{ valid: boolean; error?: string; discountAmount?: number; coupon?: { code: string } }>(
        `/coupons/validate?code=${encodeURIComponent(couponInput.trim())}&subtotal=${totals.subtotal}`,
      );
      if (!res.valid || !res.coupon) {
        toast.error(res.error ?? 'كود الخصم غير صالح');
        return;
      }
      setAppliedCoupon({ code: res.coupon.code, discountAmount: res.discountAmount ?? 0 });
      setDiscKind('None');
      setDiscVal('');
      toast.success(`تم تطبيق الكوبون ${res.coupon.code}`);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'تعذر التحقق من الكوبون');
    }
  };

  const buildPaymentsPayload = () => {
    if (!splitMode) {
      const amt = Number(payAmount) || amountDueForCheckout;
      return [{ method: payMethod, amount: amt, reference: payRef || null }];
    }
    const list: Array<{ method: string; amount: number; reference: string | null }> = [];
    if (Number(splitCash) > 0) list.push({ method: 'Cash', amount: Number(splitCash), reference: null });
    if (Number(splitCard) > 0) list.push({ method: 'Card', amount: Number(splitCard), reference: null });
    if (Number(splitVf) > 0) list.push({ method: 'VodafoneCash', amount: Number(splitVf), reference: splitRef || null });
    if (Number(splitIp) > 0) list.push({ method: 'InstaPay', amount: Number(splitIp), reference: splitRef || null });
    return list;
  };

  const clearCartState = () => {
    setCart([]);
    setDiscKind('None');
    setDiscVal('');
    setDiscReason('');
    setSupervisorPin('');
    setAppliedCoupon(null);
    setCouponInput('');
    setPayRef('');
    setSplitCash('');
    setSplitCard('');
    setSplitVf('');
    setSplitIp('');
    setSplitRef('');
    setPayOpen(false);
  };

  const orderTypeArabic = (type: string) =>
    type === 'DineIn' ? 'صالة' : type === 'Delivery' ? 'ديليفري' : 'تيك أواي';

  const buildReceiptFromOrder = (ord: ActiveOrderDetail, extraChange = 0): ReceiptData => {
    const tblName = ord.tableId ? boot?.tables.find((tb) => tb.id === ord.tableId)?.name : undefined;
    const isPaid = ord.paymentStatus === 'Paid';
    return {
      number: ord.number,
      branchName: boot?.branches.find((b) => b.id === ord.branchId)?.name ?? activeBranch?.name ?? '',
      stationName: branchStations.find((s) => s.id === stationId)?.name,
      createdAt: ord.createdUtc,
      orderTypeLabel: orderTypeArabic(ord.type),
      tableName: tblName,
      paymentStatusLabel: isPaid ? 'مدفوعة' : 'حساب مفتوح (غير مدفوع)',
      isUnpaid: !isPaid,
      customerName: ord.customerName ?? undefined,
      phone: ord.phone ?? undefined,
      subtotal: ord.subtotal,
      discount: ord.discount,
      service: ord.service,
      tax: ord.tax,
      delivery: ord.deliveryFee,
      total: ord.total,
      paid: ord.paidAmount,
      remaining: Math.max(0, round2(ord.total - ord.paidAmount)),
      change: extraChange,
      lines: ord.lines.filter((l) => !l.isVoided).map((l) => ({ name: l.name, price: l.unitPrice, qty: l.quantity })),
    };
  };

  const openCurrentBillPreview = () => {
    if (!activeOrder && cart.length === 0) return;
    if (activeOrder && cart.length === 0) {
      setReceipt(buildReceiptFromOrder(activeOrder, 0));
      return;
    }
    const existingLines = activeOrder
      ? activeOrder.lines.filter((l) => !l.isVoided).map((l) => ({ name: l.name, price: l.unitPrice, qty: l.quantity }))
      : [];
    const cartLines = cart.map((c) => ({ name: c.item.name, price: c.item.price, qty: c.qty }));
    const combinedSubtotal = round2((activeOrder?.subtotal ?? 0) + totals.subtotal);
    const combinedDiscount = round2((activeOrder?.discount ?? 0) + totals.discount);
    const combinedService = round2((activeOrder?.service ?? 0) + totals.service);
    const combinedTax = round2((activeOrder?.tax ?? 0) + totals.tax);
    const combinedDelivery = round2((activeOrder?.deliveryFee ?? 0) + totals.delivery);
    const combinedTotal = round2((activeOrder?.total ?? 0) + totals.total);
    const paid = activeOrder?.paidAmount ?? 0;
    const tblId = activeOrder?.tableId ?? (orderType === 'DineIn' ? tableId : null);
    const tblName = tblId ? boot?.tables.find((tb) => tb.id === tblId)?.name : undefined;

    setReceipt({
      number: activeOrder ? activeOrder.number : 'معاينة قبل الإرسال',
      branchName: activeBranch?.name ?? '',
      stationName: branchStations.find((s) => s.id === stationId)?.name,
      createdAt: activeOrder?.createdUtc ?? new Date().toISOString(),
      orderTypeLabel: orderTypeArabic(activeOrder?.type ?? orderType),
      tableName: tblName,
      paymentStatusLabel: activeOrder ? 'شيك طاولة مفتوح (غير مدفوع)' : 'فاتورة مبدئية (غير مدفوعة)',
      isUnpaid: true,
      customerName: customerName || activeOrder?.customerName || undefined,
      phone: phone || activeOrder?.phone || undefined,
      subtotal: combinedSubtotal,
      discount: combinedDiscount,
      service: combinedService,
      tax: combinedTax,
      delivery: combinedDelivery,
      total: combinedTotal,
      paid,
      remaining: Math.max(0, round2(combinedTotal - paid)),
      change: 0,
      lines: [...existingLines, ...cartLines],
    });
  };

  const openPosInvoicesModal = async (scope: 'shift' | 'all' = invoicesScope) => {
    setInvoicesScope(scope);
    setInvoicesModalOpen(true);
    setInvoicesLoading(true);
    try {
      const qs = new URLSearchParams({ posOnly: 'true', pageSize: '40' });
      if (branchId) qs.set('branchId', branchId);
      if (scope === 'shift' && boot?.openShift?.openedUtc) {
        qs.set('from', boot.openShift.openedUtc);
      }
      const res = await api.get<{ items: ActiveOrderDetail[] }>(`/orders?${qs.toString()}`);
      setPosInvoices(res.items ?? []);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'تعذر تحميل فواتير الكاشير');
    } finally {
      setInvoicesLoading(false);
    }
  };

  const submitOrder = async (withPayment: boolean) => {
    if (!branchId) return;
    if (!activeOrder && cart.length === 0) return;
    if (orderType === 'DineIn' && activeBranch?.serviceType !== 'CounterSale' && !tableId && !activeOrder) {
      toast.error('اختر الطاولة أولاً من خريطة الطاولات');
      return;
    }

    setSubmitting(true);
    const paymentsPayload = withPayment ? buildPaymentsPayload() : null;
    const isAlreadySettled = Boolean(activeOrder && cart.length === 0 && amountDueForCheckout <= 0);
    if (withPayment && !isAlreadySettled && (!paymentsPayload || paymentsPayload.length === 0)) {
      toast.error('يرجى إدخال مبلغ الدفع');
      setSubmitting(false);
      return;
    }
    const totalTendered = paymentsPayload ? paymentsPayload.reduce((s, p) => s + p.amount, 0) : 0;

    try {
      // Safety net: if user clicked DineIn table that already has an open order even if activeOrder state was cleared, append instead of duplicating
      const resolvedActiveOrder =
        activeOrder ??
        (orderType === 'DineIn' && tableId && activeOrderByTable.get(tableId)
          ? await api.get<ActiveOrderDetail>(`/orders/${activeOrderByTable.get(tableId)!.id}`)
          : null);

      // Case A: Working on an existing open table order
      if (resolvedActiveOrder) {
        let updated = resolvedActiveOrder;
        if (cart.length > 0) {
          updated = await api.post<ActiveOrderDetail>(`/orders/${resolvedActiveOrder.id}/lines`, {
            lines: cart.map((c) => ({ menuItemId: c.item.id, quantity: c.qty, notes: c.notes || null })),
          });
        }

        if (withPayment) {
          const remainingDue = Math.max(0, round2(updated.total - resolvedActiveOrder.paidAmount));
          let paidOrder = updated;
          if (remainingDue > 0 && paymentsPayload && paymentsPayload.length > 0) {
            paidOrder = await api.post<ActiveOrderDetail>(`/orders/${resolvedActiveOrder.id}/payments`, paymentsPayload);
          }
          if (paidOrder.paymentStatus === 'Paid' && paidOrder.status !== 'Completed') {
            await api.post(`/orders/${resolvedActiveOrder.id}/status`, { status: 'Completed' });
          }
          setReceipt(buildReceiptFromOrder(paidOrder, Math.max(0, round2(totalTendered - remainingDue))));
          toast.success(`تم تحصيل وإغلاق فاتورة #${paidOrder.number}`);
          setActiveOrder(null);
          setTableId('');
        } else {
          setActiveOrder(updated);
          toast.success(`تم إضافة الأصناف على طلب #${updated.number} وإرسالها للمطبخ`);
        }
        clearCartState();
        await loadBootstrap();
        await refreshKitchen();
        return;
      }

      // Case B: New order
      const payload = {
        branchId,
        posStationId: stationId || null,
        couponCode: appliedCoupon?.code ?? null,
        source: 'Cashier',
        type: orderType,
        tableId: orderType === 'DineIn' && tableId ? tableId : null,
        deliveryZoneId: orderType === 'Delivery' && zoneId ? zoneId : null,
        customerName: customerName || null,
        phone: phone || null,
        address: address || null,
        discountKind: appliedCoupon ? 'None' : discKind,
        discountValue: appliedCoupon || discKind === 'None' ? 0 : Number(discVal) || 0,
        discountReason: discReason || null,
        supervisorPin: supervisorPin || null,
        lines: cart.map((c) => ({ menuItemId: c.item.id, quantity: c.qty, notes: c.notes || null })),
        payments: paymentsPayload,
      };

      if (!navigator.onLine) {
        const next = pushOfflineOrder({
          localId: `OFF-${Date.now()}`,
          createdAt: new Date().toISOString(),
          payload,
          summary: { total: totals.total, itemsCount: cart.length },
        });
        setOfflineCount(next.length);
        setReceipt({
          number: 'OFFLINE-QUEUED',
          branchName: activeBranch?.name ?? '',
          stationName: branchStations.find((s) => s.id === stationId)?.name,
          createdAt: new Date().toISOString(),
          orderTypeLabel: orderTypeArabic(orderType),
          paymentStatusLabel: 'محفوظ محلياً (أوفلاين)',
          subtotal: totals.subtotal,
          discount: totals.discount,
          service: totals.service,
          tax: totals.tax,
          delivery: totals.delivery,
          total: totals.total,
          paid: withPayment ? totalTendered : 0,
          remaining: withPayment ? 0 : totals.total,
          change: Math.max(0, round2(totalTendered - totals.total)),
          lines: cart.map((c) => ({ name: c.item.name, price: c.item.price, qty: c.qty })),
        });
        clearCartState();
        toast.info('تم حفظ الطلب محلياً لحين عودة الاتصال');
        return;
      }

      const created = await api.post<ActiveOrderDetail>('/orders', payload);
      if (withPayment) {
        if (orderType === 'DineIn' && tableId) {
          await api.post(`/orders/${created.id}/status`, { status: 'Completed' });
          setTableId('');
        }
        const change = Math.max(0, round2(totalTendered - created.total));
        setReceipt(buildReceiptFromOrder(created, change));
      } else {
        // Keep the open table order active so follow-up items append cleanly instead of creating duplicate orders
        if (orderType === 'DineIn' && tableId) {
          setActiveOrder(created);
        }
        toast.success(`تم فتح طلب #${created.number} وإرساله للمطبخ`);
      }

      clearCartState();
      await loadBootstrap();
      await refreshKitchen();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'تعذر تنفيذ الطلب');
    } finally {
      setSubmitting(false);
    }
  };

  const openShiftSubmit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api.post('/shifts/open', {
        branchId,
        posStationId: stationId || null,
        openingCash: Number(openingCash) || 0,
      });
      toast.success('تم فتح الوردية بنجاح');
      try { localStorage.setItem('pos.shiftChanged', String(Date.now())); } catch { /* ignore */ }
      setShiftModalOpen(false);
      await loadBootstrap();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'تعذر فتح الوردية');
    }
  };

  const addShiftExpense = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api.post('/shifts/expenses', {
        amount: Number(expAmount),
        category: expCat,
        description: expDesc,
      });
      toast.success('تم تسجيل مصروف الوردية');
      setExpModalOpen(false);
      setExpAmount('');
      setExpDesc('');
      await loadBootstrap();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'تعذر تسجيل المصروف');
    }
  };

  const submitDrawerOpen = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api.post('/shifts/drawer-open', { reason: drawerReason, supervisorPin: drawerPin || null });
      toast.info('تم فتح الدرج (مسجل بالرقابة)');
      setDrawerOpen(false);
      setDrawerReason('');
      setDrawerPin('');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'تعذر فتح الدرج');
    }
  };

  const openWarehouseReceipts = async () => {
    const list = await api.get<PendingVoucher[]>('/stock-vouchers?status=Pending');
    setPendingVouchers(list);
    setVouchersModal(true);
  };

  const openOutletStock = async () => {
    if (!branchId) return;
    const list = await api.get<Array<{ id: string; itemName: string; unit: string; quantity: number; reorderLevel: number }>>(
      `/inventory/branch-stock?branchId=${encodeURIComponent(branchId)}`,
    );
    setOutletStockRows(list);
    setOutletStockModal(true);
  };

  const confirmVoucher = async (id: string) => {
    await api.post(`/stock-vouchers/${id}/confirm`);
    toast.success('تم تأكيد استلام البضاعة');
    await openWarehouseReceipts();
    await loadBootstrap();
  };

  const syncOffline = async () => {
    const res = await flushOfflineQueue();
    setOfflineCount(res.remaining);
    if (res.synced > 0) toast.success(`تمت مزامنة ${res.synced} طلب`);
  };

  if (!boot) return null;

  const activeStation = boot.posStations.find((s) => s.id === (boot.openShift?.posStationId ?? stationId));
  const isTableService = activeBranch?.serviceType !== 'CounterSale';
  const showCatalog = !isTableService || orderType !== 'DineIn' || Boolean(tableId) || Boolean(activeOrder) || branchTables.length === 0;
  const readyKitchenLinesCount = kitchenOrders.reduce((s, o) => s + o.lines.filter((l) => l.readyInKitchen).length, 0);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
      {/* Shift Header Bar (Gazala ShiftHeaderBar style) */}
      <Card>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <Badge tone={boot.openShift ? 'success' : 'danger'} dot>
              <Clock size={13} />
              {boot.openShift ? 'الوردية مفتوحة' : 'الوردية مغلقة'}
            </Badge>
            {activeBranch && (
              <Badge tone="accent">
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <Store size={12} /> {activeBranch.name}
                </span>
              </Badge>
            )}
            {activeStation && (
              <Badge tone="info">
                <Monitor size={13} /> {activeStation.name}
              </Badge>
            )}
            {boot.openShift && (
              <span style={{ fontSize: 'var(--text-xs)', color: 'var(--text-2)' }}>
                العهدة: <strong className="num">{formatMoney(boot.openShift.openingCash)}</strong>
                {(boot.openShift.expensesTotal ?? 0) > 0 && (
                  <> • المصروفات: <strong className="num">{formatMoney(boot.openShift.expensesTotal ?? 0)}</strong></>
                )}
              </span>
            )}
          </div>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <Button size="sm" variant="secondary" icon={<Bell size={14} />} onClick={() => setKitchenModalOpen(true)}>
              تتبع المطبخ {kitchenOrders.length > 0 && <Badge tone={readyKitchenLinesCount > 0 ? 'success' : 'info'}>{kitchenOrders.length}</Badge>}
            </Button>
            {!boot.openShift ? (
              <Button size="sm" icon={<Play size={14} />} onClick={() => setShiftModalOpen(true)}>
                فتح وردية الآن
              </Button>
            ) : (
              <>
                <Button size="sm" variant="secondary" icon={<Wallet size={14} />} onClick={() => setExpModalOpen(true)}>
                  + مصروف وردية
                </Button>
                <Button size="sm" variant="secondary" icon={<DoorOpen size={14} />} onClick={() => setDrawerOpen(true)}>
                  فتح الدرج
                </Button>
                <Button size="sm" variant="secondary" icon={<ClipboardCheck size={14} />} onClick={() => void openWarehouseReceipts()}>
                  استلام مخزون {boot.pendingVouchersCount > 0 && <Badge tone="warning">{boot.pendingVouchersCount}</Badge>}
                </Button>
                <Button size="sm" variant="secondary" icon={<Package size={14} />} onClick={() => void openOutletStock()}>
                  مخزون المنفذ
                </Button>
                <Button size="sm" variant="secondary" icon={<FileText size={14} />} onClick={() => void openPosInvoicesModal()}>
                  الفواتير
                </Button>
                <Link to="/app/orders">
                  <Button size="sm" variant="secondary" icon={<Receipt size={14} />}>طلبات المتجر</Button>
                </Link>
                <Link to="/app/shifts?close=1">
                  <Button size="sm" variant="danger">إغلاق / Z-Report</Button>
                </Link>
              </>
            )}
          </div>
        </div>
      </Card>

      {offlineCount > 0 && (
        <Alert
          tone="warning"
          title={t('pos.syncQueue', { count: offlineCount })}
          action={
            <Button size="sm" icon={<RefreshCw size={14} />} onClick={() => void syncOffline()} disabled={!navigator.onLine}>
              {t('pos.syncNow')}
            </Button>
          }
        >
          {!navigator.onLine && <WifiOff size={14} />}
        </Alert>
      )}

      {/* Gazala Shift Open Panel if no shift open */}
      {!boot.openShift ? (
        <Card title="فتح الوردية وبدء العمل" subtitle="يجب فتح وردية على نقطة البيع المحددة قبل إصدار الفواتير">
          <form onSubmit={openShiftSubmit} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 'var(--space-4)', alignItems: 'end' }}>
            <Field label="المنفذ / الفرع" required>
              <Select value={branchId} onChange={(e) => setBranchId(e.target.value)}>
                {boot.branches.map((b) => (
                  <option key={b.id} value={b.id}>{b.name}</option>
                ))}
              </Select>
            </Field>
            <Field label="جهاز / نقطة البيع">
              <Select value={stationId} onChange={(e) => setStationId(e.target.value)}>
                <option value="">— التلقائي / الافتراضي —</option>
                {branchStations.map((s) => (
                  <option key={s.id} value={s.id}>{s.name} ({s.code})</option>
                ))}
              </Select>
            </Field>
            <Field label="العهدة الافتتاحية بالدرج (ج.م)" required>
              <Input type="number" step="0.01" value={openingCash} onChange={(e) => setOpeningCash(e.target.value)} className="ltr" required />
            </Field>
            <Button type="submit" icon={<Unlock size={16} />}>
              فتح الوردية الآن
            </Button>
          </form>
        </Card>
      ) : (
        <div className="pos-layout">
          {/* Right side in RTL: Branch/Station/Search + Table Grid + Menu Catalog */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
            {/* Search & Branch/Station Bar */}
            <Card>
              <div style={{ display: 'flex', gap: 'var(--space-3)', flexWrap: 'wrap', alignItems: 'center' }}>
                <div style={{ minWidth: 160 }}>
                  <Select value={branchId} onChange={(e) => setBranchId(e.target.value)} disabled={Boolean(boot.openShift)}>
                    {boot.branches.map((b) => (
                      <option key={b.id} value={b.id}>{b.name}</option>
                    ))}
                  </Select>
                </div>
                {branchStations.length > 0 && (
                  <div style={{ minWidth: 160 }}>
                    <Select value={stationId} onChange={(e) => setStationId(e.target.value)} disabled={Boolean(boot.openShift?.posStationId)}>
                      {branchStations.map((s) => (
                        <option key={s.id} value={s.id}>{s.name}</option>
                      ))}
                    </Select>
                  </div>
                )}
                <div ref={searchContainerRef} style={{ flex: 1, minWidth: 220 }}>
                  <SearchInput
                    value={search}
                    onChange={setSearch}
                    placeholder="ابحث عن صنف أو امسح الباركود (F2)..."
                    onKeyDown={(e) => onSearchKey(e.key)}
                  />
                </div>
              </div>
            </Card>

            {/* Gazala TableGrid (when DineIn on a TableService outlet) */}
            {isTableService && orderType === 'DineIn' && (
              <Card
                title={
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                    <Utensils size={16} />
                    خريطة التربيزات — {activeBranch?.name ?? ''}
                  </span>
                }
                actions={
                  <div style={{ display: 'flex', gap: 12, fontSize: 'var(--text-xs)', fontWeight: 700 }}>
                    <Badge tone="success" dot>متاحة</Badge>
                    <Badge tone="warning" dot>مشغولة (حساب مفتوح)</Badge>
                  </div>
                }
              >
                {branchTables.length === 0 ? (
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
                    <span style={{ fontSize: 'var(--text-sm)', color: 'var(--text-3)' }}>
                      لا توجد طاولات مضافة لهذا الفرع بعد — يمكنك التبديل إلى "تيك أواي" أو إضافة طاولات.
                    </span>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <Button size="sm" variant="secondary" onClick={() => setOrderType('Takeaway')}>تيك أواي مباشر</Button>
                      <Link to="/app/tables"><Button size="sm">إدارة الطاولات</Button></Link>
                    </div>
                  </div>
                ) : (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(125px, 1fr))', gap: 10 }}>
                    {branchTables.map((tb) => {
                      const busyOrder = activeOrderByTable.get(tb.id);
                      const isSelected = tableId === tb.id;
                      return (
                        <button
                          key={tb.id}
                          type="button"
                          onClick={() => void selectTable(tb)}
                          style={{
                            padding: '12px 10px',
                            borderRadius: 'var(--radius-md)',
                            border: isSelected
                              ? '2px solid var(--accent)'
                              : busyOrder
                                ? '1px solid var(--warning-text)'
                                : '1px solid var(--border)',
                            background: isSelected
                              ? 'var(--accent)'
                              : busyOrder
                                ? 'var(--warning-soft)'
                                : 'var(--bg-subtle)',
                            color: isSelected ? '#fff' : 'var(--text-1)',
                            display: 'flex',
                            flexDirection: 'column',
                            alignItems: 'center',
                            gap: 4,
                            cursor: 'pointer',
                            transition: 'all 0.15s',
                          }}
                        >
                          <strong style={{ fontSize: 'var(--text-sm)' }}>{tb.name}</strong>
                          <span style={{ fontSize: 11, opacity: 0.8, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                            <Users size={11} /> {tb.capacity} مقاعد
                          </span>
                          {busyOrder ? (
                            <span className="num" style={{ fontSize: 11, fontWeight: 700, color: isSelected ? '#fff' : 'var(--warning-text)' }}>
                              {formatMoney(busyOrder.total)}
                            </span>
                          ) : (
                            <span style={{ fontSize: 11, color: isSelected ? '#fff' : 'var(--success-text)', fontWeight: 600 }}>متاحة</span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </Card>
            )}

            {/* Menu Categories + Items Grid */}
            {showCatalog ? (
              <>
                <Card>
                  <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className={`ui-chip ${catId === '' ? 'ui-chip--active' : ''}`}
                      onClick={() => setCatId('')}
                    >
                      كل الأقسام
                    </button>
                    {boot.categories.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        className={`ui-chip ${catId === c.id ? 'ui-chip--active' : ''}`}
                        onClick={() => setCatId(c.id)}
                      >
                        {lang === 'en' && c.nameEn ? c.nameEn : c.name}
                      </button>
                    ))}
                  </div>
                </Card>

                {visibleItems.length === 0 ? (
                  <Card>
                    <div style={{ textAlign: 'center', padding: 'var(--space-6)', color: 'var(--text-3)' }}>
                      لا توجد أصناف مطابقة — أضف أصنافاً من شاشة "المنيو والوصفات".
                    </div>
                  </Card>
                ) : (
                  <div className="pos-items-grid">
                    {visibleItems.map((it) => (
                      <button key={it.id} type="button" className="pos-item-card" onClick={() => addItem(it)}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 6, width: '100%' }}>
                          <div style={{ fontWeight: 700, fontSize: 'var(--text-sm)', textAlign: 'start' }}>
                            {lang === 'en' && it.nameEn ? it.nameEn : it.name}
                          </div>
                          <Badge tone="neutral">{catNameById.get(it.categoryId) ?? 'عام'}</Badge>
                        </div>
                        {it.sku && <span className="ltr" style={{ fontSize: 11, color: 'var(--text-3)' }}>{it.sku}</span>}
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', marginTop: 8, paddingTop: 8, borderTop: '1px solid var(--border)' }}>
                          <div className="pos-item-card__price num">{formatMoney(it.price)}</div>
                          <span style={{ width: 26, height: 26, borderRadius: 8, background: 'var(--bg-subtle)', display: 'grid', placeItems: 'center' }}>
                            <Plus size={14} />
                          </span>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </>
            ) : (
              <Card>
                <div style={{ textAlign: 'center', padding: 'var(--space-6)', color: 'var(--text-3)' }}>
                  اضغط على أي طاولة من خريطة التربيزات لفتح حسابها أو البدء في إضافة أصناف المنيو.
                </div>
              </Card>
            )}
          </div>

          {/* Left side in RTL: OrderCartPanel */}
          <Card
            className="pos-cart"
            title={
              activeOrder
                ? `حساب مفتوح #${activeOrder.number}`
                : orderType === 'DineIn' && tableId
                  ? `طاولة: ${branchTables.find((x) => x.id === tableId)?.name ?? ''}`
                  : orderType === 'Delivery'
                    ? 'طلب توصيل (ديليفري)'
                    : 'بيع مباشر / تيك أواي'
            }
            actions={
              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <Badge tone="accent">{cart.reduce((s, c) => s + c.qty, 0)}</Badge>
                {activeOrder && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setActiveOrder(null);
                      setTableId('');
                      setCart([]);
                    }}
                  >
                    طلب جديد
                  </Button>
                )}
              </div>
            }
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
              {!activeOrder && (
                <Segmented
                  block
                  value={orderType}
                  onChange={(v) => {
                    setOrderType(v as typeof orderType);
                    if (v !== 'DineIn') setTableId('');
                  }}
                  items={[
                    { value: 'DineIn', label: 'صالة' },
                    { value: 'Takeaway', label: 'تيك أواي' },
                    { value: 'Delivery', label: 'ديليفري' },
                  ]}
                />
              )}

              {orderType === 'Delivery' && !activeOrder && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
                  <Select value={zoneId} onChange={(e) => setZoneId(e.target.value)}>
                    {boot.zones.map((z) => (
                      <option key={z.id} value={z.id}>{z.name} ({formatMoney(z.fee)})</option>
                    ))}
                  </Select>
                  <Input placeholder="اسم العميل" value={customerName} onChange={(e) => setCustomerName(e.target.value)} />
                  <Input placeholder="رقم الموبايل" value={phone} onChange={(e) => setPhone(e.target.value)} className="ltr" />
                  <Input placeholder="عنوان التوصيل" value={address} onChange={(e) => setAddress(e.target.value)} />
                </div>
              )}

              {/* Existing open order lines if table was already busy */}
              {activeOrder && (
                <div style={{ padding: 10, borderRadius: 'var(--radius-sm)', background: 'var(--bg-subtle)', border: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 'var(--text-xs)', fontWeight: 700 }}>
                    <span>أصناف الطلب المفتوح حالياً</span>
                    <StatusPill status={activeOrder.status} label={statusLabel(activeOrder.status)} />
                  </div>
                  <div style={{ maxHeight: 140, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 4 }}>
                    {activeOrder.lines.filter((l) => !l.isVoided).map((l) => (
                      <div key={l.id} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 'var(--text-xs)' }}>
                        <span><strong className="num">{l.quantity}×</strong> {l.name}</span>
                        <span className="num">{formatMoney(l.value)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <hr />

              {/* Current Cart (either new order items or additions to open order) */}
              {cart.length === 0 ? (
                <div style={{ textAlign: 'center', color: 'var(--text-3)', paddingBlock: 'var(--space-4)', fontSize: 'var(--text-sm)' }}>
                  <ShoppingBag size={24} style={{ marginInline: 'auto', marginBottom: 6 }} />
                  {activeOrder ? 'اختر أصنافاً إضافية لإلحاقها بالطلب أو اضغط تحصيل الحساب' : 'اختر أصنافاً من القائمة لإضافتها للطلب'}
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)', maxHeight: 220, overflowY: 'auto' }}>
                  {cart.map((c) => (
                    <div
                      key={c.item.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 'var(--space-2)',
                        padding: 'var(--space-2)',
                        borderRadius: 'var(--radius-sm)',
                        background: 'var(--bg-subtle)',
                      }}
                    >
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ fontSize: 'var(--text-sm)', fontWeight: 600 }}>{c.item.name}</div>
                        <div className="num" style={{ fontSize: 'var(--text-xs)', color: 'var(--text-3)' }}>
                          {formatMoney(c.item.price)} × {c.qty}
                        </div>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() =>
                            setCart((prev) =>
                              prev.map((x) => (x.item.id === c.item.id ? { ...x, qty: x.qty - 1 } : x)).filter((x) => x.qty > 0),
                            )
                          }
                        >
                          <Minus size={14} />
                        </Button>
                        <span className="num" style={{ minWidth: 22, textAlign: 'center', fontWeight: 600 }}>
                          {c.qty}
                        </span>
                        <Button size="sm" variant="secondary" onClick={() => addItem(c.item)}>
                          <Plus size={14} />
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setCart((prev) => prev.filter((x) => x.item.id !== c.item.id))}
                        >
                          <Trash2 size={14} />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Promo Coupon & Manual Discount (for new orders) */}
              {!activeOrder && (
                <>
                  {appliedCoupon ? (
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '6px 10px', background: 'var(--bg-subtle)', borderRadius: 'var(--radius-sm)' }}>
                      <Badge tone="success"><TicketPercent size={13} /> {appliedCoupon.code} (-{formatMoney(appliedCoupon.discountAmount)})</Badge>
                      <Button size="sm" variant="ghost" onClick={() => setAppliedCoupon(null)}><X size={14} /></Button>
                    </div>
                  ) : (
                    <div style={{ display: 'flex', gap: 6 }}>
                      <Input
                        placeholder="كود الخصم (كوبون)"
                        value={couponInput}
                        onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                        className="ltr"
                      />
                      <Button size="sm" variant="secondary" onClick={() => void applyCoupon()} disabled={cart.length === 0}>
                        تطبيق
                      </Button>
                    </div>
                  )}

                  {!appliedCoupon && (
                    <>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--space-2)' }}>
                        <Select value={discKind} onChange={(e) => setDiscKind(e.target.value as typeof discKind)}>
                          <option value="None">الخصم: 0</option>
                          <option value="Percent">نسبة %</option>
                          <option value="Fixed">مبلغ ج.م</option>
                        </Select>
                        {discKind !== 'None' && (
                          <Input type="number" min={0} step="0.01" placeholder="القيمة" value={discVal} onChange={(e) => setDiscVal(e.target.value)} />
                        )}
                      </div>
                      {discKind !== 'None' && Number(discVal) > 0 && (
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--space-2)' }}>
                          <Input placeholder="سبب الخصم" value={discReason} onChange={(e) => setDiscReason(e.target.value)} />
                          <Input placeholder="رقم المشرف (PIN)" value={supervisorPin} onChange={(e) => setSupervisorPin(e.target.value)} className="ltr" />
                        </div>
                      )}
                    </>
                  )}
                </>
              )}

              <hr />

              {/* Financial Summary */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 'var(--text-sm)' }}>
                {activeOrder ? (
                  <>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span>حساب الطلب المفتوح</span>
                      <span className="num">{formatMoney(activeOrderRemaining)}</span>
                    </div>
                    {cart.length > 0 && (
                      <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--accent-text)' }}>
                        <span>+ إضافات جديدة</span>
                        <span className="num">{formatMoney(totals.total)}</span>
                      </div>
                    )}
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 'var(--text-lg)', fontWeight: 700, paddingTop: 6, borderTop: '1px solid var(--border)' }}>
                      <span>المطلوب تحصيله</span>
                      <span className="num" style={{ color: 'var(--accent-text)' }}>{formatMoney(amountDueForCheckout)}</span>
                    </div>
                  </>
                ) : (
                  <>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span>المجموع</span>
                      <span className="num">{formatMoney(totals.subtotal)}</span>
                    </div>
                    {totals.discount > 0 && (
                      <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--danger-text)' }}>
                        <span>الخصم</span>
                        <span className="num">-{formatMoney(totals.discount)}</span>
                      </div>
                    )}
                    {totals.service > 0 && (
                      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                        <span>الخدمة</span>
                        <span className="num">{formatMoney(totals.service)}</span>
                      </div>
                    )}
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span>الضريبة</span>
                      <span className="num">{formatMoney(totals.tax)}</span>
                    </div>
                    {totals.delivery > 0 && (
                      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                        <span>التوصيل</span>
                        <span className="num">{formatMoney(totals.delivery)}</span>
                      </div>
                    )}
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 'var(--text-lg)', fontWeight: 700, paddingTop: 6, borderTop: '1px solid var(--border)' }}>
                      <span>الإجمالي</span>
                      <span className="num" style={{ color: 'var(--accent-text)' }}>{formatMoney(totals.total)}</span>
                    </div>
                  </>
                )}
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--space-2)' }}>
                <Button
                  variant="secondary"
                  icon={<Send size={14} />}
                  disabled={cart.length === 0}
                  loading={submitting}
                  onClick={() => void submitOrder(false)}
                >
                  {activeOrder ? 'حفظ الإضافة للمطبخ' : 'حفظ / إرسال للمطبخ'}
                </Button>
                <Button
                  disabled={cart.length === 0 && !activeOrder}
                  onClick={() => {
                    setSplitMode(false);
                    setPayAmount(String(amountDueForCheckout));
                    setPayOpen(true);
                  }}
                >
                  دفع وإتمام (F9)
                </Button>
              </div>
              {(activeOrder || cart.length > 0) && (
                <Button
                  variant="ghost"
                  size="sm"
                  icon={<Printer size={14} />}
                  onClick={openCurrentBillPreview}
                  style={{ width: '100%' }}
                >
                  {activeOrder ? 'عرض / طباعة فاتورة الطاولة' : 'معاينة الفاتورة المبدئية'}
                </Button>
              )}
            </div>
          </Card>
        </div>
      )}

      {/* Checkout Modal (Gazala CheckoutModal style) */}
      <Modal
        open={payOpen}
        onClose={() => setPayOpen(false)}
        title="تحصيل الحساب وإتمام الفاتورة"
        footer={
          <>
            <Button variant="secondary" onClick={() => setPayOpen(false)}>إلغاء</Button>
            <Button icon={<Check size={16} />} loading={submitting} onClick={() => void submitOrder(true)}>
              تأكيد الدفع والطباعة
            </Button>
          </>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: 'var(--space-3)', background: 'var(--bg-subtle)', borderRadius: 'var(--radius-md)' }}>
            <div>
              <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-3)' }}>المبلغ المطلوب</div>
              <div className="num" style={{ fontSize: 'var(--text-2xl)', fontWeight: 700, color: 'var(--accent-text)' }}>
                {formatMoney(amountDueForCheckout)}
              </div>
            </div>
            <Button size="sm" variant={splitMode ? 'primary' : 'secondary'} icon={<Split size={14} />} onClick={() => setSplitMode((v) => !v)}>
              دفع متعدد
            </Button>
          </div>

          {!splitMode ? (
            <>
              <Segmented
                block
                value={payMethod}
                onChange={(v) => setPayMethod(v as typeof payMethod)}
                items={[
                  { value: 'Cash', label: 'كاش' },
                  { value: 'Card', label: 'فيزا / بطاقة' },
                  { value: 'VodafoneCash', label: 'فودافون كاش' },
                  { value: 'InstaPay', label: 'إنستا باي' },
                ]}
              />

              <Field label="المبلغ المدفوع من العميل">
                <Input type="number" step="0.01" value={payAmount} onChange={(e) => setPayAmount(e.target.value)} className="ltr" />
              </Field>

              {payMethod === 'Cash' && (
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {[
                    amountDueForCheckout,
                    Math.ceil(amountDueForCheckout / 50) * 50,
                    Math.ceil(amountDueForCheckout / 100) * 100,
                    200,
                    500,
                  ]
                    .filter((v, i, arr) => v > 0 && arr.indexOf(v) === i)
                    .map((v, idx) => (
                      <Button key={idx} size="sm" variant="secondary" type="button" onClick={() => setPayAmount(String(v))}>
                        {idx === 0 ? 'المبلغ كامل' : `${v}`}
                      </Button>
                    ))}
                </div>
              )}

              {payMethod === 'Cash' && Number(payAmount) > amountDueForCheckout && (
                <Alert tone="info">
                  الباقي للعميل: <strong className="num">{formatMoney(Number(payAmount) - amountDueForCheckout)}</strong>
                </Alert>
              )}

              {(payMethod === 'VodafoneCash' || payMethod === 'InstaPay') && (
                <Field label="رقم المرجع / التحويل" required>
                  <Input value={payRef} onChange={(e) => setPayRef(e.target.value)} placeholder="TRX-123456" className="ltr" required />
                </Field>
              )}
            </>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
              <div className="grid-2">
                <Field label="كاش"><Input type="number" step="0.01" value={splitCash} onChange={(e) => setSplitCash(e.target.value)} className="ltr" /></Field>
                <Field label="فيزا"><Input type="number" step="0.01" value={splitCard} onChange={(e) => setSplitCard(e.target.value)} className="ltr" /></Field>
                <Field label="فودافون كاش"><Input type="number" step="0.01" value={splitVf} onChange={(e) => setSplitVf(e.target.value)} className="ltr" /></Field>
                <Field label="إنستا باي"><Input type="number" step="0.01" value={splitIp} onChange={(e) => setSplitIp(e.target.value)} className="ltr" /></Field>
              </div>
              {(Number(splitVf) > 0 || Number(splitIp) > 0) && (
                <Field label="رقم المرجع" required>
                  <Input value={splitRef} onChange={(e) => setSplitRef(e.target.value)} placeholder="TRX-123456" className="ltr" required />
                </Field>
              )}
              <Alert tone="info">
                إجمالي المدفوع: <strong className="num">{formatMoney((Number(splitCash) || 0) + (Number(splitCard) || 0) + (Number(splitVf) || 0) + (Number(splitIp) || 0))}</strong>
              </Alert>
            </div>
          )}
        </div>
      </Modal>

      {/* Open Shift Modal */}
      <Modal open={shiftModalOpen} onClose={() => setShiftModalOpen(false)} title="فتح وردية الكاشير" size="sm">
        <form onSubmit={openShiftSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          <Field label="الفرع">
            <Select value={branchId} onChange={(e) => setBranchId(e.target.value)}>
              {boot.branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </Select>
          </Field>
          <Field label="جهاز الكاشير">
            <Select value={stationId} onChange={(e) => setStationId(e.target.value)}>
              <option value="">— التلقائي —</option>
              {branchStations.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </Select>
          </Field>
          <Field label="العهدة الافتتاحية بالدرج" required>
            <Input type="number" step="0.01" value={openingCash} onChange={(e) => setOpeningCash(e.target.value)} className="ltr" required />
          </Field>
          <Button type="submit">فتح الوردية</Button>
        </form>
      </Modal>

      {/* Shift Expense Modal */}
      <Modal open={expModalOpen} onClose={() => setExpModalOpen(false)} title="تسجيل مصروف وردية" size="sm">
        <form onSubmit={addShiftExpense} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          <Field label="التصنيف">
            <Select value={expCat} onChange={(e) => setExpCat(e.target.value)}>
              <option value="مستلزمات تشغيل">مستلزمات تشغيل</option>
              <option value="نثريات وتوصيل">نثريات وتوصيل</option>
              <option value="صيانة سريعة">صيانة سريعة</option>
              <option value="مصروفات عامة">مصروفات عامة</option>
            </Select>
          </Field>
          <Field label="المبلغ" required><Input type="number" step="0.01" value={expAmount} onChange={(e) => setExpAmount(e.target.value)} className="ltr" required /></Field>
          <Field label="الوصف" required><Input value={expDesc} onChange={(e) => setExpDesc(e.target.value)} required /></Field>
          <Button type="submit">حفظ</Button>
        </form>
      </Modal>

      {/* Open Cash Drawer No-Sale */}
      <Modal open={drawerOpen} onClose={() => setDrawerOpen(false)} title="فتح الدرج بدون عملية بيع" size="sm">
        <form onSubmit={submitDrawerOpen} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          <Field label="السبب" required><Input value={drawerReason} onChange={(e) => setDrawerReason(e.target.value)} required /></Field>
          <Field label="رقم المشرف (PIN)"><Input value={drawerPin} onChange={(e) => setDrawerPin(e.target.value)} className="ltr" /></Field>
          <Button type="submit">تأكيد</Button>
        </form>
      </Modal>

      {/* Pending Warehouse Receipts */}
      <Modal open={vouchersModal} onClose={() => setVouchersModal(false)} title="أذون المخزون بانتظار الاستلام" size="lg">
        {pendingVouchers.length === 0 ? (
          <div style={{ textAlign: 'center', padding: 'var(--space-6)', color: 'var(--text-3)' }}>لا توجد أذون معلقة حاليًا</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
            {pendingVouchers.map((v) => (
              <Card
                key={v.id}
                title={<span className="ltr">{v.voucherNumber}</span>}
                subtitle={`${v.fromBranchName ?? 'مشتريات'} ← ${v.toBranchName ?? ''}`}
                actions={<Button size="sm" icon={<Check size={14} />} onClick={() => void confirmVoucher(v.id)}>تأكيد استلام</Button>}
              >
                <div style={{ fontSize: 'var(--text-sm)' }}>
                  {v.items.map((i) => (
                    <div key={i.id}>{i.itemName}: <strong className="num">{i.quantity} {i.unit}</strong></div>
                  ))}
                  {v.notes && <div style={{ color: 'var(--text-3)', marginTop: 4 }}>{v.notes}</div>}
                </div>
              </Card>
            ))}
          </div>
        )}
      </Modal>

      {/* Cashier Outlet Stock Modal */}
      <Modal open={outletStockModal} onClose={() => setOutletStockModal(false)} title={`مخزون المنفذ: ${activeBranch?.name ?? ''}`} size="lg">
        {outletStockRows.length === 0 ? (
          <div style={{ textAlign: 'center', padding: 'var(--space-6)', color: 'var(--text-3)' }}>
            لا توجد أرصدة مصروفة لهذا المنفذ حالياً
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {outletStockRows.map((row) => (
              <div
                key={row.id}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  padding: '10px 14px',
                  background: 'var(--bg-subtle)',
                  borderRadius: 8,
                }}
              >
                <strong>{row.itemName}</strong>
                <Badge tone={row.quantity <= row.reorderLevel ? 'danger' : 'success'} dot>
                  <span className="num">{row.quantity} {row.unit}</span>
                </Badge>
              </div>
            ))}
          </div>
        )}
      </Modal>

      {/* Kitchen Tracker Modal (Gazala KDS Tracker for Cashier) */}
      <Modal
        open={kitchenModalOpen}
        onClose={() => setKitchenModalOpen(false)}
        title={`متابعة طلبات المطبخ — ${activeBranch?.name ?? ''}`}
        size="lg"
        footer={
          <div style={{ display: 'flex', gap: 8 }}>
            <Link to={branchId ? `/app/kitchen?branchId=${branchId}` : '/app/kitchen'}>
              <Button variant="secondary" icon={<ChefHat size={14} />}>فتح شاشة المطبخ الكاملة</Button>
            </Link>
            <Button onClick={() => setKitchenModalOpen(false)}>إغلاق</Button>
          </div>
        }
      >
        {kitchenOrders.length === 0 ? (
          <div style={{ textAlign: 'center', padding: 'var(--space-6)', color: 'var(--text-3)' }}>
            لا توجد طلبات قيد التحضير بالمطبخ حالياً
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {kitchenOrders.map((ko) => (
              <Card
                key={ko.id}
                title={<span className="ltr">#{ko.number}</span>}
                actions={<StatusPill status={ko.status} label={statusLabel(ko.status)} />}
              >
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {ko.lines.map((l) => (
                    <div key={l.id} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 'var(--text-sm)' }}>
                      <span><strong className="num">{l.quantity}×</strong> {l.name}</span>
                      <Badge tone={l.readyInKitchen ? 'success' : 'warning'}>
                        {l.readyInKitchen ? 'جاهز للتسليم' : <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><Flame size={11} /> قيد التحضير</span>}
                      </Badge>
                    </div>
                  ))}
                </div>
              </Card>
            ))}
          </div>
        )}
      </Modal>

      {/* POS Cashier Invoices Modal (Gazala Shift/Table Bills) */}
      <Modal
        open={invoicesModalOpen}
        onClose={() => setInvoicesModalOpen(false)}
        title={`فواتير الكاشير — ${activeBranch?.name ?? ''}`}
        size="lg"
        footer={<Button onClick={() => setInvoicesModalOpen(false)}>إغلاق</Button>}
      >
        <div style={{ display: 'flex', gap: 8, marginBottom: 'var(--space-3)' }}>
          <Button
            size="sm"
            variant={invoicesScope === 'shift' ? 'primary' : 'secondary'}
            onClick={() => void openPosInvoicesModal('shift')}
          >
            فواتير الوردية الحالية
          </Button>
          <Button
            size="sm"
            variant={invoicesScope === 'all' ? 'primary' : 'secondary'}
            onClick={() => void openPosInvoicesModal('all')}
          >
            كل الفواتير
          </Button>
        </div>
        {invoicesLoading ? (
          <div style={{ textAlign: 'center', padding: 'var(--space-6)', color: 'var(--text-3)' }}>جاري تحميل الفواتير...</div>
        ) : posInvoices.length === 0 ? (
          <div style={{ textAlign: 'center', padding: 'var(--space-6)', color: 'var(--text-3)' }}>لا توجد فواتير مسجلة لهذا المنفذ بعد</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, maxHeight: '60vh', overflowY: 'auto' }}>
            {posInvoices.map((inv) => {
              const tblName = inv.tableId ? boot.tables.find((tb) => tb.id === inv.tableId)?.name : undefined;
              const isOpenBill = inv.status !== 'Completed' && inv.status !== 'Cancelled' && inv.status !== 'Rejected';
              return (
                <div
                  key={inv.id}
                  style={{
                    padding: '12px 14px',
                    borderRadius: 'var(--radius-md)',
                    border: '1px solid var(--border)',
                    background: 'var(--bg-subtle)',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 12,
                    flexWrap: 'wrap',
                  }}
                >
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <strong className="ltr">#{inv.number}</strong>
                      <Badge tone="neutral">
                        {tblName ? `صالة — ${tblName}` : orderTypeArabic(inv.type)}
                      </Badge>
                      <StatusPill status={inv.status} label={statusLabel(inv.status)} />
                      <Badge tone={inv.paymentStatus === 'Paid' ? 'success' : 'warning'}>
                        {inv.paymentStatus === 'Paid' ? 'مدفوعة' : 'غير مدفوعة'}
                      </Badge>
                    </div>
                    <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-3)' }}>
                      {inv.createdUtc ? formatDate(inv.createdUtc) : ''} • {inv.lines.filter((l) => !l.isVoided).length} صنف
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <strong className="num" style={{ fontSize: 'var(--text-base)', color: 'var(--accent-text)' }}>
                      {formatMoney(inv.total)}
                    </strong>
                    <Button
                      size="sm"
                      variant="secondary"
                      icon={<Printer size={14} />}
                      onClick={() => setReceipt(buildReceiptFromOrder(inv, 0))}
                    >
                      عرض الفاتورة
                    </Button>
                    {isOpenBill && (
                      <Button
                        size="sm"
                        onClick={() => {
                          if (inv.type === 'DineIn' && inv.tableId) {
                            setOrderType('DineIn');
                            setTableId(inv.tableId);
                          }
                          setActiveOrder(inv);
                          setCart([]);
                          setInvoicesModalOpen(false);
                        }}
                      >
                        فتح بالسلة
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Modal>

      {/* Thermal Receipt Preview (Gazala Tax/Table Invoice) */}
      <Modal
        open={Boolean(receipt)}
        onClose={() => setReceipt(null)}
        title={receipt ? `فاتورة #${receipt.number}` : ''}
        size="sm"
        footer={
          <>
            <Button variant="secondary" icon={<Printer size={16} />} onClick={() => window.print()}>
              طباعة الفاتورة
            </Button>
            <Button onClick={() => setReceipt(null)}>إغلاق</Button>
          </>
        }
      >
        {receipt && (() => {
          let printCfg: { brandName?: string; headerMessage?: string; footerLine1?: string; footerLine2?: string; paperWidth?: string } = {};
          try {
            const raw = localStorage.getItem('receipt_print_settings');
            if (raw) printCfg = JSON.parse(raw);
          } catch { /* ignore */ }
          return (
            <div
              className="printable-receipt"
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 'var(--space-2)',
                fontSize: 'var(--text-sm)',
                maxWidth: printCfg.paperWidth === '58mm' ? 240 : undefined,
                marginInline: 'auto',
              }}
            >
              <div style={{ textAlign: 'center', marginBottom: 4 }}>
                {printCfg.brandName && <div style={{ fontWeight: 800, fontSize: 'var(--text-base)' }}>{printCfg.brandName}</div>}
                <strong>{receipt.branchName}</strong>
                {receipt.stationName && <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-3)' }}>{receipt.stationName}</div>}
                {printCfg.headerMessage && <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-2)', marginTop: 2 }}>{printCfg.headerMessage}</div>}
                <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-2)', marginTop: 6 }}>
                  <span className="ltr">#{receipt.number}</span>
                  {receipt.createdAt && <> • {formatDate(receipt.createdAt)}</>}
                </div>
                <div style={{ display: 'flex', justifyContent: 'center', gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
                  {receipt.orderTypeLabel && (
                    <Badge tone="neutral">{receipt.tableName ? `${receipt.orderTypeLabel} — ${receipt.tableName}` : receipt.orderTypeLabel}</Badge>
                  )}
                  {receipt.paymentStatusLabel && (
                    <Badge tone={receipt.isUnpaid ? 'warning' : 'success'}>{receipt.paymentStatusLabel}</Badge>
                  )}
                </div>
                {(receipt.customerName || receipt.phone) && (
                  <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-2)', marginTop: 4 }}>
                    {receipt.customerName} {receipt.phone ? `(${receipt.phone})` : ''}
                  </div>
                )}
              </div>
              <hr />
              <div style={{ display: 'grid', gridTemplateColumns: '1fr auto auto', gap: '4px 10px', fontSize: 'var(--text-xs)', fontWeight: 700, color: 'var(--text-3)', paddingBottom: 4, borderBottom: '1px dashed var(--border)' }}>
                <span>الصنف</span>
                <span>الكمية</span>
                <span>القيمة</span>
              </div>
              {receipt.lines.map((l, idx) => (
                <div key={`${l.name}-${idx}`} style={{ display: 'grid', gridTemplateColumns: '1fr auto auto', gap: '4px 10px', alignItems: 'center' }}>
                  <span>{l.name}</span>
                  <span className="num">×{l.qty}</span>
                  <span className="num">{formatMoney(l.price * l.qty)}</span>
                </div>
              ))}
              <hr />
              <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>المجموع</span><span className="num">{formatMoney(receipt.subtotal)}</span></div>
              {receipt.discount > 0 && <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--danger-text)' }}><span>الخصم</span><span className="num">-{formatMoney(receipt.discount)}</span></div>}
              {receipt.service > 0 && <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>الخدمة</span><span className="num">{formatMoney(receipt.service)}</span></div>}
              <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>الضريبة</span><span className="num">{formatMoney(receipt.tax)}</span></div>
              {receipt.delivery > 0 && <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>التوصيل</span><span className="num">{formatMoney(receipt.delivery)}</span></div>}
              <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 800, fontSize: 'var(--text-base)', paddingTop: 4, borderTop: '1px solid var(--border)' }}>
                <span>الإجمالي</span>
                <span className="num">{formatMoney(receipt.total)}</span>
              </div>
              {receipt.paid > 0 && (
                <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--success-text)' }}>
                  <span>المدفوع</span>
                  <span className="num">{formatMoney(receipt.paid)}</span>
                </div>
              )}
              {receipt.remaining > 0 && (
                <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700, color: 'var(--warning-text)' }}>
                  <span>المتبقي للدفع</span>
                  <span className="num">{formatMoney(receipt.remaining)}</span>
                </div>
              )}
              {receipt.change > 0 && (
                <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--accent-text)' }}>
                  <span>الباقي للعميل</span>
                  <span className="num">{formatMoney(receipt.change)}</span>
                </div>
              )}
              {(printCfg.footerLine1 || printCfg.footerLine2) ? (
                <div style={{ textAlign: 'center', marginTop: 8, paddingTop: 6, borderTop: '1px dashed var(--border)', fontSize: 'var(--text-xs)', color: 'var(--text-3)' }}>
                  {printCfg.footerLine1 && <div>{printCfg.footerLine1}</div>}
                  {printCfg.footerLine2 && <div>{printCfg.footerLine2}</div>}
                </div>
              ) : (
                <div style={{ textAlign: 'center', marginTop: 8, paddingTop: 6, borderTop: '1px dashed var(--border)', fontSize: 'var(--text-xs)', color: 'var(--text-3)' }}>
                  شكراً لزيارتكم
                </div>
              )}
            </div>
          );
        })()}
      </Modal>
    </div>
  );
}
