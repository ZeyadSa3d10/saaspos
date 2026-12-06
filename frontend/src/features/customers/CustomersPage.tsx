import { useEffect, useState, type FormEvent } from 'react';
import { Award, Plus, Users } from 'lucide-react';
import { api } from '@/api/client';
import { useAuth } from '@/auth/AuthContext';
import { useT } from '@/i18n';
import { Badge, Button, Card, Field, Input, Modal, PageHeader, SearchInput, Table, useToast } from '@/ui';

interface CustomerRow {
  id: string;
  name: string;
  phone: string;
  address?: string;
  points: number;
  totalSpent: number;
  ordersCount: number;
}

export function CustomersPage() {
  const { t, formatMoney } = useT();
  const { hasFeature } = useAuth();
  const toast = useToast();

  const [rows, setRows] = useState<CustomerRow[]>([]);
  const [q, setQ] = useState('');
  const [openAdd, setOpenAdd] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');

  const [ptsTarget, setPtsTarget] = useState<CustomerRow | null>(null);
  const [ptsDelta, setPtsDelta] = useState('50');
  const [ptsReason, setPtsReason] = useState('Bonus');

  const load = async () => {
    const qs = q ? `?q=${encodeURIComponent(q)}` : '';
    setRows(await api.get<CustomerRow[]>(`/customers${qs}`));
  };

  useEffect(() => {
    void load();
  }, []);

  const addCustomer = async (e: FormEvent) => {
    e.preventDefault();
    await api.post('/customers', { name, phone, address: address || null });
    toast.success(t('common.create'));
    setOpenAdd(false);
    setName('');
    setPhone('');
    void load();
  };

  const adjustPoints = async (e: FormEvent) => {
    e.preventDefault();
    if (!ptsTarget) return;
    await api.post(`/customers/${ptsTarget.id}/points`, { points: Number(ptsDelta), reason: ptsReason });
    toast.success(t('common.save'));
    setPtsTarget(null);
    void load();
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-5)' }}>
      <PageHeader
        title={t('nav.customers')}
        actions={<Button icon={<Plus size={16} />} onClick={() => setOpenAdd(true)}>{t('common.create')}</Button>}
      />

      <Card>
        <div style={{ display: 'flex', gap: 'var(--space-3)' }}>
          <SearchInput value={q} onChange={setQ} placeholder={t('common.search')} />
          <Button variant="secondary" onClick={() => void load()}>{t('common.search')}</Button>
        </div>
      </Card>

      <Card flush>
        <Table
          data={rows}
          rowKey={(r) => r.id}
          emptyIcon={<Users size={24} />}
          columns={[
            { key: 'name', header: 'Name', render: (r) => <strong>{r.name}</strong> },
            { key: 'phone', header: 'Phone', render: (r) => <span className="ltr">{r.phone}</span> },
            { key: 'orders', header: 'Orders', render: (r) => <span className="num">{r.ordersCount}</span> },
            { key: 'spent', header: 'Total Spent', render: (r) => <span className="num">{formatMoney(r.totalSpent)}</span> },
            { key: 'pts', header: 'Loyalty Points', render: (r) => <Badge tone="accent"><Award size={12} /> <span className="num">{r.points}</span></Badge> },
            {
              key: 'act',
              header: '',
              align: 'end',
              render: (r) =>
                hasFeature('loyalty') && (
                  <Button size="sm" variant="secondary" onClick={() => setPtsTarget(r)}>
                    Points
                  </Button>
                ),
            },
          ]}
        />
      </Card>

      <Modal open={openAdd} onClose={() => setOpenAdd(false)} title="New Customer" size="sm">
        <form onSubmit={addCustomer} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          <Field label="Name" required><Input value={name} onChange={(e) => setName(e.target.value)} required /></Field>
          <Field label="Phone" required><Input value={phone} onChange={(e) => setPhone(e.target.value)} className="ltr" required /></Field>
          <Field label="Address"><Input value={address} onChange={(e) => setAddress(e.target.value)} /></Field>
          <Button type="submit">{t('common.save')}</Button>
        </form>
      </Modal>

      <Modal open={Boolean(ptsTarget)} onClose={() => setPtsTarget(null)} title={ptsTarget ? `Points — ${ptsTarget.name}` : ''} size="sm">
        <form onSubmit={adjustPoints} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          <Field label="Points (+/-)"><Input type="number" value={ptsDelta} onChange={(e) => setPtsDelta(e.target.value)} required /></Field>
          <Field label={t('common.reason')} required><Input value={ptsReason} onChange={(e) => setPtsReason(e.target.value)} required /></Field>
          <Button type="submit">{t('common.confirm')}</Button>
        </form>
      </Modal>
    </div>
  );
}
