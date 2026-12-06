import { useEffect, useState, type FormEvent } from 'react';
import { CalendarClock, Plus } from 'lucide-react';
import { api } from '@/api/client';
import { useT } from '@/i18n';
import { Button, Card, Field, Input, Modal, PageHeader, Select, StatusPill, Table, useToast } from '@/ui';

interface Reservation {
  id: string;
  name: string;
  phone: string;
  partySize: number;
  atUtc: string;
  status: string;
  notes?: string;
}

export function ReservationsPage() {
  const { t, formatDate, statusLabel } = useT();
  const toast = useToast();

  const [rows, setRows] = useState<Reservation[]>([]);
  const [branches, setBranches] = useState<Array<{ id: string; name: string }>>([]);
  const [openAdd, setOpenAdd] = useState(false);

  const [branchId, setBranchId] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [partySize, setPartySize] = useState('4');
  const [atLocal, setAtLocal] = useState(() => new Date(Date.now() + 3600000).toISOString().slice(0, 16));
  const [notes, setNotes] = useState('');

  const load = async () => {
    const [rs, br] = await Promise.all([
      api.get<Reservation[]>('/reservations'),
      api.get<Array<{ id: string; name: string }>>('/branches'),
    ]);
    setRows(rs);
    setBranches(br);
    if (br[0] && !branchId) setBranchId(br[0].id);
  };

  useEffect(() => {
    void load();
  }, []);

  const addRes = async (e: FormEvent) => {
    e.preventDefault();
    await api.post('/reservations', {
      branchId,
      name,
      phone,
      partySize: Number(partySize),
      atUtc: new Date(atLocal).toISOString(),
      notes: notes || null,
    });
    toast.success(t('common.create'));
    setOpenAdd(false);
    setName('');
    void load();
  };

  const setStatus = async (id: string, status: string) => {
    await api.post(`/reservations/${id}/status`, { status });
    void load();
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-5)' }}>
      <PageHeader
        title={t('nav.reservations')}
        actions={<Button icon={<Plus size={16} />} onClick={() => setOpenAdd(true)}>{t('common.create')}</Button>}
      />

      <Card flush>
        <Table
          data={rows}
          rowKey={(r) => r.id}
          emptyIcon={<CalendarClock size={24} />}
          columns={[
            { key: 'name', header: 'Guest', render: (r) => <strong>{r.name}</strong> },
            { key: 'phone', header: 'Phone', render: (r) => <span className="ltr">{r.phone}</span> },
            { key: 'size', header: 'Guests', render: (r) => <span className="num">{r.partySize}</span> },
            { key: 'at', header: t('common.date'), render: (r) => formatDate(r.atUtc) },
            { key: 'st', header: t('common.status'), render: (r) => <StatusPill status={r.status} label={statusLabel(r.status)} /> },
            {
              key: 'act',
              header: '',
              align: 'end',
              render: (r) =>
                r.status === 'Booked' && (
                  <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                    <Button size="sm" onClick={() => void setStatus(r.id, 'Seated')}>Seat</Button>
                    <Button size="sm" variant="secondary" onClick={() => void setStatus(r.id, 'Cancelled')}>{t('common.cancel')}</Button>
                  </div>
                ),
            },
          ]}
        />
      </Card>

      <Modal open={openAdd} onClose={() => setOpenAdd(false)} title="New Reservation" size="sm">
        <form onSubmit={addRes} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          <Field label="Branch">
            <Select value={branchId} onChange={(e) => setBranchId(e.target.value)}>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>{b.name}</option>
              ))}
            </Select>
          </Field>
          <Field label="Guest Name" required><Input value={name} onChange={(e) => setName(e.target.value)} required /></Field>
          <Field label="Phone" required><Input value={phone} onChange={(e) => setPhone(e.target.value)} className="ltr" required /></Field>
          <Field label="Party Size" required><Input type="number" min={1} value={partySize} onChange={(e) => setPartySize(e.target.value)} required /></Field>
          <Field label="Date & Time" required><Input type="datetime-local" value={atLocal} onChange={(e) => setAtLocal(e.target.value)} required /></Field>
          <Field label={t('common.notes')}><Input value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
          <Button type="submit">{t('common.save')}</Button>
        </form>
      </Modal>
    </div>
  );
}
