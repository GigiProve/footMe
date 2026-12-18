/**
 * DAS-REV-38 — contratto client delle RPC di Stato lettura, shared view e
 * link pubblico: i count arrivano dal server (§11), il titolo d'accesso della
 * shared view è il messaggio (§19), il token è opaco (§20) e un esito ignoto
 * non diventa mai una proiezione (§27).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  createPublicAttachmentUrl,
  fetchCommunicationPublicToken,
  fetchCommunicationReadStatus,
  mapProjection,
  openSharedCommunication,
} from "./communications-service";
import { buildCommunicationUrl } from "../share/share-links";

const { createSignedUrlMock, invokeMock, rpcMock, storageFromMock } = vi.hoisted(() => {
  const createSignedUrlMock = vi.fn();
  return {
    createSignedUrlMock,
    invokeMock: vi.fn(),
    rpcMock: vi.fn(),
    storageFromMock: vi.fn(() => ({ createSignedUrl: createSignedUrlMock })),
  };
});

vi.mock("../../lib/supabase", () => ({
  supabase: { functions: { invoke: invokeMock }, rpc: rpcMock, storage: { from: storageFromMock } },
}));
vi.mock("expo-clipboard", () => ({ setStringAsync: vi.fn() }));

const TOKEN = "0123456789abcdef".repeat(4);

const content = {
  attachments: [
    { attachment_id: "a1", file_name: "Programma allenamento.pdf", is_available: true, mime_type: "application/pdf", size_bytes: 245760, storage_path: "x/y.pdf" },
  ],
  body: "Corpo",
  published_at: "2026-12-18T14:00:00Z",
  society: { is_verified: true, logo_url: null, name: "AC Como" },
  title: "Convocazione allenamento",
};

beforeEach(() => {
  rpcMock.mockReset();
  createSignedUrlMock.mockReset();
});

describe("Stato lettura (§10, §11)", () => {
  it("manda contesto, filtro, ricerca e cursore; summary e count filtrati dal server", async () => {
    rpcMock.mockResolvedValue({
      data: {
        filtered: { read: 0, total: 1, unread: 1 },
        items: [{ avatar_url: null, full_name: "Andrea Neri", profile_id: "p1", profile_openable: true, read_at: null, role_label: "Direttore sportivo", team_label: null }],
        next_cursor: null,
        summary: { read_count: 19, recipient_count: 26, unread_count: 7, version: "v1" },
      },
      error: null,
    });

    const page = await fetchCommunicationReadStatus({ clubId: "club-1", communicationId: "c1", cursor: null, filter: "unread", query: " Andrea " });

    expect(rpcMock).toHaveBeenCalledWith("fetch_society_communication_reads", {
      p_club_id: "club-1",
      p_communication_id: "c1",
      p_cursor: null,
      p_filter: "unread",
      p_limit: 30,
      p_query: "Andrea",
    });
    expect(page.summary).toEqual({ readCount: 19, recipientCount: 26, unreadCount: 7, version: "v1" });
    expect(page.filtered).toEqual({ read: 0, total: 1, unread: 1 });
    expect(page.items[0]).toEqual({
      avatarUrl: null, fullName: "Andrea Neri", profileId: "p1", profileOpenable: true, readAt: null, roleLabel: "Direttore sportivo", teamLabel: null,
    });
  });

  it("accesso negato: errore UNAVAILABLE, nessun dato", async () => {
    rpcMock.mockResolvedValue({ data: null, error: { message: "COMMUNICATION_UNAVAILABLE" } });
    await expect(fetchCommunicationReadStatus({ clubId: "c", communicationId: "x", cursor: null, filter: "all", query: "" }))
      .rejects.toMatchObject({ code: "UNAVAILABLE" });
  });
});

describe("proiezioni (§4, §19)", () => {
  it("shared view dal MESSAGGIO; nessun campo amministrativo nel tipo", async () => {
    rpcMock.mockResolvedValue({ data: { communication: content, projection: "shared" }, error: null });
    const result = await openSharedCommunication("m1");

    expect(rpcMock).toHaveBeenCalledWith("open_shared_communication", { p_message_id: "m1" });
    expect(result.projection).toBe("shared");
    if (result.projection === "shared") {
      expect(result.content.title).toBe("Convocazione allenamento");
      expect(result.content.attachments[0].storagePath).toBe("x/y.pdf");
    }
  });

  it("personale con id; esiti sconosciuti o incompleti → unavailable", () => {
    expect(mapProjection({ communication_id: "c1", projection: "personal" })).toEqual({ communicationId: "c1", projection: "personal" });
    expect(mapProjection({ projection: "personal" })).toEqual({ projection: "unavailable" });
    expect(mapProjection({ projection: "shared" })).toEqual({ projection: "unavailable" });
    expect(mapProjection({ projection: "admin", communication: content } as never)).toEqual({ projection: "unavailable" });
    expect(mapProjection(null)).toEqual({ projection: "unavailable" });
  });
});

describe("link pubblico (§20, §22)", () => {
  it("token solo se ok e opaco; URL senza id", async () => {
    rpcMock.mockResolvedValueOnce({ data: { status: "ok", token: TOKEN }, error: null });
    expect(await fetchCommunicationPublicToken("c1")).toBe(TOKEN);
    rpcMock.mockResolvedValueOnce({ data: { status: "unavailable" }, error: null });
    expect(await fetchCommunicationPublicToken("c1")).toBeNull();
    rpcMock.mockResolvedValueOnce({ data: { status: "ok", token: "c1" }, error: null });
    expect(await fetchCommunicationPublicToken("c1")).toBeNull();

    expect(buildCommunicationUrl(TOKEN, "https://prolink.example/")).toBe(`https://prolink.example/c/${TOKEN}`);
    expect(buildCommunicationUrl(TOKEN, "")).toBe(`footme://c/${TOKEN}`);
    expect(buildCommunicationUrl("11111111-2222-4333-8444-555555555555", "https://prolink.example")).toBeNull();
  });

  it("allegato pubblico: firma solo lato server (Edge Function), mai il path al client", async () => {
    invokeMock.mockResolvedValueOnce({ data: { status: "ok", url: "https://signed" }, error: null });
    expect(await createPublicAttachmentUrl(TOKEN, "a1")).toBe("https://signed");
    expect(invokeMock).toHaveBeenCalledWith("communication-attachment", { body: { attachment_id: "a1", token: TOKEN } });

    invokeMock.mockResolvedValueOnce({ data: { status: "unavailable" }, error: null });
    await expect(createPublicAttachmentUrl(TOKEN, "other")).rejects.toMatchObject({ code: "UNAVAILABLE" });
    invokeMock.mockResolvedValueOnce({ data: null, error: { message: "fetch failed" } });
    await expect(createPublicAttachmentUrl(TOKEN, "a1")).rejects.toMatchObject({ code: "NETWORK" });
    expect(rpcMock).not.toHaveBeenCalled();
    expect(createSignedUrlMock).not.toHaveBeenCalled();
  });
});
