/**
 * Paginazione della timeline (DAS-REV-35 §22, decisione Luigi: core condiviso
 * DIRECT + GROUP). Niente rete e niente supabase: testabile senza render.
 *
 *  · la RPC `fetch_conversation_messages_page` restituisce le righe per `seq`
 *    DESC; la pagina esposta al client è in ordine ascendente, con il cursore
 *    `nextBeforeSeq` (seq minima) solo se la pagina è piena. Il cursore è un
 *    `seq`, non un timestamp: `sent_at` è l'inizio transazione e può essere pari
 *    (§17), `seq` no;
 *  · le pagine caricate si uniscono per `message_id` e si ordinano per `seq`
 *    (ripiego `sent_at` per i soli messaggi senza `seq`): un refetch che
 *    sposta i confini fra pagine non produce duplicati né buchi;
 *  · il periodo di accesso resta una decisione del server (§12): un cursore
 *    vecchio non allarga la finestra.
 */
import type { ConversationMessage } from "./messaging-service";

export const CONVERSATION_PAGE_SIZE = 50;
/**
 * §22: la ricerca nella conversazione rilegge pagine precedenti solo fino a
 * questo numero di messaggi caricati: mai l'intera storia per due lettere digitate.
 */
export const CONVERSATION_SEARCH_MAX_MESSAGES = 500;
/** Tetto del server per `p_limit`. */
export const CONVERSATION_PAGE_MAX = 100;

export type ConversationMessagesPage = {
  /** Ordine ascendente per seq. */
  messages: ConversationMessage[];
  /** seq minima della pagina se è piena (ne esistono di più vecchie), altrimenti null. */
  nextBeforeSeq: number | null;
};

export function clampPageLimit(limit: number | undefined): number {
  if (typeof limit !== "number" || !Number.isFinite(limit) || limit < 1) {
    return CONVERSATION_PAGE_SIZE;
  }

  return Math.min(Math.floor(limit), CONVERSATION_PAGE_MAX);
}

/** `seq` è un bigint: può arrivare come stringa. */
export function normalizeSeq(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }

  return typeof value === "string" && /^\d+$/.test(value) ? Number(value) : undefined;
}

function compareTimeline(a: ConversationMessage, b: ConversationMessage): number {
  if (a.seq !== undefined && b.seq !== undefined) {
    return a.seq - b.seq;
  }

  return new Date(a.sent_at).getTime() - new Date(b.sent_at).getTime();
}

/** Righe della RPC (seq DESC) → pagina ascendente + cursore. */
export function toMessagesPage(rows: readonly ConversationMessage[], limit: number): ConversationMessagesPage {
  const messages = rows
    .map((row) => ({ ...row, seq: normalizeSeq(row.seq) }))
    .sort(compareTimeline);
  const minSeq = messages.length > 0 ? messages[0].seq : undefined;

  return {
    messages,
    nextBeforeSeq: rows.length >= limit && minSeq !== undefined ? minSeq : null,
  };
}

/** Cursore della pagina successiva (più vecchia) per `useInfiniteQuery`; undefined = fine. */
export function getOlderPageParam(lastPage: ConversationMessagesPage): number | undefined {
  return lastPage.nextBeforeSeq ?? undefined;
}

/** Unione ordinata e senza duplicati di tutte le pagine caricate; vince la copia più recente (pagine prime). */
export function mergeTimelinePages(
  pages: readonly Pick<ConversationMessagesPage, "messages">[] | undefined,
): ConversationMessage[] {
  const byId = new Map<string, ConversationMessage>();

  for (const page of pages ?? []) {
    for (const message of page.messages) {
      if (!byId.has(message.message_id)) {
        byId.set(message.message_id, message);
      }
    }
  }

  return [...byId.values()].sort(compareTimeline);
}

/** `select` di `useInfiniteQuery`: riferimento stabile, così il risultato si condivide fra render. */
export function selectTimelineMessages(data: {
  pages: readonly Pick<ConversationMessagesPage, "messages">[];
}): ConversationMessage[] {
  return mergeTimelinePages(data.pages);
}
