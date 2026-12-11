import type { ValidationIssue } from "@/shared/errors";

/** Outcome of a call to our own API from a client component. */
export type ApiResult<T> =
  | { ok: true; data: T }
  | { ok: false; status: number; code: string; message: string; issues: readonly ValidationIssue[] };

/**
 * Calls a same-origin Route Handler and normalises the uniform error body
 * (`{ error: { code, message, issues? } }`), so forms only show messages.
 * A network failure becomes status 0 with a message the cashier understands.
 */
export async function callApi<T>(path: string, init: { method: string; json?: unknown; form?: FormData }): Promise<ApiResult<T>> {
  let res: Response;
  try {
    res = await fetch(path, {
      method: init.method,
      headers: init.json === undefined ? undefined : { "content-type": "application/json" },
      body: init.form ?? (init.json === undefined ? undefined : JSON.stringify(init.json)),
    });
  } catch {
    return { ok: false, status: 0, code: "NETWORK", message: "No hay conexión con el servidor. Revisa tu red e intenta de nuevo.", issues: [] };
  }
  const body = (await res.json().catch(() => ({}))) as { error?: { code: string; message: string; issues?: ValidationIssue[] } } & T;
  if (res.ok) return { ok: true, data: body };
  return {
    ok: false,
    status: res.status,
    code: body.error?.code ?? "UNKNOWN",
    message: body.error?.message ?? "Ocurrió un error inesperado. Intenta de nuevo.",
    issues: body.error?.issues ?? [],
  };
}
