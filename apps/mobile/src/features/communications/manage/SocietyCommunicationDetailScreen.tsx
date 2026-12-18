/**
 * Dettaglio amministrativo (DAS-REV-36 §20; screen 04).
 *
 * Stessa `communicationId` del dettaglio personale, proiezione diversa e
 * cache diversa (§11). Riepiloghi compatti — Destinatari, Letture X di Y,
 * Condivisione — poi Contenuto e Allegati. Letture compare solo se il server
 * la restituisce (`communications_reads_view` sull'intero ambito): mai uno 0
 * di ripiego.
 *
 * DAS-REV-38 §9: la SOLA riga Letture ha un chevron e apre Stato lettura
 * (`manage/CommunicationReadStatusScreen`); proprio perché esiste solo con la
 * capability nominativa, non porta mai a una route negata. Destinatari e
 * Condivisione restano informative: nessun chevron, nessun tap, nessun toggle
 * sulla policy di un avviso già inviato.
 *
 * Aprire questa pagina non scrive read_at, nemmeno se l'actor è anche
 * destinatario (§17, QA-028); non c'è un ripiego silenzioso sul dettaglio
 * personale quando l'accesso amministrativo manca (§10). Focalizzato, senza
 * bottom navigation (screen 04).
 *
 * DAS-REV-37 §5, §22: è anche l'esito di un invio (`?sent=1`, screen 07).
 * Il composer si è sostituito con questa pagina, quindi il back torna
 * all'origine (Centro o Messaggi) senza un riepilogo capace di reinviare.
 * Se dopo il commit l'accesso amministrativo manca, la pagina dice che
 * l'invio è avvenuto — mai un invio fallito — e non apre la copia personale,
 * che segnerebbe una lettura involontaria.
 */
import { useCallback, useEffect, useRef } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { colors, radius, sizes, spacing } from "../../../theme/tokens";
import { AppText, Button, Skeleton } from "../../../ui";
import { useSession } from "../../auth/use-session";
import { useRefetchOnActive } from "../../blocking/use-refetch-on-active";
import { trackSocietyCommunicationDetailOpened } from "../communications-analytics";
import { COMMUNICATIONS_COPY, READ_SHARE_COPY } from "../communications-copy";
import { COMMUNICATIONS_QK } from "../communications-keys";
import { formatSentLabel, peopleLabel, readsSummary, sharingLabel } from "../communications-presentation";
import { COMMUNICATIONS_HREFS } from "../communications-routes";
import { fetchSocietyCommunication, isAccessDeniedError } from "../communications-service";
import { CommunicationAttachments, CommunicationBody } from "../components/CommunicationContent";
import { CommunicationPublisher } from "../components/CommunicationPublisher";

type Props = {
  communicationId: string;
};

function SummaryRow({
  icon,
  label,
  onPress,
  showDivider,
  testID,
  values,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  /** Solo Letture (§9): con onPress la riga diventa un bottone con chevron. */
  onPress?: () => void;
  showDivider: boolean;
  testID: string;
  values: string[];
}) {
  const content = (
    <>
      <Ionicons color={colors.textNeutralMuted} name={icon} size={20} />
      <AppText color="neutralMuted" style={styles.summaryLabel} variant="bodySm">
        {label}
      </AppText>
      <View style={styles.summaryValues}>
        {values.map((value, index) => (
          <AppText
            color={index === 0 ? "neutral" : "neutralMuted"}
            key={value}
            style={styles.summaryValue}
            variant={index === 0 ? "metaStrong" : "meta"}
          >
            {value}
          </AppText>
        ))}
      </View>
    </>
  );
  const rowStyle = [styles.summaryRow, showDivider ? styles.summaryDivider : null];
  const accessibilityLabel = `${label}: ${values.join(", ")}`;

  if (!onPress) {
    return (
      <View accessible accessibilityLabel={accessibilityLabel} style={rowStyle} testID={testID}>
        {content}
      </View>
    );
  }

  return (
    <Pressable
      accessibilityHint={READ_SHARE_COPY.openReadStatus}
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [rowStyle, pressed ? styles.summaryPressed : null]}
      testID={testID}
    >
      {content}
      <Ionicons color={colors.textNeutralMuted} name="chevron-forward" size={18} />
    </Pressable>
  );
}

export function SocietyCommunicationDetailScreen({ communicationId }: Props) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const params = useLocalSearchParams<{ clubId?: string; origin?: string; sent?: string }>();
  const clubId = typeof params.clubId === "string" ? params.clubId : "";
  const fromMessages = params.origin === "messages";
  const justSent = params.sent === "1";
  const { profile } = useSession();
  const actorId = profile?.id ?? "";

  const detail = useQuery({
    enabled: !!actorId && !!clubId && !!communicationId,
    queryFn: () => fetchSocietyCommunication({ clubId, communicationId }),
    queryKey: COMMUNICATIONS_QK.societyDetail(actorId, clubId, communicationId),
    retry: (count, error) => !isAccessDeniedError(error) && count < 1,
  });

  const data = detail.data ?? null;
  const denied = !clubId || isAccessDeniedError(detail.error);
  const { refetch } = detail;

  /* §23: le letture di altri destinatari non viaggiano in realtime verso
     l'amministratore: si rileggono al ritorno sulla pagina e in foreground. */
  const focusedOnce = useRef(false);
  /* useCallback necessario: useFocusEffect riesegue a ogni nuova identità. */
  useFocusEffect(
    useCallback(() => {
      if (!focusedOnce.current) {
        focusedOnce.current = true;
        return;
      }
      void refetch();
    }, [refetch]),
  );
  useRefetchOnActive(() => {
    void refetch();
  });

  /* §10, QA-047: accesso perso → via il dettaglio in cache; il Centro si
     rivalida da solo al prossimo caricamento. */
  useEffect(() => {
    if (denied && actorId && clubId) {
      queryClient.removeQueries({
        exact: true,
        queryKey: COMMUNICATIONS_QK.societyDetail(actorId, clubId, communicationId),
      });
    }
  }, [actorId, clubId, communicationId, denied, queryClient]);

  const tracked = useRef(false);
  useEffect(() => {
    if (data && !tracked.current) {
      tracked.current = true;
      trackSocietyCommunicationDetailOpened(data.readCount !== null);
    }
  }, [data]);

  const goBack = () => {
    if (router.canGoBack()) {
      router.back();
      return;
    }
    router.replace((fromMessages ? COMMUNICATIONS_HREFS.messages() : COMMUNICATIONS_HREFS.center()) as never);
  };

  const summaries = data
    ? [
        {
          icon: "people-outline" as const,
          label: COMMUNICATIONS_COPY.recipientsLabel,
          testID: "society-communication-recipients",
          values: [data.audienceLabel.trim(), peopleLabel(data.recipientCount)].filter(Boolean),
        },
        ...(data.readCount !== null
          ? [
              {
                icon: "eye-outline" as const,
                label: COMMUNICATIONS_COPY.readsLabel,
                onPress: () => router.push(COMMUNICATIONS_HREFS.readStatus(clubId, communicationId) as never),
                testID: "society-communication-reads",
                values: [readsSummary(data.readCount, data.recipientCount)],
              },
            ]
          : []),
        {
          icon: "share-social-outline" as const,
          label: COMMUNICATIONS_COPY.sharingLabel,
          testID: "society-communication-sharing",
          values: [sharingLabel(data.shareable)],
        },
      ]
    : [];

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <View style={styles.bar}>
        <Pressable
          accessibilityLabel={COMMUNICATIONS_COPY.back}
          accessibilityRole="button"
          hitSlop={8}
          onPress={goBack}
          style={styles.back}
          testID="society-communication-back"
        >
          <Ionicons color={colors.textNeutral} name="arrow-back" size={22} />
        </Pressable>
      </View>

      {denied ? (
        <View style={styles.state} testID="society-communication-unavailable">
          <AppText color="neutral" style={styles.centered} variant="titleMd">
            {justSent ? COMMUNICATIONS_COPY.sentToast : COMMUNICATIONS_COPY.unavailableTitle}
          </AppText>
          <AppText color="neutralMuted" style={styles.centered} variant="bodySm">
            {justSent ? COMMUNICATIONS_COPY.sentNoAccessBody : COMMUNICATIONS_COPY.centerNotAuthorizedBody}
          </AppText>
          <Button
            label={fromMessages ? COMMUNICATIONS_COPY.backToMessagesCta : COMMUNICATIONS_COPY.backToDashboard}
            onPress={() => router.replace((fromMessages ? COMMUNICATIONS_HREFS.messages() : "/(tabs)/dashboard") as never)}
            style={styles.stateAction}
            variant="secondary"
          />
        </View>
      ) : !data && detail.isError ? (
        <View accessibilityLiveRegion="polite" style={styles.state} testID="society-communication-error">
          <AppText color="neutral" style={styles.centered} variant="bodyLg">
            {COMMUNICATIONS_COPY.detailLoadError}
          </AppText>
          <Button
            label={COMMUNICATIONS_COPY.retry}
            onPress={() => void detail.refetch()}
            style={styles.stateAction}
            variant="primary"
          />
        </View>
      ) : !data ? (
        <View accessibilityLabel="Caricamento comunicazione" style={styles.content} testID="society-communication-loading">
          <Skeleton.Row style={styles.skeletonShort} />
          <Skeleton.Row style={styles.skeletonTitle} />
          <Skeleton.Row style={styles.skeletonCard} />
          <Skeleton.Row />
          <Skeleton.Row />
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + spacing[32] }]}
          testID="society-communication-detail"
        >
          <CommunicationPublisher society={data.society} />
          <View style={styles.titleBlock}>
            <AppText accessibilityRole="header" color="neutral" variant="headingLg">
              {data.title}
            </AppText>
            <AppText color="neutralMuted" variant="meta">
              {formatSentLabel(data.publishedAt)}
            </AppText>
          </View>

          <View style={styles.summaryCard}>
            {summaries.map((summary, index) => (
              <SummaryRow key={summary.testID} showDivider={index > 0} {...summary} />
            ))}
          </View>

          <View style={styles.section}>
            <AppText accessibilityRole="header" color="neutral" variant="headingSm">
              {COMMUNICATIONS_COPY.contentTitle}
            </AppText>
            <CommunicationBody body={data.body} />
          </View>

          <CommunicationAttachments attachments={data.attachments} />
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  back: {
    alignItems: "center",
    height: sizes.touchTarget,
    justifyContent: "center",
    width: sizes.touchTarget,
  },
  bar: {
    paddingHorizontal: spacing[8],
  },
  centered: {
    textAlign: "center",
  },
  content: {
    gap: spacing[20],
    paddingHorizontal: spacing[20],
    paddingTop: spacing[8],
  },
  root: {
    backgroundColor: colors.surface,
    flex: 1,
  },
  section: {
    gap: spacing[8],
  },
  skeletonCard: {
    height: 120,
  },
  skeletonShort: {
    width: "45%",
  },
  skeletonTitle: {
    height: 24,
    width: "80%",
  },
  state: {
    alignItems: "center",
    gap: spacing[8],
    paddingHorizontal: spacing[24],
    paddingTop: spacing[48],
  },
  stateAction: {
    alignSelf: "stretch",
    marginTop: spacing[16],
  },
  summaryCard: {
    borderColor: colors.border,
    borderRadius: radius[16],
    borderWidth: 1,
    paddingHorizontal: spacing[14],
  },
  summaryDivider: {
    borderTopColor: colors.divider,
    borderTopWidth: 1,
  },
  /* La label non si comprime mai (QA 320 px): lo spazio residuo va ai valori. */
  summaryLabel: {
    flexShrink: 0,
  },
  summaryPressed: {
    opacity: 0.7,
  },
  summaryRow: {
    alignItems: "center",
    flexDirection: "row",
    gap: spacing[12],
    minHeight: 52,
    paddingVertical: spacing[12],
  },
  summaryValue: {
    textAlign: "right",
  },
  summaryValues: {
    alignItems: "flex-end",
    flex: 1,
    flexShrink: 1,
    gap: spacing[4],
  },
  titleBlock: {
    gap: spacing[4],
  },
});
