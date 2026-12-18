/**
 * Derivazioni pure del flusso Condividi di una Communication (DAS-REV-38
 * §14–§18, §20, §27). Stanno qui e non nei componenti, così si testano senza
 * renderizzare.
 *
 * Gli esiti per destinazione, il retry e il conteggio sono quelli del framework
 * HOM-09 (`share-batch.ts`): questo modulo li traduce nel copy compatto della
 * tavola (screen 07, 08) e non ne ricalcola le regole.
 */
import type { ComposeStatus, RecipientStatus } from "../../share/share-batch";
import { READ_SHARE_COPY } from "../communications-copy";
import type { CommunicationShareAdminAccess } from "./communication-share-types";

/* ------------------------------------------------------------------ */
/* Pannello amministrativo (DAS-REV-39 §26, screen 14–15)              */
/* ------------------------------------------------------------------ */

/** Le quattro azioni possibili del pannello della Società proprietaria. */
export type AdminShareAction = "copyLink" | "createPost" | "externalShare" | "sendOnProlink";

export type AdminShareSection = {
  actions: AdminShareAction[];
  key: "external" | "prolink";
};

/**
 * §26, tabella: cosa mostra il pannello alla Società proprietaria.
 *
 *  • «Su PROLINK»: «Crea post da questa comunicazione» solo con la capability Post;
 *    «Invia su PROLINK» solo se la Communication è condivisibile;
 *  • «Fuori da PROLINK»: «Copia link» e «Condividi tramite…» solo se condivisibile.
 *
 * Con `shareable=false` e capability Post resta SOLO Crea post: nessuna redistribuzione, link
 * o sezione esterna vuota (QA-095). Una sezione senza azioni non esiste, e con nessuna
 * azione l'elenco è vuoto: il dettaglio non mostra Condividi (§26, «niente sheet vuoto»).
 * Il server rivalida comunque ogni azione; qui si decide solo cosa disegnare.
 */
export function adminShareSections(access: Pick<CommunicationShareAdminAccess, "canCreatePost" | "canShare">): AdminShareSection[] {
  const prolink: AdminShareAction[] = [];
  const external: AdminShareAction[] = [];

  if (access.canCreatePost) {
    prolink.push("createPost");
  }

  if (access.canShare) {
    prolink.push("sendOnProlink");
    external.push("copyLink", "externalShare");
  }

  const sections: AdminShareSection[] = [];

  if (prolink.length > 0) {
    sections.push({ actions: prolink, key: "prolink" });
  }

  if (external.length > 0) {
    sections.push({ actions: external, key: "external" });
  }

  return sections;
}

/** §26: «Condividi» nel dettaglio SENT esiste solo se c'è almeno un'azione autorizzata. */
export function hasAdminShareAction(access: Pick<CommunicationShareAdminAccess, "canCreatePost" | "canShare">): boolean {
  return adminShareSections(access).length > 0;
}

/** §20: breve — Società e titolo più l'URL; mai corpo, allegati o destinatari. */
export function externalShareMessage(societyName: string, title: string, url: string): string {
  return `${societyName} — ${title}\n${url}`;
}

/** §27: il footer dice il numero di conversazioni, o perché «Invia» non è eseguibile (§16). */
export function footerHint(deliveryCount: number): string {
  return deliveryCount > 0 ? READ_SHARE_COPY.conversations(deliveryCount) : READ_SHARE_COPY.noTargets;
}

/** Gli esiti per destinazione, solo dopo un parziale o un retry su sorgente sparita (§18). */
export function outcomeStatuses(status: ComposeStatus): Record<string, RecipientStatus> | null {
  return status.kind === "partial" || status.kind === "unavailable" ? status.statuses : null;
}

export type DeliveryRowView = {
  label: string;
  tone: "final" | "retry" | "sent";
};

/** §18: «Inviato», «Invio non riuscito», o «Non disponibile per i messaggi» se definitivo. */
export function deliveryRowView(status: RecipientStatus): DeliveryRowView {
  if (status === "sent") {
    return { label: READ_SHARE_COPY.sent, tone: "sent" };
  }

  if (status === "final") {
    return { label: READ_SHARE_COPY.deliveryFinal, tone: "final" };
  }

  return { label: READ_SHARE_COPY.deliveryFailed, tone: "retry" };
}

/** Il testo letto dallo screen reader: l'esito è nel testo, non nel solo colore (§28). */
export function deliveryAccessibilityLabel(name: string, status: RecipientStatus): string {
  return `${name}, ${deliveryRowView(status).label}`;
}

/**
 * Screen 08: «2 invii riusciti · 1 da riprovare». Se nulla è ritentabile la
 * seconda parte non promette un retry che non c'è.
 */
export function partialSummaryLine(input: {
  failedCount: number;
  okCount: number;
  retryCount: number;
}): string {
  return input.retryCount > 0
    ? READ_SHARE_COPY.partialSummary(input.okCount, input.retryCount)
    : READ_SHARE_COPY.partialFinal(input.okCount, input.failedCount);
}

/** Helper sopra la CTA: solo se c'è qualcosa da riprovare (§18). */
export function retryHelperLine(retryCount: number): string | null {
  if (retryCount <= 0) {
    return null;
  }

  return retryCount === 1 ? READ_SHARE_COPY.retryHelper : READ_SHARE_COPY.retryHelperMany;
}

export type ShareCta = {
  action: "close" | "retry" | "send";
  label: string;
};

/**
 * La CTA unica della vista (§16, §18): «Invia»; «Riprova invio» nel parziale;
 * «Riprova» se nessuna è riuscita e qualcosa è ritentabile (§18, «Invio non
 * riuscito · Riprova»); «Chiudi» quando ritentare non cambierebbe nulla.
 */
export function shareCta(status: ComposeStatus): ShareCta {
  switch (status.kind) {
    case "failed":
      return status.canRetry
        ? { action: "retry", label: READ_SHARE_COPY.retry }
        : { action: "close", label: READ_SHARE_COPY.close };
    case "partial":
      return status.retryCount > 0
        ? { action: "retry", label: READ_SHARE_COPY.retrySend }
        : { action: "close", label: READ_SHARE_COPY.close };
    case "unavailable":
      return { action: "close", label: READ_SHARE_COPY.close };
    default:
      return { action: "send", label: READ_SHARE_COPY.send };
  }
}

/** La riga di stato sopra il footer, quando la vista resta in selezione (§18, §27). */
export function statusLine(status: ComposeStatus): string | null {
  if (status.kind === "failed") {
    return READ_SHARE_COPY.sendFailed;
  }

  if (status.kind === "unavailable") {
    return READ_SHARE_COPY.sourceUnavailable;
  }

  return null;
}
