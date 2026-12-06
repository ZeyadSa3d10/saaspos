import { useEffect, useState, type FormEvent } from 'react';
import { useParams } from 'react-router-dom';
import { Globe, Minus, Moon, Plus, ShoppingBag, Sun } from 'lucide-react';
import { ApiError, api } from '@/api/client';
import { useLang, useT } from '@/i18n';
import { useTheme } from '@/styles/theme';
import { Alert, Badge, Button, Card, Field, IconButton, Input, Segmented, Select, StatusPill, useToast } from '@/ui';

interface StoreData {
  company: {
    code: string;
    name: string;
    phone?: string;
    storeTagline?: string;
    storeOpen: boolean;
    vodafoneCashNumber?: string;
    instaPayAddress?: string;
    paymentAccountName?: string;
  };
  categories: Array<{ id: string; name: string; nameEn?: string }>;
  items: Array<{ id: string; categoryId: string; name: string; nameEn?: string; description?: string; price: number }>;
  zones: Array<{ id: string; name: string; fee: number; minOrder: number }>;
}

interface TrackData {
  number: string;
  trackingCode: string;
  status: string;
  paymentStatus: string;
  total: number;
  lines: Array<{ name: string; quantity: number; value: number }>;
}

export function OnlineStorePage() {
  const { companyCode, trackingCode: paramTrack } = useParams();
  const { t, lang, formatMoney, statusLabel } = useT();
  const { toggle: toggleLang } = useLang();
  const { resolved: theme, cycle: toggleTheme } = useTheme();
  const toast = useToast();

  const [store, setStore] = useState<StoreData | null>(null);
  const [err, setErr] = useState('');
  const [cart, setCart] = useState<Record<string, number>>({});
  const [type, setType] = useState<'Delivery' | 'Takeaway'>('Delivery');
  const [zoneId, setZoneId] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [notes, setNotes] = useState('');
  const [payMethod, setPayMethod] = useState<'Cash' | 'VodafoneCash' | 'InstaPay'>('Cash');
  const [payRef, setPayRef] = useState('');
  const [busy, setBusy] = useState(false);

  const [trackCode, setTrackCode] = useState(paramTrack ?? '');
  const [tracked, setTracked] = useState<TrackData | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const d = await api.get<StoreData>(`/public/store/${companyCode}`);
        setStore(d);
        if (d.zones[0]) setZoneId(d.zones[0].id);
      } catch (e) {
        setErr(e instanceof ApiError ? e.message : 'Store unavailable');
      }
    })();
  }, [companyCode]);

  const loadTrack = async (code: string) => {
    if (!code) return;
    try {
      setTracked(await api.get<TrackData>(`/public/store/${companyCode}/track/${code}`));
    } catch {
      /* ignore */
    }
  };

  useEffect(() => {
    if (paramTrack) void loadTrack(paramTrack);
  }, [paramTrack]);

  const totalQty = Object.values(cart).reduce((s, q) => s + q, 0);
  const subtotal = store ? store.items.reduce((s, it) => s + (cart[it.id] ?? 0) * it.price, 0) : 0;
  const deliveryFee = type === 'Delivery' && store ? store.zones.find((z) => z.id === zoneId)?.fee ?? 0 : 0;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const lines = Object.entries(cart).filter(([, q]) => q > 0).map(([menuItemId, quantity]) => ({ menuItemId, quantity }));
    if (lines.length === 0) return;

    setBusy(true);
    try {
      const res = await api.post<{ number: string; trackingCode: string; total: number }>(`/public/store/${companyCode}/order`, {
        type,
        customerName: name,
        phone,
        address: type === 'Delivery' ? address : null,
        deliveryZoneId: type === 'Delivery' && zoneId ? zoneId : null,
        lines,
        paymentMethod: payMethod,
        paymentReference: payRef || null,
        notes: notes || null,
      });
      setCart({});
      setTrackCode(res.trackingCode);
      toast.success(t('pos.orderCreated', { number: res.number }));
      void loadTrack(res.trackingCode);
    } catch (ex) {
      toast.error(ex instanceof ApiError ? ex.message : 'Failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="store-shell">
      <header className="store-hero">
        <div style={{ maxWidth: 960, marginInline: 'auto', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
          <div>
            <h1>{store?.company.name ?? companyCode}</h1>
            {store?.company.storeTagline && <p style={{ fontSize: 'var(--text-sm)', color: 'var(--text-3)' }}>{store.company.storeTagline}</p>}
          </div>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            {store && <Badge tone={store.company.storeOpen ? 'success' : 'danger'} dot>{store.company.storeOpen ? 'Open' : 'Closed'}</Badge>}
            <IconButton label="Language" onClick={toggleLang}><Globe size={18} /></IconButton>
            <IconButton label="Theme" onClick={toggleTheme}>{theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}</IconButton>
          </div>
        </div>
      </header>

      <div className="store-container" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-5)' }}>
        {err && <Alert tone="danger">{err}</Alert>}

        {tracked && (
          <Card title={`Track Order #${tracked.number}`} actions={<StatusPill status={tracked.status} label={statusLabel(tracked.status)} />}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 'var(--text-sm)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>Tracking Code: <strong className="ltr">{tracked.trackingCode}</strong></span>
                <StatusPill status={tracked.paymentStatus} label={statusLabel(tracked.paymentStatus)} />
              </div>
              {tracked.lines.map((l) => (
                <div key={l.name} style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>{l.name} × {l.quantity}</span>
                  <span className="num">{formatMoney(l.value)}</span>
                </div>
              ))}
              <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700, paddingTop: 6, borderTop: '1px solid var(--border)' }}>
                <span>{t('pos.total')}</span>
                <span className="num">{formatMoney(tracked.total)}</span>
              </div>
            </div>
          </Card>
        )}

        {store && (
          <>
            {store.categories.map((cat) => {
              const list = store.items.filter((i) => i.categoryId === cat.id);
              if (list.length === 0) return null;
              return (
                <Card key={cat.id} title={lang === 'en' && cat.nameEn ? cat.nameEn : cat.name}>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: 'var(--space-3)' }}>
                    {list.map((it) => {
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
              <Card title={t('pos.cart')} actions={<Badge tone="accent"><ShoppingBag size={14} /> {totalQty}</Badge>}>
                <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
                  <Segmented
                    block
                    value={type}
                    onChange={setType}
                    items={[
                      { value: 'Delivery', label: t('pos.delivery') },
                      { value: 'Takeaway', label: t('pos.takeaway') },
                    ]}
                  />

                  <div className="grid-2">
                    <Field label={t('pos.customerName')} required><Input value={name} onChange={(e) => setName(e.target.value)} required /></Field>
                    <Field label={t('pos.customerPhone')} required><Input value={phone} onChange={(e) => setPhone(e.target.value)} className="ltr" required /></Field>
                  </div>

                  {type === 'Delivery' && (
                    <div className="grid-2">
                      <Field label={t('pos.selectZone')}>
                        <Select value={zoneId} onChange={(e) => setZoneId(e.target.value)}>
                          {store.zones.map((z) => (
                            <option key={z.id} value={z.id}>{z.name} (+{formatMoney(z.fee)}, min {formatMoney(z.minOrder)})</option>
                          ))}
                        </Select>
                      </Field>
                      <Field label={t('pos.address')} required><Input value={address} onChange={(e) => setAddress(e.target.value)} required /></Field>
                    </div>
                  )}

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

                  {payMethod === 'VodafoneCash' && store.company.vodafoneCashNumber && (
                    <Alert tone="info">Vodafone Cash: <strong className="ltr">{store.company.vodafoneCashNumber}</strong> ({store.company.paymentAccountName})</Alert>
                  )}
                  {payMethod === 'InstaPay' && store.company.instaPayAddress && (
                    <Alert tone="info">InstaPay: <strong className="ltr">{store.company.instaPayAddress}</strong></Alert>
                  )}
                  {(payMethod === 'VodafoneCash' || payMethod === 'InstaPay') && (
                    <Field label={t('pos.reference')} required><Input value={payRef} onChange={(e) => setPayRef(e.target.value)} className="ltr" required /></Field>
                  )}

                  <Field label={t('common.notes')}><Input value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>

                  <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700, fontSize: 'var(--text-lg)' }}>
                    <span>{t('pos.subtotal')} + {t('pos.deliveryFee')}</span>
                    <span className="num">{formatMoney(subtotal + deliveryFee)}</span>
                  </div>

                  <Button type="submit" size="lg" loading={busy}>{t('pos.sendOrder')}</Button>
                </form>
              </Card>
            )}

            <Card title="Track Existing Order">
              <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
                <Input value={trackCode} onChange={(e) => setTrackCode(e.target.value)} placeholder="AMAL03" className="ltr" />
                <Button variant="secondary" onClick={() => void loadTrack(trackCode)}>Track</Button>
              </div>
            </Card>
          </>
        )}
      </div>
    </div>
  );
}
