import { useEffect, useState } from 'react';
import { Minus, Plus, Send, UtensilsCrossed } from 'lucide-react';
import { ApiError, api } from '@/api/client';
import { useT } from '@/i18n';
import { Badge, Button, Card, Modal, PageHeader, StatusPill, useToast } from '@/ui';

interface TableTile {
  id: string;
  branchId: string;
  name: string;
  capacity: number;
  section?: string;
  occupied: boolean;
  activeOrders: Array<{ id: string; number: string; status: string; paymentStatus: string; total: number; itemsCount: number }>;
}

interface MenuItem {
  id: string;
  name: string;
  price: number;
  isAvailable: boolean;
}

export function CaptainPage() {
  const { t, formatMoney, statusLabel } = useT();
  const toast = useToast();

  const [tables, setTables] = useState<TableTile[]>([]);
  const [items, setItems] = useState<MenuItem[]>([]);
  const [selectedTable, setSelectedTable] = useState<TableTile | null>(null);
  const [cart, setCart] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState(false);

  const load = async () => {
    const [tb, mi] = await Promise.all([
      api.get<TableTile[]>('/captain/tables'),
      api.get<MenuItem[]>('/menu/items'),
    ]);
    setTables(tb);
    setItems(mi.filter((i) => i.isAvailable));
  };

  useEffect(() => {
    void load();
  }, []);

  const sendOrder = async () => {
    if (!selectedTable) return;
    const lines = Object.entries(cart)
      .filter(([, q]) => q > 0)
      .map(([menuItemId, quantity]) => ({ menuItemId, quantity }));
    if (lines.length === 0) return;

    setBusy(true);
    try {
      const ord = await api.post<{ number: string }>('/orders', {
        branchId: selectedTable.branchId,
        source: 'Captain',
        type: 'DineIn',
        tableId: selectedTable.id,
        lines,
      });
      await api.post(`/orders/${(ord as { id?: string }).id ?? ''}/status`, { status: 'InKitchen' }).catch(() => {});
      toast.success(t('pos.orderCreated', { number: ord.number }));
      setSelectedTable(null);
      setCart({});
      void load();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-5)' }}>
      <PageHeader
        title={t('nav.captain')}
        actions={<Button variant="secondary" onClick={() => void load()}>{t('common.refresh')}</Button>}
      />

      <div className="tables-grid">
        {tables.map((tb) => (
          <button
            key={tb.id}
            type="button"
            className={`table-tile ${tb.occupied ? 'table-tile--occupied' : 'table-tile--free'}`}
            onClick={() => {
              setCart({});
              setSelectedTable(tb);
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong style={{ fontSize: 'var(--text-lg)' }}>{tb.name}</strong>
              <Badge tone={tb.occupied ? 'warning' : 'success'} dot>
                {tb.occupied ? 'Occupied' : 'Free'}
              </Badge>
            </div>
            <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-3)' }}>
              {tb.section ?? ''} • {tb.capacity} seats
            </div>
            {tb.activeOrders[0] && (
              <div style={{ marginTop: 6, display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 'var(--text-xs)' }}>
                <StatusPill status={tb.activeOrders[0].status} label={statusLabel(tb.activeOrders[0].status)} />
                <strong className="num">{formatMoney(tb.activeOrders[0].total)}</strong>
              </div>
            )}
          </button>
        ))}
      </div>

      <Modal
        open={Boolean(selectedTable)}
        onClose={() => setSelectedTable(null)}
        title={selectedTable ? `${selectedTable.name}` : ''}
        size="lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setSelectedTable(null)}>{t('common.cancel')}</Button>
            <Button icon={<Send size={16} />} loading={busy} onClick={() => void sendOrder()}>
              {t('pos.sendOrder')}
            </Button>
          </>
        }
      >
        {selectedTable && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
            {selectedTable.activeOrders.length > 0 && (
              <Card title="Current Open Orders" flat>
                {selectedTable.activeOrders.map((o) => (
                  <div key={o.id} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 'var(--text-sm)', paddingBlock: 4 }}>
                    <span className="ltr">#{o.number} ({o.itemsCount})</span>
                    <strong className="num">{formatMoney(o.total)}</strong>
                  </div>
                ))}
              </Card>
            )}

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))', gap: 'var(--space-2)', maxHeight: 360, overflowY: 'auto' }}>
              {items.map((it) => {
                const qty = cart[it.id] ?? 0;
                return (
                  <div
                    key={it.id}
                    style={{
                      border: '1px solid var(--border)',
                      borderRadius: 'var(--radius-sm)',
                      padding: 'var(--space-3)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 8,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600, fontSize: 'var(--text-sm)' }}>
                      <UtensilsCrossed size={14} /> {it.name}
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span className="num" style={{ fontSize: 'var(--text-xs)', color: 'var(--accent-text)' }}>{formatMoney(it.price)}</span>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <Button size="sm" variant="secondary" onClick={() => setCart((p) => ({ ...p, [it.id]: Math.max(0, (p[it.id] ?? 0) - 1) }))}>
                          <Minus size={13} />
                        </Button>
                        <span className="num" style={{ minWidth: 16, textAlign: 'center' }}>{qty}</span>
                        <Button size="sm" variant="secondary" onClick={() => setCart((p) => ({ ...p, [it.id]: (p[it.id] ?? 0) + 1 }))}>
                          <Plus size={13} />
                        </Button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
