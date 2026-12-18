/**
 * Accesso ai dati delle Comunicazioni (DAS-REV-36 §11, §21).
 *
 * Solo RPC di proiezione: le tabelle non sono leggibili direttamente (la
 * migrazione 20261204090000 chiude la SELECT). Ogni guard è sul server; qui
 * si mappa e si classifica l'errore, così la UI distingue indisponibile,
 * permesso negato e rete (§24).
 */
import { supabase } from "../../lib/supabase";
import { classifyDashboardError } from "../dashboard/state/error-classification";
import type {
  CommunicationAttachment,
  CommunicationCursor,
  CommunicationFilter,
  CommunicationReadAck,
  CommunicationsPage,
  CommunicationSociety,
  MyCommunicationDetail,
  MyCommunicationRow,
  SocietyCommunicationDetail,
  SocietyCommunicationRow,
} from "./communications-types";

export const COMMUNICATIONS_PAGE_SIZE = 20;

/** §21: URL firmato a vita breve, chiesto al tap e mai in prefetch. */
export const ATTACHMENT_URL_TTL_SECONDS = 60;
export const COMMUNICATION_ATTACHMENTS_BUCKET = "communication-attachments";

export type CommunicationsErrorCode = "UNAVAILABLE" | "FORBIDDEN" | "NETWORK" | "UNKNOWN";

export class CommunicationsError extends Error {
  code: CommunicationsErrorCode;

  constructor(code: CommunicationsErrorCode, message?: string) {
    super(message ?? code);
    this.code = code;
    this.name = "CommunicationsError";
  }

  /** §9, §24: indisponibile o negato. Non si ritenta e non si rivela nulla. */
  get isAccessDenied(): boolean {
    return this.code === "UNAVAILABLE" || this.code === "FORBIDDEN";
  }
}

export function toCommunicationsError(error: unknown): CommunicationsError {
  if (error instanceof CommunicationsError) {
    return error;
  }

  const message =
    typeof error === "object" && error !== null && "message" in error
      ? String((error as { message: unknown }).message)
      : String(error ?? "");

  if (message.includes("COMMUNICATION_UNAVAILABLE")) {
    return new CommunicationsError("UNAVAILABLE", message);
  }

  if (message.includes("COMMUNICATIONS_FORBIDDEN")) {
    return new CommunicationsError("FORBIDDEN", message);
  }

  const category = classifyDashboardError(error);

  return new CommunicationsError(
    category === "network" || category === "timeout" || category === "offline" ? "NETWORK" : "UNKNOWN",
    message,
  );
}

export function isAccessDeniedError(error: unknown): boolean {
  return error instanceof CommunicationsError && error.isAccessDenied;
}

async function callRpc<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);

  if (error) {
    throw toCommunicationsError(error);
  }

  return data as T;
}

type RawSociety = { id: string; is_verified: boolean; logo_url: string | null; name: string };
type RawAttachment = {
  attachment_id: string;
  file_name: string;
  is_available: boolean;
  mime_type: string;
  size_bytes: number | string;
  storage_path: string;
};

function mapSociety(raw: RawSociety): CommunicationSociety {
  return {
    id: raw.id,
    isVerified: raw.is_verified === true,
    logoUrl: raw.logo_url ?? null,
    name: raw.name,
  };
}

export function mapAttachment(raw: RawAttachment): CommunicationAttachment {
  const size = Number(raw.size_bytes);

  return {
    attachmentId: raw.attachment_id,
    fileName: raw.file_name,
    isAvailable: raw.is_available === true,
    mimeType: raw.mime_type,
    sizeBytes: Number.isFinite(size) && size >= 0 ? size : 0,
    storagePath: raw.storage_path,
  };
}

type RawMyRow = {
  communication_id: string;
  has_attachments: boolean;
  preview: string;
  published_at: string;
  read_at: string | null;
  society_id: string;
  society_is_verified: boolean;
  society_logo_url: string | null;
  society_name: string;
  title: string;
};

export function mapMyCommunicationRow(raw: RawMyRow): MyCommunicationRow {
  return {
    communicationId: raw.communication_id,
    hasAttachments: raw.has_attachments === true,
    preview: raw.preview ?? "",
    publishedAt: raw.published_at,
    readAt: raw.read_at ?? null,
    society: {
      id: raw.society_id,
      isVerified: raw.society_is_verified === true,
      logoUrl: raw.society_logo_url ?? null,
      name: raw.society_name,
    },
    title: raw.title,
  };
}

type RawPage<T> = { has_more?: boolean; items?: T[] } | null;

/** listMyCommunications (§11, §15, §22). */
export async function fetchMyCommunicationsPage(input: {
  cursor: CommunicationCursor | null;
  filter: CommunicationFilter;
  query: string;
}): Promise<CommunicationsPage<MyCommunicationRow>> {
  const raw = await callRpc<RawPage<RawMyRow>>("fetch_communications", {
    p_before_id: input.cursor?.beforeId ?? null,
    p_before_published_at: input.cursor?.beforePublishedAt ?? null,
    p_limit: COMMUNICATIONS_PAGE_SIZE,
    p_query: input.query.trim() || null,
    p_unread_only: input.filter === "unread",
  });

  return {
    hasMore: raw?.has_more === true,
    items: (raw?.items ?? []).map(mapMyCommunicationRow),
  };
}

type RawMyDetail = {
  attachments: RawAttachment[] | null;
  body: string;
  communication_id: string;
  published_at: string;
  read_at: string | null;
  shareable: boolean;
  society: RawSociety;
  title: string;
};

/** getMyCommunication (§11, §16). Un GET: non segna mai letto (§17). */
export async function fetchMyCommunication(communicationId: string): Promise<MyCommunicationDetail> {
  const raw = await callRpc<RawMyDetail | null>("fetch_communication_detail", {
    p_communication_id: communicationId,
  });

  if (!raw) {
    throw new CommunicationsError("UNAVAILABLE");
  }

  return {
    attachments: (raw.attachments ?? []).map(mapAttachment),
    body: raw.body,
    communicationId: raw.communication_id,
    publishedAt: raw.published_at,
    readAt: raw.read_at ?? null,
    shareable: raw.shareable === true,
    society: mapSociety(raw.society),
    title: raw.title,
  };
}

/** markMyCommunicationRead (§17): actor e timestamp sono del server. */
export async function markMyCommunicationRead(communicationId: string): Promise<CommunicationReadAck> {
  const raw = await callRpc<{ communication_id: string; first_read: boolean; read_at: string | null } | null>(
    "mark_communication_read",
    { p_communication_id: communicationId },
  );

  return {
    communicationId: raw?.communication_id ?? communicationId,
    firstRead: raw?.first_read === true,
    readAt: raw?.read_at ?? null,
  };
}

type RawSocietyRow = {
  audience_label: string;
  communication_id: string;
  published_at: string;
  recipient_count: number | string;
  title: string;
};

/** listSocietyCommunications (§19). */
export async function fetchSocietyCommunicationsPage(input: {
  clubId: string;
  cursor: CommunicationCursor | null;
  query: string;
}): Promise<CommunicationsPage<SocietyCommunicationRow>> {
  const raw = await callRpc<RawPage<RawSocietyRow>>("fetch_society_communications", {
    p_before_id: input.cursor?.beforeId ?? null,
    p_before_published_at: input.cursor?.beforePublishedAt ?? null,
    p_club_id: input.clubId,
    p_limit: COMMUNICATIONS_PAGE_SIZE,
    p_query: input.query.trim() || null,
  });

  return {
    hasMore: raw?.has_more === true,
    items: (raw?.items ?? []).map((row) => ({
      audienceLabel: row.audience_label,
      communicationId: row.communication_id,
      publishedAt: row.published_at,
      recipientCount: Number(row.recipient_count) || 0,
      title: row.title,
    })),
  };
}

type RawSocietyDetail = RawMyDetail & {
  audience_label: string;
  read_count: number | string | null;
  recipient_count: number | string;
};

/** getSocietyCommunication (§20). Non scrive read_at, anche se l'actor è destinatario. */
export async function fetchSocietyCommunication(input: {
  clubId: string;
  communicationId: string;
}): Promise<SocietyCommunicationDetail> {
  const raw = await callRpc<RawSocietyDetail | null>("fetch_society_communication_detail", {
    p_club_id: input.clubId,
    p_communication_id: input.communicationId,
  });

  if (!raw) {
    throw new CommunicationsError("UNAVAILABLE");
  }

  return {
    attachments: (raw.attachments ?? []).map(mapAttachment),
    audienceLabel: raw.audience_label,
    body: raw.body,
    communicationId: raw.communication_id,
    publishedAt: raw.published_at,
    readCount: raw.read_count === null || raw.read_count === undefined ? null : Number(raw.read_count),
    recipientCount: Number(raw.recipient_count) || 0,
    shareable: raw.shareable === true,
    society: mapSociety(raw.society),
    title: raw.title,
  };
}

/**
 * getCommunicationAttachmentAccess (§21). La policy di Storage risolve la
 * parent dal path e autorizza nella proiezione corretta: il path da solo non
 * apre nulla. Un errore qui è locale alla riga del file.
 */
export async function createAttachmentUrl(storagePath: string): Promise<string> {
  const { data, error } = await supabase.storage
    .from(COMMUNICATION_ATTACHMENTS_BUCKET)
    .createSignedUrl(storagePath, ATTACHMENT_URL_TTL_SECONDS);

  if (error) {
    /* Oggetto mancante o negato = indisponibile; rete = temporaneo, si può ritentare. */
    const transient = toCommunicationsError(error);
    throw transient.code === "NETWORK" ? transient : new CommunicationsError("UNAVAILABLE", error.message);
  }

  if (!data?.signedUrl) {
    throw new CommunicationsError("UNAVAILABLE");
  }

  return data.signedUrl;
}
