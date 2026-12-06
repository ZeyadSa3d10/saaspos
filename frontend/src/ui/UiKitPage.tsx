import { useState } from 'react';
import { Globe, Moon, Plus, Sun } from 'lucide-react';
import { useLang } from '@/i18n';
import { useTheme } from '@/styles/theme';
import {
  Alert,
  Badge,
  Button,
  Card,
  Checkbox,
  ConfirmDialog,
  DonutChart,
  Field,
  IconButton,
  Input,
  Modal,
  PageHeader,
  PasswordInput,
  PasswordStrength,
  ProgressBar,
  SearchInput,
  Segmented,
  Select,
  SimpleBarChart,
  SimpleLineChart,
  StatCard,
  StatusPill,
  Switch,
  Tabs,
  useToast,
} from './index';

export function UiKitPage() {
  const { resolved, cycle } = useTheme();
  const { lang, toggle } = useLang();
  const toast = useToast();
  const [modalOpen, setModalOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [tab, setTab] = useState('a');
  const [seg, setSeg] = useState('one');
  const [q, setQ] = useState('');
  const [pwd, setPwd] = useState('Strong#Pass2027');

  return (
    <div style={{ maxWidth: 1120, marginInline: 'auto', padding: 'var(--space-6)', display: 'flex', flexDirection: 'column', gap: 'var(--space-6)' }}>
      <PageHeader
        title="SaaS POS UI Kit"
        description="White-first design system with full Dark Mode & RTL/LTR parity"
        actions={
          <>
            <IconButton label="Language" variant="outline" onClick={toggle}>
              <Globe size={18} />
            </IconButton>
            <IconButton label="Theme" variant="outline" onClick={cycle}>
              {resolved === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
            </IconButton>
            <Badge tone="accent">{lang.toUpperCase()} • {resolved}</Badge>
          </>
        }
      />

      <div className="grid-kpi">
        <StatCard label="Revenue" value="24,850.00 EGP" trend={{ value: '+14%', up: true }} hint="vs last week" />
        <StatCard label="Orders" value="182" tone="success" trend={{ value: '+8%', up: true }} />
        <StatCard label="Low Stock" value="3" tone="warning" />
        <StatCard label="Voids" value="1" tone="danger" />
      </div>

      <Card title="Buttons & Badges">
        <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap', marginBottom: 'var(--space-4)' }}>
          <Button icon={<Plus size={16} />} onClick={() => toast.success('Saved!', 'Action completed')}>Primary</Button>
          <Button variant="secondary" onClick={() => setModalOpen(true)}>Open Modal</Button>
          <Button variant="soft">Soft</Button>
          <Button variant="ghost">Ghost</Button>
          <Button variant="danger" onClick={() => setConfirmOpen(true)}>Confirm Danger</Button>
          <Button loading>Loading</Button>
        </div>
        <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
          <StatusPill status="Active" />
          <StatusPill status="ExpiringSoon" />
          <StatusPill status="InKitchen" />
          <StatusPill status="Expired" />
          <StatusPill status="PendingApproval" />
        </div>
      </Card>

      <div className="grid-2">
        <Card title="Form Controls">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
            <SearchInput value={q} onChange={setQ} placeholder="Search..." />
            <Field label="Company Name" required hint="Visible on receipts">
              <Input placeholder="Al-Amal Grill" />
            </Field>
            <Field label="Password">
              <PasswordInput value={pwd} onChange={(e) => setPwd(e.target.value)} />
            </Field>
            <PasswordStrength password={pwd} labels={['Weak', 'Fair', 'Good', 'Strong']} />
            <Field label="Plan">
              <Select defaultValue="pro">
                <option value="basic">Basic</option>
                <option value="pro">Pro</option>
                <option value="premium">Premium</option>
              </Select>
            </Field>
            <Checkbox label="Tax included in prices" defaultChecked />
            <Switch label="Enable online store" defaultChecked />
          </div>
        </Card>

        <Card title="Navigation & Progress">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
            <Tabs active={tab} onChange={setTab} items={[{ id: 'a', label: 'Overview' }, { id: 'b', label: 'Details' }, { id: 'c', label: 'Logs' }]} />
            <Segmented block value={seg} onChange={setSeg} items={[{ value: 'one', label: 'Cash' }, { value: 'two', label: 'Card' }, { value: 'three', label: 'InstaPay' }]} />
            <ProgressBar value={72} label="Storage / Limits" tone="accent" />
            <Alert tone="info" title="Notice">White-surface design tokens adapt cleanly to dark mode.</Alert>
          </div>
        </Card>
      </div>

      <div className="grid-3">
        <Card title="Bar Chart">
          <SimpleBarChart data={[{ label: 'Mon', value: 1200 }, { label: 'Tue', value: 1900 }, { label: 'Wed', value: 1650 }, { label: 'Thu', value: 2400 }]} />
        </Card>
        <Card title="Line Chart">
          <SimpleLineChart data={[{ label: 'W1', value: 4200 }, { label: 'W2', value: 5100 }, { label: 'W3', value: 4800 }, { label: 'W4', value: 6400 }]} />
        </Card>
        <Card title="Donut Chart">
          <DonutChart data={[{ label: 'Cash', value: 4200 }, { label: 'Card', value: 2100 }, { label: 'InstaPay', value: 1500 }]} centerValue="7.8k" centerCaption="EGP" />
        </Card>
      </div>

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="Example Modal">
        <p>Responsive dialog: becomes a bottom sheet on phones.</p>
      </Modal>

      <ConfirmDialog
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        onConfirm={() => setConfirmOpen(false)}
        title="Sensitive Action"
        message="This demonstrates required audit reason entry."
        danger
        requireReason
      />
    </div>
  );
}
