/**
 * Handler HTTP della pagina pubblica di una Comunicazione (DAS-REV-38 §20–§22,
 * §25; screen 11).
 *
 *   GET /c/<token>                         → pagina (200) | non disponibile (404)
 *   GET /c/<token>/attachments/<uuid>      → 302 verso una signed URL breve
 *
 * Solo Fetch API standard, come la landing eventi (DAS-REV-29): il progetto non
 * ha ancora un host web, quindi l'handler è pronto da montare sull'origine
 * configurata (`EXPO_PUBLIC_CONTENT_WEB_ORIGIN`). Il deploy resta un gate di
 * rilascio dichiarato.
 *
 * Si chiama solo con la chiave anon: la visibilità la decide il DB
 * (`fetch_public_communication`); gli allegati passano dalla Edge Function
 * `communication-attachment`, che verifica token + appartenenza e firma col
 * service role (il bucket non ha policy anon, §25). Nessun service role qui.
 * Nessuna sessione utente viene letta o inoltrata: anche con un cookie
 * PROLINK la pagina resta la proiezione pubblica e non scrive letture (§8,
 * QA-018). Nessun dato utente, token o URL va a strumenti terzi.
 *
 * Cache (§25): `no-store` su pagina, errori e redirect. Una revoca vale alla
 * richiesta successiva; l'unico limite è la signed URL già emessa (60 s).
 */
import { detectPlatform } from "../../dashboard/events/landing/landing-model";
import {
  COMMUNICATION_TOKEN_PATTERN,
  discoverCta,
  isAttachmentId,
  loginHref,
  parsePublicCommunication,
  type CommunicationLandingLinks,
} from "./communication-landing-model";
import {
  renderCommunicationLanding,
  renderCommunicationLoadError,
  renderCommunicationUnavailable,
} from "./communication-landing-render";

export type CommunicationLandingConfig = {
  androidStoreUrl?: string;
  anonKey: string;
  appScheme: string;
  discoverUrl?: string;
  iosStoreUrl?: string;
  loginUrl?: string;
  supabaseUrl: string;
  webOrigin: string;
};

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

export type CommunicationLandingDeps = {
  fetch?: FetchLike;
  now?: () => number;
  timeoutMs?: number;
};

const ATTACHMENT_FUNCTION = "communication-attachment";
const PAGE = /^\/c\/([^/]+)\/?$/;
const ATTACHMENT = /^\/c\/([^/]+)\/attachments\/([^/]+)\/?$/;

class LoadError extends Error {}

const CSP = [
  "default-src 'none'",
  "img-src https: data:",
  "style-src 'unsafe-inline'",
  "script-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join("; ");

const COMMON_HEADERS = {
  "Cache-Control": "no-store",
  "Content-Security-Policy": CSP,
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, nofollow",
};

export function createCommunicationLandingHandler(
  config: CommunicationLandingConfig,
  deps: CommunicationLandingDeps = {},
): (req: Request) => Promise<Response> {
  const supabaseUrl = config.supabaseUrl.replace(/\/+$/, "");
  const doFetch: FetchLike = deps.fetch ?? ((url, init) => fetch(url, init));
  const now = deps.now ?? (() => Date.now());
  const timeoutMs = deps.timeoutMs ?? 8000;

  async function post(url: string, body: unknown): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      return await doFetch(url, {
        body: JSON.stringify(body),
        headers: {
          Authorization: `Bearer ${config.anonKey}`,
          "Content-Type": "application/json",
          apikey: config.anonKey,
        },
        method: "POST",
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }
  }

  async function rpc(fn: string, args: Record<string, unknown>): Promise<unknown> {
    let res: Response;

    try {
      res = await post(`${supabaseUrl}/rest/v1/rpc/${fn}`, args);
    } catch {
      throw new LoadError("network");
    }

    if (!res.ok) {
      throw new LoadError(`status ${res.status}`);
    }

    try {
      return await res.json();
    } catch {
      throw new LoadError("body");
    }
  }

  /** Signed URL dal gateway; `null` = non disponibile, eccezione = guasto (§22). */
  async function attachmentUrl(token: string, attachmentId: string): Promise<string | null> {
    let res: Response;

    try {
      res = await post(`${supabaseUrl}/functions/v1/${ATTACHMENT_FUNCTION}`, { attachment_id: attachmentId, token });
    } catch {
      throw new LoadError("network");
    }

    const json = (await res.json().catch(() => null)) as { status?: unknown; url?: unknown } | null;

    if (json?.status === "ok" && typeof json.url === "string" && /^https:\/\//.test(json.url)) {
      return json.url;
    }

    if (!res.ok || json?.status === "error") {
      throw new LoadError(`status ${res.status}`);
    }

    return null;
  }

  function respond(body: string | null, status: number, method: string, extra: Record<string, string> = {}): Response {
    return new Response(method === "HEAD" ? null : body, {
      headers: { ...COMMON_HEADERS, "Content-Type": "text/html; charset=utf-8", ...extra },
      status,
    });
  }

  return async function handle(req: Request): Promise<Response> {
    const method = req.method.toUpperCase();

    if (method !== "GET" && method !== "HEAD") {
      return new Response("Method Not Allowed", {
        headers: { ...COMMON_HEADERS, Allow: "GET, HEAD", "Content-Type": "text/plain; charset=utf-8" },
        status: 405,
      });
    }

    const links: CommunicationLandingLinks = {
      androidStoreUrl: config.androidStoreUrl,
      appScheme: config.appScheme,
      discoverUrl: config.discoverUrl,
      iosStoreUrl: config.iosStoreUrl,
      loginUrl: config.loginUrl,
      platform: detectPlatform(req.headers.get("user-agent")),
      webOrigin: config.webOrigin,
    };
    const unavailable = () =>
      respond(renderCommunicationUnavailable(discoverCta(links)), 404, method, { Vary: "User-Agent" });

    let pathname: string;

    try {
      pathname = new URL(req.url).pathname;
    } catch {
      return unavailable();
    }

    const attachment = ATTACHMENT.exec(pathname);

    if (attachment) {
      const [, token, attachmentId] = attachment;

      if (!COMMUNICATION_TOKEN_PATTERN.test(token) || !isAttachmentId(attachmentId)) {
        return unavailable();
      }

      try {
        const url = await attachmentUrl(token, attachmentId);
        if (!url) return unavailable();

        return new Response(null, { headers: { ...COMMON_HEADERS, Location: url }, status: 302 });
      } catch {
        return respond(renderCommunicationLoadError(`/c/${token}`), 503, method, { "Retry-After": "30" });
      }
    }

    const token = PAGE.exec(pathname)?.[1];

    if (!token || !COMMUNICATION_TOKEN_PATTERN.test(token)) {
      return unavailable();
    }

    let payload: unknown;

    try {
      payload = await rpc("fetch_public_communication", { p_token: token });
    } catch {
      return respond(renderCommunicationLoadError(`/c/${token}`), 503, method, { "Retry-After": "30" });
    }

    const communication = parsePublicCommunication(payload);

    if (!communication) {
      return unavailable();
    }

    return respond(
      renderCommunicationLanding({
        communication,
        discover: discoverCta(links),
        loginHref: loginHref(links),
        now: new Date(now()),
        token,
      }),
      200,
      method,
      { Vary: "User-Agent" },
    );
  };
}
