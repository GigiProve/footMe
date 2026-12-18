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
  AudienceIntent,
  AudiencePreview,
  CommunicationAttachment,
  CommunicationComposeContext,
  CommunicationLimits,
  ComposePeoplePage,
  PublisherSociety,
  SendCommunicationInput,
  SendCommunicationResult,
  SendOutcomeLookup,
  UploadedCommunicationAttachment,
  CommunicationCursor,
  CommunicationFilter,
  CommunicationReadAck,
  CommunicationsPage,
  CommunicationSociety,
  MyCommunicationDetail,
  MyCommunicationRow,
  CommunicationProjection,
  ReadStatusFilter,
  ReadStatusPage,
  SharedCommunicationContent,
  SocietyCommunicationDetail,
  SocietyCommunicationsPage,
} from "./communications-types";

export const COMMUNICATIONS_PAGE_SIZE = 20;

/** §21: URL firmato a vita breve, chiesto al tap e mai in prefetch. */
export const ATTACHMENT_URL_TTL_SECONDS = 60;
export const COMMUNICATION_ATTACHMENTS_BUCKET = "communication-attachments";

/**
 * DAS-REV-37 aggiunge gli esiti controllati del composer: il server ha
 * risposto e non ha scritto nulla, quindi non sono mai un esito incerto
 * (§21). `detail` porta il campo o l'ID che il client conosce già.
 */
export type CommunicationsErrorCode =
  | "UNAVAILABLE"
  | "FORBIDDEN"
  | "NETWORK"
  | "UNKNOWN"
  | "INVALID"
  | "ATTACHMENT"
  | "AUDIENCE_EMPTY"
  | "AUDIENCE_INVALID"
  | "OPERATION_CONFLICT";

export class CommunicationsError extends Error {
  code: CommunicationsErrorCode;
  detail: string | null;

  constructor(code: CommunicationsErrorCode, message?: string, detail: string | null = null) {
    super(message ?? code);
    this.code = code;
    this.detail = detail;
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

  const controlled = /(COMMUNICATION_INVALID|COMMUNICATION_ATTACHMENT_[A-Z_]+|COMMUNICATION_AUDIENCE_EMPTY|COMMUNICATION_AUDIENCE_INVALID|OPERATION_CONTENT_CHANGED)(?::([\w-]+))?/.exec(
    message,
  );

  if (controlled) {
    const [, tag, detail = null] = controlled;
    const code: CommunicationsErrorCode =
      tag === "COMMUNICATION_INVALID"
        ? "INVALID"
        : tag === "COMMUNICATION_AUDIENCE_EMPTY"
          ? "AUDIENCE_EMPTY"
          : tag === "COMMUNICATION_AUDIENCE_INVALID"
            ? "AUDIENCE_INVALID"
            : tag === "OPERATION_CONTENT_CHANGED"
              ? "OPERATION_CONFLICT"
              : "ATTACHMENT";

    return new CommunicationsError(code, message, code === "ATTACHMENT" ? `${tag}:${detail ?? ""}` : detail);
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
}): Promise<SocietyCommunicationsPage> {
  const raw = await callRpc<(RawPage<RawSocietyRow> & { can_send?: boolean }) | null>("fetch_society_communications", {
    p_before_id: input.cursor?.beforeId ?? null,
    p_before_published_at: input.cursor?.beforePublishedAt ?? null,
    p_club_id: input.clubId,
    p_limit: COMMUNICATIONS_PAGE_SIZE,
    p_query: input.query.trim() || null,
  });

  return {
    canSend: raw?.can_send === true,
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

// ── DAS-REV-37: composer e invio immediato ──────────────────────────────────

export const COMPOSE_PEOPLE_PAGE_SIZE = 30;

/** Default prudenti finché il contesto non arriva: gli stessi del server. */
export const DEFAULT_COMMUNICATION_LIMITS: CommunicationLimits = {
  attachmentMax: 10,
  attachmentMaxBytes: 20 * 1024 * 1024,
  attachmentMimeTypes: ["application/pdf", "image/jpeg", "image/png", "image/webp"],
  bodyMax: 5000,
  titleMax: 140,
};

type Raw = Record<string, unknown>;

const str = (value: unknown): string => (typeof value === "string" ? value : "");
const strOrNull = (value: unknown): string | null => (typeof value === "string" && value ? value : null);
const num = (value: unknown): number => {
  const parsed = Number(value);

  return Number.isFinite(parsed) ? parsed : 0;
};
const ids = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];

export function mapLimits(raw: unknown): CommunicationLimits {
  const row = (raw ?? {}) as Raw;
  const mimes = ids(row.attachmentMimeTypes);

  return {
    attachmentMax: num(row.attachmentMax) || DEFAULT_COMMUNICATION_LIMITS.attachmentMax,
    attachmentMaxBytes: num(row.attachmentMaxBytes) || DEFAULT_COMMUNICATION_LIMITS.attachmentMaxBytes,
    attachmentMimeTypes: mimes.length > 0 ? mimes : DEFAULT_COMMUNICATION_LIMITS.attachmentMimeTypes,
    bodyMax: num(row.bodyMax) || DEFAULT_COMMUNICATION_LIMITS.bodyMax,
    titleMax: num(row.titleMax) || DEFAULT_COMMUNICATION_LIMITS.titleMax,
  };
}

export function mapPreview(raw: unknown): AudiencePreview {
  const row = (raw ?? {}) as Raw;

  return {
    extraCount: num(row.extra_count),
    label: strOrNull(row.label),
    recipientCount: num(row.recipient_count),
    teamCount: num(row.team_count),
    token: str(row.token),
    unavailablePersonIds: ids(row.unavailable_person_ids),
    unavailableTeamIds: ids(row.unavailable_team_ids),
  };
}

/** listCommunicationPublisherSocieties (§6). */
export async function fetchCommunicationPublisherSocieties(): Promise<PublisherSociety[]> {
  const rows = await callRpc<Raw[] | null>("fetch_communication_publisher_societies");

  return (rows ?? []).map((row) => ({
    clubId: str(row.club_id),
    clubName: str(row.club_name),
    isVerified: row.is_verified === true,
    logoUrl: strOrNull(row.logo_url),
  }));
}

/** getCommunicationComposerContext + listCommunicationEligibleTeams (§7, §16). */
export async function fetchCommunicationComposeContext(clubId: string): Promise<CommunicationComposeContext> {
  const raw = await callRpc<Raw | null>("fetch_communication_compose_context", { p_club_id: clubId });

  if (!raw) {
    throw new CommunicationsError("FORBIDDEN");
  }

  const teams = Array.isArray(raw.teams) ? (raw.teams as Raw[]) : [];

  return {
    canWholeSociety: raw.can_whole_society === true,
    limits: mapLimits(raw.limits),
    society: mapSociety(raw.society as RawSociety),
    teams: teams.map((team) => ({
      peopleCount: num(team.people_count),
      teamId: str(team.team_id),
      teamName: str(team.team_name),
    })),
  };
}

/** searchCommunicationEligiblePeople (§15). Le squadre selezionate servono solo a «Già inclusa». */
export async function searchCommunicationPeople(input: {
  clubId: string;
  cursor: string | null;
  query: string;
  teamIds: readonly string[];
}): Promise<ComposePeoplePage> {
  const raw = await callRpc<Raw | null>("search_communication_people", {
    p_club_id: input.clubId,
    p_cursor: input.cursor,
    p_limit: COMPOSE_PEOPLE_PAGE_SIZE,
    p_query: input.query.trim() || null,
    p_team_ids: [...input.teamIds],
  });
  const items = Array.isArray(raw?.items) ? (raw.items as Raw[]) : [];

  return {
    items: items.map((row) => ({
      avatarUrl: strOrNull(row.avatar_url),
      coveredByTeamName: strOrNull(row.covered_by_team_name),
      fullName: str(row.full_name),
      profileId: str(row.profile_id),
      roleLabel: strOrNull(row.role_label),
      teamLabel: strOrNull(row.team_label),
    })),
    nextCursor: strOrNull(raw?.next_cursor),
  };
}

/** resolveCommunicationAudiencePreview (§15). Non scrive nulla. */
export async function resolveCommunicationAudience(clubId: string, intent: AudienceIntent): Promise<AudiencePreview> {
  const raw = await callRpc<Raw | null>("resolve_communication_audience_preview", {
    p_club_id: clubId,
    p_mode: intent.mode,
    p_person_ids: intent.mode === "society" ? [] : intent.personIds,
    p_team_ids: intent.mode === "society" ? [] : intent.teamIds,
  });

  return mapPreview(raw);
}

/**
 * sendCommunication (§20). Un errore di rete o sconosciuto qui NON dice che
 * l'invio è fallito (§21): il chiamante recupera l'esito con la stessa
 * chiave prima di qualsiasi altro tentativo.
 */
export async function sendCommunication(input: SendCommunicationInput): Promise<SendCommunicationResult> {
  const raw = await callRpc<Raw | null>("send_communication", {
    p_attachment_ids: input.attachmentIds,
    p_audience_token: input.audienceToken,
    p_body: input.body,
    p_club_id: input.clubId,
    p_mode: input.intent.mode,
    p_operation_key: input.operationKey,
    p_person_ids: input.intent.mode === "society" ? [] : input.intent.personIds,
    p_shareable: input.shareable,
    p_source: input.source,
    p_team_ids: input.intent.mode === "society" ? [] : input.intent.teamIds,
    p_title: input.title,
  });

  if (raw?.status === "audience_changed") {
    return { preview: mapPreview(raw.preview), status: "audience_changed" };
  }

  const communicationId = str(raw?.communication_id);

  if (raw?.status !== "sent" || !communicationId) {
    throw new CommunicationsError("UNKNOWN", "SEND_RESULT_MALFORMED");
  }

  return {
    communicationId,
    recipientCount: num(raw.recipient_count),
    replayed: raw.replayed === true,
    status: "sent",
  };
}

/** getCommunicationSendResult (§21): solo per lo stesso actor. */
export async function fetchCommunicationSendResult(operationKey: string): Promise<SendOutcomeLookup> {
  const raw = await callRpc<Raw | null>("fetch_communication_send_result", { p_operation_key: operationKey });

  if (raw?.status === "sent" && str(raw.communication_id)) {
    return { clubId: str(raw.club_id), communicationId: str(raw.communication_id), status: "sent" };
  }

  return { status: "not_found" };
}

// ── Allegati (§11) ─────────────────────────────────────────────────────────

export type AttachmentErrorCode = "format" | "too_large" | "upload_failed" | "picker_failed";

export class CommunicationAttachmentError extends Error {
  code: AttachmentErrorCode;

  constructor(code: AttachmentErrorCode) {
    super(code);
    this.code = code;
    this.name = "CommunicationAttachmentError";
  }
}

export type PickedCommunicationFile = {
  fileName: string;
  mimeType: string | null;
  sizeBytes: number | null;
  uri: string;
};

const EXTENSION_BY_MIME: Record<string, string> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

const MIME_BY_EXTENSION: Record<string, string> = {
  jpeg: "image/jpeg",
  jpg: "image/jpeg",
  pdf: "application/pdf",
  png: "image/png",
  webp: "image/webp",
};

/** MIME dichiarato o, in mancanza, dall'estensione; null se non ammesso. */
export function attachmentMimeOf(file: Pick<PickedCommunicationFile, "fileName" | "mimeType">, limits: CommunicationLimits): string | null {
  const declared = file.mimeType?.toLowerCase() ?? null;
  const fromExtension = MIME_BY_EXTENSION[file.fileName.split(".").pop()?.toLowerCase() ?? ""] ?? null;
  const mime = declared && declared !== "application/octet-stream" ? declared : fromExtension;

  return mime && limits.attachmentMimeTypes.includes(mime) ? mime : null;
}

/** Controllo prima dell'upload (§11): formato e peso dai limiti centrali. */
export function attachmentPrecheck(file: PickedCommunicationFile, limits: CommunicationLimits): AttachmentErrorCode | null {
  if (!attachmentMimeOf(file, limits)) {
    return "format";
  }

  if (file.sizeBytes !== null && file.sizeBytes > limits.attachmentMaxBytes) {
    return "too_large";
  }

  return null;
}

/**
 * Carica e registra (§11). Nessuna Communication nasce qui: il file resta
 * privato al suo autore finché un invio non lo collega.
 */
export async function uploadCommunicationAttachment(input: {
  assetId: string;
  clubId: string;
  file: PickedCommunicationFile;
  limits: CommunicationLimits;
}): Promise<UploadedCommunicationAttachment> {
  const precheck = attachmentPrecheck(input.file, input.limits);
  const mime = attachmentMimeOf(input.file, input.limits);

  if (precheck || !mime) {
    throw new CommunicationAttachmentError(precheck ?? "format");
  }

  let body: ArrayBuffer;

  try {
    body = await (await fetch(input.file.uri)).arrayBuffer();
  } catch {
    throw new CommunicationAttachmentError("upload_failed");
  }

  if (body.byteLength > input.limits.attachmentMaxBytes) {
    throw new CommunicationAttachmentError("too_large");
  }

  const path = `${input.clubId}/${input.assetId}.${EXTENSION_BY_MIME[mime]}`;
  const { error } = await supabase.storage.from(COMMUNICATION_ATTACHMENTS_BUCKET).upload(path, body, {
    contentType: mime,
    upsert: false,
  });

  /* Un retry dello stesso asset trova l'oggetto già caricato: si registra. */
  if (error && !/already exists|duplicate/i.test(error.message)) {
    throw new CommunicationAttachmentError(/size|large/i.test(error.message) ? "too_large" : "upload_failed");
  }

  let raw: Raw | null;

  try {
    raw = await callRpc<Raw | null>("register_communication_attachment", {
      p_asset_id: input.assetId,
      p_club_id: input.clubId,
      p_file_name: input.file.fileName,
    });
  } catch (rpcError) {
    const detail = toCommunicationsError(rpcError).detail ?? "";

    throw new CommunicationAttachmentError(
      detail.includes("FORMAT") ? "format" : detail.includes("TOO_LARGE") ? "too_large" : "upload_failed",
    );
  }

  const assetId = str(raw?.asset_id);
  const storagePath = str(raw?.storage_path);

  if (!assetId || !storagePath) {
    throw new CommunicationAttachmentError("upload_failed");
  }

  return {
    assetId,
    fileName: str(raw?.file_name),
    mimeType: str(raw?.mime_type),
    sizeBytes: num(raw?.size_bytes),
    storagePath,
  };
}

// ── DAS-REV-38: Stato lettura, shared view e link pubblico ──────────────────

export const READ_STATUS_PAGE_SIZE = 30;

type RawReadRow = {
  avatar_url: string | null;
  full_name: string | null;
  profile_id: string;
  profile_openable: boolean | null;
  read_at: string | null;
  role_label: string | null;
  team_label: string | null;
};

type RawReadPage = {
  filtered?: { read?: number | string; total?: number | string; unread?: number | string } | null;
  items?: RawReadRow[] | null;
  next_cursor?: string | null;
  summary?: {
    read_count?: number | string;
    recipient_count?: number | string;
    unread_count?: number | string;
    version?: string;
  } | null;
} | null;

function count(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

/** §11: count e righe sono quelli del server, mai ricavati dalle pagine caricate. */
export function mapReadStatusPage(raw: RawReadPage): ReadStatusPage {
  return {
    filtered: {
      read: count(raw?.filtered?.read),
      total: count(raw?.filtered?.total),
      unread: count(raw?.filtered?.unread),
    },
    items: (raw?.items ?? [])
      .filter((row) => !!row?.profile_id)
      .map((row) => ({
        avatarUrl: row.avatar_url ?? null,
        fullName: row.full_name?.trim() || "",
        profileId: row.profile_id,
        profileOpenable: row.profile_openable === true,
        readAt: row.read_at ?? null,
        roleLabel: row.role_label?.trim() || null,
        teamLabel: row.team_label?.trim() || null,
      })),
    nextCursor: raw?.next_cursor ?? null,
    summary: {
      readCount: count(raw?.summary?.read_count),
      recipientCount: count(raw?.summary?.recipient_count),
      unreadCount: count(raw?.summary?.unread_count),
      version: raw?.summary?.version ?? "",
    },
  };
}

/**
 * getCommunicationReadStatus (§10, §11). Autorizzazione e identità dal
 * server (capability nominativa + intero ambito); qui solo contesto, filtro,
 * query e cursore. Non scrive read_at (QA-015).
 */
export async function fetchCommunicationReadStatus(input: {
  clubId: string;
  communicationId: string;
  cursor: string | null;
  filter: ReadStatusFilter;
  query: string;
}): Promise<ReadStatusPage> {
  const raw = await callRpc<RawReadPage>("fetch_society_communication_reads", {
    p_club_id: input.clubId,
    p_communication_id: input.communicationId,
    p_cursor: input.cursor,
    p_filter: input.filter,
    p_limit: READ_STATUS_PAGE_SIZE,
    p_query: input.query.trim() || null,
  });

  return mapReadStatusPage(raw);
}

type RawContent = {
  attachments?: (Omit<RawAttachment, "storage_path"> & { storage_path?: string | null })[] | null;
  body: string;
  published_at: string;
  society: { is_verified?: boolean; logo_url?: string | null; name: string };
  title: string;
};

export function mapSharedContent(raw: RawContent): SharedCommunicationContent {
  return {
    attachments: (raw.attachments ?? []).map((attachment) => ({
      ...mapAttachment({ ...attachment, storage_path: attachment.storage_path ?? "" }),
      storagePath: attachment.storage_path ?? null,
    })),
    body: raw.body,
    publishedAt: raw.published_at,
    society: {
      isVerified: raw.society?.is_verified === true,
      logoUrl: raw.society?.logo_url ?? null,
      name: raw.society?.name ?? "",
    },
    title: raw.title,
  };
}

type RawProjection = {
  communication?: RawContent | null;
  communication_id?: string | null;
  projection?: string | null;
} | null;

/** Un esito sconosciuto o incompleto è indisponibile: mai una proiezione inventata. */
export function mapProjection(raw: RawProjection): CommunicationProjection {
  if (raw?.projection === "personal" && raw.communication_id) {
    return { communicationId: raw.communication_id, projection: "personal" };
  }

  if ((raw?.projection === "shared" || raw?.projection === "public") && raw.communication) {
    return { content: mapSharedContent(raw.communication), projection: raw.projection };
  }

  return { projection: "unavailable" };
}

/**
 * resolveCommunicationReference (§19). Il titolo di accesso è il messaggio
 * che il lettore vede, mai il solo communication_id. Nessuna lettura qui:
 * la proiezione personale la registra il dettaglio con l'ack della 36.
 */
export async function openSharedCommunication(messageId: string): Promise<CommunicationProjection> {
  return mapProjection(await callRpc<RawProjection>("open_shared_communication", { p_message_id: messageId }));
}

/** Link aperto nell'app autenticata (§8): personale se destinatario, altrimenti pubblica. */
export async function openCommunicationLink(token: string): Promise<CommunicationProjection> {
  return mapProjection(await callRpc<RawProjection>("open_communication_link", { p_token: token }));
}

/**
 * Copia link / Condividi tramite… (§20): il token stabile della
 * Communication. `null` = non più condivisibile (§24).
 */
export async function fetchCommunicationPublicToken(communicationId: string): Promise<string | null> {
  const raw = await callRpc<{ status?: string; token?: string } | null>("get_communication_public_link", {
    p_communication_id: communicationId,
  });

  return raw?.status === "ok" && typeof raw.token === "string" && /^[0-9a-f]{64}$/.test(raw.token)
    ? raw.token
    : null;
}

/**
 * Allegato della proiezione pubblica (§22, §25). Il bucket non ha policy
 * anon: la Edge Function `communication-attachment` verifica token +
 * appartenenza nel DB e firma lato server per 60 s. Il path non arriva mai
 * al client. `unavailable` → riga «Allegato non disponibile»; guasto o rete →
 * errore temporaneo, un nuovo tap ritenta.
 */
export const PUBLIC_ATTACHMENT_FUNCTION = "communication-attachment";

export async function createPublicAttachmentUrl(token: string, attachmentId: string): Promise<string> {
  const { data, error } = await supabase.functions.invoke(PUBLIC_ATTACHMENT_FUNCTION, {
    body: { attachment_id: attachmentId, token },
  });

  if (error) {
    throw new CommunicationsError("NETWORK", error.message);
  }

  const payload = (data ?? {}) as { status?: string; url?: unknown };

  if (payload.status === "ok" && typeof payload.url === "string" && /^https:\/\//.test(payload.url)) {
    return payload.url;
  }

  if (payload.status === "error") {
    throw new CommunicationsError("NETWORK");
  }

  throw new CommunicationsError("UNAVAILABLE");
}

/**
 * Lo stesso link aperto nell'app senza sessione (§8, §21: nessun login
 * obbligatorio per leggere un contenuto condivisibile). RPC anon con la sola
 * proiezione pubblica; mai il resolver personale.
 */
export async function fetchPublicCommunication(token: string): Promise<CommunicationProjection> {
  const raw = await callRpc<{ communication?: RawContent | null; status?: string } | null>(
    "fetch_public_communication",
    { p_token: token },
  );

  return raw?.status === "ok" && raw.communication
    ? { content: mapSharedContent(raw.communication), projection: "public" }
    : { projection: "unavailable" };
}
