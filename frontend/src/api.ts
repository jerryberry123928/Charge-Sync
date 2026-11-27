const API_BASE = import.meta.env.VITE_API_URL || 'http://127.0.0.1:8000';

export function getToken(): string | null {
  return localStorage.getItem('chargesync_token');
}

export function setToken(token: string | null) {
  if (token) localStorage.setItem('chargesync_token', token);
  else localStorage.removeItem('chargesync_token');
}

export async function apiRequest<T = any>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const token = getToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> | undefined),
  };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
  });

  if (res.status === 204) {
    return undefined as T;
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    let message = 'Request failed';
    if (typeof data?.detail === 'string') {
      message = data.detail;
    } else if (Array.isArray(data?.detail)) {
      message = data.detail
        .map((d: any) => `${(d.loc || []).slice(-1)[0] || 'field'}: ${d.msg}`)
        .join('; ');
    }
    throw new Error(message);
  }
  return data as T;
}
