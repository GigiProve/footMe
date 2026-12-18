/**
 * DAS-REV-36 — contratto client delle RPC: parametri (filtro, ricerca e
 * cursore vanno al server, §22), assenza di qualunque identità nel comando di
 * lettura (§17, QA-024), mappatura delle due proiezioni (§11) e classificazione
 * degli errori (§24).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  ATTACHMENT_URL_TTL_SECONDS,
  createAttachmentUrl,
  fetchMyCommunication,
  fetchMyCommunicationsPage,
  fetchSocietyCommunication,
  fetchSocietyCommunicationsPage,
  markMyCommunicationRead,
  toCommunicationsError,
} from "./communications-service";

const { createSignedUrlMock, rpcMock, storageFromMock } = vi.hoisted(() => {
  const createSignedUrlMock = vi.fn();
  return {
    createSignedUrlMock,
    rpcMock: vi.fn(),
    storageFromMock: vi.fn(() => ({ createSignedUrl: createSignedUrlMock })),
  };
});

/* vi.mock è sollevato sopra gli import da vitest. */
vi.mock("../../lib/supabase", () => ({
  supabase: { rpc: rpcMock, storage: { from: storageFromMock } },
}));


const society = { id: "club-1", is_verified: true, logo_url: null, name: "AC Como" };

beforeEach(() => {
  rpcMock.mockReset();
  createSignedUrlMock.mockReset();
});

describe("Inbox personale (§15, §22)", () => {
  it("filtro, ricerca e cursore vanno al server; nessuna persona nei parametri", async () => {
    rpcMock.mockResolvedValue({ data: { has_more: true, items: [] }, error: null });

    await fetchMyCommunicationsPage({
      cursor: { beforeId: "c9", beforePublishedAt: "2026-12-01T10:00:00Z" },
      filter: "unread",
      query: "  convocazione ",
    });

    expect(rpcMock).toHaveBeenCalledWith("fetch_communications", {
      p_before_id: "c9",
      p_before_published_at: "2026-12-01T10:00:00Z",
      p_limit: 20,
      p_query: "convocazione",
      p_unread_only: true,
    });
  });

  it("mappa la riga senza campi amministrativi", async () => {
    rpcMock.mockResolvedValue({
      data: {
        has_more: false,
        items: [
          {
            communication_id: "c1",
            has_attachments: true,
            preview: "Domani l'allenamento",
            published_at: "2026-12-18T13:32:00Z",
            read_at: null,
            society_id: "club-1",
            society_is_verified: true,
            society_logo_url: null,
            society_name: "AC Como",
            title: "Convocazione allenamento",
          },
        ],
      },
      error: null,
    });

    const page = await fetchMyCommunicationsPage({ cursor: null, filter: "all", query: "" });

    expect(page.hasMore).toBe(false);
    expect(page.items[0]).toEqual({
      communicationId: "c1",
      hasAttachments: true,
      preview: "Domani l'allenamento",
      publishedAt: "2026-12-18T13:32:00Z",
      readAt: null,
      society: { id: "club-1", isVerified: true, logoUrl: null, name: "AC Como" },
      title: "Convocazione allenamento",
    });
  });
});

describe("prima lettura (§17)", () => {
  it("manda solo l'id della Communication: persona e timestamp sono del server", async () => {
    rpcMock.mockResolvedValue({
      data: { communication_id: "c1", first_read: true, read_at: "2026-12-18T13:40:00Z" },
      error: null,
    });

    await expect(markMyCommunicationRead("c1")).resolves.toEqual({
      communicationId: "c1",
      firstRead: true,
      readAt: "2026-12-18T13:40:00Z",
    });
    expect(rpcMock).toHaveBeenCalledWith("mark_communication_read", { p_communication_id: "c1" });
  });

  it("un retry restituisce il read_at canonico senza seconda first-read", async () => {
    rpcMock.mockResolvedValue({
      data: { communication_id: "c1", first_read: false, read_at: "2026-12-18T13:40:00Z" },
      error: null,
    });

    await expect(markMyCommunicationRead("c1")).resolves.toMatchObject({ firstRead: false });
  });
});

describe("proiezioni (§11)", () => {
  it("dettaglio personale: allegati con disponibilità reale, nessun conteggio", async () => {
    rpcMock.mockResolvedValue({
      data: {
        attachments: [
          {
            attachment_id: "a1",
            file_name: "Programma allenamento.pdf",
            is_available: false,
            mime_type: "application/pdf",
            size_bytes: "245760",
            storage_path: "c1/programma.pdf",
          },
        ],
        body: "Corpo",
        communication_id: "c1",
        published_at: "2026-12-18T13:32:00Z",
        read_at: null,
        shareable: false,
        society,
        title: "Convocazione allenamento",
      },
      error: null,
    });

    const detail = await fetchMyCommunication("c1");

    expect(detail.attachments[0]).toMatchObject({ isAvailable: false, sizeBytes: 245760 });
    expect(Object.keys(detail)).not.toContain("recipientCount");
    expect(Object.keys(detail)).not.toContain("readCount");
  });

  it("dettaglio admin: read_count null resta null (niente 0 di ripiego)", async () => {
    rpcMock.mockResolvedValue({
      data: {
        attachments: [],
        audience_label: "Prima squadra",
        body: "Corpo",
        communication_id: "c1",
        published_at: "2026-12-18T13:32:00Z",
        read_count: null,
        read_at: null,
        recipient_count: 26,
        shareable: false,
        society,
        title: "Convocazione allenamento",
      },
      error: null,
    });

    const detail = await fetchSocietyCommunication({ clubId: "club-1", communicationId: "c1" });

    expect(detail.readCount).toBeNull();
    expect(detail.recipientCount).toBe(26);
    expect(rpcMock).toHaveBeenCalledWith("fetch_society_communication_detail", {
      p_club_id: "club-1",
      p_communication_id: "c1",
    });
  });

  it("Centro: la Società del contesto va al server", async () => {
    rpcMock.mockResolvedValue({
      data: {
        has_more: false,
        items: [
          {
            audience_label: "Prima squadra",
            communication_id: "c1",
            published_at: "2026-12-18T13:32:00Z",
            recipient_count: "26",
            title: "Convocazione allenamento",
          },
        ],
      },
      error: null,
    });

    const page = await fetchSocietyCommunicationsPage({ clubId: "club-1", cursor: null, query: "" });

    expect(page.items[0].recipientCount).toBe(26);
    expect(rpcMock.mock.calls[0][1]).toMatchObject({ p_club_id: "club-1", p_query: null });
  });
});

describe("errori (§9, §24)", () => {
  it("indisponibile e negato sono accesso negato, non rete", () => {
    expect(toCommunicationsError({ message: "COMMUNICATION_UNAVAILABLE" }).isAccessDenied).toBe(true);
    expect(toCommunicationsError({ message: "COMMUNICATIONS_FORBIDDEN" }).code).toBe("FORBIDDEN");
    expect(toCommunicationsError(new TypeError("Network request failed")).isAccessDenied).toBe(false);
  });

  it("un dettaglio senza dati è indisponibile", async () => {
    rpcMock.mockResolvedValue({ data: null, error: null });

    await expect(fetchMyCommunication("c1")).rejects.toMatchObject({ code: "UNAVAILABLE" });
  });
});

describe("allegati (§21)", () => {
  it("URL firmato a TTL breve sul bucket privato; un errore è un allegato non disponibile", async () => {
    createSignedUrlMock.mockResolvedValueOnce({ data: { signedUrl: "https://signed" }, error: null });

    await expect(createAttachmentUrl("c1/programma.pdf")).resolves.toBe("https://signed");
    expect(storageFromMock).toHaveBeenCalledWith("communication-attachments");
    expect(createSignedUrlMock).toHaveBeenCalledWith("c1/programma.pdf", ATTACHMENT_URL_TTL_SECONDS);

    createSignedUrlMock.mockResolvedValueOnce({ data: null, error: { message: "Object not found" } });
    await expect(createAttachmentUrl("c1/x.pdf")).rejects.toMatchObject({ code: "UNAVAILABLE" });
  });
});
