/**
 * DAS-REV-36 — le quattro superfici montate sui componenti reali, con i
 * servizi sostituiti: quello che la tavola rende osservabile (screen 01-08) e
 * quello che la specifica rende vincolante (§16, §17, §19, §20, §24).
 */
import React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CommunicationsError } from "./communications-service";
import type {
  CommunicationsPage,
  MyCommunicationDetail,
  MyCommunicationRow,
  SentSocietyCommunicationDetail,
  SocietyCommunicationRow,
  SocietyCommunicationsPage,
} from "./communications-types";
import { CommunicationsInboxPane } from "./components/CommunicationsInboxPane";
import { CommunicationDetailScreen } from "./detail/CommunicationDetailScreen";
import { SocietyCommunicationDetailScreen } from "./manage/SocietyCommunicationDetailScreen";
import { SocietyCommunicationsCenterScreen } from "./manage/SocietyCommunicationsCenterScreen";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const routerMocks = vi.hoisted(() => ({
  back: vi.fn(),
  canGoBack: vi.fn(() => true),
  params: {} as Record<string, string>,
  push: vi.fn(),
  replace: vi.fn(),
}));

/* useFocusEffect esegue la callback al mount: la schermata è a fuoco. */
// DAS-REV-39: il dettaglio amministrativo usa il toast (Duplica).
vi.mock("../../ui", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return { ...actual, useToast: () => ({ showToast: () => undefined }) };
});

vi.mock("expo-router", async () => {
  const ReactModule = await import("react");
  return {
    router: routerMocks,
    useFocusEffect: (callback: () => void) => ReactModule.useEffect(() => callback(), [callback]),
    useLocalSearchParams: () => routerMocks.params,
    useRouter: () => routerMocks,
  };
});

/* Il dettaglio importa il flusso Condividi (share-links → expo-clipboard), che non si carica nei test. */
vi.mock("expo-clipboard", () => ({ setStringAsync: vi.fn() }));

vi.mock("../auth/use-session", () => ({
  useSession: () => ({ profile: { id: "mario" } }),
}));

vi.mock("../dashboard/identity/use-dashboard-identity", () => ({
  useDashboardIdentity: () => ({
    current: { avatarUrl: null, id: "club-1", isVerified: true, kind: "society", name: "AC Como" },
  }),
}));

const connection = vi.hoisted(() => ({ connection: "online", reportFailure: vi.fn(), reportSuccess: vi.fn() }));
vi.mock("../dashboard/state/use-dashboard-connection", () => ({ useDashboardConnection: () => connection }));

const serviceMocks = vi.hoisted(() => ({
  createAttachmentUrl: vi.fn(),
  fetchMyCommunication: vi.fn(),
  fetchMyCommunicationsPage: vi.fn(),
  fetchSocietyCommunicationDetail: vi.fn(),
  fetchSocietyCommunicationsPage: vi.fn(),
  markMyCommunicationRead: vi.fn(),
}));

vi.mock("./communications-service", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return { ...actual, ...serviceMocks };
});

const BODY =
  "L’allenamento di domani è anticipato alle ore 17:30. Il ritrovo è previsto alle 17:00 presso il centro sportivo.";
const SOCIETY = { id: "club-1", isVerified: true, logoUrl: null, name: "AC Como" };
const PDF = {
  attachmentId: "a1",
  fileName: "Programma allenamento.pdf",
  isAvailable: true,
  mimeType: "application/pdf",
  sizeBytes: 245760,
  storagePath: "c1/programma.pdf",
};

const myDetail = (patch: Partial<MyCommunicationDetail> = {}): MyCommunicationDetail => ({
  attachments: [PDF],
  body: BODY,
  communicationId: "c1",
  publishedAt: new Date().toISOString(),
  readAt: null,
  shareable: true,
  society: SOCIETY,
  title: "Convocazione allenamento",
  ...patch,
});

const row = (patch: Partial<MyCommunicationRow> & { communicationId: string; title: string }): MyCommunicationRow => ({
  hasAttachments: false,
  preview: "Anteprima",
  publishedAt: new Date().toISOString(),
  readAt: null,
  society: SOCIETY,
  ...patch,
});

/** Fixture §14, screen 01. */
const INBOX: MyCommunicationRow[] = [
  row({ communicationId: "c1", title: "Convocazione allenamento" }),
  row({ communicationId: "c2", title: "Chiusura centro sportivo" }),
  row({ communicationId: "c3", readAt: "2026-08-12T08:00:00Z", title: "Documentazione stagione 2026/27" }),
  row({
    communicationId: "c4",
    readAt: "2026-08-12T08:00:00Z",
    society: { id: "club-2", isVerified: true, logoUrl: null, name: "US Cremonese" },
    title: "Informazioni accesso stadio",
  }),
];

const page = <T,>(items: T[], hasMore = false): CommunicationsPage<T> => ({ hasMore, items });

/** DAS-REV-39: riga e pagina del Centro nella forma nuova (stato, cursore, can_draft). */
const centerRow = (
  patch: Partial<SocietyCommunicationRow> & { communicationId: string; title: string },
): SocietyCommunicationRow => {
  const at = new Date().toISOString();

  return {
    audienceLabel: null,
    failed: false,
    publishedAt: at,
    recipientCount: null,
    scheduledAt: null,
    scheduledTimezone: null,
    sortAt: at,
    status: "sent",
    updatedAt: at,
    ...patch,
  };
};
const centerPage = (
  items: SocietyCommunicationRow[],
  patch: Partial<SocietyCommunicationsPage> = {},
): SocietyCommunicationsPage => ({
  canDraft: false,
  canSend: false,
  hasMore: false,
  items,
  nextCursor: null,
  ...patch,
});

/** DAS-REV-39 §24: il dettaglio amministrativo è un'unione per `status`; qui il ramo SENT, senza azioni. */
const adminDetail = (patch: Partial<SentSocietyCommunicationDetail> = {}): SentSocietyCommunicationDetail => ({
  attachments: [PDF],
  audienceLabel: "Prima squadra",
  body: BODY,
  canCreatePost: false,
  canDuplicate: false,
  canShare: false,
  communicationId: "c1",
  publishedAt: new Date().toISOString(),
  readCount: 19,
  recipientCount: 26,
  shareable: false,
  society: SOCIETY,
  status: "sent",
  title: "Convocazione allenamento",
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

async function render(element: React.ReactElement) {
  const client = new QueryClient({
    defaultOptions: { mutations: { retry: false }, queries: { gcTime: 0, retry: false, retryDelay: 0 } },
  });
  let tree!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    tree = TestRenderer.create(<QueryClientProvider client={client}>{element}</QueryClientProvider>);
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

const hasTestID = (tree: TestRenderer.ReactTestRenderer, id: string) =>
  tree.root.findAll((node) => node.props?.testID === id).length > 0;
const icons = (tree: TestRenderer.ReactTestRenderer) =>
  tree.root.findAll((node) => String(node.type) === "Ionicons").map((node) => String(node.props.name));

beforeEach(() => {
  routerMocks.params = {};
  serviceMocks.fetchMyCommunication.mockResolvedValue(myDetail());
  serviceMocks.fetchMyCommunicationsPage.mockResolvedValue(page(INBOX));
  serviceMocks.markMyCommunicationRead.mockResolvedValue({
    communicationId: "c1",
    firstRead: true,
    readAt: "2026-12-18T13:40:00Z",
  });
  serviceMocks.fetchSocietyCommunicationDetail.mockResolvedValue(adminDetail());
  serviceMocks.fetchSocietyCommunicationsPage.mockResolvedValue(
    centerPage([
      centerRow({ audienceLabel: "Prima squadra", communicationId: "c1", recipientCount: 26, title: "Convocazione allenamento" }),
      centerRow({ audienceLabel: "Tutta la Società", communicationId: "c2", recipientCount: 84, title: "Chiusura centro sportivo" }),
    ]),
  );
});

afterEach(() => {
  mounted.splice(0).forEach((tree) => act(() => tree.unmount()));
  vi.clearAllMocks();
});

describe("Inbox Comunicazioni (screen 01, 05, 06, 07)", () => {
  const pane = (filter: "all" | "unread" = "all", query = "") => (
    <CommunicationsInboxPane filter={filter} onChangeFilter={() => {}} profileId="mario" query={query} />
  );

  it("01: quattro righe, due non lette con indicatore, filtri solo Tutte/Non lette", async () => {
    const tree = await render(pane());
    const all = texts(tree);

    expect(all).toEqual(expect.arrayContaining([
      "Convocazione allenamento",
      "Chiusura centro sportivo",
      "Documentazione stagione 2026/27",
      "Informazioni accesso stadio",
      "US Cremonese",
    ]));
    expect(tree.root.findAll((node) => node.props?.testID === "communication-unread-dot" && String(node.type) === "View")).toHaveLength(2);
    expect(hasTestID(tree, "communications-filter-all")).toBe(true);
    expect(hasTestID(tree, "communications-filter-unread")).toBe(true);
    /* §5: nessuna categoria; §15: nessuna azione sulla riga. */
    expect(all.some((text) => /Società$|Squadra$|Store|Eventi|Segna come letta|Rispondi|Condividi|NON LETTA/.test(text))).toBe(false);
  });

  it("filtro e ricerca vanno al server, non filtrano la pagina sul telefono (§22)", async () => {
    await render(pane("unread", "stadio"));

    expect(serviceMocks.fetchMyCommunicationsPage).toHaveBeenCalledWith({ cursor: null, filter: "unread", query: "stadio" });
  });

  it("06: vuoto reale senza CTA né count", async () => {
    serviceMocks.fetchMyCommunicationsPage.mockResolvedValue(page([]));
    const tree = await render(pane());

    expect(texts(tree)).toEqual(expect.arrayContaining([
      "Nessuna comunicazione",
      "Le comunicazioni ufficiali delle Società compariranno qui.",
    ]));
    expect(tree.root.findAll((node) => String(node.type) === "Pressable" && /Esplora|Crea/.test(String(node.props.accessibilityLabel ?? "")))).toHaveLength(0);
  });

  it("Non lette vuoto e ricerca senza risultati non sono il vuoto dell'Inbox", async () => {
    serviceMocks.fetchMyCommunicationsPage.mockResolvedValue(page([]));
    const unread = await render(pane("unread"));
    expect(texts(unread)).toContain("Non hai comunicazioni da leggere");

    const search = await render(pane("all", "zzz"));
    expect(texts(search)).toContain("Nessuna comunicazione trovata");
  });

  it("07: errore locale con Riprova, non un finto vuoto; il retry rilegge", async () => {
    serviceMocks.fetchMyCommunicationsPage.mockRejectedValue(new CommunicationsError("NETWORK"));
    const tree = await render(pane());

    expect(texts(tree)).toContain("Non è stato possibile caricare le comunicazioni.");
    expect(texts(tree)).not.toContain("Nessuna comunicazione");

    serviceMocks.fetchMyCommunicationsPage.mockResolvedValue(page(INBOX));
    const retry = tree.root.findAll((node) => node.props?.testID === "communications-retry" && typeof node.props?.onPress === "function")[0];
    await act(async () => retry.props.onPress());
    await flush();

    expect(texts(tree)).toContain("Convocazione allenamento");
  });

  it("render e cache della lista non segnano letto (QA-018)", async () => {
    await render(pane());

    expect(serviceMocks.markMyCommunicationRead).not.toHaveBeenCalled();
  });
});

describe("Dettaglio destinatario (screen 02, 08)", () => {
  it("04: publisher, titolo, corpo, PDF e microcopy; niente NON LETTA, Ho letto, risposta o condivisione", async () => {
    /* DAS-REV-38 §12: la condivisione è governata da `shareable`; il caso con
       Condividi è coperto in `share/communication-share.test.tsx`. */
    serviceMocks.fetchMyCommunication.mockResolvedValue(myDetail({ shareable: false }));
    const tree = await render(<CommunicationDetailScreen communicationId="c1" />);
    const all = texts(tree);

    expect(all).toEqual(expect.arrayContaining([
      "AC Como",
      "Convocazione allenamento",
      BODY,
      "Allegati",
      "Programma allenamento.pdf",
      "PDF · 240 KB",
      "La comunicazione non è condivisibile.",
      "La comunicazione viene segnata come letta quando la apri.",
    ]));
    expect(all.some((text) => /NON LETTA|Ho letto|Rispondi|Condividi$|Conferma presa visione/i.test(text))).toBe(false);
    expect(hasTestID(tree, "communication-share-button")).toBe(false);
    expect(tree.root.findAll((node) => String(node.type) === "TextInput")).toHaveLength(0);
    expect(icons(tree).some((name) => /share|ellipsis/.test(name))).toBe(false);
  });

  it("la prima apertura valida manda un solo ack, con il solo id (§17)", async () => {
    await render(<CommunicationDetailScreen communicationId="c1" />);

    expect(serviceMocks.markMyCommunicationRead).toHaveBeenCalledTimes(1);
    expect(serviceMocks.markMyCommunicationRead).toHaveBeenCalledWith("c1");
  });

  it("già letta: nessun nuovo ack (QA-022)", async () => {
    serviceMocks.fetchMyCommunication.mockResolvedValue(myDetail({ readAt: "2026-12-01T10:00:00Z" }));
    await render(<CommunicationDetailScreen communicationId="c1" />);

    expect(serviceMocks.markMyCommunicationRead).not.toHaveBeenCalled();
  });

  it("non autorizzata: nessun ack e nessun titolo o Società rivelati (QA-026, QA-084)", async () => {
    serviceMocks.fetchMyCommunication.mockRejectedValue(new CommunicationsError("UNAVAILABLE"));
    const tree = await render(<CommunicationDetailScreen communicationId="c1" />);
    const all = texts(tree);

    expect(serviceMocks.markMyCommunicationRead).not.toHaveBeenCalled();
    expect(all).toContain("Comunicazione non disponibile");
    expect(all.some((text) => /AC Como|Convocazione/.test(text))).toBe(false);
  });

  it("errore di rete del dettaglio: Riprova, nessun ack", async () => {
    serviceMocks.fetchMyCommunication.mockRejectedValue(new CommunicationsError("NETWORK"));
    const tree = await render(<CommunicationDetailScreen communicationId="c1" />);

    expect(texts(tree)).toContain("Non è stato possibile caricare la comunicazione.");
    expect(serviceMocks.markMyCommunicationRead).not.toHaveBeenCalled();
  });

  it("ack fallito: il corpo resta consultabile, nessun popup (QA-025)", async () => {
    serviceMocks.markMyCommunicationRead.mockRejectedValue(new CommunicationsError("NETWORK"));
    const tree = await render(<CommunicationDetailScreen communicationId="c1" />);

    expect(texts(tree)).toContain(BODY);
    expect(texts(tree).some((text) => /errore|Ho letto/i.test(text))).toBe(false);
  });

  it("08: allegato indisponibile = errore sulla sola riga, corpo intatto, lettura valida (QA-075, QA-076)", async () => {
    serviceMocks.fetchMyCommunication.mockResolvedValue(myDetail({ attachments: [{ ...PDF, isAvailable: false }] }));
    const tree = await render(<CommunicationDetailScreen communicationId="c1" />);

    expect(texts(tree)).toEqual(expect.arrayContaining([BODY, "Programma allenamento.pdf", "Allegato non disponibile"]));
    expect(icons(tree)).not.toContain("download-outline");
    const fileRow = tree.root.findAll((node) => node.props?.testID === "communication-attachment-a1" && typeof node.props?.onPress === "function")[0];
    expect(fileRow.props.disabled).toBe(true);
    expect(serviceMocks.markMyCommunicationRead).toHaveBeenCalledTimes(1);
  });

  it("apertura del file fallita: la riga passa a «Allegato non disponibile», il resto no", async () => {
    serviceMocks.createAttachmentUrl.mockRejectedValue(new CommunicationsError("UNAVAILABLE"));
    const tree = await render(<CommunicationDetailScreen communicationId="c1" />);
    const fileRow = tree.root.findAll((node) => node.props?.testID === "communication-attachment-a1" && typeof node.props?.onPress === "function")[0];

    await act(async () => fileRow.props.onPress());
    await flush();

    expect(serviceMocks.createAttachmentUrl).toHaveBeenCalledWith("c1/programma.pdf");
    expect(texts(tree)).toEqual(expect.arrayContaining([BODY, "Allegato non disponibile"]));
  });
});

describe("Centro della Società (screen 03)", () => {
  it("righe con audience e destinatari; senza capability di invio nessun Crea; nessun unread", async () => {
    const tree = await render(<SocietyCommunicationsCenterScreen />);
    const all = texts(tree);

    expect(all).toEqual(expect.arrayContaining([
      "Comunicazioni",
      "Le comunicazioni della Società.",
      "Convocazione allenamento",
      "Prima squadra · 26 destinatari",
      "Tutta la Società · 84 destinatari",
    ]));
    expect(all.some((text) => /Crea|Nuova comunicazione/.test(text))).toBe(false);
    expect(hasTestID(tree, "communication-unread-dot")).toBe(false);
    expect(serviceMocks.fetchSocietyCommunicationsPage).toHaveBeenCalledWith({
      clubId: "club-1",
      cursor: null,
      query: "",
      status: "all",
    });
  });

  it("vuoto senza CTA finché la 37 non esiste (QA-085)", async () => {
    serviceMocks.fetchSocietyCommunicationsPage.mockResolvedValue(centerPage([]));
    const tree = await render(<SocietyCommunicationsCenterScreen />);

    expect(texts(tree)).toContain("Nessuna comunicazione");
    expect(tree.root.findAll((node) => String(node.type) === "Pressable" && /Crea/.test(String(node.props.accessibilityLabel ?? "")))).toHaveLength(0);
  });

  it("permesso negato non è una lista vuota (QA-042)", async () => {
    serviceMocks.fetchSocietyCommunicationsPage.mockRejectedValue(new CommunicationsError("FORBIDDEN"));
    const tree = await render(<SocietyCommunicationsCenterScreen />);

    expect(texts(tree)).toContain("Non hai più accesso alle comunicazioni di questa Società.");
    expect(texts(tree)).not.toContain("Nessuna comunicazione");
  });
});

describe("DAS-REV-37: Crea comunicazione e ritorno dall'invio (§5, §22)", () => {
  it("Centro: la CTA c'è solo se il server dice che l'actor può inviare, e apre il composer della Società", async () => {
    serviceMocks.fetchSocietyCommunicationsPage.mockResolvedValue(centerPage([], { canSend: false }));
    const without = await render(<SocietyCommunicationsCenterScreen />);
    expect(texts(without)).not.toContain("Crea comunicazione");
    expect(texts(without).some((text) => /Crea comunicazione/.test(text))).toBe(false);

    serviceMocks.fetchSocietyCommunicationsPage.mockResolvedValue(
      centerPage(
        [centerRow({ audienceLabel: "Prima squadra", communicationId: "c1", recipientCount: 26, title: "Convocazione allenamento" })],
        { canSend: true },
      ),
    );
    const withSend = await render(<SocietyCommunicationsCenterScreen />);
    /* Screen 01 (DAS-REV-39): «Crea comunicazione» è la CTA piena in fondo, senza «+». */
    expect(texts(withSend)).toContain("Crea comunicazione");
    const [cta] = withSend.root.findAll((node) => node.props?.testID === "society-communications-create" && node.props.onPress);
    await act(async () => cta.props.onPress());
    expect(routerMocks.push).toHaveBeenCalledWith("/communication-compose?origin=dashboard&clubId=club-1");
  });

  it("07: dettaglio dopo l'invio — 0 di 26, nessuna lettura personale", async () => {
    routerMocks.params = { clubId: "club-1", origin: "dashboard", sent: "1" };
    serviceMocks.fetchSocietyCommunicationDetail.mockResolvedValue(adminDetail({ audienceLabel: "Prima squadra + 2 persone", readCount: 0 }));
    const tree = await render(<SocietyCommunicationDetailScreen communicationId="c1" />);

    expect(texts(tree)).toEqual(expect.arrayContaining(["Prima squadra + 2 persone", "26 persone", "0 di 26", "Non consentita"]));
    expect(serviceMocks.markMyCommunicationRead).not.toHaveBeenCalled();
  });

  it("accesso admin perso dopo il commit: «inviata», mai «fallita», ritorno all'origine Messaggi (QA-010)", async () => {
    routerMocks.params = { clubId: "club-1", origin: "messages", sent: "1" };
    routerMocks.canGoBack.mockReturnValue(false);
    serviceMocks.fetchSocietyCommunicationDetail.mockRejectedValue(new CommunicationsError("UNAVAILABLE"));
    const tree = await render(<SocietyCommunicationDetailScreen communicationId="c1" />);

    expect(texts(tree)).toEqual(expect.arrayContaining([
      "Comunicazione inviata",
      "La comunicazione è stata inviata. Non hai più accesso al suo dettaglio amministrativo.",
      "Torna ai Messaggi",
    ]));
    expect(texts(tree).some((text) => /non è stato possibile inviare/i.test(text))).toBe(false);
    expect(serviceMocks.fetchMyCommunication).not.toHaveBeenCalled();
    const [back] = tree.root.findAll((node) => node.props?.testID === "society-communication-back" && node.props.onPress);
    await act(async () => back.props.onPress());
    expect(routerMocks.replace).toHaveBeenCalledWith("/(tabs)/messages");
    routerMocks.canGoBack.mockReturnValue(true);
  });
});

describe("Dettaglio amministrativo (screen 04)", () => {
  it("Destinatari, Letture 19 di 26, Condivisione; chevron solo su Letture; nessuna lettura personale", async () => {
    routerMocks.params = { clubId: "club-1" };
    const tree = await render(<SocietyCommunicationDetailScreen communicationId="c1" />);
    const all = texts(tree);

    expect(all).toEqual(expect.arrayContaining([
      "Convocazione allenamento",
      "Destinatari",
      "Prima squadra",
      "26 persone",
      "Letture",
      "19 di 26",
      "Condivisione",
      "Non consentita",
      "Contenuto",
      BODY,
      "Programma allenamento.pdf",
    ]));
    /* DAS-REV-38 §9: la sola riga Letture (readCount non null) apre Stato lettura. */
    expect(icons(tree).filter((name) => name === "chevron-forward")).toHaveLength(1);
    expect(all.some((text) => /%|Categoria|ultimo lettore/i.test(text))).toBe(false);
    expect(serviceMocks.markMyCommunicationRead).not.toHaveBeenCalled();
    expect(serviceMocks.fetchSocietyCommunicationDetail).toHaveBeenCalledWith({ clubId: "club-1", communicationId: "c1" });
  });

  it("senza communications_reads_view la riga Letture non c'è (mai uno 0)", async () => {
    routerMocks.params = { clubId: "club-1" };
    serviceMocks.fetchSocietyCommunicationDetail.mockResolvedValue(adminDetail({ readCount: null }));
    const tree = await render(<SocietyCommunicationDetailScreen communicationId="c1" />);

    expect(texts(tree)).not.toContain("Letture");
    expect(texts(tree).some((text) => /di 26/.test(text))).toBe(false);
    expect(icons(tree)).not.toContain("chevron-forward");
  });

  it("fuori scope: stato sicuro, nessun ripiego sul dettaglio personale (QA-043, §10)", async () => {
    routerMocks.params = { clubId: "club-1" };
    serviceMocks.fetchSocietyCommunicationDetail.mockRejectedValue(new CommunicationsError("UNAVAILABLE"));
    const tree = await render(<SocietyCommunicationDetailScreen communicationId="c1" />);

    expect(texts(tree)).toContain("Comunicazione non disponibile");
    expect(serviceMocks.fetchMyCommunication).not.toHaveBeenCalled();
    expect(serviceMocks.markMyCommunicationRead).not.toHaveBeenCalled();
  });
});
