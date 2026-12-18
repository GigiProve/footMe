/**
 * Derivazioni pure del lifecycle delle Comunicazioni (DAS-REV-39 §8, §11,
 * §12, §13, §18, §22, §25).
 *
 * Qui sta ciò che né lo schermo né il saver devono decidere da soli: quali
 * campi compongono una bozza e come si confrontano (§12), quando una prima
 * bozza è significativa (§11), come una proiezione del server ritorna nel
 * form (§11, §25), come si classifica un errore di comando (§13, §18) e che
 * cosa dice il microstato di salvataggio (§12, §31). Niente React, niente
 * rete: si prova senza montare nulla (`lifecycle-model.test.ts`).
 */
import { LIFECYCLE_COPY } from "../communications-copy";
import type { CommunicationsError } from "../communications-service";
import type {
  AudienceIntent,
  CommunicationEditor,
  DraftAudienceIntent,
  ScheduleFailure,
} from "../communications-types";
import { EMPTY_INTENT, cleanBody, cleanTitle, type ComposeAttachment } from "../compose/communication-compose-model";

// ── Campi della bozza (§11, §12) ────────────────────────────────────────────

/** Ciò che il server persiste di una bozza. Niente altro viaggia nell'autosave (§12). */
export type DraftFields = {
  attachmentIds: string[];
  audience: DraftAudienceIntent;
  body: string;
  shareable: boolean;
  title: string;
};

export function normalizeAudience(audience: DraftAudienceIntent): DraftAudienceIntent {
  if (audience.mode === "society") {
    return { mode: "society", personIds: [], teamIds: [] };
  }

  const personIds = [...new Set(audience.personIds)].sort();
  const teamIds = [...new Set(audience.teamIds)].sort();

  /* Nessuna scelta = nessuna audience (§7): `mode` null, non un «selected» vuoto. */
  return personIds.length === 0 && teamIds.length === 0
    ? { mode: null, personIds: [], teamIds: [] }
    : { mode: "selected", personIds, teamIds };
}

/** L'intento del composer (sempre `selected` o `society`) nella forma salvata. */
export function audienceOfIntent(intent: AudienceIntent): DraftAudienceIntent {
  return normalizeAudience({ mode: intent.mode, personIds: intent.personIds, teamIds: intent.teamIds });
}

export function normalizeFields(fields: DraftFields): DraftFields {
  return {
    /* Ordine dei file significativo («ordinati», contratto): non si ordina. */
    attachmentIds: [...fields.attachmentIds],
    audience: normalizeAudience(fields.audience),
    body: cleanBody(fields.body),
    shareable: fields.shareable,
    title: cleanTitle(fields.title),
  };
}

/** Chiave canonica del contenuto: due campi uguali per il server hanno la stessa chiave. */
export function fieldsKey(fields: DraftFields): string {
  const normalized = normalizeFields(fields);

  return JSON.stringify([
    normalized.title,
    normalized.body,
    normalized.attachmentIds,
    normalized.shareable,
    normalized.audience.mode,
    normalized.audience.teamIds,
    normalized.audience.personIds,
  ]);
}

/** I campi che il server dice di avere salvato. */
export function fieldsOfEditor(editor: CommunicationEditor): DraftFields {
  return normalizeFields({
    attachmentIds: editor.attachments.map((attachment) => attachment.assetId),
    audience: {
      mode: editor.audience.mode,
      personIds: editor.audience.personIds,
      teamIds: editor.audience.teamIds,
    },
    body: editor.body,
    shareable: editor.shareable,
    title: editor.title,
  });
}

/**
 * §11: la prima bozza nasce dopo una modifica significativa — testo realmente
 * inserito, allegato aggiunto, audience scelta, policy cambiata dal default.
 * Focus, tastiera, spazi e una selezione subito annullata non lo sono: dopo la
 * normalizzazione restano campi vuoti.
 */
export function isSignificant(fields: DraftFields): boolean {
  const normalized = normalizeFields(fields);

  return (
    normalized.title !== "" ||
    normalized.body !== "" ||
    normalized.attachmentIds.length > 0 ||
    normalized.shareable ||
    normalized.audience.mode !== null
  );
}

/**
 * Gli allegati che fanno parte della bozza salvata (§11, §12): i file pronti e
 * quelli che il server già referenzia ma ora segnala non disponibili — senza un
 * file locale da riprovare (`uri` vuoto). Questi ultimi non si tolgono in
 * silenzio al primo autosave: restano finché l'utente non li rimuove, ed è
 * quella rimozione a cambiare la bozza. Un upload in corso o fallito (file
 * locale, mai registrato) non è ancora della bozza.
 */
export function draftAttachmentIds(attachments: readonly ComposeAttachment[]): string[] {
  return attachments.flatMap((item) => {
    if (item.status === "ready" && item.uploaded) return [item.uploaded.assetId];
    if (item.status === "error" && item.uri === "") return [item.assetId];

    return [];
  });
}

// ── Proiezione → form (§11, §25) ────────────────────────────────────────────

export type EditorForm = {
  attachments: ComposeAttachment[];
  body: string;
  intent: AudienceIntent;
  shareable: boolean;
  title: string;
};

/**
 * Il form riaperto da una bozza o da una duplicata. Un allegato non più
 * disponibile resta visibile come riga in errore (§11, §25, QA-018): il
 * testo è recuperabile e l'invio resta bloccato finché non lo si rimuove.
 */
export function editorToForm(editor: CommunicationEditor): EditorForm {
  const { audience } = editor;

  return {
    attachments: editor.attachments.map((attachment) => ({
      assetId: attachment.assetId,
      error: attachment.isAvailable ? null : LIFECYCLE_COPY.attachmentGone,
      fileName: attachment.fileName,
      mimeType: attachment.mimeType,
      sizeBytes: attachment.sizeBytes,
      status: attachment.isAvailable ? "ready" : "error",
      uploaded: attachment.isAvailable
        ? {
            assetId: attachment.assetId,
            fileName: attachment.fileName,
            mimeType: attachment.mimeType,
            sizeBytes: attachment.sizeBytes,
            storagePath: attachment.storagePath,
          }
        : null,
      uri: "",
    })),
    body: editor.body,
    intent:
      audience.mode === null
        ? EMPTY_INTENT
        : { mode: audience.mode, personIds: [...audience.personIds], teamIds: [...audience.teamIds] },
    shareable: editor.shareable,
    title: editor.title,
  };
}

/**
 * §11, §14: la definizione salvata contiene squadre o persone che il server
 * ora segnala non più disponibili. Non si tolgono in silenzio: si dice
 * all'utente di rivedere la selezione.
 */
export function intentHasUnavailable(
  intent: AudienceIntent,
  preview: { unavailablePersonIds: readonly string[]; unavailableTeamIds: readonly string[] },
): boolean {
  return (
    intent.teamIds.some((id) => preview.unavailableTeamIds.includes(id)) ||
    intent.personIds.some((id) => preview.unavailablePersonIds.includes(id))
  );
}

// ── Microstato di salvataggio (§12, §31) ────────────────────────────────────

export type SaverStatus = "idle" | "saving" | "saved" | "error" | "offline" | "conflict" | "denied" | "terminal";

export type SaveMicrostate = {
  /** Solo errore e offline offrono «Riprova». */
  retry: boolean;
  text: string;
  tone: "error" | "muted";
};

/**
 * «Salvataggio…» → «Salvata» solo su ACK del server per il contenuto
 * corrente (§12). Conflitto, permesso perso e stato terminale non hanno un
 * microstato: li dicono banner e schermata dedicati.
 */
export function saveMicrostate(status: SaverStatus): SaveMicrostate | null {
  switch (status) {
    case "saving":
      return { retry: false, text: LIFECYCLE_COPY.saving, tone: "muted" };
    case "saved":
      return { retry: false, text: LIFECYCLE_COPY.saved, tone: "muted" };
    case "error":
      return { retry: true, text: LIFECYCLE_COPY.saveError, tone: "error" };
    case "offline":
      return { retry: true, text: LIFECYCLE_COPY.saveOffline, tone: "error" };
    default:
      return null;
  }
}

// ── Esiti dei comandi (§13, §18, §19, §22) ──────────────────────────────────

/**
 * Cosa dice il server dopo un comando di lifecycle (salva, programma, torna a
 * bozza, elimina, invia ora). Mai «fallito» per una risposta persa: `uncertain`
 * va riconciliato prima di riprovare (§21).
 */
export type CommandFailure =
  | { kind: "revoked" }
  | { kind: "unavailable" }
  | { kind: "conflict" }
  | { kind: "sent" }
  | { kind: "deleted" }
  | { kind: "state"; state: string }
  | { kind: "audience_empty" }
  | { kind: "audience_unavailable" }
  | { kind: "audience_invalid" }
  | { kind: "content" }
  | { kind: "attachment" }
  | { kind: "schedule"; reason: string }
  | { kind: "uncertain" };

export function commandFailureOf(error: CommunicationsError): CommandFailure {
  switch (error.code) {
    case "FORBIDDEN":
      return { kind: "revoked" };
    case "UNAVAILABLE":
      return { kind: "unavailable" };
    case "VERSION_CONFLICT":
      return { kind: "conflict" };
    case "INVALID_STATE":
      return error.detail === "sent"
        ? { kind: "sent" }
        : error.detail === "deleted"
          ? { kind: "deleted" }
          : { kind: "state", state: error.detail ?? "" };
    case "AUDIENCE_EMPTY":
      return { kind: "audience_empty" };
    case "AUDIENCE_UNAVAILABLE":
      return { kind: "audience_unavailable" };
    case "AUDIENCE_INVALID":
      return { kind: "audience_invalid" };
    case "INVALID":
      return { kind: "content" };
    case "ATTACHMENT":
      return { kind: "attachment" };
    case "SCHEDULE_INVALID":
      return { kind: "schedule", reason: error.detail ?? "format" };
    default:
      return { kind: "uncertain" };
  }
}

/** Testo per un esito di comando fuori dal composer (dettaglio programmata, sheet). */
export function commandFailureMessage(failure: CommandFailure): string {
  switch (failure.kind) {
    case "revoked":
      return LIFECYCLE_COPY.permissionLost;
    case "unavailable":
    case "deleted":
      return LIFECYCLE_COPY.alreadyDeleted;
    case "sent":
      return LIFECYCLE_COPY.alreadySent;
    case "conflict":
    case "state":
      return LIFECYCLE_COPY.changedElsewhere;
    case "audience_empty":
      return LIFECYCLE_COPY.noRecipients;
    case "audience_unavailable":
      return LIFECYCLE_COPY.audienceUnavailable;
    default:
      return LIFECYCLE_COPY.commandFailed;
  }
}

// ── Fallimento programmato (§22, screen 09) ─────────────────────────────────

/** Il motivo comprensibile, senza permission key, id o stack (§22). Null = solo il testo generale. */
export function failureReason(failure: ScheduleFailure): string | null {
  switch (failure.code) {
    case "forbidden":
      return LIFECYCLE_COPY.failureForbidden;
    case "audience_empty":
      return LIFECYCLE_COPY.failureAudienceEmpty;
    case "audience_unavailable":
      return LIFECYCLE_COPY.failureAudienceUnavailable;
    case "attachment_invalid":
      return LIFECYCLE_COPY.failureAttachment;
    case "content_invalid":
      return LIFECYCLE_COPY.failureContent;
    default:
      return null;
  }
}

/**
 * Dove porta «Modifica» dopo un fallimento (§22): audience vuota o non più
 * valida → direttamente ai destinatari; il resto riapre il composer da capo.
 */
export function failureEditStep(failure: ScheduleFailure | null): 1 | 2 {
  return failure && (failure.code === "audience_empty" || failure.code === "audience_unavailable") ? 2 : 1;
}
