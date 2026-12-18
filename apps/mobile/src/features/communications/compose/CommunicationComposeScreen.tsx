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
 *
 * DAS-REV-39 (bozza persistente, solo con `can_draft`, §2 decisione 2):
 * lo stesso wizard, con la bozza che nasce alla prima modifica significativa
 * (§11) e si salva da sola (§12, `lifecycle/draft-saver`): microstato
 * «Salvataggio… → Salvata» solo su ACK del server, conflitto di versione con
 * «Ricarica» (§13), ripresa da `communicationId` (§11, §19), «Elimina bozza»
 * dal menu (§11). Il Riepilogo ha «Invia comunicazione» primaria — per la
 * bozza passa da flush + `preview_communication_send` + conferma +
 * `send_communication_now` — e «Programma invio» secondaria, che apre lo sheet
 * (§15, §16). Senza `can_draft` il composer resta ESATTAMENTE quello della 37:
 * locale, solo invio immediato, nessuna bozza e nessun «Programma invio»
 * (decisione 3). Su una programmata il composer modifica contenuto e
 * audience mantenendo id e data (§19): chiude su «Fine» e torna alla gestione.
 */
import { useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  Alert,
  BackHandler,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  View,
} from "react-native";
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
import { ActionSheet, AppText, Button, Skeleton, useToast } from "../../../ui";
import { useSession } from "../../auth/use-session";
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
  trackCommunicationDraftResumed,
  trackCommunicationPresendDeleted,
  trackCommunicationScheduleFailed,
  trackCommunicationScheduleOpened,
  trackCommunicationScheduled,
  trackCommunicationSendFailed,
  trackCommunicationSendStarted,
  trackCommunicationSent,
} from "../communications-analytics";
import { COMMUNICATIONS_COPY, COMPOSE_COPY, LIFECYCLE_COPY } from "../communications-copy";
import { COMMUNICATIONS_QK } from "../communications-keys";
import { COMMUNICATIONS_HREFS } from "../communications-routes";
import {
  CommunicationAttachmentError,
  DEFAULT_COMMUNICATION_LIMITS,
  attachmentPrecheck,
  deleteCommunication,
  fetchCommunicationComposeContext,
  fetchCommunicationEditor,
  fetchCommunicationPublisherSocieties,
  fetchCommunicationSendResult,
  isAccessDeniedError,
  previewCommunicationSend,
  CommunicationsError,
  resolveCommunicationAudience,
  scheduleCommunication,
  searchCommunicationPeople,
  sendCommunication,
  sendCommunicationNow,
  toCommunicationsError,
  uploadCommunicationAttachment,
  type PickedCommunicationFile,
} from "../communications-service";
import type {
  AudienceIntent,
  AudiencePreview,
  CommunicationAttachment,
  CommunicationComposeOrigin,
  CommunicationEditor,
  CommunicationSociety,
  ComposePeoplePage,
  SendCommunicationInput,
  SendCommunicationResult,
} from "../communications-types";
import { LifecycleConfirmSheet } from "../lifecycle/LifecycleConfirmSheet";
import { ScheduleSheet } from "../lifecycle/ScheduleSheet";
import { scheduleIssueMessage, type CivilDateTime } from "../lifecycle/lifecycle-dates";
import {
  audienceOfIntent,
  commandFailureOf,
  draftAttachmentIds,
  editorToForm,
  intentHasUnavailable,
  saveMicrostate,
} from "../lifecycle/lifecycle-model";
import { useCommunicationDraft } from "../lifecycle/use-communication-draft";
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
import { ComposeFooter } from "./components/ComposeFooter";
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

/**
 * Perché un salvataggio da risolvere non è riuscito (§12). Conflitto, permesso
 * perso e già inviata hanno il loro banner o la loro schermata: qui nessun
 * testo in più. Mai «Salvata» per qualcosa che il server non ha confermato.
 */
function flushNotice(reason: "conflict" | "denied" | "error" | "offline" | "terminal"): Notice | null {
  if (reason === "offline") return { text: LIFECYCLE_COPY.saveOffline, tone: "error" };
  if (reason === "error") return { text: LIFECYCLE_COPY.saveError, tone: "error" };

  return null;
}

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
  const params = useLocalSearchParams<{ clubId?: string; communicationId?: string; origin?: string; step?: string }>();
  const origin: CommunicationComposeOrigin = params.origin === "messages" ? "messages" : "dashboard";
  const clubIdParam = typeof params.clubId === "string" && params.clubId ? params.clubId : null;
  /* DAS-REV-39 §11, §19: con un id il composer riprende una bozza o una programmata esistente. */
  const resumeId = typeof params.communicationId === "string" && params.communicationId ? params.communicationId : null;
  const initialStep: ComposeStep = params.step === "2" ? 2 : 1;
  const { profile } = useSession();
  const actorId = profile?.id ?? "";
  const { current, isLoading: identityLoading } = useDashboardIdentity();
  const leave = useLeaveCompose(origin);
  const insets = useSafeAreaInsets();
  const [picked, setPicked] = useState<string | null>(null);

  useEffect(() => {
    if (!resumeId) {
      trackCommunicationCreateStarted(origin);
    }
  }, [origin, resumeId]);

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

  const society: CommunicationSociety = {
    id: resolution.society.clubId,
    isVerified: resolution.society.isVerified,
    logoUrl: resolution.society.logoUrl,
    name: resolution.society.name,
  };

  if (resumeId) {
    return (
      <ComposeResume
        actorId={actorId}
        communicationId={resumeId}
        initialStep={initialStep}
        key={`${actorId}:${society.id}:${resumeId}`}
        leave={leave}
        origin={origin}
        society={society}
      />
    );
  }

  return (
    <ComposeWizard
      actorId={actorId}
      editing={null}
      initialStep={1}
      key={`${actorId}:${society.id}`}
      leave={leave}
      origin={origin}
      society={society}
    />
  );
}

type ResumeProps = {
  actorId: string;
  communicationId: string;
  initialStep: ComposeStep;
  leave: () => void;
  origin: CommunicationComposeOrigin;
  society: CommunicationSociety;
};

/**
 * Ripresa (DAS-REV-39 §11, §19): il composer si monta con la proiezione del
 * SERVER, non con una copia locale (la bozza è recuperabile da altri device e
 * amministratori, §11). Le gare si mostrano per quello che sono: già inviata →
 * il dettaglio inviato (mai riaperta in modifica, §13); eliminata o fuori
 * ambito → «non disponibile», senza rivelare perché.
 */
function ComposeResume({ actorId, communicationId, initialStep, leave, origin, society }: ResumeProps) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const editor = useQuery({
    gcTime: 0,
    queryFn: () => fetchCommunicationEditor({ clubId: society.id, communicationId }),
    queryKey: COMMUNICATIONS_QK.societyEditor(actorId, society.id, communicationId),
    refetchOnMount: "always",
    refetchOnReconnect: false,
    refetchOnWindowFocus: false,
    /* Solo un errore di rete si ritenta: uno stato reale (inviata, eliminata, fuori ambito) è già la risposta. */
    retry: (count, error) => {
      const code = toCommunicationsError(error).code;

      return (code === "NETWORK" || code === "UNKNOWN") && count < 1;
    },
    staleTime: Infinity,
  });
  const error = editor.error ? toCommunicationsError(editor.error) : null;
  const alreadySent = error?.code === "INVALID_STATE" && error.detail === "sent";

  useEffect(() => {
    if (alreadySent) {
      router.replace(COMMUNICATIONS_HREFS.societyDetail(society.id, communicationId, origin) as never);
    }
  }, [alreadySent, communicationId, origin, router, society.id]);

  useEffect(() => {
    if (editor.data) {
      trackCommunicationDraftResumed(editor.data.status);
    }
  }, [editor.data]);

  if (editor.data) {
    return (
      <ComposeWizard
        actorId={actorId}
        editing={editor.data}
        initialStep={initialStep}
        key={`${actorId}:${society.id}:${editor.data.communicationId}`}
        leave={leave}
        origin={origin}
        society={society}
      />
    );
  }

  if (error && !alreadySent && error.code !== "NETWORK" && error.code !== "UNKNOWN") {
    return (
      <ComposeUnavailable
        body={error.code === "FORBIDDEN" ? undefined : LIFECYCLE_COPY.resumeUnavailableBody}
        onBack={leave}
        title={error.code === "FORBIDDEN" ? undefined : LIFECYCLE_COPY.resumeUnavailableTitle}
      />
    );
  }

  if (error && !alreadySent) {
    return (
      <ComposeUnavailable
        action={{ label: COMPOSE_COPY.retry, onPress: () => void editor.refetch() }}
        body={LIFECYCLE_COPY.resumeLoadError}
        onBack={leave}
        title={LIFECYCLE_COPY.resumeUnavailableTitle}
      />
    );
  }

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

function ComposeUnavailable({
  action,
  body,
  onBack,
  title,
}: {
  action?: { label: string; onPress: () => void };
  body?: string;
  onBack: () => void;
  title?: string;
}) {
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
        {action ? <Button label={action.label} onPress={action.onPress} testID="compose-resume-retry" /> : null}
        <Button label={COMPOSE_COPY.goBack} onPress={onBack} variant="neutralOutline" />
      </View>
    </View>
  );
}

type WizardProps = {
  actorId: string;
  /** Bozza o programmata ripresa dal server (DAS-REV-39 §11, §19); null = nuova comunicazione. */
  editing: CommunicationEditor | null;
  initialStep: ComposeStep;
  leave: () => void;
  origin: CommunicationComposeOrigin;
  society: CommunicationSociety;
};

/** Dove porta il composer quando si chiude da solo (dopo Programma, Elimina bozza, Fine). */
type Exit = { href: string; kind: "replace" } | { kind: "leave" };

/** Una bozza persistente a cui un invio si riferisce (DAS-REV-39 §15). */
type DraftTarget = { communicationId: string; version: number };

function ComposeWizard({ actorId, editing, initialStep, leave, origin, society }: WizardProps) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  const clubId = society.id;
  const contentRef = useRef<ContentStepHandle>(null);

  const [nonce, setNonce] = useState(newInviteSessionNonce);
  const [step, setStep] = useState<ComposeStep>(initialStep);
  /* La proiezione del server con cui si apre il composer: solo il valore iniziale conta. */
  const [initialForm] = useState(() => (editing ? editorToForm(editing) : null));

  // Step 1 (§10-§12)
  const [title, setTitle] = useState(initialForm?.title ?? "");
  const [body, setBody] = useState(initialForm?.body ?? "");
  const [showErrors, setShowErrors] = useState(false);
  const [serverError, setServerError] = useState<{ field: "body" | "title"; message: string } | null>(null);
  const [attachments, setAttachments] = useState<ComposeAttachment[]>(initialForm?.attachments ?? []);
  const [attachmentsNotice, setAttachmentsNotice] = useState<string | null>(null);
  const [shareable, setShareable] = useState(initialForm?.shareable ?? false);

  // Step 2 (§13-§16)
  const [intent, setIntent] = useState<AudienceIntent>(initialForm?.intent ?? EMPTY_INTENT);
  const [search, setSearch] = useState("");
  const [audienceNotice, setAudienceNotice] = useState<string | null>(null);
  const [appliedPreview, setAppliedPreview] = useState<AudiencePreview | null>(null);

  // Step 3 e comando (§17-§21)
  const [confirmed, setConfirmed] = useState<AudiencePreview | null>(null);
  const [summaryNotice, setSummaryNotice] = useState<Notice | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [phase, setPhase] = useState<Phase>("idle");
  const [pendingInput, setPendingInput] = useState<SendCommunicationInput | null>(null);
  const [pendingDraft, setPendingDraft] = useState<DraftTarget | null>(null);
  const [revokedBySend, setRevokedBySend] = useState(false);
  const [done, setDone] = useState<string | null>(null);

  // Bozza persistente (DAS-REV-39)
  const [topNotice, setTopNotice] = useState<Notice | null>(null);
  const [advancing, setAdvancing] = useState(false);
  const [reloading, setReloading] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [scheduleError, setScheduleError] = useState<string | null>(null);
  const [scheduling, setScheduling] = useState(false);
  const [exit, setExit] = useState<Exit | null>(null);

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

  /* DAS-REV-39 §2 (decisione 2-3): la bozza persistente c'è solo con `can_draft`
     (o riprendendo una già esistente). Senza, nulla di quanto segue è attivo:
     il composer è quello della 37. */
  const draftEnabled = editing !== null || context.data?.canDraft === true;
  const isScheduledEdit = editing?.status === "scheduled";
  const draft = useCommunicationDraft({
    actorId,
    clubId,
    enabled: draftEnabled,
    fields: {
      attachmentIds: draftAttachmentIds(attachments),
      audience: audienceOfIntent(intent),
      body,
      shareable,
      title,
    },
    initial: editing,
    origin,
  });
  const saver = draft.snapshot;
  const draftBlocked = draftEnabled && (saver.status === "conflict" || saver.status === "terminal" || saver.status === "denied");
  const canSchedule = draftEnabled && !isScheduledEdit && !!context.data?.timezone;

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
     risposta. Aggiustato durante il render, non in un effetto.
     DAS-REV-39 §11, §14: con una bozza persistente NON si tolgono in silenzio
     (la definizione memorizzata è l'intenzione dell'utente): si segnalano e
     resta «Rimuovi», che l'utente sceglie; finché ci sono, non si continua. */
  const freshPreview = preview.data && !preview.isPlaceholderData ? preview.data : null;

  if (freshPreview && freshPreview !== appliedPreview) {
    setAppliedPreview(freshPreview);

    const cleaned = withoutUnavailable(intent, freshPreview);

    if (cleaned !== intent && !draftEnabled) {
      setIntent(cleaned);
      setAudienceNotice(unavailableNotice(freshPreview));
    }
  }

  const unavailableInDraft = draftEnabled && !!freshPreview && intentHasUnavailable(intent, freshPreview) ? freshPreview : null;

  const deniedByRead = [context.error, people.error, preview.error].some(
    (error) => error && toCommunicationsError(error).code === "FORBIDDEN",
  );
  const revoked = deniedByRead || revokedBySend || (draftEnabled && saver.status === "denied");

  /* §7: perdita totale → via i dati organizzativi del composer. */
  useEffect(() => {
    if (revoked) {
      queryClient.removeQueries({ queryKey: COMMUNICATIONS_QK.compose(actorId, clubId) });
    }
  }, [actorId, clubId, queryClient, revoked]);

  // ── Uscita (§9) ───────────────────────────────────────────────────────────

  const busy = phase === "checking" || phase === "sending" || phase === "verifying" || advancing;

  /* §19: una programmata torna alla sua gestione, non al Centro. Senza stack
     (apertura da link) si va al dettaglio. */
  const leaveWizard = () => {
    if (editing?.status === "scheduled" && !router.canGoBack()) {
      router.replace(COMMUNICATIONS_HREFS.societyDetail(clubId, editing.communicationId, origin) as never);

      return;
    }

    leave();
  };

  /* DAS-REV-39 §3.1, §12: con la bozza persistente ciò che il server ha confermato
     non va mai annunciato come perso; si protegge solo il lavoro non ancora salvato
     (pending, offline, conflitto). Senza bozza resta il guard della 37. */
  const unsavedWork = draftEnabled
    ? /* Un file ancora in caricamento o fallito non è nella bozza: è lavoro da proteggere. */
      saver.unsaved || attachments.some((attachment) => attachment.status !== "ready")
    : hasMeaningfulDraft({ attachments: attachments.length, body, intent, shareable, title });

  const saveAndLeave = async () => {
    const saved = await draft.flush();

    if (saved.ok) {
      setExit({ kind: "leave" });
    } else {
      setTopNotice(flushNotice(saved.reason));
    }
  };

  const requestExit = useUnsavedChangesGuard({
    /* Con esito da verificare l'intento è già conservato: uscire non perde
       nulla e il dialogo «modifiche perse» sarebbe falso. */
    isDirty: done === null && exit === null && !revoked && phase !== "uncertain" && unsavedWork,
    isSaving: busy,
    onLeave: leaveWizard,
    onSaveAndLeave:
      draftEnabled && !draftBlocked && saver.unsaved && done === null ? () => void saveAndLeave() : undefined,
  });

  /* Il guard si aggiorna prima di questi effetti (stesso commit): la replace
     verso il dettaglio non chiede conferma. Il riepilogo esce dallo stack:
     non resta una schermata capace di reinviare (§5). */
  useEffect(() => {
    if (done) {
      router.replace(COMMUNICATIONS_HREFS.societyDetail(clubId, done, origin, true) as never);
    }
  }, [clubId, done, origin, router]);

  /* Uscite decise dal composer stesso (Programma, Elimina bozza, Fine): lo stato
     `exit` aggiorna il guard prima della navigazione. `leaveRef` evita di rieseguire
     l'effetto a ogni render, perché `leaveWizard` cambia identità. */
  const leaveRef = useRef(leaveWizard);

  useEffect(() => {
    leaveRef.current = leaveWizard;
  });

  useEffect(() => {
    if (exit?.kind === "replace") {
      router.replace(exit.href as never);
    } else if (exit?.kind === "leave") {
      leaveRef.current();
    }
  }, [exit, router]);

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
    /* §13: con un conflitto aperto non si impegna una versione obsoleta. */
    if (draftBlocked) {
      return;
    }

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
  const canContinueAudience =
    hasAnySelection(intent) && !previewPending && !previewFailed && liveCount > 0 && !unavailableInDraft && !draftBlocked;
  const audienceHint = previewPending
    ? COMPOSE_COPY.continueWaitsPreview
    : unavailableInDraft
      ? LIFECYCLE_COPY.resumeNeedsReview
      : canContinueAudience
        ? undefined
        : COMPOSE_COPY.continueNeedsRecipients;
  /* Bozza ripresa con elementi non più disponibili (§11, §14): avviso + «Rimuovi». */
  const reviewNotice = unavailableInDraft ? LIFECYCLE_COPY.resumeNeedsReview : null;

  const changeIntent = (next: AudienceIntent) => {
    setIntent(next);
    setAudienceNotice(null);
  };

  const continueFromAudience = async () => {
    if (!canContinueAudience || !preview.data || busy) {
      return;
    }

    if (!draftEnabled) {
      trackCommunicationCreateStepCompleted(origin, 2);
      setConfirmed(preview.data);
      setSummaryNotice(null);
      setStep(3);

      return;
    }

    /* §12: si avanza al riepilogo impegnativo solo dopo aver risolto la coda di
       salvataggio; il riepilogo mostra la definizione SALVATA, risolta dal server. */
    setAdvancing(true);
    setTopNotice(null);

    try {
      const saved = await draft.flush();

      if (!saved.ok || !saved.communicationId) {
        setTopNotice(saved.ok ? { text: LIFECYCLE_COPY.saveError, tone: "error" } : flushNotice(saved.reason));

        return;
      }

      const summary = await previewCommunicationSend({ clubId, communicationId: saved.communicationId });

      trackCommunicationCreateStepCompleted(origin, 2);
      setConfirmed(summary);
      setSummaryNotice(null);
      setStep(3);
    } catch (raw) {
      handleDraftCommandError(toCommunicationsError(raw), "audience");
    } finally {
      setAdvancing(false);
    }
  };

  // ── Bozza persistente: esiti di comando (§13, §18) ────────────────────────

  /**
   * Un comando sulla bozza ha trovato lo stato reale del server. Conflitto,
   * già inviata, eliminata o permesso perso fermano l'autosave e si mostrano
   * (banner o schermata); il resto è un errore locale, mai un successo finto.
   */
  const handleDraftCommandError = (error: CommunicationsError, from: "audience" | "summary") => {
    const failure = commandFailureOf(error);

    switch (failure.kind) {
      case "conflict":
      case "sent":
      case "deleted":
      case "unavailable":
      case "state":
      case "revoked":
        draft.report(error);
        break;
      case "audience_empty":
        setConfirmed(null);
        setAudienceNotice(LIFECYCLE_COPY.noRecipients);
        setStep(2);
        break;
      case "audience_unavailable":
        setConfirmed(null);
        setAudienceNotice(LIFECYCLE_COPY.audienceUnavailable);
        setStep(2);
        break;
      default: {
        const text = error.code === "NETWORK" ? COMPOSE_COPY.offline : COMPOSE_COPY.previewError;

        if (from === "summary") {
          setSummaryNotice({ text, tone: "error" });
        } else {
          setTopNotice({ text, tone: "error" });
        }
      }
    }
  };

  // ── Step 3 e comando ──────────────────────────────────────────────────────

  const readyIds = readyAttachmentIds(attachments);

  const applyAudienceChange = (fresh: AudiencePreview) => {
    trackCommunicationAudienceChanged(origin);

    /* Bozza persistente: un elemento non più disponibile non si toglie qui in
       silenzio, si rivede nello step Destinatari (§11, §14). Altrimenti basta
       il riepilogo aggiornato, da riconfermare (§15). */
    if (draftEnabled && (fresh.unavailablePersonIds.length > 0 || fresh.unavailableTeamIds.length > 0)) {
      setConfirmed(null);
      setSheetOpen(false);
      setStep(2);

      return;
    }

    if (!draftEnabled) {
      setIntent((previous) => withoutUnavailable(previous, fresh));
    }

    setConfirmed(fresh);
    setSummaryNotice({
      text: fresh.recipientCount === 0 ? COMPOSE_COPY.audienceEmpty : COMPOSE_COPY.audienceChanged,
      tone: "info",
    });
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
    setPendingDraft(null);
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

  const submit = async (input: SendCommunicationInput, target: DraftTarget | null) => {
    setPhase("sending");
    setPendingInput(input);
    setPendingDraft(target);
    void savePendingSend(actorId, { clubId, operationKey: input.operationKey });
    trackCommunicationSendStarted({
      audienceType: audienceTypeOf(input.intent),
      hasAttachments: input.attachmentIds.length > 0,
      shareable: input.shareable,
      source: origin,
    });

    let result: SendCommunicationResult;

    try {
      /* Bozza persistente: invio della versione SALVATA con la sua conferma (§15).
         Senza bozza: il comando della 37, invariato. */
      result = target
        ? await sendCommunicationNow({
            audienceToken: input.audienceToken,
            clubId,
            communicationId: target.communicationId,
            expectedVersion: target.version,
            operationKey: input.operationKey,
            source: origin,
          })
        : await sendCommunication(input);
    } catch (raw) {
      const error = toCommunicationsError(raw);
      const lifecycle = commandFailureOf(error);

      /* Stati reali del lifecycle (§13, §18): il server ha risposto, non è un esito incerto.
         Solo con bozza persistente: senza, gli errori seguono la 37 invariata (decisione 3). */
      if (
        target &&
        (lifecycle.kind === "conflict" ||
        lifecycle.kind === "sent" ||
        lifecycle.kind === "deleted" ||
        lifecycle.kind === "unavailable" ||
        lifecycle.kind === "state" ||
        lifecycle.kind === "audience_unavailable")
      ) {
        trackCommunicationSendFailed(origin, lifecycle.kind);
        void clearPendingSend(actorId);
        setPhase("idle");
        setPendingInput(null);
        setPendingDraft(null);
        setSheetOpen(false);
        handleDraftCommandError(error, "summary");

        return;
      }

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
      setPendingDraft(null);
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
      setPendingDraft(null);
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

    if (draftBlocked) {
      return;
    }

    if (phase === "uncertain" && pendingInput) {
      /* Stessa chiave, stesso intento: idempotente (§21). */
      setSummaryNotice(null);
      await submit(pendingInput, pendingDraft);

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
      if (draftEnabled) {
        /* §12, §15: prima la coda di salvataggio, poi l'anteprima della versione salvata. */
        const saved = await draft.flush();

        if (!saved.ok || !saved.communicationId) {
          setPhase("idle");
          setSummaryNotice(saved.ok ? { text: LIFECYCLE_COPY.saveError, tone: "error" } : flushNotice(saved.reason));

          return;
        }

        fresh = await previewCommunicationSend({ clubId, communicationId: saved.communicationId });
      } else {
        fresh = await queryClient.fetchQuery({
          queryFn: () => resolveCommunicationAudience(clubId, sendIntent),
          queryKey: COMMUNICATIONS_QK.composePreview(actorId, clubId, sendIntent),
          staleTime: 0,
        });
      }
    } catch (raw) {
      const error = toCommunicationsError(raw);

      setPhase("idle");

      if (error.code === "FORBIDDEN") {
        setRevokedBySend(true);
      } else if (draftEnabled && commandFailureOf(error).kind !== "uncertain") {
        handleDraftCommandError(error, "summary");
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

    /* La bozza a cui si riferisce l'invio: id e versione che il server ha confermato (§15). */
    const target: DraftTarget | null =
      draftEnabled && saver.communicationId !== null && saver.version !== null
        ? { communicationId: saver.communicationId, version: saver.version }
        : null;

    void submit(
      {
        attachmentIds: readyIds,
        audienceToken: confirmed.token,
        body: cleanBody(body),
        clubId,
        intent: sendIntent,
        operationKey: operationKeyOf(
          nonce,
          sendSignature({ attachmentIds: readyIds, body, clubId, intent: sendIntent, shareable, title, token: confirmed.token }) +
            (target ? `|${target.communicationId}|${target.version}` : ""),
        ),
        shareable,
        source: origin,
        title: cleanTitle(title),
      },
      target,
    );
  };

  // ── Programma invio (§15, §16; screen 04, 05) ─────────────────────────────

  const policy = context.data?.schedulePolicy ?? { maxHorizonDays: 0, minLeadMinutes: 0 };

  const openSchedule = async () => {
    if (busy || draftBlocked || !canSchedule || done) {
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

    setAdvancing(true);
    setSummaryNotice(null);

    const saved = await draft.flush();

    setAdvancing(false);

    if (!saved.ok) {
      setSummaryNotice(flushNotice(saved.reason));

      return;
    }

    trackCommunicationScheduleOpened(false);
    setScheduleError(null);
    setScheduleOpen(true);
  };

  const submitSchedule = async (value: CivilDateTime) => {
    const timezone = context.data?.timezone;

    if (scheduling || !timezone) {
      return;
    }

    setScheduling(true);
    setScheduleError(null);

    try {
      /* QA-024: la programmazione porta la versione che il server ha confermato, mai
         un contenuto ancora in volo o locale. */
      const saved = await draft.flush();

      if (!saved.ok || !saved.communicationId || saved.version === null) {
        setScheduleError(saved.ok ? LIFECYCLE_COPY.saveError : (flushNotice(saved.reason)?.text ?? LIFECYCLE_COPY.saveBlocked));

        return;
      }

      const result = await scheduleCommunication({
        clubId,
        communicationId: saved.communicationId,
        expectedVersion: saved.version,
        localDate: value.date,
        localTime: value.time,
        operationKey: operationKeyOf(
          nonce,
          JSON.stringify(["schedule", saved.communicationId, saved.version, value.date, value.time, timezone]),
        ),
        timezone,
      });

      trackCommunicationScheduled({ ambiguous: result.ambiguous, reschedule: false });
      draft.adopt(result);
      void queryClient.invalidateQueries({ queryKey: COMMUNICATIONS_QK.society(actorId, clubId) });
      showToast({
        id: "communication-scheduled",
        message: result.ambiguous ? LIFECYCLE_COPY.scheduleAmbiguous : LIFECYCLE_COPY.scheduled,
      });
      setScheduleOpen(false);
      /* Il composer cede il posto al dettaglio della programmata (screen 06), senza success screen. */
      setExit({ href: COMMUNICATIONS_HREFS.societyDetail(clubId, result.communicationId, origin), kind: "replace" });
    } catch (raw) {
      const error = toCommunicationsError(raw);
      const failure = commandFailureOf(error);

      switch (failure.kind) {
        case "schedule":
          /* §16: errore inline, campi conservati; il server ha deciso. */
          trackCommunicationScheduleFailed(failure.reason);
          setScheduleError(scheduleIssueMessage(failure.reason, policy));
          break;
        case "uncertain":
          /* Esito incerto: stessa chiave al prossimo tentativo, nessun secondo job. */
          setScheduleError(LIFECYCLE_COPY.scheduleFailedGeneric);
          break;
        case "audience_empty":
        case "audience_unavailable":
          setScheduleOpen(false);
          handleDraftCommandError(error, "summary");
          break;
        case "content": {
          const content = sendFailureOf(error);

          setScheduleOpen(false);

          if (content.kind === "content") {
            setServerError({ field: content.field, message: content.message });
          }

          setStep(1);
          break;
        }
        case "attachment": {
          const rejected = rejectedAttachmentId(error);

          setScheduleOpen(false);

          if (rejected) {
            updateAttachment(rejected, { error: COMPOSE_COPY.attachmentFailed, status: "error", uploaded: null });
          }

          setAttachmentsNotice(COMPOSE_COPY.attachmentsFix);
          setStep(1);
          break;
        }
        default:
          setScheduleOpen(false);
          handleDraftCommandError(error, "summary");
      }
    } finally {
      setScheduling(false);
    }
  };

  // ── Elimina bozza (§11) ───────────────────────────────────────────────────

  const canDeleteDraft =
    draftEnabled && !isScheduledEdit && saver.communicationId !== null && saver.status !== "terminal" && saver.status !== "denied";

  const confirmDeleteDraft = async () => {
    if (deleting || saver.communicationId === null || saver.version === null) {
      return;
    }

    setDeleting(true);

    /* Nessun autosave in volo o in arrivo: la versione è quella vera e la
       delete non si scontra con il nostro stesso salvataggio (§13). */
    const settled = await draft.settle();

    if (settled.communicationId === null || settled.version === null) {
      draft.resume();
      setDeleting(false);

      return;
    }

    try {
      await deleteCommunication({ clubId, communicationId: settled.communicationId, expectedVersion: settled.version });
      trackCommunicationPresendDeleted("draft");
      /* Nessun autosave deve ricreare ciò che è stato eliminato. */
      draft.report(new CommunicationsError("INVALID_STATE", "deleted", "deleted"));
      void queryClient.invalidateQueries({ queryKey: COMMUNICATIONS_QK.society(actorId, clubId) });
      showToast({ id: "communication-draft-deleted", message: LIFECYCLE_COPY.draftDeleted });
      setDeleteOpen(false);
      setExit({ kind: "leave" });
    } catch (raw) {
      const error = toCommunicationsError(raw);
      const failure = commandFailureOf(error);

      setDeleteOpen(false);

      if (failure.kind === "uncertain") {
        setTopNotice({ text: LIFECYCLE_COPY.commandFailed, tone: "error" });
        draft.resume();
      } else {
        draft.report(error);
      }
    } finally {
      setDeleting(false);
    }
  };

  // ── Conflitto: Ricarica (§13, screen 03) ──────────────────────────────────

  /** Il form torna a ciò che il server ha adesso; l'autosave riparte da quella versione. */
  const applyEditor = (editor: CommunicationEditor) => {
    const next = editorToForm(editor);

    setTitle(next.title);
    setBody(next.body);
    setAttachments(next.attachments);
    setShareable(next.shareable);
    setIntent(next.intent);
    setConfirmed(null);
    setStep(1);
    setServerError(null);
    setAttachmentsNotice(null);
    setAudienceNotice(null);
    setSummaryNotice(null);
    setTopNotice(null);
    setAppliedPreview(null);
    setPhase("idle");
    setSheetOpen(false);
    draft.adopt(editor);
  };

  const performReload = async () => {
    if (saver.communicationId === null) {
      return;
    }

    setReloading(true);

    try {
      applyEditor(await fetchCommunicationEditor({ clubId, communicationId: saver.communicationId }));
    } catch (raw) {
      const error = toCommunicationsError(raw);
      const failure = commandFailureOf(error);

      if (failure.kind === "uncertain") {
        setTopNotice({ text: LIFECYCLE_COPY.conflictReloadFailed, tone: "error" });
      } else {
        draft.report(error);
      }
    } finally {
      setReloading(false);
    }
  };

  /**
   * «Ricarica» non butta il lavoro locale senza guard (§13): se c'è testo non
   * salvato lo si dice, e si può copiarlo prima di sostituirlo. Mai «Sovrascrivi
   * comunque»: l'unica strada è la versione corrente del server.
   */
  const reload = () => {
    if (reloading) {
      return;
    }

    if (!saver.unsaved) {
      void performReload();

      return;
    }

    Alert.alert(LIFECYCLE_COPY.conflictConfirmTitle, LIFECYCLE_COPY.conflictConfirmBody, [
      { style: "cancel", text: LIFECYCLE_COPY.scheduleCancel },
      {
        onPress: () => {
          void (async () => {
            try {
              const { setStringAsync } = await import("expo-clipboard");

              await setStringAsync([cleanTitle(title), cleanBody(body)].filter(Boolean).join("\n\n"));
            } catch {
              // Senza appunti si ricarica comunque: il testo è già mostrato a chi legge.
            }

            await performReload();
          })();
        },
        text: LIFECYCLE_COPY.conflictCopyAndReload,
      },
      { onPress: () => void performReload(), style: "destructive", text: LIFECYCLE_COPY.conflictReload },
    ]);
  };

  /** Fine su una programmata (§19): niente di nuovo da inviare, si torna alla sua gestione. */
  const finishEditing = async () => {
    if (busy || draftBlocked) {
      return;
    }

    setAdvancing(true);

    const saved = await draft.flush();

    setAdvancing(false);

    if (saved.ok) {
      setExit({ kind: "leave" });
    } else {
      setSummaryNotice(flushNotice(saved.reason));
    }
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

  /* Banner della bozza persistente (DAS-REV-39 §13, screen 03): conflitto con
     «Ricarica», oppure l'oggetto è già inviato/eliminato. L'input locale resta
     dov'è finché l'utente non sceglie. */
  const micro = draftEnabled ? saveMicrostate(saver.status) : null;
  const terminalText =
    saver.terminalReason === "sent"
      ? saver.unsaved
        ? LIFECYCLE_COPY.alreadySentLocal
        : LIFECYCLE_COPY.alreadySent
      : saver.terminalReason === "deleted"
        ? LIFECYCLE_COPY.alreadyDeleted
        : LIFECYCLE_COPY.changedElsewhere;
  const banner = !draftEnabled ? null : saver.status === "conflict" ? (
    <ComposeNotice
      action={{
        busy: reloading,
        label: reloading ? LIFECYCLE_COPY.conflictReloading : LIFECYCLE_COPY.conflictReload,
        onPress: reload,
        testID: "compose-conflict-reload",
      }}
      testID="compose-conflict-banner"
      text={LIFECYCLE_COPY.conflictBody}
      tone="info"
    />
  ) : saver.status === "terminal" ? (
    <ComposeNotice
      action={
        saver.terminalReason === "sent" && saver.communicationId
          ? {
              label: LIFECYCLE_COPY.openSent,
              onPress: () =>
                router.replace(COMMUNICATIONS_HREFS.societyDetail(clubId, saver.communicationId as string, origin) as never),
              testID: "compose-terminal-open",
            }
          : null
      }
      testID="compose-terminal-banner"
      text={terminalText}
      tone="error"
    />
  ) : null;
  const headerTitle = step === 1 && isScheduledEdit ? LIFECYCLE_COPY.editTitle : STEP_TITLES[step];

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <ComposeHeader
        onLeading={goBack}
        onMenu={canDeleteDraft ? () => setMenuOpen(true) : null}
        saveState={
          micro
            ? { onRetry: micro.retry ? () => void draft.flush() : null, text: micro.text, tone: micro.tone }
            : null
        }
        society={society}
        step={step}
        title={headerTitle}
      />

      {banner || topNotice ? (
        <View style={styles.banners}>
          {banner}
          {topNotice ? <ComposeNotice testID="compose-top-notice" text={topNotice.text} tone={topNotice.tone} /> : null}
        </View>
      ) : null}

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
              notice={audienceNotice ?? reviewNotice ?? (previewFailed ? COMPOSE_COPY.previewError : null)}
              noticeAction={
                reviewNotice && !audienceNotice && unavailableInDraft
                  ? {
                      label: LIFECYCLE_COPY.removeUnavailable,
                      onPress: () => changeIntent(withoutUnavailable(intent, unavailableInDraft)),
                    }
                  : null
              }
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
          <ComposeFooter
            disabled={context.isPending || draftBlocked}
            label={COMPOSE_COPY.continue}
            onPress={continueFromContent}
            testID="compose-continue"
          />
        ) : null}

        {step === 2 ? (
          <ComposeFooter
            counter={audienceCounter}
            disabled={!canContinueAudience || advancing}
            hint={audienceHint}
            label={COMPOSE_COPY.continue}
            loading={advancing}
            onPress={() => void continueFromAudience()}
            testID="compose-continue"
          />
        ) : null}

        {step === 3 ? (
          confirmed && confirmed.recipientCount === 0 ? (
            <ComposeFooter label={COMPOSE_COPY.editRecipients} onPress={() => setStep(2)} testID="compose-edit-recipients" />
          ) : isScheduledEdit ? (
            <ComposeFooter
              disabled={busy || draftBlocked}
              label={LIFECYCLE_COPY.doneEditing}
              loading={advancing}
              onPress={() => void finishEditing()}
              testID="compose-done"
            />
          ) : (
            <ComposeFooter
              disabled={busy || done !== null || draftBlocked}
              label={phase === "uncertain" ? COMPOSE_COPY.retry : COMPOSE_COPY.send}
              loading={phase === "checking" || (phase === "verifying" && !sheetOpen)}
              onPress={() => void onSendPress()}
              secondary={
                canSchedule
                  ? {
                      disabled: busy || done !== null || draftBlocked || phase === "uncertain",
                      label: LIFECYCLE_COPY.scheduleSend,
                      onPress: () => void openSchedule(),
                      testID: "compose-schedule",
                    }
                  : null
              }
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

      {canSchedule ? (
        <ScheduleSheet
          error={scheduleError}
          initial={null}
          mode="schedule"
          onCancel={() => setScheduleOpen(false)}
          onChange={() => setScheduleError(null)}
          onSubmit={(value) => void submitSchedule(value)}
          policy={policy}
          submitting={scheduling}
          timezone={context.data?.timezone ?? ""}
          visible={scheduleOpen}
        />
      ) : null}

      {canDeleteDraft ? (
        <>
          <ActionSheet
            accessibilityLabel={LIFECYCLE_COPY.menuLabel}
            actions={[
              {
                destructive: true,
                icon: "trash-outline",
                id: "delete-draft",
                label: LIFECYCLE_COPY.deleteDraft,
                onPress: () => setDeleteOpen(true),
              },
            ]}
            cancelLabel={LIFECYCLE_COPY.scheduleCancel}
            onClose={() => setMenuOpen(false)}
            showGrabber
            visible={menuOpen}
          />

          <LifecycleConfirmSheet
            body={LIFECYCLE_COPY.deleteDraftBody}
            busy={deleting}
            confirmLabel={LIFECYCLE_COPY.deleteDraft}
            destructive
            onCancel={() => setDeleteOpen(false)}
            onConfirm={() => void confirmDeleteDraft()}
            testID="compose-delete-draft-sheet"
            title={LIFECYCLE_COPY.deleteDraftTitle}
            visible={deleteOpen}
          />
        </>
      ) : null}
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
  banners: {
    gap: spacing[8],
    paddingBottom: spacing[8],
    paddingHorizontal: spacing[20],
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
