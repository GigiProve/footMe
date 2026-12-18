import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  acknowledgeConversationRead,
  fetchConversationMessagesPage,
  fetchConversationType,
  fetchDirectConversationMeta,
  fetchGroupConversationMeta,
  fetchInboxConversations,
  fetchMessagesAttention,
  getChatMediaSignedUrl,
  markInboxAllRead,
  openDirectConversation,
  reportConversation,
  sendContactCardMessage,
  sendMessage,
  setConversationArchived,
} from "./messaging-service";

const { createSignedUrlMock, fromMock, insertMock, rpcMock, storageFromMock } = vi.hoisted(() => {
  const insertMock = vi.fn();
  const createSignedUrlMock = vi.fn();

  return {
    createSignedUrlMock,
    fromMock: vi.fn(() => ({
      insert: insertMock,
    })),
    insertMock,
    rpcMock: vi.fn(),
    storageFromMock: vi.fn(() => ({
      createSignedUrl: createSignedUrlMock,
    })),
  };
});

vi.mock("../../lib/supabase", () => ({
  supabase: {
    from: fromMock,
    rpc: rpcMock,
    storage: {
      from: storageFromMock,
    },
  },
}));

describe("sendMessage", () => {
  beforeEach(() => {
    fromMock.mockClear();
    insertMock.mockReset();
    insertMock.mockResolvedValue({ error: null });
  });

  it("rejects messages that are blank after trimming", async () => {
    await expect(
      sendMessage({
        body: "   ",
        conversationId: "conversation-1",
        senderProfileId: "profile-1",
      }),
    ).rejects.toThrow("Scrivi un messaggio prima di inviare.");

    expect(fromMock).not.toHaveBeenCalled();
  });

  it("inserts a trimmed message body", async () => {
    await sendMessage({
      body: "  Ciao mister!  ",
      conversationId: "conversation-9",
      senderProfileId: "profile-7",
    });

    expect(fromMock).toHaveBeenCalledWith("messages");
    expect(insertMock).toHaveBeenCalledWith({
      body: "Ciao mister!",
      conversation_id: "conversation-9",
      message_kind: "text",
      sender_profile_id: "profile-7",
    });
  });

  it("sends a dedicated contact card message", async () => {
    await sendContactCardMessage({
      contactName: "Mario Rossi",
      conversationId: "conversation-5",
      phone: "+393331234567",
      senderProfileId: "profile-7",
    });

    expect(insertMock).toHaveBeenCalledWith({
      body: "Numero di telefono condiviso",
      conversation_id: "conversation-5",
      message_kind: "contact_card",
      sender_profile_id: "profile-7",
      shared_contact_name: "Mario Rossi",
      shared_contact_phone: "+393331234567",
    });
  });
});

describe("fetchInboxConversations", () => {
  beforeEach(() => {
    rpcMock.mockReset();
  });

  it("forwards pagination and returns the conversation list", async () => {
    rpcMock.mockResolvedValue({ data: [{ conversation_id: "c1" }], error: null });

    const result = await fetchInboxConversations(20, 10);

    expect(rpcMock).toHaveBeenCalledWith("fetch_inbox_conversations", {
      p_include_archived: false,
      p_limit: 20,
      p_offset: 10,
    });
    expect(result).toEqual([{ conversation_id: "c1" }]);
  });

  it("defaults to an empty array when data is null", async () => {
    rpcMock.mockResolvedValue({ data: null, error: null });

    const result = await fetchInboxConversations();

    expect(rpcMock).toHaveBeenCalledWith("fetch_inbox_conversations", {
      p_include_archived: false,
      p_limit: 50,
      p_offset: 0,
    });
    expect(result).toEqual([]);
  });

  it("forwards includeArchived when set to true", async () => {
    rpcMock.mockResolvedValue({ data: [], error: null });

    await fetchInboxConversations(50, 0, true);

    expect(rpcMock).toHaveBeenCalledWith("fetch_inbox_conversations", {
      p_include_archived: true,
      p_limit: 50,
      p_offset: 0,
    });
  });

  it("throws when the rpc errors", async () => {
    rpcMock.mockResolvedValue({ data: null, error: new Error("boom") });

    await expect(fetchInboxConversations()).rejects.toThrow("boom");
  });
});

describe("openDirectConversation", () => {
  beforeEach(() => {
    rpcMock.mockReset();
  });

  it("passes a null application id when none is provided", async () => {
    rpcMock.mockResolvedValue({ data: "conversation-1", error: null });

    const result = await openDirectConversation("profile-2");

    expect(rpcMock).toHaveBeenCalledWith("open_direct_conversation", {
      target_profile_id: "profile-2",
      p_application_id: null,
    });
    expect(result).toBe("conversation-1");
  });

  it("forwards the application id when provided", async () => {
    rpcMock.mockResolvedValue({ data: "conversation-9", error: null });

    const result = await openDirectConversation("profile-2", "application-5");

    expect(rpcMock).toHaveBeenCalledWith("open_direct_conversation", {
      target_profile_id: "profile-2",
      p_application_id: "application-5",
    });
    expect(result).toBe("conversation-9");
  });

  it("throws when the rpc errors", async () => {
    rpcMock.mockResolvedValue({
      data: null,
      error: new Error("Non puoi avviare una conversazione con te stesso"),
    });

    await expect(openDirectConversation("profile-1")).rejects.toThrow(
      "Non puoi avviare una conversazione con te stesso",
    );
  });
});

describe("fetchGroupConversationMeta", () => {
  beforeEach(() => {
    rpcMock.mockReset();
  });

  it("maps the jsonb payload to the typed meta", async () => {
    rpcMock.mockResolvedValue({
      data: {
        avatar_path: "groups/a.jpg",
        avatar_url: null,
        club_name: "AC Como",
        can_send: false,
        conversation_id: "conversation-1",
        group_version: 5,
        my_role: "admin",
        people_count: 4,
        period_id: "period-1",
        period_version: 2,
        status: "archived",
        title: "Staff Primavera",
      },
      error: null,
    });

    const result = await fetchGroupConversationMeta("conversation-1");

    expect(rpcMock).toHaveBeenCalledWith("fetch_group_conversation_meta", {
      p_conversation_id: "conversation-1",
    });
    expect(result).toEqual({
      avatarPath: "groups/a.jpg",
      avatarUrl: null,
      canSend: false,
      clubName: "AC Como",
      groupVersion: 5,
      myRole: "admin",
      peopleCount: 4,
      periodId: "period-1",
      periodVersion: 2,
      status: "archived",
      title: "Staff Primavera",
    });
  });

  it("falls back to an active, writable group when the server sends no lifecycle fields", async () => {
    rpcMock.mockResolvedValue({ data: { people_count: 2, title: "Gruppo" }, error: null });

    const result = await fetchGroupConversationMeta("conversation-1");

    expect(result).toMatchObject({
      canSend: true,
      groupVersion: null,
      periodId: null,
      periodVersion: null,
      status: "active",
    });
  });

  it("trusts the server canSend over the status", async () => {
    rpcMock.mockResolvedValue({
      data: { can_send: false, people_count: 2, status: "active", title: "Gruppo" },
      error: null,
    });

    expect((await fetchGroupConversationMeta("conversation-1")).canSend).toBe(false);
  });

  it("defaults the role to member", async () => {
    rpcMock.mockResolvedValue({ data: { people_count: 2, title: "Gruppo" }, error: null });

    const result = await fetchGroupConversationMeta("conversation-1");

    expect(result.myRole).toBe("member");
    expect(result.clubName).toBeNull();
  });

  it("throws when the conversation is not a group of the viewer", async () => {
    rpcMock.mockResolvedValue({ data: null, error: new Error("Conversazione non trovata") });

    await expect(fetchGroupConversationMeta("conversation-1")).rejects.toThrow(
      "Conversazione non trovata",
    );
  });
});

describe("fetchConversationType", () => {
  function mockTypeRow(result: { data: unknown; error: unknown }) {
    const eq = vi.fn(() => ({ maybeSingle: vi.fn().mockResolvedValue(result) }));
    const select = vi.fn(() => ({ eq }));

    fromMock.mockReturnValueOnce({ select } as never);

    return { eq, select };
  }

  it("reads the type from the conversations row", async () => {
    const { eq, select } = mockTypeRow({ data: { conversation_type: "group" }, error: null });

    await expect(fetchConversationType("conversation-1")).resolves.toBe("group");
    expect(fromMock).toHaveBeenCalledWith("conversations");
    expect(select).toHaveBeenCalledWith("conversation_type");
    expect(eq).toHaveBeenCalledWith("id", "conversation-1");
  });

  it("returns null when the row is not visible", async () => {
    mockTypeRow({ data: null, error: null });

    await expect(fetchConversationType("conversation-1")).resolves.toBeNull();
  });
});

describe("fetchDirectConversationMeta", () => {
  beforeEach(() => {
    rpcMock.mockReset();
  });

  it("returns the first row of the rpc result", async () => {
    const row = { other_profile_id: "profile-2", i_have_sent: true };
    rpcMock.mockResolvedValue({ data: [row], error: null });

    const result = await fetchDirectConversationMeta("conversation-1");

    expect(rpcMock).toHaveBeenCalledWith("fetch_direct_conversation_meta", {
      target_conversation_id: "conversation-1",
    });
    expect(result).toEqual(row);
  });

  it("returns null when data is empty", async () => {
    rpcMock.mockResolvedValue({ data: [], error: null });

    const result = await fetchDirectConversationMeta("conversation-1");

    expect(result).toBeNull();
  });

  it("returns null when data is null", async () => {
    rpcMock.mockResolvedValue({ data: null, error: null });

    const result = await fetchDirectConversationMeta("conversation-1");

    expect(result).toBeNull();
  });

  it("throws when the rpc errors", async () => {
    rpcMock.mockResolvedValue({ data: null, error: new Error("Conversazione non trovata") });

    await expect(fetchDirectConversationMeta("conversation-1")).rejects.toThrow(
      "Conversazione non trovata",
    );
  });
});

describe("reportConversation", () => {
  beforeEach(() => {
    rpcMock.mockReset();
  });

  it("passes null details when none are provided", async () => {
    rpcMock.mockResolvedValue({ data: "report-1", error: null });

    const result = await reportConversation({
      conversationId: "conversation-1",
      reason: "spam",
    });

    expect(rpcMock).toHaveBeenCalledWith("report_conversation", {
      target_conversation_id: "conversation-1",
      p_reason: "spam",
      p_details: null,
    });
    expect(result).toBe("report-1");
  });

  it("forwards details when provided", async () => {
    rpcMock.mockResolvedValue({ data: "report-2", error: null });

    await reportConversation({
      conversationId: "conversation-1",
      reason: "molestie",
      details: "Messaggi ripetuti indesiderati",
    });

    expect(rpcMock).toHaveBeenCalledWith("report_conversation", {
      target_conversation_id: "conversation-1",
      p_reason: "molestie",
      p_details: "Messaggi ripetuti indesiderati",
    });
  });

  it("throws when the reason is invalid", async () => {
    rpcMock.mockResolvedValue({ data: null, error: new Error("Motivazione non valida") });

    await expect(
      reportConversation({ conversationId: "conversation-1", reason: "spam" }),
    ).rejects.toThrow("Motivazione non valida");
  });
});

describe("setConversationArchived", () => {
  beforeEach(() => {
    rpcMock.mockReset();
  });

  it("archives a conversation", async () => {
    rpcMock.mockResolvedValue({ data: null, error: null });

    await setConversationArchived("conversation-1", true);

    expect(rpcMock).toHaveBeenCalledWith("set_conversation_archived", {
      target_conversation_id: "conversation-1",
      p_archived: true,
    });
  });

  it("unarchives a conversation", async () => {
    rpcMock.mockResolvedValue({ data: null, error: null });

    await setConversationArchived("conversation-1", false);

    expect(rpcMock).toHaveBeenCalledWith("set_conversation_archived", {
      target_conversation_id: "conversation-1",
      p_archived: false,
    });
  });

  it("throws when the rpc errors", async () => {
    rpcMock.mockResolvedValue({ data: null, error: new Error("Conversazione non trovata") });

    await expect(setConversationArchived("conversation-1", true)).rejects.toThrow(
      "Conversazione non trovata",
    );
  });
});

describe("getChatMediaSignedUrl", () => {
  beforeEach(() => {
    storageFromMock.mockClear();
    createSignedUrlMock.mockReset();
  });

  it("requests a signed url from the chat-media bucket with the default expiry", async () => {
    createSignedUrlMock.mockResolvedValue({
      data: { signedUrl: "https://example.com/signed.jpg" },
      error: null,
    });

    const result = await getChatMediaSignedUrl("conversation-1/photo.jpg");

    expect(storageFromMock).toHaveBeenCalledWith("chat-media");
    expect(createSignedUrlMock).toHaveBeenCalledWith("conversation-1/photo.jpg", 3600);
    expect(result).toBe("https://example.com/signed.jpg");
  });

  it("forwards a custom expiry", async () => {
    createSignedUrlMock.mockResolvedValue({
      data: { signedUrl: "https://example.com/signed.jpg" },
      error: null,
    });

    await getChatMediaSignedUrl("conversation-1/photo.jpg", 60);

    expect(createSignedUrlMock).toHaveBeenCalledWith("conversation-1/photo.jpg", 60);
  });

  it("throws when the storage call errors", async () => {
    createSignedUrlMock.mockResolvedValue({ data: null, error: new Error("boom") });

    await expect(getChatMediaSignedUrl("conversation-1/photo.jpg")).rejects.toThrow("boom");
  });
});

describe("markInboxAllRead", () => {
  beforeEach(() => {
    rpcMock.mockReset();
  });

  it("returns the number of conversations marked as read", async () => {
    rpcMock.mockResolvedValue({ data: 3, error: null });

    const result = await markInboxAllRead();

    expect(rpcMock).toHaveBeenCalledWith("mark_inbox_all_read");
    expect(result).toBe(3);
  });

  it("defaults to zero when data is null", async () => {
    rpcMock.mockResolvedValue({ data: null, error: null });

    const result = await markInboxAllRead();

    expect(result).toBe(0);
  });

  it("throws when the rpc errors", async () => {
    rpcMock.mockResolvedValue({ data: null, error: new Error("boom") });

    await expect(markInboxAllRead()).rejects.toThrow("boom");
  });
});

describe("fetchConversationMessagesPage (DAS-REV-35 §22)", () => {
  beforeEach(() => {
    rpcMock.mockReset();
  });

  const row = (seq: number) => ({ message_id: `m-${seq}`, sent_at: "2026-11-01T10:00:00Z", seq });

  it("chiama la RPC con cursore e limite e restituisce la pagina ascendente + cursore", async () => {
    rpcMock.mockResolvedValue({ data: [row(9), row(8)], error: null });

    const page = await fetchConversationMessagesPage({ beforeSeq: 10, conversationId: "c1", limit: 2 });

    expect(rpcMock).toHaveBeenCalledWith("fetch_conversation_messages_page", {
      p_before_seq: 10,
      p_conversation_id: "c1",
      p_limit: 2,
    });
    expect(page.messages.map((m) => m.seq)).toEqual([8, 9]);
    expect(page.nextBeforeSeq).toBe(8);
  });

  it("prima pagina: cursore null e limite di default; pagina corta = fine storia", async () => {
    rpcMock.mockResolvedValue({ data: [row(3)], error: null });

    const page = await fetchConversationMessagesPage({ conversationId: "c1" });

    expect(rpcMock).toHaveBeenCalledWith("fetch_conversation_messages_page", {
      p_before_seq: null,
      p_conversation_id: "c1",
      p_limit: 50,
    });
    expect(page.nextBeforeSeq).toBeNull();
  });

  it("non chiede più del tetto del server", async () => {
    rpcMock.mockResolvedValue({ data: null, error: null });

    await fetchConversationMessagesPage({ conversationId: "c1", limit: 1000 });

    expect(rpcMock.mock.calls[0][1]).toMatchObject({ p_limit: 100 });
  });

  it("rilancia l'errore del server (la chat classifica l'accesso perso)", async () => {
    rpcMock.mockResolvedValue({ data: null, error: { message: "SOCIETY_GROUP_NOT_MEMBER" } });

    await expect(fetchConversationMessagesPage({ conversationId: "c1" })).rejects.toMatchObject({
      message: "SOCIETY_GROUP_NOT_MEMBER",
    });
  });
});

describe("acknowledgeConversationRead (DAS-REV-34 §11)", () => {
  beforeEach(() => {
    rpcMock.mockReset();
  });

  it("calls the rpc with the boundary and the observed period, and reads the projection back", async () => {
    rpcMock.mockResolvedValue({ data: { last_read_seq: 9, unread_count: 2 }, error: null });

    const result = await acknowledgeConversationRead({ conversationId: "c1", periodId: "p1", upToSeq: 9 });

    expect(rpcMock).toHaveBeenCalledWith("acknowledge_conversation_read", {
      p_conversation_id: "c1",
      p_period_id: "p1",
      p_up_to_seq: 9,
    });
    expect(result).toEqual({ lastReadSeq: 9, unreadCount: 2 });
  });

  it("sends a null period for DIRECT and tolerates an empty payload", async () => {
    rpcMock.mockResolvedValue({ data: null, error: null });

    const result = await acknowledgeConversationRead({ conversationId: "c1", periodId: null, upToSeq: 3 });

    expect(rpcMock).toHaveBeenCalledWith("acknowledge_conversation_read", {
      p_conversation_id: "c1",
      p_period_id: null,
      p_up_to_seq: 3,
    });
    expect(result).toEqual({ lastReadSeq: null, unreadCount: null });
  });

  it("rethrows the server error so the chat can read PERIOD_ENDED", async () => {
    rpcMock.mockResolvedValue({ data: null, error: { message: "PERIOD_ENDED" } });

    await expect(
      acknowledgeConversationRead({ conversationId: "c1", periodId: "p0", upToSeq: 3 }),
    ).rejects.toMatchObject({ message: "PERIOD_ENDED" });
  });
});

describe("fetchMessagesAttention (DAS-REV-34 §10, DAS-REV-36 §18)", () => {
  beforeEach(() => {
    rpcMock.mockReset();
  });

  it("returns the server units (5 = 3 Chat + 2 Comunicazioni), not a client-side sum", async () => {
    rpcMock.mockResolvedValue({
      data: { communication_units: 2, conversation_units: 3, total: 5 },
      error: null,
    });
    await expect(fetchMessagesAttention()).resolves.toEqual({
      communicationUnits: 2,
      conversationUnits: 3,
      total: 5,
    });

    rpcMock.mockResolvedValue({
      data: { communication_units: 0, conversation_units: 3, total: 3 },
      error: null,
    });

    await expect(fetchMessagesAttention()).resolves.toEqual({
      communicationUnits: 0,
      conversationUnits: 3,
      total: 3,
    });
    expect(rpcMock).toHaveBeenCalledWith("fetch_messages_badge_count");
  });

  it("never reports negative units; an empty payload is unknown, not zero", async () => {
    /* DAS-REV-36 §18: payload vuoto = ignoto (nessun badge), non zero confermato. */
    rpcMock.mockResolvedValue({ data: null, error: null });
    await expect(fetchMessagesAttention()).rejects.toThrow("MESSAGES_ATTENTION_UNKNOWN");

    rpcMock.mockResolvedValue({ data: { communication_units: -1, total: -2 }, error: null });
    await expect(fetchMessagesAttention()).resolves.toMatchObject({ communicationUnits: 0, total: 0 });
  });

  it("throws on error instead of reporting zero unread", async () => {
    rpcMock.mockResolvedValue({ data: null, error: new Error("boom") });

    await expect(fetchMessagesAttention()).rejects.toThrow("boom");
  });
});
