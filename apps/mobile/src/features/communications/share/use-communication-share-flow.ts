/**
 * Stato e azioni del flusso Condividi di una Communication (DAS-REV-38
 * §14–§18, §20, §24, §27; HOM-09 §125–§143).
 *
 * Estende il framework di Condivisione senza riscriverlo: batch, `delivery_key`,
 * dedup persona/Società, esiti e retry sono quelli di `share-batch.ts`, e
 * l'invio è `sendContentShare` con `contentType: "communication"`. Cambia solo
 * la presentazione compatta (§16): pannello a tre righe (§14) e UNA vista per
 * destinazioni, preview e testo facoltativo (nessun «Avanti»).
 *
 * Passi: `panel` (BottomSheet) → `picker` (Modal a schermo intero). Il passaggio
 * passa da `transit` e si completa a Modal chiuso, come l'handoff HOM-09.
 *
 * Invarianti:
 *  • il `batchId` nasce all'apertura e resta per tutto il flusso: doppio tap,
 *    retry e rete incerta riusano le STESSE chiavi (§18, QA-063/064/067);
 *  • «Riprova invio» rimanda solo le delivery fallite e ritentabili (§18);
 *  • tutte riuscite → il flusso si chiude e il toast sta sull'origine, senza
 *    aprire la chat (§16, §18);
 *  • Copia link e Condividi tramite… chiedono il token al server a ogni uso
 *    (rivalida la disponibilità, §14, §24) e non aspettano le conversazioni;
 *  • nessun `record_content_share_event`: per le Communication non esistono
 *    metriche di condivisione (§29). Gli analytics sono solo fatti tecnici.
 *
 * DAS-REV-39 §26: lo stesso flusso serve la Società proprietaria (`target.admin`). Invia su
 * PROLINK, Copia link e Condividi tramite… sono gli STESSI percorsi (il server li consente
 * ora anche all'amministratore, se shareable); in più `createPost` apre il composer Post.
 */
import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, InteractionManager, Platform } from "react-native";
import { useRouter } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";

import { useToast } from "../../../ui";
import { useSession } from "../../auth/use-session";
import { MESSAGING_QK } from "../../messaging/messaging-keys";
import { communicationComposerHref } from "../../post-composer/composer-routes";
import {
  composeStatusOf,
  deliveredConversationIds,
  deliveryCount,
  evaluateBatch,
  isMalformedInputError,
  mergeOutcomes,
  newShareId,
  planDestinations,
  recipientsToRetry,
  transientFailureOutcomes,
  unroutableOutcomes,
  withAliasedOutcomes,
  type ComposeStatus,
} from "../../share/share-batch";
import { buildCommunicationUrl, copyContentLink, openExternalShare } from "../../share/share-links";
import { toggleRecipient } from "../../share/share-presentation";
import { sendContentShare } from "../../share/share-service";
import type { ShareDeliveryOutcome, ShareRecipient } from "../../share/share-types";
import { trackCommunicationShare } from "../communications-analytics";
import { READ_SHARE_COPY } from "../communications-copy";
import { fetchCommunicationPublicToken, isAccessDeniedError } from "../communications-service";
import { externalShareMessage } from "./communication-share-presentation";
import type { CommunicationShareNotice, CommunicationShareTarget } from "./communication-share-types";

export type CommunicationShareStep = "panel" | "picker" | "transit" | "closed";

type LinkResolution = { ok: true; url: string } | { ok: false; reason: "error" | "unavailable" };

export function useCommunicationShareFlow(input: {
  onClosed: () => void;
  target: CommunicationShareTarget;
}) {
  const { onClosed, target } = input;
  const { profile } = useSession();
  const profileId = profile?.id ?? "";
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  const router = useRouter();

  const [batchId] = useState(newShareId);
  // §24, QA-070: un flusso nasce per un actor; se la sessione cambia non gli si attribuisce nulla.
  const [openedFor] = useState(profileId);
  const [rawStep, setStep] = useState<CommunicationShareStep>("panel");
  // §24, QA-070: un cambio di account chiude il flusso; derivato, non un effetto che rimette stato.
  const step: CommunicationShareStep = profileId !== openedFor ? "closed" : rawStep;
  const [selected, setSelected] = useState<ShareRecipient[]>([]);
  const [text, setText] = useState("");
  const [outcomes, setOutcomes] = useState<ReadonlyMap<string, ShareDeliveryOutcome>>(() => new Map());
  const [status, setStatus] = useState<ComposeStatus>({ kind: "idle" });
  // Un esito ambiguo (rete, timeout) può aver consegnato il testo: da lì non cambia più.
  const [ambiguousAttempt, setAmbiguousAttempt] = useState(false);
  const [notice, setNotice] = useState<CommunicationShareNotice | null>(null);
  const [linkBusy, setLinkBusy] = useState(false);
  const pending = useRef<(() => void) | null>(null);
  const inFlight = useRef(false);
  const linkInFlight = useRef(false);

  const hasDelivered = Array.from(outcomes.values()).some((outcome) => outcome.ok);

  useEffect(() => {
    trackCommunicationShare({ name: "communication_share_panel_opened" });
  }, []);

  useEffect(() => {
    if (step === "closed") {
      onClosed();
    }
  }, [onClosed, step]);

  const flushPending = () => {
    const next = pending.current;
    pending.current = null;
    next?.();
  };

  /** Chiude il Modal corrente e, a chiusura avvenuta, esegue `next` (handoff HOM-09). */
  const afterModalClosed = (next: () => void) => {
    pending.current = next;
    setStep("transit");

    if (Platform.OS !== "ios") {
      void InteractionManager.runAfterInteractions(flushPending);
    }
  };

  const closeAll = () => setStep("closed");

  const announce = (message: string) => {
    void AccessibilityInfo.announceForAccessibility(message);
  };

  // ── Pannello ────────────────────────────────────────────────

  const openPicker = () => {
    setNotice(null);
    afterModalClosed(() => setStep("picker"));
  };

  /**
   * §20, §24: il token lo dà il server e dice anche se la Communication è
   * ancora condivisibile. `null` = non più disponibile; un guasto è un'altra cosa.
   */
  const resolveLink = async (): Promise<LinkResolution> => {
    try {
      const token = await fetchCommunicationPublicToken(target.communicationId);

      if (!token) {
        return { ok: false, reason: "unavailable" };
      }

      const url = buildCommunicationUrl(token);

      return url ? { ok: true, url } : { ok: false, reason: "error" };
    } catch (error) {
      return { ok: false, reason: isAccessDeniedError(error) ? "unavailable" : "error" };
    }
  };

  const unavailableNotice = (): CommunicationShareNotice => ({
    message: READ_SHARE_COPY.sourceUnavailable,
    retry: null,
  });

  const copyLink = async () => {
    if (linkInFlight.current) {
      return;
    }

    linkInFlight.current = true;
    setLinkBusy(true);
    setNotice(null);

    try {
      const link = await resolveLink();

      if (!link.ok) {
        setNotice(
          link.reason === "unavailable"
            ? unavailableNotice()
            : { message: READ_SHARE_COPY.linkError, retry: "copy" },
        );
        return;
      }

      // §20: «Link copiato» solo dopo una scrittura riuscita negli appunti.
      const copied = await copyContentLink(link.url);

      if (!copied) {
        setNotice({ message: READ_SHARE_COPY.linkError, retry: "copy" });
        return;
      }

      trackCommunicationShare({ name: "communication_link_copied" });
      closeAll();
      showToast({ icon: "link-outline", message: READ_SHARE_COPY.linkCopied });
      announce(READ_SHARE_COPY.linkCopied);
    } finally {
      linkInFlight.current = false;
      setLinkBusy(false);
    }
  };

  const externalShare = async () => {
    if (linkInFlight.current) {
      return;
    }

    linkInFlight.current = true;
    setLinkBusy(true);
    setNotice(null);

    try {
      const link = await resolveLink();

      if (!link.ok) {
        setNotice(
          link.reason === "unavailable"
            ? unavailableNotice()
            : { message: READ_SHARE_COPY.externalError, retry: "external" },
        );
        return;
      }

      // §20: si registra l'apertura della sheet, mai una consegna (§29).
      trackCommunicationShare({ name: "communication_native_sheet_opened" });

      afterModalClosed(() => {
        void openExternalShare({
          message: externalShareMessage(target.society.name, target.title, link.url),
          title: target.society.name,
        })
          .then((outcome) => {
            if (outcome === "unavailable") {
              showToast({ message: READ_SHARE_COPY.externalError });
            }
          })
          .finally(closeAll);
      });
    } finally {
      linkInFlight.current = false;
      setLinkBusy(false);
    }
  };

  /**
   * DAS-REV-39 §27: «Crea post da questa comunicazione». Chiude il pannello e, a Modal chiuso,
   * apre il composer Post sull'id della Communication: nessun testo nell'URL, nessuna
   * pubblicazione — il prefill lo carica il composer dal server, che rivalida accesso e
   * capability Post. Non è una condivisione: nessun invio, nessun analytics di share.
   */
  const createPost = () => {
    const admin = target.admin;

    if (!admin?.canCreatePost) {
      return;
    }

    setNotice(null);
    afterModalClosed(() => {
      closeAll();
      router.push(
        communicationComposerHref({ clubId: admin.clubId, communicationId: target.communicationId }) as never,
      );
    });
  };

  const retryNotice = () => {
    if (notice?.retry === "copy") {
      void copyLink();
    } else if (notice?.retry === "external") {
      void externalShare();
    }
  };

  // ── Vista «Invia su PROLINK» ─────────────────────────────────

  const toggle = (recipient: ShareRecipient) => {
    const next = toggleRecipient(selected, recipient);

    if (next.length === selected.length && next.every((item, index) => item === selected[index])) {
      return;
    }

    trackCommunicationShare({
      name: "communication_share_target_selected",
      selected: next.some((item) => item.key === recipient.key),
    });

    // §18: cambiare le destinazioni dopo un fallimento è un nuovo intento esplicito.
    if (status.kind === "failed") {
      setStatus({ kind: "idle" });
    }

    setSelected(next);
  };

  const runSend = async (toSend: ShareRecipient[], isRetry: boolean) => {
    // §16, QA-063: un solo invio alla volta, anche se il tap arriva due volte.
    if (inFlight.current || toSend.length === 0) {
      return;
    }

    inFlight.current = true;
    setStatus({ kind: "sending" });

    const { aliases, destinations } = planDestinations(toSend, batchId);
    const okBefore = evaluateBatch(selected, batchId, outcomes).okCount;

    trackCommunicationShare({
      deliveryCount: deliveryCount(toSend, batchId),
      name: "communication_share_attempt",
      retry: isRetry,
    });

    let merged = mergeOutcomes(outcomes, unroutableOutcomes(toSend, batchId));

    try {
      const result =
        destinations.length > 0
          ? await sendContentShare({
              batchId,
              contentId: target.communicationId,
              contentType: "communication",
              destinations,
              text,
            })
          : null;

      // §24: sorgente sparita prima dell'invio. I successi già avvenuti restano.
      if (result?.status === "content_unavailable") {
        setStatus({
          kind: "unavailable",
          statuses: okBefore > 0 ? evaluateBatch(selected, batchId, outcomes).statuses : null,
        });
        return;
      }

      if (result) {
        // `failed` senza esiti è un rifiuto del batch intero: niente «Riprova» inutile.
        const outcomesOrFinal =
          result.status === "failed" && result.outcomes.length === 0
            ? transientFailureOutcomes(destinations, false)
            : result.outcomes;

        merged = mergeOutcomes(merged, withAliasedOutcomes(outcomesOrFinal, aliases));

        const delivered = deliveredConversationIds(result);

        if (delivered.length > 0) {
          void queryClient.invalidateQueries({ queryKey: MESSAGING_QK.inbox(profileId) });
          for (const conversationId of delivered) {
            void queryClient.invalidateQueries({
              queryKey: MESSAGING_QK.conversationMessages(conversationId),
            });
          }
        }
      }
    } catch (error) {
      // Rete o timeout = esito incerto, ritentabile con le stesse chiavi (§18).
      // Input malformato (22023) no: ritentarlo non cambia nulla.
      const malformed = isMalformedInputError(error);

      if (!malformed) {
        setAmbiguousAttempt(true);
      }

      merged = mergeOutcomes(
        merged,
        withAliasedOutcomes(transientFailureOutcomes(destinations, !malformed), aliases),
      );
    } finally {
      inFlight.current = false;
    }

    setOutcomes(merged);
    const evaluation = evaluateBatch(selected, batchId, merged);

    if (evaluation.kind === "success") {
      trackCommunicationShare({
        name: "communication_share_accepted",
        okCount: evaluation.okCount,
        total: evaluation.total,
      });
      const message = READ_SHARE_COPY.sentTo(evaluation.total);
      closeAll();
      showToast({ icon: "checkmark-circle", iconTone: "success", message });
      announce(message);
      return;
    }

    if (evaluation.kind === "partial" && (!isRetry || evaluation.okCount > okBefore)) {
      trackCommunicationShare({
        failedCount: evaluation.failedCount,
        name: "communication_share_partial",
        okCount: evaluation.okCount,
      });
    } else if (evaluation.kind === "failed" && !isRetry) {
      trackCommunicationShare({ name: "communication_share_failed", total: evaluation.total });
    }

    setStatus(composeStatusOf(evaluation));
  };

  const send = () => void runSend(selected, false);

  const retry = () =>
    void runSend(recipientsToRetry(selected, evaluateBatch(selected, batchId, outcomes)), true);

  /** Indietro dalla vista; durante l'invio non si cambia passo (§16). */
  const back = () => {
    if (status.kind === "sending" || step !== "picker") {
      return;
    }

    // Dopo una consegna i destinatari raggiunti hanno già ricevuto questa
    // selezione e questo testo: si esce, non si ricomincia (§18).
    if (hasDelivered) {
      closeAll();
      return;
    }

    setSelected([]);
    setStatus({ kind: "idle" });
    afterModalClosed(() => setStep("panel"));
  };

  return {
    back,
    closeAll,
    copyLink: () => void copyLink(),
    createPost,
    deliveryCount: deliveryCount(selected, batchId),
    externalShare: () => void externalShare(),
    flushPending,
    hasDelivered,
    linkBusy,
    notice,
    openPicker,
    profileId,
    retry,
    retryNotice,
    selected,
    send,
    setText,
    status,
    step,
    text,
    textLocked: hasDelivered || ambiguousAttempt,
    toggle,
  };
}
