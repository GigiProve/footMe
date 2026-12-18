/**
 * Riga Inbox (DAS-REV-34 §10, §13, §29; DAS-REV-35 §14, §21): icona mute discreta e
 * badge dei non letti compresenti, metadata «Gruppo · tempo» senza duplicare il
 * timestamp, label accessibile che dice «gruppo», archiviato senza counter.
 */
import React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ConversationRow } from "./ConversationRow";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// GroupAvatar legge sessione e URL firmato: qui conta solo QUALE avatar sceglie la riga.
vi.mock("../../dashboard/groups/components/GroupAvatar", () => ({
  GroupAvatar: () => null,
}));

const mounted: TestRenderer.ReactTestRenderer[] = [];

function render(props: Partial<React.ComponentProps<typeof ConversationRow>> = {}) {
  let tree!: TestRenderer.ReactTestRenderer;

  act(() => {
    tree = TestRenderer.create(
      <ConversationRow
        isGroup
        lastMessage="Mister Bianchi: Domani allenamento alle 18:00"
        name="Staff Primavera"
        onPress={() => {}}
        timestamp="10:24"
        unreadCount={0}
        {...props}
      />,
    );
  });
  mounted.push(tree);

  return tree;
}

const texts = (tree: TestRenderer.ReactTestRenderer) =>
  tree.root
    .findAll((node) => String(node.type) === "Text", { deep: true })
    .map((node) => node.children.filter((child): child is string => typeof child === "string").join(""))
    .filter((value) => value.length > 0);

const hasMuteIcon = (tree: TestRenderer.ReactTestRenderer) =>
  tree.root.findAll((node) => node.props?.testID === "conversation-row-muted").length > 0;

const rowLabel = (tree: TestRenderer.ReactTestRenderer) =>
  tree.root.findAll((node) => node.props?.accessibilityRole === "button")[0]?.props.accessibilityLabel;

afterEach(() => {
  mounted.splice(0).forEach((tree) => act(() => tree.unmount()));
});

describe("ConversationRow", () => {
  it("muta con non letti: icona mute e counter reale insieme, l'uno non sostituisce l'altro (QA-026)", () => {
    const tree = render({ isMuted: true, unreadCount: 17 });

    expect(hasMuteIcon(tree)).toBe(true);
    expect(texts(tree)).toContain("17");
    expect(texts(tree)).toContain("Gruppo · 10:24");
    expect(rowLabel(tree)).toBe("Staff Primavera, gruppo, notifiche silenziose, 17 messaggi non letti");
  });

  it("non silenziata: nessuna icona", () => {
    const tree = render({ unreadCount: 2 });

    expect(hasMuteIcon(tree)).toBe(false);
    expect(rowLabel(tree)).toBe("Staff Primavera, gruppo, 2 messaggi non letti");
  });

  it("GROUP archiviato: «Gruppo · tempo» in alto, «Archiviato» al posto del counter, nessun badge", () => {
    const tree = render({ statusLabel: "Archiviato", unreadCount: 0 });

    expect(texts(tree)).toContain("Gruppo · 10:24");
    expect(texts(tree)).toContain("Archiviato");
    expect(texts(tree).some((value) => value.includes("Gruppo · Archiviato"))).toBe(false);
    expect(texts(tree).filter((value) => /^\d+$/.test(value))).toEqual([]);
    expect(rowLabel(tree)).toBe("Staff Primavera, gruppo, archiviato");
  });

  it("il timestamp compare in un solo punto della riga", () => {
    const tree = render({ unreadCount: 3 });

    expect(texts(tree).filter((value) => value.includes("10:24"))).toHaveLength(1);
  });

  it("DIRECT: solo il tempo del core, mai «Gruppo» né «Diretta»", () => {
    const tree = render({ isGroup: false, lastMessage: "Ci vediamo domani", name: "Luca Verdi", timestamp: "Ieri" });

    expect(texts(tree)).toContain("Ieri");
    expect(texts(tree).join(" ")).not.toMatch(/Gruppo|Diretta/);
    expect(rowLabel(tree)).toBe("Luca Verdi");
  });

  it("GROUP senza messaggi: nessun tempo, resta la sola indicazione del tipo", () => {
    const tree = render({ timestamp: "" });

    expect(texts(tree)).toContain("Gruppo");
  });

  it("GROUP: sempre l'avatar di gruppo, anche senza immagine e con un avatarUrl (stemma Società) presente", () => {
    const tree = render({ avatarUrl: "https://example.com/stemma.png", groupAvatarPath: null });

    // Nessuna <Image> dello stemma: il solo avatar è il GroupAvatar (mockato, vuoto).
    expect(tree.root.findAll((node) => node.props?.source?.uri === "https://example.com/stemma.png")).toHaveLength(0);
  });
});
