// Fetch wrapper. Product calls respect the "simulate offline" demo switch and
// the browser's real online state; demo-tool and admin calls never do.
import { syncClock } from './clock';

export class ApiErr extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public extra: Record<string, any> = {},
  ) {
    super(message);
  }
  get offline() {
    return this.code === 'OFFLINE';
  }
}

let userId: string | null = null;
let simOffline = false;

type LocalHandler = (method: string, path: string, body: unknown, userId: string | null) => { status: number; body: unknown; now: number };
let local: LocalHandler | null = null;
/** Hosted preview only: route API calls to the in-browser server instead of the network. */
export function setLocalBackend(h: LocalHandler) {
  local = h;
}

export function setApiUser(id: string | null) {
  userId = id;
}
export function setSimOffline(v: boolean) {
  simOffline = v;
}
export function isOffline() {
  return simOffline || (typeof navigator !== 'undefined' && navigator.onLine === false);
}

async function request<T>(method: string, path: string, body?: unknown, opts: { harness?: boolean } = {}): Promise<T> {
  if (!opts.harness && isOffline()) throw new ApiErr(0, 'OFFLINE', "You're offline.");
  if (local) {
    await Promise.resolve();
    const r = local(method, path, body, userId);
    syncClock(r.now);
    if (r.status >= 400) {
      const e = (r.body as { error?: Record<string, any> })?.error ?? {};
      throw new ApiErr(r.status, e.code ?? 'ERROR', e.message ?? 'Something went wrong.', e);
    }
    return r.body as T;
  }
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      headers: { 'content-type': 'application/json', ...(userId ? { 'x-user-id': userId } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiErr(0, 'OFFLINE', "Can't reach SaafStop right now.");
  }
  const now = Number(res.headers.get('x-demo-now'));
  if (now) syncClock(now);
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const e = json?.error ?? {};
    throw new ApiErr(res.status, e.code ?? 'ERROR', e.message ?? 'Something went wrong.', e);
  }
  return json as T;
}

/** Plain-text GET (the events CSV). */
async function text(path: string): Promise<string> {
  if (local) return String(local('GET', path, undefined, userId).body);
  const res = await fetch(path);
  return res.text();
}

export const api = {
  text,
  get: <T>(path: string, opts?: { harness?: boolean }) => request<T>('GET', path, undefined, opts),
  post: <T>(path: string, body?: unknown, opts?: { harness?: boolean }) => request<T>('POST', path, body ?? {}, opts),
  patch: <T>(path: string, body?: unknown) => request<T>('PATCH', path, body ?? {}),
  del: <T>(path: string) => request<T>('DELETE', path),
};
