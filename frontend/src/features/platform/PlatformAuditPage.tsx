import { useEffect, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { api } from '@/api/client';
import { useT } from '@/i18n';
import { Alert, Badge, Button, Card, Input, PageHeader, Pagination, Table } from '@/ui';

interface AuditRow {
  id: string;
  tenantId: string;
  seq: number;
  userName: string;
  role: string;
  action: string;
  entity: string;
  entityId: string;
  oldJson?: string;
  newJson?: string;
  reason?: string;
  ip?: string;
  createdUtc: string;
}

export function PlatformAuditPage() {
  const { t, formatDate } = useT();
  const [items, setItems] = useState<AuditRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [action, setAction] = useState('');
  const [loading, setLoading] = useState(true);
  const [verifyMsg, setVerifyMsg] = useState<{ intact: boolean; text: string } | null>(null);

  const load = async (p = page) => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ page: String(p), pageSize: '30' });
      if (action) qs.set('action', action);
      const res = await api.get<{ total: number; items: AuditRow[] }>(`/platform/audit?${qs}`);
      setItems(res.items);
      setTotal(res.total);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load(page);
  }, [page]);

  const verify = async () => {
    const res = await api.post<{ intact: boolean; checkedCount: number; brokenAtSeq?: number }>('/platform/audit/verify');
    setVerifyMsg({
      intact: res.intact,
      text: res.intact
        ? t('platform.chainIntact', { count: res.checkedCount })
        : t('platform.chainBroken', { seq: res.brokenAtSeq ?? 0 }),
    });
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-5)' }}>
      <PageHeader
        title={t('nav.platformAudit')}
        actions={
          <Button icon={<ShieldCheck size={16} />} onClick={() => void verify()}>
            {t('platform.verifyChain')}
          </Button>
        }
      />

      {verifyMsg && <Alert tone={verifyMsg.intact ? 'success' : 'danger'}>{verifyMsg.text}</Alert>}

      <Card>
        <div style={{ display: 'flex', gap: 'var(--space-3)', flexWrap: 'wrap' }}>
          <div style={{ minWidth: 220 }}>
            <Input value={action} onChange={(e) => setAction(e.target.value)} placeholder="Action (Create, Update, PlatformLogin...)" />
          </div>
          <Button variant="secondary" onClick={() => { setPage(1); void load(1); }}>
            {t('common.filter')}
          </Button>
        </div>
      </Card>

      <Card flush>
        <Table
          loading={loading}
          data={items}
          rowKey={(r) => r.id}
          columns={[
            { key: 'seq', header: '#', render: (r) => <span className="num">{r.seq}</span> },
            { key: 'user', header: 'Actor', render: (r) => `${r.userName} (${r.role})` },
            { key: 'action', header: 'Action', render: (r) => <Badge tone="accent">{r.action}</Badge> },
            { key: 'entity', header: 'Entity', render: (r) => `${r.entity} • ${r.entityId.slice(0, 8)}` },
            { key: 'reason', header: t('common.reason'), render: (r) => r.reason ?? '—' },
            { key: 'date', header: t('common.date'), render: (r) => formatDate(r.createdUtc) },
          ]}
        />
        <Pagination page={page} pageSize={30} total={total} onChange={setPage} />
      </Card>
    </div>
  );
}
