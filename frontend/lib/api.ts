/** Talks to the Django API through the /api proxy (see next.config.ts). */

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    /** Field name → message, for forms. */
    readonly fields: Record<string, string> = {},
  ) {
    super(message);
  }
}

function csrfToken(): string {
  return document.cookie.match(/(?:^|;\s*)csrftoken=([^;]+)/)?.[1] ?? "";
}

function firstText(value: unknown): string {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return firstText(value[0]);
  if (value && typeof value === "object") return firstText(Object.values(value)[0]);
  return "";
}

export async function toError(res: Response): Promise<ApiError> {
  const body: unknown = await res.json().catch(() => null);
  const fields: Record<string, string> = {};
  if (body && typeof body === "object" && !Array.isArray(body)) {
    for (const [key, value] of Object.entries(body)) {
      if (key !== "detail" && key !== "non_field_errors") fields[key] = firstText(value);
    }
  }
  const message =
    firstText((body as { detail?: unknown } | null)?.detail) ||
    firstText(body) ||
    // Next answers 500 itself when it can't reach Django.
    (res.status >= 500
      ? "The server isn't responding. Check that the Django backend is running."
      : "That didn't work. Try again.");
  return new ApiError(message, res.status, fields);
}

export async function send(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  if (init.method && init.method !== "GET") headers.set("X-CSRFToken", csrfToken());
  if (typeof init.body === "string") headers.set("Content-Type", "application/json");
  let res: Response;
  try {
    res = await fetch(`/api/${path}`, { ...init, headers, credentials: "same-origin" });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new ApiError("Couldn't reach the server. Check your connection.", 0);
  }
  if (!res.ok) throw await toError(res);
  return res;
}

async function json<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await send(path, init);
  return res.status === 204 ? (undefined as T) : ((await res.json()) as T);
}

export const api = {
  get: <T>(path: string) => json<T>(path),
  post: <T>(path: string, body: unknown = {}) =>
    json<T>(path, {
      method: "POST",
      body: body instanceof FormData ? body : JSON.stringify(body),
    }),
  patch: <T>(path: string, body: unknown) =>
    json<T>(path, { method: "PATCH", body: JSON.stringify(body) }),
  delete: (path: string) => json<void>(path, { method: "DELETE" }),
};

export function query(params: Record<string, string | number | null | undefined>): string {
  const out = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== "") out.set(key, String(value));
  }
  const text = out.toString();
  return text ? `?${text}` : "";
}
