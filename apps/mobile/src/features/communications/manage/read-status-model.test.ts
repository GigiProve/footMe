/**
 * Modello dello Stato lettura (DAS-REV-38 §10, §11, §27): sezioni, label di
 * lettura, deduplica e stati del corpo. Tutto con un `now` iniettato.
 */
import { describe, expect, it } from "vitest";

import type { ReadStatusPage, ReadStatusRow } from "../communications-types";
import {
  buildReadStatusItems,
  filteredOf,
  readAtLabel,
  readAtLines,
  readStatusBodyState,
  readStatusProfileHref,
  rowAccessibilityLabel,
  rowStatusLabel,
  summaryOf,
  uniqueReadRows,
} from "./read-status-model";

const NOW = new Date(2026, 11, 18, 15, 45);
const at = (hours: number, minutes: number, dayOffset = 0) =>
  new Date(2026, 11, 18 + dayOffset, hours, minutes).toISOString();

const person = (patch: Partial<ReadStatusRow> & { profileId: string }): ReadStatusRow => ({
  avatarUrl: null,
  fullName: patch.profileId,
  profileOpenable: false,
  readAt: null,
  roleLabel: null,
  teamLabel: null,
  ...patch,
});

describe("etichette di lettura", () => {
  it("oggi e ieri con l'orario, altrimenti la data", () => {
    expect(readAtLabel(at(15, 38), NOW)).toBe("Letta oggi alle 15:38");
    expect(readAtLabel(at(9, 10, -1), NOW)).toBe("Letta ieri alle 09:10");
    expect(readAtLabel(at(9, 10, -10), NOW)).toBe("Letta il 8 dic");
    expect(readAtLabel("non-una-data", NOW)).toBe("");
  });

  it("su due righe come nel PNG: «Letta oggi» / «alle 15:38»", () => {
    expect(readAtLines(at(15, 38), NOW)).toEqual(["Letta oggi", "alle 15:38"]);
    expect(readAtLines(at(9, 10, -10), NOW)).toEqual(["Letta il 8 dic"]);
    expect(readAtLines("non-una-data", NOW)).toEqual([]);
  });

  it("Non letta non ha timestamp e lo stato è nel testo", () => {
    expect(rowStatusLabel({ readAt: null }, NOW)).toBe("Non letta");
    expect(rowStatusLabel({ readAt: at(15, 38) }, NOW)).toBe("Letta oggi alle 15:38");
  });

  it("label di riga: nome, ruolo · squadra, stato", () => {
    expect(
      rowAccessibilityLabel(
        person({ fullName: "Mario Rossi", profileId: "m", readAt: at(15, 38), roleLabel: "Calciatore", teamLabel: "Prima squadra" }),
        NOW,
      ),
    ).toBe("Mario Rossi, Calciatore · Prima squadra, Letta oggi alle 15:38");
    expect(rowAccessibilityLabel(person({ fullName: "Andrea Neri", profileId: "a", roleLabel: "Direttore sportivo" }), NOW)).toBe(
      "Andrea Neri, Direttore sportivo, Non letta",
    );
  });
});

describe("sezioni (§10)", () => {
  const rows = [
    person({ profileId: "r1", readAt: at(15, 38) }),
    person({ profileId: "r2", readAt: at(15, 24) }),
    person({ profileId: "u1" }),
  ];

  it("Tutti: intestazioni con i count del server, non con le righe caricate", () => {
    const items = buildReadStatusItems({ filter: "all", filtered: { read: 19, total: 26, unread: 7 }, rows });

    expect(items.map((item) => (item.kind === "section" ? `${item.section}:${item.count}` : item.row.profileId))).toEqual([
      "read:19",
      "r1",
      "r2",
      "unread:7",
      "u1",
    ]);
  });

  it("la sezione Lette prosegue con la pagina successiva senza un'altra intestazione", () => {
    const first = buildReadStatusItems({ filter: "all", filtered: { read: 19, total: 26, unread: 7 }, rows: rows.slice(0, 2) });
    const next = buildReadStatusItems({ filter: "all", filtered: { read: 19, total: 26, unread: 7 }, rows });

    expect(first.filter((item) => item.kind === "section")).toHaveLength(1);
    expect(next.filter((item) => item.kind === "section")).toHaveLength(2);
  });

  it("nessuna linea sopra la prima riga della lista o di una sezione", () => {
    const items = buildReadStatusItems({ filter: "all", filtered: { read: 2, total: 3, unread: 1 }, rows });
    const dividers = items.map((item) => (item.kind === "person" ? item.showDivider : null));

    expect(dividers).toEqual([null, false, true, null, false]);
  });

  it("con Lette o Non lette niente intestazione", () => {
    expect(buildReadStatusItems({ filter: "read", filtered: { read: 2, total: 2, unread: 0 }, rows: rows.slice(0, 2) }).every((item) => item.kind === "person")).toBe(true);
    expect(buildReadStatusItems({ filter: "unread", filtered: { read: 0, total: 1, unread: 1 }, rows: rows.slice(2) }).every((item) => item.kind === "person")).toBe(true);
  });

  it("una sezione senza righe non ha intestazione (mai «Lette · 0»)", () => {
    const items = buildReadStatusItems({ filter: "all", filtered: { read: 0, total: 1, unread: 1 }, rows: rows.slice(2) });

    expect(items.filter((item) => item.kind === "section")).toHaveLength(1);
  });
});

describe("aggregati e righe", () => {
  const page = (patch: Partial<ReadStatusPage>): ReadStatusPage => ({
    filtered: { read: 1, total: 1, unread: 0 },
    items: [],
    nextCursor: null,
    summary: { readCount: 19, recipientCount: 26, unreadCount: 7, version: "v1" },
    ...patch,
  });

  it("summary e count filtrati sono quelli della prima pagina del server", () => {
    const pages = [page({}), page({ summary: { readCount: 0, recipientCount: 0, unreadCount: 0, version: "x" } })];

    expect(summaryOf(pages)?.readCount).toBe(19);
    expect(filteredOf(pages)?.total).toBe(1);
    expect(summaryOf(undefined)).toBeNull();
  });

  it("deduplica per profilo fra le pagine", () => {
    const rows = uniqueReadRows([person({ profileId: "a" }), person({ profileId: "b" }), person({ profileId: "a", readAt: at(15, 0) })]);

    expect(rows.map((row) => row.profileId)).toEqual(["a", "b"]);
    expect(rows[0].readAt).toBeNull();
  });

  it("profilo canonico", () => {
    expect(readStatusProfileHref("p 1")).toBe("/profile/p%201");
  });
});

describe("stato del corpo (§27)", () => {
  const base = { denied: false, filter: "all" as const, hasData: true, isError: false, query: "", rowCount: 3 };

  it("accesso negato prevale su tutto", () => {
    expect(readStatusBodyState({ ...base, denied: true })).toBe("denied");
  });

  it("senza dati: skeleton alla prima apertura, errore iniziale solo nella vista predefinita", () => {
    expect(readStatusBodyState({ ...base, hasData: false, rowCount: 0 })).toBe("loading");
    expect(readStatusBodyState({ ...base, hasData: false, isError: true, rowCount: 0 })).toBe("initial_error");
    expect(readStatusBodyState({ ...base, filter: "unread", hasData: false, isError: true, rowCount: 0 })).toBe("query_error");
    expect(readStatusBodyState({ ...base, hasData: false, isError: true, query: "and", rowCount: 0 })).toBe("query_error");
  });

  it("con dati un errore non cambia il corpo: si vede la lista", () => {
    expect(readStatusBodyState({ ...base, isError: true })).toBe("list");
  });

  it("vuoti distinti: ricerca, Lette, Non lette", () => {
    expect(readStatusBodyState({ ...base, query: "zzz", rowCount: 0 })).toBe("no_results");
    expect(readStatusBodyState({ ...base, filter: "read", rowCount: 0 })).toBe("empty_read");
    expect(readStatusBodyState({ ...base, filter: "unread", rowCount: 0 })).toBe("empty_unread");
    expect(readStatusBodyState({ ...base, filter: "unread", query: "zzz", rowCount: 0 })).toBe("no_results");
  });
});
