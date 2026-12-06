import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  ChefHat,
  FolderKanban,
  Layers,
  Pencil,
  Plus,
  Store,
  Trash2,
  UtensilsCrossed,
} from 'lucide-react';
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
  SearchInput,
  Select,
  StatCard,
  Switch,
  Table,
  Tabs,
  useToast,
} from '@/ui';

interface Branch {
  id: string;
  name: string;
  type: string;
  isActive: boolean;
}

interface Category {
  id: string;
  name: string;
  nameEn?: string;
  sortOrder: number;
  isActive: boolean;
}

interface RecipeLine {
  stockItemId: string;
  stockName: string;
  unit: string;
  quantity: number;
}

interface MenuItemRow {
  id: string;
  categoryId: string;
  branchId?: string | null;
  branchName?: string | null;
  name: string;
  nameEn?: string;
  description?: string;
  sku?: string;
  barcode?: string;
  price: number;
  station: string;
  prepMinutes: number;
  isAvailable: boolean;
  isActive: boolean;
  recipeCost: number;
  marginPercent: number;
  recipe: RecipeLine[];
}

interface StockItem {
  id: string;
  name: string;
  unit: string;
  costPerUnit: number;
}

const STATION_LABELS: Record<string, string> = {
  kitchen: 'المطبخ',
  bar: 'البار / المشروبات',
  dessert: 'الحلويات',
  none: 'جاهز / بدون تحضير',
};

export function MenuPage() {
  const { formatMoney } = useT();
  const toast = useToast();

  const [tab, setTab] = useState('items');
  const [branches, setBranches] = useState<Branch[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [items, setItems] = useState<MenuItemRow[]>([]);
  const [stocks, setStocks] = useState<StockItem[]>([]);

  // Filters
  const [branchFilter, setBranchFilter] = useState<string>('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [search, setSearch] = useState('');

  // Category modal (create & edit)
  const [catModalOpen, setCatModalOpen] = useState(false);
  const [editingCat, setEditingCat] = useState<Category | null>(null);
  const [catName, setCatName] = useState('');
  const [catSort, setCatSort] = useState('1');
  const [catActive, setCatActive] = useState(true);
  const [deleteCatTarget, setDeleteCatTarget] = useState<Category | null>(null);

  // Item modal (create & edit)
  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<MenuItemRow | null>(null);
  const [iCat, setICat] = useState('');
  const [iBranch, setIBranch] = useState('');
  const [iName, setIName] = useState('');
  const [iNameEn, setINameEn] = useState('');
  const [iDesc, setIDesc] = useState('');
  const [iPrice, setIPrice] = useState('');
  const [iStation, setIStation] = useState('kitchen');
  const [iPrep, setIPrep] = useState('10');
  const [iSku, setISku] = useState('');
  const [iBarcode, setIBarcode] = useState('');
  const [iAvail, setIAvail] = useState(true);
  const [deleteItemTarget, setDeleteItemTarget] = useState<MenuItemRow | null>(null);

  // Recipe modal
  const [recipeTarget, setRecipeTarget] = useState<MenuItemRow | null>(null);
  const [recStockId, setRecStockId] = useState('');
  const [recQty, setRecQty] = useState('0.25');

  const load = async (bFilter = branchFilter) => {
    const query = bFilter ? `/menu/items?branchId=${encodeURIComponent(bFilter)}` : '/menu/items';
    const [brs, cs, is, st] = await Promise.all([
      api.get<Branch[]>('/branches'),
      api.get<Category[]>('/menu/categories'),
      api.get<MenuItemRow[]>(query),
      api.get<StockItem[]>('/inventory/items'),
    ]);
    setBranches(brs);
    setCategories(cs);
    setItems(is);
    setStocks(st);
    if (cs[0] && !iCat) setICat(cs[0].id);
    if (st[0] && !recStockId) setRecStockId(st[0].id);
    if (recipeTarget) {
      const updated = is.find((x) => x.id === recipeTarget.id) ?? null;
      setRecipeTarget(updated);
    }
  };

  useEffect(() => {
    void load(branchFilter);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [branchFilter]);

  const catNameById = useMemo(() => {
    const m = new Map<string, string>();
    categories.forEach((c) => m.set(c.id, c.name));
    return m;
  }, [categories]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (categoryFilter !== 'all' && item.categoryId !== categoryFilter) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        (item.nameEn ?? '').toLowerCase().includes(q) ||
        (item.barcode ?? '').toLowerCase().includes(q) ||
        (item.sku ?? '').toLowerCase().includes(q)
      );
    });
  }, [items, categoryFilter, search]);

  const stats = useMemo(() => {
    const total = items.length;
    const available = items.filter((i) => i.isAvailable).length;
    const avgMargin =
      total > 0 ? (items.reduce((acc, i) => acc + i.marginPercent, 0) / total).toFixed(1) : '0.0';
    return { total, available, avgMargin };
  }, [items]);

  const openNewCategory = () => {
    setEditingCat(null);
    setCatName('');
    setCatSort(String(categories.length + 1));
    setCatActive(true);
    setCatModalOpen(true);
  };

  const openEditCategory = (c: Category) => {
    setEditingCat(c);
    setCatName(c.name);
    setCatSort(String(c.sortOrder));
    setCatActive(c.isActive);
    setCatModalOpen(true);
  };

  const saveCategory = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const payload = {
        name: catName,
        nameEn: null,
        sortOrder: Number(catSort) || 1,
        isActive: catActive,
      };
      if (editingCat) {
        await api.put(`/menu/categories/${editingCat.id}`, payload);
        toast.success('تم تحديث القسم بنجاح');
      } else {
        await api.post('/menu/categories', payload);
        toast.success('تم إضافة القسم بنجاح');
      }
      setCatModalOpen(false);
      void load();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'فشل حفظ القسم');
    }
  };

  const confirmDeleteCategory = async () => {
    if (!deleteCatTarget) return;
    try {
      await api.del(`/menu/categories/${deleteCatTarget.id}`);
      toast.success('تم حذف القسم');
      setDeleteCatTarget(null);
      void load();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'فشل حذف القسم');
    }
  };

  const openNewItem = () => {
    if (categories.length === 0) {
      toast.info('أضف قسماً للمنيو أولاً ثم أضف الأصناف بداخله');
      openNewCategory();
      return;
    }
    setEditingItem(null);
    setICat(categoryFilter !== 'all' ? categoryFilter : categories[0]?.id ?? '');
    setIBranch(branchFilter);
    setIName('');
    setINameEn('');
    setIDesc('');
    setIPrice('');
    setIStation('kitchen');
    setIPrep('10');
    setISku('');
    setIBarcode('');
    setIAvail(true);
    setItemModalOpen(true);
  };

  const openEditItem = (item: MenuItemRow) => {
    setEditingItem(item);
    setICat(item.categoryId);
    setIBranch(item.branchId ?? '');
    setIName(item.name);
    setINameEn(item.nameEn ?? '');
    setIDesc(item.description ?? '');
    setIPrice(String(item.price));
    setIStation(item.station || 'kitchen');
    setIPrep(String(item.prepMinutes ?? 10));
    setISku(item.sku ?? '');
    setIBarcode(item.barcode ?? '');
    setIAvail(item.isAvailable);
    setItemModalOpen(true);
  };

  const saveItem = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const payload = {
        categoryId: iCat,
        branchId: iBranch || null,
        name: iName,
        nameEn: iNameEn || null,
        description: iDesc || null,
        sku: iSku || null,
        barcode: iBarcode || null,
        price: Number(iPrice),
        station: iStation,
        prepMinutes: Number(iPrep) || 10,
        isAvailable: iAvail,
        isActive: true,
      };
      if (editingItem) {
        await api.put(`/menu/items/${editingItem.id}`, payload);
        toast.success('تم تحديث الصنف بنجاح');
      } else {
        await api.post('/menu/items', payload);
        toast.success('تم إضافة الصنف بنجاح');
      }
      setItemModalOpen(false);
      void load();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'فشل حفظ الصنف');
    }
  };

  const confirmDeleteItem = async () => {
    if (!deleteItemTarget) return;
    try {
      await api.del(`/menu/items/${deleteItemTarget.id}`);
      toast.success('تم حذف الصنف');
      setDeleteItemTarget(null);
      void load();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'فشل حذف الصنف');
    }
  };

  const toggleAvailable = async (item: MenuItemRow) => {
    try {
      await api.put(`/menu/items/${item.id}`, {
        categoryId: item.categoryId,
        branchId: item.branchId ?? null,
        name: item.name,
        nameEn: item.nameEn ?? null,
        description: item.description ?? null,
        sku: item.sku ?? null,
        barcode: item.barcode ?? null,
        price: item.price,
        station: item.station,
        prepMinutes: item.prepMinutes,
        isAvailable: !item.isAvailable,
        isActive: item.isActive,
      });
      void load();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'تعذر تغيير الحالة');
    }
  };

  const addOrUpdateRecipeLine = async () => {
    if (!recipeTarget || !recStockId) return;
    const qty = Number(recQty);
    if (!qty || qty <= 0) {
      toast.error('أدخل كمية صحيحة');
      return;
    }
    const next = [
      ...recipeTarget.recipe
        .filter((r) => r.stockItemId !== recStockId)
        .map((r) => ({ stockItemId: r.stockItemId, quantity: r.quantity })),
      { stockItemId: recStockId, quantity: qty },
    ];
    await api.put(`/menu/items/${recipeTarget.id}/recipe`, { lines: next });
    toast.success('تم حفظ مكون الوصفة');
    void load();
  };

  const removeRecipeLine = async (stockItemId: string) => {
    if (!recipeTarget) return;
    const next = recipeTarget.recipe
      .filter((r) => r.stockItemId !== stockItemId)
      .map((r) => ({ stockItemId: r.stockItemId, quantity: r.quantity }));
    await api.put(`/menu/items/${recipeTarget.id}/recipe`, { lines: next });
    toast.success('تم حذف المكون من الوصفة');
    void load();
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-5)' }}>
      <PageHeader
        title="إدارة المنيو والأصناف والوصفات"
        description="تحكم كامل بأقسام القائمة وأصناف كل منفذ أو لكل الفروع مع تكلفة الوصفات وهامش الربح"
        actions={
          <>
            <Button variant="secondary" icon={<Plus size={16} />} onClick={openNewCategory}>
              إضافة قسم
            </Button>
            <Button icon={<Plus size={16} />} onClick={openNewItem}>
              إضافة صنف
            </Button>
          </>
        }
      />

      <div className="grid-stats">
        <StatCard label="إجمالي الأصناف" value={stats.total} icon={<UtensilsCrossed size={18} />} />
        <StatCard label="الأصناف المتاحة" value={stats.available} tone="success" icon={<ChefHat size={18} />} />
        <StatCard label="عدد الأقسام" value={categories.length} tone="info" icon={<FolderKanban size={18} />} />
        <StatCard label="متوسط هامش الربح" value={`${stats.avgMargin}%`} tone="warning" icon={<Layers size={18} />} />
      </div>

      <Card>
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: 'var(--space-3)',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <Tabs
            active={tab}
            onChange={setTab}
            items={[
              { id: 'items', label: `الأصناف (${filteredItems.length})` },
              { id: 'categories', label: `الأقسام (${categories.length})` },
            ]}
          />

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2)', alignItems: 'center' }}>
            <div style={{ minWidth: 210 }}>
              <Select
                value={branchFilter}
                onChange={(e) => setBranchFilter(e.target.value)}
                aria-label="تصفية حسب المنفذ"
              >
                <option value="">كل الفروع والمنافذ</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </Select>
            </div>
            {tab === 'items' && (
              <div style={{ minWidth: 220 }}>
                <SearchInput
                  placeholder="ابحث بالاسم أو الباركود..."
                  value={search}
                  onChange={setSearch}
                />
              </div>
            )}
          </div>
        </div>

        {tab === 'items' && categories.length > 0 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2)', marginTop: 'var(--space-3)' }}>
            <Button
              size="sm"
              variant={categoryFilter === 'all' ? 'primary' : 'secondary'}
              onClick={() => setCategoryFilter('all')}
            >
              كل الأقسام ({items.length})
            </Button>
            {categories.map((c) => {
              const count = items.filter((i) => i.categoryId === c.id).length;
              return (
                <Button
                  key={c.id}
                  size="sm"
                  variant={categoryFilter === c.id ? 'primary' : 'secondary'}
                  onClick={() => setCategoryFilter(c.id)}
                >
                  {c.name} ({count})
                </Button>
              );
            })}
          </div>
        )}
      </Card>

      {tab === 'items' ? (
        <Card flush>
          <Table
            data={filteredItems}
            rowKey={(r) => r.id}
            emptyIcon={<UtensilsCrossed size={24} />}
            emptyTitle="لا توجد أصناف مطابقة"
            columns={[
              {
                key: 'name',
                header: 'الصنف',
                render: (r) => (
                  <div>
                    <strong>{r.name}</strong>
                    {r.nameEn && <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-3)' }}>{r.nameEn}</div>}
                    {(r.barcode || r.sku) && (
                      <div className="ltr" style={{ fontSize: 'var(--text-xs)', color: 'var(--text-3)' }}>
                        {r.sku ? `SKU: ${r.sku}` : ''} {r.barcode ? `| ${r.barcode}` : ''}
                      </div>
                    )}
                  </div>
                ),
              },
              {
                key: 'category',
                header: 'القسم',
                render: (r) => <Badge tone="neutral">{catNameById.get(r.categoryId) ?? '—'}</Badge>,
              },
              {
                key: 'branch',
                header: 'المنفذ',
                render: (r) =>
                  r.branchName ? (
                    <Badge tone="accent">
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                        <Store size={12} />
                        {r.branchName}
                      </span>
                    </Badge>
                  ) : (
                    <Badge tone="info">جميع المنافذ</Badge>
                  ),
              },
              {
                key: 'station',
                header: 'محطة التحضير',
                render: (r) => <Badge tone="neutral">{STATION_LABELS[r.station] ?? r.station}</Badge>,
              },
              {
                key: 'price',
                header: 'السعر',
                render: (r) => <strong className="num">{formatMoney(r.price)}</strong>,
              },
              {
                key: 'cost',
                header: 'التكلفة / الهامش',
                render: (r) => (
                  <span className="num" style={{ fontSize: 'var(--text-xs)' }}>
                    {formatMoney(r.recipeCost)} ({r.marginPercent}%)
                  </span>
                ),
              },
              {
                key: 'avail',
                header: 'متاح',
                render: (r) => <Switch label="" checked={r.isAvailable} onChange={() => void toggleAvailable(r)} />,
              },
              {
                key: 'actions',
                header: 'إجراءات',
                align: 'end',
                render: (r) => (
                  <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                    <Button size="sm" variant="secondary" onClick={() => setRecipeTarget(r)}>
                      الوصفة ({r.recipe.length})
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      icon={<Pencil size={14} />}
                      onClick={() => openEditItem(r)}
                      aria-label={`تعديل ${r.name}`}
                    />
                    <Button
                      size="sm"
                      variant="ghost"
                      icon={<Trash2 size={14} />}
                      onClick={() => setDeleteItemTarget(r)}
                      aria-label={`حذف ${r.name}`}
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
            data={categories}
            rowKey={(c) => c.id}
            emptyTitle="لا توجد أقسام بعد"
            columns={[
              { key: 'sort', header: '#', render: (c) => <span className="num">{c.sortOrder}</span> },
              { key: 'name', header: 'اسم القسم', render: (c) => <strong>{c.name}</strong> },
              {
                key: 'count',
                header: 'عدد الأصناف',
                render: (c) => (
                  <Badge tone="info" className="num">
                    {items.filter((i) => i.categoryId === c.id).length}
                  </Badge>
                ),
              },
              {
                key: 'status',
                header: 'الحالة',
                render: (c) => <Badge tone={c.isActive ? 'success' : 'neutral'}>{c.isActive ? 'نشط' : 'مخفي'}</Badge>,
              },
              {
                key: 'actions',
                header: 'إجراءات',
                align: 'end',
                render: (c) => (
                  <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                    <Button size="sm" variant="ghost" icon={<Pencil size={14} />} onClick={() => openEditCategory(c)} />
                    <Button
                      size="sm"
                      variant="ghost"
                      icon={<Trash2 size={14} />}
                      onClick={() => setDeleteCatTarget(c)}
                    />
                  </div>
                ),
              },
            ]}
          />
        </Card>
      )}

      {/* Category Modal */}
      <Modal
        open={catModalOpen}
        onClose={() => setCatModalOpen(false)}
        title={editingCat ? `تعديل القسم: ${editingCat.name}` : 'إضافة قسم جديد'}
        size="sm"
      >
        <form onSubmit={saveCategory} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
          <Field label="اسم القسم (عربي أو إنجليزي)" required>
            <Input
              dir="auto"
              placeholder="مثال: مشروبات ساخنة أو Hot Drinks"
              value={catName}
              onChange={(e) => setCatName(e.target.value)}
              required
            />
          </Field>
          <div className="grid-2">
            <Field label="الترتيب">
              <Input type="number" min={1} value={catSort} onChange={(e) => setCatSort(e.target.value)} />
            </Field>
            <div style={{ display: 'flex', alignItems: 'end', paddingBottom: 8 }}>
              <Switch label="القسم نشط في الكاشير" checked={catActive} onChange={(e) => setCatActive(e.target.checked)} />
            </div>
          </div>
          <Button type="submit">{editingCat ? 'حفظ التعديلات' : 'إضافة القسم'}</Button>
        </form>
      </Modal>

      {/* Item Modal */}
      <Modal
        open={itemModalOpen}
        onClose={() => setItemModalOpen(false)}
        title={editingItem ? `تعديل الصنف: ${editingItem.name}` : 'إضافة صنف جديد'}
      >
        <form onSubmit={saveItem} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
          <div className="grid-2">
            <Field label="القسم" required>
              <Select value={iCat} onChange={(e) => setICat(e.target.value)} required>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="مخصص لمنفذ / فرع">
              <Select value={iBranch} onChange={(e) => setIBranch(e.target.value)}>
                <option value="">متاح لكل المنافذ والفروع</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </Select>
            </Field>
          </div>

          <div className="grid-2">
            <Field label="اسم الصنف (عربي)" required>
              <Input value={iName} onChange={(e) => setIName(e.target.value)} required />
            </Field>
            <Field label="اسم الصنف (إنجليزي)">
              <Input value={iNameEn} onChange={(e) => setINameEn(e.target.value)} className="ltr" />
            </Field>
            <Field label="سعر البيع" required>
              <Input type="number" min={0} step="0.01" value={iPrice} onChange={(e) => setIPrice(e.target.value)} required />
            </Field>
            <Field label="محطة التحضير">
              <Select value={iStation} onChange={(e) => setIStation(e.target.value)}>
                <option value="kitchen">المطبخ</option>
                <option value="bar">البار / المشروبات</option>
                <option value="dessert">الحلويات</option>
                <option value="none">جاهز / بدون تحضير</option>
              </Select>
            </Field>
            <Field label="الباركود (Barcode)">
              <Input value={iBarcode} onChange={(e) => setIBarcode(e.target.value)} className="ltr" />
            </Field>
            <Field label="كود الصنف (SKU)">
              <Input value={iSku} onChange={(e) => setISku(e.target.value)} className="ltr" />
            </Field>
            <Field label="وقت التحضير (دقائق)">
              <Input type="number" min={0} value={iPrep} onChange={(e) => setIPrep(e.target.value)} />
            </Field>
            <div style={{ display: 'flex', alignItems: 'end', paddingBottom: 8 }}>
              <Switch label="متاح للبيع الآن" checked={iAvail} onChange={(e) => setIAvail(e.target.checked)} />
            </div>
          </div>

          <Field label="وصف مختصر">
            <Input value={iDesc} onChange={(e) => setIDesc(e.target.value)} placeholder="اختياري..." />
          </Field>

          <Button type="submit">{editingItem ? 'حفظ التعديلات' : 'إضافة الصنف'}</Button>
        </form>
      </Modal>

      {/* Recipe Modal */}
      <Modal
        open={Boolean(recipeTarget)}
        onClose={() => setRecipeTarget(null)}
        title={recipeTarget ? `مكونات وصفة: ${recipeTarget.name}` : ''}
      >
        {recipeTarget && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 'var(--text-sm)', color: 'var(--text-2)' }}>
              <span>تكلفة الوصفة الحالية: <strong className="num">{formatMoney(recipeTarget.recipeCost)}</strong></span>
              <span>هامش الربح: <strong className="num">{recipeTarget.marginPercent}%</strong></span>
            </div>

            {recipeTarget.recipe.length === 0 ? (
              <div style={{ padding: 12, borderRadius: 8, background: 'var(--bg-subtle)', color: 'var(--text-3)', fontSize: 'var(--text-sm)' }}>
                لا توجد مكونات مخزنية مرتبطة بهذا الصنف بعد.
              </div>
            ) : (
              recipeTarget.recipe.map((r) => (
                <div
                  key={r.stockItemId}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    padding: '8px 12px',
                    background: 'var(--bg-subtle)',
                    borderRadius: 8,
                  }}
                >
                  <span>{r.stockName}</span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <strong className="num">
                      {r.quantity} {r.unit}
                    </strong>
                    <Button
                      size="sm"
                      variant="ghost"
                      icon={<Trash2 size={14} />}
                      onClick={() => void removeRecipeLine(r.stockItemId)}
                      aria-label={`حذف ${r.stockName}`}
                    />
                  </div>
                </div>
              ))
            )}

            <div className="grid-2">
              <Field label="المكون من المخزن">
                <Select value={recStockId} onChange={(e) => setRecStockId(e.target.value)}>
                  {stocks.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.unit})
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="الكمية للوحدة الواحدة">
                <Input type="number" step="0.001" min="0.001" value={recQty} onChange={(e) => setRecQty(e.target.value)} />
              </Field>
            </div>
            <Button onClick={() => void addOrUpdateRecipeLine()} disabled={stocks.length === 0}>
              إضافة / تحديث المكون
            </Button>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteItemTarget)}
        onClose={() => setDeleteItemTarget(null)}
        onConfirm={() => void confirmDeleteItem()}
        title="حذف صنف"
        message={`هل تريد حذف الصنف "${deleteItemTarget?.name ?? ''}"؟`}
        danger
      />

      <ConfirmDialog
        open={Boolean(deleteCatTarget)}
        onClose={() => setDeleteCatTarget(null)}
        onConfirm={() => void confirmDeleteCategory()}
        title="حذف قسم"
        message={`هل تريد حذف القسم "${deleteCatTarget?.name ?? ''}"؟`}
        danger
      />
    </div>
  );
}
