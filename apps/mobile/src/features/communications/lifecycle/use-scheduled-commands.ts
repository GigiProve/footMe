/**
 * Comandi sulla programmata (DAS-REV-39 §15, §16, §18, §19, §21): Invia ora,
 * Riprogramma, Torna a bozza, Elimina.
 *
 * Ogni comando porta la VERSIONE che il dettaglio mostra (CAS, §19): se un
 * altro amministratore o il worker hanno già agito, il server risponde con lo
 * stato reale e qui si mostra quello — «già inviata» apre il dettaglio inviato
 * (che si rilegge), «eliminata» non si finge eliminata da noi (§18) — mai un
 * successo inventato. Una risposta persa non è un fallimento (§21): Invia ora
 * recupera l'esito con la STESSA chiave prima di proporre un nuovo invio;
 * Riprogramma riusa la stessa chiave per gli stessi valori, quindi un retry è
 * lo stesso intento e non crea un secondo job (QA-068).
 *
 * Invia ora passa da `preview_communication_send`: il token è legato a questa
 * Communication e versione, e se il set cambia (anche a conteggio invariato)
 * il server risponde `audience_changed` senza scrivere e si chiede una nuova
 * conferma — come in 37 (§15, QA-036, QA-037).
 */
import { useState } from "react";
import { useRouter } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { useToast } from "../../../ui";
import { useSession } from "../../auth/use-session";
import { newInviteSessionNonce, operationKeyOf } from "../../dashboard/invites/operation-key";
import { MESSAGING_QK } from "../../messaging/messaging-keys";
import {
  trackCommunicationPresendDeleted,
  trackCommunicationReturnedToDraft,
  trackCommunicationScheduleFailed,
  trackCommunicationScheduleOpened,
  trackCommunicationScheduled,
  trackCommunicationSendNow,
} from "../communications-analytics";
import { COMMUNICATIONS_COPY, COMPOSE_COPY, LIFECYCLE_COPY } from "../communications-copy";
import { COMMUNICATIONS_QK } from "../communications-keys";
import { COMMUNICATIONS_HREFS } from "../communications-routes";
import {
  deleteCommunication,
  fetchCommunicationComposeContext,
  fetchCommunicationSendResult,
  previewCommunicationSend,
  returnCommunicationToDraft,
  scheduleCommunication,
  sendCommunicationNow,
  toCommunicationsError,
} from "../communications-service";
import type {
  AudiencePreview,
  CommunicationComposeOrigin,
  SchedulePolicy,
  ScheduledSocietyCommunicationDetail,
} from "../communications-types";
import { scheduleIssueMessage, scheduleValueFrom, type CivilDateTime } from "./lifecycle-dates";
import { commandFailureMessage, commandFailureOf, failureEditStep, type CommandFailure } from "./lifecycle-model";

const NO_POLICY: SchedulePolicy = { maxHorizonDays: 0, minLeadMinutes: 0 };

type Input = {
  clubId: string;
  detail: ScheduledSocietyCommunicationDetail;
  onBack: () => void;
  origin: CommunicationComposeOrigin;
};

export function useScheduledCommands({ clubId, detail, onBack, origin }: Input) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  const { profile } = useSession();
  const actorId = profile?.id ?? "";
  const [nonce] = useState(newInviteSessionNonce);

  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<"checking" | "delete" | "return" | null>(null);

  // Invia ora
  const [sendPreview, setSendPreview] = useState<AudiencePreview | null>(null);
  const [sendNotice, setSendNotice] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  // Riprogramma
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [scheduleError, setScheduleError] = useState<string | null>(null);
  const [scheduling, setScheduling] = useState(false);

  const [deleteOpen, setDeleteOpen] = useState(false);

  /* La policy di programmazione è una sola, quella del server: si legge dal
     contesto la prima volta che lo sheet si apre. */
  const policyQuery = useQuery({
    enabled: scheduleOpen && !!actorId,
    queryFn: () => fetchCommunicationComposeContext(clubId),
    queryKey: COMMUNICATIONS_QK.composeContext(actorId, clubId),
    staleTime: 60_000,
  });
  const policy = policyQuery.data?.schedulePolicy ?? NO_POLICY;

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: COMMUNICATIONS_QK.society(actorId, clubId) });
  };

  /** Dopo un comando respinto: il server ha detto lo stato reale, qui lo si mostra e si rilegge. */
  const settleFailure = (failure: CommandFailure): string => {
    if (failure.kind === "revoked") {
      void queryClient.removeQueries({ queryKey: COMMUNICATIONS_QK.society(actorId, clubId) });
    } else {
      refresh();
    }

    return commandFailureMessage(failure);
  };

  // ── Invia ora (§15, screen 11) ────────────────────────────────────────────

  const startSendNow = async () => {
    if (busy || sending) {
      return;
    }

    setBusy("checking");
    setNotice(null);
    trackCommunicationSendNow("started");

    try {
      const preview = await previewCommunicationSend({ clubId, communicationId: detail.communicationId });

      if (preview.recipientCount === 0) {
        setNotice(LIFECYCLE_COPY.noRecipients);
      } else {
        setSendNotice(null);
        setSendPreview(preview);
      }
    } catch (raw) {
      const failure = commandFailureOf(toCommunicationsError(raw));

      setNotice(failure.kind === "uncertain" ? COMPOSE_COPY.previewError : settleFailure(failure));
    } finally {
      setBusy(null);
    }
  };

  const succeedSend = () => {
    trackCommunicationSendNow("sent");
    setSendPreview(null);
    setSending(false);
    void queryClient.invalidateQueries({ queryKey: MESSAGING_QK.badge(actorId) });
    void queryClient.invalidateQueries({ queryKey: MESSAGING_QK.communications(actorId) });
    refresh();
    showToast({ icon: "checkmark-circle", iconTone: "success", id: "communication-sent", message: COMMUNICATIONS_COPY.sentToast });
  };

  const submitSendNow = async (preview: AudiencePreview) => {
    const operationKey = operationKeyOf(
      nonce,
      JSON.stringify(["send-now", detail.communicationId, detail.version, preview.token]),
    );

    setSending(true);
    setSendNotice(null);

    try {
      const result = await sendCommunicationNow({
        audienceToken: preview.token,
        clubId,
        communicationId: detail.communicationId,
        expectedVersion: detail.version,
        operationKey,
        source: origin,
      });

      if (result.status === "audience_changed") {
        trackCommunicationSendNow("audience_changed");
        setSendPreview(result.preview);
        setSendNotice(COMPOSE_COPY.audienceChanged);
        setSending(false);
        refresh();

        return;
      }

      succeedSend();
    } catch (raw) {
      const failure = commandFailureOf(toCommunicationsError(raw));

      if (failure.kind === "uncertain") {
        /* §21: la risposta persa può essere un commit riuscito. Prima si verifica. */
        try {
          const outcome = await fetchCommunicationSendResult(operationKey);

          if (outcome.status === "sent") {
            succeedSend();

            return;
          }
        } catch {
          // Anche la verifica è senza risposta: resta da verificare.
        }

        setSending(false);
        setSendNotice(COMPOSE_COPY.sendUncertain);

        return;
      }

      trackCommunicationSendNow("failed");
      setSending(false);
      setSendPreview(null);
      setNotice(failure.kind === "audience_empty" ? LIFECYCLE_COPY.noRecipients : settleFailure(failure));
    }
  };

  // ── Riprogramma (§16, screen 10) ──────────────────────────────────────────

  const openSchedule = () => {
    setScheduleError(null);
    setScheduleOpen(true);
    trackCommunicationScheduleOpened(true);
  };

  const submitSchedule = async (value: CivilDateTime) => {
    if (scheduling || !detail.scheduledTimezone) {
      return;
    }

    setScheduling(true);
    setScheduleError(null);

    try {
      const result = await scheduleCommunication({
        clubId,
        communicationId: detail.communicationId,
        expectedVersion: detail.version,
        localDate: value.date,
        localTime: value.time,
        operationKey: operationKeyOf(
          nonce,
          JSON.stringify(["reschedule", detail.communicationId, detail.version, value.date, value.time, detail.scheduledTimezone]),
        ),
        timezone: detail.scheduledTimezone,
      });

      trackCommunicationScheduled({ ambiguous: result.ambiguous, reschedule: true });
      setScheduleOpen(false);
      refresh();
      showToast({
        id: "communication-rescheduled",
        message: result.ambiguous ? LIFECYCLE_COPY.scheduleAmbiguous : LIFECYCLE_COPY.rescheduled,
      });
    } catch (raw) {
      const failure = commandFailureOf(toCommunicationsError(raw));

      if (failure.kind === "schedule") {
        /* §16: errore inline, campi conservati; il server ha deciso. */
        trackCommunicationScheduleFailed(failure.reason);
        setScheduleError(scheduleIssueMessage(failure.reason, policy));
      } else if (failure.kind === "uncertain") {
        /* Esito incerto: stessa chiave al prossimo tentativo (nessun secondo job) e si rilegge la versione. */
        refresh();
        setScheduleError(LIFECYCLE_COPY.scheduleFailedGeneric);
      } else {
        setScheduleOpen(false);
        setNotice(failure.kind === "audience_unavailable" || failure.kind === "audience_empty" ? commandFailureMessage(failure) : settleFailure(failure));
      }
    } finally {
      setScheduling(false);
    }
  };

  // ── Torna a bozza (§18) ───────────────────────────────────────────────────

  const returnToDraft = async () => {
    if (busy) {
      return;
    }

    setBusy("return");
    setNotice(null);

    try {
      await returnCommunicationToDraft({ clubId, communicationId: detail.communicationId, expectedVersion: detail.version });
      trackCommunicationReturnedToDraft();
      refresh();
      showToast({ id: "communication-returned", message: LIFECYCLE_COPY.returnedToDraft });
      onBack();
    } catch (raw) {
      const failure = commandFailureOf(toCommunicationsError(raw));

      setNotice(failure.kind === "uncertain" ? LIFECYCLE_COPY.commandFailed : settleFailure(failure));
    } finally {
      setBusy(null);
    }
  };

  // ── Elimina (§18, screen 08) ──────────────────────────────────────────────

  const confirmDelete = async () => {
    if (busy) {
      return;
    }

    setBusy("delete");
    setNotice(null);

    try {
      await deleteCommunication({ clubId, communicationId: detail.communicationId, expectedVersion: detail.version });
      trackCommunicationPresendDeleted("scheduled");
      setDeleteOpen(false);
      void queryClient.removeQueries({
        exact: true,
        queryKey: COMMUNICATIONS_QK.societyDetail(actorId, clubId, detail.communicationId),
      });
      refresh();
      showToast({ id: "communication-deleted", message: LIFECYCLE_COPY.scheduledDeleted });
      onBack();
    } catch (raw) {
      const failure = commandFailureOf(toCommunicationsError(raw));

      setDeleteOpen(false);
      /* §18: se il worker ha già vinto non si finge di aver eliminato — si dice com'è andata. */
      setNotice(failure.kind === "uncertain" ? LIFECYCLE_COPY.commandFailed : settleFailure(failure));
    } finally {
      setBusy(null);
    }
  };

  const edit = () => {
    router.push(
      COMMUNICATIONS_HREFS.editDraft(clubId, detail.communicationId, origin, failureEditStep(detail.failure)) as never,
    );
  };

  return {
    busy,
    cancelSendNow: () => setSendPreview(null),
    confirmDelete: () => void confirmDelete(),
    confirmSendNow: () => {
      if (sendPreview && !sending) {
        void submitSendNow(sendPreview);
      }
    },
    deleteOpen,
    edit,
    initialSchedule: scheduleValueFrom(detail.scheduledAt, detail.scheduledTimezone || null),
    notice,
    openDelete: () => setDeleteOpen(true),
    closeDelete: () => setDeleteOpen(false),
    openSchedule,
    closeSchedule: () => setScheduleOpen(false),
    policy,
    returnToDraft: () => void returnToDraft(),
    scheduleError,
    scheduleOpen,
    scheduling,
    sendNotice,
    sendPreview,
    sending,
    startSendNow: () => void startSendNow(),
    submitSchedule: (value: CivilDateTime) => void submitSchedule(value),
    clearScheduleError: () => setScheduleError(null),
  };
}
