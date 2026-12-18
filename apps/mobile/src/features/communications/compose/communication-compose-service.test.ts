/**
 * DAS-REV-37 — contratto client delle RPC del composer: l'intento parte
 * strutturato e senza criteri nascosti (§8, §14), il set finale non viaggia
 * mai dal client (§8), gli esiti del server sono distinti dagli errori di
 * rete (§21), MIME e peso si controllano prima dell'upload (§11).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  DEFAULT_COMMUNICATION_LIMITS,
  attachmentPrecheck,
  fetchCommunicationComposeContext,
  fetchCommunicationSendResult,
  resolveCommunicationAudience,
  searchCommunicationPeople,
  sendCommunication,
  toCommunicationsError,
  uploadCommunicationAttachment,
} from "../communications-service";

const { rpcMock, storageFromMock, uploadMock } = vi.hoisted(() => {
  const uploadMock = vi.fn();
  return {
    rpcMock: vi.fn(),
    storageFromMock: vi.fn(() => ({ upload: uploadMock })),
    uploadMock,
  };
});

/* vi.mock è sollevato sopra gli import da vitest. */
vi.mock("../../../lib/supabase", () => ({
  supabase: { rpc: rpcMock, storage: { from: storageFromMock } },
}));

beforeEach(() => {
  rpcMock.mockReset();
  uploadMock.mockReset();
});

const RAW_PREVIEW = {
  extra_count: 2,
  label: "Prima squadra + 2 persone",
  recipient_count: 26,
  team_count: 1,
  token: "t26",
  unavailable_person_ids: [],
  unavailable_team_ids: [],
};

describe("contesto e ricerca (§7, §15)", () => {
  it("contesto: squadre con count, Tutta la Società e limiti dal server", async () => {
    rpcMock.mockResolvedValue({
      data: {
        can_whole_society: false,
        limits: { attachmentMax: 10, attachmentMaxBytes: 100, attachmentMimeTypes: ["application/pdf"], bodyMax: 5000, titleMax: 140 },
        society: { id: "club-1", is_verified: true, logo_url: null, name: "AC Como" },
        teams: [{ people_count: 27, team_id: "primavera", team_name: "Primavera" }],
      },
      error: null,
    });

    const context = await fetchCommunicationComposeContext("club-1");

    expect(rpcMock).toHaveBeenCalledWith("fetch_communication_compose_context", { p_club_id: "club-1" });
    expect(context.canWholeSociety).toBe(false);
    expect(context.teams).toEqual([{ peopleCount: 27, teamId: "primavera", teamName: "Primavera" }]);
    expect(context.limits.titleMax).toBe(140);
  });

  it("ricerca: query, cursore e squadre selezionate al server", async () => {
    rpcMock.mockResolvedValue({
      data: {
        items: [{ avatar_url: null, covered_by_team_name: "Prima squadra", full_name: "Mario Rossi", profile_id: "mario", role_label: "Calciatore", team_label: "Prima squadra" }],
        next_cursor: "cur2",
      },
      error: null,
    });

    const page = await searchCommunicationPeople({ clubId: "club-1", cursor: "cur1", query: " mario ", teamIds: ["prima"] });

    expect(rpcMock).toHaveBeenCalledWith("search_communication_people", {
      p_club_id: "club-1",
      p_cursor: "cur1",
      p_limit: 30,
      p_query: "mario",
      p_team_ids: ["prima"],
    });
    expect(page.items[0].coveredByTeamName).toBe("Prima squadra");
    expect(page.nextCursor).toBe("cur2");
  });
});

describe("preview e invio (§8, §15, §19-§21)", () => {
  it("Tutta la Società: nessuna squadra o persona nel payload", async () => {
    rpcMock.mockResolvedValue({ data: RAW_PREVIEW, error: null });

    await resolveCommunicationAudience("club-1", { mode: "society", personIds: ["andrea"], teamIds: ["prima"] });

    expect(rpcMock).toHaveBeenCalledWith("resolve_communication_audience_preview", {
      p_club_id: "club-1",
      p_mode: "society",
      p_person_ids: [],
      p_team_ids: [],
    });
  });

  it("l'invio porta intento, token e chiave; mai il set finale o un count", async () => {
    rpcMock.mockResolvedValue({
      data: { communication_id: "c1", recipient_count: 26, replayed: false, status: "sent" },
      error: null,
    });

    const result = await sendCommunication({
      attachmentIds: ["a1"],
      audienceToken: "t26",
      body: "Corpo",
      clubId: "club-1",
      intent: { mode: "selected", personIds: ["andrea", "paolo"], teamIds: ["prima"] },
      operationKey: "nonce:abc",
      shareable: false,
      source: "dashboard",
      title: "Titolo",
    });

    const [, args] = rpcMock.mock.calls[0];
    expect(Object.keys(args).sort()).toEqual([
      "p_attachment_ids",
      "p_audience_token",
      "p_body",
      "p_club_id",
      "p_mode",
      "p_operation_key",
      "p_person_ids",
      "p_shareable",
      "p_source",
      "p_team_ids",
      "p_title",
    ]);
    expect(result).toEqual({ communicationId: "c1", recipientCount: 26, replayed: false, status: "sent" });
  });

  it("AUDIENCE_CHANGED è un esito, non un errore", async () => {
    rpcMock.mockResolvedValue({
      data: { preview: { ...RAW_PREVIEW, recipient_count: 25, unavailable_person_ids: ["paolo"] }, status: "audience_changed" },
      error: null,
    });

    const result = await sendCommunication({
      attachmentIds: [],
      audienceToken: "t26",
      body: "b",
      clubId: "club-1",
      intent: { mode: "selected", personIds: ["andrea", "paolo"], teamIds: ["prima"] },
      operationKey: "nonce:abc",
      shareable: false,
      source: "messages",
      title: "t",
    });

    expect(result.status).toBe("audience_changed");
    expect(result.status === "audience_changed" && result.preview.recipientCount).toBe(25);
  });

  it("recupero esito: inviata o non trovata, mai «fallita»", async () => {
    rpcMock.mockResolvedValueOnce({ data: { club_id: "club-1", communication_id: "c1", status: "sent" }, error: null });
    rpcMock.mockResolvedValueOnce({ data: { status: "not_found" }, error: null });

    expect(await fetchCommunicationSendResult("k")).toEqual({ clubId: "club-1", communicationId: "c1", status: "sent" });
    expect(await fetchCommunicationSendResult("k")).toEqual({ status: "not_found" });
  });
});

describe("errori controllati (§23)", () => {
  it.each([
    ["COMMUNICATION_INVALID:title_required", "INVALID", "title_required"],
    ["COMMUNICATION_AUDIENCE_EMPTY", "AUDIENCE_EMPTY", null],
    ["COMMUNICATION_AUDIENCE_INVALID:society_exclusive", "AUDIENCE_INVALID", "society_exclusive"],
    ["OPERATION_CONTENT_CHANGED", "OPERATION_CONFLICT", null],
    ["COMMUNICATIONS_FORBIDDEN", "FORBIDDEN", null],
  ])("%s → %s", (message, code, detail) => {
    const error = toCommunicationsError({ message });

    expect(error.code).toBe(code);
    expect(error.detail).toBe(detail);
  });

  it("allegato rifiutato: porta l'ID", () => {
    const error = toCommunicationsError({ message: "COMMUNICATION_ATTACHMENT_INVALID:5d7f3c2a-0000-4000-8000-000000000001" });

    expect(error.code).toBe("ATTACHMENT");
    expect(error.detail).toContain("5d7f3c2a-0000-4000-8000-000000000001");
  });
});

describe("allegati (§11, QA-018)", () => {
  it("formato o peso non ammessi: rifiutati prima dell'upload", () => {
    const limits = { ...DEFAULT_COMMUNICATION_LIMITS, attachmentMaxBytes: 1000 };

    expect(attachmentPrecheck({ fileName: "video.mp4", mimeType: "video/mp4", sizeBytes: 10, uri: "u" }, limits)).toBe("format");
    expect(attachmentPrecheck({ fileName: "a.pdf", mimeType: "application/pdf", sizeBytes: 2000, uri: "u" }, limits)).toBe("too_large");
    expect(attachmentPrecheck({ fileName: "a.PDF", mimeType: null, sizeBytes: 10, uri: "u" }, limits)).toBeNull();
  });

  it("upload nel percorso <club>/<asset>.<ext>, poi registrazione con il solo nome", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({ arrayBuffer: () => Promise.resolve(new ArrayBuffer(10)) }) as never;
    uploadMock.mockResolvedValue({ error: null });
    rpcMock.mockResolvedValue({
      data: { asset_id: "asset-1", file_name: "Programma allenamento.pdf", mime_type: "application/pdf", size_bytes: 10, storage_path: "club-1/asset-1.pdf" },
      error: null,
    });

    const uploaded = await uploadCommunicationAttachment({
      assetId: "asset-1",
      clubId: "club-1",
      file: { fileName: "Programma allenamento.pdf", mimeType: "application/pdf", sizeBytes: 10, uri: "file:///p.pdf" },
      limits: DEFAULT_COMMUNICATION_LIMITS,
    });

    expect(storageFromMock).toHaveBeenCalledWith("communication-attachments");
    expect(uploadMock).toHaveBeenCalledWith("club-1/asset-1.pdf", expect.any(ArrayBuffer), {
      contentType: "application/pdf",
      upsert: false,
    });
    expect(rpcMock).toHaveBeenCalledWith("register_communication_attachment", {
      p_asset_id: "asset-1",
      p_club_id: "club-1",
      p_file_name: "Programma allenamento.pdf",
    });
    expect(uploaded.storagePath).toBe("club-1/asset-1.pdf");
  });
});
