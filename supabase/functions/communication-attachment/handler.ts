/**
 * DAS-REV-38 §20, §22, §25 — logica pura del gateway degli allegati pubblici.
 *
 * `POST { token, attachment_id }` → `{ status: "ok", url }` | `{ status: "unavailable" }`.
 * Il token (64 hex) è l'unico titolo d'accesso: il DB conferma che l'allegato
 * appartiene alla Communication di un link attivo e ancora condivisibile
 * (`resolve_public_communication_attachment`, solo service role), poi si firma
 * per 60 s. Token inesistente, revocato, asset di un'altra Communication o
 * file assente danno lo stesso `unavailable`: nessuna distinzione utile a chi
 * enumera. Nessuna sessione utente letta, nessun log di token o path.
 *
 * Dipendenze iniettate: testabile con vitest senza Deno né Supabase.
 */

export const TOKEN_PATTERN = /^[0-9a-f]{64}$/;
export const ATTACHMENT_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const SIGN_SECONDS = 60;

export type AttachmentGatewayDeps = {
  /** RPC con il service role; `null` = non autorizzato o inesistente. */
  resolvePath: (token: string, attachmentId: string) => Promise<string | null>;
  /** Firma Storage con il service role; `null` = oggetto assente. */
  sign: (path: string, seconds: number) => Promise<string | null>;
};

const CORS = {
  "access-control-allow-headers": "authorization, x-client-info, apikey, content-type",
  "access-control-allow-methods": "POST, OPTIONS",
  "access-control-allow-origin": "*",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    headers: {
      ...CORS,
      "cache-control": "no-store",
      "content-type": "application/json; charset=utf-8",
      "referrer-policy": "no-referrer",
    },
    status,
  });
}

const UNAVAILABLE = { status: "unavailable" } as const;

export function createAttachmentGateway(deps: AttachmentGatewayDeps): (req: Request) => Promise<Response> {
  return async function handle(req: Request): Promise<Response> {
    if (req.method === "OPTIONS") {
      return new Response(null, { headers: CORS, status: 204 });
    }

    if (req.method !== "POST") {
      return json({ status: "method_not_allowed" }, 405);
    }

    let body: { attachment_id?: unknown; token?: unknown };

    try {
      body = (await req.json()) as typeof body;
    } catch {
      return json(UNAVAILABLE);
    }

    const token = typeof body?.token === "string" ? body.token : "";
    const attachmentId = typeof body?.attachment_id === "string" ? body.attachment_id : "";

    if (!TOKEN_PATTERN.test(token) || !ATTACHMENT_ID_PATTERN.test(attachmentId)) {
      return json(UNAVAILABLE);
    }

    try {
      const path = await deps.resolvePath(token, attachmentId);
      if (!path) return json(UNAVAILABLE);

      const url = await deps.sign(path, SIGN_SECONDS);
      return url ? json({ status: "ok", url }) : json(UNAVAILABLE);
    } catch {
      // Guasto transitorio: il client lo distingue dall'indisponibilità (§22).
      return json({ status: "error" }, 503);
    }
  };
}
