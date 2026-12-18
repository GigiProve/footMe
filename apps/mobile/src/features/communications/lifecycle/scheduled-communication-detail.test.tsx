/**
 * DAS-REV-39 §18, §22 — dettaglio della programmata sui componenti reali:
 * screen 06 (Programmata, 8 destinatari attuali, niente Letture, Invia ora +
 * Modifica), 07 (menu), 08 (Elimina), 09 (Invio non effettuato), 10
 * (Riprogramma), 11 (Invia ora con conferma e nota). Gare con il worker:
 * già inviata, versione cambiata (QA-065 … QA-074).
 *
 * L'orologio è fissato al 22 settembre 2026, 15:45 italiane (solo `Date`):
 * «Domani, 09:00» è quello della tavola, non dipende dal giorno in cui girano i test.
 */
import React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CommunicationsError } from "../communications-service";
import type { AudiencePreview, ScheduledSocietyCommunicationDetail } from "../communications-types";
import { ScheduledCommunicationDetail } from "./ScheduledCommunicationDetail";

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

const toast = vi.hoisted(() => ({ showToast: vi.fn() }));
vi.mock("../../../ui", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return { ...actual, useToast: () => toast };
});

const serviceMocks = vi.hoisted(() => ({
  deleteCommunication: vi.fn(),
  fetchCommunicationComposeContext: vi.fn(),
  fetchCommunicationSendResult: vi.fn(),
  previewCommunicationSend: vi.fn(),
  returnCommunicationToDraft: vi.fn(),
  scheduleCommunication: vi.fn(),
  sendCommunicationNow: vi.fn(),
}));
vi.mock("../communications-service", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return { ...actual, ...serviceMocks };
});

const BODY = "Ci incontriamo il 25 settembre alle 09:00 in sala riunioni per preparare la prossima partita.";

const detail = (patch: Partial<ScheduledSocietyCommunicationDetail> = {}): ScheduledSocietyCommunicationDetail => ({
  attachments: [],
  audienceLabel: "Staff tecnico",
  body: BODY,
  canSend: true,
  communicationId: "c3",
  currentRecipientCount: 8,
  failure: null,
  scheduledAt: "2026-09-23T07:00:00Z",
  scheduledTimezone: "Europe/Rome",
  shareable: false,
  society: { id: "club-1", isVerified: true, logoUrl: null, name: "AC Como" },
  status: "scheduled",
  title: "Riunione staff tecnico",
  version: 4,
  ...patch,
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

const mounted: TestRenderer.ReactTestRenderer[] = [];

async function flush() {
  for (let i = 0; i < 8; i += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

const onBack = vi.fn();

async function render(data: ScheduledSocietyCommunicationDetail = detail()) {
  const client = new QueryClient({
    defaultOptions: { mutations: { retry: false }, queries: { gcTime: 0, retry: false, retryDelay: 0 } },
  });
  let tree!: TestRenderer.ReactTestRenderer;

  await act(async () => {
    tree = TestRenderer.create(
      <QueryClientProvider client={client}>
        <ScheduledCommunicationDetail clubId="club-1" detail={data} onBack={onBack} />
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

async function press(tree: TestRenderer.ReactTestRenderer, id: string) {
  const [node] = tree.root.findAll((candidate) => candidate.props?.testID === id && typeof candidate.props.onPress === "function");

  if (!node) throw new Error(`testID non trovato: ${id}`);

  await act(async () => {
    node.props.onPress();
  });
  await flush();
}

const visibleModal = (tree: TestRenderer.ReactTestRenderer, id: string) =>
  tree.root.findAll((node) => String(node.type) === "Modal").some((node) =>
    node.props.visible === true && node.findAll((child) => child.props?.testID === id).length > 0,
  );

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-09-22T13:45:00Z"));
  routerMocks.params = { clubId: "club-1", origin: "dashboard" };
  serviceMocks.previewCommunicationSend.mockResolvedValue(preview());
  serviceMocks.sendCommunicationNow.mockResolvedValue({ communicationId: "c3", recipientCount: 8, replayed: false, status: "sent" });
  serviceMocks.deleteCommunication.mockResolvedValue({ status: "deleted" });
  serviceMocks.returnCommunicationToDraft.mockResolvedValue({ communicationId: "c3", status: "draft" });
  serviceMocks.scheduleCommunication.mockResolvedValue({ ambiguous: false, communicationId: "c3", recipientCount: 8, status: "scheduled" });
  serviceMocks.fetchCommunicationComposeContext.mockResolvedValue({
    canDraft: true,
    canWholeSociety: true,
    limits: {},
    schedulePolicy: { maxHorizonDays: 365, minLeadMinutes: 5 },
    society: { id: "club-1", isVerified: true, logoUrl: null, name: "AC Como" },
    teams: [],
    timezone: "Europe/Rome",
  });
});

afterEach(() => {
  mounted.splice(0).forEach((tree) => act(() => tree.unmount()));
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe("Comunicazione programmata (screen 06)", () => {
  it("Società, stato, titolo, invio «Domani, 09:00», destinatari ATTUALI, condivisione, messaggio, nota", async () => {
    const tree = await render();
    const all = texts(tree);

    expect(all).toEqual(
      expect.arrayContaining([
        "Comunicazione programmata",
        "AC Como",
        "Programmata",
        "Riunione staff tecnico",
        "Invio",
        "Domani, 09:00",
        "Destinatari",
        "Staff tecnico",
        "8 destinatari attuali",
        "Condivisione",
        "Non consentita",
        "Messaggio",
        BODY,
        "I destinatari saranno aggiornati al momento dell'invio.",
        "Invia ora",
        "Modifica",
      ]),
    );
    /* Prima dell'invio le Letture non esistono: nemmeno «non disponibile» (§18, QA-050). */
    expect(all.some((text) => /Letture|Inviata|\d+ di \d+/.test(text))).toBe(false);
    expect(all).not.toContain("Invio non effettuato");
  });

  it("senza conteggio disponibile non si inventa uno zero", async () => {
    const tree = await render(detail({ currentRecipientCount: null }));

    expect(texts(tree).some((text) => /destinatari attuali/.test(text))).toBe(false);
    expect(texts(tree)).toContain("Staff tecnico");
  });

  it("senza capability di invio nessuna azione di scrittura", async () => {
    const tree = await render(detail({ canSend: false }));

    expect(texts(tree)).not.toContain("Invia ora");
    expect(texts(tree)).not.toContain("Modifica");
    expect(tree.root.findAll((node) => node.props?.testID === "scheduled-communication-menu")).toHaveLength(0);
  });

  it("Modifica riapre il composer sulla stessa programmata (la data non cambia)", async () => {
    const tree = await render();

    await press(tree, "scheduled-edit");

    expect(routerMocks.push).toHaveBeenCalledWith("/communication-compose?origin=dashboard&clubId=club-1&communicationId=c3");
  });
});

describe("Invio non effettuato (screen 09)", () => {
  it("banner contenuto, motivo leggibile, «Previsto oggi alle 09:00», azioni lecite invariate", async () => {
    const tree = await render(
      detail({
        failure: { code: "audience_empty", failedAt: "2026-09-22T07:00:05Z" },
        scheduledAt: "2026-09-22T07:00:00Z",
      }),
    );

    expect(texts(tree)).toEqual(
      expect.arrayContaining([
        "Invio non effettuato",
        "Controlla la comunicazione prima di riprovare.",
        "Non ci sono destinatari disponibili per questa comunicazione.",
        "Previsto",
        "oggi alle 09:00",
        "Invia ora",
        "Modifica",
      ]),
    );
    /* Mai un successo parziale né una riga Letture a zero (§22). */
    expect(texts(tree).some((text) => /Letture|Inviata/.test(text))).toBe(false);
  });

  it("con audience vuota «Modifica» porta direttamente ai destinatari (§22)", async () => {
    const tree = await render(
      detail({ failure: { code: "audience_empty", failedAt: "2026-09-22T07:00:05Z" }, scheduledAt: "2026-09-22T07:00:00Z" }),
    );

    await press(tree, "scheduled-edit");

    expect(routerMocks.push).toHaveBeenCalledWith("/communication-compose?origin=dashboard&clubId=club-1&communicationId=c3&step=2");
  });
});

describe("Invia ora (screen 11, §15)", () => {
  it("conferma con conteggio dinamico e nota; Annulla non invia; il commando porta token e versione", async () => {
    const tree = await render();

    await press(tree, "scheduled-send-now");

    expect(serviceMocks.previewCommunicationSend).toHaveBeenCalledWith({ clubId: "club-1", communicationId: "c3" });
    expect(visibleModal(tree, "scheduled-send-now-sheet")).toBe(true);
    expect(texts(tree)).toEqual(
      expect.arrayContaining([
        "Inviare ora la comunicazione?",
        "La comunicazione verrà inviata a 8 persone. Dopo l'invio il contenuto non potrà essere modificato.",
        "L'invio programmato verrà annullato.",
        "Invia comunicazione",
      ]),
    );

    await press(tree, "scheduled-send-now-sheet-cancel");
    expect(serviceMocks.sendCommunicationNow).not.toHaveBeenCalled();
    expect(visibleModal(tree, "scheduled-send-now-sheet")).toBe(false);

    await press(tree, "scheduled-send-now");
    await press(tree, "scheduled-send-now-sheet-confirm");

    expect(serviceMocks.sendCommunicationNow).toHaveBeenCalledTimes(1);
    expect(serviceMocks.sendCommunicationNow.mock.calls[0][0]).toMatchObject({
      audienceToken: "tok8",
      clubId: "club-1",
      communicationId: "c3",
      expectedVersion: 4,
      source: "dashboard",
    });
    expect(toast.showToast).toHaveBeenCalledWith(expect.objectContaining({ message: "Comunicazione inviata" }));
  });

  it("il conteggio nella conferma è quello corrente, non fisso a 8", async () => {
    serviceMocks.previewCommunicationSend.mockResolvedValue(preview({ recipientCount: 12 }));
    const tree = await render();

    await press(tree, "scheduled-send-now");

    expect(texts(tree)).toContain("La comunicazione verrà inviata a 12 persone. Dopo l'invio il contenuto non potrà essere modificato.");
  });

  it("AUDIENCE_CHANGED: nessun invio, anteprima aggiornata, nuova conferma richiesta (QA-037)", async () => {
    serviceMocks.sendCommunicationNow.mockResolvedValueOnce({ preview: preview({ token: "tok8-swapped" }), status: "audience_changed" });
    const tree = await render();

    await press(tree, "scheduled-send-now");
    await press(tree, "scheduled-send-now-sheet-confirm");

    expect(texts(tree)).toContain("L'elenco dei destinatari è cambiato. Controlla il riepilogo e conferma di nuovo.");
    expect(visibleModal(tree, "scheduled-send-now-sheet")).toBe(true);
    expect(toast.showToast).not.toHaveBeenCalled();

    await press(tree, "scheduled-send-now-sheet-confirm");

    expect(serviceMocks.sendCommunicationNow).toHaveBeenCalledTimes(2);
    expect(serviceMocks.sendCommunicationNow.mock.calls[1][0].audienceToken).toBe("tok8-swapped");
  });

  it("il worker ha già inviato: si dice com'è andata, nessun successo inventato (QA-061)", async () => {
    serviceMocks.sendCommunicationNow.mockRejectedValue(
      new CommunicationsError("INVALID_STATE", "COMMUNICATION_INVALID_STATE:sent", "sent"),
    );
    const tree = await render();

    await press(tree, "scheduled-send-now");
    await press(tree, "scheduled-send-now-sheet-confirm");

    expect(texts(tree)).toContain("La comunicazione è stata già inviata.");
    expect(toast.showToast).not.toHaveBeenCalledWith(expect.objectContaining({ message: "Comunicazione inviata" }));
  });

  it("risposta persa: si verifica con la STESSA chiave prima di proporre un nuovo invio (QA-073)", async () => {
    serviceMocks.sendCommunicationNow.mockRejectedValue(new CommunicationsError("NETWORK", "Network request failed"));
    serviceMocks.fetchCommunicationSendResult.mockResolvedValue({ clubId: "club-1", communicationId: "c3", status: "sent" });
    const tree = await render();

    await press(tree, "scheduled-send-now");
    await press(tree, "scheduled-send-now-sheet-confirm");

    const key = serviceMocks.sendCommunicationNow.mock.calls[0][0].operationKey;

    expect(serviceMocks.fetchCommunicationSendResult).toHaveBeenCalledWith(key);
    expect(serviceMocks.sendCommunicationNow).toHaveBeenCalledTimes(1);
    expect(toast.showToast).toHaveBeenCalledWith(expect.objectContaining({ message: "Comunicazione inviata" }));
  });
});

describe("menu (screen 07) e Elimina (screen 08)", () => {
  it("menu: Riprogramma invio, Torna a bozza, Elimina comunicazione", async () => {
    const tree = await render();

    await press(tree, "scheduled-communication-menu");

    expect(texts(tree)).toEqual(
      expect.arrayContaining(["Gestisci comunicazione", "Riprogramma invio", "Torna a bozza", "Elimina comunicazione"]),
    );
  });

  it("Elimina: conferma distruttiva; Annulla non produce alcun effetto (QA-070); Conferma elimina con la versione", async () => {
    const tree = await render();

    await press(tree, "scheduled-communication-menu");
    await press(tree, "action-sheet-delete");

    expect(visibleModal(tree, "scheduled-delete-sheet")).toBe(true);
    expect(texts(tree)).toEqual(
      expect.arrayContaining(["Eliminare la comunicazione?", "La comunicazione programmata verrà eliminata e non sarà inviata."]),
    );

    await press(tree, "scheduled-delete-sheet-cancel");
    expect(serviceMocks.deleteCommunication).not.toHaveBeenCalled();

    await press(tree, "scheduled-communication-menu");
    await press(tree, "action-sheet-delete");
    await press(tree, "scheduled-delete-sheet-confirm");

    expect(serviceMocks.deleteCommunication).toHaveBeenCalledWith({ clubId: "club-1", communicationId: "c3", expectedVersion: 4 });
    expect(toast.showToast).toHaveBeenCalledWith(expect.objectContaining({ message: "Comunicazione eliminata" }));
    expect(onBack).toHaveBeenCalled();
  });

  it("Elimina contro il worker che ha già inviato: non si finge eliminata (§18)", async () => {
    serviceMocks.deleteCommunication.mockRejectedValue(
      new CommunicationsError("INVALID_STATE", "COMMUNICATION_INVALID_STATE:sent", "sent"),
    );
    const tree = await render();

    await press(tree, "scheduled-communication-menu");
    await press(tree, "action-sheet-delete");
    await press(tree, "scheduled-delete-sheet-confirm");

    expect(texts(tree)).toContain("La comunicazione è stata già inviata.");
    expect(toast.showToast).not.toHaveBeenCalledWith(expect.objectContaining({ message: "Comunicazione eliminata" }));
    expect(onBack).not.toHaveBeenCalled();
  });

  it("Torna a bozza: stesso id e versione, nessuna conferma aggiuntiva (§18)", async () => {
    const tree = await render();

    await press(tree, "scheduled-communication-menu");
    await press(tree, "action-sheet-return-to-draft");

    expect(serviceMocks.returnCommunicationToDraft).toHaveBeenCalledWith({
      clubId: "club-1",
      communicationId: "c3",
      expectedVersion: 4,
    });
    expect(toast.showToast).toHaveBeenCalledWith(expect.objectContaining({ message: "Comunicazione riportata a bozza" }));
    expect(onBack).toHaveBeenCalled();
  });

  it("versione cambiata da un altro admin: si dice e si rilegge, nessun effetto (QA-025)", async () => {
    serviceMocks.returnCommunicationToDraft.mockRejectedValue(new CommunicationsError("VERSION_CONFLICT", "COMMUNICATION_VERSION_CONFLICT"));
    const tree = await render();

    await press(tree, "scheduled-communication-menu");
    await press(tree, "action-sheet-return-to-draft");

    expect(texts(tree)).toContain("La comunicazione è cambiata. Controlla e riprova.");
    expect(onBack).not.toHaveBeenCalled();
  });
});

describe("Riprogramma invio (screen 10, §16)", () => {
  it("stesso sheet con data e ora correnti; manda data/ora CIVILI e il fuso della programmata", async () => {
    const tree = await render(detail({ scheduledAt: "2026-09-24T08:00:00Z" }));

    await press(tree, "scheduled-communication-menu");
    await press(tree, "action-sheet-reschedule");

    expect(visibleModal(tree, "schedule-sheet")).toBe(true);
    expect(texts(tree)).toEqual(
      expect.arrayContaining([
        "Riprogramma invio",
        "Scegli la nuova data e ora di invio della comunicazione.",
        "24 settembre 2026",
        "10:00",
        "Ora italiana",
        "I destinatari saranno aggiornati al momento dell'invio.",
        "Riprogramma comunicazione",
      ]),
    );

    await press(tree, "schedule-submit");

    expect(serviceMocks.scheduleCommunication).toHaveBeenCalledTimes(1);
    expect(serviceMocks.scheduleCommunication.mock.calls[0][0]).toMatchObject({
      clubId: "club-1",
      communicationId: "c3",
      expectedVersion: 4,
      localDate: "2026-09-24",
      localTime: "10:00",
      timezone: "Europe/Rome",
    });
    expect(toast.showToast).toHaveBeenCalledWith(expect.objectContaining({ message: "Invio riprogrammato" }));
    expect(visibleModal(tree, "schedule-sheet")).toBe(false);
  });

  it("Annulla conserva la programmazione iniziale", async () => {
    const tree = await render();

    await press(tree, "scheduled-communication-menu");
    await press(tree, "action-sheet-reschedule");
    await press(tree, "schedule-cancel");

    expect(serviceMocks.scheduleCommunication).not.toHaveBeenCalled();
    expect(visibleModal(tree, "schedule-sheet")).toBe(false);
  });

  it("orario non valido dal server: errore inline, campi conservati, sheet aperto (QA-043)", async () => {
    serviceMocks.scheduleCommunication.mockRejectedValue(
      new CommunicationsError("SCHEDULE_INVALID", "COMMUNICATION_SCHEDULE_INVALID:nonexistent", "nonexistent"),
    );
    const tree = await render();

    await press(tree, "scheduled-communication-menu");
    await press(tree, "action-sheet-reschedule");
    await press(tree, "schedule-submit");

    expect(visibleModal(tree, "schedule-sheet")).toBe(true);
    expect(texts(tree)).toContain("Quest'ora non esiste nel giorno del cambio dell'ora legale. Scegli un altro orario.");
    expect(texts(tree)).toContain("23 settembre 2026");
  });

  it("ora ambigua: la risposta lo dice, nessuna normalizzazione nascosta (QA-045)", async () => {
    serviceMocks.scheduleCommunication.mockResolvedValue({ ambiguous: true, communicationId: "c3", recipientCount: 8, status: "scheduled" });
    const tree = await render();

    await press(tree, "scheduled-communication-menu");
    await press(tree, "action-sheet-reschedule");
    await press(tree, "schedule-submit");

    expect(toast.showToast).toHaveBeenCalledWith(
      expect.objectContaining({ message: "L'ora scelta ricorre due volte per il cambio dell'ora legale: l'invio avverrà alla prima." }),
    );
  });
});
