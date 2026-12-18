/**
 * DAS-REV-39 §11-§13 — protocollo dell'autosave della bozza: prima bozza solo
 * dopo una modifica significativa (QA-009, QA-010), «Salvata» solo su ACK del
 * contenuto corrente (QA-011), risposte fuori ordine (QA-016), conflitto di
 * versione senza sovrascritture (QA-021, QA-022), esito incerto senza secondo
 * oggetto (QA-030).
 *
 * Il «server» è un modello fedele al contratto di `save_communication_draft`:
 * creazione idempotente per chiave, update con CAS sulla versione.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CommunicationsError } from "../communications-service";
import type { CommunicationEditor, DraftAudienceIntent, SaveDraftInput } from "../communications-types";
import { DraftSaver, type DraftSaverOptions } from "./draft-saver";
import type { DraftFields } from "./lifecycle-model";

const EMPTY_AUDIENCE: DraftAudienceIntent = { mode: null, personIds: [], teamIds: [] };

const fields = (patch: Partial<DraftFields> = {}): DraftFields => ({
  attachmentIds: [],
  audience: EMPTY_AUDIENCE,
  body: "",
  shareable: false,
  title: "",
  ...patch,
});

function editorOf(input: SaveDraftInput, version: number, id = "d1"): CommunicationEditor {
  return {
    attachments: input.attachmentIds.map((assetId) => ({ assetId, fileName: "f.pdf", isAvailable: true, mimeType: "application/pdf", sizeBytes: 1, storagePath: "" })),
    audience: { ...input.audience, persons: [], teams: [] },
    body: input.body,
    clubId: input.clubId,
    communicationId: id,
    failure: null,
    scheduledAt: null,
    scheduledTimezone: null,
    shareable: input.shareable,
    status: "draft",
    title: input.title,
    updatedAt: "2026-12-18T10:00:00Z",
    version,
  };
}

/** Un server che applica il contratto; `lose` fa perdere la risposta dopo il commit. */
function makeServer() {
  let stored: { input: SaveDraftInput; version: number } | null = null;
  const created = new Set<string>();
  const calls: SaveDraftInput[] = [];
  let loseNext = false;
  let failNext: CommunicationsError | null = null;

  const save = vi.fn(async (input: SaveDraftInput): Promise<CommunicationEditor> => {
    calls.push(input);

    if (failNext) {
      const error = failNext;

      failNext = null;
      throw error;
    }

    let result: CommunicationEditor;

    if (input.communicationId === null) {
      /* Creazione: stessa chiave = stessa bozza; se esiste torna la proiezione corrente. */
      if (stored && created.has(input.operationKey)) {
        result = editorOf(stored.input, stored.version);
      } else {
        stored = { input, version: 1 };
        created.add(input.operationKey);
        result = editorOf(input, 1);
      }
    } else {
      if (!stored || input.expectedVersion !== stored.version) {
        throw new CommunicationsError("VERSION_CONFLICT", "COMMUNICATION_VERSION_CONFLICT");
      }

      stored = { input, version: stored.version + 1 };
      result = editorOf(input, stored.version);
    }

    if (loseNext) {
      loseNext = false;
      throw new CommunicationsError("NETWORK", "Network request failed");
    }

    return result;
  });

  return {
    calls,
    current: () => (stored ? editorOf(stored.input, stored.version) : null),
    failNext: (error: CommunicationsError) => {
      failNext = error;
    },
    loseNext: () => {
      loseNext = true;
    },
    save,
    /** Un altro amministratore salva sulla stessa bozza. */
    otherAdminSaves: (patch: Partial<SaveDraftInput>) => {
      if (!stored) throw new Error("nessuna bozza");
      stored = { input: { ...stored.input, ...patch }, version: stored.version + 1 };
    },
  };
}

function setup(patch: Partial<DraftSaverOptions> = {}) {
  const server = makeServer();
  const onCreated = vi.fn();
  const saver = new DraftSaver({
    clubId: "club-1",
    createKey: "create-key",
    debounceMs: 1000,
    fetchCurrent: vi.fn(async () => {
      const current = server.current();

      if (!current) throw new CommunicationsError("UNAVAILABLE");

      return current;
    }),
    onCreated,
    operationKey: (signature) => `upd:${signature}`,
    retryMs: 5000,
    save: server.save,
    ...patch,
  });

  return { onCreated, saver, server };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("prima bozza (§11)", () => {
  it("nessuna bozza finché il contenuto è vuoto, spazi, focus: niente richieste", async () => {
    const { saver, server } = setup();

    saver.update(fields());
    saver.update(fields({ body: "   \n  ", title: "\t" }));
    await vi.advanceTimersByTimeAsync(5000);

    expect(server.save).not.toHaveBeenCalled();
    expect(saver.getSnapshot()).toMatchObject({ communicationId: null, status: "idle", unsaved: false });
  });

  it("la prima modifica significativa crea UNA bozza; le successive aggiornano lo stesso id con la versione", async () => {
    const { onCreated, saver, server } = setup();

    saver.update(fields({ title: "Riu" }));
    saver.update(fields({ title: "Riunione" }));
    await vi.advanceTimersByTimeAsync(1100);

    expect(server.save).toHaveBeenCalledTimes(1);
    expect(server.calls[0]).toMatchObject({ communicationId: null, expectedVersion: null, operationKey: "create-key", title: "Riunione" });
    expect(onCreated).toHaveBeenCalledTimes(1);
    expect(saver.getSnapshot()).toMatchObject({ communicationId: "d1", status: "saved", unsaved: false, version: 1 });

    saver.update(fields({ body: "Ci incontriamo", title: "Riunione" }));
    await vi.advanceTimersByTimeAsync(1100);

    expect(server.save).toHaveBeenCalledTimes(2);
    expect(server.calls[1]).toMatchObject({ communicationId: "d1", expectedVersion: 1 });
    expect(server.calls[1].operationKey).not.toBe("create-key");
    expect(onCreated).toHaveBeenCalledTimes(1);
    expect(saver.getSnapshot()).toMatchObject({ status: "saved", version: 2 });
  });

  it("svuotare un campo non elimina la bozza: si salva la versione vuota (§11)", async () => {
    const { saver, server } = setup();

    saver.update(fields({ title: "Riunione" }));
    await vi.advanceTimersByTimeAsync(1100);
    saver.update(fields());
    await vi.advanceTimersByTimeAsync(1100);

    expect(server.save).toHaveBeenCalledTimes(2);
    expect(server.calls[1]).toMatchObject({ communicationId: "d1", title: "" });
    expect(saver.getSnapshot().status).toBe("saved");
  });

  it("una policy cambiata dal default o una scelta di audience bastano a creare la bozza", async () => {
    const policy = setup();

    policy.saver.update(fields({ shareable: true }));
    await vi.advanceTimersByTimeAsync(1100);
    expect(policy.server.save).toHaveBeenCalledTimes(1);

    const audience = setup();

    audience.saver.update(fields({ audience: { mode: "selected", personIds: [], teamIds: ["prima"] } }));
    await vi.advanceTimersByTimeAsync(1100);
    expect(audience.server.calls[0].audience).toEqual({ mode: "selected", personIds: [], teamIds: ["prima"] });
  });
});

describe("microstato e ordine delle risposte (§12)", () => {
  it("«Salvataggio…» finché il server non conferma; «Salvata» solo allora", async () => {
    let release: (editor: CommunicationEditor) => void = () => undefined;
    const save = vi.fn(
      () => new Promise<CommunicationEditor>((resolve) => { release = resolve; }),
    );
    const { saver } = setup({ save });

    saver.update(fields({ title: "Riunione" }));
    await vi.advanceTimersByTimeAsync(1100);

    expect(saver.getSnapshot()).toMatchObject({ status: "saving", unsaved: true });

    release(editorOf({ ...({} as SaveDraftInput), attachmentIds: [], audience: EMPTY_AUDIENCE, body: "", clubId: "club-1", communicationId: null, expectedVersion: null, operationKey: "k", shareable: false, title: "Riunione" }, 1));
    await vi.advanceTimersByTimeAsync(0);

    expect(saver.getSnapshot()).toMatchObject({ status: "saved", unsaved: false });
  });

  it("l'ACK di un input più vecchio non segna «Salvata» il contenuto più recente (QA-016)", async () => {
    const resolvers: ((editor: CommunicationEditor) => void)[] = [];
    const inputs: SaveDraftInput[] = [];
    const save = vi.fn((input: SaveDraftInput) => {
      inputs.push(input);

      return new Promise<CommunicationEditor>((resolve) => resolvers.push(resolve));
    });
    const { saver } = setup({ save });

    saver.update(fields({ title: "Prima" }));
    await vi.advanceTimersByTimeAsync(1100);
    expect(save).toHaveBeenCalledTimes(1);

    /* L'utente continua a scrivere mentre il primo salvataggio è in volo. */
    saver.update(fields({ title: "Prima e dopo" }));
    await vi.advanceTimersByTimeAsync(1100);
    /* Un solo salvataggio alla volta: nessuna richiesta parallela con una versione vecchia. */
    expect(save).toHaveBeenCalledTimes(1);

    resolvers[0](editorOf(inputs[0], 1));
    await vi.advanceTimersByTimeAsync(0);

    /* ACK del primo: il contenuto corrente NON è salvato, e il secondo parte dalla versione appena ottenuta. */
    expect(saver.getSnapshot().unsaved).toBe(true);
    expect(saver.getSnapshot().status).toBe("saving");
    expect(save).toHaveBeenCalledTimes(2);
    expect(inputs[1]).toMatchObject({ communicationId: "d1", expectedVersion: 1, title: "Prima e dopo" });

    resolvers[1](editorOf(inputs[1], 2));
    await vi.advanceTimersByTimeAsync(0);

    expect(saver.getSnapshot()).toMatchObject({ status: "saved", unsaved: false, version: 2 });
  });

  it("una risposta di una generazione superata (Ricarica) non tocca versione né stato", async () => {
    let release: (editor: CommunicationEditor) => void = () => undefined;
    const inputs: SaveDraftInput[] = [];
    const save = vi.fn((input: SaveDraftInput) => {
      inputs.push(input);

      return new Promise<CommunicationEditor>((resolve) => { release = resolve; });
    });
    const { saver } = setup({ save });

    saver.update(fields({ title: "Locale" }));
    await vi.advanceTimersByTimeAsync(1100);

    /* Ricarica: il form adotta la versione 7 del server mentre il save è ancora in volo. */
    const reloaded = editorOf({ ...inputs[0], title: "Dell'altro admin" }, 7);

    saver.adopt(reloaded);
    saver.update(fields({ title: "Dell'altro admin" }));

    release(editorOf(inputs[0], 1));
    await vi.advanceTimersByTimeAsync(0);

    expect(saver.getSnapshot()).toMatchObject({ communicationId: "d1", status: "saved", unsaved: false, version: 7 });
  });
});

describe("conflitto tra amministratori (§13, screen 03)", () => {
  async function conflicted() {
    const ctx = setup();

    ctx.saver.update(fields({ title: "Mio" }));
    await vi.advanceTimersByTimeAsync(1100);
    ctx.server.otherAdminSaves({ title: "Dell'altro" });
    ctx.saver.update(fields({ title: "Mio, modificato" }));
    await vi.advanceTimersByTimeAsync(1100);

    return ctx;
  }

  it("la scrittura obsoleta è respinta: stato «conflitto», input locale ancora da salvare", async () => {
    const { saver, server } = await conflicted();

    expect(saver.getSnapshot()).toMatchObject({ status: "conflict", unsaved: true });
    /* Nessuna sovrascrittura: il server ha ancora il testo dell'altro. */
    expect(server.current()?.title).toBe("Dell'altro");
  });

  it("col conflitto aperto nulla riparte da solo, né con nuovo input, né con flush: mai un save senza versione", async () => {
    const { saver, server } = await conflicted();
    const before = server.save.mock.calls.length;

    saver.update(fields({ title: "Ancora altro testo" }));
    await vi.advanceTimersByTimeAsync(10_000);
    const flushed = await saver.flush();

    expect(server.save.mock.calls.length).toBe(before);
    expect(flushed).toEqual({ ok: false, reason: "conflict" });
    expect(saver.getSnapshot().unsaved).toBe(true);
  });

  it("Ricarica: si adotta la versione corrente e l'autosave riparte da lì", async () => {
    const { saver, server } = await conflicted();
    const current = server.current() as CommunicationEditor;

    saver.adopt(current);
    saver.update(fields({ title: "Dell'altro" }));

    expect(saver.getSnapshot()).toMatchObject({ status: "saved", unsaved: false, version: current.version });

    saver.update(fields({ title: "Dell'altro, con la mia coda" }));
    await vi.advanceTimersByTimeAsync(1100);

    expect(server.calls.at(-1)).toMatchObject({ expectedVersion: current.version });
    expect(saver.getSnapshot()).toMatchObject({ status: "saved", version: current.version + 1 });
  });

  it("un comando fuori dall'autosave che trova il conflitto lo riporta e ferma il saver", async () => {
    const { saver, server } = setup();

    saver.update(fields({ title: "Riunione" }));
    await vi.advanceTimersByTimeAsync(1100);
    saver.report(new CommunicationsError("VERSION_CONFLICT"));
    saver.update(fields({ title: "Riunione!" }));
    await vi.advanceTimersByTimeAsync(5000);

    expect(saver.getSnapshot().status).toBe("conflict");
    expect(server.save).toHaveBeenCalledTimes(1);
  });
});

describe("esito incerto e rete (§12, QA-017, QA-030)", () => {
  it("errore di rete: offline, input conservato, ritentato con la STESSA chiave", async () => {
    const { saver, server } = setup();

    saver.update(fields({ title: "Riunione" }));
    await vi.advanceTimersByTimeAsync(1100);
    expect(saver.getSnapshot().status).toBe("saved");

    server.failNext(new CommunicationsError("NETWORK", "Network request failed"));
    saver.update(fields({ title: "Riunione staff" }));
    await vi.advanceTimersByTimeAsync(1100);

    expect(saver.getSnapshot()).toMatchObject({ status: "offline", unsaved: true });

    await vi.advanceTimersByTimeAsync(5100);

    expect(server.calls.at(-1)?.operationKey).toBe(server.calls.at(-2)?.operationKey);
    expect(saver.getSnapshot()).toMatchObject({ status: "saved", unsaved: false });
  });

  it("risposta persa dopo il commit: il conflitto che segue è il nostro, non di un altro (nessun falso conflitto)", async () => {
    const { saver, server } = setup();

    saver.update(fields({ title: "Riunione" }));
    await vi.advanceTimersByTimeAsync(1100);

    /* Il server scrive «Riunione staff» ma la risposta si perde. */
    server.loseNext();
    saver.update(fields({ title: "Riunione staff" }));
    await vi.advanceTimersByTimeAsync(1100);
    expect(saver.getSnapshot().status).toBe("offline");

    /* L'utente scrive ancora: la versione attesa è vecchia, ma il contenuto del server è quello che avevamo tentato. */
    saver.update(fields({ title: "Riunione staff tecnico" }));
    await vi.advanceTimersByTimeAsync(1100);
    await vi.advanceTimersByTimeAsync(0);

    expect(saver.getSnapshot()).toMatchObject({ status: "saved", unsaved: false, version: 3 });
    expect(server.current()?.title).toBe("Riunione staff tecnico");
  });

  it("due tentativi incerti di fila: il conflitto che segue è il nostro primo tentativo, non un altro amministratore", async () => {
    const { saver, server } = setup();

    saver.update(fields({ title: "Riunione" }));
    await vi.advanceTimersByTimeAsync(1100);

    /* A: scritto dal server, risposta persa. */
    server.loseNext();
    saver.update(fields({ title: "A" }));
    await vi.advanceTimersByTimeAsync(1100);

    /* B: la rete è giù, non arriva al server. */
    server.failNext(new CommunicationsError("NETWORK", "Network request failed"));
    saver.update(fields({ title: "B" }));
    await vi.advanceTimersByTimeAsync(1100);
    expect(saver.getSnapshot().status).toBe("offline");

    /* La rete torna: B con la versione vecchia prende conflitto, ma il server ha A, cioè noi. */
    await vi.advanceTimersByTimeAsync(5100);
    await vi.advanceTimersByTimeAsync(1100);

    expect(saver.getSnapshot()).toMatchObject({ status: "saved", unsaved: false });
    expect(server.current()?.title).toBe("B");
  });

  it("smontato con un retry pendente: nessun nuovo timer, nessun salvataggio del lavoro scartato", async () => {
    const { saver, server } = setup();

    saver.update(fields({ title: "Riunione" }));
    await vi.advanceTimersByTimeAsync(1100);

    server.failNext(new CommunicationsError("NETWORK", "Network request failed"));
    saver.update(fields({ title: "Testo poi scartato" }));
    await vi.advanceTimersByTimeAsync(1100);
    const callsAtExit = server.calls.length;

    saver.pause();
    await vi.advanceTimersByTimeAsync(60_000);

    expect(server.calls.length).toBe(callsAtExit);
    expect(server.current()?.title).toBe("Riunione");
  });

  it("smontato con un salvataggio in volo: finito quello, nessun altro giro", async () => {
    let release: (() => void) | null = null;
    const server = makeServer();
    const slowSave = vi.fn(async (input: SaveDraftInput) => {
      if (input.communicationId !== null) {
        await new Promise<void>((resolve) => {
          release = resolve;
        });
      }

      return server.save(input);
    });
    const { saver } = setup({ save: slowSave });

    saver.update(fields({ title: "Riunione" }));
    await vi.advanceTimersByTimeAsync(1100);

    saver.update(fields({ title: "In volo" }));
    await vi.advanceTimersByTimeAsync(1100);
    saver.update(fields({ title: "Scartato" }));
    saver.pause();
    (release as (() => void) | null)?.();
    await vi.advanceTimersByTimeAsync(10_000);

    expect(slowSave.mock.calls.map((call) => call[0].title)).toEqual(["Riunione", "In volo"]);
  });

  it("settle prima di un comando: attende il salvataggio in volo e restituisce la versione vera", async () => {
    const { saver } = setup();

    saver.update(fields({ title: "Riunione" }));
    await vi.advanceTimersByTimeAsync(1100);
    saver.update(fields({ title: "Riunione staff" }));

    const settled = await saver.settle();
    await vi.advanceTimersByTimeAsync(5000);

    expect(settled).toEqual({ communicationId: "d1", version: 1 });
    expect(saver.getSnapshot().version).toBe(1);

    saver.resume();
    await vi.advanceTimersByTimeAsync(1100);
    expect(saver.getSnapshot()).toMatchObject({ status: "saved", version: 2 });
  });

  it("creazione persa: il retry usa la chiave di creazione e non produce una seconda bozza", async () => {
    const { saver, server } = setup();

    server.loseNext();
    saver.update(fields({ title: "Riunione" }));
    await vi.advanceTimersByTimeAsync(1100);
    expect(saver.getSnapshot()).toMatchObject({ communicationId: null, status: "offline" });

    await vi.advanceTimersByTimeAsync(5100);

    expect(server.calls.map((call) => call.operationKey)).toEqual(["create-key", "create-key"]);
    expect(saver.getSnapshot()).toMatchObject({ communicationId: "d1", status: "saved", version: 1 });
  });

  it("creazione ripetuta con contenuto più recente: la proiezione corrente non vale come salvata, segue un update", async () => {
    const { saver, server } = setup();

    server.loseNext();
    saver.update(fields({ title: "Riu" }));
    await vi.advanceTimersByTimeAsync(1100);

    saver.update(fields({ title: "Riunione completa" }));
    await vi.advanceTimersByTimeAsync(5100);
    await vi.advanceTimersByTimeAsync(1100);

    expect(server.calls.at(-1)).toMatchObject({ communicationId: "d1", title: "Riunione completa" });
    expect(server.current()?.title).toBe("Riunione completa");
    expect(saver.getSnapshot()).toMatchObject({ status: "saved", unsaved: false });
  });

  it("flush risolve la coda subito e dice se il server ha confermato tutto", async () => {
    const { saver, server } = setup();

    saver.update(fields({ title: "Riunione" }));
    const flushed = await saver.flush();

    expect(flushed).toEqual({ communicationId: "d1", ok: true, version: 1 });

    /* Rete assente anche al secondo tentativo del flush: non è «Salvata», è offline. */
    server.save.mockRejectedValue(new CommunicationsError("NETWORK"));
    saver.update(fields({ title: "Riunione staff" }));
    await expect(saver.flush()).resolves.toEqual({ ok: false, reason: "offline" });
    expect(saver.getSnapshot()).toMatchObject({ status: "offline", unsaved: true });
  });
});

describe("stati reali del server (§13, §18)", () => {
  it("già inviata o eliminata: stato terminale, l'autosave non riparte", async () => {
    const { saver, server } = setup();

    saver.update(fields({ title: "Riunione" }));
    await vi.advanceTimersByTimeAsync(1100);
    server.failNext(new CommunicationsError("INVALID_STATE", "COMMUNICATION_INVALID_STATE:sent", "sent"));
    saver.update(fields({ title: "Riunione staff" }));
    await vi.advanceTimersByTimeAsync(1100);

    expect(saver.getSnapshot()).toMatchObject({ status: "terminal", terminalReason: "sent", unsaved: true });
    expect(await saver.flush()).toEqual({ ok: false, reason: "terminal" });
    expect(server.save).toHaveBeenCalledTimes(2);
  });

  it("capability o scope persi: «denied», nessun salvataggio con autorità storica", async () => {
    const { saver, server } = setup();

    saver.update(fields({ title: "Riunione" }));
    await vi.advanceTimersByTimeAsync(1100);
    server.failNext(new CommunicationsError("FORBIDDEN"));
    saver.update(fields({ title: "Riunione staff" }));
    await vi.advanceTimersByTimeAsync(1100);
    saver.update(fields({ title: "Riunione staff tecnico" }));
    await vi.advanceTimersByTimeAsync(5000);

    expect(saver.getSnapshot().status).toBe("denied");
    expect(server.save).toHaveBeenCalledTimes(2);
  });

  it("un rifiuto di contenuto si ripete solo se l'input cambia (nessun loop)", async () => {
    const { saver, server } = setup();

    saver.update(fields({ title: "Riunione" }));
    await vi.advanceTimersByTimeAsync(1100);
    server.failNext(new CommunicationsError("ATTACHMENT", "COMMUNICATION_ATTACHMENT_INVALID:x", "x"));
    saver.update(fields({ attachmentIds: ["a1"], title: "Riunione" }));
    await vi.advanceTimersByTimeAsync(20_000);

    expect(server.save).toHaveBeenCalledTimes(2);
    expect(saver.getSnapshot().status).toBe("error");

    saver.update(fields({ attachmentIds: [], title: "Riunione 2" }));
    await vi.advanceTimersByTimeAsync(1100);

    expect(server.save).toHaveBeenCalledTimes(3);
    expect(saver.getSnapshot()).toMatchObject({ status: "saved", unsaved: false });
  });
});

describe("ripresa (§11)", () => {
  it("una bozza ripresa non è «da salvare» finché l'utente non modifica", async () => {
    const server = makeServer();
    const initial = editorOf(
      { attachmentIds: [], audience: EMPTY_AUDIENCE, body: "Corpo", clubId: "club-1", communicationId: null, expectedVersion: null, operationKey: "k", shareable: false, title: "Titolo" },
      4,
    );
    const saver = new DraftSaver({
      clubId: "club-1",
      createKey: "create-key",
      debounceMs: 1000,
      fetchCurrent: async () => initial,
      initial,
      operationKey: (signature) => `upd:${signature}`,
      save: server.save,
    });

    saver.update(fields({ body: "Corpo", title: "Titolo" }));
    await vi.advanceTimersByTimeAsync(5000);

    expect(server.save).not.toHaveBeenCalled();
    expect(saver.getSnapshot()).toMatchObject({ communicationId: "d1", status: "saved", unsaved: false, version: 4 });
  });
});
