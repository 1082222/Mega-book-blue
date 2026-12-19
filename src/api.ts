let csrfToken = '';

export function setCsrfToken(token: string | undefined | null): void {
  if (token) csrfToken = token;
}

export function getCsrfToken(): string {
  return csrfToken;
}

interface ApiOptions {
  method?: string;
  body?: unknown;
}

/**
 * JSON fetch helper. Same-origin credentials, CSRF header on mutations,
 * throws Error with the server's {error} message when present.
 */
export async function api<T>(path: string, options: ApiOptions = {}): Promise<T> {
  const method = (options.method || 'GET').toUpperCase();
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (method !== 'GET' && csrfToken) headers['x-csrf-token'] = csrfToken;

  let res: Response;
  try {
    res = await fetch(path, {
      method,
      headers,
      credentials: 'same-origin',
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  } catch {
    throw new Error('Network error. Please check your connection and try again.');
  }

  const text = await res.text();
  let data: Record<string, unknown> = {};
  if (text) {
    try {
      data = JSON.parse(text) as Record<string, unknown>;
    } catch {
      data = {};
    }
  }
  if (typeof data.csrfToken === 'string') setCsrfToken(data.csrfToken);

  if (!res.ok) {
    const message =
      typeof data.error === 'string' && data.error
        ? data.error
        : typeof data.message === 'string' && data.message
          ? data.message
          : `Request failed (${res.status}). Please try again.`;
    throw new Error(message);
  }
  return data as T;
}

export const get = <T>(path: string): Promise<T> => api<T>(path);
export const post = <T>(path: string, body?: unknown): Promise<T> =>
  api<T>(path, { method: 'POST', body: body ?? {} });
export const patch = <T>(path: string, body: unknown): Promise<T> =>
  api<T>(path, { method: 'PATCH', body });
export const put = <T>(path: string, body: unknown): Promise<T> =>
  api<T>(path, { method: 'PUT', body });
export const del = <T>(path: string): Promise<T> => api<T>(path, { method: 'DELETE' });

export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : 'Something went wrong. Please try again.';
}
