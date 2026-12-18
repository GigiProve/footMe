/**
 * DAS-REV-39 §24–§27 (screen 12–16) — il dettaglio amministrativo come unione per `status`
 * e le azioni di un SENT: Duplica nel menu ••• solo se `canDuplicate`; Condividi solo se
 * esiste almeno un'azione autorizzata; nessuna modifica/eliminazione su SENT; la bozza
 * rimanda al composer e la programmata al suo dettaglio. «Crea post» apre il composer Post
 * con i soli id nell'URL.
 */
import React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ToastProvider } from "../../../ui";
import { countTestId, hostByTestId, textOf } from "../../feed/components/feed-test-helpers";
import { CommunicationsError } from "../communications-service";
import type { ScheduledSocietyCommunicationDetail, SentSocietyCommunicationDetail } from "../communications-types";
import { SocietyCommunicationDetailScreen } from "./SocietyCommunicationDetailScreen";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mocks = vi.hoisted(() => {
  const push = vi.fn();
  const replace = vi.fn();

  return {
    duplicate: vi.fn(),
    fetchSocietyCommunicationDetail: vi.fn(),
    params: {} as Record<string, string>,
    push,
    replace,
    // Identità stabile come il router reale: gli effetti con `router` fra le dipendenze non si rilanciano a ogni render.
    router: { back: vi.fn(), canGoBack: () => true, push, replace },
  };
});

vi.mock("expo-clipboard", () => ({ setStringAsync: vi.fn() }));

vi.mock("expo-router", async () => {
  const ReactModule = await import("react");

  return {
    useFocusEffect: (callback: () => void) => ReactModule.useEffect(() => callback(), [callback]),
    useLocalSearchParams: () => mocks.params,
    useRouter: () => mocks.router,
  };
});

vi.mock("../../auth/use-session", () => ({
  useSession: () => ({ profile: { id: "mario" } }),
}));

vi.mock("../communications-service", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();

  return { ...actual, fetchSocietyCommunicationDetail: mocks.fetchSocietyCommunicationDetail };
});

/* Il lifecycle è dell'altra area: qui si verifica solo come il dettaglio lo usa. */
vi.mock("../lifecycle/use-duplicate-communication", () => ({
  useDuplicateCommunication: () => ({ duplicate: mocks.duplicate, pending: false }),
}));

vi.mock("../lifecycle/ScheduledCommunicationDetail", async () => {
  const { View } = await import("react-native");
  const ReactModule = await import("react");

  return {
    ScheduledCommunicationDetail: (props: { clubId: string }) =>
      ReactModule.createElement(View, { testID: "scheduled-detail-stub", accessibilityLabel: props.clubId }),
  };
});

vi.mock("../../share/share-service", () => ({
  fetchShareRecipients: vi.fn(),
  recordContentShareEvent: vi.fn(),
  sendContentShare: vi.fn(),
}));

vi.mock("../../dashboard/groups/groups-service", () => ({
  fetchGroupAvatarUrl: vi.fn().mockResolvedValue(null),
}));

const SOCIETY = { id: "club-1", isVerified: true, logoUrl: null, name: "AC Como" };

const sent = (patch: Partial<SentSocietyCommunicationDetail> = {}): SentSocietyCommunicationDetail => ({
  attachments: [],
  audienceLabel: "Prima squadra + 2 persone",
  body: "L'allenamento di domani è anticipato.",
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

const scheduled: ScheduledSocietyCommunicationDetail = {
  attachments: [],
  audienceLabel: "Staff tecnico",
  body: "Ci incontriamo il 25 settembre.",
  canSend: true,
  communicationId: "c1",
  currentRecipientCount: 8,
  failure: null,
  scheduledAt: "2026-12-30T09:00:00Z",
  scheduledTimezone: "Europe/Rome",
  shareable: false,
  society: SOCIETY,
  status: "scheduled",
  title: "Riunione staff tecnico",
  version: 3,
};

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
          <SocietyCommunicationDetailScreen communicationId="c1" />
        </ToastProvider>
      </QueryClientProvider>,
    );
  });
  mounted.push(tree);
  await flush();

  return tree;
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

const modals = (tree: TestRenderer.ReactTestRenderer) =>
  tree.root.findAll((node) => (node.type as unknown) === "Modal");

beforeEach(() => {
  mocks.params = { clubId: "club-1", origin: "dashboard" };
  mocks.fetchSocietyCommunicationDetail.mockResolvedValue(sent());
});

afterEach(() => {
  mounted.splice(0).forEach((tree) => act(() => tree.unmount()));
  vi.clearAllMocks();
});

describe("SENT — nessuna azione di modifica (§24)", () => {
  it("niente Modifica, Elimina, Riprogramma, Torna a bozza, Ritira né Invia ora", async () => {
    mocks.fetchSocietyCommunicationDetail.mockResolvedValue(
      sent({ canCreatePost: true, canDuplicate: true, canShare: true, shareable: true }),
    );
    const tree = await mount();
    const json = textOf(tree);

    for (const forbidden of ["Modifica", "Elimina", "Riprogramma", "Torna a bozza", "Ritira", "Revoca", "Invia ora"]) {
      expect(json).not.toContain(forbidden);
    }
    // Resta la vista di screen 12: Letture con chevron verso Stato lettura.
    expect(json).toContain("19 di 26");
  });

  it("la riga Letture apre Stato lettura come oggi", async () => {
    const tree = await mount();

    await press(tree, "society-communication-reads");

    expect(mocks.push).toHaveBeenCalledWith("/society-communications/reads/c1?clubId=club-1");
  });
});

describe("Duplica nel menu ••• (§25, screen 12)", () => {
  it("senza canDuplicate non c'è alcun menu", async () => {
    const tree = await mount();

    expect(countTestId(tree, "society-communication-menu")).toBe(0);
    expect(textOf(tree)).not.toContain("Duplica");
  });

  it("con canDuplicate il menu offre «Duplica comunicazione» e lo lancia sull'originale", async () => {
    mocks.fetchSocietyCommunicationDetail.mockResolvedValue(sent({ canDuplicate: true }));
    const tree = await mount();

    expect(countTestId(tree, "society-communication-menu")).toBe(1);
    await press(tree, "society-communication-menu");

    expect(textOf(tree)).toContain("Duplica comunicazione");
    await press(tree, "action-sheet-duplicate");

    expect(mocks.duplicate).toHaveBeenCalledTimes(1);
    expect(mocks.duplicate).toHaveBeenCalledWith("c1");
  });
});

describe("Condividi solo con almeno un'azione autorizzata (§26)", () => {
  it("né Post né condivisibile: nessun bottone Condividi", async () => {
    const tree = await mount();

    expect(countTestId(tree, "society-communication-share-button")).toBe(0);
  });

  it("shareable OFF ma capability Post (screen 12 → 15): Condividi apre il pannello con il solo Crea post", async () => {
    mocks.fetchSocietyCommunicationDetail.mockResolvedValue(sent({ canCreatePost: true, canShare: false }));
    const tree = await mount();

    expect(countTestId(tree, "society-communication-share-button")).toBe(1);
    await press(tree, "society-communication-share-button");

    expect(modals(tree)[0].props.visible).toBe(true);
    expect(countTestId(tree, "communication-share-create-post")).toBe(1);
    expect(countTestId(tree, "communication-share-prolink")).toBe(0);
    expect(countTestId(tree, "communication-share-copy-link")).toBe(0);
    expect(countTestId(tree, "communication-share-external")).toBe(0);
  });

  it("shareable ON senza capability Post: Condividi c'è, Crea post no", async () => {
    mocks.fetchSocietyCommunicationDetail.mockResolvedValue(sent({ canCreatePost: false, canShare: true, shareable: true }));
    const tree = await mount();

    await press(tree, "society-communication-share-button");

    expect(countTestId(tree, "communication-share-create-post")).toBe(0);
    expect(countTestId(tree, "communication-share-prolink")).toBe(1);
    expect(countTestId(tree, "communication-share-copy-link")).toBe(1);
  });

  it("Crea post chiude il pannello e apre il composer Post con i soli id (§27)", async () => {
    mocks.fetchSocietyCommunicationDetail.mockResolvedValue(sent({ canCreatePost: true, canShare: false }));
    const tree = await mount();

    await press(tree, "society-communication-share-button");
    await press(tree, "communication-share-create-post");
    // Il passaggio completa a Modal chiuso (handoff HOM-09).
    await act(async () => {
      modals(tree)[0].props.onDismiss();
    });
    await flush();

    expect(mocks.push).toHaveBeenCalledTimes(1);
    const href = String(mocks.push.mock.calls[0][0]);

    expect(href).toBe("/post-compose?mode=communication&clubId=club-1&sourceId=c1&origin=SOCIETY_PROFILE");
    expect(href).not.toContain("Convocazione");
    expect(href).not.toContain("anticipato");
  });
});

describe("unione per status (§19, §24)", () => {
  it("DRAFT: sostituisce la pagina con il composer sulla bozza", async () => {
    mocks.fetchSocietyCommunicationDetail.mockResolvedValue({ communicationId: "c1", status: "draft" });
    const tree = await mount();

    expect(mocks.replace).toHaveBeenCalledTimes(1);
    expect(String(mocks.replace.mock.calls[0][0])).toContain("c1");
    expect(String(mocks.replace.mock.calls[0][0])).toContain("club-1");
    expect(countTestId(tree, "society-communication-detail")).toBe(0);
  });

  it("SCHEDULED: rende il dettaglio della programmata (lifecycle), non la vista SENT", async () => {
    mocks.fetchSocietyCommunicationDetail.mockResolvedValue(scheduled);
    const tree = await mount();

    expect(countTestId(tree, "scheduled-detail-stub")).toBe(1);
    expect(countTestId(tree, "society-communication-detail")).toBe(0);
  });

  it("accesso perso: stato sicuro, mai il dettaglio in cache", async () => {
    mocks.fetchSocietyCommunicationDetail.mockRejectedValue(new CommunicationsError("UNAVAILABLE"));
    const tree = await mount();

    expect(countTestId(tree, "society-communication-unavailable")).toBe(1);
    expect(countTestId(tree, "society-communication-share-button")).toBe(0);
  });
});
