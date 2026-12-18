/**
 * DAS-REV-39 — il composer con bozza persistente (`can_draft`) montato sui
 * componenti reali, con i servizi sostituiti: prima bozza solo dopo una
 * modifica significativa (QA-009, QA-010), «Salvataggio… → Salvata» (QA-011),
 * conflitto con «Ricarica» e input intatto (QA-022), riepilogo con «Invia
 * comunicazione» primaria e «Programma invio» secondaria (QA-041), invio dalla
 * bozza con conferma e versione (§15), programmazione con data e ora CIVILI
 * (QA-042), ripresa (QA-012, QA-018), Elimina bozza (QA-020). E la garanzia
 * contraria: senza `can_draft` nessuna RPC di bozza e nessun «Programma invio»
 * (decisione 3).
 *
 * L'autosave ha un debounce reale di ~1,2 s: i test attendono quel tempo.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CommunicationsError } from "../communications-service";
import type {
  AudiencePreview,
  CommunicationComposeContext,
  CommunicationEditor,
  ComposePerson,
  SaveDraftInput,
} from "../communications-types";
import { CommunicationComposeScreen } from "./CommunicationComposeScreen";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const routerMocks = vi.hoisted(() => ({
  back: vi.fn(),
  canGoBack: vi.fn(() => true),
  params: {} as Record<string, string>,
  push: vi.fn(),
  replace: vi.fn(),
}));

vi.mock("./communication-file-picker", () => ({ pickCommunicationFile: vi.fn() }));

vi.mock("expo-router", () => ({
  router: routerMocks,
  useLocalSearchParams: () => routerMocks.params,
  useNavigation: () => ({ addListener: () => () => {}, dispatch: vi.fn() }),
  useRouter: () => routerMocks,
}));

vi.mock("../../auth/use-session", () => ({
  useSession: () => ({ profile: { id: "sega" } }),
}));

const identity = vi.hoisted(() => ({
  current: { avatarUrl: null, id: "club-1", isVerified: true, kind: "society", name: "AC Como" },
}));
vi.mock("../../dashboard/identity/use-dashboard-identity", () => ({
  useDashboardIdentity: () => ({ current: identity.current, isLoading: false }),
}));

const toast = vi.hoisted(() => ({ showToast: vi.fn() }));
vi.mock("../../../ui", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return { ...actual, useToast: () => toast };
});

const serviceMocks = vi.hoisted(() => ({
  deleteCommunication: vi.fn(),
  fetchCommunicationComposeContext: vi.fn(),
  fetchCommunicationEditor: vi.fn(),
  fetchCommunicationPublisherSocieties: vi.fn(),
  fetchCommunicationSendResult: vi.fn(),
  previewCommunicationSend: vi.fn(),
  resolveCommunicationAudience: vi.fn(),
  saveCommunicationDraft: vi.fn(),
  scheduleCommunication: vi.fn(),
  searchCommunicationPeople: vi.fn(),
  sendCommunication: vi.fn(),
  sendCommunicationNow: vi.fn(),
  uploadCommunicationAttachment: vi.fn(),
}));
vi.mock("../communications-service", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return { ...actual, ...serviceMocks };
});

const BODY = "Ci incontriamo il 25 settembre alle 09:00 in sala riunioni per preparare la prossima partita.";

const CONTEXT: CommunicationComposeContext = {
  canDraft: true,
  canWholeSociety: true,
  limits: {
    attachmentMax: 10,
    attachmentMaxBytes: 20 * 1024 * 1024,
    attachmentMimeTypes: ["application/pdf", "image/jpeg", "image/png", "image/webp"],
    bodyMax: 5000,
    titleMax: 140,
  },
  schedulePolicy: { maxHorizonDays: 365, minLeadMinutes: 5 },
  society: { id: "club-1", isVerified: true, logoUrl: null, name: "AC Como" },
  teams: [{ peopleCount: 8, teamId: "staff", teamName: "Staff tecnico" }],
  timezone: "Europe/Rome",
};

const person = (profileId: string, fullName: string): ComposePerson => ({
  avatarUrl: null,
  coveredByTeamName: null,
  fullName,
  profileId,
  roleLabel: "Staff",
  teamLabel: null,
});

const preview = (patch: Partial<AudiencePreview> = {}): AudiencePreview => ({
  extraCount: 0,
  label: "Staff tecnico",
  recipientCount: 8,
  teamCount: 1,
  token: "tok8",
  unavailablePersonIds: [],
  unavailableTeamIds: [],
  ...patch,
});

function editorOf(input: SaveDraftInput, version: number): CommunicationEditor {
  return {
    attachments: input.attachmentIds.map((assetId) => ({ assetId, fileName: "f.pdf", isAvailable: true, mimeType: "application/pdf", sizeBytes: 1, storagePath: "" })),
    audience: { ...input.audience, persons: [], teams: [] },
    body: input.body,
    clubId: input.clubId,
    communicationId: "d1",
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

const mounted: TestRenderer.ReactTestRenderer[] = [];

async function wait(ms = 0) {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
}

async function flush() {
  for (let i = 0; i < 8; i += 1) await wait();
}

async function settle() {
  await wait(350);
  await flush();
}

async function render() {
  const client = new QueryClient({
    defaultOptions: { mutations: { retry: false }, queries: { gcTime: 0, retry: false, retryDelay: 0 } },
  });
  let tree!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    tree = TestRenderer.create(
      <QueryClientProvider client={client}>
        <CommunicationComposeScreen />
      </QueryClientProvider>,
    );
  });
  mounted.push(tree);
  await flush();
  return tree;
}

function texts(tree: TestRenderer.ReactTestRenderer): string[] {
  return tree.root
    .findAll((node) => String(node.type) === "Text", { deep: true })
    .map((node) => node.children.filter((child): child is string => typeof child === "string").join(""))
    .filter((value) => value.length > 0);
}

const byTestID = (tree: TestRenderer.ReactTestRenderer, id: string) =>
  tree.root.findAll((node) => node.props?.testID === id && (node.props.onPress || node.props.onChangeText || node.props.onValueChange));
const has = (tree: TestRenderer.ReactTestRenderer, id: string) =>
  tree.root.findAll((node) => node.props?.testID === id).length > 0;

async function press(tree: TestRenderer.ReactTestRenderer, id: string) {
  const [node] = byTestID(tree, id).filter((candidate) => typeof candidate.props.onPress === "function");
  if (!node) throw new Error(`testID non trovato: ${id}`);
  await act(async () => {
    node.props.onPress();
  });
  await flush();
}

async function type(tree: TestRenderer.ReactTestRenderer, id: string, value: string) {
  const [node] = byTestID(tree, id);
  if (!node) throw new Error(`testID non trovato: ${id}`);
  await act(async () => {
    node.props.onChangeText(value);
  });
}

const inputValue = (tree: TestRenderer.ReactTestRenderer, id: string) =>
  tree.root.findAll((node) => node.props?.testID === id && node.props.onChangeText)[0]?.props.value;

const visibleModal = (tree: TestRenderer.ReactTestRenderer, id: string) =>
  tree.root.findAll((node) => String(node.type) === "Modal").some((node) =>
    node.props.visible === true && node.findAll((child) => child.props?.testID === id).length > 0,
  );

async function toSummary(tree: TestRenderer.ReactTestRenderer) {
  await type(tree, "compose-title", "Riunione staff tecnico");
  await type(tree, "compose-body", BODY);
  await press(tree, "compose-continue");
  await press(tree, "compose-team-staff");
  await settle();
  await press(tree, "compose-continue");
}

beforeEach(async () => {
  await AsyncStorage.clear();
  routerMocks.params = { clubId: "club-1", origin: "dashboard" };
  serviceMocks.fetchCommunicationComposeContext.mockResolvedValue(CONTEXT);
  serviceMocks.fetchCommunicationPublisherSocieties.mockResolvedValue([]);
  serviceMocks.resolveCommunicationAudience.mockResolvedValue(preview());
  serviceMocks.previewCommunicationSend.mockResolvedValue(preview());
  serviceMocks.searchCommunicationPeople.mockResolvedValue({ items: [person("andrea", "Andrea Neri")], nextCursor: null });
  let version = 0;
  serviceMocks.saveCommunicationDraft.mockImplementation(async (input: SaveDraftInput) => {
    version += 1;
    return editorOf(input, version);
  });
  serviceMocks.sendCommunicationNow.mockResolvedValue({ communicationId: "d1", recipientCount: 8, replayed: false, status: "sent" });
  serviceMocks.scheduleCommunication.mockImplementation(async (input: { communicationId: string }) => ({
    ...editorOf({ attachmentIds: [], audience: { mode: "selected", personIds: [], teamIds: ["staff"] }, body: BODY, clubId: "club-1", communicationId: input.communicationId, expectedVersion: 1, operationKey: "k", shareable: false, title: "Riunione staff tecnico" }, 2),
    ambiguous: false,
    recipientCount: 8,
    scheduledAt: "2026-12-19T08:00:00Z",
    scheduledTimezone: "Europe/Rome",
    status: "scheduled",
  }));
  serviceMocks.deleteCommunication.mockResolvedValue({ status: "deleted" });
});

afterEach(() => {
  mounted.splice(0).forEach((tree) => act(() => tree.unmount()));
  vi.clearAllMocks();
});

describe("bozza persistente (§11, §12)", () => {
  it("aprire e chiudere senza modifiche significative non crea nulla (QA-009)", async () => {
    const tree = await render();

    await wait(1500);

    expect(serviceMocks.saveCommunicationDraft).not.toHaveBeenCalled();
    expect(texts(tree)).not.toContain("Salvata");
    expect(texts(tree)).not.toContain("Salvataggio…");
  });

  it("la prima modifica significativa crea UNA bozza: «Salvataggio…» poi «Salvata» (QA-010, QA-011)", async () => {
    const tree = await render();

    await type(tree, "compose-title", "Riunione staff tecnico");
    await wait(100);
    expect(texts(tree)).toContain("Salvataggio…");
    expect(serviceMocks.saveCommunicationDraft).not.toHaveBeenCalled();

    await wait(1400);
    await flush();

    expect(serviceMocks.saveCommunicationDraft).toHaveBeenCalledTimes(1);
    expect(serviceMocks.saveCommunicationDraft.mock.calls[0][0]).toMatchObject({
      clubId: "club-1",
      communicationId: null,
      expectedVersion: null,
      title: "Riunione staff tecnico",
    });
    expect(texts(tree)).toContain("Salvata");
    expect(texts(tree)).not.toContain("Salvataggio…");
    /* Nessun pulsante permanente «Salva bozza» né toast a ogni salvataggio (§12). */
    expect(texts(tree).some((text) => /Salva bozza/.test(text))).toBe(false);
    expect(toast.showToast).not.toHaveBeenCalled();
  });

  it("errore di salvataggio: input conservato, messaggio e «Riprova», mai «Salvata» finta (QA-015)", async () => {
    serviceMocks.saveCommunicationDraft.mockRejectedValue(new CommunicationsError("UNKNOWN", "boom"));
    const tree = await render();

    await type(tree, "compose-title", "Riunione");
    await wait(1400);
    await flush();

    expect(texts(tree)).toEqual(expect.arrayContaining(["Non è stato possibile salvare le modifiche. Riprova.", "Riprova"]));
    expect(texts(tree)).not.toContain("Salvata");
    expect(inputValue(tree, "compose-title")).toBe("Riunione");
  });
});

describe("conflitto tra amministratori (§13, screen 03)", () => {
  it("banner con «Ricarica», input locale intatto, Continua bloccato", async () => {
    const tree = await render();

    await type(tree, "compose-title", "Riunione staff tecnico");
    await wait(1400);
    await flush();
    expect(texts(tree)).toContain("Salvata");

    serviceMocks.saveCommunicationDraft.mockRejectedValueOnce(new CommunicationsError("VERSION_CONFLICT", "COMMUNICATION_VERSION_CONFLICT"));
    await type(tree, "compose-title", "Riunione staff tecnico, modificata");
    await wait(1400);
    await flush();

    expect(texts(tree)).toEqual(
      expect.arrayContaining(["La bozza è stata aggiornata da un altro amministratore. Ricarica per continuare.", "Ricarica"]),
    );
    expect(inputValue(tree, "compose-title")).toBe("Riunione staff tecnico, modificata");
    const [cta] = tree.root.findAll((node) => node.props?.testID === "compose-continue");
    expect(cta?.props.disabled).toBe(true);

    /* Con il conflitto aperto un nuovo input non produce nessun salvataggio senza versione. */
    const calls = serviceMocks.saveCommunicationDraft.mock.calls.length;

    await type(tree, "compose-title", "Ancora un'altra modifica");
    await wait(1500);
    expect(serviceMocks.saveCommunicationDraft.mock.calls.length).toBe(calls);
  });
});

describe("riepilogo e invio dalla bozza (§15, screen 04)", () => {
  it("«Invia comunicazione» primaria, «Programma invio» secondaria, nessun quarto step", async () => {
    const tree = await render();

    await toSummary(tree);

    expect(texts(tree)).toEqual(expect.arrayContaining(["Riepilogo", "3 di 3", "Invia comunicazione", "Programma invio"]));
    expect(has(tree, "compose-send")).toBe(true);
    expect(has(tree, "compose-schedule")).toBe(true);
    /* Il riepilogo è la definizione SALVATA, risolta dal server. */
    expect(serviceMocks.previewCommunicationSend).toHaveBeenCalledWith({ clubId: "club-1", communicationId: "d1" });
  });

  it("Invia: flush, anteprima salvata, conferma, send_communication_now con token e versione (non send_communication)", async () => {
    const tree = await render();

    await toSummary(tree);
    await press(tree, "compose-send");

    expect(visibleModal(tree, "compose-confirm-sheet")).toBe(true);
    expect(texts(tree)).toContain("La comunicazione verrà inviata a 8 persone. Dopo l'invio il contenuto non potrà essere modificato.");
    expect(serviceMocks.sendCommunicationNow).not.toHaveBeenCalled();

    await press(tree, "compose-confirm-send");

    expect(serviceMocks.sendCommunication).not.toHaveBeenCalled();
    expect(serviceMocks.sendCommunicationNow).toHaveBeenCalledTimes(1);
    expect(serviceMocks.sendCommunicationNow.mock.calls[0][0]).toMatchObject({
      audienceToken: "tok8",
      clubId: "club-1",
      communicationId: "d1",
      source: "dashboard",
    });
    expect(typeof serviceMocks.sendCommunicationNow.mock.calls[0][0].expectedVersion).toBe("number");
    expect(routerMocks.replace).toHaveBeenCalledWith("/society-communications/d1?clubId=club-1&origin=dashboard&sent=1");
  });

  it("AUDIENCE_CHANGED a conteggio invariato (A+B → A+C): riepilogo aggiornato, nuova conferma, nessun invio (QA-036)", async () => {
    const tree = await render();

    await toSummary(tree);
    serviceMocks.previewCommunicationSend.mockResolvedValueOnce(preview({ token: "tok8-swapped" }));
    await press(tree, "compose-send");

    expect(visibleModal(tree, "compose-confirm-sheet")).toBe(false);
    expect(texts(tree)).toContain("L'elenco dei destinatari è cambiato. Controlla il riepilogo e conferma di nuovo.");
    expect(serviceMocks.sendCommunicationNow).not.toHaveBeenCalled();
  });

  it("già inviata da un altro admin: l'esito reale, mai riaperta in modifica (QA-027)", async () => {
    serviceMocks.sendCommunicationNow.mockRejectedValue(
      new CommunicationsError("INVALID_STATE", "COMMUNICATION_INVALID_STATE:sent", "sent"),
    );
    const tree = await render();

    await toSummary(tree);
    await press(tree, "compose-send");
    await press(tree, "compose-confirm-send");

    expect(texts(tree)).toContain("La comunicazione è stata già inviata.");
    expect(texts(tree)).toContain("Apri comunicazione");
    expect(routerMocks.replace).not.toHaveBeenCalled();
  });
});

describe("Programma invio (§16, screen 05)", () => {
  it("lo sheet si apre sul riepilogo; Programma manda data e ora CIVILI più il fuso del server", async () => {
    const tree = await render();

    await toSummary(tree);
    await press(tree, "compose-schedule");

    expect(visibleModal(tree, "schedule-sheet")).toBe(true);
    expect(texts(tree)).toEqual(
      expect.arrayContaining([
        "Programma invio",
        "Scegli data e ora di invio della comunicazione.",
        "Ora italiana",
        "I destinatari saranno aggiornati al momento dell'invio.",
        "Programma comunicazione",
      ]),
    );
    /* Una sola programmazione una tantum: nessuna ricorrenza (QA-049). */
    expect(texts(tree).some((text) => /Giornaliero|Settimanale|Mensile|Ricorren/i.test(text))).toBe(false);
    expect(serviceMocks.scheduleCommunication).not.toHaveBeenCalled();

    await press(tree, "schedule-submit");

    expect(serviceMocks.scheduleCommunication).toHaveBeenCalledTimes(1);
    const input = serviceMocks.scheduleCommunication.mock.calls[0][0];

    expect(input).toMatchObject({ clubId: "club-1", communicationId: "d1", localTime: "09:00", timezone: "Europe/Rome" });
    expect(input.localDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(Object.keys(input)).not.toContain("scheduledAt");
    expect(typeof input.expectedVersion).toBe("number");
    expect(routerMocks.replace).toHaveBeenCalledWith("/society-communications/d1?clubId=club-1&origin=dashboard");
    expect(toast.showToast).toHaveBeenCalledWith(expect.objectContaining({ message: "Comunicazione programmata" }));
    /* Programmata non è inviata: nessun «Comunicazione inviata» (§17). */
    expect(toast.showToast).not.toHaveBeenCalledWith(expect.objectContaining({ message: "Comunicazione inviata" }));
  });

  it("orario respinto dal server (nel frattempo passato): errore inline, campi e sheet conservati (QA-043)", async () => {
    serviceMocks.scheduleCommunication.mockRejectedValue(
      new CommunicationsError("SCHEDULE_INVALID", "COMMUNICATION_SCHEDULE_INVALID:in_past", "in_past"),
    );
    const tree = await render();

    await toSummary(tree);
    await press(tree, "compose-schedule");
    await press(tree, "schedule-submit");

    expect(visibleModal(tree, "schedule-sheet")).toBe(true);
    expect(texts(tree)).toContain("Scegli una data e un'ora future.");
    expect(routerMocks.replace).not.toHaveBeenCalled();
  });

  it("Annulla e riapri: nessuna programmazione creata, riepilogo intatto (QA-047)", async () => {
    const tree = await render();

    await toSummary(tree);
    await press(tree, "compose-schedule");
    await press(tree, "schedule-cancel");

    expect(visibleModal(tree, "schedule-sheet")).toBe(false);
    expect(serviceMocks.scheduleCommunication).not.toHaveBeenCalled();
    expect(texts(tree)).toContain("Riepilogo");
  });
});

describe("ripresa e eliminazione (§11)", () => {
  const stored = (patch: Partial<CommunicationEditor> = {}): CommunicationEditor => ({
    attachments: [
      { assetId: "a1", fileName: "Programma allenamento.pdf", isAvailable: true, mimeType: "application/pdf", sizeBytes: 245760, storagePath: "" },
      { assetId: "a2", fileName: "vecchio.pdf", isAvailable: false, mimeType: "application/pdf", sizeBytes: 10, storagePath: "" },
    ],
    audience: { mode: "selected", personIds: [], persons: [], teamIds: ["staff"], teams: [{ teamId: "staff", teamName: "Staff tecnico" }] },
    body: BODY,
    clubId: "club-1",
    communicationId: "d9",
    failure: null,
    scheduledAt: null,
    scheduledTimezone: null,
    shareable: false,
    status: "draft",
    title: "Riunione staff tecnico",
    updatedAt: "2026-12-18T10:00:00Z",
    version: 5,
    ...patch,
  });

  it("riapre il wizard 1 di 3 con tutto, già «Salvata»; l'allegato non più disponibile è in errore (QA-012, QA-018)", async () => {
    routerMocks.params = { clubId: "club-1", communicationId: "d9", origin: "dashboard" };
    serviceMocks.fetchCommunicationEditor.mockResolvedValue(stored());
    const tree = await render();

    expect(serviceMocks.fetchCommunicationEditor).toHaveBeenCalledWith({ clubId: "club-1", communicationId: "d9" });
    expect(texts(tree)).toEqual(
      expect.arrayContaining(["1 di 3", "Salvata", "Programma allenamento.pdf", "vecchio.pdf", "Allegato non più disponibile. Rimuovilo per continuare."]),
    );
    expect(inputValue(tree, "compose-title")).toBe("Riunione staff tecnico");
    expect(inputValue(tree, "compose-body")).toBe(BODY);

    /* Riaprire non è una modifica: nessun salvataggio. */
    await wait(1500);
    expect(serviceMocks.saveCommunicationDraft).not.toHaveBeenCalled();
  });

  it("già inviata nel frattempo: si apre il dettaglio inviato, mai il composer", async () => {
    routerMocks.params = { clubId: "club-1", communicationId: "d9", origin: "dashboard" };
    serviceMocks.fetchCommunicationEditor.mockRejectedValue(
      new CommunicationsError("INVALID_STATE", "COMMUNICATION_INVALID_STATE:sent", "sent"),
    );
    await render();

    expect(routerMocks.replace).toHaveBeenCalledWith("/society-communications/d9?clubId=club-1&origin=dashboard");
  });

  it("eliminata o fuori ambito: «Bozza non disponibile», senza motivo", async () => {
    routerMocks.params = { clubId: "club-1", communicationId: "d9", origin: "dashboard" };
    serviceMocks.fetchCommunicationEditor.mockRejectedValue(new CommunicationsError("UNAVAILABLE", "COMMUNICATION_UNAVAILABLE"));
    const tree = await render();

    expect(texts(tree)).toEqual(expect.arrayContaining(["Bozza non disponibile", "Questa bozza non è più disponibile."]));
  });

  it("Elimina bozza: conferma «Eliminare la bozza?», poi delete con la versione e uscita (QA-020)", async () => {
    routerMocks.params = { clubId: "club-1", communicationId: "d9", origin: "dashboard" };
    serviceMocks.fetchCommunicationEditor.mockResolvedValue(stored());
    const tree = await render();

    await press(tree, "communication-compose-menu");
    await press(tree, "action-sheet-delete-draft");

    expect(visibleModal(tree, "compose-delete-draft-sheet")).toBe(true);
    expect(texts(tree)).toEqual(
      expect.arrayContaining(["Eliminare la bozza?", "La comunicazione non è stata ancora inviata e verrà eliminata.", "Elimina bozza"]),
    );
    expect(serviceMocks.deleteCommunication).not.toHaveBeenCalled();

    await press(tree, "compose-delete-draft-sheet-cancel");
    expect(serviceMocks.deleteCommunication).not.toHaveBeenCalled();

    await press(tree, "communication-compose-menu");
    await press(tree, "action-sheet-delete-draft");
    await press(tree, "compose-delete-draft-sheet-confirm");

    expect(serviceMocks.deleteCommunication).toHaveBeenCalledWith({ clubId: "club-1", communicationId: "d9", expectedVersion: 5 });
    expect(routerMocks.back).toHaveBeenCalled();
  });
});

describe("senza can_draft: composer della 37, invariato (decisione 3)", () => {
  it("nessuna RPC di bozza, nessun microstato, nessun «Programma invio», invio con send_communication", async () => {
    serviceMocks.fetchCommunicationComposeContext.mockResolvedValue({ ...CONTEXT, canDraft: false });
    serviceMocks.sendCommunication.mockResolvedValue({ communicationId: "c-new", recipientCount: 8, replayed: false, status: "sent" });
    const tree = await render();

    await toSummary(tree);
    await wait(1500);

    expect(serviceMocks.saveCommunicationDraft).not.toHaveBeenCalled();
    expect(serviceMocks.previewCommunicationSend).not.toHaveBeenCalled();
    expect(texts(tree)).not.toContain("Salvata");
    expect(texts(tree)).not.toContain("Programma invio");
    expect(has(tree, "compose-schedule")).toBe(false);

    await press(tree, "compose-send");
    await press(tree, "compose-confirm-send");

    expect(serviceMocks.sendCommunication).toHaveBeenCalledTimes(1);
    expect(serviceMocks.sendCommunicationNow).not.toHaveBeenCalled();
  });
});
