/**
 * DAS-REV-37 — derivazioni pure del composer: stessa normalizzazione e
 * stesso conteggio del server (§10), provenienza delle scelte (§14),
 * conferma legata al set (§19), chiave idempotente (§21), esiti (§23).
 */
import { describe, expect, it } from "vitest";

import { CommunicationsError } from "../communications-service";
import type { AudiencePreview, CommunicationLimits } from "../communications-types";
import {
  EMPTY_INTENT,
  attachmentsGate,
  audienceTypeOf,
  bodyIssue,
  charCount,
  cleanBody,
  cleanTitle,
  hasMeaningfulDraft,
  isDuplicatePick,
  payloadIntent,
  previewChanged,
  rejectedAttachmentId,
  sendFailureOf,
  sendSignature,
  setWholeSociety,
  showCounter,
  stepSummaryLine,
  titleIssue,
  togglePerson,
  toggleTeam,
  unavailableNotice,
  withoutUnavailable,
  type ComposeAttachment,
} from "./communication-compose-model";

const LIMITS: CommunicationLimits = {
  attachmentMax: 10,
  attachmentMaxBytes: 20 * 1024 * 1024,
  attachmentMimeTypes: ["application/pdf"],
  bodyMax: 5000,
  titleMax: 140,
};

const preview = (patch: Partial<AudiencePreview> = {}): AudiencePreview => ({
  extraCount: 2,
  label: "Prima squadra + 2 persone",
  recipientCount: 26,
  teamCount: 1,
  token: "t26",
  unavailablePersonIds: [],
  unavailableTeamIds: [],
  ...patch,
});

describe("testo (§10, QA-011, QA-012)", () => {
  it("normalizza CRLF, toglie i controlli, rifila i bordi, preserva paragrafi e spazi interni", () => {
    expect(cleanBody("\r\n  Riga 1\r\nRiga  2\r\n\r\nParagrafo\u0007  \n")).toBe("Riga 1\nRiga  2\n\nParagrafo");
    expect(cleanTitle(" Convocazione\nallenamento\t ")).toBe("Convocazione allenamento");
  });

  it("conta code point come char_length: emoji = 1, combinante = 2, mai byte", () => {
    expect(charCount("⚽⚽")).toBe(2);
    expect(charCount("e\u0301")).toBe(2);
    expect(titleIssue("⚽".repeat(140), LIMITS)).toBeNull();
    expect(titleIssue("⚽".repeat(141), LIMITS)).toBe("too_long");
  });

  it("vuoto o solo spazi = obbligatorio; oltre il limite = troppo lungo", () => {
    expect(titleIssue("   \n", LIMITS)).toBe("required");
    expect(bodyIssue("", LIMITS)).toBe("required");
    expect(bodyIssue("x".repeat(5001), LIMITS)).toBe("too_long");
    expect(bodyIssue("x".repeat(5000), LIMITS)).toBeNull();
  });

  it("contatore discreto: col focus o vicino al limite", () => {
    expect(showCounter("breve", 140, false)).toBe(false);
    expect(showCounter("breve", 140, true)).toBe(true);
    expect(showCounter("x".repeat(112), 140, false)).toBe(true);
  });
});

describe("audience e provenienza (§14, QA-024, QA-034, QA-035)", () => {
  it("squadre e persone sono intenti separati: togliere la squadra non tocca le scelte manuali", () => {
    const manual = togglePerson(EMPTY_INTENT, "mario");
    const withTeam = toggleTeam(manual, "prima");
    const withoutTeam = toggleTeam(withTeam, "prima");

    expect(withTeam).toEqual({ mode: "selected", personIds: ["mario"], teamIds: ["prima"] });
    expect(withoutTeam.personIds).toEqual(["mario"]);
  });

  it("una persona solo derivata non diventa una scelta esplicita togliendo la squadra", () => {
    expect(toggleTeam(toggleTeam(EMPTY_INTENT, "prima"), "prima").personIds).toEqual([]);
  });

  it("Tutta la Società è esclusiva: il payload non porta criteri granulari nascosti", () => {
    const granular = togglePerson(toggleTeam(EMPTY_INTENT, "prima"), "andrea");
    const society = setWholeSociety(granular, true);

    expect(payloadIntent(society)).toEqual({ mode: "society", personIds: [], teamIds: [] });
    /* Disattivata, le scelte precedenti tornano (il server le rivalida). */
    expect(payloadIntent(setWholeSociety(society, false))).toEqual({
      mode: "selected",
      personIds: ["andrea"],
      teamIds: ["prima"],
    });
  });

  it("payload ordinato e senza duplicati", () => {
    expect(payloadIntent({ mode: "selected", personIds: ["b", "a", "b"], teamIds: ["z", "y"] })).toEqual({
      mode: "selected",
      personIds: ["a", "b"],
      teamIds: ["y", "z"],
    });
  });

  it("elementi non più disponibili escono dalla selezione, con la copy giusta", () => {
    const intent = { mode: "selected" as const, personIds: ["andrea", "paolo"], teamIds: ["prima"] };
    const changed = preview({ unavailablePersonIds: ["paolo"] });

    expect(withoutUnavailable(intent, changed).personIds).toEqual(["andrea"]);
    expect(unavailableNotice(changed)).toBe(
      "I destinatari sono stati aggiornati perché alcune persone non sono più disponibili.",
    );
    expect(withoutUnavailable(intent, preview())).toBe(intent);
  });

  it("«2 squadre · 2 persone aggiunte» solo con più squadre (screen 08)", () => {
    expect(stepSummaryLine(preview({ extraCount: 2, recipientCount: 51, teamCount: 2 }))).toBe(
      "2 squadre · 2 persone aggiunte",
    );
    expect(stepSummaryLine(preview({ extraCount: 1, teamCount: 3 }))).toBe("3 squadre · 1 persona aggiunta");
    expect(stepSummaryLine(preview({ teamCount: 1 }))).toBeNull();
  });

  it("tipo di audience per analytics", () => {
    expect(audienceTypeOf({ mode: "society", personIds: [], teamIds: [] })).toBe("whole_society");
    expect(audienceTypeOf({ mode: "selected", personIds: [], teamIds: ["t"] })).toBe("teams");
    expect(audienceTypeOf({ mode: "selected", personIds: ["p"], teamIds: [] })).toBe("people");
    expect(audienceTypeOf({ mode: "selected", personIds: ["p"], teamIds: ["t"] })).toBe("mixed");
  });
});

describe("conferma legata al set (§19, QA-044, QA-045, QA-047)", () => {
  it("26 → 26 con un set diverso è un cambiamento", () => {
    expect(previewChanged(preview(), preview({ token: "t26-bis" }))).toBe(true);
  });

  it("stesso token = invariato, anche se la label è cambiata", () => {
    expect(previewChanged(preview(), preview({ label: "Altra label" }))).toBe(false);
  });

  it("elementi non più disponibili invalidano la conferma", () => {
    expect(previewChanged(preview(), preview({ unavailablePersonIds: ["paolo"] }))).toBe(true);
  });
});

describe("chiave idempotente (§21, QA-063, QA-065, QA-066)", () => {
  const base = {
    attachmentIds: ["a1"],
    body: "Corpo",
    clubId: "club-1",
    intent: { mode: "selected" as const, personIds: ["andrea"], teamIds: ["prima"] },
    shareable: false,
    title: "Titolo",
    token: "t26",
  };

  it("stesso intento → stessa firma; whitespace ai bordi non conta", () => {
    expect(sendSignature(base)).toBe(sendSignature({ ...base, title: "  Titolo " }));
  });

  it("testo, file, condivisione, audience o token diversi → firma diversa", () => {
    const signature = sendSignature(base);

    expect(sendSignature({ ...base, body: "Altro" })).not.toBe(signature);
    expect(sendSignature({ ...base, attachmentIds: [] })).not.toBe(signature);
    expect(sendSignature({ ...base, shareable: true })).not.toBe(signature);
    expect(sendSignature({ ...base, intent: { ...base.intent, personIds: [] } })).not.toBe(signature);
    expect(sendSignature({ ...base, token: "t25" })).not.toBe(signature);
  });
});

describe("allegati (§11, QA-015, QA-016)", () => {
  const item = (patch: Partial<ComposeAttachment>): ComposeAttachment => ({
    assetId: "a1",
    error: null,
    fileName: "Programma allenamento.pdf",
    mimeType: "application/pdf",
    sizeBytes: 245760,
    status: "ready",
    uploaded: null,
    uri: "file:///p.pdf",
    ...patch,
  });

  it("l'invio aspetta i caricamenti e non salta un file fallito", () => {
    expect(attachmentsGate([item({})])).toBe("ready");
    expect(attachmentsGate([item({}), item({ assetId: "a2", status: "uploading" })])).toBe("uploading");
    expect(attachmentsGate([item({ status: "uploading" }), item({ assetId: "a2", status: "error" })])).toBe("failed");
  });

  it("lo stesso file scelto due volte non crea due righe", () => {
    expect(isDuplicatePick([item({})], { fileName: "x.pdf", sizeBytes: 1, uri: "file:///p.pdf" })).toBe(true);
    expect(isDuplicatePick([item({})], { fileName: "Programma allenamento.pdf", sizeBytes: 245760, uri: "other" })).toBe(true);
    expect(isDuplicatePick([item({ status: "error" })], { fileName: "x", sizeBytes: 1, uri: "file:///p.pdf" })).toBe(false);
  });
});

describe("uscita (§9, QA-055)", () => {
  const empty = { attachments: 0, body: "", intent: EMPTY_INTENT, shareable: false, title: "" };

  it("vuoto → si esce subito; contenuto, file, condivisione o destinatari → conferma", () => {
    expect(hasMeaningfulDraft(empty)).toBe(false);
    expect(hasMeaningfulDraft({ ...empty, title: "  " })).toBe(false);
    expect(hasMeaningfulDraft({ ...empty, title: "Titolo" })).toBe(true);
    expect(hasMeaningfulDraft({ ...empty, attachments: 1 })).toBe(true);
    expect(hasMeaningfulDraft({ ...empty, shareable: true })).toBe(true);
    expect(hasMeaningfulDraft({ ...empty, intent: toggleTeam(EMPTY_INTENT, "prima") })).toBe(true);
  });
});

describe("esiti (§21, §23)", () => {
  it("rete o sconosciuto = da verificare, mai «non inviata»", () => {
    expect(sendFailureOf(new CommunicationsError("NETWORK")).kind).toBe("uncertain");
    expect(sendFailureOf(new CommunicationsError("UNKNOWN")).kind).toBe("uncertain");
  });

  it("errori controllati tornano allo step pertinente", () => {
    expect(sendFailureOf(new CommunicationsError("FORBIDDEN")).kind).toBe("revoked");
    expect(sendFailureOf(new CommunicationsError("INVALID", "x", "body_too_long"))).toEqual({
      field: "body",
      kind: "content",
      message: "Il messaggio è troppo lungo.",
    });
    expect(sendFailureOf(new CommunicationsError("AUDIENCE_EMPTY")).kind).toBe("audience_empty");
    expect(sendFailureOf(new CommunicationsError("OPERATION_CONFLICT")).kind).toBe("conflict");
  });

  it("ID dell'allegato rifiutato dal server", () => {
    const error = new CommunicationsError(
      "ATTACHMENT",
      "x",
      "COMMUNICATION_ATTACHMENT_INVALID:5d7f3c2a-0000-4000-8000-000000000001",
    );

    expect(rejectedAttachmentId(error)).toBe("5d7f3c2a-0000-4000-8000-000000000001");
  });
});
