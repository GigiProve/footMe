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

/** Cursore keyset (published_at, id) DESC (§22). */
export type CommunicationCursor = {
  beforeId: string;
  beforePublishedAt: string;
};

export type CommunicationFilter = "all" | "unread";
