import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import {
  api,
  getStoredRealm,
  getStoredRefreshToken,
  refreshAccessToken,
  setAuthHooks,
  setSessionTokens,
} from '@/api/client';
import { Spinner } from '@/ui';

export interface TenantUser {
  id: string;
  userName: string;
  fullName: string;
  role: string;
  permissions: string[];
  mustChangePassword: boolean;
  branchIds: string[];
  hasCentralBranch?: boolean;
  tenant: { id: string; name: string; code: string };
  features: string[];
  subscription: {
    state: 'Active' | 'ExpiringSoon' | 'InGrace' | 'Expired' | 'Suspended' | 'Cancelled' | 'NotStarted';
    daysRemaining: number;
    endUtc: string;
  };
}

export interface PlatformUser {
  id: string;
  userName: string;
  fullName: string;
  role: 'PlatformAdmin';
  mustChangePassword: boolean;
}

interface AuthResponse<U> {
  accessToken: string;
  refreshToken: string;
  expiresInSeconds: number;
  user: U;
}

interface AuthContextValue {
  ready: boolean;
  realm: 'tenant' | 'platform' | null;
  tenantUser: TenantUser | null;
  platformUser: PlatformUser | null;
  impersonating: boolean;
  companyCode: string;
  setCompanyCode: (code: string) => void;
  login: (companyCode: string, userName: string, password: string) => Promise<TenantUser>;
  pinLogin: (companyCode: string, userName: string, pin: string) => Promise<TenantUser>;
  platformLogin: (userName: string, password: string) => Promise<PlatformUser>;
  startImpersonationSession: (data: AuthResponse<TenantUser>) => void;
  refreshMe: () => Promise<void>;
  logout: () => Promise<void>;
  hasPermission: (p: string) => boolean;
  hasFeature: (f: string) => boolean;
}

const AuthCtx = createContext<AuthContextValue | null>(null);
const COMPANY_KEY = 'pos.companyCode';

export function AuthProvider({ children }: { children: ReactNode }) {
  const nav = useNavigate();
  const [ready, setReady] = useState(false);
  const [realm, setRealm] = useState<'tenant' | 'platform' | null>(null);
  const [tenantUser, setTenantUser] = useState<TenantUser | null>(null);
  const [platformUser, setPlatformUser] = useState<PlatformUser | null>(null);
  const [impersonating, setImpersonating] = useState(false);
  const [companyCode, setCompanyCodeState] = useState(() => localStorage.getItem(COMPANY_KEY) ?? '');

  const setCompanyCode = useCallback((c: string) => {
    const clean = c.trim().toLowerCase();
    if (clean) localStorage.setItem(COMPANY_KEY, clean);
    else localStorage.removeItem(COMPANY_KEY);
    setCompanyCodeState(clean);
  }, []);

  const clearLocalSession = useCallback(() => {
    setSessionTokens(null, null, null);
    setRealm(null);
    setTenantUser(null);
    setPlatformUser(null);
    setImpersonating(false);
  }, []);

  useEffect(() => {
    setAuthHooks({
      onSubscriptionInactive: () => nav('/subscription-expired', { replace: true }),
      onUnauthorizedLogout: () => {
        const wasPlatform = getStoredRealm() === 'platform';
        clearLocalSession();
        nav(wasPlatform ? '/platform/login' : '/login', { replace: true });
      },
    });
  }, [clearLocalSession, nav]);

  // Restore session on page reload via refresh token
  useEffect(() => {
    let alive = true;
    (async () => {
      const rt = getStoredRefreshToken();
      const storedRealm = getStoredRealm();
      if (!rt || !storedRealm) {
        if (alive) setReady(true);
        return;
      }
      const tok = await refreshAccessToken();
      if (!tok) {
        if (alive) setReady(true);
        return;
      }
      try {
        if (storedRealm === 'platform') {
          const me = await api.get<PlatformUser>('/platform/auth/me');
          if (alive) {
            setRealm('platform');
            setPlatformUser(me);
          }
        } else {
          const me = await api.get<TenantUser>('/auth/me');
          if (alive) {
            setRealm('tenant');
            setTenantUser(me);
          }
        }
      } catch {
        clearLocalSession();
      } finally {
        if (alive) setReady(true);
      }
    })();
    return () => {
      alive = false;
    };
  }, [clearLocalSession]);

  const login = useCallback(
    async (code: string, userName: string, password: string) => {
      const res = await api.post<AuthResponse<TenantUser>>('/auth/login', { companyCode: code, userName, password }, true);
      setSessionTokens(res.accessToken, res.refreshToken, 'tenant');
      setCompanyCode(res.user.tenant.code);
      setRealm('tenant');
      setPlatformUser(null);
      setTenantUser(res.user);
      setImpersonating(false);
      return res.user;
    },
    [setCompanyCode],
  );

  const pinLogin = useCallback(
    async (code: string, userName: string, pin: string) => {
      const res = await api.post<AuthResponse<TenantUser>>('/auth/pin-login', { companyCode: code, userName, pin }, true);
      setSessionTokens(res.accessToken, res.refreshToken, 'tenant');
      setCompanyCode(res.user.tenant.code);
      setRealm('tenant');
      setPlatformUser(null);
      setTenantUser(res.user);
      setImpersonating(false);
      return res.user;
    },
    [setCompanyCode],
  );

  const platformLogin = useCallback(async (userName: string, password: string) => {
    const res = await api.post<AuthResponse<PlatformUser>>('/platform/auth/login', { userName, password }, true);
    setSessionTokens(res.accessToken, res.refreshToken, 'platform');
    setRealm('platform');
    setTenantUser(null);
    setPlatformUser(res.user);
    setImpersonating(false);
    return res.user;
  }, []);

  const startImpersonationSession = useCallback(
    (res: AuthResponse<TenantUser>) => {
      setSessionTokens(res.accessToken, res.refreshToken, 'tenant');
      setCompanyCode(res.user.tenant.code);
      setRealm('tenant');
      setPlatformUser(null);
      setTenantUser(res.user);
      setImpersonating(true);
      nav('/app', { replace: true });
    },
    [nav, setCompanyCode],
  );

  const refreshMe = useCallback(async () => {
    if (realm === 'platform') {
      setPlatformUser(await api.get<PlatformUser>('/platform/auth/me'));
    } else if (realm === 'tenant') {
      setTenantUser(await api.get<TenantUser>('/auth/me'));
    }
  }, [realm]);

  const logout = useCallback(async () => {
    const rt = getStoredRefreshToken();
    const wasPlatform = realm === 'platform';
    try {
      if (rt) await api.post('/auth/logout', { refreshToken: rt }, true);
    } catch {
      /* ignore */
    }
    clearLocalSession();
    nav(wasPlatform ? '/platform/login' : '/login', { replace: true });
  }, [clearLocalSession, nav, realm]);

  const hasPermission = useCallback(
    (p: string) => Boolean(tenantUser?.permissions.includes(p)),
    [tenantUser],
  );

  const hasFeature = useCallback(
    (f: string) => Boolean(tenantUser?.features.includes(f)),
    [tenantUser],
  );

  return (
    <AuthCtx.Provider
      value={{
        ready,
        realm,
        tenantUser,
        platformUser,
        impersonating,
        companyCode,
        setCompanyCode,
        login,
        pinLogin,
        platformLogin,
        startImpersonationSession,
        refreshMe,
        logout,
        hasPermission,
        hasFeature,
      }}
    >
      {children}
    </AuthCtx.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthCtx);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

export function RequireTenantAuth({ children }: { children: ReactNode }) {
  const { ready, realm, tenantUser } = useAuth();
  const loc = useLocation();
  if (!ready) return <FullScreenLoader />;
  if (realm !== 'tenant' || !tenantUser) return <Navigate to="/login" state={{ from: loc.pathname }} replace />;
  if (tenantUser.mustChangePassword && loc.pathname !== '/change-password') {
    return <Navigate to="/change-password" replace />;
  }
  return <>{children}</>;
}

export function RequirePlatformAuth({ children }: { children: ReactNode }) {
  const { ready, realm, platformUser } = useAuth();
  const loc = useLocation();
  if (!ready) return <FullScreenLoader />;
  if (realm !== 'platform' || !platformUser) return <Navigate to="/platform/login" replace />;
  if (platformUser.mustChangePassword && loc.pathname !== '/change-password') {
    return <Navigate to="/change-password" replace />;
  }
  return <>{children}</>;
}

export function RequireGuard({
  permission,
  feature,
  roles,
  requiresCentral,
  children,
}: {
  permission?: string;
  feature?: string;
  roles?: string[];
  requiresCentral?: boolean;
  children: ReactNode;
}) {
  const { tenantUser, hasPermission, hasFeature } = useAuth();
  if (roles && (!tenantUser || !roles.includes(tenantUser.role))) return <Navigate to="/403" replace />;
  if (permission && !hasPermission(permission)) return <Navigate to="/403" replace />;
  if (feature && !hasFeature(feature)) return <Navigate to="/403" replace />;
  if (requiresCentral && !tenantUser?.hasCentralBranch) return <Navigate to="/403" replace />;
  return <>{children}</>;
}

function FullScreenLoader() {
  return (
    <div style={{ minHeight: '100dvh', display: 'grid', placeItems: 'center' }}>
      <Spinner size="lg" />
    </div>
  );
}
