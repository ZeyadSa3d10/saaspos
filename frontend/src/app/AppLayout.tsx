import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  Bell,
  ChevronLeft,
  Globe,
  KeyRound,
  LogOut,
  Menu,
  Moon,
  Palette,
  Sun,
  User as UserIcon,
  WifiOff,
} from 'lucide-react';
import { api, flushOfflineQueue } from '@/api/client';
import { useAuth } from '@/auth/AuthContext';
import { useLang, useT } from '@/i18n';
import { useTheme } from '@/styles/theme';
import { Badge, Drawer, Dropdown, IconButton, cn, useToast } from '@/ui';
import { PLATFORM_NAV, TENANT_NAV, type NavItem } from './navigation';

export function AppLayout({
  realmMode,
  wide = false,
  children,
}: {
  realmMode: 'tenant' | 'platform';
  wide?: boolean;
  children: ReactNode;
}) {
  const { tenantUser, platformUser, impersonating, logout, hasPermission, hasFeature } = useAuth();
  const { t } = useT();
  const { lang, toggle: toggleLang } = useLang();
  const { resolved: theme, cycle: toggleTheme } = useTheme();
  const toast = useToast();
  const nav = useNavigate();
  const loc = useLocation();

  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [online, setOnline] = useState(() => navigator.onLine);
  const [alerts, setAlerts] = useState<{ unreadCount: number; items: Array<{ id: string; title: string; message: string; severity: string; isRead: boolean }> }>({ unreadCount: 0, items: [] });

  useEffect(() => {
    if (realmMode !== 'tenant') return;
    let active = true;
    const fetchAlerts = async () => {
      try {
        const res = await api.get<typeof alerts>('/alerts');
        if (active) setAlerts(res);
      } catch {
        // ignore transient alert polling failures
      }
    };
    void fetchAlerts();
    const timer = setInterval(fetchAlerts, 45000);
    return () => { active = false; clearInterval(timer); };
  }, [realmMode, loc.pathname]);

  useEffect(() => {
    setMobileOpen(false);
  }, [loc.pathname]);

  useEffect(() => {
    const onOffline = () => setOnline(false);
    const onOnline = async () => {
      setOnline(true);
      const res = await flushOfflineQueue();
      if (res.synced > 0) {
        toast.success(t('app.onlineRestored'), `${res.synced}`);
      }
    };
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
    };
  }, [t, toast]);

  const items = useMemo<NavItem[]>(() => {
    if (realmMode === 'platform') return PLATFORM_NAV;
    return TENANT_NAV.filter((it) => {
      if (it.roles && (!tenantUser || !it.roles.includes(tenantUser.role))) return false;
      if (it.permission && !hasPermission(it.permission)) return false;
      if (it.feature && !hasFeature(it.feature)) return false;
      if (it.requiresCentral && !tenantUser?.hasCentralBranch) return false;
      return true;
    });
  }, [hasFeature, hasPermission, realmMode, tenantUser]);

  const groups = useMemo(() => {
    const map = new Map<string, NavItem[]>();
    for (const it of items) {
      const list = map.get(it.groupKey) ?? [];
      list.push(it);
      map.set(it.groupKey, list);
    }
    return Array.from(map.entries());
  }, [items]);

  const mobilePrimary = useMemo(() => items.filter((i) => i.mobilePrimary).slice(0, 5), [items]);
  const currentItem = items.find((i) => i.path === loc.pathname) ?? items.find((i) => i.path !== '/app' && i.path !== '/platform' && loc.pathname.startsWith(i.path));

  const brandName = realmMode === 'platform' ? t('app.name') : tenantUser?.tenant.name ?? t('app.name');
  const brandSub = realmMode === 'platform' ? 'Super Admin' : tenantUser?.tenant.code ?? '';
  const displayName = realmMode === 'platform' ? platformUser?.fullName : tenantUser?.fullName;
  const roleName = realmMode === 'platform' ? 'PlatformAdmin' : tenantUser?.role;

  const subState = tenantUser?.subscription.state;
  const subDays = tenantUser?.subscription.daysRemaining ?? 0;

  const renderNav = () => (
    <nav className="app-sidebar__nav" aria-label="Main navigation">
      {groups.map(([groupKey, list]) => (
        <div key={groupKey}>
          <div className="app-nav__group-label">{t(groupKey)}</div>
          <div className="app-nav__list">
            {list.map((it) => {
              const Icon = it.icon;
              const end = it.path === '/app' || it.path === '/platform';
              return (
                <NavLink
                  key={it.key}
                  to={it.path}
                  end={end}
                  className={({ isActive }) => cn('app-nav__link', isActive && 'is-active')}
                  title={collapsed ? t(it.labelKey) : undefined}
                >
                  <Icon size={18} />
                  <span className="app-nav__label">{t(it.labelKey)}</span>
                </NavLink>
              );
            })}
          </div>
        </div>
      ))}
    </nav>
  );

  return (
    <div className="app-shell">
      <a href="#main-content" className="skip-link">
        Skip to content
      </a>

      <aside className={cn('app-sidebar', collapsed && 'app-sidebar--collapsed')}>
        <div className="app-sidebar__brand">
          <div className="app-brand">
            <div className="app-brand__mark" aria-hidden="true">
              {brandName.slice(0, 1).toUpperCase()}
            </div>
            <div className="app-brand__text">
              <div className="app-brand__name">{brandName}</div>
              <div className="app-brand__sub ltr">{brandSub}</div>
            </div>
          </div>
          <IconButton
            label="Toggle sidebar"
            size="sm"
            onClick={() => setCollapsed((c) => !c)}
          >
            <ChevronLeft size={16} className="icon-dir" style={{ transform: collapsed ? 'rotate(180deg)' : undefined }} />
          </IconButton>
        </div>
        {renderNav()}
      </aside>

      <Drawer open={mobileOpen} onClose={() => setMobileOpen(false)} title={brandName} side="start">
        {renderNav()}
      </Drawer>

      <div className="app-main">
        <header className="app-topbar">
          <div className="app-topbar__start">
            <IconButton
              label="Menu"
              className="app-mobile-only"
              onClick={() => setMobileOpen(true)}
            >
              <Menu size={20} />
            </IconButton>
            <h2 style={{ fontSize: 'var(--text-base)', fontWeight: 'var(--weight-semibold)' }}>
              {currentItem ? t(currentItem.labelKey) : brandName}
            </h2>
            {!online && (
              <Badge tone="warning" dot>
                <WifiOff size={13} /> Offline
              </Badge>
            )}
          </div>

          <div className="app-topbar__end">
            {realmMode === 'tenant' && (
              <Dropdown
                trigger={
                  <button type="button" className="ui-btn ui-btn--secondary ui-btn--sm" style={{ position: 'relative' }} aria-label="Alerts">
                    <Bell size={16} />
                    {alerts.unreadCount > 0 && <Badge tone="danger">{alerts.unreadCount}</Badge>}
                  </button>
                }
              >
                {() => (
                  <div style={{ width: 290, maxHeight: 320, overflowY: 'auto', padding: 6 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '4px 8px', fontSize: 'var(--text-xs)', fontWeight: 700 }}>
                      <span>التنبيهات ({alerts.unreadCount})</span>
                    </div>
                    <div className="ui-dropdown__sep" />
                    {alerts.items.length === 0 ? (
                      <div style={{ padding: 12, textAlign: 'center', fontSize: 'var(--text-xs)', color: 'var(--text-3)' }}>لا توجد تنبيهات</div>
                    ) : (
                      alerts.items.map((al) => (
                        <div key={al.id} style={{ padding: '8px', borderBottom: '1px solid var(--border)', fontSize: 'var(--text-xs)' }}>
                          <div style={{ fontWeight: 700 }}>{al.title}</div>
                          <div style={{ color: 'var(--text-3)' }}>{al.message}</div>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </Dropdown>
            )}
            <IconButton label={lang === 'ar' ? 'English' : 'العربية'} onClick={toggleLang}>
              <Globe size={18} />
            </IconButton>
            <IconButton label={theme === 'dark' ? t('common.light') : t('common.dark')} onClick={toggleTheme}>
              {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
            </IconButton>

            <Dropdown
              trigger={
                <button type="button" className="ui-btn ui-btn--secondary ui-btn--sm">
                  <UserIcon size={15} />
                  <span>{displayName}</span>
                </button>
              }
            >
              {(close) => (
                <>
                  <div style={{ padding: '6px 12px', fontSize: 'var(--text-xs)', color: 'var(--text-3)' }}>
                    <div>{displayName}</div>
                    <div>{roleName}</div>
                  </div>
                  <div className="ui-dropdown__sep" />
                  <button
                    type="button"
                    className="ui-dropdown__item"
                    onClick={() => {
                      close();
                      nav('/change-password');
                    }}
                  >
                    <KeyRound size={16} />
                    <span>{t('auth.changePasswordTitle')}</span>
                  </button>
                  <button
                    type="button"
                    className="ui-dropdown__item"
                    onClick={() => {
                      close();
                      nav('/ui-kit');
                    }}
                  >
                    <Palette size={16} />
                    <span>UI Kit</span>
                  </button>
                  <div className="ui-dropdown__sep" />
                  <button
                    type="button"
                    className="ui-dropdown__item ui-dropdown__item--danger"
                    onClick={() => {
                      close();
                      void logout();
                    }}
                  >
                    <LogOut size={16} />
                    <span>{t('common.logout')}</span>
                  </button>
                </>
              )}
            </Dropdown>
          </div>
        </header>

        {!online && (
          <div className="app-banner app-banner--warning">
            <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <WifiOff size={16} />
              {t('app.offlineBanner')}
            </span>
          </div>
        )}

        {impersonating && (
          <div className="app-banner app-banner--danger">
            <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <AlertTriangle size={16} />
              {t('app.impersonationBanner')}
            </span>
          </div>
        )}

        {realmMode === 'tenant' && subState === 'ExpiringSoon' && (
          <div className="app-banner app-banner--warning">
            <span>{t('sub.expiringBanner', { days: subDays })}</span>
          </div>
        )}

        {realmMode === 'tenant' && subState === 'InGrace' && (
          <div className="app-banner app-banner--danger">
            <span>{t('sub.graceBanner')}</span>
          </div>
        )}

        <main id="main-content" className={cn('app-content', wide && 'app-content--wide')}>
          {children}
        </main>
      </div>

      {mobilePrimary.length > 0 && (
        <nav className="app-bottomnav" aria-label="Mobile quick navigation">
          {mobilePrimary.map((it) => {
            const Icon = it.icon;
            const end = it.path === '/app' || it.path === '/platform';
            return (
              <NavLink
                key={it.key}
                to={it.path}
                end={end}
                className={({ isActive }) => cn('app-bottomnav__item', isActive && 'is-active')}
              >
                <Icon size={20} />
                <span>{t(it.labelKey)}</span>
              </NavLink>
            );
          })}
        </nav>
      )}
    </div>
  );
}
