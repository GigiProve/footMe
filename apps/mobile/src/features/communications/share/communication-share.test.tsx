/**
 * DAS-REV-38 §12–§18, §20, §24 — il flusso Condividi di una Communication,
 * montato sui componenti reali (dettaglio personale, pannello, vista «Invia su
 * PROLINK») con i soli servizi sostituiti: quello che la tavola rende
 * osservabile (screen 04–08) e quello che la specifica rende vincolante.
 */
import React from "react";
import { Share } from "react-native";
import TestRenderer, { act } from "react-test-renderer";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ToastProvider } from "../../../ui";
import { countTestId, hostByTestId, textOf } from "../../feed/components/feed-test-helpers";
import type { ShareDestinationPayload, ShareRecipient } from "../../share/share-types";
import { CommunicationsError } from "../communications-service";
import type { MyCommunicationDetail } from "../communications-types";
import { CommunicationDetailScreen } from "../detail/CommunicationDetailScreen";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mocks = vi.hoisted(() => ({
  back: vi.fn(),
  fetchCommunicationPublicToken: vi.fn(),
  fetchMyCommunication: vi.fn(),
  fetchShareRecipients: vi.fn(),
  markMyCommunicationRead: vi.fn(),
  push: vi.fn(),
  recordContentShareEvent: vi.fn(),
  replace: vi.fn(),
  sendContentShare: vi.fn(),
  setStringAsync: vi.fn(),
}));

vi.mock("expo-clipboard", () => ({ setStringAsync: mocks.setStringAsync }));

vi.mock("expo-router", async () => {
  const ReactModule = await import("react");

  return {
    useFocusEffect: (callback: () => void) => ReactModule.useEffect(() => callback(), [callback]),
    useRouter: () => ({
      back: mocks.back,
      canGoBack: () => true,
      push: mocks.push,
      replace: mocks.replace,
    }),
  };
});

vi.mock("../../auth/use-session", () => ({
  useSession: () => ({ profile: { id: "mario" } }),
}));

vi.mock("../communications-service", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();

  return {
    ...actual,
    fetchCommunicationPublicToken: mocks.fetchCommunicationPublicToken,
    fetchMyCommunication: mocks.fetchMyCommunication,
    markMyCommunicationRead: mocks.markMyCommunicationRead,
  };
});

vi.mock("../../share/share-service", () => ({
  fetchShareRecipients: mocks.fetchShareRecipients,
  recordContentShareEvent: mocks.recordContentShareEvent,
  sendContentShare: mocks.sendContentShare,
}));

// Il debounce reale (e la catena del composer) non servono: il valore passa subito.
vi.mock("../../post-composer/use-mention-autocomplete", () => ({
  SEARCH_DEBOUNCE_MS: 0,
  useDebouncedValue: <T,>(value: T) => value,
}));

vi.mock("../../dashboard/groups/groups-service", () => ({
  fetchGroupAvatarUrl: vi.fn().mockResolvedValue(null),
}));

const BODY =
  "L’allenamento di domani è anticipato alle ore 17:30. Il ritrovo è previsto alle 17:00 presso il centro sportivo.";
const TOKEN = "ab".repeat(32);
const SOCIETY = { id: "club-1", isVerified: true, logoUrl: null, name: "AC Como" };

const myDetail = (patch: Partial<MyCommunicationDetail> = {}): MyCommunicationDetail => ({
  attachments: [],
  body: BODY,
  communicationId: "c1",
  publishedAt: new Date().toISOString(),
  readAt: null,
  shareable: true,
  society: SOCIETY,
  title: "Convocazione allenamento",
  ...patch,
});

function recipientRow(overrides: Partial<ShareRecipient>): ShareRecipient {
  return {
    available: true,
    avatarUrl: null,
    clubId: null,
    contextLabel: null,
    conversationId: null,
    displayName: "",
    groupAvatarPath: null,
    isVerified: false,
    key: "",
    kind: "direct",
    participantCount: null,
    profileId: null,
    role: null,
    ...overrides,
  };
}

/** Screen 07: Marco Bianchi (DIRECT), Luca Ferri (persona senza DIRECT), Staff Primavera (GROUP). */
const ROWS: ShareRecipient[] = [
  recipientRow({ conversationId: "c-marco", displayName: "Marco Bianchi", key: "conv:c-marco", kind: "direct" }),
  recipientRow({ displayName: "Luca Ferri", key: "profile:luca", kind: "person", profileId: "luca" }),
  recipientRow({
    conversationId: "g-staff",
    displayName: "Staff Primavera",
    key: "conv:g-staff",
    kind: "group",
    participantCount: 12,
  }),
];

type Outcome = { retryable?: boolean };

/** Esiti del server: i `failing` (suffisso della delivery_key) falliscono. */
function resultFor(
  destinations: ShareDestinationPayload[],
  failing: Record<string, Outcome> = {},
) {
  const outcomes = destinations.map((destination) => {
    const failure = Object.entries(failing).find(([key]) => destination.delivery_key.endsWith(key));

    return {
      conversationId: failure ? null : "conv-x",
      deliveryKey: destination.delivery_key,
      messageId: failure ? null : "m1",
      ok: !failure,
      retryable: failure ? failure[1].retryable !== false : false,
    };
  });
  const okCount = outcomes.filter((outcome) => outcome.ok).length;

  return {
    outcomes,
    status: okCount === outcomes.length ? "ok" : okCount === 0 ? "failed" : "partial",
  };
}

const mounted: TestRenderer.ReactTestRenderer[] = [];

async function flush() {
  for (let i = 0; i < 6; i += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

async function mount() {
  const client = new QueryClient({
    defaultOptions: { mutations: { retry: false }, queries: { gcTime: 0, retry: false, retryDelay: 0 } },
  });
  let tree!: TestRenderer.ReactTestRenderer;

  await act(async () => {
    tree = TestRenderer.create(
      <QueryClientProvider client={client}>
        <ToastProvider>
          <CommunicationDetailScreen communicationId="c1" />
        </ToastProvider>
      </QueryClientProvider>,
    );
  });
  mounted.push(tree);
  await flush();

  return tree;
}

function textUnder(node: TestRenderer.ReactTestInstance): string {
  return node
    .findAll((child) => String(child.type) === "Text")
    .map((child) => child.children.filter((part): part is string => typeof part === "string").join(""))
    .join(" | ");
}

function modals(tree: TestRenderer.ReactTestRenderer) {
  return tree.root.findAll((node) => (node.type as unknown) === "Modal");
}

const sheetVisible = (tree: TestRenderer.ReactTestRenderer) => modals(tree)[0].props.visible as boolean;
const pickerVisible = (tree: TestRenderer.ReactTestRenderer) => modals(tree)[1].props.visible as boolean;

/** Su iOS il passaggio pannello ↔ vista completa all'`onDismiss` del Modal che si chiude. */
async function dismiss(tree: TestRenderer.ReactTestRenderer, index: 0 | 1) {
  await act(async () => {
    modals(tree)[index].props.onDismiss();
  });
  await flush();
}

async function press(tree: TestRenderer.ReactTestRenderer, testID: string) {
  const target = hostByTestId(tree, testID).find((node) => typeof node.props.onPress === "function");

  if (!target) {
    throw new Error(`Nessun elemento premibile con testID "${testID}"`);
  }

  await act(async () => {
    target.props.onPress();
  });
  await flush();
}

async function openPanel(tree: TestRenderer.ReactTestRenderer) {
  await press(tree, "communication-share-button");
}

/** Pannello → «Invia su PROLINK» → vista a schermo intero con le tre destinazioni selezionate. */
async function openPickerWithThree(tree: TestRenderer.ReactTestRenderer) {
  await openPanel(tree);
  await press(tree, "communication-share-prolink");
  await dismiss(tree, 0);
  await press(tree, "share-recipient-conv:c-marco");
  await press(tree, "share-recipient-profile:luca");
  await press(tree, "share-recipient-conv:g-staff");
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.fetchMyCommunication.mockResolvedValue(myDetail());
  mocks.markMyCommunicationRead.mockResolvedValue({
    communicationId: "c1",
    firstRead: true,
    readAt: "2026-12-18T14:40:00Z",
  });
  mocks.fetchShareRecipients.mockResolvedValue({ items: ROWS, nextCursor: null });
  mocks.fetchCommunicationPublicToken.mockResolvedValue(TOKEN);
  mocks.recordContentShareEvent.mockResolvedValue(undefined);
  mocks.setStringAsync.mockResolvedValue(true);
  mocks.sendContentShare.mockImplementation(async (input: { destinations: ShareDestinationPayload[] }) =>
    resultFor(input.destinations),
  );
});

afterEach(() => {
  mounted.splice(0).forEach((tree) => act(() => tree.unmount()));
  vi.restoreAllMocks();
});

describe("Dettaglio personale: Condividi solo se shareable (§12, §13; screen 04, 05)", () => {
  it("shareable=false: nessun bottone Condividi, microcopy discreto e helper di lettura (screen 04)", async () => {
    mocks.fetchMyCommunication.mockResolvedValue(myDetail({ shareable: false }));
    const tree = await mount();
    const json = textOf(tree);

    expect(countTestId(tree, "communication-share-button")).toBe(0);
    expect(json).toContain("La comunicazione non è condivisibile.");
    expect(json).toContain("La comunicazione viene segnata come letta quando la apri.");
    expect(json).not.toContain("Condivisibile");
    // Il microcopy sta sopra l'helper della lettura.
    expect(json.indexOf("non è condivisibile")).toBeLessThan(json.indexOf("segnata come letta"));
  });

  it("shareable=true: una sola CTA Condividi, senza badge né testo di autorizzazione (screen 05)", async () => {
    const tree = await mount();
    const json = textOf(tree);

    expect(countTestId(tree, "communication-share-button")).toBe(1);
    expect(hostByTestId(tree, "communication-share-button")[0].props.accessibilityLabel).toBe("Condividi");
    expect(json).not.toContain("Condivisibile");
    expect(json).not.toContain("La comunicazione non è condivisibile.");
  });

  it("il tap Condividi apre il pannello e non tocca la prima lettura né invia nulla (§12, §14, QA-046)", async () => {
    const tree = await mount();

    expect(mocks.markMyCommunicationRead).toHaveBeenCalledTimes(1);

    await openPanel(tree);

    expect(sheetVisible(tree)).toBe(true);
    expect(mocks.markMyCommunicationRead).toHaveBeenCalledTimes(1);
    expect(mocks.sendContentShare).not.toHaveBeenCalled();
    expect(mocks.fetchCommunicationPublicToken).not.toHaveBeenCalled();
    expect(mocks.fetchShareRecipients).not.toHaveBeenCalled();
  });
});

describe("Pannello Condividi (§14; screen 06)", () => {
  it("preview compatta e tre azioni nell'ordine: Invia su PROLINK, Copia link, Condividi tramite…", async () => {
    const tree = await mount();

    await openPanel(tree);

    const panel = textUnder(hostByTestId(tree, "communication-share-panel")[0]);

    expect(panel).toContain("Condividi");
    expect(panel).toContain("AC Como");
    expect(panel).toContain("Convocazione allenamento");
    expect(panel.indexOf("Invia su PROLINK")).toBeGreaterThan(-1);
    expect(panel.indexOf("Invia su PROLINK")).toBeLessThan(panel.indexOf("Copia link"));
    expect(panel.indexOf("Copia link")).toBeLessThan(panel.indexOf("Condividi tramite…"));
    // Nessun corpo, conteggio, lettura o app esterna elencata.
    expect(panel).not.toContain("17:30");
    expect(panel).not.toMatch(/destinatari|lett[ae]|WhatsApp|Telegram|Instagram/i);
  });

  it("aprire il pannello non carica le conversazioni né il link (§14, §20)", async () => {
    const tree = await mount();

    await openPanel(tree);

    expect(mocks.fetchShareRecipients).not.toHaveBeenCalled();
    expect(mocks.fetchCommunicationPublicToken).not.toHaveBeenCalled();
  });
});

describe("Vista «Invia su PROLINK» e invio (§15, §16; screen 07)", () => {
  it("«Invia su PROLINK» porta alla vista unica: preview, ricerca, lista con check, messaggio facoltativo", async () => {
    const tree = await mount();

    await openPanel(tree);
    await press(tree, "communication-share-prolink");

    expect(sheetVisible(tree)).toBe(false);
    expect(mocks.sendContentShare).not.toHaveBeenCalled();

    await dismiss(tree, 0);

    expect(pickerVisible(tree)).toBe(true);
    expect(countTestId(tree, "communication-share-sheet")).toBe(1);
    expect(countTestId(tree, "communication-share-preview")).toBe(1);
    expect(countTestId(tree, "communication-share-search")).toBe(1);
    expect(countTestId(tree, "communication-share-message")).toBe(1);
    expect(textOf(tree)).toContain("Marco Bianchi");
    // Nessun secondo passo «Avanti» (§16) e nessun chip dei selezionati.
    expect(textOf(tree)).not.toContain("Avanti");
    expect(countTestId(tree, "share-next")).toBe(0);
  });

  it("senza selezione «Invia» non è eseguibile e il footer dice perché", async () => {
    const tree = await mount();

    await openPanel(tree);
    await press(tree, "communication-share-prolink");
    await dismiss(tree, 0);

    expect(hostByTestId(tree, "communication-share-cta")[0].props.disabled).toBe(true);
    expect(textOf(tree)).toContain("Seleziona almeno una conversazione.");
  });

  it("Marco, Luca e Staff: «3 conversazioni»; un tap su una riga non invia", async () => {
    const tree = await mount();

    await openPickerWithThree(tree);

    expect(textUnder(hostByTestId(tree, "communication-share-count")[0])).toBe("3 conversazioni");
    expect(countTestId(tree, "share-recipient-checked")).toBe(3);
    expect(mocks.sendContentShare).not.toHaveBeenCalled();
  });

  it("tastiera: con il messaggio a fuoco la preview si nasconde e le selezioni restano visibili (§28)", async () => {
    const tree = await mount();

    await openPickerWithThree(tree);
    await act(async () => {
      hostByTestId(tree, "communication-share-message")[0].props.onFocus?.({});
    });
    expect(countTestId(tree, "communication-share-preview")).toBe(0);
    expect(countTestId(tree, "share-recipient-checked")).toBe(3);

    await act(async () => {
      hostByTestId(tree, "communication-share-message")[0].props.onBlur?.({});
    });
    expect(countTestId(tree, "communication-share-preview")).toBe(1);
  });

  it("Invia manda UN batch con 3 destinazioni, contentType communication e il testo (§18)", async () => {
    const tree = await mount();

    await openPickerWithThree(tree);
    await act(async () => {
      hostByTestId(tree, "communication-share-message")[0].props.onChangeText("Ti giro la comunicazione.");
    });
    await press(tree, "communication-share-cta");

    expect(mocks.sendContentShare).toHaveBeenCalledTimes(1);

    const [input] = mocks.sendContentShare.mock.calls[0];

    expect(input).toMatchObject({
      contentId: "c1",
      contentType: "communication",
      text: "Ti giro la comunicazione.",
    });
    expect(input.destinations.map((d: ShareDestinationPayload) => d.kind)).toEqual([
      "conversation",
      "profile",
      "conversation",
    ]);
    expect(new Set(input.destinations.map((d: ShareDestinationPayload) => d.delivery_key)).size).toBe(3);
    // Nessuna metrica di condivisione per le Communication (§29), nessuna navigazione.
    expect(mocks.recordContentShareEvent).not.toHaveBeenCalled();
    expect(mocks.push).not.toHaveBeenCalled();
    expect(mocks.replace).not.toHaveBeenCalled();
  });

  it("il testo è facoltativo: solo reference è un invio valido", async () => {
    const tree = await mount();

    await openPickerWithThree(tree);
    await press(tree, "communication-share-cta");

    expect(mocks.sendContentShare.mock.calls[0][0].text).toBe("");
  });

  it("successo totale: il flusso si chiude e il toast sull'origine dice «Inviato a 3 conversazioni»", async () => {
    const tree = await mount();

    await openPickerWithThree(tree);
    await press(tree, "communication-share-cta");

    expect(pickerVisible(tree)).toBe(false);
    expect(sheetVisible(tree)).toBe(false);
    expect(textOf(tree)).toContain("Inviato a 3 conversazioni");
    // Si torna alla comunicazione di origine: il dettaglio è ancora montato.
    expect(countTestId(tree, "communication-detail")).toBe(1);
  });

  it("doppio tap su Invia: una sola chiamata", async () => {
    let resolveSend: (value: unknown) => void = () => undefined;
    mocks.sendContentShare.mockImplementation(() => new Promise((resolve) => (resolveSend = resolve)));
    const tree = await mount();

    await openPickerWithThree(tree);
    await act(async () => {
      const cta = hostByTestId(tree, "communication-share-cta").find(
        (node) => typeof node.props.onPress === "function",
      );

      cta?.props.onPress();
      cta?.props.onPress();
    });

    expect(mocks.sendContentShare).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveSend({ outcomes: [], status: "failed" });
    });
  });
});

describe("Esiti, retry parziale e fallimenti (§18, §24; screen 08)", () => {
  async function sendWithLucaFailing(outcome: Outcome = {}) {
    mocks.sendContentShare.mockImplementationOnce(async (input: { destinations: ShareDestinationPayload[] }) =>
      resultFor(input.destinations, { ":profile:luca": outcome }),
    );
    const tree = await mount();

    await openPickerWithThree(tree);
    await press(tree, "communication-share-cta");

    return tree;
  }

  it("parziale: «2 invii riusciti · 1 da riprovare», esiti per destinazione, helper e «Riprova invio»", async () => {
    const tree = await sendWithLucaFailing();
    const json = textUnder(hostByTestId(tree, "communication-share-sheet")[0]);

    expect(pickerVisible(tree)).toBe(true);
    expect(json).toContain("Invia su PROLINK");
    expect(textUnder(hostByTestId(tree, "communication-share-summary")[0])).toBe("2 invii riusciti · 1 da riprovare");
    expect(json).toContain("Verrà riprovato solo l’invio non riuscito.");
    expect(textUnder(hostByTestId(tree, "communication-share-outcome-conv:c-marco")[0])).toContain("Inviato");
    expect(textUnder(hostByTestId(tree, "communication-share-outcome-conv:g-staff")[0])).toContain("Inviato");
    expect(textUnder(hostByTestId(tree, "communication-share-outcome-profile:luca")[0])).toContain(
      "Invio non riuscito",
    );
    expect(hostByTestId(tree, "communication-share-cta")[0].props.accessibilityLabel).toBe("Riprova invio");
    // Né una lista selezionabile né un nuovo gruppo: solo gli esiti.
    expect(countTestId(tree, "communication-share-search")).toBe(0);
    expect(countTestId(tree, "share-recipient-checked")).toBe(0);
  });

  it("«Riprova invio» rimanda solo Luca con lo stesso batch e la stessa delivery_key", async () => {
    const tree = await sendWithLucaFailing();

    await press(tree, "communication-share-cta");

    expect(mocks.sendContentShare).toHaveBeenCalledTimes(2);

    const [first, second] = mocks.sendContentShare.mock.calls.map((call) => call[0]);
    const lucaKey = first.destinations.find((d: ShareDestinationPayload) =>
      d.delivery_key.endsWith(":profile:luca"),
    ).delivery_key;

    expect(second.batchId).toBe(first.batchId);
    expect(second.contentType).toBe("communication");
    expect(second.destinations).toHaveLength(1);
    expect(second.destinations[0].delivery_key).toBe(lucaKey);
    // Ora sono tutte riuscite: il flusso si chiude con il toast.
    expect(pickerVisible(tree)).toBe(false);
    expect(textOf(tree)).toContain("Inviato a 3 conversazioni");
  });

  it("fallimento definitivo: «Non disponibile per i messaggi», nessun retry infinito, resta «Chiudi»", async () => {
    const tree = await sendWithLucaFailing({ retryable: false });

    expect(textOf(tree)).toContain("Non disponibile per i messaggi");
    expect(textUnder(hostByTestId(tree, "communication-share-summary")[0])).toBe("2 invii riusciti · 1 non riuscito");
    expect(countTestId(tree, "communication-share-helper")).toBe(0);
    expect(hostByTestId(tree, "communication-share-cta")[0].props.accessibilityLabel).toBe("Chiudi");

    await press(tree, "communication-share-cta");

    expect(mocks.sendContentShare).toHaveBeenCalledTimes(1);
    expect(pickerVisible(tree)).toBe(false);
  });

  it("nessuna riuscita: resta nella vista con selezioni e testo, «Invio non riuscito» e «Riprova»", async () => {
    mocks.sendContentShare.mockImplementationOnce(async (input: { destinations: ShareDestinationPayload[] }) =>
      resultFor(input.destinations, { ":conv:c-marco": {}, ":profile:luca": {}, ":conv:g-staff": {} }),
    );
    const tree = await mount();

    await openPickerWithThree(tree);
    await act(async () => {
      hostByTestId(tree, "communication-share-message")[0].props.onChangeText("Ti giro la comunicazione.");
    });
    await press(tree, "communication-share-cta");

    expect(pickerVisible(tree)).toBe(true);
    expect(textUnder(hostByTestId(tree, "communication-share-status")[0])).toBe("Invio non riuscito");
    expect(hostByTestId(tree, "communication-share-cta")[0].props.accessibilityLabel).toBe("Riprova");
    expect(countTestId(tree, "share-recipient-checked")).toBe(3);
    expect(hostByTestId(tree, "communication-share-message")[0].props.value).toBe("Ti giro la comunicazione.");
    expect(textOf(tree)).not.toContain("Inviato a");
  });

  it("errore di rete = esito incerto: testo bloccato e retry con le stesse chiavi", async () => {
    mocks.sendContentShare.mockRejectedValueOnce(new Error("timeout"));
    const tree = await mount();

    await openPickerWithThree(tree);
    await press(tree, "communication-share-cta");

    expect(hostByTestId(tree, "communication-share-message")[0].props.editable).toBe(false);
    expect(textOf(tree)).not.toContain("timeout");

    await press(tree, "communication-share-cta");

    const [first, second] = mocks.sendContentShare.mock.calls.map((call) => call[0]);

    expect(second.batchId).toBe(first.batchId);
    expect(second.destinations.map((d: ShareDestinationPayload) => d.delivery_key)).toEqual(
      first.destinations.map((d: ShareDestinationPayload) => d.delivery_key),
    );
  });

  it("sorgente non più disponibile: messaggio dedicato e nessun invio riuscito", async () => {
    mocks.sendContentShare.mockResolvedValueOnce({ outcomes: [], status: "content_unavailable" });
    const tree = await mount();

    await openPickerWithThree(tree);
    await press(tree, "communication-share-cta");

    expect(pickerVisible(tree)).toBe(true);
    expect(textUnder(hostByTestId(tree, "communication-share-status")[0])).toBe(
      "Questa comunicazione non è più disponibile per la condivisione.",
    );
    expect(hostByTestId(tree, "communication-share-cta")[0].props.accessibilityLabel).toBe("Chiudi");
  });

  it("sorgente persa durante il retry: i successi già avvenuti restano elencati", async () => {
    mocks.sendContentShare
      .mockImplementationOnce(async (input: { destinations: ShareDestinationPayload[] }) =>
        resultFor(input.destinations, { ":profile:luca": {} }),
      )
      .mockResolvedValueOnce({ outcomes: [], status: "content_unavailable" });
    const tree = await mount();

    await openPickerWithThree(tree);
    await press(tree, "communication-share-cta");
    await press(tree, "communication-share-cta");

    expect(textUnder(hostByTestId(tree, "communication-share-status")[0])).toBe(
      "Questa comunicazione non è più disponibile per la condivisione.",
    );
    expect(textUnder(hostByTestId(tree, "communication-share-outcome-conv:c-marco")[0])).toContain("Inviato");
  });
});

describe("Copia link e Condividi tramite… (§20, §24)", () => {
  it("Copia link: chiede il token, copia l'URL con il solo token e solo allora dice «Link copiato»", async () => {
    const tree = await mount();

    await openPanel(tree);
    expect(textOf(tree)).not.toContain("Link copiato");

    await press(tree, "communication-share-copy-link");

    expect(mocks.fetchCommunicationPublicToken).toHaveBeenCalledWith("c1");
    expect(mocks.setStringAsync).toHaveBeenCalledTimes(1);

    const url = mocks.setStringAsync.mock.calls[0][0] as string;

    expect(url.endsWith(`/c/${TOKEN}`)).toBe(true);
    expect(url).not.toContain("c1");
    expect(url).not.toMatch(/supabase|storage|cdn|signed/i);
    expect(textOf(tree)).toContain("Link copiato");
    expect(sheetVisible(tree)).toBe(false);
    expect(mocks.recordContentShareEvent).not.toHaveBeenCalled();
    expect(mocks.sendContentShare).not.toHaveBeenCalled();
  });

  it("token nullo: «Questa comunicazione non è più disponibile per la condivisione.» e nessuna copia", async () => {
    mocks.fetchCommunicationPublicToken.mockResolvedValue(null);
    const tree = await mount();

    await openPanel(tree);
    await press(tree, "communication-share-copy-link");

    expect(mocks.setStringAsync).not.toHaveBeenCalled();
    expect(textUnder(hostByTestId(tree, "communication-share-notice")[0])).toBe(
      "Questa comunicazione non è più disponibile per la condivisione.",
    );
    expect(textOf(tree)).not.toContain("Link copiato");
    expect(sheetVisible(tree)).toBe(true);
    // Non si ritenta ciò che il server ha dichiarato non disponibile.
    expect(countTestId(tree, "communication-share-notice-retry")).toBe(0);
  });

  it("accesso negato dal server vale come non disponibile", async () => {
    mocks.fetchCommunicationPublicToken.mockRejectedValue(new CommunicationsError("UNAVAILABLE"));
    const tree = await mount();

    await openPanel(tree);
    await press(tree, "communication-share-copy-link");

    expect(textUnder(hostByTestId(tree, "communication-share-notice")[0])).toContain(
      "non è più disponibile per la condivisione",
    );
  });

  it("richiesta del link fallita: errore locale con «Riprova», pannello aperto, poi la copia riesce", async () => {
    mocks.fetchCommunicationPublicToken.mockRejectedValueOnce(new Error("rete"));
    const tree = await mount();

    await openPanel(tree);
    await press(tree, "communication-share-copy-link");

    expect(textUnder(hostByTestId(tree, "communication-share-notice")[0])).toContain(
      "Non è stato possibile copiare il link.",
    );
    expect(sheetVisible(tree)).toBe(true);
    expect(textOf(tree)).not.toContain("Link copiato");

    await press(tree, "communication-share-notice-retry");

    expect(mocks.setStringAsync).toHaveBeenCalledTimes(1);
    expect(textOf(tree)).toContain("Link copiato");
  });

  it("appunti non scrivibili: nessun «Link copiato», pannello non chiuso", async () => {
    mocks.setStringAsync.mockRejectedValue(new Error("clipboard"));
    const tree = await mount();

    await openPanel(tree);
    await press(tree, "communication-share-copy-link");

    expect(textOf(tree)).not.toContain("Link copiato");
    expect(countTestId(tree, "communication-share-notice")).toBe(1);
    expect(sheetVisible(tree)).toBe(true);
  });

  it("Condividi tramite… apre la share sheet di sistema con «Società — titolo» e URL, senza corpo", async () => {
    const shareSpy = vi.spyOn(Share, "share").mockResolvedValue({ action: "sharedAction" });
    const tree = await mount();

    await openPanel(tree);
    await press(tree, "communication-share-external");
    await dismiss(tree, 0);

    expect(shareSpy).toHaveBeenCalledTimes(1);

    const payload = shareSpy.mock.calls[0][0] as { message: string };
    const [headline, url] = payload.message.split("\n");

    expect(headline).toBe("AC Como — Convocazione allenamento");
    expect(url.endsWith(`/c/${TOKEN}`)).toBe(true);
    expect(payload.message).not.toContain("17:30");
    expect(mocks.recordContentShareEvent).not.toHaveBeenCalled();
    expect(mocks.sendContentShare).not.toHaveBeenCalled();
  });

  it("Condividi tramite… con token nullo: nessuna share sheet e pannello aperto", async () => {
    const shareSpy = vi.spyOn(Share, "share").mockResolvedValue({ action: "sharedAction" });
    mocks.fetchCommunicationPublicToken.mockResolvedValue(null);
    const tree = await mount();

    await openPanel(tree);
    await press(tree, "communication-share-external");

    expect(shareSpy).not.toHaveBeenCalled();
    expect(sheetVisible(tree)).toBe(true);
    expect(textUnder(hostByTestId(tree, "communication-share-notice")[0])).toContain(
      "non è più disponibile per la condivisione",
    );
  });
});
