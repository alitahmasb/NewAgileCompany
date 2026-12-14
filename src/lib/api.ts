import { formatApiErrorPayload } from './apiErrors.ts';

const dotnetApiBaseUrl =
  import.meta.env.VITE_DOTNET_API_URL ||
  (import.meta.env.DEV ? 'http://localhost:5000' : window.location.origin);

let csrfToken: string | null = null;

export class ApiRequestError extends Error {
  constructor(
    message: string,
    public readonly status: number
  ) {
    super(message);
    this.name = 'ApiRequestError';
  }
}

function apiUrl(path: string): string {
  return new URL(path, dotnetApiBaseUrl).toString();
}

async function readPayload(response: Response): Promise<unknown> {
  if (response.status === 204) return undefined;
  const body = await response.text();
  if (!body) return undefined;
  try {
    return JSON.parse(body) as unknown;
  } catch {
    if (!response.ok) return undefined;
    throw new ApiRequestError(
      `The API returned an invalid response (HTTP ${response.status}).`,
      response.status
    );
  }
}

async function getCsrfToken(): Promise<string> {
  if (csrfToken) return csrfToken;

  const response = await fetch(apiUrl('/api/auth/csrf'), {
    credentials: 'include',
    headers: { Accept: 'application/json' },
  });
  const payload = await readPayload(response);
  const requestToken =
    typeof payload === 'object' && payload !== null && 'requestToken' in payload
      ? payload.requestToken
      : undefined;
  if (!response.ok || typeof requestToken !== 'string') {
    throw new ApiRequestError('Unable to initialize secure API session.', response.status);
  }
  csrfToken = requestToken;
  return requestToken;
}

/**
 * Sends requests to the authoritative .NET API using its HttpOnly cookie session.
 */
export async function apiRequest<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const method = (options.method || 'GET').toUpperCase();
  const headers = new Headers(options.headers || {});
  headers.set('Accept', 'application/json');
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) {
    headers.set('RequestVerificationToken', await getCsrfToken());
  }

  const response = await fetch(apiUrl(path), {
    ...options,
    method,
    credentials: 'include',
    headers,
  });
  const payload = await readPayload(response);
  if (!response.ok) {
    if (response.status === 401)
      csrfToken = null;
    throw new ApiRequestError(formatApiErrorPayload(payload, response.status), response.status);
  }

  const endpointPath = new URL(path, dotnetApiBaseUrl).pathname;
  if (endpointPath === '/api/auth/local/login' || endpointPath === '/api/auth/windows/login') {
    csrfToken = null;
    await getCsrfToken();
  } else if (endpointPath === '/api/auth/logout') {
    csrfToken = null;
  }

  return payload as T;
}

/**
 * Isolated Google/Firebase preview client. The .NET application does not use it
 * for authentication or API authorization.
 */
export async function previewApiRequest<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const { auth } = await import('./firebase.ts');
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Authentication required. Please sign in with Google.');
  }

  const token = await user.getIdToken();
  const headers = new Headers(options.headers || {});
  headers.set('Authorization', `Bearer ${token}`);
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const response = await fetch(path, {
    ...options,
    headers,
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload?.error || `Request failed with status ${response.status}`);
  }

  return payload as T;
}
