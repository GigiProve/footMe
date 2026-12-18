/**
 * Composer Comunicazioni (DAS-REV-37 §5-§23; screen 01-06, 08).
 *
 * **Una route, tre step logici** come i wizard Gruppi ed Eventi: Comunicazione,
 * Destinatari, Riepilogo. La conferma è una sheet, non uno step (§18). Il back
 * tra step non chiede nulla; l'uscita dal flusso con contenuto usa il guard
 * condiviso (§9). Nessuna Communication nasce prima del comando finale:
 * aprire, scrivere, caricare un file, scegliere destinatari e vedere
 * l'anteprima non scrivono nulla di visibile (§1, §9).
 *
 * La Società si risolve prima dello step 1 con lo stesso resolver dei Gruppi
 * (§6) e il wizard è montato con `key` = actor + Società: un cambio azzera
 * ogni dato contestuale, niente transita da una Società all'altra.
 *
 * Conferma legata al set (§17, §19): il Riepilogo mostra la preview
 * confermata; «Invia comunicazione» la confronta con una preview fresca e,
 * se il set è cambiato (anche a conteggio invariato), aggiorna il riepilogo
 * e chiede di confermare di nuovo invece di aprire la sheet. Il comando
 * finale porta il token: il server rifà lo stesso confronto dentro la
 * transazione.
 *
 * Idempotenza (§21): chiave = nonce di sessione + firma dell'intento
 * confermato. Una risposta persa non è un fallimento: si recupera l'esito
 * con la stessa chiave, e un nuovo tentativo riusa la stessa chiave, quindi
 * non può creare una seconda Communication. La chiave in sospeso resta sul
 * dispositivo (`pending-send-store`): uscire o chiudere l'app con un esito
 * da verificare non lo perde, e il composer successivo lo recupera (§9).
 */
import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, BackHandler, KeyboardAvoidingView, Platform, Pressable, StyleSheet, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import {
  keepPreviousData,
  useInfiniteQuery,
  useQuery,
  useQueryClient,
  type InfiniteData,
} from "@tanstack/react-query";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Ionicons from "@expo/vector-icons/Ionicons";

import { colors, sizes, spacing } from "../../../theme/tokens";
import { AppText, Button, Skeleton, useToast } from "../../../ui";
import { useSession } from "../../auth/use-session";
import { GroupComposeFooter } from "../../dashboard/groups/compose/components/GroupComposeChrome";
import { GroupSocietySheet } from "../../dashboard/groups/compose/components/GroupPickerSheets";
import { resolveComposeSociety } from "../../dashboard/groups/compose/group-compose-model";
import { createGroupAssetId } from "../../dashboard/groups/groups-service";
import { useDashboardIdentity } from "../../dashboard/identity/use-dashboard-identity";
import { newInviteSessionNonce, operationKeyOf } from "../../dashboard/invites/operation-key";
import { MESSAGING_QK } from "../../messaging/messaging-keys";
import { useUnsavedChangesGuard } from "../../profiles/edit/use-unsaved-changes-guard";
import {
  trackCommunicationAudienceChanged,
  trackCommunicationCreateStarted,
  trackCommunicationCreateStepCompleted,
  trackCommunicationSendFailed,
  trackCommunicationSendStarted,
  trackCommunicationSent,
} from "../communications-analytics";
import { COMMUNICATIONS_COPY, COMPOSE_COPY } from "../communications-copy";
import { COMMUNICATIONS_QK } from "../communications-keys";
import { COMMUNICATIONS_HREFS } from "../communications-routes";
import {
  CommunicationAttachmentError,
  DEFAULT_COMMUNICATION_LIMITS,
  attachmentPrecheck,
  fetchCommunicationComposeContext,
  fetchCommunicationPublisherSocieties,
  fetchCommunicationSendResult,
  isAccessDeniedError,
  resolveCommunicationAudience,
  searchCommunicationPeople,
  sendCommunication,
  toCommunicationsError,
  uploadCommunicationAttachment,
  type PickedCommunicationFile,
} from "../communications-service";
import type {
  AudienceIntent,
  AudiencePreview,
  CommunicationAttachment,
  CommunicationComposeOrigin,
  CommunicationSociety,
  ComposePeoplePage,
  SendCommunicationInput,
} from "../communications-types";
import {
  EMPTY_INTENT,
  attachmentErrorMessage,
  attachmentsGate,
  audienceTypeOf,
  bodyIssue,
  bodyMessage,
  cleanBody,
  cleanTitle,
  hasAnySelection,
  hasMeaningfulDraft,
  isDuplicatePick,
  payloadIntent,
  previewChanged,
  readyAttachmentIds,
  rejectedAttachmentId,
  sendFailureOf,
  sendSignature,
  setWholeSociety,
  stepSummaryLine,
  titleIssue,
  titleMessage,
  togglePerson,
  toggleTeam,
  unavailableNotice,
  withoutUnavailable,
  type ComposeAttachment,
} from "./communication-compose-model";
import { pickCommunicationFile } from "./communication-file-picker";
import { clearPendingSend, loadPendingSend, savePendingSend } from "./pending-send-store";
import { AudienceStep } from "./components/AudienceStep";
import { ComposeHeader, ComposeNotice, type ComposeStep } from "./components/ComposeChrome";
import { ContentStep, type ContentStepHandle } from "./components/ContentStep";
import { SendConfirmSheet } from "./components/SendConfirmSheet";
import { SummaryStep } from "./components/SummaryStep";

const STEP_TITLES: Record<ComposeStep, string> = {
  1: COMPOSE_COPY.stepContent,
  2: COMPOSE_COPY.stepAudience,
  3: COMPOSE_COPY.stepSummary,
};

const DEBOUNCE_MS = 300;

type Notice = { text: string; tone: "error" | "info" };

type Phase = "idle" | "checking" | "sending" | "verifying" | "uncertain";

/** §5: annullare torna all'origine; senza stack, alla sua radice. */
function useLeaveCompose(origin: CommunicationComposeOrigin) {
  const router = useRouter();

  return () => {
    if (router.canGoBack()) {
      router.back();

      return;
    }

    router.replace((origin === "messages" ? COMMUNICATIONS_HREFS.messages() : COMMUNICATIONS_HREFS.center()) as never);
  };
}

/** §15: coalescing delle richieste ripetute. Si ritarda una stringa, mai un oggetto. */
function useDebouncedString(value: string): string {
  const [debounced, setDebounced] = useState(value);

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), DEBOUNCE_MS);

    return () => clearTimeout(timer);
  }, [value]);

  return debounced;
}

export function CommunicationComposeScreen() {
  const params = useLocalSearchParams<{ clubId?: string; origin?: string }>();
  const origin: CommunicationComposeOrigin = params.origin === "messages" ? "messages" : "dashboard";
  const clubIdParam = typeof params.clubId === "string" && params.clubId ? params.clubId : null;
  const { profile } = useSession();
  const actorId = profile?.id ?? "";
  const { current, isLoading: identityLoading } = useDashboardIdentity();
  const leave = useLeaveCompose(origin);
  const insets = useSafeAreaInsets();
  const [picked, setPicked] = useState<string | null>(null);

  useEffect(() => {
    trackCommunicationCreateStarted(origin);
  }, [origin]);

  const publishers = useQuery({
    enabled: origin === "messages" && !!actorId,
    queryFn: fetchCommunicationPublisherSocieties,
    queryKey: COMMUNICATIONS_QK.publishers(actorId),
    staleTime: 30_000,
  });

  const resolution = resolveComposeSociety({
    clubIdParam,
    contexts: publishers.data ?? null,
    contextsFailed: publishers.isError,
    identity: current,
    identityLoading,
    origin,
    picked,
  });

  if (!profile || resolution.status === "loading") {
    return (
      <View style={[styles.screen, { paddingTop: insets.top }]} testID="communication-compose-loading">
        <ComposeBar onClose={leave} />
        <View style={styles.skeleton}>
          <Skeleton.Row style={styles.skeletonTitle} />
          <Skeleton.Row />
          <Skeleton.Row />
        </View>
      </View>
    );
  }

  if (resolution.status === "unavailable") {
    return <ComposeUnavailable onBack={leave} />;
  }

  if (resolution.status === "choose") {
    return (
      <View style={styles.screen}>
        <GroupSocietySheet
          contexts={resolution.contexts}
          onClose={leave}
          onConfirm={setPicked}
          supporting={COMPOSE_COPY.createForSupporting}
          title={COMPOSE_COPY.createFor}
        />
      </View>
    );
  }

  return (
    <ComposeWizard
      actorId={actorId}
      key={`${actorId}:${resolution.society.clubId}`}
      leave={leave}
      origin={origin}
      society={{
        id: resolution.society.clubId,
        isVerified: resolution.society.isVerified,
        logoUrl: resolution.society.logoUrl,
        name: resolution.society.name,
      }}
    />
  );
}

function ComposeBar({ onClose }: { onClose: () => void }) {
  return (
    <Pressable
      accessibilityLabel={COMPOSE_COPY.close}
      accessibilityRole="button"
      onPress={onClose}
      style={styles.bar}
      testID="communication-compose-close"
    >
      <Ionicons color={colors.textNeutral} name="close" size={24} />
    </Pressable>
  );
}

function ComposeUnavailable({ body, onBack, title }: { body?: string; onBack: () => void; title?: string }) {
  const insets = useSafeAreaInsets();

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]} testID="communication-compose-unavailable">
      <ComposeBar onClose={onBack} />
      <View style={styles.unavailable}>
        <AppText accessibilityRole="header" color="neutral" variant="titleMd">
          {title ?? COMPOSE_COPY.notAuthorizedTitle}
        </AppText>
        <AppText color="neutralMuted" variant="bodyLg">
          {body ?? COMPOSE_COPY.notAuthorizedBody}
        </AppText>
        <Button label={COMPOSE_COPY.goBack} onPress={onBack} variant="neutralOutline" />
      </View>
    </View>
  );
}

type WizardProps = {
  actorId: string;
  leave: () => void;
  origin: CommunicationComposeOrigin;
  society: CommunicationSociety;
};

function ComposeWizard({ actorId, leave, origin, society }: WizardProps) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  const clubId = society.id;
  const contentRef = useRef<ContentStepHandle>(null);

  const [nonce, setNonce] = useState(newInviteSessionNonce);
  const [step, setStep] = useState<ComposeStep>(1);

  // Step 1 (§10-§12)
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [showErrors, setShowErrors] = useState(false);
  const [serverError, setServerError] = useState<{ field: "body" | "title"; message: string } | null>(null);
  const [attachments, setAttachments] = useState<ComposeAttachment[]>([]);
  const [attachmentsNotice, setAttachmentsNotice] = useState<string | null>(null);
  const [shareable, setShareable] = useState(false);

  // Step 2 (§13-§16)
  const [intent, setIntent] = useState<AudienceIntent>(EMPTY_INTENT);
  const [search, setSearch] = useState("");
  const [audienceNotice, setAudienceNotice] = useState<string | null>(null);
  const [appliedPreview, setAppliedPreview] = useState<AudiencePreview | null>(null);

  // Step 3 e comando (§17-§21)
  const [confirmed, setConfirmed] = useState<AudiencePreview | null>(null);
  const [summaryNotice, setSummaryNotice] = useState<Notice | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [phase, setPhase] = useState<Phase>("idle");
  const [pendingInput, setPendingInput] = useState<SendCommunicationInput | null>(null);
  const [revokedBySend, setRevokedBySend] = useState(false);
  const [done, setDone] = useState<string | null>(null);

  /* §9, §21: un invio rimasto da verificare (app chiusa, composer
     abbandonato) si accerta prima di tutto il resto. */
  useEffect(() => {
    let active = true;

    void (async () => {
      const pending = await loadPendingSend(actorId);

      if (!pending || !active) return;

      try {
        const outcome = await fetchCommunicationSendResult(pending.operationKey);

        if (outcome.status === "sent") {
          void queryClient.invalidateQueries({ queryKey: COMMUNICATIONS_QK.societyAll(actorId) });
          showToast({ icon: "checkmark-circle", iconTone: "success", id: "communication-recovered", message: COMPOSE_COPY.previousSent });
        }

        await clearPendingSend(actorId);
      } catch {
        // Rete assente: si riprova alla prossima apertura.
      }
    })();

    return () => {
      active = false;
    };
  }, [actorId, queryClient, showToast]);

  const query = useDebouncedString(search.trim());
  const sendIntent = payloadIntent(intent);
  const intentKey = JSON.stringify(sendIntent);
  const debouncedKey = useDebouncedString(intentKey);
  const debouncedIntent = JSON.parse(debouncedKey) as AudienceIntent;

  // ── Letture ───────────────────────────────────────────────────────────────

  const context = useQuery({
    queryFn: () => fetchCommunicationComposeContext(clubId),
    queryKey: COMMUNICATIONS_QK.composeContext(actorId, clubId),
    retry: (count, error) => !isAccessDeniedError(toCommunicationsError(error)) && count < 2,
    staleTime: 60_000,
  });
  const limits = context.data?.limits ?? DEFAULT_COMMUNICATION_LIMITS;

  const people = useInfiniteQuery<
    ComposePeoplePage,
    Error,
    InfiniteData<ComposePeoplePage, string | null>,
    readonly unknown[],
    string | null
  >({
    enabled: step === 2 && intent.mode === "selected" && !!context.data,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    initialPageParam: null,
    placeholderData: keepPreviousData,
    queryFn: ({ pageParam }) =>
      searchCommunicationPeople({ clubId, cursor: pageParam, query, teamIds: debouncedIntent.teamIds }),
    queryKey: COMMUNICATIONS_QK.composePeople(actorId, clubId, query, debouncedIntent.teamIds),
    retry: (count, error) => !isAccessDeniedError(toCommunicationsError(error)) && count < 2,
  });

  const preview = useQuery({
    /* Solo nello step 2: nel Riepilogo il confronto lo fa «Invia» (§17). */
    enabled: step === 2 && !!context.data && hasAnySelection(debouncedIntent),
    placeholderData: keepPreviousData,
    queryFn: () => resolveCommunicationAudience(clubId, debouncedIntent),
    queryKey: COMMUNICATIONS_QK.composePreview(actorId, clubId, debouncedIntent),
    retry: (count, error) => !isAccessDeniedError(toCommunicationsError(error)) && count < 2,
    staleTime: 0,
  });

  /* §19: elementi non più validi escono dalla selezione, una volta per
     risposta. Aggiustato durante il render, non in un effetto. */
  const freshPreview = preview.data && !preview.isPlaceholderData ? preview.data : null;

  if (freshPreview && freshPreview !== appliedPreview) {
    setAppliedPreview(freshPreview);

    const cleaned = withoutUnavailable(intent, freshPreview);

    if (cleaned !== intent) {
      setIntent(cleaned);
      setAudienceNotice(unavailableNotice(freshPreview));
    }
  }

  const deniedByRead = [context.error, people.error, preview.error].some(
    (error) => error && toCommunicationsError(error).code === "FORBIDDEN",
  );
  const revoked = deniedByRead || revokedBySend;

  /* §7: perdita totale → via i dati organizzativi del composer. */
  useEffect(() => {
    if (revoked) {
      queryClient.removeQueries({ queryKey: COMMUNICATIONS_QK.compose(actorId, clubId) });
    }
  }, [actorId, clubId, queryClient, revoked]);

  // ── Uscita (§9) ───────────────────────────────────────────────────────────

  const busy = phase === "checking" || phase === "sending" || phase === "verifying";
  const requestExit = useUnsavedChangesGuard({
    /* Con esito da verificare l'intento è già conservato: uscire non perde
       nulla e il dialogo «modifiche perse» sarebbe falso. */
    isDirty:
      done === null &&
      !revoked &&
      phase !== "uncertain" &&
      hasMeaningfulDraft({ attachments: attachments.length, body, intent, shareable, title }),
    isSaving: busy,
    onLeave: leave,
  });

  /* Il guard si aggiorna prima di questo effetto (stesso commit): la replace
     verso il dettaglio non chiede conferma. Il riepilogo esce dallo stack:
     non resta una schermata capace di reinviare (§5). */
  useEffect(() => {
    if (done) {
      router.replace(COMMUNICATIONS_HREFS.societyDetail(clubId, done, origin, true) as never);
    }
  }, [clubId, done, origin, router]);

  const goBack = () => {
    if (step === 1 || phase === "uncertain") {
      /* §21: con esito da verificare non si torna a modificare l'intento. */
      requestExit();

      return;
    }

    if (busy || done) {
      return;
    }

    setSummaryNotice(null);
    setStep(step === 3 ? 2 : 1);
  };

  useEffect(() => {
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      if (step === 1) {
        return false;
      }

      goBack();

      return true;
    });

    return () => subscription.remove();
  });

  // ── Step 1 ────────────────────────────────────────────────────────────────

  const tIssue = titleIssue(title, limits);
  const bIssue = bodyIssue(body, limits);
  const titleError =
    serverError?.field === "title"
      ? serverError.message
      : showErrors || tIssue === "too_long"
        ? titleMessage(tIssue)
        : null;
  const bodyError =
    serverError?.field === "body"
      ? serverError.message
      : showErrors || bIssue === "too_long"
        ? bodyMessage(bIssue)
        : null;

  const continueFromContent = () => {
    if (tIssue || bIssue) {
      setShowErrors(true);
      contentRef.current?.focusField(tIssue ? "title" : "body");

      return;
    }

    trackCommunicationCreateStepCompleted(origin, 1);
    setStep(2);
  };

  const updateAttachment = (assetId: string, patch: Partial<ComposeAttachment>) =>
    setAttachments((list) => list.map((item) => (item.assetId === assetId ? { ...item, ...patch } : item)));

  const upload = async (assetId: string, file: PickedCommunicationFile) => {
    updateAttachment(assetId, { error: null, status: "uploading" });

    try {
      const uploaded = await uploadCommunicationAttachment({ assetId, clubId, file, limits });

      updateAttachment(assetId, { status: "ready", uploaded });
    } catch (error) {
      const code = error instanceof CommunicationAttachmentError ? error.code : "upload_failed";

      updateAttachment(assetId, { error: attachmentErrorMessage(code, limits), status: "error", uploaded: null });
    }
  };

  const addAttachment = async () => {
    setAttachmentsNotice(null);

    if (attachments.length >= limits.attachmentMax) {
      setAttachmentsNotice(COMPOSE_COPY.attachmentTooMany(limits.attachmentMax));

      return;
    }

    let file: PickedCommunicationFile | null;

    try {
      file = await pickCommunicationFile(limits);
    } catch {
      setAttachmentsNotice(COMPOSE_COPY.attachmentPicker);

      return;
    }

    if (!file) {
      return;
    }

    /* §11: un formato o un peso non ammesso non appare mai come caricato. */
    const precheck = attachmentPrecheck(file, limits);

    if (precheck) {
      setAttachmentsNotice(attachmentErrorMessage(precheck, limits));

      return;
    }

    if (isDuplicatePick(attachments, file)) {
      return;
    }

    const assetId = createGroupAssetId();
    const picked = file;

    setAttachments((list) => [
      ...list,
      {
        assetId,
        error: null,
        fileName: picked.fileName,
        mimeType: picked.mimeType ?? "",
        sizeBytes: picked.sizeBytes ?? 0,
        status: "uploading",
        uploaded: null,
        uri: picked.uri,
      },
    ]);
    void upload(assetId, picked);
  };

  const retryAttachment = (assetId: string) => {
    const item = attachments.find((entry) => entry.assetId === assetId);

    if (item) {
      void upload(assetId, { fileName: item.fileName, mimeType: item.mimeType || null, sizeBytes: item.sizeBytes, uri: item.uri });
    }
  };

  // ── Step 2 ────────────────────────────────────────────────────────────────

  const previewPending =
    hasAnySelection(intent) &&
    (intentKey !== debouncedKey || preview.isFetching || preview.isPlaceholderData || !preview.data);
  const previewFailed = hasAnySelection(intent) && preview.isError && !preview.isFetching;
  const liveCount = hasAnySelection(intent) && preview.data ? preview.data.recipientCount : 0;
  const canContinueAudience = hasAnySelection(intent) && !previewPending && !previewFailed && liveCount > 0;
  const audienceHint = previewPending
    ? COMPOSE_COPY.continueWaitsPreview
    : canContinueAudience
      ? undefined
      : COMPOSE_COPY.continueNeedsRecipients;

  const changeIntent = (next: AudienceIntent) => {
    setIntent(next);
    setAudienceNotice(null);
  };

  const continueFromAudience = () => {
    if (!canContinueAudience || !preview.data) {
      return;
    }

    trackCommunicationCreateStepCompleted(origin, 2);
    setConfirmed(preview.data);
    setSummaryNotice(null);
    setStep(3);
  };

  // ── Step 3 e comando ──────────────────────────────────────────────────────

  const readyIds = readyAttachmentIds(attachments);

  const applyAudienceChange = (fresh: AudiencePreview) => {
    setIntent((previous) => withoutUnavailable(previous, fresh));
    setConfirmed(fresh);
    setSummaryNotice({
      text: fresh.recipientCount === 0 ? COMPOSE_COPY.audienceEmpty : COMPOSE_COPY.audienceChanged,
      tone: "info",
    });
    trackCommunicationAudienceChanged(origin);
    AccessibilityInfo.announceForAccessibility(
      fresh.recipientCount === 0 ? COMPOSE_COPY.audienceEmpty : COMPOSE_COPY.audienceChanged,
    );
  };

  const succeed = (communicationId: string, input: SendCommunicationInput, recovered: boolean) => {
    trackCommunicationSent({
      audienceType: audienceTypeOf(input.intent),
      hasAttachments: input.attachmentIds.length > 0,
      recovered,
      shareable: input.shareable,
      source: origin,
    });
    setPhase("idle");
    setSheetOpen(false);
    setPendingInput(null);
    void clearPendingSend(actorId);
    void queryClient.invalidateQueries({ queryKey: COMMUNICATIONS_QK.societyAll(actorId) });
    void queryClient.invalidateQueries({ queryKey: MESSAGING_QK.badge(actorId) });
    void queryClient.invalidateQueries({ queryKey: MESSAGING_QK.communications(actorId) });
    showToast({ icon: "checkmark-circle", iconTone: "success", id: "communication-sent", message: COMMUNICATIONS_COPY.sentToast });
    setDone(communicationId);
  };

  /* §21: esito da verificare. Mai «non inviata» senza evidenza. */
  const verify = async (input: SendCommunicationInput) => {
    setPhase("verifying");
    setSummaryNotice({ text: COMPOSE_COPY.sendVerifying, tone: "info" });

    try {
      const outcome = await fetchCommunicationSendResult(input.operationKey);

      if (outcome.status === "sent") {
        succeed(outcome.communicationId, input, true);

        return;
      }
    } catch {
      // Anche la verifica non ha risposta: resta da verificare.
    }

    setPhase("uncertain");
    setSheetOpen(false);
    setSummaryNotice({ text: COMPOSE_COPY.sendUncertain, tone: "info" });
  };

  const submit = async (input: SendCommunicationInput) => {
    setPhase("sending");
    setPendingInput(input);
    void savePendingSend(actorId, { clubId, operationKey: input.operationKey });
    trackCommunicationSendStarted({
      audienceType: audienceTypeOf(input.intent),
      hasAttachments: input.attachmentIds.length > 0,
      shareable: input.shareable,
      source: origin,
    });

    let result: Awaited<ReturnType<typeof sendCommunication>>;

    try {
      result = await sendCommunication(input);
    } catch (raw) {
      const error = toCommunicationsError(raw);
      const failure = sendFailureOf(error);

      trackCommunicationSendFailed(origin, failure.kind);

      if (failure.kind === "uncertain") {
        await verify(input);

        return;
      }

      /* Il server ha risposto: niente è stato scritto, l'esito è certo. */
      void clearPendingSend(actorId);
      setPhase("idle");
      setPendingInput(null);
      setSheetOpen(false);

      switch (failure.kind) {
        case "revoked":
          setRevokedBySend(true);
          break;
        case "content":
          setServerError({ field: failure.field, message: failure.message });
          setStep(1);
          break;
        case "attachment": {
          const rejected = rejectedAttachmentId(error);

          if (rejected) {
            updateAttachment(rejected, { error: COMPOSE_COPY.attachmentFailed, status: "error", uploaded: null });
          }

          setAttachmentsNotice(failure.message);
          setStep(1);
          break;
        }
        case "audience_empty":
          setSummaryNotice({ text: COMPOSE_COPY.audienceEmpty, tone: "info" });
          break;
        case "audience_invalid":
          setAudienceNotice(COMPOSE_COPY.audienceChanged);
          setStep(2);
          break;
        default:
          /* Chiave in conflitto: un nuovo nonce rende distinto il prossimo intento. */
          setNonce(newInviteSessionNonce());
          setSummaryNotice({ text: COMPOSE_COPY.sendFailed, tone: "error" });
      }

      return;
    }

    if (result.status === "audience_changed") {
      void clearPendingSend(actorId);
      setPhase("idle");
      setPendingInput(null);
      setSheetOpen(false);
      applyAudienceChange(result.preview);

      return;
    }

    succeed(result.communicationId, input, result.replayed);
  };

  /* Tap nel Riepilogo (§17): preview fresca, confronto col set mostrato,
     poi la sheet. Non invia nulla. */
  const onSendPress = async () => {
    if (busy || done || !confirmed) {
      return;
    }

    if (phase === "uncertain" && pendingInput) {
      /* Stessa chiave, stesso intento: idempotente (§21). */
      setSummaryNotice(null);
      await submit(pendingInput);

      return;
    }

    const gate = attachmentsGate(attachments);

    if (gate !== "ready") {
      setSummaryNotice({
        text: gate === "uploading" ? COMPOSE_COPY.attachmentsWait : COMPOSE_COPY.attachmentsFix,
        tone: "info",
      });

      return;
    }

    if (confirmed.recipientCount === 0) {
      setStep(2);

      return;
    }

    setPhase("checking");
    setSummaryNotice(null);

    let fresh: AudiencePreview;

    try {
      fresh = await queryClient.fetchQuery({
        queryFn: () => resolveCommunicationAudience(clubId, sendIntent),
        queryKey: COMMUNICATIONS_QK.composePreview(actorId, clubId, sendIntent),
        staleTime: 0,
      });
    } catch (raw) {
      const error = toCommunicationsError(raw);

      setPhase("idle");

      if (error.code === "FORBIDDEN") {
        setRevokedBySend(true);
      } else {
        setSummaryNotice({
          text: error.code === "NETWORK" ? COMPOSE_COPY.offline : COMPOSE_COPY.previewError,
          tone: "error",
        });
      }

      return;
    }

    setPhase("idle");

    if (previewChanged(confirmed, fresh)) {
      applyAudienceChange(fresh);

      return;
    }

    setSheetOpen(true);
  };

  const confirmSend = () => {
    if (busy || !confirmed) {
      return;
    }

    void submit({
      attachmentIds: readyIds,
      audienceToken: confirmed.token,
      body: cleanBody(body),
      clubId,
      intent: sendIntent,
      operationKey: operationKeyOf(
        nonce,
        sendSignature({ attachmentIds: readyIds, body, clubId, intent: sendIntent, shareable, title, token: confirmed.token }),
      ),
      shareable,
      source: origin,
      title: cleanTitle(title),
    });
  };

  // ── Resa ──────────────────────────────────────────────────────────────────

  if (revoked) {
    /* Deep link senza capability: mai avuta, non «persa» (§5, §7). */
    return revokedBySend || context.data ? (
      <ComposeUnavailable body={COMPOSE_COPY.revokedBody} onBack={leave} title={COMPOSE_COPY.revoked} />
    ) : (
      <ComposeUnavailable onBack={leave} />
    );
  }

  const previewAttachments: CommunicationAttachment[] = attachments.flatMap((item) =>
    item.status === "ready" && item.uploaded
      ? [
          {
            attachmentId: item.uploaded.assetId,
            fileName: item.uploaded.fileName || item.fileName,
            isAvailable: true,
            mimeType: item.uploaded.mimeType,
            sizeBytes: item.uploaded.sizeBytes,
            storagePath: item.uploaded.storagePath,
          },
        ]
      : [],
  );
  const peopleRows = people.data?.pages.flatMap((page) => page.items) ?? [];
  const summaryLine = intent.mode === "selected" ? stepSummaryLine(preview.data ?? null) : null;
  const audienceCounter = !hasAnySelection(intent)
    ? COMPOSE_COPY.recipients(0)
    : previewPending
      ? COMPOSE_COPY.previewUpdating
      : previewFailed
        ? COMPOSE_COPY.previewError
        : COMPOSE_COPY.recipients(liveCount);

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <ComposeHeader onLeading={goBack} society={society} step={step} title={STEP_TITLES[step]} />

      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={styles.body}>
        <View style={styles.body}>
          {context.isPending ? (
            <View style={styles.skeleton} testID="communication-compose-context-loading">
              <Skeleton.Row />
              <Skeleton.Row />
              <Skeleton.Row />
            </View>
          ) : null}

          {!context.isPending && step === 1 ? (
            <ContentStep
              attachments={attachments}
              attachmentsNotice={attachmentsNotice}
              body={body}
              bodyError={bodyError}
              bodyMax={limits.bodyMax}
              canAddAttachment={!busy}
              onAddAttachment={() => void addAttachment()}
              onBodyChange={(value) => {
                setBody(value);
                if (serverError?.field === "body") setServerError(null);
              }}
              onRemoveAttachment={(assetId) => {
                setAttachments((list) => list.filter((item) => item.assetId !== assetId));
                setAttachmentsNotice(null);
              }}
              onRetryAttachment={retryAttachment}
              onShareableChange={setShareable}
              onTitleChange={(value) => {
                setTitle(value);
                if (serverError?.field === "title") setServerError(null);
              }}
              ref={contentRef}
              shareable={shareable}
              title={title}
              titleError={titleError}
              titleMax={limits.titleMax}
            />
          ) : null}

          {!context.isPending && step === 2 ? (
            <AudienceStep
              canWholeSociety={context.data?.canWholeSociety === true}
              fetchingNext={people.isFetchingNextPage}
              notice={audienceNotice ?? (previewFailed ? COMPOSE_COPY.previewError : null)}
              onEndReached={() => {
                if (people.hasNextPage && !people.isFetchingNextPage) {
                  void people.fetchNextPage();
                }
              }}
              onRetryPeople={() => void people.refetch()}
              onRetryTeams={() => void context.refetch()}
              onSearchChange={setSearch}
              onTogglePerson={(id) => changeIntent(togglePerson(intent, id))}
              onToggleTeam={(id) => changeIntent(toggleTeam(intent, id))}
              onToggleWholeSociety={(on) => changeIntent(setWholeSociety(intent, on))}
              people={peopleRows}
              peopleError={people.isError && !people.data}
              peopleLoading={people.isPending}
              query={query}
              search={search}
              selectedPersonIds={intent.personIds}
              selectedTeamIds={intent.teamIds}
              summaryLine={summaryLine}
              teams={context.data?.teams ?? []}
              teamsError={context.isError}
              teamsLoading={context.isPending}
              wholeSociety={intent.mode === "society"}
            />
          ) : null}

          {!context.isPending && step === 3 && confirmed ? (
            <SummaryStep
              attachments={previewAttachments}
              audienceLabel={confirmed.label ?? ""}
              body={cleanBody(body)}
              notice={
                summaryNotice ? (
                  <ComposeNotice testID="compose-summary-notice" text={summaryNotice.text} tone={summaryNotice.tone} />
                ) : null
              }
              recipientCount={confirmed.recipientCount}
              shareable={shareable}
              society={society}
              title={cleanTitle(title)}
            />
          ) : null}
        </View>

        {step === 1 ? (
          <GroupComposeFooter
            disabled={context.isPending}
            label={COMPOSE_COPY.continue}
            onPress={continueFromContent}
            testID="compose-continue"
          />
        ) : null}

        {step === 2 ? (
          <GroupComposeFooter
            counter={audienceCounter}
            disabled={!canContinueAudience}
            hint={audienceHint}
            label={COMPOSE_COPY.continue}
            onPress={continueFromAudience}
            testID="compose-continue"
          />
        ) : null}

        {step === 3 ? (
          confirmed && confirmed.recipientCount === 0 ? (
            <GroupComposeFooter label={COMPOSE_COPY.editRecipients} onPress={() => setStep(2)} testID="compose-edit-recipients" />
          ) : (
            <GroupComposeFooter
              disabled={busy || done !== null}
              label={phase === "uncertain" ? COMPOSE_COPY.retry : COMPOSE_COPY.send}
              loading={phase === "checking" || (phase === "verifying" && !sheetOpen)}
              onPress={() => void onSendPress()}
              testID="compose-send"
            />
          )
        ) : null}
      </KeyboardAvoidingView>

      <SendConfirmSheet
        onCancel={() => setSheetOpen(false)}
        onConfirm={confirmSend}
        recipientCount={confirmed?.recipientCount ?? 0}
        sending={phase === "sending" || phase === "verifying"}
        visible={sheetOpen}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    alignItems: "center",
    height: sizes.touchTarget,
    justifyContent: "center",
    marginLeft: spacing[10],
    width: sizes.touchTarget,
  },
  body: {
    flex: 1,
  },
  screen: {
    backgroundColor: colors.surface,
    flex: 1,
  },
  skeleton: {
    gap: spacing[12],
    paddingHorizontal: spacing[20],
    paddingTop: spacing[16],
  },
  skeletonTitle: {
    height: 28,
    width: "70%",
  },
  unavailable: {
    gap: spacing[12],
    paddingHorizontal: spacing[20],
    paddingTop: spacing[16],
  },
});
