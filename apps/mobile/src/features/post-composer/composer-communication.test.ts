/**
 * DAS-REV-39 §27 (screen 16): «Crea post da questa comunicazione» nel composer Post.
 * Prefill dal server (mai dall'URL), Società proprietaria BLOCCATA, nessuna pubblicazione
 * implicita, origin client `COMMUNICATION` solo per analytics.
 */
import { describe, expect, it, vi } from "vitest";

import {
  composePostBodyFromCommunication,
  mapCommunicationPostPrefill,
} from "../communications/share/communication-post-handoff";
import { LIMITS, MEDIA_IDENTITY, PERSON, reduce, SOCIETY } from "./composer-fixtures";
import {
  canPublish,
  communicationEntryFailure,
  communicationIdentity,
  hasIdentityChoice,
  isDirty,
  isUntouchedCommunicationPrefill,
  publishBlockReason,
  COMPOSER_COMMUNICATION_UNAVAILABLE_COPY,
} from "./composer-presentation";
import { createComposerState, type ComposerState } from "./composer-reducer";
import {
  communicationComposerHref,
  isCommunicationEntry,
  parseComposerCommunication,
} from "./composer-routes";

vi.mock("../../lib/supabase", () => ({ supabase: { functions: { invoke: vi.fn() }, rpc: vi.fn() } }));

const CLUB = SOCIETY.id;
const COMM = "5f3c1a52-1c2e-4a8f-9d6b-0a1b2c3d4e5f";
const PREFILLED = "Convocazione allenamento\n\nL'allenamento di domani è anticipato alle ore 17:30.";

function communicationState(overrides: Partial<ComposerState> = {}): ComposerState {
  return {
    ...createComposerState({
      communication: { clubId: CLUB, communicationId: COMM, prefilledBody: PREFILLED },
      identities: [PERSON, SOCIETY, MEDIA_IDENTITY],
      identity: SOCIETY,
      limits: LIMITS,
      operationKey: "op-1",
      origin: "SOCIETY_PROFILE",
    }),
    ...overrides,
  };
}

describe("route d'ingresso: solo gli id, mai il testo", () => {
  it("costruisce l'href con clubId e sourceId e l'origin accettato dal server", () => {
    expect(communicationComposerHref({ clubId: CLUB, communicationId: COMM })).toBe(
      `/post-compose?mode=communication&clubId=${CLUB}&sourceId=${COMM}&origin=SOCIETY_PROFILE`,
    );
  });

  it("l'href non contiene testo: due Communication diverse differiscono solo per gli id", () => {
    const href = communicationComposerHref({ clubId: "a b", communicationId: "c/d" });

    expect(href).toContain("clubId=a%20b");
    expect(href).toContain("sourceId=c%2Fd");
    expect(href).not.toMatch(/body|title|text/i);
  });

  it("parse: serve mode=communication con entrambi gli id", () => {
    expect(parseComposerCommunication({ clubId: CLUB, mode: "communication", sourceId: COMM })).toEqual({
      clubId: CLUB,
      communicationId: COMM,
    });
    expect(parseComposerCommunication({ clubId: CLUB, sourceId: COMM })).toBeNull();
    expect(parseComposerCommunication({ clubId: CLUB, mode: "communication" })).toBeNull();
    expect(parseComposerCommunication({ mode: "communication", sourceId: COMM })).toBeNull();
    expect(parseComposerCommunication({ clubId: CLUB, mode: "repost", sourceId: COMM })).toBeNull();
  });

  it("un link monco è riconosciuto come tale, non scambiato per un composer normale", () => {
    expect(isCommunicationEntry({ mode: "communication" })).toBe(true);
    expect(parseComposerCommunication({ mode: "communication" })).toBeNull();
    expect(isCommunicationEntry({ origin: "SOCIETY_PROFILE" })).toBe(false);
  });
});

describe("prefill (§27)", () => {
  it("il titolo è la prima riga, poi una riga vuota e il corpo", () => {
    expect(
      composePostBodyFromCommunication({ body: "Corpo del testo", title: "Titolo" }, 5000),
    ).toBe("Titolo\n\nCorpo del testo");
  });

  it("spazi ai bordi tolti; senza corpo resta il titolo, senza titolo il corpo", () => {
    expect(composePostBodyFromCommunication({ body: "  ", title: " Solo titolo " }, 5000)).toBe("Solo titolo");
    expect(composePostBodyFromCommunication({ body: " Solo corpo ", title: "" }, 5000)).toBe("Solo corpo");
  });

  it("rispetta il limite del Post dal server", () => {
    expect(composePostBodyFromCommunication({ body: "x".repeat(50), title: "T" }, 10)).toHaveLength(10);
    expect(composePostBodyFromCommunication({ body: "x", title: "T" }, 0)).toBe("");
  });

  it("la risposta del server porta solo Società, titolo e corpo", () => {
    expect(
      mapCommunicationPostPrefill({
        attachments: [{ asset_id: "a1" }],
        body: "B",
        read_count: 19,
        recipient_count: 26,
        society_id: CLUB,
        society_name: "AC Como",
        title: "T",
      }),
    ).toEqual({ body: "B", societyId: CLUB, societyName: "AC Como", title: "T" });
  });

  it("senza Società nella risposta non si apre nulla", () => {
    expect(mapCommunicationPostPrefill(null)).toBeNull();
    expect(mapCommunicationPostPrefill({ body: "B", title: "T" })).toBeNull();
  });
});

describe("stato iniziale e identità bloccata", () => {
  it("apre sul testo precompilato, con la Società, senza media, tag né pubblicazione implicita", () => {
    const state = communicationState();

    expect(state.body).toBe(PREFILLED);
    expect(state.identity).toBe(SOCIETY);
    expect(state.media).toEqual([]);
    expect(state.tagged).toEqual([]);
    expect(state.publish).toEqual({ status: "idle" });
    expect(state.mode).toEqual({ kind: "create" });
    expect(state.draft.ref).toBeNull();
    // Al server SOCIETY_PROFILE; `COMMUNICATION` vive solo negli analytics.
    expect(state.origin).toBe("SOCIETY_PROFILE");
  });

  it("l'identità non si cambia: né dall'azione né con altre identità in elenco", () => {
    const state = communicationState();

    expect(reduce(state, { identityId: PERSON.id, type: "identityChanged" }).identity).toBe(SOCIETY);
    expect(reduce(state, { identityId: MEDIA_IDENTITY.id, type: "identityChanged" }).identity).toBe(SOCIETY);
    expect(hasIdentityChoice(state)).toBe(false);
  });

  it("la rivalidazione del contesto non sostituisce la Società con un'altra identità", () => {
    const after = reduce(communicationState(), {
      identities: [PERSON],
      limits: LIMITS,
      type: "contextRefreshed",
    });

    expect(after.identity).toBe(SOCIETY);
    // Fuori dall'elenco autorizzato: Pubblica è bloccato (permesso perso), non riassegnato.
    expect(publishBlockReason(after, LIMITS)).not.toBeNull();
    expect(canPublish(after)).toBe(false);
  });

  it("una copia locale del Post normale non si riversa sul Post da Communication", () => {
    const after = reduce(communicationState(), {
      snapshot: {
        body: "testo vecchio",
        dismissedUrls: [],
        identityId: PERSON.id,
        identityType: "person",
        media: [],
        mentions: [],
        operationKey: "op-vecchia",
        origin: "HOME_PER_TE",
        savedAt: new Date(0).toISOString(),
        tagged: [],
        version: 1,
      },
      type: "restored",
    });

    expect(after.body).toBe(PREFILLED);
    expect(after.identity).toBe(SOCIETY);
  });

  it("gli altri ingressi non sono toccati: l'identità resta cambiabile", () => {
    const normal = createComposerState({
      identities: [PERSON, SOCIETY],
      identity: PERSON,
      limits: LIMITS,
      operationKey: "op-2",
      origin: "HOME_PER_TE",
    });

    expect(normal.communication).toBeNull();
    expect(reduce(normal, { identityId: SOCIETY.id, type: "identityChanged" }).identity).toBe(SOCIETY);
    expect(hasIdentityChoice(normal)).toBe(true);
  });
});

describe("testo modificabile e uscita", () => {
  it("Pubblica è disponibile solo come azione esplicita: il testo c'è, lo stato è idle", () => {
    const state = communicationState();

    expect(canPublish(state)).toBe(true);
    expect(state.publish.status).toBe("idle");
  });

  it("il prefill intatto non è lavoro dell'utente: nessun dialog di uscita, nessuna bozza", () => {
    const state = communicationState();

    expect(isUntouchedCommunicationPrefill(state)).toBe(true);
    expect(isDirty(state)).toBe(false);
  });

  it("appena l'utente tocca il testo vale la regola normale", () => {
    const edited = reduce(communicationState(), { body: `${PREFILLED} Più corto?`, type: "bodyChanged" });

    expect(isUntouchedCommunicationPrefill(edited)).toBe(false);
    expect(isDirty(edited)).toBe(true);
    expect(canPublish(edited)).toBe(true);
  });

  it("si può svuotare il testo: senza contenuto Pubblica si chiude e Annulla non chiede nulla", () => {
    const cleared = reduce(communicationState(), { body: "", type: "bodyChanged" });

    expect(canPublish(cleared)).toBe(false);
    expect(isDirty(cleared)).toBe(false);
  });

  it("aggiungere un media, esplicitamente, rende il lavoro dell'utente", () => {
    const withMedia = communicationState({
      media: [
        {
          altText: null,
          durationSeconds: null,
          errorCode: null,
          height: 1,
          localId: "m1",
          localUri: "file:///m1.jpg",
          mimeType: "image/jpeg",
          remoteMediaPosition: null,
          remoteUrl: null,
          storagePath: "u/posts/m1",
          thumbnailUri: null,
          type: "image",
          uploadProgress: null,
          uploadStatus: "uploaded",
          width: 1,
        },
      ],
    });

    expect(isUntouchedCommunicationPrefill(withMedia)).toBe(false);
    expect(isDirty(withMedia)).toBe(true);
  });
});

describe("identità proprietaria e fallimenti d'apertura", () => {
  it("la Società è quella della Communication, nessun ripiego su PERSON o altra Società", () => {
    expect(communicationIdentity([PERSON, SOCIETY, MEDIA_IDENTITY], SOCIETY.id)).toBe(SOCIETY);
    expect(communicationIdentity([PERSON, MEDIA_IDENTITY], SOCIETY.id)).toBeNull();
    // Stesso id ma tipo diverso non vale.
    expect(communicationIdentity([{ ...PERSON, id: SOCIETY.id }], SOCIETY.id)).toBeNull();
    expect(communicationIdentity([{ ...SOCIETY, id: "altra" }], SOCIETY.id)).toBeNull();
  });

  it("indisponibile ha la sua frase; permesso perso e rete usano i codici standard", () => {
    expect(communicationEntryFailure("UNAVAILABLE")).toEqual({
      code: "post_not_found",
      message: COMPOSER_COMMUNICATION_UNAVAILABLE_COPY,
    });
    expect(communicationEntryFailure("FORBIDDEN")).toEqual({ code: "post_permission_denied", message: null });
    expect(communicationEntryFailure("NETWORK")).toEqual({ code: "network", message: null });
    expect(communicationEntryFailure("BOH")).toEqual({ code: "unknown", message: null });
  });
});
