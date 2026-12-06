import { useEffect, useState } from 'react';
import { ShieldAlert, TrendingUp } from 'lucide-react';
import { api } from '@/api/client';
import { useAuth } from '@/auth/AuthContext';
import { useT } from '@/i18n';
import { Alert, Badge, Card, PageHeader, SimpleBarChart, Table } from '@/ui';

interface AdvancedReport {
  itemProfit: Array<{ name: string; qty: number; revenue: number; cost: number; profit: number }>;
  cashierStats: Array<{ userId: string; name: string; totalOrders: number; cancelled: number; refunded: number; discounted: number; drawerNoSale: number; cancelRate: number; flagged: boolean }>;
  peakHours: Array<{ hour: string; count: number; sales: number }>;
}

export function ReportsPage() {
  const { t, formatMoney } = useT();
  const { hasFeature } = useAuth();
  const [data, setData] = useState<AdvancedReport | null>(null);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (!hasFeature('advanced_reports')) {
      setErr('Advanced reports are included in Pro & Premium plans.');
      return;
    }
    (async () => {
      try {
        setData(await api.get<AdvancedReport>('/reports/advanced'));
      } catch {
        setErr('Unable to load advanced reports.');
      }
    })();
  }, [hasFeature]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-5)' }}>
      <PageHeader title={t('nav.reports')} />

      {err && <Alert tone="warning">{err}</Alert>}

      {data && (
        <>
          <Card title="Peak Hours (Sales)" actions={<TrendingUp size={18} />}>
            <SimpleBarChart data={data.peakHours.map((h) => ({ label: h.hour, value: h.sales }))} formatValue={formatMoney} />
          </Card>

          <Card title="Menu Profitability (Recipe Cost vs Revenue)" flush>
            <Table
              data={data.itemProfit}
              rowKey={(r) => r.name}
              columns={[
                { key: 'name', header: 'Item', render: (r) => <strong>{r.name}</strong> },
                { key: 'qty', header: 'Qty', render: (r) => <span className="num">{r.qty}</span> },
                { key: 'rev', header: 'Revenue', render: (r) => <span className="num">{formatMoney(r.revenue)}</span> },
                { key: 'cost', header: 'Food Cost', render: (r) => <span className="num">{formatMoney(r.cost)}</span> },
                { key: 'profit', header: 'Net Profit', align: 'end', render: (r) => <strong className="num" style={{ color: 'var(--success-text)' }}>{formatMoney(r.profit)}</strong> },
              ]}
            />
          </Card>

          <Card title="Cashier Anomaly & Fraud Detection" actions={<ShieldAlert size={18} />} flush>
            <Table
              data={data.cashierStats}
              rowKey={(c) => c.userId}
              columns={[
                { key: 'name', header: 'Staff', render: (c) => <strong>{c.name}</strong> },
                { key: 'ord', header: 'Orders', render: (c) => <span className="num">{c.totalOrders}</span> },
                { key: 'can', header: 'Cancelled', render: (c) => <span className="num">{c.cancelled} ({c.cancelRate}%)</span> },
                { key: 'ref', header: 'Refunds', render: (c) => <span className="num">{c.refunded}</span> },
                { key: 'drw', header: 'Drawer No-Sale', render: (c) => <span className="num">{c.drawerNoSale}</span> },
                {
                  key: 'flag',
                  header: 'Risk',
                  align: 'end',
                  render: (c) => <Badge tone={c.flagged ? 'danger' : 'success'} dot>{c.flagged ? 'Review Needed' : 'Normal'}</Badge>,
                },
              ]}
            />
          </Card>
        </>
      )}
    </div>
  );
}
