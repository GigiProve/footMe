/**
 * Communication (DAS-REV-36 §5-§7, §11).
 *
 * Due proiezioni dello STESSO `communicationId`: quella del destinatario
 * (Messaggi → Comunicazioni) e quella amministrativa (Dashboard Società).
 * Sono tipi distinti di proposito: il dettaglio personale non ha campi in cui
 * possa finire un dato amministrativo (§11: «non usare una cache di dettaglio
 * solo per communication_id che riutilizzi il DTO admin»).
 */

/** Publisher visibile: sempre la Società, mai l'actor tecnico (§5). */
export type CommunicationSociety = {
  id: string;
  isVerified: boolean;
  logoUrl: string | null;
  name: string;
};

/** Riferimento a un file già associato (§21). `isAvailable` = l'oggetto esiste. */
export type CommunicationAttachment = {
  attachmentId: string;
  fileName: string;
  isAvailable: boolean;
  mimeType: string;
  sizeBytes: number;
  storagePath: string;
};

/** Riga della Inbox personale (§11, §15). */
export type MyCommunicationRow = {
  communicationId: string;
  hasAttachments: boolean;
  preview: string;
  publishedAt: string;
  readAt: string | null;
  society: CommunicationSociety;
  title: string;
};

/** Dettaglio personale (§11, §16). `shareable` è solo compatibilità (§8). */
export type MyCommunicationDetail = {
  attachments: CommunicationAttachment[];
  body: string;
  communicationId: string;
  publishedAt: string;
  readAt: string | null;
  shareable: boolean;
  society: CommunicationSociety;
  title: string;
};

/** Esito canonico della prima lettura (§17). */
export type CommunicationReadAck = {
  communicationId: string;
  firstRead: boolean;
  readAt: string | null;
};

/** Riga del Centro della Società (§19): niente unread, niente lettori. */
export type SocietyCommunicationRow = {
  audienceLabel: string;
  communicationId: string;
  publishedAt: string;
  recipientCount: number;
  title: string;
};

/**
 * Dettaglio amministrativo (§20). `readCount` è null quando l'actor non ha
 * `communications_reads_view` su questo avviso: il riepilogo Letture non va
 * mostrato (né sostituito con 0).
 */
export type SocietyCommunicationDetail = {
  attachments: CommunicationAttachment[];
  audienceLabel: string;
  body: string;
  communicationId: string;
  publishedAt: string;
  readCount: number | null;
  recipientCount: number;
  shareable: boolean;
  society: CommunicationSociety;
  title: string;
};

export type CommunicationsPage<T> = {
  hasMore: boolean;
  items: T[];
};

/** DAS-REV-37 §5: il Centro sa dal server se l'actor può creare. */
export type SocietyCommunicationsPage = CommunicationsPage<SocietyCommunicationRow> & {
  canSend: boolean;
};

/** Cursore keyset (published_at, id) DESC (§22). */
export type CommunicationCursor = {
  beforeId: string;
  beforePublishedAt: string;
};

export type CommunicationFilter = "all" | "unread";

// ── DAS-REV-37: composer e invio immediato ──────────────────────────────────

/** §5: l'origine serve a navigazione e analytics, mai ad audience o permessi. */
export type CommunicationComposeOrigin = "dashboard" | "messages";

/** Società in cui l'actor può inviare (§6). Stessa forma dei contesti Gruppi. */
export type PublisherSociety = {
  clubId: string;
  clubName: string;
  isVerified: boolean;
  logoUrl: string | null;
};

/** Limiti centrali di `communication_limits()` (§10, §11). */
export type CommunicationLimits = {
  attachmentMax: number;
  attachmentMaxBytes: number;
  attachmentMimeTypes: string[];
  bodyMax: number;
  titleMax: number;
};

export type ComposeTeam = {
  /** Eleggibili correnti della squadra: informativo, mai sommato (§15). */
  peopleCount: number;
  teamId: string;
  teamName: string;
};

export type CommunicationComposeContext = {
  /** «Tutta la Società» solo con scope Society-wide (§14). */
  canWholeSociety: boolean;
  limits: CommunicationLimits;
  society: CommunicationSociety;
  teams: ComposeTeam[];
};

/** Riga di «Persone specifiche» (§15): nessun recapito. */
export type ComposePerson = {
  avatarUrl: string | null;
  /** Squadra selezionata che già la include: «Già inclusa» (§14). */
  coveredByTeamName: string | null;
  fullName: string;
  profileId: string;
  roleLabel: string | null;
  teamLabel: string | null;
};

export type ComposePeoplePage = {
  items: ComposePerson[];
  nextCursor: string | null;
};

/** §8: un'unica modalità effettiva alla volta. */
export type AudienceMode = "society" | "selected";

export type AudienceIntent = {
  mode: AudienceMode;
  personIds: string[];
  teamIds: string[];
};

/** Preview autorevole del server (§15): count univoco, sintesi, token. */
export type AudiencePreview = {
  extraCount: number;
  label: string | null;
  recipientCount: number;
  teamCount: number;
  token: string;
  unavailablePersonIds: string[];
  unavailableTeamIds: string[];
};

/** File registrato sul server (§11): pronto per l'invio. */
export type UploadedCommunicationAttachment = {
  assetId: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  storagePath: string;
};

export type SendCommunicationInput = {
  attachmentIds: string[];
  audienceToken: string;
  body: string;
  clubId: string;
  intent: AudienceIntent;
  operationKey: string;
  shareable: boolean;
  source: CommunicationComposeOrigin;
  title: string;
};

export type SendCommunicationResult =
  | { communicationId: string; recipientCount: number; replayed: boolean; status: "sent" }
  | { preview: AudiencePreview; status: "audience_changed" };

/** getCommunicationSendResult (§21). */
export type SendOutcomeLookup =
  | { clubId: string; communicationId: string; status: "sent" }
  | { status: "not_found" };

// ── DAS-REV-38: lettura e condivisione ──────────────────────────────────────

/** §10: filtro dello Stato lettura. */
export type ReadStatusFilter = "all" | "read" | "unread";

/** §11: aggregati dell'INTERO snapshot, indipendenti da filtro e ricerca. */
export type ReadStatusSummary = {
  readCount: number;
  recipientCount: number;
  unreadCount: number;
  /** Cambia a ogni nuova lettura: le pagine si leggono contro la stessa versione. */
  version: string;
};

/** §11: righe che corrispondono al filtro + ricerca correnti, per sezione. */
export type ReadStatusFilteredCounts = {
  read: number;
  total: number;
  unread: number;
};

/** §10: una persona dello snapshot originale. Nessun recapito. */
export type ReadStatusRow = {
  avatarUrl: string | null;
  fullName: string;
  profileId: string;
  /** Il profilo canonico è apribile per questo actor (§10: niente chevron altrimenti). */
  profileOpenable: boolean;
  /** Primo read_at del server; null = Non letta, senza timestamp (§10). */
  readAt: string | null;
  roleLabel: string | null;
  teamLabel: string | null;
};

export type ReadStatusPage = {
  filtered: ReadStatusFilteredCounts;
  items: ReadStatusRow[];
  nextCursor: string | null;
  summary: ReadStatusSummary;
};

/**
 * Proiezione condivisa o pubblica (§4, §12, §21): solo contenuto. Nessun id
 * della Communication, audience, conteggio o stato di lettura: il tipo non ha
 * campi in cui possano finire.
 */
export type SharedCommunicationContent = {
  attachments: SharedCommunicationAttachment[];
  body: string;
  publishedAt: string;
  society: Omit<CommunicationSociety, "id">;
  title: string;
};

/** Allegato della shared view: path presente solo dove lo Storage lo concede via reference. */
export type SharedCommunicationAttachment = Omit<CommunicationAttachment, "storagePath"> & {
  storagePath: string | null;
};

/**
 * Esito del resolver (§19, §8): il destinatario originale valido va alla
 * proiezione personale (lì vale l'ack della 36); gli altri vedono il solo
 * contenuto; tutto il resto è indisponibile, senza motivo.
 */
export type CommunicationProjection =
  | { communicationId: string; projection: "personal" }
  | { content: SharedCommunicationContent; projection: "shared" | "public" }
  | { projection: "unavailable" };
