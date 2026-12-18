/**
 * DAS-REV-39 — contratto client delle RPC di lifecycle: parametri esatti
 * (data e ora CIVILI più fuso, mai un istante, §16 decisione 6; versione
 * attesa, §13), proiezione editor, esiti di invio da bozza (§15) e
 * classificazione degli errori del server.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  deleteCommunication,
  duplicateCommunication,
  fetchCommunicationComposeContext,
  fetchCommunicationEditor,
  mapEditor,
  previewCommunicationSend,
  returnCommunicationToDraft,
  saveCommunicationDraft,
  scheduleCommunication,
  sendCommunicationNow,
} from "./communications-service";

const { rpcMock } = vi.hoisted(() => ({ rpcMock: vi.fn() }));

vi.mock("../../lib/supabase", () => ({
  supabase: { rpc: rpcMock, storage: { from: vi.fn() } },
}));

const PROJECTION = {
  attachments: [
    { asset_id: "a1", file_name: "Programma allenamento.pdf", is_available: true, mime_type: "application/pdf", size_bytes: "245760" },
    { asset_id: "a2", file_name: "vecchio.pdf", is_available: false, mime_type: "application/pdf", size_bytes: 10 },
  ],
  audience: {
    mode: "selected",
    person_ids: ["p1"],
    persons: [{ avatar_url: null, full_name: "Andrea Neri", profile_id: "p1" }],
    team_ids: ["prima"],
    teams: [{ team_id: "prima", team_name: "Prima squadra" }],
  },
  body: "Ci incontriamo il 25 settembre alle 09:00.",
  club_id: "club-1",
  communication_id: "d1",
  failure: null,
  scheduled_at: null,
  scheduled_timezone: null,
  shareable: false,
  status: "draft",
  title: "Riunione staff tecnico",
  updated_at: "2026-09-22T13:42:00Z",
  version: 3,
};

beforeEach(() => {
  rpcMock.mockReset();
});

describe("proiezione editor", () => {
  it("mappa titolo, audience con i nomi per i chip, allegati con disponibilità reale, versione", () => {
    const editor = mapEditor(PROJECTION);

    expect(editor).toMatchObject({
      audience: {
        mode: "selected",
        personIds: ["p1"],
        persons: [{ fullName: "Andrea Neri", profileId: "p1" }],
        teamIds: ["prima"],
        teams: [{ teamId: "prima", teamName: "Prima squadra" }],
      },
      communicationId: "d1",
      failure: null,
      scheduledAt: null,
      status: "draft",
      version: 3,
    });
    expect(editor.attachments).toEqual([
      { assetId: "a1", fileName: "Programma allenamento.pdf", isAvailable: true, mimeType: "application/pdf", sizeBytes: 245760, storagePath: "" },
      { assetId: "a2", fileName: "vecchio.pdf", isAvailable: false, mimeType: "application/pdf", sizeBytes: 10, storagePath: "" },
    ]);
  });

  it("mode null = nessuna audience scelta; failure con codice e istante", () => {
    const editor = mapEditor({
      ...PROJECTION,
      audience: { mode: null, person_ids: [], persons: [], team_ids: [], teams: [] },
      failure: { code: "audience_empty", failed_at: "2026-09-23T07:00:05Z" },
      scheduled_at: "2026-09-23T07:00:00Z",
      scheduled_timezone: "Europe/Rome",
      status: "scheduled",
    });

    expect(editor.audience.mode).toBeNull();
    expect(editor.failure).toEqual({ code: "audience_empty", failedAt: "2026-09-23T07:00:05Z" });
    expect(editor).toMatchObject({ scheduledAt: "2026-09-23T07:00:00Z", scheduledTimezone: "Europe/Rome", status: "scheduled" });
  });

  it("una risposta senza id non è una bozza inventata", () => {
    expect(() => mapEditor({ status: "draft" })).toThrow();
    expect(() => mapEditor(null)).toThrow();
  });
});

describe("bozza (§11-§13)", () => {
  it("creazione: id e versione null, chiave di creazione, audience nella forma del contratto", async () => {
    rpcMock.mockResolvedValue({ data: PROJECTION, error: null });

    await saveCommunicationDraft({
      attachmentIds: ["a1"],
      audience: { mode: "selected", personIds: ["p1"], teamIds: ["prima"] },
      body: "Corpo",
      clubId: "club-1",
      communicationId: null,
      expectedVersion: null,
      operationKey: "create-key",
      shareable: false,
      title: "Titolo",
    });

    expect(rpcMock).toHaveBeenCalledWith("save_communication_draft", {
      p_attachment_ids: ["a1"],
      p_audience: { mode: "selected", person_ids: ["p1"], team_ids: ["prima"] },
      p_body: "Corpo",
      p_club_id: "club-1",
      p_communication_id: null,
      p_expected_version: null,
      p_operation_key: "create-key",
      p_shareable: false,
      p_title: "Titolo",
    });
  });

  it("update: porta la versione che il client conosce (CAS); Tutta la Società non porta id granulari", async () => {
    rpcMock.mockResolvedValue({ data: { ...PROJECTION, version: 4 }, error: null });

    const saved = await saveCommunicationDraft({
      attachmentIds: [],
      audience: { mode: "society", personIds: ["x"], teamIds: ["y"] },
      body: "",
      clubId: "club-1",
      communicationId: "d1",
      expectedVersion: 3,
      operationKey: "upd",
      shareable: true,
      title: "",
    });

    expect(saved.version).toBe(4);
    expect(rpcMock.mock.calls[0][1]).toMatchObject({
      p_audience: { mode: "society", person_ids: [], team_ids: [] },
      p_communication_id: "d1",
      p_expected_version: 3,
    });
  });

  it("conflitto di versione e stato non compatibile sono errori tipizzati, non rete", async () => {
    rpcMock.mockResolvedValueOnce({ data: null, error: { message: "COMMUNICATION_VERSION_CONFLICT" } });
    await expect(
      saveCommunicationDraft({
        attachmentIds: [], audience: { mode: null, personIds: [], teamIds: [] }, body: "", clubId: "club-1",
        communicationId: "d1", expectedVersion: 1, operationKey: "k", shareable: false, title: "",
      }),
    ).rejects.toMatchObject({ code: "VERSION_CONFLICT" });

    rpcMock.mockResolvedValueOnce({ data: null, error: { message: "COMMUNICATION_INVALID_STATE:sent" } });
    await expect(fetchCommunicationEditor({ clubId: "club-1", communicationId: "d1" })).rejects.toMatchObject({
      code: "INVALID_STATE",
      detail: "sent",
    });
  });

  it("ripresa: la bozza si legge dal server con Società e id", async () => {
    rpcMock.mockResolvedValue({ data: PROJECTION, error: null });

    await fetchCommunicationEditor({ clubId: "club-1", communicationId: "d1" });

    expect(rpcMock).toHaveBeenCalledWith("fetch_communication_editor", { p_club_id: "club-1", p_communication_id: "d1" });
  });

  it("elimina bozza: con la versione; l'esito è «eliminata»", async () => {
    rpcMock.mockResolvedValue({ data: { status: "deleted" }, error: null });

    await expect(deleteCommunication({ clubId: "club-1", communicationId: "d1", expectedVersion: 3 })).resolves.toEqual({ status: "deleted" });
    expect(rpcMock).toHaveBeenCalledWith("delete_communication", {
      p_club_id: "club-1",
      p_communication_id: "d1",
      p_expected_version: 3,
    });
  });
});

describe("programmazione (§16, §17)", () => {
  it("manda data e ora CIVILI più il fuso del server: nessun istante, nessun fuso del telefono", async () => {
    rpcMock.mockResolvedValue({
      data: { ...PROJECTION, ambiguous: true, recipient_count: 8, scheduled_at: "2026-09-23T07:00:00Z", scheduled_timezone: "Europe/Rome", status: "scheduled", version: 4 },
      error: null,
    });

    const result = await scheduleCommunication({
      clubId: "club-1",
      communicationId: "d1",
      expectedVersion: 3,
      localDate: "2026-09-23",
      localTime: "09:00",
      operationKey: "sched-key",
      timezone: "Europe/Rome",
    });

    expect(rpcMock).toHaveBeenCalledWith("schedule_communication", {
      p_club_id: "club-1",
      p_communication_id: "d1",
      p_expected_version: 3,
      p_local_date: "2026-09-23",
      p_local_time: "09:00",
      p_operation_key: "sched-key",
      p_timezone: "Europe/Rome",
    });
    expect(Object.keys(rpcMock.mock.calls[0][1])).not.toContain("p_scheduled_at");
    expect(result).toMatchObject({ ambiguous: true, recipientCount: 8, scheduledAt: "2026-09-23T07:00:00Z", status: "scheduled" });
  });

  it("orario non valido: motivo del server nel dettaglio dell'errore, per l'errore inline", async () => {
    for (const reason of ["in_past", "too_soon", "too_far", "nonexistent", "format", "timezone"]) {
      rpcMock.mockResolvedValueOnce({ data: null, error: { message: `COMMUNICATION_SCHEDULE_INVALID:${reason}` } });
      await expect(
        scheduleCommunication({
          clubId: "club-1", communicationId: "d1", expectedVersion: 3, localDate: "2026-09-21", localTime: "09:00",
          operationKey: "k", timezone: "Europe/Rome",
        }),
      ).rejects.toMatchObject({ code: "SCHEDULE_INVALID", detail: reason });
    }
  });

  it("torna a bozza: stessa Communication, con la versione attesa", async () => {
    rpcMock.mockResolvedValue({ data: PROJECTION, error: null });

    const editor = await returnCommunicationToDraft({ clubId: "club-1", communicationId: "d1", expectedVersion: 4 });

    expect(editor.status).toBe("draft");
    expect(rpcMock).toHaveBeenCalledWith("return_communication_to_draft", {
      p_club_id: "club-1",
      p_communication_id: "d1",
      p_expected_version: 4,
    });
  });
});

describe("invio da bozza o programmata (§15, §21)", () => {
  it("anteprima della definizione SALVATA: solo club e id, nessun intento del client", async () => {
    rpcMock.mockResolvedValue({
      data: { extra_count: 2, label: "Prima squadra + 2 persone", recipient_count: 26, team_count: 1, token: "tok", unavailable_person_ids: [], unavailable_team_ids: [], version: 3 },
      error: null,
    });

    const preview = await previewCommunicationSend({ clubId: "club-1", communicationId: "d1" });

    expect(rpcMock).toHaveBeenCalledWith("preview_communication_send", { p_club_id: "club-1", p_communication_id: "d1" });
    expect(preview).toMatchObject({ label: "Prima squadra + 2 persone", recipientCount: 26, token: "tok" });
  });

  it("Invia ora: token, versione e chiave; esito inviato con replay", async () => {
    rpcMock.mockResolvedValue({ data: { communication_id: "d1", recipient_count: 8, replayed: true, status: "sent" }, error: null });

    const result = await sendCommunicationNow({
      audienceToken: "tok",
      clubId: "club-1",
      communicationId: "d1",
      expectedVersion: 3,
      operationKey: "send-key",
      source: "dashboard",
    });

    expect(result).toEqual({ communicationId: "d1", recipientCount: 8, replayed: true, status: "sent" });
    expect(rpcMock).toHaveBeenCalledWith("send_communication_now", {
      p_audience_token: "tok",
      p_club_id: "club-1",
      p_communication_id: "d1",
      p_expected_version: 3,
      p_operation_key: "send-key",
      p_source: "dashboard",
    });
  });

  it("AUDIENCE_CHANGED: nessuna scrittura, la nuova anteprima da riconfermare", async () => {
    rpcMock.mockResolvedValue({
      data: { preview: { extra_count: 0, label: "Staff tecnico", recipient_count: 8, team_count: 0, token: "tok2", unavailable_person_ids: ["p3"], unavailable_team_ids: [] }, status: "audience_changed" },
      error: null,
    });

    const result = await sendCommunicationNow({
      audienceToken: "tok", clubId: "club-1", communicationId: "d1", expectedVersion: 3, operationKey: "k", source: "messages",
    });

    expect(result).toMatchObject({ preview: { recipientCount: 8, token: "tok2", unavailablePersonIds: ["p3"] }, status: "audience_changed" });
  });

  it("una risposta incompleta non è un invio riuscito", async () => {
    rpcMock.mockResolvedValue({ data: { status: "sent" }, error: null });

    await expect(
      sendCommunicationNow({ audienceToken: "t", clubId: "c", communicationId: "d", expectedVersion: 1, operationKey: "k", source: "dashboard" }),
    ).rejects.toMatchObject({ code: "UNKNOWN" });
  });
});

describe("duplica (§25) e contesto (§2, §16)", () => {
  it("nuova bozza dalla chiave dell'intento: stessa chiave = stessa bozza", async () => {
    rpcMock.mockResolvedValue({ data: { ...PROJECTION, communication_id: "d2", version: 1 }, error: null });

    const editor = await duplicateCommunication({ clubId: "club-1", operationKey: "dup:1", sourceId: "s1" });

    expect(editor).toMatchObject({ communicationId: "d2", status: "draft", version: 1 });
    expect(rpcMock).toHaveBeenCalledWith("duplicate_communication", {
      p_club_id: "club-1",
      p_operation_key: "dup:1",
      p_source_id: "s1",
    });
  });

  it("contesto: can_draft, fuso e policy dal server; senza can_draft il composer resta quello della 37", async () => {
    rpcMock.mockResolvedValueOnce({
      data: {
        can_draft: true,
        can_whole_society: true,
        limits: {},
        schedule_policy: { max_horizon_days: 365, min_lead_minutes: 5 },
        society: { id: "club-1", is_verified: true, logo_url: null, name: "AC Como" },
        teams: [],
        timezone: "Europe/Rome",
      },
      error: null,
    });
    await expect(fetchCommunicationComposeContext("club-1")).resolves.toMatchObject({
      canDraft: true,
      schedulePolicy: { maxHorizonDays: 365, minLeadMinutes: 5 },
      timezone: "Europe/Rome",
    });

    rpcMock.mockResolvedValueOnce({
      data: { can_whole_society: false, limits: {}, society: { id: "club-1", is_verified: true, logo_url: null, name: "AC Como" }, teams: [] },
      error: null,
    });
    const legacy = await fetchCommunicationComposeContext("club-1");

    expect(legacy.canDraft).toBe(false);
    /* Nessun fuso inventato quando il server non lo dà. */
    expect(legacy.timezone).toBe("");
  });
});
