/**
 * DAS-REV-38 §8, §12, §21, §22 — shared view dalla chat (screen 10) e link
 * pubblico aperto in app: solo lettura, nessuna prima lettura, esiti distinti.
 */
import React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CommunicationsError } from "../communications-service";
import type { CommunicationProjection, SharedCommunicationContent } from "../communications-types";
import { CommunicationLinkScreen } from "./CommunicationLinkScreen";
import { SharedCommunicationScreen } from "./SharedCommunicationScreen";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const routerMocks = vi.hoisted(() => ({
  back: vi.fn(),
  canGoBack: vi.fn(() => true),
  push: vi.fn(),
  replace: vi.fn(),
}));

vi.mock("expo-router", () => ({
  useRouter: () => routerMocks,
}));

const sessionMock = vi.hoisted(() => ({ signedIn: true }));

vi.mock("../../auth/use-session", () => ({
  useSession: () =>
    sessionMock.signedIn
      ? { profile: { id: "marco" }, session: { user: { id: "marco" } } }
      : { profile: null, session: null },
}));

const serviceMocks = vi.hoisted(() => ({
  createAttachmentUrl: vi.fn(),
  createPublicAttachmentUrl: vi.fn(),
  fetchPublicCommunication: vi.fn(),
  markMyCommunicationRead: vi.fn(),
  openCommunicationLink: vi.fn(),
  openSharedCommunication: vi.fn(),
}));

vi.mock("../communications-service", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return { ...actual, ...serviceMocks };
});

const BODY =
  "L’allenamento di domani è anticipato alle ore 17:30. Il ritrovo è previsto alle 17:00 presso il centro sportivo.";

const content = (patch: Partial<SharedCommunicationContent> = {}): SharedCommunicationContent => ({
  attachments: [
    {
      attachmentId: "a1",
      fileName: "Programma allenamento.pdf",
      isAvailable: true,
      mimeType: "application/pdf",
      sizeBytes: 245760,
      storagePath: "c1/programma.pdf",
    },
  ],
  body: BODY,
  publishedAt: new Date().toISOString(),
  society: { isVerified: true, logoUrl: null, name: "AC Como" },
  title: "Convocazione allenamento",
  ...patch,
});

const shared = (patch: Partial<SharedCommunicationContent> = {}): CommunicationProjection => ({
  content: content(patch),
  projection: "shared",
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

const pressable = (tree: TestRenderer.ReactTestRenderer, testID: string) =>
  tree.root.findAll((node) => node.props?.testID === testID && typeof node.props?.onPress === "function")[0];
const hasTestID = (tree: TestRenderer.ReactTestRenderer, id: string) =>
  tree.root.findAll((node) => node.props?.testID === id).length > 0;
const icons = (tree: TestRenderer.ReactTestRenderer) =>
  tree.root.findAll((node) => String(node.type) === "Ionicons").map((node) => String(node.props.name));

beforeEach(() => {
  serviceMocks.openSharedCommunication.mockResolvedValue(shared());
  serviceMocks.openCommunicationLink.mockResolvedValue({ content: content(), projection: "public" });
  serviceMocks.createAttachmentUrl.mockResolvedValue("https://signed.test/file");
  serviceMocks.createPublicAttachmentUrl.mockResolvedValue("https://signed.test/public-file");
  routerMocks.canGoBack.mockReturnValue(true);
});

afterEach(() => {
  mounted.splice(0).forEach((tree) => act(() => tree.unmount()));
  vi.clearAllMocks();
});

describe("Shared view dalla chat (screen 10)", () => {
  it("contenuto e allegato in sola lettura: titolo schermata, publisher, titolo, data, corpo, Allegati", async () => {
    const tree = await render(<SharedCommunicationScreen messageId="msg-1" />);
    const all = texts(tree);

    expect(serviceMocks.openSharedCommunication).toHaveBeenCalledWith("msg-1");
    expect(all).toEqual(
      expect.arrayContaining([
        "Comunicazione",
        "AC Como",
        "Convocazione allenamento",
        BODY,
        "Allegati",
        "Programma allenamento.pdf",
        "PDF · 240 KB",
      ]),
    );
    expect(all.some((text) => /^Inviata oggi alle \d{2}:\d{2}$/.test(text))).toBe(true);
  });

  it("niente helper di prima lettura, niente Condividi, niente dati di destinatari (§12)", async () => {
    const tree = await render(<SharedCommunicationScreen messageId="msg-1" />);
    const all = texts(tree);

    expect(all.some((text) => /segnata come letta|Condividi|Destinatari|Letture|Letta|NON LETTA|Rispondi/i.test(text))).toBe(
      false,
    );
    expect(icons(tree).some((name) => /share|ellipsis/.test(name))).toBe(false);
    expect(tree.root.findAll((node) => String(node.type) === "TextInput")).toHaveLength(0);
  });

  it("aprire la shared view non registra nessuna lettura (§8, §23)", async () => {
    await render(<SharedCommunicationScreen messageId="msg-1" />);

    expect(serviceMocks.markMyCommunicationRead).not.toHaveBeenCalled();
    expect(routerMocks.replace).not.toHaveBeenCalled();
  });

  it("l'allegato si apre con il path che lo Storage concede via reference", async () => {
    const tree = await render(<SharedCommunicationScreen messageId="msg-1" />);

    await act(async () => pressable(tree, "communication-attachment-a1").props.onPress());
    await flush();

    expect(serviceMocks.createAttachmentUrl).toHaveBeenCalledWith("c1/programma.pdf");
    expect(serviceMocks.createPublicAttachmentUrl).not.toHaveBeenCalled();
  });

  it("allegato senza path e senza resolver: «Allegato non disponibile», corpo intatto", async () => {
    serviceMocks.openSharedCommunication.mockResolvedValue(
      shared({
        attachments: [
          {
            attachmentId: "a1",
            fileName: "Programma allenamento.pdf",
            isAvailable: true,
            mimeType: "application/pdf",
            sizeBytes: 245760,
            storagePath: null,
          },
        ],
      }),
    );
    const tree = await render(<SharedCommunicationScreen messageId="msg-1" />);

    expect(texts(tree)).toEqual(expect.arrayContaining([BODY, "Allegato non disponibile"]));
    expect(pressable(tree, "communication-attachment-a1").props.disabled).toBe(true);
  });

  it("destinatario originale: replace al dettaglio personale, nessuna lettura qui, nessun contenuto", async () => {
    serviceMocks.openSharedCommunication.mockResolvedValue({ communicationId: "c1", projection: "personal" });
    const tree = await render(<SharedCommunicationScreen messageId="msg-1" />);

    expect(routerMocks.replace).toHaveBeenCalledTimes(1);
    expect(routerMocks.replace).toHaveBeenCalledWith("/comunicazioni/c1");
    expect(routerMocks.push).not.toHaveBeenCalled();
    expect(serviceMocks.markMyCommunicationRead).not.toHaveBeenCalled();
    expect(hasTestID(tree, "shared-communication-content")).toBe(false);
    expect(texts(tree)).not.toContain("Convocazione allenamento");
  });

  it("indisponibile: «Questa comunicazione non è disponibile.», senza Società né titolo", async () => {
    serviceMocks.openSharedCommunication.mockResolvedValue({ projection: "unavailable" });
    const tree = await render(<SharedCommunicationScreen messageId="msg-1" />);
    const all = texts(tree);

    expect(all).toContain("Questa comunicazione non è disponibile.");
    expect(all.some((text) => /AC Como|Convocazione/.test(text))).toBe(false);
  });

  it("accesso negato dal server vale indisponibile e non si ritenta", async () => {
    serviceMocks.openSharedCommunication.mockRejectedValue(new CommunicationsError("FORBIDDEN"));
    const tree = await render(<SharedCommunicationScreen messageId="msg-1" />);

    expect(texts(tree)).toContain("Questa comunicazione non è disponibile.");
    expect(hasTestID(tree, "shared-communication-error")).toBe(false);
    expect(serviceMocks.openSharedCommunication).toHaveBeenCalledTimes(1);
  });

  it("errore di rete: messaggio distinto dall'indisponibilità + Riprova che rilegge", async () => {
    serviceMocks.openSharedCommunication.mockRejectedValue(new CommunicationsError("NETWORK"));
    const tree = await render(<SharedCommunicationScreen messageId="msg-1" />);

    expect(texts(tree)).toContain("Non è stato possibile caricare la comunicazione.");
    expect(texts(tree)).not.toContain("Questa comunicazione non è disponibile.");

    serviceMocks.openSharedCommunication.mockResolvedValue(shared());
    await act(async () => pressable(tree, "shared-communication-retry").props.onPress());
    await flush();

    expect(texts(tree)).toContain("Convocazione allenamento");
  });

  it("Back torna alla chat di provenienza", async () => {
    const tree = await render(<SharedCommunicationScreen messageId="msg-1" />);

    await act(async () => pressable(tree, "shared-communication-back").props.onPress());

    expect(routerMocks.back).toHaveBeenCalledTimes(1);
  });
});

describe("Link pubblico aperto in app (§20, §21)", () => {
  it("public: stessa vista di sola lettura, allegati autorizzati dal token e dall'asset", async () => {
    serviceMocks.openCommunicationLink.mockResolvedValue({
      content: content({
        attachments: [
          {
            attachmentId: "a1",
            fileName: "Programma allenamento.pdf",
            isAvailable: true,
            mimeType: "application/pdf",
            sizeBytes: 245760,
            storagePath: null,
          },
        ],
      }),
      projection: "public",
    });
    const tree = await render(<CommunicationLinkScreen token="tok-1" />);

    expect(serviceMocks.openCommunicationLink).toHaveBeenCalledWith("tok-1");
    expect(texts(tree)).toEqual(expect.arrayContaining(["AC Como", "Convocazione allenamento", BODY, "Allegati"]));
    expect(texts(tree).some((text) => /segnata come letta|Condividi/i.test(text))).toBe(false);

    await act(async () => pressable(tree, "communication-attachment-a1").props.onPress());
    await flush();

    expect(serviceMocks.createPublicAttachmentUrl).toHaveBeenCalledWith("tok-1", "a1");
    expect(serviceMocks.createAttachmentUrl).not.toHaveBeenCalled();
    expect(serviceMocks.markMyCommunicationRead).not.toHaveBeenCalled();
  });

  it("destinatario originale: replace al dettaglio personale", async () => {
    serviceMocks.openCommunicationLink.mockResolvedValue({ communicationId: "c9", projection: "personal" });
    await render(<CommunicationLinkScreen token="tok-1" />);

    expect(routerMocks.replace).toHaveBeenCalledWith("/comunicazioni/c9");
    expect(serviceMocks.markMyCommunicationRead).not.toHaveBeenCalled();
  });

  it("link non valido o contenuto indisponibile: «Questa comunicazione non è disponibile.»", async () => {
    serviceMocks.openCommunicationLink.mockResolvedValue({ projection: "unavailable" });
    const tree = await render(<CommunicationLinkScreen token="tok-1" />);

    expect(texts(tree)).toContain("Questa comunicazione non è disponibile.");
  });

  it("errore temporaneo: Riprova, distinto dall'indisponibilità", async () => {
    serviceMocks.openCommunicationLink.mockRejectedValue(new CommunicationsError("NETWORK"));
    const tree = await render(<CommunicationLinkScreen token="tok-1" />);

    expect(texts(tree)).toContain("Non è stato possibile caricare la comunicazione.");
    expect(hasTestID(tree, "communication-link-retry")).toBe(true);
  });

  it("senza storia (deep link) Back porta ai Messaggi", async () => {
    routerMocks.canGoBack.mockReturnValue(false);
    const tree = await render(<CommunicationLinkScreen token="tok-1" />);

    await act(async () => pressable(tree, "communication-link-back").props.onPress());

    expect(routerMocks.back).not.toHaveBeenCalled();
    expect(routerMocks.replace).toHaveBeenCalledWith("/(tabs)/messages");
  });

  it("senza sessione: proiezione pubblica anon, mai il resolver personale (§8, §21)", async () => {
    sessionMock.signedIn = false;
    serviceMocks.fetchPublicCommunication.mockResolvedValue({ content: content(), projection: "public" });
    const tree = await render(<CommunicationLinkScreen token="tok-1" />);
    sessionMock.signedIn = true;

    expect(serviceMocks.fetchPublicCommunication).toHaveBeenCalledWith("tok-1");
    expect(serviceMocks.openCommunicationLink).not.toHaveBeenCalled();
    expect(texts(tree)).toContain(BODY);
    expect(serviceMocks.markMyCommunicationRead).not.toHaveBeenCalled();
  });
});
