const BASE = (import.meta.env.VITE_API_URL as string | undefined) ?? '';

export function wsUrl(query: string) {
  const u = new URL(BASE || location.origin);
  return `${u.protocol === 'https:' ? 'wss:' : 'ws:'}//${u.host}/ws?${query}`;
}

export async function api<T>(path: string, token?: string | null, body?: unknown): Promise<T> {
  const res = await fetch(BASE + path, {
    method: body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `Something went wrong (${res.status})`);
  return data as T;
}
