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

/**
 * Stato di prodotto della Communication (DAS-REV-39 §7-§8): una sola entità,
 * tre stati. Un invio programmato fallito resta `scheduled` con `failed`
 * (§8: niente quarta tab, niente CANCELLED).
 */
export type CommunicationStatus = "draft" | "scheduled" | "sent";

/**
 * Riga del Centro della Società (DAS-REV-36 §19, DAS-REV-39 §10): niente
 * unread, niente lettori. `recipientCount` è definitivo solo per `sent`: per
 * le altre righe il Centro non lo calcola e la riga non inventa uno zero.
 */
export type SocietyCommunicationRow = {
  audienceLabel: string | null;
  communicationId: string;
  failed: boolean;
  publishedAt: string | null;
  recipientCount: number | null;
  scheduledAt: string | null;
  /** Fuso della programmata, se il server lo porta nella riga; null = si legge nel fuso del dispositivo. */
  scheduledTimezone: string | null;
  sortAt: string;
  status: CommunicationStatus;
  title: string;
  updatedAt: string;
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

/**
 * DAS-REV-39: il dettaglio amministrativo ha tre esiti. SENT è quello di
 * sempre più i permessi di azione (§25, §26); SCHEDULED è la proiezione di
 * gestione (§18, niente Letture, niente published_at); DRAFT dice solo che
 * la route giusta è il composer (§11).
 */
export type SentSocietyCommunicationDetail = SocietyCommunicationDetail & {
  status: "sent";
  canDuplicate: boolean;
  canCreatePost: boolean;
  canShare: boolean;
};

export type ScheduledSocietyCommunicationDetail = {
  status: "scheduled";
  communicationId: string;
  version: number;
  title: string;
  body: string;
  shareable: boolean;
  audienceLabel: string | null;
  currentRecipientCount: number | null;
  scheduledAt: string;
  scheduledTimezone: string;
  failure: { code: string; failedAt: string } | null;
  society: CommunicationSociety;
  attachments: CommunicationAttachment[];
  canSend: boolean;
};

export type SocietyCommunicationDetailResult =
  | SentSocietyCommunicationDetail
  | ScheduledSocietyCommunicationDetail
  | { status: "draft"; communicationId: string };

export type CommunicationsPage<T> = {
  hasMore: boolean;
  items: T[];
};

/**
 * DAS-REV-37 §5: il Centro sa dal server se l'actor può creare.
 * DAS-REV-39 §2 (decisione 2): `canDraft` = bozze e programmate esistono per
 * questo actor (capability di invio con scope su TUTTA la Società).
 */
export type SocietyCommunicationsPage = CommunicationsPage<SocietyCommunicationRow> & {
  canDraft: boolean;
  canSend: boolean;
  /** Cursore keyset del server: `(sort_at, id)` DESC (DAS-REV-39 §10). */
  nextCursor: CenterCursor | null;
};

/** Cursore keyset (published_at, id) DESC (§22). */
export type CommunicationCursor = {
  beforeId: string;
  beforePublishedAt: string;
};

/** Cursore del Centro amministrativo (DAS-REV-39 §10): data rilevante + id. */
export type CenterCursor = {
  at: string;
  id: string;
};

/** Filtro di stato del Centro (DAS-REV-39 §10): Tutte | Bozze | Programmate | Inviate. */
export type CenterStatusFilter = "all" | "draft" | "scheduled" | "sent";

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
  /**
   * DAS-REV-39 §2 (decisione 2): bozza persistente e programmazione solo con
   * scope su tutta la Società. `false` (o assente) = composer della 37,
   * locale e a invio immediato.
   */
  canDraft: boolean;
  /** «Tutta la Società» solo con scope Society-wide (§14). */
  canWholeSociety: boolean;
  limits: CommunicationLimits;
  /** Policy di programmazione del server, una sola per sheet e worker (DAS-REV-39 §16). */
  schedulePolicy: SchedulePolicy;
  society: CommunicationSociety;
  teams: ComposeTeam[];
  /** Fuso IANA con cui si interpreta data e ora scelte (DAS-REV-39 §16, decisione 6). */
  timezone: string;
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

// ── DAS-REV-39: bozze, programmazione, duplicazione ─────────────────────────

/** Policy di programmazione del server (§16): lead time e orizzonte, mai inventati dal client. */
export type SchedulePolicy = {
  maxHorizonDays: number;
  minLeadMinutes: number;
};

/** Motivi con cui il worker può lasciare una programmata «Invio non effettuato» (§22). */
export type ScheduleFailureCode =
  | "forbidden"
  | "audience_empty"
  | "audience_unavailable"
  | "attachment_invalid"
  | "content_invalid"
  | "internal_error";

export type ScheduleFailure = {
  code: ScheduleFailureCode | (string & {});
  failedAt: string;
};

/** Squadra/persona dell'intento, con il nome che serve ai chip alla ripresa (§11). */
export type EditorAudienceTeam = { teamId: string; teamName: string };
export type EditorAudiencePerson = { avatarUrl: string | null; fullName: string; profileId: string };

/**
 * Audience di una bozza: l'intento salvato, che può essere ancora vuoto
 * (`mode` null = nessuna scelta, §7). Nomi per i chip; solo squadre del club.
 */
export type EditorAudience = {
  mode: AudienceMode | null;
  personIds: string[];
  persons: EditorAudiencePerson[];
  teamIds: string[];
  teams: EditorAudienceTeam[];
};

/** Allegato di una bozza: riferimento ordinato a un asset della Società (§11). */
export type EditorAttachment = {
  assetId: string;
  fileName: string;
  isAvailable: boolean;
  mimeType: string;
  sizeBytes: number;
  /** Per l'anteprima nel riepilogo: la policy di Storage decide comunque l'accesso. */
  storagePath: string;
};

/**
 * Proiezione di una bozza o programmata (`fetch_communication_editor` e ogni
 * comando di lifecycle). `version` è il CAS: ogni update la porta (§12-§13).
 */
export type CommunicationEditor = {
  attachments: EditorAttachment[];
  audience: EditorAudience;
  body: string;
  clubId: string;
  communicationId: string;
  failure: ScheduleFailure | null;
  scheduledAt: string | null;
  scheduledTimezone: string | null;
  shareable: boolean;
  status: "draft" | "scheduled";
  title: string;
  updatedAt: string;
  version: number;
};

/** Intento di audience come lo salva il server: `mode` null = ancora nessuna scelta. */
export type DraftAudienceIntent = {
  mode: AudienceMode | null;
  personIds: string[];
  teamIds: string[];
};

export type SaveDraftInput = {
  attachmentIds: string[];
  audience: DraftAudienceIntent;
  body: string;
  clubId: string;
  /** null = creazione (una chiave per sessione di composer). */
  communicationId: string | null;
  expectedVersion: number | null;
  operationKey: string;
  shareable: boolean;
  title: string;
};

export type ScheduleCommunicationInput = {
  clubId: string;
  communicationId: string;
  expectedVersion: number;
  /** `YYYY-MM-DD` civile nel fuso dichiarato: mai un istante (§16, decisione 6). */
  localDate: string;
  /** `HH:MM` civile nel fuso dichiarato. */
  localTime: string;
  operationKey: string;
  timezone: string;
};

/** `ambiguous`: ora che ricorre due volte, risolta sulla prima occorrenza (decisione 5). */
export type ScheduleCommunicationResult = CommunicationEditor & {
  ambiguous: boolean;
  recipientCount: number;
};

export type SendNowInput = {
  audienceToken: string;
  clubId: string;
  communicationId: string;
  expectedVersion: number;
  operationKey: string;
  source: CommunicationComposeOrigin;
};

export type DeleteCommunicationResult = { status: "deleted" };
