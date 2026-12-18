/**
 * Card Communication in chat (DAS-REV-38 §17, §19; screen 09): snapshot →
 * preview, e tutto ciò che non è una card valida è «non disponibile».
 */
import { describe, expect, it } from "vitest";

import {
  communicationReferenceAccessibilityLabel,
  isCommunicationReference,
  readCommunicationReference,
} from "./communication-reference";

const SNAPSHOT = {
  author_avatar_url: "https://cdn.test/como.png",
  author_identity_type: "society",
  author_is_verified: true,
  author_name: "AC Como",
  excerpt: "L’allenamento di domani è anticipato alle ore 17:30.",
  item_kind: "communication",
  title: "Convocazione allenamento",
};

const message = (patch: Partial<Parameters<typeof readCommunicationReference>[0]> = {}) => ({
  content_available: true,
  content_ref_type: "communication",
  content_snapshot: SNAPSHOT as Record<string, unknown> | null,
  message_id: "m1",
  ...patch,
});

describe("readCommunicationReference", () => {
  it("dallo snapshot ricava Società, verifica, titolo ed estratto, e il messaggio da aprire", () => {
    expect(readCommunicationReference(message())).toEqual({
      available: true,
      messageId: "m1",
      preview: {
        excerpt: "L’allenamento di domani è anticipato alle ore 17:30.",
        isVerified: true,
        logoUrl: "https://cdn.test/como.png",
        societyName: "AC Como",
        title: "Convocazione allenamento",
      },
    });
  });

  it("la verifica è solo quella reale: assente o diversa da true non si mostra", () => {
    const view = readCommunicationReference(
      message({ content_snapshot: { ...SNAPSHOT, author_is_verified: "true" } }),
    );

    expect(view.available && view.preview.isVerified).toBe(false);
  });

  it("senza estratto o stemma la card resta valida e non inventa nulla", () => {
    const view = readCommunicationReference(
      message({ content_snapshot: { ...SNAPSHOT, author_avatar_url: null, excerpt: "  " } }),
    );

    expect(view.available && view.preview.excerpt).toBeNull();
    expect(view.available && view.preview.logoUrl).toBeNull();
  });

  it("l'estratto è una sola riga breve: spazi e a capo collassano, il testo lungo si accorcia", () => {
    const view = readCommunicationReference(
      message({ content_snapshot: { ...SNAPSHOT, excerpt: `Prima riga\n\nseconda   riga ${"x".repeat(400)}` } }),
    );

    expect(view.available && view.preview.excerpt).toMatch(/^Prima riga seconda riga x+…$/);
    expect(view.available && (view.preview.excerpt ?? "").length).toBeLessThanOrEqual(161);
  });

  it("indisponibile per il viewer: nessuna preview, anche se lo snapshot c'è (§17, §19)", () => {
    expect(readCommunicationReference(message({ content_available: false }))).toEqual({ available: false });
  });

  it("snapshot assente o non oggetto → non disponibile", () => {
    expect(readCommunicationReference(message({ content_snapshot: null }))).toEqual({ available: false });
    expect(
      readCommunicationReference(message({ content_snapshot: "x" as unknown as Record<string, unknown> })),
    ).toEqual({ available: false });
  });

  it("tipo diverso da communication → non disponibile (i tipi Feed non passano di qui)", () => {
    expect(readCommunicationReference(message({ content_ref_type: "club_media" }))).toEqual({ available: false });
    expect(
      readCommunicationReference(message({ content_snapshot: { ...SNAPSHOT, item_kind: "post" } })),
    ).toEqual({ available: false });
  });

  it("senza titolo o senza Società la card non si riconosce: fallback, non card vuota", () => {
    expect(readCommunicationReference(message({ content_snapshot: { ...SNAPSHOT, title: " " } }))).toEqual({
      available: false,
    });
    expect(readCommunicationReference(message({ content_snapshot: { ...SNAPSHOT, author_name: null } }))).toEqual({
      available: false,
    });
  });
});

describe("isCommunicationReference", () => {
  it("riconosce solo il tipo communication", () => {
    expect(isCommunicationReference({ content_ref_type: "communication" })).toBe(true);
    expect(isCommunicationReference({ content_ref_type: "club_media" })).toBe(false);
    expect(isCommunicationReference({ content_ref_type: null })).toBe(false);
    expect(isCommunicationReference({})).toBe(false);
  });
});

describe("communicationReferenceAccessibilityLabel", () => {
  it("Società (verificata), titolo, label", () => {
    const view = readCommunicationReference(message());

    expect(view.available && communicationReferenceAccessibilityLabel(view.preview, "Comunicazione")).toBe(
      "AC Como, verificata. Convocazione allenamento. Comunicazione",
    );
  });
});
