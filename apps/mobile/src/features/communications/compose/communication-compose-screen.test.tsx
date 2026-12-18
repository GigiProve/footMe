/**
 * DAS-REV-37 — il composer montato sui componenti reali con i servizi
 * sostituiti: la sequenza principale 01 → 02 → 03 → 04 → 05 → 07, il ramo
 * AUDIENCE_CHANGED (06), la sostituzione 26 → 26, l'esito incerto, il
 * selector Società, la revoca e le varianti non disegnate (§28).
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CommunicationsError } from "../communications-service";
import type { AudiencePreview, CommunicationComposeContext, ComposePerson } from "../communications-types";
import { CommunicationComposeScreen } from "./CommunicationComposeScreen";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const routerMocks = vi.hoisted(() => ({
  back: vi.fn(),
  canGoBack: vi.fn(() => true),
  params: {} as Record<string, string>,
  push: vi.fn(),
  replace: vi.fn(),
}));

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
  current: { avatarUrl: null, id: "club-1", isVerified: true, kind: "society", name: "AC Como" } as Record<string, unknown> | null,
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
  fetchCommunicationComposeContext: vi.fn(),
  fetchCommunicationPublisherSocieties: vi.fn(),
  fetchCommunicationSendResult: vi.fn(),
  resolveCommunicationAudience: vi.fn(),
  searchCommunicationPeople: vi.fn(),
  sendCommunication: vi.fn(),
  uploadCommunicationAttachment: vi.fn(),
}));
vi.mock("../communications-service", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return { ...actual, ...serviceMocks };
});

const picker = vi.hoisted(() => ({ pickCommunicationFile: vi.fn() }));
vi.mock("./communication-file-picker", () => picker);

const BODY =
  "L’allenamento di domani è anticipato alle ore 17:30. Il ritrovo è previsto alle 17:00 presso il centro sportivo.";

/* DAS-REV-39 decisione 3: senza `can_draft` il composer è quello della 37, ESATTAMENTE (qui sotto, invariato). */
const CONTEXT: CommunicationComposeContext = {
  canDraft: false,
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
  teams: [
    { peopleCount: 24, teamId: "prima", teamName: "Prima squadra" },
    { peopleCount: 27, teamId: "primavera", teamName: "Primavera" },
    { peopleCount: 22, teamId: "juniores", teamName: "Juniores" },
  ],
  timezone: "Europe/Rome",
};

const person = (profileId: string, fullName: string, roleLabel: string, teamLabel: string | null = null): ComposePerson => ({
  avatarUrl: null,
  coveredByTeamName: null,
  fullName,
  profileId,
  roleLabel,
  teamLabel,
});

const preview = (patch: Partial<AudiencePreview> = {}): AudiencePreview => ({
  extraCount: 0,
  label: "Prima squadra",
  recipientCount: 24,
  teamCount: 1,
  token: "t24",
  unavailablePersonIds: [],
  unavailableTeamIds: [],
  ...patch,
});

/** Fixture §28: la preview è funzione dell'intento, come sul server. */
function serverPreview(intent: { mode: string; personIds: string[]; teamIds: string[] }): AudiencePreview {
  if (intent.mode === "society") return preview({ label: "Tutta la Società", recipientCount: 73, teamCount: 0, token: "tall" });
  const teams = intent.teamIds;
  const extras = intent.personIds.filter((id) => id !== "mario");
  const base = teams.includes("prima") && teams.includes("primavera") ? 49 : teams.includes("prima") ? 24 : 0;
  const count = base + extras.length + (intent.personIds.includes("mario") && !teams.includes("prima") ? 1 : 0);
  const label =
    [teams.length === 1 ? "Prima squadra" : teams.length > 1 ? `${teams.length} squadre` : null,
      extras.length ? `${extras.length} ${extras.length === 1 ? "persona" : "persone"}` : null]
      .filter(Boolean)
      .join(" + ") || null;

  return preview({
    extraCount: extras.length,
    label,
    recipientCount: count,
    teamCount: teams.length,
    token: `t${count}:${teams.join(",")}:${intent.personIds.join(",")}`,
  });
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

/** Supera il debounce (§15) e lascia rispondere le query. */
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

const sheetVisible = (tree: TestRenderer.ReactTestRenderer) =>
  tree.root.findAll((node) => String(node.type) === "Modal").some((node) =>
    node.props.visible === true &&
    node.findAll((child) => child.props?.testID === "compose-confirm-sheet").length > 0,
  );

async function toSummary(tree: TestRenderer.ReactTestRenderer, people: string[] = ["andrea", "paolo"]) {
  await type(tree, "compose-title", "Convocazione allenamento");
  await type(tree, "compose-body", BODY);
  await press(tree, "compose-add-attachment");
  await press(tree, "compose-continue");
  await press(tree, "compose-team-prima");
  await settle();
  for (const id of people) {
    await press(tree, `compose-person-${id}`);
  }
  await settle();
  await press(tree, "compose-continue");
}

beforeEach(async () => {
  await AsyncStorage.clear();
  routerMocks.params = { clubId: "club-1", origin: "dashboard" };
  identity.current = { avatarUrl: null, id: "club-1", isVerified: true, kind: "society", name: "AC Como" };
  serviceMocks.fetchCommunicationComposeContext.mockResolvedValue(CONTEXT);
  serviceMocks.fetchCommunicationPublisherSocieties.mockResolvedValue([]);
  serviceMocks.resolveCommunicationAudience.mockImplementation((_club: string, intent) => Promise.resolve(serverPreview(intent)));
  serviceMocks.searchCommunicationPeople.mockImplementation(({ teamIds }: { teamIds: string[] }) =>
    Promise.resolve({
      items: [
        person("andrea", "Andrea Neri", "Direttore sportivo"),
        person("paolo", "Paolo Riva", "Responsabile medico"),
        { ...person("mario", "Mario Rossi", "Calciatore", "Prima squadra"), coveredByTeamName: teamIds.includes("prima") ? "Prima squadra" : null },
      ],
      nextCursor: null,
    }),
  );
  picker.pickCommunicationFile.mockResolvedValue({
    fileName: "Programma allenamento.pdf",
    mimeType: "application/pdf",
    sizeBytes: 245760,
    uri: "file:///programma.pdf",
  });
  serviceMocks.uploadCommunicationAttachment.mockImplementation(({ assetId }: { assetId: string }) =>
    Promise.resolve({
      assetId,
      fileName: "Programma allenamento.pdf",
      mimeType: "application/pdf",
      sizeBytes: 245760,
      storagePath: `club-1/${assetId}.pdf`,
    }),
  );
  serviceMocks.sendCommunication.mockResolvedValue({ communicationId: "c-new", recipientCount: 26, replayed: false, status: "sent" });
});

afterEach(() => {
  mounted.splice(0).forEach((tree) => act(() => tree.unmount()));
  vi.clearAllMocks();
});

describe("sequenza principale 01 → 07 (§28)", () => {
  it("01: Comunicazione, 1 di 3, Società publisher, campi nell'ordine, condivisione OFF", async () => {
    const tree = await render();
    const all = texts(tree);

    expect(all).toEqual(expect.arrayContaining([
      "1 di 3",
      "Nuova comunicazione",
      "AC Como",
      "Società",
      "Titolo",
      "Messaggio",
      "Allegati",
      "Aggiungi allegato",
      "Consenti condivisione",
      "Chi riceve la comunicazione potrà condividerla su PROLINK e tramite un link accessibile anche fuori da PROLINK, inclusi gli allegati.",
    ]));
    expect(all.indexOf("Titolo")).toBeLessThan(all.indexOf("Messaggio"));
    expect(all.indexOf("Messaggio")).toBeLessThan(all.indexOf("Allegati"));
    expect(all.some((text) => /Categoria|Consenti risposte|Programma invio|Bozza salvata/i.test(text))).toBe(false);
    const toggle = tree.root.findAll((node) => node.props?.accessibilityRole === "switch");
    expect(toggle[0]?.props.accessibilityState?.checked).toBe(false);
  });

  it("Continua valida senza inviare: errori vicino ai campi, testo conservato (QA-011)", async () => {
    const tree = await render();

    await type(tree, "compose-title", "   ");
    await press(tree, "compose-continue");

    expect(texts(tree)).toEqual(expect.arrayContaining(["Inserisci un titolo.", "Inserisci un messaggio."]));
    expect(texts(tree)).toContain("1 di 3");
    expect(serviceMocks.sendCommunication).not.toHaveBeenCalled();
  });

  it("02 → 03 → 04 → 05 → 07: 24, poi 26 con Mario già incluso, riepilogo, sheet, invio, dettaglio", async () => {
    const tree = await render();

    await type(tree, "compose-title", "Convocazione allenamento");
    await type(tree, "compose-body", BODY);
    await press(tree, "compose-add-attachment");
    expect(texts(tree)).toContain("Programma allenamento.pdf");
    await press(tree, "compose-continue");

    // 02
    expect(texts(tree)).toEqual(expect.arrayContaining(["Destinatari", "2 di 3", "Tutta la Società", "Squadre", "Persone specifiche"]));
    expect(texts(tree)).toEqual(expect.arrayContaining(["24 persone", "27 persone", "22 persone"]));
    await press(tree, "compose-team-prima");
    await settle();
    expect(texts(tree)).toContain("24 destinatari");
    expect(has(tree, "compose-person-included-mario")).toBe(true);
    expect(texts(tree)).toContain("Già inclusa");

    // 03
    await press(tree, "compose-person-andrea");
    await press(tree, "compose-person-paolo");
    await settle();
    expect(texts(tree)).toContain("26 destinatari");
    /* Nessuna seconda casella per Mario (QA-033). */
    expect(byTestID(tree, "compose-person-mario")).toHaveLength(0);

    // 04
    await press(tree, "compose-continue");
    const summary = texts(tree);
    expect(summary).toEqual(expect.arrayContaining([
      "Riepilogo",
      "3 di 3",
      "Dettagli invio",
      "Da",
      "Prima squadra + 2 persone",
      "26 destinatari",
      "Condivisione",
      "Non consentita",
      "Anteprima",
      "Convocazione allenamento",
      BODY,
      "Programma allenamento.pdf",
    ]));
    expect(summary.some((text) => /Inviata|Letture|Categoria/.test(text))).toBe(false);
    expect(sheetVisible(tree)).toBe(false);

    // 05
    await press(tree, "compose-send");
    expect(sheetVisible(tree)).toBe(true);
    expect(texts(tree)).toEqual(expect.arrayContaining([
      "Inviare la comunicazione?",
      "La comunicazione verrà inviata a 26 persone. Dopo l'invio il contenuto non potrà essere modificato.",
    ]));
    expect(serviceMocks.sendCommunication).not.toHaveBeenCalled();

    // 07
    await press(tree, "compose-confirm-send");
    expect(serviceMocks.sendCommunication).toHaveBeenCalledTimes(1);
    const [input] = serviceMocks.sendCommunication.mock.calls[0];
    expect(input).toMatchObject({
      body: BODY,
      clubId: "club-1",
      intent: { mode: "selected", personIds: ["andrea", "paolo"], teamIds: ["prima"] },
      shareable: false,
      source: "dashboard",
      title: "Convocazione allenamento",
    });
    expect(input.attachmentIds).toHaveLength(1);
    expect(input.audienceToken).toBe(serverPreview(input.intent).token);
    expect(toast.showToast).toHaveBeenCalledWith(expect.objectContaining({ message: "Comunicazione inviata" }));
    expect(routerMocks.replace).toHaveBeenCalledWith("/society-communications/c-new?clubId=club-1&origin=dashboard&sent=1");
  });

  it("Annulla nella sheet torna al riepilogo senza effetti (QA-054)", async () => {
    const tree = await render();
    await toSummary(tree);
    await press(tree, "compose-send");
    await press(tree, "compose-confirm-cancel");

    expect(sheetVisible(tree)).toBe(false);
    expect(texts(tree)).toContain("Riepilogo");
    expect(serviceMocks.sendCommunication).not.toHaveBeenCalled();
  });
});

describe("audience cambiata (§19, screen 06)", () => {
  it("AUDIENCE_CHANGED dal comando: riepilogo a 25, banner, nessun invio finché non si riconferma", async () => {
    const tree = await render();
    await toSummary(tree);
    await press(tree, "compose-send");

    serviceMocks.sendCommunication.mockResolvedValueOnce({
      preview: preview({ extraCount: 1, label: "Prima squadra + 1 persona", recipientCount: 25, token: "t25:prima:andrea", unavailablePersonIds: ["paolo"] }),
      status: "audience_changed",
    });
    await press(tree, "compose-confirm-send");

    expect(sheetVisible(tree)).toBe(false);
    expect(texts(tree)).toEqual(expect.arrayContaining([
      "L'elenco dei destinatari è cambiato. Controlla il riepilogo e conferma di nuovo.",
      "Prima squadra + 1 persona",
      "25 destinatari",
      "Convocazione allenamento",
      BODY,
    ]));
    expect(routerMocks.replace).not.toHaveBeenCalled();

    /* Nuova conferma: la sheet riapre a 25, con l'intento senza Paolo. */
    await press(tree, "compose-send");
    expect(sheetVisible(tree)).toBe(true);
    expect(texts(tree)).toContain(
      "La comunicazione verrà inviata a 25 persone. Dopo l'invio il contenuto non potrà essere modificato.",
    );
    await press(tree, "compose-confirm-send");
    const second = serviceMocks.sendCommunication.mock.calls[1][0];
    expect(second.intent.personIds).toEqual(["andrea"]);
    expect(second.operationKey).not.toBe(serviceMocks.sendCommunication.mock.calls[0][0].operationKey);
  });

  it("26 → 26 con un'altra persona: niente sheet, banner e riepilogo da riconfermare (QA-045, QA-046)", async () => {
    const tree = await render();
    await toSummary(tree);

    serviceMocks.resolveCommunicationAudience.mockResolvedValueOnce(
      preview({ extraCount: 2, label: "Prima squadra + 2 persone", recipientCount: 26, token: "t26-swapped" }),
    );
    await press(tree, "compose-send");

    expect(sheetVisible(tree)).toBe(false);
    expect(texts(tree)).toContain("L'elenco dei destinatari è cambiato. Controlla il riepilogo e conferma di nuovo.");
    expect(serviceMocks.sendCommunication).not.toHaveBeenCalled();
  });
});

describe("esito incerto (§21, QA-057, QA-064)", () => {
  it("risposta persa ma commit avvenuto: l'esito si recupera, nessun secondo invio", async () => {
    const tree = await render();
    await toSummary(tree);
    await press(tree, "compose-send");

    serviceMocks.sendCommunication.mockRejectedValueOnce(new CommunicationsError("NETWORK"));
    serviceMocks.fetchCommunicationSendResult.mockResolvedValueOnce({ clubId: "club-1", communicationId: "c-new", status: "sent" });
    await press(tree, "compose-confirm-send");

    const key = serviceMocks.sendCommunication.mock.calls[0][0].operationKey;
    expect(serviceMocks.fetchCommunicationSendResult).toHaveBeenCalledWith(key);
    expect(serviceMocks.sendCommunication).toHaveBeenCalledTimes(1);
    expect(routerMocks.replace).toHaveBeenCalledWith("/society-communications/c-new?clubId=club-1&origin=dashboard&sent=1");
  });

  it("esito non accertato: nessun «non inviata», Riprova riusa la stessa chiave", async () => {
    const tree = await render();
    await toSummary(tree);
    await press(tree, "compose-send");

    serviceMocks.sendCommunication.mockRejectedValueOnce(new CommunicationsError("NETWORK"));
    serviceMocks.fetchCommunicationSendResult.mockResolvedValueOnce({ status: "not_found" });
    await press(tree, "compose-confirm-send");

    expect(texts(tree)).toContain(
      "Non siamo riusciti a verificare l'esito dell'invio. Riprova: la comunicazione non verrà inviata due volte.",
    );
    expect(texts(tree).some((text) => /Non è stato possibile inviare/.test(text))).toBe(false);
    expect(texts(tree)).toContain("Riprova");

    await press(tree, "compose-send");
    const [first, second] = serviceMocks.sendCommunication.mock.calls.map(([input]) => input);
    expect(second.operationKey).toBe(first.operationKey);
    expect(routerMocks.replace).toHaveBeenCalled();
  });
});

describe("recupero alla riapertura (§9, §21)", () => {
  it("un invio rimasto da verificare si accerta all'apertura successiva, senza reinviare", async () => {
    await AsyncStorage.setItem("communications.pending-send.v1:sega", JSON.stringify({ clubId: "club-1", operationKey: "nonce:abc" }));
    serviceMocks.fetchCommunicationSendResult.mockResolvedValueOnce({ clubId: "club-1", communicationId: "c-old", status: "sent" });
    await render();

    expect(serviceMocks.fetchCommunicationSendResult).toHaveBeenCalledWith("nonce:abc");
    expect(toast.showToast).toHaveBeenCalledWith(expect.objectContaining({ message: "La comunicazione precedente risulta inviata." }));
    expect(await AsyncStorage.getItem("communications.pending-send.v1:sega")).toBeNull();
    expect(serviceMocks.sendCommunication).not.toHaveBeenCalled();
  });

  it("deep link senza capability: «Non puoi creare comunicazioni», non «permessi persi»", async () => {
    serviceMocks.fetchCommunicationComposeContext.mockRejectedValue(new CommunicationsError("FORBIDDEN"));
    const tree = await render();

    expect(texts(tree)).toContain("Non puoi creare comunicazioni");
    expect(texts(tree)).not.toContain("Non hai più i permessi per inviare questa comunicazione.");
  });
});

describe("varianti non disegnate (§28)", () => {
  it("Tutta la Società: esclusiva, le sezioni granulari spariscono", async () => {
    const tree = await render();
    await type(tree, "compose-title", "Titolo");
    await type(tree, "compose-body", "Corpo");
    await press(tree, "compose-continue");
    await press(tree, "compose-whole-society");
    await settle();

    expect(has(tree, "compose-whole-society-summary")).toBe(true);
    expect(texts(tree)).not.toContain("Squadre");
    expect(texts(tree)).toContain("73 destinatari");
    expect(serviceMocks.resolveCommunicationAudience).toHaveBeenLastCalledWith("club-1", {
      mode: "society",
      personIds: [],
      teamIds: [],
    });
  });

  it("scope di squadra: niente Tutta la Società", async () => {
    serviceMocks.fetchCommunicationComposeContext.mockResolvedValue({
      ...CONTEXT,
      canWholeSociety: false,
      teams: [CONTEXT.teams[1]],
    });
    const tree = await render();
    await type(tree, "compose-title", "Titolo");
    await type(tree, "compose-body", "Corpo");
    await press(tree, "compose-continue");

    expect(texts(tree)).not.toContain("Tutta la Società");
    expect(texts(tree)).toContain("Primavera");
  });

  it("zero destinatari: Continua disabilitato con la ragione (QA-030)", async () => {
    const tree = await render();
    await type(tree, "compose-title", "Titolo");
    await type(tree, "compose-body", "Corpo");
    await press(tree, "compose-continue");

    const [cta] = tree.root.findAll((node) => node.props?.testID === "compose-continue" && node.props.accessibilityHint !== undefined);
    expect(texts(tree)).toContain("0 destinatari");
    expect(cta?.props.disabled).toBe(true);
    expect(cta?.props.accessibilityHint).toBe("Seleziona almeno un destinatario per continuare.");
  });

  it("formato non supportato: avviso, nessuna riga «caricata» (QA-018)", async () => {
    picker.pickCommunicationFile.mockResolvedValueOnce({ fileName: "video.mp4", mimeType: "video/mp4", sizeBytes: 10, uri: "file:///v.mp4" });
    const tree = await render();
    await press(tree, "compose-add-attachment");

    expect(texts(tree)).toContain("Formato non supportato. Usa PDF, JPG, PNG o WEBP.");
    expect(texts(tree)).not.toContain("video.mp4");
    expect(serviceMocks.uploadCommunicationAttachment).not.toHaveBeenCalled();
  });

  it("upload fallito: errore nella riga, Riprova, testo conservato (QA-015)", async () => {
    serviceMocks.uploadCommunicationAttachment.mockRejectedValueOnce(new Error("boom"));
    const tree = await render();
    await type(tree, "compose-title", "Titolo conservato");
    await press(tree, "compose-add-attachment");

    expect(texts(tree)).toEqual(expect.arrayContaining(["Caricamento non riuscito.", "Riprova"]));
    const retry = tree.root.findAll((node) => String(node.props?.testID ?? "").startsWith("compose-attachment-retry-") && node.props.onPress);
    await act(async () => retry[0].props.onPress());
    await flush();
    expect(texts(tree)).not.toContain("Caricamento non riuscito.");
    const titleInput = tree.root.findAll((node) => node.props?.testID === "compose-title" && node.props.onChangeText);
    expect(titleInput[0].props.value).toBe("Titolo conservato");
  });

  it("Messaggi con più Società: selector preliminare «Crea comunicazione per», fuori dai tre step (QA-003)", async () => {
    routerMocks.params = { origin: "messages" };
    serviceMocks.fetchCommunicationPublisherSocieties.mockResolvedValue([
      { clubId: "club-1", clubName: "AC Como", isVerified: true, logoUrl: null },
      { clubId: "club-2", clubName: "US Cremonese", isVerified: false, logoUrl: null },
    ]);
    const tree = await render();

    expect(texts(tree)).toEqual(expect.arrayContaining(["Crea comunicazione per", "AC Como", "US Cremonese"]));
    expect(texts(tree).some((text) => / di 3$/.test(text))).toBe(false);
  });

  it("Messaggi con una sola Società: preselezionata", async () => {
    routerMocks.params = { origin: "messages" };
    identity.current = null;
    serviceMocks.fetchCommunicationPublisherSocieties.mockResolvedValue([
      { clubId: "club-1", clubName: "AC Como", isVerified: true, logoUrl: null },
    ]);
    const tree = await render();

    expect(texts(tree)).toEqual(expect.arrayContaining(["Nuova comunicazione", "1 di 3", "AC Como"]));
    expect(serviceMocks.fetchCommunicationComposeContext).toHaveBeenCalledWith("club-1");
  });

  it("permesso perso durante il flusso: invio impedito, copy dedicata (§7, QA-007)", async () => {
    const tree = await render();
    await toSummary(tree);
    await press(tree, "compose-send");

    serviceMocks.sendCommunication.mockRejectedValueOnce(new CommunicationsError("FORBIDDEN"));
    await press(tree, "compose-confirm-send");

    expect(texts(tree)).toContain("Non hai più i permessi per inviare questa comunicazione.");
    expect(texts(tree)).not.toContain("Prima squadra + 2 persone");
    expect(routerMocks.replace).not.toHaveBeenCalled();
  });

  it("offline prima dell'invio: nessun invio automatico", async () => {
    const tree = await render();
    await toSummary(tree);

    serviceMocks.resolveCommunicationAudience.mockRejectedValueOnce(new CommunicationsError("NETWORK"));
    await press(tree, "compose-send");

    expect(texts(tree)).toContain("Connessione assente. Riprova quando sei online.");
    expect(sheetVisible(tree)).toBe(false);
    expect(serviceMocks.sendCommunication).not.toHaveBeenCalled();
  });

  it("allegato ancora in caricamento: l'invio aspetta (QA-016)", async () => {
    let resolveUpload: (value: unknown) => void = () => {};
    serviceMocks.uploadCommunicationAttachment.mockImplementationOnce(
      () => new Promise((resolve) => { resolveUpload = resolve; }),
    );
    const tree = await render();
    await toSummary(tree);
    await press(tree, "compose-send");

    expect(texts(tree)).toContain("Attendi il completamento degli allegati.");
    expect(sheetVisible(tree)).toBe(false);
    resolveUpload({ assetId: "x", fileName: "f", mimeType: "application/pdf", sizeBytes: 1, storagePath: "p" });
  });
});
