/**
 * Derivazioni pure delle Comunicazioni (DAS-REV-36 §8, §14, §15, §17, §20,
 * §21, §24). Niente React, niente rete: tutto qui è testabile con un `now`
 * iniettato. Le date sono SEMPRE `published_at` (§8): «Oggi» e «Ieri» si
 * calcolano qui, nel fuso del dispositivo, e non vengono mai salvati.
 */
import type {
  CenterCursor,
  CenterStatusFilter,
  CommunicationCursor,
  CommunicationFilter,
  CommunicationsPage,
  SocietyCommunicationRow,
  SocietyCommunicationsPage,
} from "./communications-types";
import { COMMUNICATIONS_COPY, LIFECYCLE_COPY } from "./communications-copy";
import { formatPlannedLine, formatScheduledSpoken, formatScheduledWhen } from "./lifecycle/lifecycle-dates";

const SHORT_MONTHS = ["gen", "feb", "mar", "apr", "mag", "giu", "lug", "ago", "set", "ott", "nov", "dic"];

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

function dayKey(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

type DayLabel =
  | { kind: "today"; time: string }
  | { kind: "yesterday"; time: string }
  | { kind: "date"; label: string; time: string };

function dayLabelOf(iso: string, now: Date): DayLabel | null {
  const date = new Date(iso);

  if (Number.isNaN(date.getTime())) {
    return null;
  }

  const time = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  const today = dayKey(now);
  const yesterday = dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));
  const day = dayKey(date);

  if (day === today) return { kind: "today", time };
  if (day === yesterday) return { kind: "yesterday", time };

  const base = `${date.getDate()} ${SHORT_MONTHS[date.getMonth()]}`;
  const label = date.getFullYear() === now.getFullYear() ? base : `${base} ${date.getFullYear()}`;

  return { kind: "date", label, time };
}

/** Inbox e dettaglio personale (screen 01, 02): «Oggi · 14:32», «12 ago · 09:15». */
export function formatInboxDate(iso: string, now: Date = new Date()): string {
  const day = dayLabelOf(iso, now);

  if (!day) return "";
  if (day.kind === "today") return `Oggi · ${day.time}`;
  if (day.kind === "yesterday") return `Ieri · ${day.time}`;

  return `${day.label} · ${day.time}`;
}

/** Variante per lo screen reader: «Oggi alle 14:32». */
export function formatInboxDateSpoken(iso: string, now: Date = new Date()): string {
  const day = dayLabelOf(iso, now);

  if (!day) return "";
  if (day.kind === "today") return `Oggi alle ${day.time}`;
  if (day.kind === "yesterday") return `Ieri alle ${day.time}`;

  return `${day.label} alle ${day.time}`;
}

/** Centro e dettaglio amministrativo (screen 03, 04): «Inviata oggi alle 14:32», «Inviata il 12 ago». */
export function formatSentLabel(iso: string, now: Date = new Date()): string {
  const day = dayLabelOf(iso, now);

  if (!day) return "";
  if (day.kind === "today") return `Inviata oggi alle ${day.time}`;
  if (day.kind === "yesterday") return `Inviata ieri alle ${day.time}`;

  return `Inviata il ${day.label}`;
}

export function recipientsLabel(count: number): string {
  return count === 1 ? "1 destinatario" : `${count} destinatari`;
}

export function peopleLabel(count: number): string {
  return count === 1 ? "1 persona" : `${count} persone`;
}

/** Riga del Centro: «Prima squadra · 26 destinatari». La label è solo storica (§7). */
export function societyRowMeta(audienceLabel: string, recipientCount: number): string {
  const label = audienceLabel.trim();

  return label ? `${label} · ${recipientsLabel(recipientCount)}` : recipientsLabel(recipientCount);
}

/** «19 di 26» (§20). Nessuna percentuale, nessun open-rate. */
export function readsSummary(readCount: number, recipientCount: number): string {
  return `${readCount} di ${recipientCount}`;
}

export function sharingLabel(shareable: boolean): string {
  return shareable ? COMMUNICATIONS_COPY.sharingAllowed : COMMUNICATIONS_COPY.sharingNotAllowed;
}

const MIME_LABELS: Record<string, string> = {
  "application/pdf": "PDF",
  "image/jpeg": "JPG",
  "image/png": "PNG",
  "image/webp": "WEBP",
};

/** Tipo leggibile: dal MIME canonico, altrimenti dall'estensione, mai inventato. */
export function attachmentKind(mimeType: string, fileName: string): string {
  const fromMime = MIME_LABELS[mimeType.trim().toLowerCase()];

  if (fromMime) return fromMime;

  const ext = /\.([a-z0-9]{1,5})$/i.exec(fileName.trim())?.[1];

  return ext ? ext.toUpperCase() : "File";
}

/** «240 KB», «1,5 MB». */
export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;

  return `${(bytes / (1024 * 1024)).toFixed(1).replace(".", ",")} MB`;
}

/** «PDF · 240 KB» (screen 02). */
export function attachmentMeta(mimeType: string, fileName: string, sizeBytes: number): string {
  const size = formatFileSize(sizeBytes);
  const kind = attachmentKind(mimeType, fileName);

  return size ? `${kind} · ${size}` : kind;
}

/** §25: l'allegato annuncia nome, tipo, dimensione e disponibilità. */
export function attachmentAccessibilityLabel(input: {
  fileName: string;
  isAvailable: boolean;
  mimeType: string;
  sizeBytes: number;
}): string {
  const meta = attachmentMeta(input.mimeType, input.fileName, input.sizeBytes);
  const state = input.isAvailable ? COMMUNICATIONS_COPY.attachmentOpen : COMMUNICATIONS_COPY.attachmentUnavailable;

  return `${input.fileName}, ${meta}. ${state}`;
}

/** §25: lo stato non letto non è affidato al solo punto blu. */
export function rowAccessibilityLabel(input: {
  isUnread: boolean;
  preview: string;
  publishedAt: string;
  societyName: string;
  title: string;
}, now: Date = new Date()): string {
  const parts = [
    input.societyName,
    input.title,
    input.isUnread ? COMMUNICATIONS_COPY.unreadA11y : null,
    formatInboxDateSpoken(input.publishedAt, now),
    input.preview,
  ];

  return parts.filter((part): part is string => !!part && part.trim().length > 0).join(". ");
}

/** Counter della tab: assente quando zero o ignoto, mai una pill «0» (§18). */
export function tabCounterValue(count: number | null | undefined): number | null {
  return typeof count === "number" && count > 0 ? count : null;
}

/** Cursore della pagina successiva (§22): l'ultima riga ricevuta, o nessuno. */
export function nextCursorOf<T extends { communicationId: string; publishedAt: string }>(
  page: CommunicationsPage<T>,
): CommunicationCursor | undefined {
  if (!page.hasMore || page.items.length === 0) {
    return undefined;
  }

  const last = page.items[page.items.length - 1];

  return { beforeId: last.communicationId, beforePublishedAt: last.publishedAt };
}

/** §22: deduplica fra pagine (un arrivo tra due fetch non produce righe doppie). */
export function uniqueCommunications<T extends { communicationId: string }>(rows: T[]): T[] {
  const seen = new Set<string>();

  return rows.filter((row) => {
    if (seen.has(row.communicationId)) return false;
    seen.add(row.communicationId);
    return true;
  });
}

/**
 * §17, §23: read state monotono. Una risposta tardiva o in cache con
 * `read_at` nullo non riporta a «non letta» ciò che il server ha confermato.
 */
export function monotonicReadAt(previous: string | null | undefined, next: string | null | undefined): string | null {
  return previous ?? next ?? null;
}

/**
 * Applica un ack confermato alle pagine in cache della Inbox. Nel filtro
 * Non lette la riga letta esce (§15); in Tutte resta al suo posto: una
 * lettura non sposta in testa (§15).
 */
export function applyReadToPages<T extends { communicationId: string; readAt: string | null }>(
  pages: CommunicationsPage<T>[],
  communicationId: string,
  readAt: string,
  filter: CommunicationFilter,
): CommunicationsPage<T>[] {
  return pages.map((page) => ({
    ...page,
    items:
      filter === "unread"
        ? page.items.filter((item) => item.communicationId !== communicationId)
        : page.items.map((item) =>
            item.communicationId === communicationId
              ? { ...item, readAt: monotonicReadAt(item.readAt, readAt) }
              : item,
          ),
  }));
}

export type InboxBodyState = "loading" | "error" | "empty" | "unread_empty" | "search_empty" | "list";

/**
 * §24: vuoto, errore e permesso negato non si confondono. Con dati validi in
 * cache un refresh fallito resta silenzioso (si mostra la lista).
 */
export function inboxBodyState(input: {
  filter: CommunicationFilter;
  hasData: boolean;
  isError: boolean;
  isLoading: boolean;
  query: string;
  rowCount: number;
}): InboxBodyState {
  if (!input.hasData) {
    if (input.isError) return "error";
    return "loading";
  }

  if (input.rowCount > 0) return "list";
  if (input.query.trim()) return "search_empty";
  if (input.filter === "unread") return "unread_empty";

  return "empty";
}

// ── DAS-REV-39: Centro con bozze, programmate e inviate ─────────────────────

/** «Aggiornata alle 15:42», «Aggiornata ieri alle 18:10», «Aggiornata il 12 ago» (screen 01). */
export function formatUpdatedLabel(iso: string, now: Date = new Date()): string {
  const day = dayLabelOf(iso, now);

  if (!day) return "";
  if (day.kind === "today") return `Aggiornata alle ${day.time}`;
  if (day.kind === "yesterday") return `Aggiornata ieri alle ${day.time}`;

  return `Aggiornata il ${day.label}`;
}

export type CenterRowLines = {
  accessibilityLabel: string;
  /** Audience e, solo se disponibile, destinatari. Null se la riga non ha nulla da dire. */
  meta: string | null;
  /** Stato e data rilevante (screen 01). */
  status: string;
  /** `true` per «Invio non effettuato»: segnalato con icona e testo, non solo col colore (§22, §31). */
  failed: boolean;
  title: string;
};

/**
 * Le righe del Centro per stato (§10). «Bozza senza titolo» è un fallback
 * sobrio; «N destinatari attuali» solo se il server lo porta; per le inviate
 * il conteggio è quello storico. Una programmata fallita dice «Invio non
 * effettuato» e non finge una pubblicazione.
 */
export function centerRowLines(row: SocietyCommunicationRow, now: Date = new Date()): CenterRowLines {
  const title = row.title.trim() || LIFECYCLE_COPY.untitled;
  const audience = row.audienceLabel?.trim() || null;
  const count =
    row.recipientCount === null
      ? null
      : row.status === "sent"
        ? recipientsLabel(row.recipientCount)
        : LIFECYCLE_COPY.currentRecipients(row.recipientCount);
  const meta = [audience, count].filter((part): part is string => !!part).join(" · ") || null;

  let status: string;
  let spokenStatus: string;

  if (row.status === "draft") {
    const updated = formatUpdatedLabel(row.updatedAt, now);

    status = [LIFECYCLE_COPY.statusDraft, updated].filter(Boolean).join(" · ");
    spokenStatus = status;
  } else if (row.status === "scheduled") {
    const when = row.scheduledAt ? formatScheduledWhen(row.scheduledAt, row.scheduledTimezone, now) : "";
    const spoken = row.scheduledAt ? formatScheduledSpoken(row.scheduledAt, row.scheduledTimezone, now) : "";

    status = row.failed
      ? [LIFECYCLE_COPY.sendFailed, when].filter(Boolean).join(" · ")
      : [LIFECYCLE_COPY.statusScheduled, when].filter(Boolean).join(" · ");
    spokenStatus = row.failed
      ? [LIFECYCLE_COPY.sendFailed, row.scheduledAt ? formatPlannedLine(row.scheduledAt, row.scheduledTimezone, now) : ""]
          .filter(Boolean)
          .join(". ")
      : [LIFECYCLE_COPY.statusScheduled, spoken].filter(Boolean).join(" ");
  } else {
    status = row.publishedAt ? formatSentLabel(row.publishedAt, now) : LIFECYCLE_COPY.statusSent;
    spokenStatus = status;
  }

  return {
    accessibilityLabel: [title, meta, spokenStatus].filter((part): part is string => !!part).join(". "),
    failed: row.status === "scheduled" && row.failed,
    meta,
    status,
    title,
  };
}

export type CenterTab = { label: string; value: CenterStatusFilter };

/**
 * Tab del Centro (§10): Tutte | Bozze | Programmate | Inviate. Bozze e
 * Programmate esistono solo per chi può tenerle (decisione 2): per gli altri
 * il filtro non si mostra, non è una tab vuota.
 */
export function centerTabs(canDraft: boolean): CenterTab[] {
  return [
    { label: LIFECYCLE_COPY.tabAll, value: "all" },
    ...(canDraft
      ? ([
          { label: LIFECYCLE_COPY.tabDrafts, value: "draft" },
          { label: LIFECYCLE_COPY.tabScheduled, value: "scheduled" },
        ] as CenterTab[])
      : []),
    { label: LIFECYCLE_COPY.tabSent, value: "sent" },
  ];
}

/** Un filtro non più ammesso (capability persa) torna a Tutte: mai una lista vuota ingannevole. */
export function effectiveCenterFilter(filter: CenterStatusFilter, canDraft: boolean | null): CenterStatusFilter {
  return canDraft === false && (filter === "draft" || filter === "scheduled") ? "all" : filter;
}

/** Titolo e testo del vuoto per filtro (§10). */
export function centerEmptyCopy(filter: CenterStatusFilter): { body: string | null; title: string } {
  switch (filter) {
    case "draft":
      return { body: LIFECYCLE_COPY.emptyDraftsBody, title: LIFECYCLE_COPY.emptyDrafts };
    case "scheduled":
      return { body: LIFECYCLE_COPY.emptyScheduledBody, title: LIFECYCLE_COPY.emptyScheduled };
    case "sent":
      return { body: LIFECYCLE_COPY.emptySentBody, title: LIFECYCLE_COPY.emptySent };
    default:
      return { body: COMMUNICATIONS_COPY.centerEmptyBody, title: LIFECYCLE_COPY.emptyAll };
  }
}

/** Cursore della pagina successiva del Centro: lo dà il server (§10), il client non lo ricava. */
export function nextCenterCursorOf(page: SocietyCommunicationsPage): CenterCursor | undefined {
  return page.hasMore && page.nextCursor ? page.nextCursor : undefined;
}

export type CenterBodyState = "loading" | "error" | "empty" | "search_empty" | "list";

export function centerBodyState(input: {
  hasData: boolean;
  isError: boolean;
  query: string;
  rowCount: number;
}): CenterBodyState {
  if (!input.hasData) return input.isError ? "error" : "loading";
  if (input.rowCount > 0) return "list";

  return input.query.trim() ? "search_empty" : "empty";
}
