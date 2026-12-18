/**
 * DAS-REV-36 — derivazioni pure: date da published_at (§8, §14), etichette dei
 * riepiloghi (§20), allegati (§21), stato monotono (§17) e stati di pagina (§24).
 */
import { describe, expect, it } from "vitest";

import {
  applyReadToPages,
  attachmentAccessibilityLabel,
  attachmentMeta,
  centerBodyState,
  formatFileSize,
  formatInboxDate,
  formatSentLabel,
  inboxBodyState,
  monotonicReadAt,
  nextCursorOf,
  readsSummary,
  rowAccessibilityLabel,
  sharingLabel,
  societyRowMeta,
  tabCounterValue,
  uniqueCommunications,
} from "./communications-presentation";

/** Orologio di test: 18 dicembre 2026, 15:00 locali. */
const NOW = new Date(2026, 11, 18, 15, 0, 0);
const at = (y: number, m: number, d: number, h: number, min: number) => new Date(y, m, d, h, min).toISOString();

describe("date della Communication (§8, screen 01-04)", () => {
  it("Inbox: Oggi / Ieri / giorno e mese, sempre con l'ora", () => {
    expect(formatInboxDate(at(2026, 11, 18, 14, 32), NOW)).toBe("Oggi · 14:32");
    expect(formatInboxDate(at(2026, 11, 17, 18, 10), NOW)).toBe("Ieri · 18:10");
    expect(formatInboxDate(at(2026, 7, 12, 9, 15), NOW)).toBe("12 ago · 09:15");
    expect(formatInboxDate(at(2025, 7, 12, 9, 15), NOW)).toBe("12 ago 2025 · 09:15");
  });

  it("Centro e dettaglio admin: «Inviata oggi alle 14:32», «Inviata il 12 ago»", () => {
    expect(formatSentLabel(at(2026, 11, 18, 14, 32), NOW)).toBe("Inviata oggi alle 14:32");
    expect(formatSentLabel(at(2026, 11, 17, 18, 10), NOW)).toBe("Inviata ieri alle 18:10");
    expect(formatSentLabel(at(2026, 7, 12, 9, 15), NOW)).toBe("Inviata il 12 ago");
    expect(formatSentLabel(at(2026, 7, 5, 10, 0), NOW)).toBe("Inviata il 5 ago");
  });

  it("una data non valida non diventa una data inventata", () => {
    expect(formatInboxDate("non-una-data", NOW)).toBe("");
    expect(formatSentLabel("", NOW)).toBe("");
  });
});

describe("riepiloghi amministrativi (§19, §20)", () => {
  it("riga del Centro: audience storica + destinatari", () => {
    expect(societyRowMeta("Prima squadra", 26)).toBe("Prima squadra · 26 destinatari");
    expect(societyRowMeta("Tutta la Società", 84)).toBe("Tutta la Società · 84 destinatari");
    expect(societyRowMeta("  ", 1)).toBe("1 destinatario");
  });

  it("Letture «19 di 26», nessuna percentuale", () => {
    expect(readsSummary(19, 26)).toBe("19 di 26");
  });

  it("Condivisione è solo display di shareable", () => {
    expect(sharingLabel(false)).toBe("Non consentita");
    expect(sharingLabel(true)).toBe("Consentita");
  });
});

describe("allegati (§21, §25)", () => {
  it("«PDF · 240 KB» dalla fixture del PNG", () => {
    expect(attachmentMeta("application/pdf", "Programma allenamento.pdf", 245760)).toBe("PDF · 240 KB");
  });

  it("tipo dall'estensione quando il MIME non è noto, senza inventarlo", () => {
    expect(attachmentMeta("application/octet-stream", "verbale.docx", 2048)).toBe("DOCX · 2 KB");
    expect(attachmentMeta("", "senza-estensione", 10)).toBe("File · 10 B");
  });

  it("dimensioni grandi e valori incoerenti", () => {
    expect(formatFileSize(1572864)).toBe("1,5 MB");
    expect(formatFileSize(-1)).toBe("");
    expect(formatFileSize(Number.NaN)).toBe("");
  });

  it("lo screen reader sente nome, tipo, dimensione e disponibilità", () => {
    expect(
      attachmentAccessibilityLabel({
        fileName: "Programma allenamento.pdf",
        isAvailable: false,
        mimeType: "application/pdf",
        sizeBytes: 245760,
      }),
    ).toBe("Programma allenamento.pdf, PDF · 240 KB. Allegato non disponibile");
  });
});

describe("riga Inbox e counter (§15, §18, §25)", () => {
  it("lo stato non letto è annunciato a parole, non solo col punto blu", () => {
    const label = rowAccessibilityLabel(
      {
        isUnread: true,
        preview: "Domani l'allenamento è anticipato",
        publishedAt: at(2026, 11, 18, 14, 32),
        societyName: "AC Como",
        title: "Convocazione allenamento",
      },
      NOW,
    );

    expect(label).toBe("AC Como. Convocazione allenamento. Non letta. Oggi alle 14:32. Domani l'allenamento è anticipato");
  });

  it("counter della tab: assente con zero o ignoto, mai una pill 0", () => {
    expect(tabCounterValue(2)).toBe(2);
    expect(tabCounterValue(0)).toBeNull();
    expect(tabCounterValue(undefined)).toBeNull();
    expect(tabCounterValue(null)).toBeNull();
  });
});

describe("lettura monotona e cache (§17, §23)", () => {
  it("una risposta tardiva con read_at null non riporta a non letta", () => {
    expect(monotonicReadAt("2026-12-18T10:00:00Z", null)).toBe("2026-12-18T10:00:00Z");
    expect(monotonicReadAt(null, "2026-12-18T10:00:00Z")).toBe("2026-12-18T10:00:00Z");
    expect(monotonicReadAt("2026-12-18T10:00:00Z", "2026-12-18T11:00:00Z")).toBe("2026-12-18T10:00:00Z");
    expect(monotonicReadAt(undefined, null)).toBeNull();
  });

  const rows = [
    { communicationId: "c1", readAt: null as string | null },
    { communicationId: "c2", readAt: null as string | null },
  ];

  it("Tutte: la riga letta resta al suo posto (una lettura non sposta in testa)", () => {
    const [page] = applyReadToPages([{ hasMore: false, items: rows }], "c1", "2026-12-18T10:00:00Z", "all");

    expect(page.items.map((item) => item.communicationId)).toEqual(["c1", "c2"]);
    expect(page.items[0].readAt).toBe("2026-12-18T10:00:00Z");
  });

  it("Non lette: la riga letta esce, le altre restano (screen 05)", () => {
    const [page] = applyReadToPages([{ hasMore: false, items: rows }], "c1", "2026-12-18T10:00:00Z", "unread");

    expect(page.items.map((item) => item.communicationId)).toEqual(["c2"]);
  });
});

describe("paginazione (§22)", () => {
  it("cursore = ultima riga; nessun cursore quando la pagina è l'ultima", () => {
    const items = [
      { communicationId: "c1", publishedAt: "2026-12-18T10:00:00Z" },
      { communicationId: "c2", publishedAt: "2026-12-17T10:00:00Z" },
    ];

    expect(nextCursorOf({ hasMore: true, items })).toEqual({
      beforeId: "c2",
      beforePublishedAt: "2026-12-17T10:00:00Z",
    });
    expect(nextCursorOf({ hasMore: false, items })).toBeUndefined();
  });

  it("deduplica fra pagine", () => {
    expect(
      uniqueCommunications([{ communicationId: "a" }, { communicationId: "b" }, { communicationId: "a" }]).map(
        (row) => row.communicationId,
      ),
    ).toEqual(["a", "b"]);
  });
});

describe("stati di pagina (§24)", () => {
  const base = { filter: "all" as const, hasData: true, isError: false, isLoading: false, query: "", rowCount: 0 };

  it("vuoto reale, Non lette vuoto e ricerca senza risultati sono distinti", () => {
    expect(inboxBodyState(base)).toBe("empty");
    expect(inboxBodyState({ ...base, filter: "unread" })).toBe("unread_empty");
    expect(inboxBodyState({ ...base, filter: "unread", query: "zzz" })).toBe("search_empty");
  });

  it("errore senza dati non è un vuoto; con dati in cache resta la lista", () => {
    expect(inboxBodyState({ ...base, hasData: false, isError: true })).toBe("error");
    expect(inboxBodyState({ ...base, hasData: false, isLoading: true })).toBe("loading");
    expect(inboxBodyState({ ...base, isError: true, rowCount: 3 })).toBe("list");
  });

  it("Centro: stessi principi", () => {
    expect(centerBodyState({ hasData: false, isError: true, query: "", rowCount: 0 })).toBe("error");
    expect(centerBodyState({ hasData: true, isError: false, query: "", rowCount: 0 })).toBe("empty");
    expect(centerBodyState({ hasData: true, isError: false, query: "x", rowCount: 0 })).toBe("search_empty");
  });
});
