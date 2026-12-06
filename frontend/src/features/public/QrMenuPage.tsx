import { useEffect, useState, type FormEvent } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { Globe, Minus, Moon, Plus, ShoppingCart, Sun } from 'lucide-react';
import { ApiError, api } from '@/api/client';
import { useLang, useT } from '@/i18n';
import { useTheme } from '@/styles/theme';
import { Alert, Badge, Button, Card, Field, IconButton, Input, Segmented, StatusPill, useToast } from '@/ui';

interface QrData {
  company: { code: string; name: string; vodafoneCashNumber?: string; instaPayAddress?: string; paymentAccountName?: string };
  table: { id: string; name: string; section?: string };
  categories: Array<{ id: string; name: string; nameEn?: string }>;
  items: Array<{ id: string; categoryId: string; name: string; nameEn?: string; description?: string; price: number }>;
  activeOrders: Array<{ number: string; status: string; paymentStatus: string; total: number }>;
}

export function QrMenuPage() {
  const { companyCode, tableCode } = useParams();
  const [params] = useSearchParams();
  const k = params.get('k') ?? '';
  const { t, lang, formatMoney, statusLabel } = useT();
  const { toggle: toggleLang } = useLang();
  const { resolved: theme, cycle: toggleTheme } = useTheme();
  const toast = useToast();

  const [data, setData] = useState<QrData | null>(null);
  const [err, setErr] = useState('');
  const [cart, setCart] = useState<Record<string, number>>({});
  const [payMethod, setPayMethod] = useState<'Cash' | 'VodafoneCash' | 'InstaPay'>('Cash');
  const [payRef, setPayRef] = useState('');
  const [notes, setNotes] = useState('');
  const [submitted, setSubmitted] = useState<{ number: string; total: number; status: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    try {
      setData(await api.get<QrData>(`/public/qr/${companyCode}/${tableCode}?k=${encodeURIComponent(k)}`));
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : 'Invalid QR link');
    }
  };

  useEffect(() => {
    void load();
  }, [companyCode, tableCode, k]);

  const totalQty = Object.values(cart).reduce((s, q) => s + q, 0);
  const estSubtotal = data
    ? data.items.reduce((s, it) => s + (cart[it.id] ?? 0) * it.price, 0)
    : 0;

  const submitOrder = async (e: FormEvent) => {
    e.preventDefault();
    const lines = Object.entries(cart)
      .filter(([, q]) => q > 0)
      .map(([menuItemId, quantity]) => ({ menuItemId, quantity }));
    if (lines.length === 0) return;

    setBusy(true);
    try {
      const res = await api.post<{ number: string; total: number; status: string }>(
        `/public/qr/${companyCode}/${tableCode}/order?k=${encodeURIComponent(k)}`,
        {
          lines,
          paymentMethod: payMethod,
          paymentReference: payRef || null,
          notes: notes || null,
        },
      );
      setSubmitted(res);
      setCart({});
      toast.success(t('pos.orderCreated', { number: res.number }));
      void load();
    } catch (ex) {
      toast.error(ex instanceof ApiError ? ex.message : 'Failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="store-shell">
      <header className="store-hero">
        <div style={{ maxWidth: 960, marginInline: 'auto', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <h1>{data?.company.name ?? 'QR Menu'}</h1>
            {data && <Badge tone="accent">Table: {data.table.name} {data.table.section ? `• ${data.table.section}` : ''}</Badge>}
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            <IconButton label="Language" onClick={toggleLang}><Globe size={18} /></IconButton>
            <IconButton label="Theme" onClick={toggleTheme}>{theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}</IconButton>
          </div>
        </div>
      </header>

      <div className="store-container" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-5)' }}>
        {err && <Alert tone="danger">{err}</Alert>}
        {submitted && (
          <Alert tone="success" title={`#${submitted.number} — ${statusLabel(submitted.status)}`}>
            {t('pos.total')}: <strong className="num">{formatMoney(submitted.total)}</strong>
          </Alert>
        )}

        {data && (
          <>
            {data.categories.map((cat) => {
              const catItems = data.items.filter((i) => i.categoryId === cat.id);
              if (catItems.length === 0) return null;
              return (
                <Card key={cat.id} title={lang === 'en' && cat.nameEn ? cat.nameEn : cat.name}>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: 'var(--space-3)' }}>
                    {catItems.map((it) => {
                      const q = cart[it.id] ?? 0;
                      return (
                        <div key={it.id} style={{ border: '1px solid var(--border)', borderRadius: 'var(--radius-md)', padding: 'var(--space-3)', display: 'flex', flexDirection: 'column', gap: 6 }}>
                          <strong>{lang === 'en' && it.nameEn ? it.nameEn : it.name}</strong>
                          {it.description && <p style={{ fontSize: 'var(--text-xs)', color: 'var(--text-3)' }}>{it.description}</p>}
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 'auto', paddingTop: 6 }}>
                            <strong className="num" style={{ color: 'var(--accent-text)' }}>{formatMoney(it.price)}</strong>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                              {q > 0 && (
                                <>
                                  <Button size="sm" variant="secondary" onClick={() => setCart((p) => ({ ...p, [it.id]: Math.max(0, q - 1) }))}><Minus size={13} /></Button>
                                  <span className="num">{q}</span>
                                </>
                              )}
                              <Button size="sm" onClick={() => setCart((p) => ({ ...p, [it.id]: q + 1 }))}><Plus size={13} /></Button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </Card>
              );
            })}

            {totalQty > 0 && (
              <Card title={t('pos.cart')} actions={<Badge tone="accent"><ShoppingCart size={14} /> {totalQty}</Badge>}>
                <form onSubmit={submitOrder} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700 }}>
                    <span>{t('pos.subtotal')}</span>
                    <span className="num">{formatMoney(estSubtotal)}</span>
                  </div>

                  <Segmented
                    block
                    value={payMethod}
                    onChange={setPayMethod}
                    items={[
                      { value: 'Cash', label: t('pos.cash') },
                      { value: 'VodafoneCash', label: t('pos.vodafoneCash') },
                      { value: 'InstaPay', label: t('pos.instaPay') },
                    ]}
                  />

                  {payMethod === 'VodafoneCash' && data.company.vodafoneCashNumber && (
                    <Alert tone="info">Vodafone Cash: <strong className="ltr">{data.company.vodafoneCashNumber}</strong></Alert>
                  )}
                  {payMethod === 'InstaPay' && data.company.instaPayAddress && (
                    <Alert tone="info">InstaPay: <strong className="ltr">{data.company.instaPayAddress}</strong></Alert>
                  )}
                  {(payMethod === 'VodafoneCash' || payMethod === 'InstaPay') && (
                    <Field label={t('pos.reference')} required>
                      <Input value={payRef} onChange={(e) => setPayRef(e.target.value)} className="ltr" required />
                    </Field>
                  )}

                  <Field label={t('common.notes')}>
                    <Input value={notes} onChange={(e) => setNotes(e.target.value)} />
                  </Field>

                  <Button type="submit" size="lg" loading={busy}>{t('pos.sendOrder')}</Button>
                </form>
              </Card>
            )}

            {data.activeOrders.length > 0 && (
              <Card title="Table Active Orders">
                {data.activeOrders.map((o) => (
                  <div key={o.number} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingBlock: 6 }}>
                    <span className="ltr">#{o.number}</span>
                    <StatusPill status={o.status} label={statusLabel(o.status)} />
                    <strong className="num">{formatMoney(o.total)}</strong>
                  </div>
                ))}
              </Card>
            )}
          </>
        )}
      </div>
    </div>
  );
}
