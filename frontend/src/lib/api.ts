export class ApiRequestError extends Error {
  code: string;
  status: number;
  fields: Record<string, string>;

  constructor(
    code: string,
    message: string,
    status: number,
    fields: Record<string, string> = {}
  ) {
    super(message);
    this.name = "ApiRequestError";
    this.code = code;
    this.status = status;
    this.fields = fields;
  }
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const headers = new Headers(options.headers || {});
  const method = (options.method || "GET").toUpperCase();
  if (method !== "GET" && method !== "HEAD" && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const res = await fetch(path, {
    ...options,
    credentials: "include",
    headers,
  });

  if (res.status === 204) {
    return undefined as T;
  }

  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }

  if (!res.ok) {
    const errObj = (data || {}) as {
      code?: string;
      message?: string;
      fields?: Record<string, string>;
    };
    throw new ApiRequestError(
      errObj.code || "HTTP_ERROR",
      errObj.message || `Request failed (${res.status})`,
      res.status,
      errObj.fields || {}
    );
  }

  return data as T;
}

export function formatVisitType(vt: string): string {
  switch (vt) {
    case "new_consultation":
      return "New Consultation";
    case "follow_up":
      return "Follow-Up";
    case "routine_review":
      return "Routine Review";
    default:
      return vt;
  }
}

export function formatStatusLabel(st: string): string {
  switch (st) {
    case "scheduled":
      return "Scheduled";
    case "checked_in":
      return "Checked In";
    case "completed":
      return "Completed";
    case "cancelled":
      return "Cancelled";
    case "no_show":
      return "No-Show";
    default:
      return st;
  }
}
