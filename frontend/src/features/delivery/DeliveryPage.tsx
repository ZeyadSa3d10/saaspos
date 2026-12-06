import { useEffect, useState, type FormEvent } from 'react';
import { Plus, Truck } from 'lucide-react';
import { api } from '@/api/client';
import { useT } from '@/i18n';
import { Badge, Button, Card, Field, Input, Modal, PageHeader, Select, StatusPill, Table, useToast } from '@/ui';

interface Zone { id: string; name: string; fee: number; minOrder: number; }
interface Driver { id: string; name: string; phone?: string; isActive: boolean; }
interface Order { id: string; number: string; type: string; status: string; customerName?: string; phone?: string; address?: string; total: number; driverId?: string; }

export function DeliveryPage() {
  const { t, formatMoney, statusLabel } = useT();
  const toast = useToast();

  const [zones, setZones] = useState<Zone[]>([]);
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [openZone, setOpenZone] = useState(false);
  const [openDriver, setOpenDriver] = useState(false);

  const [zName, setZName] = useState('');
  const [zFee, setZFee] = useState('25');
  const [zMin, setZMin] = useState('100');
  const [dName, setDName] = useState('');
  const [dPhone, setDPhone] = useState('');

  const load = async () => {
    const [z, d, o] = await Promise.all([
      api.get<Zone[]>('/delivery/zones'),
      api.get<Driver[]>('/delivery/drivers'),
      api.get<{ items: Order[] }>('/orders?pageSize=40'),
    ]);
    setZones(z);
    setDrivers(d);
    setOrders(o.items.filter((x) => x.type === 'Delivery' && x.status !== 'Completed' && x.status !== 'Cancelled'));
  };

  useEffect(() => {
    void load();
  }, []);

  const addZone = async (e: FormEvent) => {
    e.preventDefault();
    await api.post('/delivery/zones', { name: zName, fee: Number(zFee), minOrder: Number(zMin), isActive: true });
    setOpenZone(false);
    setZName('');
    toast.success(t('common.create'));
    void load();
  };

  const addDriver = async (e: FormEvent) => {
    e.preventDefault();
    await api.post('/delivery/drivers', { name: dName, phone: dPhone || null, isActive: true });
    setOpenDriver(false);
    setDName('');
    toast.success(t('common.create'));
    void load();
  };

  const assignDriver = async (orderId: string, driverId: string) => {
    await api.post(`/orders/${orderId}/status`, { status: 'OutForDelivery', driverId });
    toast.success(statusLabel('OutForDelivery'));
    void load();
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-5)' }}>
      <PageHeader
        title={t('nav.delivery')}
        actions={
          <>
            <Button variant="secondary" icon={<Plus size={16} />} onClick={() => setOpenZone(true)}>Zone</Button>
            <Button icon={<Plus size={16} />} onClick={() => setOpenDriver(true)}>Driver</Button>
          </>
        }
      />

      <Card title="Active Delivery Orders" flush>
        <Table
          data={orders}
          rowKey={(o) => o.id}
          emptyIcon={<Truck size={24} />}
          emptyTitle="No active delivery orders"
          columns={[
            { key: 'num', header: t('orders.orderNumber'), render: (o) => <strong className="ltr">#{o.number}</strong> },
            { key: 'cust', header: 'Customer', render: (o) => `${o.customerName ?? '—'} • ${o.address ?? ''}` },
            { key: 'status', header: t('common.status'), render: (o) => <StatusPill status={o.status} label={statusLabel(o.status)} /> },
            { key: 'total', header: t('pos.total'), render: (o) => formatMoney(o.total) },
            {
              key: 'driver',
              header: 'Assign Driver',
              render: (o) =>
                o.status === 'Ready' ? (
                  <Select defaultValue="" onChange={(e) => e.target.value && void assignDriver(o.id, e.target.value)}>
                    <option value="">Dispatch driver...</option>
                    {drivers.map((d) => (
                      <option key={d.id} value={d.id}>{d.name}</option>
                    ))}
                  </Select>
                ) : (
                  <span>{drivers.find((d) => d.id === o.driverId)?.name ?? '—'}</span>
                ),
            },
          ]}
        />
      </Card>

      <div className="grid-2">
        <Card title="Delivery Zones" flush>
          <Table
            data={zones}
            rowKey={(z) => z.id}
            columns={[
              { key: 'name', header: 'Zone', render: (z) => <strong>{z.name}</strong> },
              { key: 'fee', header: 'Fee', render: (z) => formatMoney(z.fee) },
              { key: 'min', header: 'Min Order', render: (z) => formatMoney(z.minOrder) },
            ]}
          />
        </Card>
        <Card title="Drivers" flush>
          <Table
            data={drivers}
            rowKey={(d) => d.id}
            columns={[
              { key: 'name', header: 'Name', render: (d) => <strong>{d.name}</strong> },
              { key: 'phone', header: 'Phone', render: (d) => <span className="ltr">{d.phone ?? '—'}</span> },
              { key: 'st', header: t('common.status'), render: (d) => <Badge tone={d.isActive ? 'success' : 'neutral'}>{d.isActive ? t('common.active') : t('common.inactive')}</Badge> },
            ]}
          />
        </Card>
      </div>

      <Modal open={openZone} onClose={() => setOpenZone(false)} title="Add Delivery Zone" size="sm">
        <form onSubmit={addZone} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          <Field label="Zone Name" required><Input value={zName} onChange={(e) => setZName(e.target.value)} required /></Field>
          <Field label="Delivery Fee" required><Input type="number" step="0.01" value={zFee} onChange={(e) => setZFee(e.target.value)} required /></Field>
          <Field label="Minimum Order"><Input type="number" step="0.01" value={zMin} onChange={(e) => setZMin(e.target.value)} /></Field>
          <Button type="submit">{t('common.save')}</Button>
        </form>
      </Modal>

      <Modal open={openDriver} onClose={() => setOpenDriver(false)} title="Add Driver" size="sm">
        <form onSubmit={addDriver} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          <Field label="Name" required><Input value={dName} onChange={(e) => setDName(e.target.value)} required /></Field>
          <Field label="Phone"><Input value={dPhone} onChange={(e) => setDPhone(e.target.value)} className="ltr" /></Field>
          <Button type="submit">{t('common.save')}</Button>
        </form>
      </Modal>
    </div>
  );
}
