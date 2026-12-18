/**
 * Derivazioni pure del composer Comunicazioni (DAS-REV-37 §9-§21).
 *
 * Qui sta ciò che lo schermo non deve decidere da solo: normalizzazione e
 * limiti del testo (stessi passi di `communication_clean_text` sul server,
 * §10), l'intento dell'audience con la provenienza delle scelte (§14), il
 * confronto della preview confermata con quella corrente (§19), la firma
 * dell'intento per la chiave idempotente (§21) e la lettura degli esiti di
 * invio. Testato in `communication-compose-model.test.ts` senza render.
 */
import { COMPOSE_COPY } from "../communications-copy";
import type { CommunicationAttachmentError, CommunicationsError } from "../communications-service";
import type {
  AudienceIntent,
  AudiencePreview,
  CommunicationLimits,
  UploadedCommunicationAttachment,
} from "../communications-types";

// ── Testo (§10) ─────────────────────────────────────────────────────────────

/* Caratteri di controllo diversi da LF e TAB: invisibili, mai contenuto (§24). */
const CONTROL_CHARS = /[\u0001-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
const EDGE_SPACE = /^[ \t\n]+|[ \t\n]+$/g;

/** Messaggio: newline normalizzate, paragrafi e spazi interni preservati. */
export function cleanBody(value: string): string {
  return value.replace(/\r\n?/g, "\n").replace(CONTROL_CHARS, "").replace(EDGE_SPACE, "");
}

/** Titolo: come il messaggio, ma su una riga (un a capo incollato diventa spazio). */
export function cleanTitle(value: string): string {
  return value.replace(/\r\n?/g, "\n").replace(CONTROL_CHARS, "").replace(/[\n\t]/g, " ").replace(EDGE_SPACE, "");
}

/** Code point, come `char_length` di Postgres: mai byte, mai unità UTF-16. */
export function charCount(value: string): number {
  return Array.from(value).length;
}

export type TextIssue = "required" | "too_long" | null;

export function titleIssue(title: string, limits: CommunicationLimits): TextIssue {
  const clean = cleanTitle(title);

  if (!clean) return "required";

  return charCount(clean) > limits.titleMax ? "too_long" : null;
}

export function bodyIssue(body: string, limits: CommunicationLimits): TextIssue {
  const clean = cleanBody(body);

  if (!clean) return "required";

  return charCount(clean) > limits.bodyMax ? "too_long" : null;
}

export function titleMessage(issue: TextIssue): string | null {
  if (issue === "required") return COMPOSE_COPY.titleRequired;
  if (issue === "too_long") return COMPOSE_COPY.titleTooLong;

  return null;
}

export function bodyMessage(issue: TextIssue): string | null {
  if (issue === "required") return COMPOSE_COPY.bodyRequired;
  if (issue === "too_long") return COMPOSE_COPY.bodyTooLong;

  return null;
}

/** Contatore discreto (§10): col focus o vicino al limite, non sempre. */
export function showCounter(value: string, max: number, focused: boolean): boolean {
  return focused || charCount(cleanBody(value)) >= Math.floor(max * 0.8);
}

// ── Allegati (§11) ──────────────────────────────────────────────────────────

export type ComposeAttachment = {
  /** ID dell'asset: nasce prima dell'upload, resta lo stesso nei retry. */
  assetId: string;
  error: string | null;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  status: "error" | "ready" | "uploading";
  uploaded: UploadedCommunicationAttachment | null;
  uri: string;
};

/** Stesso file scelto due volte per errore: una riga sola (§11). */
export function isDuplicatePick(
  list: readonly ComposeAttachment[],
  pick: { fileName: string; sizeBytes: number | null; uri: string },
): boolean {
  return list.some(
    (item) =>
      item.status !== "error" &&
      (item.uri === pick.uri || (item.fileName === pick.fileName && pick.sizeBytes !== null && item.sizeBytes === pick.sizeBytes)),
  );
}

export type AttachmentsGate = "ready" | "uploading" | "failed";

/** §11: l'invio aspetta ogni file scelto; nessuno viene saltato in silenzio. */
export function attachmentsGate(list: readonly ComposeAttachment[]): AttachmentsGate {
  if (list.some((item) => item.status === "error")) return "failed";
  if (list.some((item) => item.status === "uploading")) return "uploading";

  return "ready";
}

export function readyAttachmentIds(list: readonly ComposeAttachment[]): string[] {
  return list.flatMap((item) => (item.status === "ready" && item.uploaded ? [item.uploaded.assetId] : []));
}

export function attachmentErrorMessage(
  code: CommunicationAttachmentError["code"],
  limits: CommunicationLimits,
): string {
  switch (code) {
    case "format":
      return COMPOSE_COPY.attachmentFormat;
    case "too_large":
      return COMPOSE_COPY.attachmentTooLarge(Math.round(limits.attachmentMaxBytes / (1024 * 1024)));
    case "picker_failed":
      return COMPOSE_COPY.attachmentPicker;
    default:
      return COMPOSE_COPY.attachmentFailed;
  }
}

// ── Audience (§14) ──────────────────────────────────────────────────────────

export const EMPTY_INTENT: AudienceIntent = { mode: "selected", personIds: [], teamIds: [] };

const toggle = (list: readonly string[], id: string): string[] =>
  list.includes(id) ? list.filter((entry) => entry !== id) : [...list, id];

/**
 * Squadre e persone sono intenti separati (§14): togliere una squadra non
 * tocca le scelte individuali, e una persona solo derivata non diventa mai
 * una scelta esplicita da sola.
 */
export function toggleTeam(intent: AudienceIntent, teamId: string): AudienceIntent {
  return { ...intent, teamIds: toggle(intent.teamIds, teamId) };
}

export function togglePerson(intent: AudienceIntent, profileId: string): AudienceIntent {
  return { ...intent, personIds: toggle(intent.personIds, profileId) };
}

/**
 * «Tutta la Società» è esclusiva (§14). Le scelte granulari restano in
 * memoria per poterle ripristinare se la si disattiva, ma il payload le
 * ignora (`payloadIntent`) e il server le rivalida al ritorno.
 */
export function setWholeSociety(intent: AudienceIntent, on: boolean): AudienceIntent {
  return { ...intent, mode: on ? "society" : "selected" };
}

/** Ciò che parte davvero: in modalità Società nessun criterio granulare. */
export function payloadIntent(intent: AudienceIntent): AudienceIntent {
  if (intent.mode === "society") {
    return { mode: "society", personIds: [], teamIds: [] };
  }

  return {
    mode: "selected",
    personIds: [...new Set(intent.personIds)].sort(),
    teamIds: [...new Set(intent.teamIds)].sort(),
  };
}

export function hasAnySelection(intent: AudienceIntent): boolean {
  return intent.mode === "society" || intent.teamIds.length > 0 || intent.personIds.length > 0;
}

/** Il server ha scartato elementi non più validi: via dalla selezione (§19). */
export function withoutUnavailable(intent: AudienceIntent, preview: AudiencePreview): AudienceIntent {
  if (preview.unavailableTeamIds.length === 0 && preview.unavailablePersonIds.length === 0) {
    return intent;
  }

  return {
    ...intent,
    personIds: intent.personIds.filter((id) => !preview.unavailablePersonIds.includes(id)),
    teamIds: intent.teamIds.filter((id) => !preview.unavailableTeamIds.includes(id)),
  };
}

/**
 * Copy di un aggiornamento con elementi scartati: la frase sulle persone
 * «non più disponibili» vale solo per una riduzione (§19).
 */
export function unavailableNotice(preview: AudiencePreview): string | null {
  if (preview.unavailablePersonIds.length > 0) return COMPOSE_COPY.peopleUpdated;
  if (preview.unavailableTeamIds.length > 0) return COMPOSE_COPY.teamsUpdated;

  return null;
}

/** «2 squadre · 2 persone aggiunte» (§14, screen 08): utile solo con più squadre. */
export function stepSummaryLine(preview: AudiencePreview | null): string | null {
  if (!preview || preview.teamCount < 2) return null;

  const teams = `${preview.teamCount} squadre`;

  if (preview.extraCount === 0) return teams;

  return `${teams} · ${preview.extraCount === 1 ? "1 persona aggiunta" : `${preview.extraCount} persone aggiunte`}`;
}

/**
 * La preview confermata non vale più (§17, §19): token diverso — anche a
 * conteggio invariato, QA-045 — o elementi non più disponibili.
 */
export function previewChanged(confirmed: AudiencePreview, fresh: AudiencePreview): boolean {
  return (
    confirmed.token !== fresh.token || fresh.unavailablePersonIds.length > 0 || fresh.unavailableTeamIds.length > 0
  );
}

export function audienceTypeOf(intent: AudienceIntent): "whole_society" | "teams" | "people" | "mixed" {
  if (intent.mode === "society") return "whole_society";
  if (intent.personIds.length === 0) return "teams";
  if (intent.teamIds.length === 0) return "people";

  return "mixed";
}

// ── Uscita e chiave (§9, §21) ───────────────────────────────────────────────

/** §9: chiudere un composer vuoto non chiede nulla. */
export function hasMeaningfulDraft(input: {
  attachments: number;
  body: string;
  intent: AudienceIntent;
  shareable: boolean;
  title: string;
}): boolean {
  return (
    cleanTitle(input.title) !== "" ||
    cleanBody(input.body) !== "" ||
    input.attachments > 0 ||
    input.shareable ||
    hasAnySelection(input.intent)
  );
}

/**
 * Firma canonica dell'intento confermato (§21): contenuto, allegati in
 * ordine, policy, audience normalizzata e token della conferma. Cambia uno
 * qualsiasi → nuova chiave; un retry dello stesso intento → stessa chiave.
 */
export function sendSignature(input: {
  attachmentIds: readonly string[];
  body: string;
  clubId: string;
  intent: AudienceIntent;
  shareable: boolean;
  title: string;
  token: string;
}): string {
  const intent = payloadIntent(input.intent);

  return JSON.stringify([
    input.clubId,
    cleanTitle(input.title),
    cleanBody(input.body),
    [...input.attachmentIds],
    input.shareable,
    intent.mode,
    intent.teamIds,
    intent.personIds,
    input.token,
  ]);
}

// ── Esiti (§19-§23) ─────────────────────────────────────────────────────────

export type SendFailure =
  | { kind: "revoked" }
  | { field: "body" | "title"; kind: "content"; message: string }
  | { kind: "attachment"; message: string }
  | { kind: "audience_empty" }
  | { kind: "audience_invalid" }
  | { kind: "conflict" }
  /** Rete o risposta sconosciuta: l'esito va verificato, mai dichiarato (§21). */
  | { kind: "uncertain" };

export function sendFailureOf(error: CommunicationsError): SendFailure {
  switch (error.code) {
    case "FORBIDDEN":
      return { kind: "revoked" };
    case "INVALID": {
      const field = error.detail?.startsWith("body") ? "body" : "title";
      const issue: TextIssue = error.detail?.endsWith("too_long") ? "too_long" : "required";

      return {
        field,
        kind: "content",
        message: (field === "title" ? titleMessage(issue) : bodyMessage(issue)) ?? COMPOSE_COPY.sendFailed,
      };
    }
    case "ATTACHMENT":
      return { kind: "attachment", message: COMPOSE_COPY.attachmentsFix };
    case "AUDIENCE_EMPTY":
      return { kind: "audience_empty" };
    case "AUDIENCE_INVALID":
      return { kind: "audience_invalid" };
    case "OPERATION_CONFLICT":
      return { kind: "conflict" };
    default:
      return { kind: "uncertain" };
  }
}

/** ID dell'allegato rifiutato al commit, se il server lo ha indicato. */
export function rejectedAttachmentId(error: CommunicationsError): string | null {
  const match = /:([0-9a-f-]{36})$/.exec(error.detail ?? "");

  return match ? match[1] : null;
}
