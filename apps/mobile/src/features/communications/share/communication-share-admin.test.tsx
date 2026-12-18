/**
 * DAS-REV-39 §26 (screen 14, 15): pannello Condividi della Società proprietaria.
 * La tabella delle azioni è pura (`adminShareSections`); il pannello la disegna e i
 * testID dicono cosa c'è davvero a schermo. QA-095: con shareable=false nessuna
 * redistribuzione, nemmeno con la capability Post.
 */
import React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { describe, expect, it, vi } from "vitest";

import { ToastProvider } from "../../../ui";
import { countTestId, hostByTestId, textOf } from "../../feed/components/feed-test-helpers";
import { adminShareSections, hasAdminShareAction } from "./communication-share-presentation";
import { CommunicationSharePanel } from "./components/CommunicationSharePanel";
import type { CommunicationShareAdminAccess, CommunicationShareTarget } from "./communication-share-types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const SOCIETY = { id: "club-1", isVerified: true, logoUrl: null, name: "AC Como" };

type Access = Pick<CommunicationShareAdminAccess, "canCreatePost" | "canShare">;

describe("tabella delle azioni (§26)", () => {
  it("shareable ON con capability Post: Su PROLINK (Crea post, Invia) e Fuori da PROLINK (Copia, Condividi)", () => {
    expect(adminShareSections({ canCreatePost: true, canShare: true })).toEqual([
      { actions: ["createPost", "sendOnProlink"], key: "prolink" },
      { actions: ["copyLink", "externalShare"], key: "external" },
    ]);
  });

  it("shareable OFF con capability Post: solo Crea post, nessuna sezione esterna vuota (screen 15)", () => {
    expect(adminShareSections({ canCreatePost: true, canShare: false })).toEqual([
      { actions: ["createPost"], key: "prolink" },
    ]);
  });

  it("shareable ON senza capability Post: nessun Crea post, le altre azioni restano", () => {
    expect(adminShareSections({ canCreatePost: false, canShare: true })).toEqual([
      { actions: ["sendOnProlink"], key: "prolink" },
      { actions: ["copyLink", "externalShare"], key: "external" },
    ]);
  });

  it("senza capability Post e non condivisibile: nessuna azione, quindi nessun Condividi", () => {
    const none: Access = { canCreatePost: false, canShare: false };

    expect(adminShareSections(none)).toEqual([]);
    expect(hasAdminShareAction(none)).toBe(false);
  });

  it("basta una sola azione autorizzata per mostrare Condividi", () => {
    expect(hasAdminShareAction({ canCreatePost: true, canShare: false })).toBe(true);
    expect(hasAdminShareAction({ canCreatePost: false, canShare: true })).toBe(true);
  });
});

function target(admin?: Access): CommunicationShareTarget {
  return {
    ...(admin ? { admin: { ...admin, clubId: "club-1" } } : {}),
    communicationId: "c1",
    society: SOCIETY,
    title: "Convocazione allenamento",
  };
}

function mountPanel(panelTarget: CommunicationShareTarget, handlers: Partial<Record<string, () => void>> = {}) {
  let tree!: TestRenderer.ReactTestRenderer;

  act(() => {
    tree = TestRenderer.create(
      <ToastProvider>
        <CommunicationSharePanel
          busy={false}
          notice={null}
          onCopyLink={handlers.copy ?? vi.fn()}
          onCreatePost={handlers.createPost ?? vi.fn()}
          onExternalShare={handlers.external ?? vi.fn()}
          onRetryNotice={vi.fn()}
          onSendOnProlink={handlers.send ?? vi.fn()}
          target={panelTarget}
        />
      </ToastProvider>,
    );
  });

  return tree;
}

function pressAction(tree: TestRenderer.ReactTestRenderer, testID: string) {
  const node = hostByTestId(tree, testID).find((candidate) => typeof candidate.props.onPress === "function");

  if (!node) {
    throw new Error(`Nessuna riga premibile "${testID}"`);
  }

  act(() => node.props.onPress());
}

describe("pannello amministrativo (screen 14, 15)", () => {
  it("screen 14: due sezioni, helper alla lettera, righe interamente tappabili", () => {
    const tree = mountPanel(target({ canCreatePost: true, canShare: true }));
    const json = textOf(tree);

    expect(countTestId(tree, "communication-share-section-prolink")).toBe(1);
    expect(countTestId(tree, "communication-share-section-external")).toBe(1);
    expect(json).toContain("Su PROLINK");
    expect(json).toContain("Fuori da PROLINK");
    expect(json).toContain("Crea post da questa comunicazione");
    expect(json).toContain("Pubblica come post sul feed del club");
    expect(json).toContain("Invia su PROLINK");
    expect(json).toContain("Condividi in una chat o in un gruppo");
    expect(json).toContain("Copia link");
    expect(json).toContain("Condividi tramite…");
    // La preview resta compatta: Società e titolo, nessun conteggio o lettura.
    expect(json).toContain("Convocazione allenamento");
    expect(json).not.toMatch(/destinatar|letture/i);

    for (const id of [
      "communication-share-create-post",
      "communication-share-prolink",
      "communication-share-copy-link",
      "communication-share-external",
    ]) {
      expect(hostByTestId(tree, id).some((node) => typeof node.props.onPress === "function")).toBe(true);
    }
  });

  it("screen 15: shareable OFF con Post — solo Crea post, nessuna redistribuzione né sezione esterna", () => {
    const tree = mountPanel(target({ canCreatePost: true, canShare: false }));
    const json = textOf(tree);

    expect(countTestId(tree, "communication-share-section-prolink")).toBe(1);
    expect(countTestId(tree, "communication-share-section-external")).toBe(0);
    expect(countTestId(tree, "communication-share-create-post")).toBe(1);
    expect(countTestId(tree, "communication-share-prolink")).toBe(0);
    expect(countTestId(tree, "communication-share-copy-link")).toBe(0);
    expect(countTestId(tree, "communication-share-external")).toBe(0);
    expect(json).not.toContain("Fuori da PROLINK");
  });

  it("senza capability Post: nessun Crea post, mai disabilitato né come suggerimento", () => {
    const tree = mountPanel(target({ canCreatePost: false, canShare: true }));

    expect(countTestId(tree, "communication-share-create-post")).toBe(0);
    expect(textOf(tree)).not.toContain("Crea post");
    expect(countTestId(tree, "communication-share-prolink")).toBe(1);
  });

  it("le righe chiamano le azioni giuste", () => {
    const handlers = { copy: vi.fn(), createPost: vi.fn(), external: vi.fn(), send: vi.fn() };
    const tree = mountPanel(target({ canCreatePost: true, canShare: true }), handlers);

    pressAction(tree, "communication-share-create-post");
    pressAction(tree, "communication-share-prolink");
    pressAction(tree, "communication-share-copy-link");
    pressAction(tree, "communication-share-external");

    expect(handlers.createPost).toHaveBeenCalledTimes(1);
    expect(handlers.send).toHaveBeenCalledTimes(1);
    expect(handlers.copy).toHaveBeenCalledTimes(1);
    expect(handlers.external).toHaveBeenCalledTimes(1);
  });

  it("il pannello del destinatario (DAS-REV-38) resta di tre righe, senza sezioni né helper", () => {
    const tree = mountPanel(target());
    const json = textOf(tree);

    expect(countTestId(tree, "communication-share-section-prolink")).toBe(0);
    expect(countTestId(tree, "communication-share-create-post")).toBe(0);
    expect(countTestId(tree, "communication-share-prolink")).toBe(1);
    expect(countTestId(tree, "communication-share-copy-link")).toBe(1);
    expect(countTestId(tree, "communication-share-external")).toBe(1);
    expect(json).not.toContain("Su PROLINK");
    expect(json).not.toContain("Condividi in una chat o in un gruppo");
  });
});
