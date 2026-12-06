export class ApiError extends Error {
  status: number;
  code: string;
  details?: Record<string, unknown>;
  retryAfterSeconds?: number;

  constructor(status: number, code: string, message: string, details?: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
    if (details && typeof details.retryAfterSeconds === 'number') {
      this.retryAfterSeconds = details.retryAfterSeconds;
    }
  }
}

const REFRESH_KEY = 'pos.refreshToken';
const REALM_KEY = 'pos.realm';
const OFFLINE_QUEUE_KEY = 'pos.offlineOrders';

let accessToken: string | null = null;
let refreshPromise: Promise<string | null> | null = null;
let onSubscriptionInactive: (() => void) | null = null;
let onUnauthorizedLogout: (() => void) | null = null;

export function setAuthHooks(hooks: {
  onSubscriptionInactive: () => void;
  onUnauthorizedLogout: () => void;
}) {
  onSubscriptionInactive = hooks.onSubscriptionInactive;
  onUnauthorizedLogout = hooks.onUnauthorizedLogout;
}

export function setSessionTokens(access: string | null, refresh?: string | null, realm?: 'tenant' | 'platform' | null) {
  accessToken = access;
  if (refresh !== undefined) {
    if (refresh) localStorage.setItem(REFRESH_KEY, refresh);
    else localStorage.removeItem(REFRESH_KEY);
  }
  if (realm !== undefined) {
    if (realm) localStorage.setItem(REALM_KEY, realm);
    else localStorage.removeItem(REALM_KEY);
  }
}

export function getStoredRefreshToken(): string | null {
  return localStorage.getItem(REFRESH_KEY);
}

export function getStoredRealm(): 'tenant' | 'platform' | null {
  const r = localStorage.getItem(REALM_KEY);
  return r === 'tenant' || r === 'platform' ? r : null;
}

export async function refreshAccessToken(): Promise<string | null> {
  if (refreshPromise) return refreshPromise;
  const rt = getStoredRefreshToken();
  if (!rt) return null;

  refreshPromise = (async () => {
    try {
      const res = await fetch('/api/auth/refresh', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken: rt }),
      });
      if (!res.ok) {
        setSessionTokens(null, null, null);
        onUnauthorizedLogout?.();
        return null;
      }
      const data = (await res.json()) as { accessToken: string; refreshToken: string };
      setSessionTokens(data.accessToken, data.refreshToken);
      return data.accessToken;
    } catch {
      return null;
    } finally {
      refreshPromise = null;
    }
  })();

  return refreshPromise;
}

async function parseError(res: Response): Promise<ApiError> {
  try {
    const body = (await res.json()) as { code?: string; message?: string; details?: Record<string, unknown> };
    return new ApiError(res.status, body.code ?? 'error', body.message ?? res.statusText, body.details);
  } catch {
    return new ApiError(res.status, 'error', res.statusText || 'Request failed');
  }
}

export async function apiFetch<T>(path: string, init: RequestInit = {}, skipAuthRefresh = false): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (accessToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${accessToken}`);
  }

  let res = await fetch(`/api${path}`, { ...init, headers });

  if (res.status === 401 && !skipAuthRefresh && getStoredRefreshToken()) {
    const newTok = await refreshAccessToken();
    if (newTok) {
      headers.set('Authorization', `Bearer ${newTok}`);
      res = await fetch(`/api${path}`, { ...init, headers });
    }
  }

  if (res.status === 402) {
    onSubscriptionInactive?.();
    throw await parseError(res);
  }

  if (!res.ok) {
    throw await parseError(res);
  }

  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export const api = {
  get: <T>(path: string) => apiFetch<T>(path),
  post: <T>(path: string, body?: unknown, skipRefresh = false) =>
    apiFetch<T>(path, { method: 'POST', body: body === undefined ? undefined : JSON.stringify(body) }, skipRefresh),
  put: <T>(path: string, body?: unknown) =>
    apiFetch<T>(path, { method: 'PUT', body: body === undefined ? undefined : JSON.stringify(body) }),
  patch: <T>(path: string, body?: unknown) =>
    apiFetch<T>(path, { method: 'PATCH', body: body === undefined ? undefined : JSON.stringify(body) }),
  del: <T>(path: string) => apiFetch<T>(path, { method: 'DELETE' }),
};

/* ───────── Offline POS Order Queue (auto-synced when back online) ───────── */

export interface QueuedOfflineOrder {
  localId: string;
  createdAt: string;
  payload: unknown;
  summary: { total: number; itemsCount: number };
}

export function getOfflineQueue(): QueuedOfflineOrder[] {
  try {
    return JSON.parse(localStorage.getItem(OFFLINE_QUEUE_KEY) || '[]') as QueuedOfflineOrder[];
  } catch {
    return [];
  }
}

export function pushOfflineOrder(order: QueuedOfflineOrder): QueuedOfflineOrder[] {
  const next = [...getOfflineQueue(), order];
  localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(next));
  return next;
}

export async function flushOfflineQueue(): Promise<{ synced: number; remaining: number }> {
  const queue = getOfflineQueue();
  if (queue.length === 0 || !navigator.onLine) return { synced: 0, remaining: queue.length };

  const failed: QueuedOfflineOrder[] = [];
  let synced = 0;
  for (const item of queue) {
    try {
      await api.post('/orders', item.payload);
      synced++;
    } catch {
      failed.push(item);
    }
  }
  localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(failed));
  return { synced, remaining: failed.length };
}
