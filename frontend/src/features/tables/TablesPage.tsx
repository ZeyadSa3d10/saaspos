import { useEffect, useState, type FormEvent } from 'react';
import { Copy, ExternalLink, Plus, QrCode, RefreshCw } from 'lucide-react';
import { ApiError, api } from '@/api/client';
import { useAuth } from '@/auth/AuthContext';
import { useT } from '@/i18n';
import {
  Alert,
  Button,
  Card,
  Field,
  Input,
  Modal,
  PageHeader,
  Select,
  Table,
  useToast,
} from '@/ui';

interface DiningTableRow {
  id: string;
  branchId: string;
  name: string;
  capacity: number;
  section?: string;
}

export function TablesPage() {
  const { t } = useT();
  const { hasFeature } = useAuth();
  const toast = useToast();

  const [tables, setTables] = useState<DiningTableRow[]>([]);
  const [branches, setBranches] = useState<Array<{ id: string; name: string }>>([]);
  const [openAdd, setOpenAdd] = useState(false);
  const [branchId, setBranchId] = useState('');
  const [name, setName] = useState('');
  const [capacity, setCapacity] = useState('4');
  const [section, setSection] = useState('');
  const [qrInfo, setQrInfo] = useState<{ tableName: string; path: string; version: number } | null>(null);

  const load = async () => {
    const [tb, br] = await Promise.all([
      api.get<DiningTableRow[]>('/tables'),
      api.get<Array<{ id: string; name: string }>>('/branches'),
    ]);
    setTables(tb);
    setBranches(br);
    if (br[0] && !branchId) setBranchId(br[0].id);
  };

  useEffect(() => {
    void load();
  }, []);

  const createTable = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api.post('/tables', { branchId, name, capacity: Number(capacity), section: section || null });
      toast.success(t('common.create'));
      setOpenAdd(false);
      setName('');
      void load();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Failed');
    }
  };

  const openQr = async (id: string) => {
    try {
      setQrInfo(await api.get<{ tableName: string; path: string; version: number }>(`/tables/${id}/qr`));
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'QR unavailable');
    }
  };

  const rotateQr = async () => {
    const res = await api.post<{ version: number }>('/tables/rotate-qr');
    toast.success(`QR rotated to v${res.version}`);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-5)' }}>
      <PageHeader
        title={t('nav.tables')}
        actions={
          <>
            <Button variant="secondary" icon={<RefreshCw size={16} />} onClick={() => void rotateQr()}>
              Rotate All QR Tokens
            </Button>
            <Button icon={<Plus size={16} />} onClick={() => setOpenAdd(true)}>
              {t('common.create')}
            </Button>
          </>
        }
      />

      <Card flush>
        <Table
          data={tables}
          rowKey={(r) => r.id}
          columns={[
            { key: 'name', header: 'Table', render: (r) => <strong>{r.name}</strong> },
            { key: 'sec', header: 'Section', render: (r) => r.section ?? '—' },
            { key: 'cap', header: 'Capacity', render: (r) => <span className="num">{r.capacity}</span> },
            {
              key: 'qr',
              header: 'QR Menu',
              align: 'end',
              render: (r) =>
                hasFeature('qr_menu') && (
                  <Button size="sm" variant="soft" icon={<QrCode size={15} />} onClick={() => void openQr(r.id)}>
                    QR Link
                  </Button>
                ),
            },
          ]}
        />
      </Card>

      <Modal open={openAdd} onClose={() => setOpenAdd(false)} title="Add Table" size="sm">
        <form onSubmit={createTable} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
          <Field label="Branch">
            <Select value={branchId} onChange={(e) => setBranchId(e.target.value)}>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>{b.name}</option>
              ))}
            </Select>
          </Field>
          <Field label="Table Name" required>
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="T9" required />
          </Field>
          <Field label="Capacity" required>
            <Input type="number" min={1} max={30} value={capacity} onChange={(e) => setCapacity(e.target.value)} required />
          </Field>
          <Field label="Section">
            <Input value={section} onChange={(e) => setSection(e.target.value)} />
          </Field>
          <Button type="submit">{t('common.save')}</Button>
        </form>
      </Modal>

      <Modal open={Boolean(qrInfo)} onClose={() => setQrInfo(null)} title={qrInfo ? `QR — ${qrInfo.tableName} (v${qrInfo.version})` : ''}>
        {qrInfo && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
            <Alert tone="info">
              Signed HMAC-SHA256 QR URL for table <strong>{qrInfo.tableName}</strong>.
            </Alert>
            <div className="ltr" style={{ padding: 'var(--space-3)', background: 'var(--bg-subtle)', borderRadius: 'var(--radius-sm)', wordBreak: 'break-all', fontSize: 'var(--text-xs)' }}>
              {window.location.origin}{qrInfo.path}
            </div>
            <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
              <Button
                variant="secondary"
                icon={<Copy size={15} />}
                onClick={() => {
                  void navigator.clipboard.writeText(`${window.location.origin}${qrInfo.path}`);
                  toast.success(t('common.copied'));
                }}
              >
                {t('common.copy')}
              </Button>
              <a href={qrInfo.path} target="_blank" rel="noreferrer">
                <Button icon={<ExternalLink size={15} />}>Open QR Menu</Button>
              </a>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
