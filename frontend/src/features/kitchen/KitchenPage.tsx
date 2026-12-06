import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Check, CheckCircle2, ChefHat, Clock, Flame, RefreshCw } from 'lucide-react';
import { api } from '@/api/client';
import { useT } from '@/i18n';
import { Badge, Button, Card, EmptyState, PageHeader, Segmented, Select, StatCard, StatusPill, useToast } from '@/ui';

interface KitchenOrder {
  id: string;
  branchId?: string;
  branchName?: string;
  number: string;
  type: string;
  source: string;
  status: string;
  notes?: string;
  createdUtc: string;
  lines: Array<{ id: string; name: string; station: string; quantity: number; notes?: string; readyInKitchen: boolean }>;
}

const TYPE_LABELS: Record<string, string> = {
  DineIn: 'صالة',
  Takeaway: 'تيك أواي',
  Delivery: 'ديليفري',
};

export function KitchenPage() {
  const { t, statusLabel } = useT();
  const toast = useToast();
  const [searchParams] = useSearchParams();
  const [station, setStation] = useState('');
  const [branchId, setBranchId] = useState(() => searchParams.get('branchId') ?? '');
  const [branches, setBranches] = useState<Array<{ id: string; name: string; kind: string }>>([]);
  const [orders, setOrders] = useState<KitchenOrder[]>([]);

  useEffect(() => {
    void api.get<Array<{ id: string; name: string; kind: string }>>('/branches').then(setBranches).catch(() => {});
  }, []);

  const load = async () => {
    const qs = new URLSearchParams();
    if (station) qs.set('station', station);
    if (branchId) qs.set('branchId', branchId);
    const q = qs.toString();
    setOrders(await api.get<KitchenOrder[]>(`/kitchen/orders${q ? `?${q}` : ''}`));
  };

  useEffect(() => {
    void load();
    const id = setInterval(() => void load(), 10000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [station, branchId]);

  const toggleLine = async (orderId: string, lineId: string) => {
    await api.post(`/orders/${orderId}/lines/${lineId}/ready`);
    void load();
  };

  const markOrderReady = async (orderId: string) => {
    await api.post(`/orders/${orderId}/status`, { status: 'Ready' });
    toast.success('الطلب جاهز للتسليم');
    void load();
  };

  const minsAgo = (iso: string) => Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000));
  const formatAgo = (mins: number) => {
    if (mins < 1) return 'الآن';
    if (mins < 60) return `${mins} د`;
    return `${Math.floor(mins / 60)} س ${mins % 60} د`;
  };

  const stats = useMemo(() => {
    const waiting = orders.filter((o) => o.status === 'Confirmed').length;
    const cooking = orders.filter((o) => o.status === 'InKitchen').length;
    const ready = orders.filter((o) => o.status === 'Ready').length;
    return { total: orders.length, waiting, cooking, ready };
  }, [orders]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-5)' }}>
      <PageHeader
        title="شاشة المطبخ (KDS)"
        description="متابعة وتجهيز الطلبات الواردة من الكاشير والصالة والـ QR لحظياً"
        actions={
          <div style={{ display: 'flex', gap: 'var(--space-3)', flexWrap: 'wrap', alignItems: 'center' }}>
            <div style={{ minWidth: 180 }}>
              <Select value={branchId} onChange={(e) => setBranchId(e.target.value)}>
                <option value="">كل المطابخ والمنافذ</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>{b.name}</option>
                ))}
              </Select>
            </div>
            <Segmented
              value={station}
              onChange={setStation}
              items={[
                { value: '', label: t('common.all') },
                { value: 'kitchen', label: 'المطبخ' },
                { value: 'bar', label: 'البار' },
                { value: 'dessert', label: 'الحلويات' },
              ]}
            />
            <Button variant="secondary" icon={<RefreshCw size={15} />} onClick={() => void load()}>
              تحديث
            </Button>
          </div>
        }
      />

      <div className="grid-stats">
        <StatCard label="إجمالي الطلبات النشطة" value={stats.total} icon={<ChefHat size={18} />} />
        <StatCard label="بانتظار البدء" value={stats.waiting} tone="warning" icon={<Clock size={18} />} />
        <StatCard label="جاري التحضير" value={stats.cooking} tone="info" icon={<Flame size={18} />} />
        <StatCard label="جاهز للتسليم" value={stats.ready} tone="success" icon={<CheckCircle2 size={18} />} />
      </div>

      {orders.length === 0 ? (
        <Card>
          <EmptyState icon={<ChefHat size={28} />} title="لا توجد طلبات بالمطبخ حالياً" />
        </Card>
      ) : (
        <div className="kds-grid">
          {orders.map((o) => {
            const mins = minsAgo(o.createdUtc);
            return (
              <Card
                key={o.id}
                title={<span className="ltr">#{o.number}</span>}
                subtitle={`${TYPE_LABELS[o.type] ?? o.type}${o.branchName ? ` • ${o.branchName}` : ''}`}
                actions={
                  <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                    <Badge tone={mins >= 15 ? 'danger' : mins >= 10 ? 'warning' : 'info'}>
                      <Clock size={12} /> <span className="num">{formatAgo(mins)}</span>
                    </Badge>
                    <StatusPill status={o.status} label={statusLabel(o.status)} />
                  </div>
                }
                footer={
                  o.status !== 'Ready' && (
                    <Button block icon={<Check size={16} />} onClick={() => void markOrderReady(o.id)}>
                      تجهيز كامل الطلب
                    </Button>
                  )
                }
              >
                <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
                  {o.lines.map((l) => (
                    <button
                      key={l.id}
                      type="button"
                      onClick={() => void toggleLine(o.id, l.id)}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: 'var(--space-2) var(--space-3)',
                        borderRadius: 'var(--radius-sm)',
                        border: '1px solid var(--border)',
                        background: l.readyInKitchen ? 'var(--success-soft)' : 'var(--bg-subtle)',
                        textAlign: 'start',
                        cursor: 'pointer',
                      }}
                    >
                      <div>
                        <div style={{ fontWeight: 600, textDecoration: l.readyInKitchen ? 'line-through' : undefined }}>
                          <span className="num">{l.quantity}×</span> {l.name}
                        </div>
                        {l.notes && <div style={{ fontSize: 'var(--text-xs)', color: 'var(--warning-text)' }}>{l.notes}</div>}
                      </div>
                      <Badge tone={l.readyInKitchen ? 'success' : 'neutral'}>{l.readyInKitchen ? 'جاهز' : l.station}</Badge>
                    </button>
                  ))}
                  {o.notes && <div style={{ fontSize: 'var(--text-xs)', color: 'var(--warning-text)' }}>ملاحظة: {o.notes}</div>}
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
