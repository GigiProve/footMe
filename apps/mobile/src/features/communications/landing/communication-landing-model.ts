/**
 * Modello della pagina pubblica di una Comunicazione (DAS-REV-38 §20, §21,
 * §25; screen 11).
 *
 * Puro e senza dipendenze di runtime: lo usa l'handler HTTP su qualunque host
 * web. Riusa dalla landing eventi (DAS-REV-29) le regole già decise per i link
 * di discovery (`discoverTarget`, `safeHttpUrl`, piattaforma): un solo modo di
 * portare l'utente all'app o allo store, nessun onboarding speciale (§21).
 *
 * Il payload è quello di `fetch_public_communication`: solo contenuto. Il
 * parser non legge altri campi, quindi anche un payload più ricco non
 * finirebbe nell'HTML (§21, QA-081).
 */
import { attachmentMeta } from "../communications-presentation";
import {
  discoverTarget,
  safeHttpUrl,
  type CtaTarget,
  type LandingLinksContext,
} from "../../dashboard/events/landing/landing-model";

/** Token opaco del server: 64 esadecimali minuscoli (§20, §25). */
export const COMMUNICATION_TOKEN_PATTERN = /^[0-9a-f]{64}$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const COMMUNICATION_LANDING_COPY = {
  brand: "PROLINK",
  attachments: "Allegati",
  attachmentUnavailable: "Allegato non disponibile",
  pitchTitle: "Il calcio che fa rete",
  pitchBody: "La piattaforma che connette società, calciatori e professionisti del calcio.",
  discover: "Scopri il mondo PROLINK",
  haveAccount: "Hai già un account?",
  login: "Accedi",
  unavailable: "Questa comunicazione non è disponibile.",
  loadError: "Non è stato possibile caricare la comunicazione.",
  retry: "Riprova",
  verified: "Società verificata",
  society: "Società",
} as const;

export type PublicCommunicationAttachment = {
  attachmentId: string;
  fileName: string;
  isAvailable: boolean;
  meta: string;
};

export type PublicCommunication = {
  attachments: PublicCommunicationAttachment[];
  body: string;
  publishedAt: string;
  society: { isVerified: boolean; logoUrl: string | null; name: string };
  title: string;
};

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

/** `null` = non disponibile: payload assente, `unavailable` o incompleto (§21). */
export function parsePublicCommunication(json: unknown): PublicCommunication | null {
  if (!json || typeof json !== "object") return null;
  const root = json as { communication?: unknown; status?: unknown };

  if (root.status !== "ok" || !root.communication || typeof root.communication !== "object") {
    return null;
  }

  const raw = root.communication as Record<string, unknown>;
  const society = (raw.society ?? {}) as Record<string, unknown>;
  const title = text(raw.title);
  const body = text(raw.body);
  const publishedAt = text(raw.published_at);
  const societyName = text(society.name);

  if (!title || !body || !publishedAt || !societyName) return null;

  const attachments = Array.isArray(raw.attachments) ? raw.attachments : [];

  return {
    attachments: attachments.flatMap((item) => {
      const a = (item ?? {}) as Record<string, unknown>;
      const id = text(a.attachment_id);
      const fileName = text(a.file_name);

      if (!id || !UUID_PATTERN.test(id) || !fileName) return [];

      const size = Number(a.size_bytes);
      const mime = text(a.mime_type) ?? "";

      return [{
        attachmentId: id,
        fileName,
        isAvailable: a.is_available === true,
        // Peso non valido: solo il tipo (formatFileSize restituisce "").
        meta: attachmentMeta(mime, fileName, size),
      }];
    }),
    body,
    publishedAt,
    society: {
      isVerified: society.is_verified === true,
      logoUrl: safeHttpUrl(society.logo_url),
      name: societyName,
    },
    title,
  };
}

const ROME = "Europe/Rome";
const MONTHS = ["gen", "feb", "mar", "apr", "mag", "giu", "lug", "ago", "set", "ott", "nov", "dic"];

function romeParts(date: Date): { day: string; hm: string; month: number; year: number; dayOfMonth: number } {
  const parts = new Intl.DateTimeFormat("it-IT", {
    day: "2-digit",
    hour: "2-digit",
    hour12: false,
    minute: "2-digit",
    month: "2-digit",
    timeZone: ROME,
    year: "numeric",
  }).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  const hour = get("hour") === "24" ? "00" : get("hour");

  return {
    day: `${get("year")}-${get("month")}-${get("day")}`,
    dayOfMonth: Number(get("day")),
    hm: `${hour}:${get("minute")}`,
    month: Number(get("month")) - 1,
    year: Number(get("year")),
  };
}

/**
 * «Inviata oggi alle 15:00» nel fuso della Società (§21): la pagina si genera
 * su un server in UTC, quindi il giorno e l'ora non vengono dal runtime.
 * Il testo relativo vale solo nel giorno pertinente (QA-009).
 */
export function publicSentLabel(iso: string, now: Date = new Date()): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";

  const sent = romeParts(date);
  const today = romeParts(now);
  const yesterday = romeParts(new Date(now.getTime() - 24 * 60 * 60 * 1000));

  if (sent.day === today.day) return `Inviata oggi alle ${sent.hm}`;
  if (sent.day === yesterday.day) return `Inviata ieri alle ${sent.hm}`;

  const base = `${sent.dayOfMonth} ${MONTHS[sent.month]}`;
  return `Inviata il ${sent.year === today.year ? base : `${base} ${sent.year}`}`;
}

export type CommunicationLandingLinks = LandingLinksContext & {
  /** Login reale configurato (web o universal link). Senza, l'app via schema. */
  loginUrl?: string | null;
  appScheme: string;
};

/** «Scopri il mondo PROLINK»: stessa destinazione della landing eventi (§21). */
export function discoverCta(ctx: CommunicationLandingLinks): CtaTarget {
  return discoverTarget(ctx);
}

/** «Accedi»: il login esistente; mai una registrazione obbligatoria (§21). */
export function loginHref(ctx: CommunicationLandingLinks): string {
  const configured = safeHttpUrl(ctx.loginUrl);
  if (configured) return configured;
  const scheme = /^[a-z][a-z0-9+.-]*$/.test(ctx.appScheme) ? ctx.appScheme : "footme";
  return `${scheme}://sign-in`;
}

/** Percorso dell'allegato sulla stessa origine: il token non esce verso terzi. */
export function attachmentHref(token: string, attachmentId: string): string {
  return `/c/${token}/attachments/${attachmentId}`;
}

export function isAttachmentId(value: string): boolean {
  return UUID_PATTERN.test(value);
}
