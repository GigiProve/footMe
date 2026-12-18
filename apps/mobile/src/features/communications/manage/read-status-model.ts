/**
 * Modello puro dello Stato lettura (DAS-REV-38 §10, §11, §27; screen 02, 03, 12).
 *
 * Niente React, niente rete: tutto ciò che si deriva dalle pagine del server è
 * qui, testabile con un `now` iniettato.
 *
 * · Summary e count di sezione sono SEMPRE quelli del server (§11): mai
 *   ricavati dal numero di righe caricate. La lista porta righe già ordinate
 *   (prima lette per read_at decrescente, poi non lette per nome): le
 *   intestazioni «Lette · N» / «Non lette · M» si inseriscono dove lo stato
 *   cambia, così la paginazione prosegue nella sezione senza saltarne
 *   persone (§10).
 * · Con un filtro Lette/Non lette non c'è intestazione; con una query attiva
 *   compare «N risultati», che descrive la query e non un nuovo totale (§10).
 * · Una persona è raggiungibile una sola volta anche se una lettura avvenuta
 *   tra due pagine la sposta di sezione (§11): si deduplica per profilo.
 * · Il tap sul profilo esiste solo se il server dice `profileOpenable` (§10):
 *   altrimenti riga non interattiva e senza chevron.
 */
import { READ_SHARE_COPY } from "../communications-copy";
import { formatSentLabel } from "../communications-presentation";
import type {
  ReadStatusFilter,
  ReadStatusFilteredCounts,
  ReadStatusPage,
  ReadStatusRow,
  ReadStatusSummary,
} from "../communications-types";

export const READ_STATUS_FILTERS: { label: string; value: ReadStatusFilter }[] = [
  { label: READ_SHARE_COPY.filterAll, value: "all" },
  { label: READ_SHARE_COPY.filterRead, value: "read" },
  { label: READ_SHARE_COPY.filterUnread, value: "unread" },
];

export type ReadStatusListItem =
  | { count: number; key: string; kind: "section"; section: "read" | "unread" }
  | { key: string; kind: "person"; row: ReadStatusRow; showDivider: boolean };

/** Route canonica del profilo (`app/profile/[id]`), la stessa del resto dell'app. */
export function readStatusProfileHref(profileId: string): string {
  return `/profile/${encodeURIComponent(profileId)}`;
}

/** Deduplica per profilo fra le pagine: vince la prima occorrenza. */
export function uniqueReadRows(rows: readonly ReadStatusRow[]): ReadStatusRow[] {
  const seen = new Set<string>();

  return rows.filter((row) => {
    if (seen.has(row.profileId)) return false;
    seen.add(row.profileId);
    return true;
  });
}

/** Aggregati dell'intero snapshot: della prima pagina, che è la più recente rilettura. */
export function summaryOf(pages: readonly ReadStatusPage[] | undefined): ReadStatusSummary | null {
  return pages?.[0]?.summary ?? null;
}

export function filteredOf(pages: readonly ReadStatusPage[] | undefined): ReadStatusFilteredCounts | null {
  return pages?.[0]?.filtered ?? null;
}

/** «Ruolo · Squadra», solo ciò che c'è. */
export function personContext(row: Pick<ReadStatusRow, "roleLabel" | "teamLabel">): string {
  return [row.roleLabel, row.teamLabel].filter(Boolean).join(" · ");
}

/**
 * «Letta oggi alle 15:38», «Letta ieri alle 09:10», «Letta il 12 ago».
 * Deriva da `formatSentLabel` (stessa regola di giorno e fuso, §8 della 36):
 * si toglie solo il verbo. Stringa vuota se la data non è valida.
 */
export function readAtLabel(iso: string, now: Date = new Date()): string {
  const sent = formatSentLabel(iso, now);

  if (!sent) return "";

  return READ_SHARE_COPY.readAt(sent.replace(/^Inviata /, ""));
}

/** Stesso testo su due righe come nel PNG: «Letta oggi» / «alle 15:38». */
export function readAtLines(iso: string, now: Date = new Date()): string[] {
  const label = readAtLabel(iso, now);

  if (!label) return [];

  const at = label.indexOf(" alle ");

  return at === -1 ? [label] : [label.slice(0, at), label.slice(at + 1)];
}

/** Stato leggibile dal testo, non dal colore (§28). */
export function rowStatusLabel(row: Pick<ReadStatusRow, "readAt">, now: Date = new Date()): string {
  if (!row.readAt) return READ_SHARE_COPY.unread;

  return readAtLabel(row.readAt, now) || READ_SHARE_COPY.readAt("").trim();
}

export function rowAccessibilityLabel(row: ReadStatusRow, now: Date = new Date()): string {
  return [row.fullName, personContext(row), rowStatusLabel(row, now)].filter((part) => part.trim().length > 0).join(", ");
}

/**
 * Righe + intestazioni. Le intestazioni esistono solo in Tutti e solo per la
 * sezione che ha righe caricate (count > 0 dal server).
 */
export function buildReadStatusItems(input: {
  filter: ReadStatusFilter;
  filtered: ReadStatusFilteredCounts | null;
  rows: readonly ReadStatusRow[];
}): ReadStatusListItem[] {
  const items: ReadStatusListItem[] = [];
  let current: "read" | "unread" | null = null;

  input.rows.forEach((row) => {
    const section = row.readAt ? "read" : "unread";

    if (input.filter === "all" && section !== current) {
      items.push({
        count: input.filtered ? input.filtered[section] : 0,
        key: `section-${section}`,
        kind: "section",
        section,
      });
    }

    items.push({
      key: row.profileId,
      kind: "person",
      row,
      /* Niente linea sopra la prima riga di una sezione né della lista. */
      showDivider: items.length > 0 && items[items.length - 1].kind === "person",
    });
    current = section;
  });

  return items;
}

export type ReadStatusBodyState =
  | "denied"
  | "loading"
  | "initial_error"
  | "query_error"
  | "no_results"
  | "empty_read"
  | "empty_unread"
  | "list";

/**
 * §27: accesso negato, errore, vuoto e ricerca senza risultati non si
 * confondono. L'errore iniziale (screen 12) è solo quello della vista
 * predefinita senza dati: se l'utente aveva già filtro o query, i controlli
 * restano e l'errore sta nel corpo. Con dati validi un refresh fallito non è
 * mai uno stato del corpo (avviso locale a parte).
 */
export function readStatusBodyState(input: {
  denied: boolean;
  filter: ReadStatusFilter;
  hasData: boolean;
  isError: boolean;
  query: string;
  rowCount: number;
}): ReadStatusBodyState {
  if (input.denied) return "denied";

  if (!input.hasData) {
    if (!input.isError) return "loading";

    return input.filter === "all" && !input.query.trim() ? "initial_error" : "query_error";
  }

  if (input.rowCount > 0) return "list";
  if (input.query.trim()) return "no_results";
  if (input.filter === "read") return "empty_read";
  if (input.filter === "unread") return "empty_unread";

  return "no_results";
}
