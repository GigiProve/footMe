/**
 * DAS-REV-38 — Stato lettura montato sui componenti reali, con il servizio
 * sostituito da un server finto che applica filtro, ricerca e cursore
 * (§10, §11, §27; screen 01, 02, 03, 12).
 */
import React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CommunicationsError } from "../communications-service";
import type { ReadStatusPage, ReadStatusRow, SentSocietyCommunicationDetail } from "../communications-types";
import { CommunicationReadStatusScreen } from "./CommunicationReadStatusScreen";
import { SocietyCommunicationDetailScreen } from "./SocietyCommunicationDetailScreen";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const routerMocks = vi.hoisted(() => ({
  back: vi.fn(),
  canGoBack: vi.fn(() => true),
  params: {} as Record<string, string>,
  push: vi.fn(),
  replace: vi.fn(),
}));

// DAS-REV-39: il dettaglio amministrativo usa il toast (Duplica).
vi.mock("../../../ui", async (importOriginal) => {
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

vi.mock("../../auth/use-session", () => ({
  useSession: () => ({ profile: { id: "mario" } }),
}));

const serviceMocks = vi.hoisted(() => ({
  fetchCommunicationReadStatus: vi.fn(),
  fetchSocietyCommunicationDetail: vi.fn(),
}));

vi.mock("../communications-service", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return { ...actual, ...serviceMocks };
});

const today = (hours: number, minutes: number) => {
  const date = new Date();
  date.setHours(hours, minutes, 0, 0);
  return date.toISOString();
};

const reader = (id: string, fullName: string, minutes: number, patch: Partial<ReadStatusRow> = {}): ReadStatusRow => ({
  avatarUrl: null,
  fullName,
  profileId: id,
  profileOpenable: false,
  readAt: today(15, minutes),
  roleLabel: "Calciatore",
  teamLabel: "Prima squadra",
  ...patch,
});

/** §30: 26 destinatari, 19 hanno letto e 7 no; Andrea Neri è fra chi non ha letto. */
const READERS: ReadStatusRow[] = [
  reader("mario", "Mario Rossi", 38, { profileOpenable: true }),
  reader("luca", "Luca Bianchi", 24),
  reader("davide", "Davide Conti", 12, { roleLabel: "Allenatore" }),
  reader("matteo", "Matteo Serra", 9),
  reader("simone", "Simone Galli", 7),
  ...Array.from({ length: 14 }, (_, index) => reader(`r${index}`, `Lettore ${index + 1}`, 6 - (index % 6))),
];
const NON_READERS: ReadStatusRow[] = [
  { ...reader("andrea", "Andrea Neri", 0, { roleLabel: "Direttore sportivo", teamLabel: null }), readAt: null },
  ...Array.from({ length: 6 }, (_, index) => ({
    ...reader(`u${index}`, `Assente ${index + 1}`, 0),
    readAt: null,
  })),
];

const PAGE_SIZE = 10;
const SUMMARY = { readCount: 19, recipientCount: 26, unreadCount: 7, version: "v1" };

/** Server finto: ordine, filtro, ricerca e cursore come la RPC (§10, §11). */
function fakeServer(input: { cursor: string | null; filter: "all" | "read" | "unread"; query: string }): ReadStatusPage {
  const needle = input.query.trim().toLowerCase();
  const base = input.filter === "read" ? READERS : input.filter === "unread" ? NON_READERS : [...READERS, ...NON_READERS];
  const matching = base.filter((row) => !needle || row.fullName.toLowerCase().includes(needle));
  const start = input.cursor ? Number(input.cursor) : 0;
  const slice = matching.slice(start, start + PAGE_SIZE);
  const end = start + slice.length;

  return {
    filtered: {
      read: matching.filter((row) => row.readAt).length,
      total: matching.length,
      unread: matching.filter((row) => !row.readAt).length,
    },
    items: slice,
    nextCursor: end < matching.length ? String(end) : null,
    summary: SUMMARY,
  };
}

/** DAS-REV-39 §24: il dettaglio amministrativo è un'unione per `status`; qui il ramo SENT, senza azioni. */
const adminDetail = (patch: Partial<SentSocietyCommunicationDetail> = {}): SentSocietyCommunicationDetail => ({
  attachments: [],
  audienceLabel: "Prima squadra + 2 persone",
  body: "Corpo",
  canCreatePost: false,
  canDuplicate: false,
  canShare: false,
  communicationId: "c1",
  publishedAt: new Date().toISOString(),
  readCount: 19,
  recipientCount: 26,
  shareable: false,
  society: { id: "club-1", isVerified: true, logoUrl: null, name: "AC Como" },
  status: "sent",
  title: "Convocazione allenamento",
  ...patch,
});

const mounted: TestRenderer.ReactTestRenderer[] = [];
const queryClients: QueryClient[] = [];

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
  queryClients.push(client);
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

const icons = (tree: TestRenderer.ReactTestRenderer) =>
  tree.root.findAll((node) => String(node.type) === "Ionicons").map((node) => String(node.props.name));
const hasTestID = (tree: TestRenderer.ReactTestRenderer, id: string) =>
  tree.root.findAll((node) => node.props?.testID === id).length > 0;
const withHandler = (tree: TestRenderer.ReactTestRenderer, id: string, handler: string) =>
  tree.root.findAll((node) => node.props?.testID === id && typeof node.props?.[handler] === "function")[0];

async function pressFilter(tree: TestRenderer.ReactTestRenderer, value: "all" | "read" | "unread") {
  await act(async () => withHandler(tree, `read-status-filter-${value}`, "onPress").props.onPress());
  await flush();
}

async function typeSearch(tree: TestRenderer.ReactTestRenderer, value: string) {
  await act(async () => withHandler(tree, "read-status-search", "onChangeText").props.onChangeText(value));
  /* Debounce di 300 ms (§11). */
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 360));
  });
  await flush();
}

beforeEach(() => {
  routerMocks.params = { clubId: "club-1" };
  serviceMocks.fetchCommunicationReadStatus.mockImplementation(async (input) => fakeServer(input));
  serviceMocks.fetchSocietyCommunicationDetail.mockResolvedValue(adminDetail());
});

afterEach(() => {
  mounted.splice(0).forEach((tree) => act(() => tree.unmount()));
  queryClients.splice(0).forEach((client) => client.clear());
  vi.clearAllMocks();
});

describe("DAS-REV-38 Stato lettura", () => {
  const screen = () => <CommunicationReadStatusScreen communicationId="c1" />;

  it("02: summary globale 19 lette · 7 non lette / 26 destinatari e prime righe, senza KPI né percentuali", async () => {
    const tree = await render(screen());
    const all = texts(tree);

    expect(all).toEqual(
      expect.arrayContaining([
        "Stato lettura",
        "19 lette · 7 non lette",
        "26 destinatari",
        "Lette · 19",
        "Mario Rossi",
        "Calciatore · Prima squadra",
        "Letta oggi",
        "alle 15:38",
        "Luca Bianchi",
        "Davide Conti",
        "Allenatore · Prima squadra",
        "Matteo Serra",
        "Simone Galli",
      ]),
    );
    expect(all.some((text) => /%|1 di 3|Non letta/.test(text))).toBe(false);
    expect(serviceMocks.fetchCommunicationReadStatus).toHaveBeenCalledWith({
      clubId: "club-1",
      communicationId: "c1",
      cursor: null,
      filter: "all",
      query: "",
    });
    /* Tutti è il default e risulta selezionato. */
    const selected = (id: string) =>
      tree.root.findAll((node) => node.props?.testID === `read-status-filter-${id}` && node.props?.selected !== undefined)[0].props
        .selected;
    expect(selected("all")).toBe(true);
    expect(selected("read")).toBe(false);
    expect(selected("unread")).toBe(false);
  });

  it("03: Non lette + «Andrea» → una riga, 1 risultato, summary globale invariata; i filtri conservano la query", async () => {
    const tree = await render(screen());

    await pressFilter(tree, "unread");
    await typeSearch(tree, "Andrea");
    const all = texts(tree);

    expect(serviceMocks.fetchCommunicationReadStatus).toHaveBeenLastCalledWith(
      expect.objectContaining({ filter: "unread", query: "Andrea" }),
    );
    expect(all).toEqual(
      expect.arrayContaining(["Andrea Neri", "Direttore sportivo", "Non letta", "1 risultato", "19 lette · 7 non lette", "26 destinatari"]),
    );
    expect(all.some((text) => /^(Lette|Non lette) · \d+$/.test(text))).toBe(false);
    expect(all).not.toContain("Mario Rossi");

    /* Cambiare filtro non cancella la ricerca. */
    await pressFilter(tree, "all");
    expect(serviceMocks.fetchCommunicationReadStatus).toHaveBeenLastCalledWith(
      expect.objectContaining({ filter: "all", query: "Andrea" }),
    );
    expect(texts(tree)).toContain("Non lette · 1");
  });

  it("ricerca senza risultati: Nessun risultato, query e summary conservate", async () => {
    const tree = await render(screen());

    await typeSearch(tree, "zzz");

    expect(texts(tree)).toEqual(
      expect.arrayContaining(["Nessun risultato", "Prova con un altro nome.", "19 lette · 7 non lette"]),
    );
    expect(hasTestID(tree, "read-status-search")).toBe(true);
  });

  it("filtro vuoto: copy del filtro, non «nessun destinatario»", async () => {
    serviceMocks.fetchCommunicationReadStatus.mockImplementation(async (input) =>
      input.filter === "unread" ? { ...fakeServer(input), filtered: { read: 0, total: 0, unread: 0 }, items: [], nextCursor: null } : fakeServer(input),
    );
    const tree = await render(screen());

    await pressFilter(tree, "unread");

    expect(texts(tree)).toContain("Tutte le persone hanno letto la comunicazione.");
  });

  it("tutti i 26 destinatari sono raggiungibili una sola volta, con intestazioni a count del server", async () => {
    const tree = await render(screen());
    const list = () => withHandler(tree, "read-status-list", "onEndReached");

    for (let i = 0; i < 2; i += 1) {
      await act(async () => list().props.onEndReached());
      await flush();
    }

    const data = list().props.data as { kind: string; key: string; count?: number; row?: ReadStatusRow }[];
    const people = data.filter((item) => item.kind === "person");
    const sections = data.filter((item) => item.kind === "section");

    expect(people).toHaveLength(26);
    expect(new Set(people.map((item) => item.key)).size).toBe(26);
    expect(sections.map((item) => item.count)).toEqual([19, 7]);
    expect(serviceMocks.fetchCommunicationReadStatus).toHaveBeenCalledWith(expect.objectContaining({ cursor: "10" }));
    expect(serviceMocks.fetchCommunicationReadStatus).toHaveBeenCalledWith(expect.objectContaining({ cursor: "20" }));
  });

  it("profilo: tap solo se apribile, via route canonica; nessun chevron (screen 02)", async () => {
    const tree = await render(screen());

    expect(icons(tree)).not.toContain("chevron-forward");
    await act(async () => withHandler(tree, "read-status-row-mario", "onPress").props.onPress());
    expect(routerMocks.push).toHaveBeenCalledWith("/profile/mario");
    expect(withHandler(tree, "read-status-row-luca", "onPress")).toBeUndefined();
  });

  it("riga accessibile: nome, ruolo · squadra e stato dal testo", async () => {
    const tree = await render(screen());
    const label = withHandler(tree, "read-status-row-mario", "onPress").props.accessibilityLabel as string;

    expect(label).toBe("Mario Rossi, Calciatore · Prima squadra, Letta oggi alle 15:38");
  });

  it("12: errore iniziale — copy e Riprova, niente summary 0 né finta lista vuota; il retry riesce senza duplicati", async () => {
    serviceMocks.fetchCommunicationReadStatus.mockRejectedValue(new CommunicationsError("NETWORK"));
    const tree = await render(screen());
    const all = texts(tree);

    expect(all).toEqual(expect.arrayContaining(["Stato lettura", "Non è stato possibile caricare lo stato di lettura.", "Riprova"]));
    expect(all.some((text) => /destinatari|lette|Nessun risultato/.test(text))).toBe(false);
    expect(hasTestID(tree, "read-status-search")).toBe(false);

    serviceMocks.fetchCommunicationReadStatus.mockImplementation(async (input) => fakeServer(input));
    await act(async () => withHandler(tree, "read-status-retry", "onPress").props.onPress());
    await flush();

    expect(texts(tree)).toEqual(expect.arrayContaining(["19 lette · 7 non lette", "Mario Rossi"]));
    expect(texts(tree).filter((text) => text === "Mario Rossi")).toHaveLength(1);
  });

  it("refresh fallito con dati già caricati: dati conservati e avviso locale, non una revoca", async () => {
    const tree = await render(screen());

    serviceMocks.fetchCommunicationReadStatus.mockRejectedValue(new CommunicationsError("NETWORK"));
    const list = tree.root.findAll((node) => node.props?.testID === "read-status-list" && node.props?.refreshControl)[0];
    await act(async () => list.props.refreshControl.props.onRefresh());
    await flush();

    expect(texts(tree)).toEqual(
      expect.arrayContaining(["Mario Rossi", "19 lette · 7 non lette", "Aggiornamento non riuscito. Riprova più tardi."]),
    );
    expect(texts(tree)).not.toContain("Accesso non disponibile");
  });

  it("accesso negato: via nomi e count, nessuna richiesta successiva, nessun ripiego personale (QA-029)", async () => {
    const tree = await render(screen());
    expect(texts(tree)).toContain("Mario Rossi");

    serviceMocks.fetchCommunicationReadStatus.mockRejectedValue(new CommunicationsError("FORBIDDEN"));
    await pressFilter(tree, "unread");
    const all = texts(tree);

    expect(all).toEqual(expect.arrayContaining(["Accesso non disponibile", "Non hai più accesso alle comunicazioni di questa Società."]));
    expect(all.some((text) => /Mario|Andrea|lette|destinatari/.test(text))).toBe(false);
    expect(hasTestID(tree, "read-status-list")).toBe(false);

    const calls = serviceMocks.fetchCommunicationReadStatus.mock.calls.length;
    await flush();
    expect(serviceMocks.fetchCommunicationReadStatus.mock.calls.length).toBe(calls);
  });

  it("senza clubId nella route: stato sicuro, nessuna richiesta", async () => {
    routerMocks.params = {};
    const tree = await render(screen());

    expect(texts(tree)).toContain("Accesso non disponibile");
    expect(serviceMocks.fetchCommunicationReadStatus).not.toHaveBeenCalled();
  });

  it("back torna al dettaglio amministrativo della stessa comunicazione se non c'è cronologia", async () => {
    routerMocks.canGoBack.mockReturnValueOnce(false);
    const tree = await render(screen());

    await act(async () => withHandler(tree, "read-status-back", "onPress").props.onPress());

    expect(routerMocks.replace).toHaveBeenCalledWith("/society-communications/c1?clubId=club-1");
  });
});

describe("DAS-REV-38 dettaglio amministrativo → Stato lettura (§9)", () => {
  it("chevron solo sulla riga Letture e solo con readCount; il tap apre Stato lettura", async () => {
    const tree = await render(<SocietyCommunicationDetailScreen communicationId="c1" />);

    expect(icons(tree).filter((name) => name === "chevron-forward")).toHaveLength(1);
    expect(withHandler(tree, "society-communication-recipients", "onPress")).toBeUndefined();
    expect(withHandler(tree, "society-communication-sharing", "onPress")).toBeUndefined();

    await act(async () => withHandler(tree, "society-communication-reads", "onPress").props.onPress());
    expect(routerMocks.push).toHaveBeenCalledWith("/society-communications/reads/c1?clubId=club-1");
    /* Il solo dettaglio non scrive né legge lo stato nominativo. */
    expect(serviceMocks.fetchCommunicationReadStatus).not.toHaveBeenCalled();
  });

  it("senza capability nominativa (readCount null) nessuna riga Letture e nessun chevron", async () => {
    serviceMocks.fetchSocietyCommunicationDetail.mockResolvedValue(adminDetail({ readCount: null }));
    const tree = await render(<SocietyCommunicationDetailScreen communicationId="c1" />);

    expect(icons(tree)).not.toContain("chevron-forward");
    expect(hasTestID(tree, "society-communication-reads")).toBe(false);
  });
});
