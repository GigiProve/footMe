/**
 * Paginazione timeline (DAS-REV-35 §22): ordine, cursore e unione senza duplicati.
 */
import { describe, expect, it } from "vitest";

import {
  CONVERSATION_PAGE_MAX,
  CONVERSATION_PAGE_SIZE,
  clampPageLimit,
  getOlderPageParam,
  mergeTimelinePages,
  selectTimelineMessages,
  toMessagesPage,
} from "./conversation-timeline-presentation";
import type { ConversationMessage } from "./messaging-service";

function msg(seq: number | undefined, overrides: Partial<ConversationMessage> = {}): ConversationMessage {
  return {
    body: `m${seq}`,
    media_url: null,
    message_id: `m-${seq}`,
    message_kind: "text",
    read_at: null,
    sender_full_name: "Luca",
    sender_profile_id: "p1",
    sent_at: "2026-11-01T10:00:00.000Z",
    seq,
    shared_contact_name: null,
    shared_contact_phone: null,
    ...overrides,
  };
}

describe("toMessagesPage", () => {
  it("riordina le righe DESC del server in ordine ascendente", () => {
    const page = toMessagesPage([msg(9), msg(8), msg(7)], 50);

    expect(page.messages.map((m) => m.seq)).toEqual([7, 8, 9]);
  });

  it("pagina piena: il cursore è la seq minima", () => {
    expect(toMessagesPage([msg(9), msg(8), msg(7)], 3).nextBeforeSeq).toBe(7);
  });

  it("pagina non piena: nessun cursore, la storia è finita", () => {
    expect(toMessagesPage([msg(9), msg(8)], 3).nextBeforeSeq).toBeNull();
    expect(toMessagesPage([], 3).nextBeforeSeq).toBeNull();
  });

  it("seq bigint come stringa viene normalizzata", () => {
    const page = toMessagesPage([msg("12" as unknown as number), msg("11" as unknown as number)], 2);

    expect(page.messages.map((m) => m.seq)).toEqual([11, 12]);
    expect(page.nextBeforeSeq).toBe(11);
  });

  it("senza seq non si inventa un cursore", () => {
    expect(toMessagesPage([msg(undefined, { message_id: "a" })], 1).nextBeforeSeq).toBeNull();
  });
});

describe("getOlderPageParam", () => {
  it("passa il cursore alla pagina più vecchia; senza cursore la query si ferma", () => {
    expect(getOlderPageParam({ messages: [], nextBeforeSeq: 7 })).toBe(7);
    expect(getOlderPageParam({ messages: [], nextBeforeSeq: null })).toBeUndefined();
  });
});

describe("mergeTimelinePages", () => {
  it("unisce pagina recente e pagine più vecchie in ordine di seq", () => {
    const newest = { messages: [msg(8), msg(9)] };
    const older = { messages: [msg(6), msg(7)] };

    expect(mergeTimelinePages([newest, older]).map((m) => m.seq)).toEqual([6, 7, 8, 9]);
  });

  it("dopo un refetch i confini si spostano: nessun duplicato e nessun buco", () => {
    // Arrivato il messaggio 10: la prima pagina ora è 8..10, la seconda 6..7 e un 8 residuo.
    const pages = [{ messages: [msg(8), msg(9), msg(10)] }, { messages: [msg(6), msg(7), msg(8)] }];

    expect(mergeTimelinePages(pages).map((m) => m.seq)).toEqual([6, 7, 8, 9, 10]);
  });

  it("a parità di id vince la copia della pagina più recente", () => {
    const fresh = msg(8, { body: "modificato" });
    const stale = msg(8, { body: "vecchio" });

    expect(mergeTimelinePages([{ messages: [fresh] }, { messages: [stale] }])[0].body).toBe("modificato");
  });

  it("senza pagine restituisce una lista vuota", () => {
    expect(mergeTimelinePages(undefined)).toEqual([]);
    expect(selectTimelineMessages({ pages: [] })).toEqual([]);
  });
});

describe("clampPageLimit", () => {
  it("default 50, tetto 100, mai valori non validi", () => {
    expect(clampPageLimit(undefined)).toBe(CONVERSATION_PAGE_SIZE);
    expect(clampPageLimit(0)).toBe(CONVERSATION_PAGE_SIZE);
    expect(clampPageLimit(Number.NaN)).toBe(CONVERSATION_PAGE_SIZE);
    expect(clampPageLimit(30)).toBe(30);
    expect(clampPageLimit(500)).toBe(CONVERSATION_PAGE_MAX);
  });
});
