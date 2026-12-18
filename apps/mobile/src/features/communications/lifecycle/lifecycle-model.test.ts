/**
 * DAS-REV-39 — derivazioni del lifecycle: significatività della prima bozza
 * (§11), confronto dei campi per l'autosave (§12), ripresa nel form (§11,
 * §25), microstato (§12), classificazione degli esiti di comando (§13, §18) e
 * fallimento programmato (§22).
 */
import { describe, expect, it } from "vitest";

import { CommunicationsError, toCommunicationsError } from "../communications-service";
import type { CommunicationEditor } from "../communications-types";
import {
  audienceOfIntent,
  commandFailureMessage,
  commandFailureOf,
  draftAttachmentIds,
  editorToForm,
  failureEditStep,
  failureReason,
  fieldsKey,
  fieldsOfEditor,
  intentHasUnavailable,
  isSignificant,
  normalizeAudience,
  saveMicrostate,
  type DraftFields,
} from "./lifecycle-model";

const fields = (patch: Partial<DraftFields> = {}): DraftFields => ({
  attachmentIds: [],
  audience: { mode: null, personIds: [], teamIds: [] },
  body: "",
  shareable: false,
  title: "",
  ...patch,
});

const editor = (patch: Partial<CommunicationEditor> = {}): CommunicationEditor => ({
  attachments: [],
  audience: { mode: null, personIds: [], persons: [], teamIds: [], teams: [] },
  body: "",
  clubId: "club-1",
  communicationId: "d1",
  failure: null,
  scheduledAt: null,
  scheduledTimezone: null,
  shareable: false,
  status: "draft",
  title: "",
  updatedAt: "2026-12-18T10:00:00Z",
  version: 3,
  ...patch,
});

describe("prima bozza significativa (§11, QA-009, QA-010)", () => {
  it("campi vuoti, spazi e a capo non sono un contenuto", () => {
    expect(isSignificant(fields())).toBe(false);
    expect(isSignificant(fields({ body: "  \n\t ", title: "   " }))).toBe(false);
    /* Una selezione annullata (nessun team, nessuna persona) non cambia l'audience. */
    expect(isSignificant(fields({ audience: { mode: "selected", personIds: [], teamIds: [] } }))).toBe(false);
  });

  it("titolo o corpo reali, allegato, audience scelta, policy cambiata sì", () => {
    expect(isSignificant(fields({ title: "Riunione" }))).toBe(true);
    expect(isSignificant(fields({ body: "Ci incontriamo" }))).toBe(true);
    expect(isSignificant(fields({ attachmentIds: ["a1"] }))).toBe(true);
    expect(isSignificant(fields({ audience: { mode: "society", personIds: [], teamIds: [] } }))).toBe(true);
    expect(isSignificant(fields({ audience: { mode: "selected", personIds: [], teamIds: ["prima"] } }))).toBe(true);
    expect(isSignificant(fields({ shareable: true }))).toBe(true);
  });
});

describe("chiave dei campi per l'autosave (§12)", () => {
  it("spazi finali e ordine degli id non producono un nuovo salvataggio", () => {
    expect(fieldsKey(fields({ body: "Corpo \n", title: " Titolo " }))).toBe(fieldsKey(fields({ body: "Corpo", title: "Titolo" })));
    expect(
      fieldsKey(fields({ audience: { mode: "selected", personIds: ["b", "a", "a"], teamIds: ["y", "x"] } })),
    ).toBe(fieldsKey(fields({ audience: { mode: "selected", personIds: ["a", "b"], teamIds: ["x", "y"] } })));
  });

  it("un cambio vero sì: testo, allegati (e il loro ordine), policy, audience", () => {
    const base = fieldsKey(fields({ attachmentIds: ["a1", "a2"], title: "T" }));

    expect(fieldsKey(fields({ attachmentIds: ["a2", "a1"], title: "T" }))).not.toBe(base);
    expect(fieldsKey(fields({ attachmentIds: ["a1", "a2"], title: "T2" }))).not.toBe(base);
    expect(fieldsKey(fields({ attachmentIds: ["a1", "a2"], shareable: true, title: "T" }))).not.toBe(base);
  });

  it("Tutta la Società: le scelte granulari tenute in memoria non entrano nella definizione salvata", () => {
    expect(normalizeAudience({ mode: "society", personIds: ["p1"], teamIds: ["t1"] })).toEqual({
      mode: "society",
      personIds: [],
      teamIds: [],
    });
    expect(audienceOfIntent({ mode: "selected", personIds: [], teamIds: [] })).toEqual({ mode: null, personIds: [], teamIds: [] });
  });

  it("la proiezione del server e i campi del form producono la stessa chiave se il contenuto è lo stesso", () => {
    const projection = editor({
      attachments: [{ assetId: "a1", fileName: "f.pdf", isAvailable: true, mimeType: "application/pdf", sizeBytes: 1, storagePath: "" }],
      audience: { mode: "selected", personIds: [], persons: [], teamIds: ["prima"], teams: [{ teamId: "prima", teamName: "Prima squadra" }] },
      body: "Corpo",
      shareable: true,
      title: "Titolo",
    });

    expect(fieldsKey(fieldsOfEditor(projection))).toBe(
      fieldsKey(
        fields({
          attachmentIds: ["a1"],
          audience: { mode: "selected", personIds: [], teamIds: ["prima"] },
          body: "Corpo",
          shareable: true,
          title: "Titolo",
        }),
      ),
    );
  });
});

describe("ripresa e duplicata nel form (§11, §25, screen 02, 13)", () => {
  it("riporta titolo, corpo, policy, audience e allegati; «Salvata» è già vera", () => {
    const form = editorToForm(
      editor({
        attachments: [{ assetId: "a1", fileName: "Programma allenamento.pdf", isAvailable: true, mimeType: "application/pdf", sizeBytes: 245760, storagePath: "" }],
        audience: { mode: "selected", personIds: ["p1"], persons: [], teamIds: ["prima"], teams: [] },
        body: "L'allenamento di domani è anticipato.",
        title: "Convocazione allenamento",
      }),
    );

    expect(form).toMatchObject({
      body: "L'allenamento di domani è anticipato.",
      intent: { mode: "selected", personIds: ["p1"], teamIds: ["prima"] },
      shareable: false,
      title: "Convocazione allenamento",
    });
    expect(form.attachments[0]).toMatchObject({
      assetId: "a1",
      error: null,
      fileName: "Programma allenamento.pdf",
      sizeBytes: 245760,
      status: "ready",
      uploaded: { assetId: "a1" },
    });
  });

  it("un allegato non più disponibile resta visibile in errore: testo recuperabile, invio bloccato (QA-018)", () => {
    const form = editorToForm(
      editor({ attachments: [{ assetId: "a9", fileName: "vecchio.pdf", isAvailable: false, mimeType: "application/pdf", sizeBytes: 10, storagePath: "" }] }),
    );

    expect(form.attachments[0]).toMatchObject({ error: "Allegato non più disponibile. Rimuovilo per continuare.", status: "error", uploaded: null });
  });

  it("gli allegati della bozza: pronti e già referenziati dal server; non gli upload locali in corso o falliti", () => {
    const server = editorToForm(
      editor({
        attachments: [
          { assetId: "a1", fileName: "a.pdf", isAvailable: true, mimeType: "application/pdf", sizeBytes: 1, storagePath: "" },
          { assetId: "a2", fileName: "b.pdf", isAvailable: false, mimeType: "application/pdf", sizeBytes: 1, storagePath: "" },
        ],
      }),
    ).attachments;
    const local = { error: null, fileName: "c.pdf", mimeType: "application/pdf", sizeBytes: 1, uploaded: null, uri: "file:///c.pdf" };

    /* L'allegato non più disponibile non sparisce da solo: lo toglie l'utente. */
    expect(draftAttachmentIds(server)).toEqual(["a1", "a2"]);
    expect(
      draftAttachmentIds([
        ...server,
        { ...local, assetId: "u1", status: "uploading" },
        { ...local, assetId: "u2", error: "Caricamento non riuscito.", status: "error" },
      ]),
    ).toEqual(["a1", "a2"]);
    /* Una bozza appena ripresa non risulta «da salvare»: stessi campi di quelli del server. */
    expect(fieldsKey(fieldsOfEditor(editor({ attachments: [{ assetId: "a1", fileName: "a.pdf", isAvailable: true, mimeType: "application/pdf", sizeBytes: 1, storagePath: "" }, { assetId: "a2", fileName: "b.pdf", isAvailable: false, mimeType: "application/pdf", sizeBytes: 1, storagePath: "" }] })))).toBe(
      fieldsKey(fields({ attachmentIds: draftAttachmentIds(server) })),
    );
  });

  it("nessuna audience scelta → intento vuoto, non «Tutta la Società»", () => {
    expect(editorToForm(editor()).intent).toEqual({ mode: "selected", personIds: [], teamIds: [] });
  });

  it("squadre/persone non più disponibili: si rilevano nell'intento, senza toglierle", () => {
    const intent = { mode: "selected" as const, personIds: ["p1", "p2"], teamIds: ["t1"] };

    expect(intentHasUnavailable(intent, { unavailablePersonIds: ["p2"], unavailableTeamIds: [] })).toBe(true);
    expect(intentHasUnavailable(intent, { unavailablePersonIds: [], unavailableTeamIds: ["t1"] })).toBe(true);
    expect(intentHasUnavailable(intent, { unavailablePersonIds: ["zz"], unavailableTeamIds: [] })).toBe(false);
    expect(intent.personIds).toEqual(["p1", "p2"]);
  });
});

describe("microstato di salvataggio (§12, §31)", () => {
  it("«Salvataggio…» e «Salvata» senza «Riprova»; gli errori con «Riprova»", () => {
    expect(saveMicrostate("saving")).toEqual({ retry: false, text: "Salvataggio…", tone: "muted" });
    expect(saveMicrostate("saved")).toEqual({ retry: false, text: "Salvata", tone: "muted" });
    expect(saveMicrostate("error")).toEqual({ retry: true, text: "Non è stato possibile salvare le modifiche. Riprova.", tone: "error" });
    expect(saveMicrostate("offline")?.retry).toBe(true);
  });

  it("niente microstato per idle, conflitto, permesso perso, terminale: li dicono banner e schermate", () => {
    for (const status of ["idle", "conflict", "denied", "terminal"] as const) {
      expect(saveMicrostate(status)).toBeNull();
    }
  });
});

describe("esiti dei comandi (§13, §18, §22)", () => {
  const failure = (message: string) => commandFailureOf(toCommunicationsError({ message }));

  it("mappa i codici del contratto sugli esiti di prodotto", () => {
    expect(failure("COMMUNICATION_VERSION_CONFLICT")).toEqual({ kind: "conflict" });
    expect(failure("COMMUNICATION_INVALID_STATE:sent")).toEqual({ kind: "sent" });
    expect(failure("COMMUNICATION_INVALID_STATE:deleted")).toEqual({ kind: "deleted" });
    expect(failure("COMMUNICATION_INVALID_STATE:scheduled")).toEqual({ kind: "state", state: "scheduled" });
    expect(failure("COMMUNICATIONS_FORBIDDEN")).toEqual({ kind: "revoked" });
    expect(failure("COMMUNICATION_UNAVAILABLE")).toEqual({ kind: "unavailable" });
    expect(failure("COMMUNICATION_AUDIENCE_EMPTY")).toEqual({ kind: "audience_empty" });
    expect(failure("COMMUNICATION_AUDIENCE_UNAVAILABLE")).toEqual({ kind: "audience_unavailable" });
    expect(failure("COMMUNICATION_SCHEDULE_INVALID:in_past")).toEqual({ kind: "schedule", reason: "in_past" });
    expect(failure("COMMUNICATION_SCHEDULE_INVALID:nonexistent")).toEqual({ kind: "schedule", reason: "nonexistent" });
    expect(failure("COMMUNICATION_INVALID:title_too_long")).toEqual({ kind: "content" });
  });

  it("COMMUNICATION_INVALID_STATE non si confonde con COMMUNICATION_INVALID (campo di contenuto)", () => {
    expect(toCommunicationsError({ message: "COMMUNICATION_INVALID_STATE:sent" })).toMatchObject({ code: "INVALID_STATE", detail: "sent" });
    expect(toCommunicationsError({ message: "COMMUNICATION_INVALID:body_required" })).toMatchObject({ code: "INVALID", detail: "body_required" });
  });

  it("rete e risposte sconosciute sono «incerte», mai un fallimento dichiarato", () => {
    expect(commandFailureOf(new CommunicationsError("NETWORK"))).toEqual({ kind: "uncertain" });
    expect(commandFailureOf(new CommunicationsError("UNKNOWN"))).toEqual({ kind: "uncertain" });
  });

  it("copy dell'esito reale: già inviata, eliminata, cambiata, permessi, zero destinatari", () => {
    expect(commandFailureMessage({ kind: "sent" })).toBe("La comunicazione è stata già inviata.");
    expect(commandFailureMessage({ kind: "deleted" })).toBe("La comunicazione è stata eliminata.");
    expect(commandFailureMessage({ kind: "conflict" })).toBe("La comunicazione è cambiata. Controlla e riprova.");
    expect(commandFailureMessage({ kind: "revoked" })).toBe("Non hai più i permessi per inviare questa comunicazione.");
    expect(commandFailureMessage({ kind: "audience_empty" })).toBe("Non ci sono destinatari disponibili per questa comunicazione.");
  });
});

describe("fallimento programmato (§22, screen 09)", () => {
  it("un motivo leggibile, senza permission key né id; il generico non aggiunge nulla", () => {
    expect(failureReason({ code: "audience_empty", failedAt: "x" })).toBe("Non ci sono destinatari disponibili per questa comunicazione.");
    expect(failureReason({ code: "forbidden", failedAt: "x" })).toBe("Non hai più i permessi per inviare questa comunicazione.");
    expect(failureReason({ code: "attachment_invalid", failedAt: "x" })).toBe("Un allegato non è più disponibile.");
    expect(failureReason({ code: "internal_error", failedAt: "x" })).toBeNull();
  });

  it("«Modifica» porta ai destinatari se il motivo è l'audience", () => {
    expect(failureEditStep({ code: "audience_empty", failedAt: "x" })).toBe(2);
    expect(failureEditStep({ code: "audience_unavailable", failedAt: "x" })).toBe(2);
    expect(failureEditStep({ code: "attachment_invalid", failedAt: "x" })).toBe(1);
    expect(failureEditStep(null)).toBe(1);
  });
});
