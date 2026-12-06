import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Edit2, KeyRound, LockKeyhole, Plus, Power, ShieldCheck, Trash2, UserCheck, Users } from 'lucide-react';
import { ApiError, api } from '@/api/client';
import { useT } from '@/i18n';
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  Field,
  Input,
  Modal,
  PageHeader,
  PasswordInput,
  SearchInput,
  Select,
  StatCard,
  Switch,
  Table,
  Tabs,
  useToast,
} from '@/ui';

interface StaffUser {
  id: string;
  userName: string;
  fullName: string;
  role: string;
  isActive: boolean;
  hasPin: boolean;
  branchIds: string[];
}

interface SupervisorPinRow {
  id: string;
  label: string;
  isActive: boolean;
  createdUtc: string;
}

const ROLE_OPTIONS = [
  { value: 'all', label: 'الكل' },
  { value: 'CompanyAdmin', label: 'مدير الشركة' },
  { value: 'Manager', label: 'مدير فرع' },
  { value: 'Cashier', label: 'كاشير' },
  { value: 'Captain', label: 'كابتن صالة' },
  { value: 'Kitchen', label: 'مطبخ' },
  { value: 'StockKeeper', label: 'أمين مخزن' },
];

const ROLE_LABELS: Record<string, string> = {
  CompanyAdmin: 'مدير الشركة',
  Manager: 'مدير فرع',
  Cashier: 'كاشير',
  Captain: 'كابتن صالة',
  Kitchen: 'مطبخ',
  StockKeeper: 'أمين مخزن',
};

export function UsersPage() {
  const { t, formatDate } = useT();
  const toast = useToast();

  const [tab, setTab] = useState<'staff' | 'pins'>('staff');
  const [users, setUsers] = useState<StaffUser[]>([]);
  const [pins, setPins] = useState<SupervisorPinRow[]>([]);
  const [branches, setBranches] = useState<Array<{ id: string; name: string }>>([]);

  // Filters
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('all');

  // Create / Edit User modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<StaffUser | null>(null);
  const [userName, setUserName] = useState('');
  const [fullName, setFullName] = useState('');
  const [role, setRole] = useState('Cashier');
  const [password, setPassword] = useState('');
  const [pin, setPin] = useState('');
  const [selectedBranches, setSelectedBranches] = useState<string[]>([]);
  const [isActive, setIsActive] = useState(true);

  // Reset password modal & Delete dialog
  const [resetTarget, setResetTarget] = useState<StaffUser | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<StaffUser | null>(null);

  // Supervisor PIN modal
  const [pinModalOpen, setPinModalOpen] = useState(false);
  const [pinLabel, setPinLabel] = useState('');
  const [pinValue, setPinValue] = useState('');

  const load = async () => {
    const [us, br, sp] = await Promise.all([
      api.get<StaffUser[]>('/users'),
      api.get<Array<{ id: string; name: string }>>('/branches'),
      api.get<SupervisorPinRow[]>('/supervisor-pins'),
    ]);
    setUsers(us);
    setBranches(br);
    setPins(sp);
  };

  useEffect(() => {
    void load();
  }, []);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      if (roleFilter !== 'all' && u.role !== roleFilter) return false;
      if (!q) return true;
      return u.fullName.toLowerCase().includes(q) || u.userName.toLowerCase().includes(q);
    });
  }, [users, search, roleFilter]);

  const openCreate = () => {
    setEditing(null);
    setUserName('');
    setFullName('');
    setRole('Cashier');
    setPassword('');
    setPin('');
    setSelectedBranches(branches[0] ? [branches[0].id] : []);
    setIsActive(true);
    setModalOpen(true);
  };

  const openEdit = (u: StaffUser) => {
    setEditing(u);
    setUserName(u.userName);
    setFullName(u.fullName);
    setRole(u.role);
    setPassword('');
    setPin('');
    setSelectedBranches(u.branchIds);
    setIsActive(u.isActive);
    setModalOpen(true);
  };

  const toggleBranch = (id: string) => {
    setSelectedBranches((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const saveUser = async (e: FormEvent) => {
    e.preventDefault();
    try {
      if (editing) {
        await api.put(`/users/${editing.id}`, {
          userName: editing.userName,
          fullName,
          role,
          password: password || null,
          pin: pin || null,
          branchIds: selectedBranches,
          isActive,
        });
      } else {
        await api.post('/users', {
          userName,
          fullName,
          role,
          password,
          pin: pin || null,
          branchIds: selectedBranches,
          isActive,
        });
      }
      toast.success(t('common.save'));
      setModalOpen(false);
      void load();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'فشل حفظ المستخدم');
    }
  };

  const submitResetPassword = async (e: FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    try {
      await api.post(`/users/${resetTarget.id}/reset-password`, { newPassword });
      toast.success('تم تغيير كلمة المرور بنجاح');
      setResetTarget(null);
      setNewPassword('');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'فشل تغيير كلمة المرور');
    }
  };

  const confirmDeleteUser = async () => {
    if (!deleteTarget) return;
    try {
      await api.del(`/users/${deleteTarget.id}`);
      toast.success('تم حذف المستخدم');
      setDeleteTarget(null);
      void load();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'تعذر حذف المستخدم');
    }
  };

  const addSupervisorPin = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api.post('/supervisor-pins', { label: pinLabel, pin: pinValue });
      toast.success('تم إنشاء رقم المشرف');
      setPinModalOpen(false);
      setPinLabel('');
      setPinValue('');
      void load();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'فشل إنشاء رقم المشرف');
    }
  };

  const branchNameMap = Object.fromEntries(branches.map((b) => [b.id, b.name]));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-5)' }}>
      <PageHeader
        title="إدارة المستخدمين والصلاحيات"
        description="إدارة الكاشيرات والموظفين وتعيين الفروع وإعادة ضبط كلمات المرور وأرقام المشرفين (Supervisor PIN)"
        actions={
          tab === 'staff' ? (
            <Button icon={<Plus size={16} />} onClick={openCreate}>
              إضافة موظف / كاشير
            </Button>
          ) : (
            <Button icon={<Plus size={16} />} onClick={() => setPinModalOpen(true)}>
              إضافة رقم مشرف
            </Button>
          )
        }
      />

      <div className="grid-stats">
        <StatCard label="إجمالي المستخدمين" value={users.length} icon={<Users size={18} />} />
        <StatCard label="الحسابات النشطة" value={users.filter((u) => u.isActive).length} tone="success" icon={<UserCheck size={18} />} />
        <StatCard label="الكاشيرات" value={users.filter((u) => u.role === 'Cashier').length} tone="info" icon={<Users size={18} />} />
        <StatCard label="أرقام المشرفين النشطة" value={pins.filter((p) => p.isActive).length} tone="warning" icon={<ShieldCheck size={18} />} />
      </div>

      <Card>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-3)', justifyContent: 'space-between', alignItems: 'center' }}>
          <Tabs
            active={tab}
            onChange={(v) => setTab(v as 'staff' | 'pins')}
            items={[
              { id: 'staff', label: 'الموظفون والكاشيرات', badge: filteredUsers.length },
              { id: 'pins', label: 'أرقام المشرفين (Supervisor PINs)', badge: pins.length },
            ]}
          />

          {tab === 'staff' && (
            <div style={{ minWidth: 230 }}>
              <SearchInput
                placeholder="بحث بالاسم أو اسم المستخدم..."
                value={search}
                onChange={setSearch}
              />
            </div>
          )}
        </div>

        {tab === 'staff' && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2)', marginTop: 'var(--space-3)' }}>
            {ROLE_OPTIONS.map((opt) => (
              <Button
                key={opt.value}
                size="sm"
                variant={roleFilter === opt.value ? 'primary' : 'secondary'}
                onClick={() => setRoleFilter(opt.value)}
              >
                {opt.label}
              </Button>
            ))}
          </div>
        )}
      </Card>

      {tab === 'staff' ? (
        <Card flush>
          <Table
            data={filteredUsers}
            rowKey={(u) => u.id}
            emptyIcon={<Users size={24} />}
            emptyTitle="لا يوجد مستخدمون مطابقون للبحث"
            columns={[
              { key: 'name', header: 'الاسم', render: (u) => <strong>{u.fullName}</strong> },
              { key: 'uname', header: t('auth.userName'), render: (u) => <span className="ltr">{u.userName}</span> },
              {
                key: 'role',
                header: 'الدور',
                render: (u) => <Badge tone="accent">{ROLE_LABELS[u.role] ?? u.role}</Badge>,
              },
              {
                key: 'br',
                header: 'الفروع المصرح بها',
                render: (u) =>
                  u.branchIds.length === 0
                    ? '—'
                    : u.branchIds.map((id) => branchNameMap[id] ?? '').filter(Boolean).join('، '),
              },
              {
                key: 'pin',
                header: 'PIN',
                render: (u) => <Badge tone={u.hasPin ? 'success' : 'neutral'}>{u.hasPin ? 'مفعّل' : '—'}</Badge>,
              },
              {
                key: 'st',
                header: t('common.status'),
                render: (u) => <Badge tone={u.isActive ? 'success' : 'danger'}>{u.isActive ? 'نشط' : 'موقوف'}</Badge>,
              },
              {
                key: 'act',
                header: t('common.actions'),
                align: 'end',
                render: (u) => (
                  <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                    <Button size="sm" variant="secondary" icon={<Edit2 size={14} />} onClick={() => openEdit(u)}>
                      تعديل
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      icon={<LockKeyhole size={14} />}
                      onClick={() => {
                        setResetTarget(u);
                        setNewPassword('');
                      }}
                      title="إعادة تعيين كلمة المرور"
                    />
                    <Button
                      size="sm"
                      variant="ghost"
                      icon={<Trash2 size={14} />}
                      onClick={() => setDeleteTarget(u)}
                      title="حذف المستخدم"
                    />
                  </div>
                ),
              },
            ]}
          />
        </Card>
      ) : (
        <Card flush>
          <Table
            data={pins}
            rowKey={(p) => p.id}
            emptyIcon={<KeyRound size={24} />}
            columns={[
              { key: 'lbl', header: 'الوصف', render: (p) => <strong>{p.label}</strong> },
              { key: 'dt', header: t('common.date'), render: (p) => formatDate(p.createdUtc) },
              {
                key: 'st',
                header: t('common.status'),
                render: (p) => <Badge tone={p.isActive ? 'success' : 'danger'}>{p.isActive ? 'نشط' : 'معطل'}</Badge>,
              },
              {
                key: 'act',
                header: t('common.actions'),
                render: (p) => (
                  <div style={{ display: 'flex', gap: 6 }}>
                    <Button size="sm" variant="secondary" onClick={() => void api.patch(`/supervisor-pins/${p.id}/toggle`).then(load)}>
                      <Power size={14} />
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => void api.del(`/supervisor-pins/${p.id}`).then(load)}>
                      <Trash2 size={14} />
                    </Button>
                  </div>
                ),
              },
            ]}
          />
        </Card>
      )}

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={editing ? `تعديل: ${editing.fullName}` : 'إضافة موظف / كاشير'}>
        <form onSubmit={saveUser} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          {!editing && (
            <Field label={t('auth.userName')} required>
              <Input value={userName} onChange={(e) => setUserName(e.target.value)} className="ltr" required />
            </Field>
          )}
          <Field label="الاسم بالكامل" required>
            <Input value={fullName} onChange={(e) => setFullName(e.target.value)} required />
          </Field>
          <Field label="الدور الوظيفي">
            <Select value={role} onChange={(e) => setRole(e.target.value)}>
              <option value="Cashier">Cashier (كاشير)</option>
              <option value="Manager">Manager (مدير فرع)</option>
              <option value="Captain">Captain (كابتن صالة)</option>
              <option value="Kitchen">Kitchen (مطبخ)</option>
              <option value="StockKeeper">StockKeeper (أمين مخزن)</option>
              <option value="CompanyAdmin">CompanyAdmin (مدير الشركة)</option>
            </Select>
          </Field>
          <Field label="الفروع المصرح بها (يمكن اختيار أكثر من فرع)">
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, padding: 8, border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)' }}>
              {branches.map((b) => {
                const checked = selectedBranches.includes(b.id);
                return (
                  <label key={b.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontSize: 'var(--text-sm)' }}>
                    <input type="checkbox" checked={checked} onChange={() => toggleBranch(b.id)} />
                    <span>{b.name}</span>
                  </label>
                );
              })}
            </div>
          </Field>
          <Field label={editing ? 'كلمة مرور جديدة (اختياري)' : t('auth.password')} required={!editing} hint="10 أحرف على الأقل مع حروف وأرقام">
            <PasswordInput value={password} onChange={(e) => setPassword(e.target.value)} className="ltr" required={!editing} />
          </Field>
          <Field label={t('auth.pin')} hint="4-6 أرقام للدخول السريع">
            <Input value={pin} onChange={(e) => setPin(e.target.value)} className="ltr" />
          </Field>
          <Switch label="الحساب نشط" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} />
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button variant="secondary" type="button" onClick={() => setModalOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit">{t('common.save')}</Button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(resetTarget)} onClose={() => setResetTarget(null)} title={`تغيير كلمة مرور: ${resetTarget?.fullName ?? ''}`} size="sm">
        <form onSubmit={submitResetPassword} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          <Field label="كلمة المرور الجديدة" required hint="يجب أن تتوافق مع سياسة الأمان (10 أحرف على الأقل)">
            <PasswordInput value={newPassword} onChange={(e) => setNewPassword(e.target.value)} className="ltr" required />
          </Field>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button variant="secondary" type="button" onClick={() => setResetTarget(null)}>
              إلغاء
            </Button>
            <Button type="submit">تحديث كلمة المرور</Button>
          </div>
        </form>
      </Modal>

      <Modal open={pinModalOpen} onClose={() => setPinModalOpen(false)} title="إضافة رقم سري لمشرف (Supervisor PIN)" size="sm">
        <form onSubmit={addSupervisorPin} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          <Field label="الوصف / الاسم" required hint="مثال: مشرف الفترة المسائية">
            <Input value={pinLabel} onChange={(e) => setPinLabel(e.target.value)} required />
          </Field>
          <Field label="الرقم السري (4-6 أرقام)" required>
            <Input value={pinValue} onChange={(e) => setPinValue(e.target.value)} className="ltr" required />
          </Field>
          <Button type="submit">{t('common.save')}</Button>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => void confirmDeleteUser()}
        title="حذف مستخدم"
        message={`هل أنت متأكد من حذف حساب "${deleteTarget?.fullName ?? ''}"؟`}
        danger
      />
    </div>
  );
}
