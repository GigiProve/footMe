/**
 * Dettaglio destinatario (DAS-REV-36 §16, §17; DAS-REV-38 §12, §13; screen 04, 05).
 *
 * Focalizzato, senza bottom navigation: back, Società publisher con data,
 * titolo, corpo completo, allegati. Niente composer, risposta, «Ho letto»,
 * NON LETTA o overflow.
 *
 * Condivisione (DAS-REV-38 §12, §13): la regola è solo `detail.shareable`, un
 * unico flag per distribuzione interna ed esterna. Con `shareable` true c'è
 * UNA CTA «Condividi» (primaria, in fondo sopra la safe area, screen 05), senza
 * badge «Condivisibile» né un secondo testo di autorizzazione; con `shareable`
 * false nessun bottone (mai disabilitato) e la microcopy discreta «La
 * comunicazione non è condivisibile.» sopra a quella sulla lettura (screen 04).
 * Nascondere la CTA non è enforcement: lo fa il server (§13). Il tap apre il
 * pannello e NON è un evento di lettura (§12, §23): la prima lettura resta di
 * `useCommunicationReadAck`.
 *
 * Il GET non segna letto. La prima lettura parte da `useCommunicationReadAck`
 * solo con il corpo a schermo; un allegato indisponibile non la impedisce
 * (QA-076) e un dettaglio negato non la registra (QA-026). Un accesso negato
 * mostra uno stato che non rivela titolo né Società (§9, §24).
 */
import { useEffect, useRef } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { colors, radius, sizes, spacing } from "../../../theme/tokens";
import { AppText, Button, Skeleton } from "../../../ui";
import { useSession } from "../../auth/use-session";
import { MESSAGES_INBOX_ROUTE } from "../../messaging/messaging-routes";
import { trackCommunicationOpened } from "../communications-analytics";
import { COMMUNICATIONS_COPY, READ_SHARE_COPY } from "../communications-copy";
import { COMMUNICATIONS_QK } from "../communications-keys";
import { formatInboxDate, monotonicReadAt } from "../communications-presentation";
import { fetchMyCommunication, isAccessDeniedError } from "../communications-service";
import type { MyCommunicationDetail } from "../communications-types";
import { CommunicationAttachments, CommunicationBody } from "../components/CommunicationContent";
import { CommunicationPublisher } from "../components/CommunicationPublisher";
import { useCommunicationShare } from "../share/use-communication-share";
import { useCommunicationReadAck } from "../use-communication-read-ack";

type Props = {
  communicationId: string;
};

export function CommunicationDetailScreen({ communicationId }: Props) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const { profile } = useSession();
  const profileId = profile?.id ?? "";
  const detailKey = COMMUNICATIONS_QK.myDetail(profileId, communicationId);

  const detail = useQuery({
    enabled: !!profileId && !!communicationId,
    /* §17: monotono. Una risposta tardiva con read_at nullo non riporta a
       «non letta» ciò che il server ha già confermato. */
    queryFn: async () => {
      const next = await fetchMyCommunication(communicationId);
      const previous = queryClient.getQueryData<MyCommunicationDetail>(detailKey);

      return { ...next, readAt: monotonicReadAt(previous?.readAt, next.readAt) };
    },
    queryKey: detailKey,
    retry: (count, error) => !isAccessDeniedError(error) && count < 2,
  });

  const data = detail.data ?? null;
  const denied = isAccessDeniedError(detail.error);
  const share = useCommunicationShare();

  useCommunicationReadAck({
    communicationId,
    isContentVisible: !!data && !denied,
    profileId,
    readAt: data?.readAt ?? null,
  });

  /* §26: apertura del dettaglio, una volta per montaggio, senza contenuti. */
  const tracked = useRef(false);
  useEffect(() => {
    if (data && !tracked.current) {
      tracked.current = true;
      trackCommunicationOpened(data.readAt === null);
    }
  }, [data]);

  /* §24, QA-079: niente contenuto vecchio dietro uno stato di accesso negato. */
  useEffect(() => {
    if (denied && profileId) {
      queryClient.removeQueries({ queryKey: COMMUNICATIONS_QK.myDetail(profileId, communicationId), exact: true });
    }
  }, [communicationId, denied, profileId, queryClient]);

  const goBack = () => {
    if (router.canGoBack()) {
      router.back();
      return;
    }
    router.replace(MESSAGES_INBOX_ROUTE as never);
  };

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <View style={styles.bar}>
        <Pressable
          accessibilityLabel={COMMUNICATIONS_COPY.back}
          accessibilityRole="button"
          hitSlop={8}
          onPress={goBack}
          style={styles.back}
          testID="communication-detail-back"
        >
          <Ionicons color={colors.textNeutral} name="arrow-back" size={22} />
        </Pressable>
      </View>

      {denied ? (
        <View style={styles.state} testID="communication-unavailable">
          <AppText color="neutral" style={styles.centered} variant="titleMd">
            {COMMUNICATIONS_COPY.unavailableTitle}
          </AppText>
          <AppText color="neutralMuted" style={styles.centered} variant="bodySm">
            {COMMUNICATIONS_COPY.unavailableBody}
          </AppText>
          <Button
            label={COMMUNICATIONS_COPY.backToMessages}
            onPress={() => router.replace(MESSAGES_INBOX_ROUTE as never)}
            style={styles.stateAction}
            variant="secondary"
          />
        </View>
      ) : !data && detail.isError ? (
        <View accessibilityLiveRegion="polite" style={styles.state} testID="communication-detail-error">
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
        <DetailSkeleton />
      ) : (
        <>
          <ScrollView
            contentContainerStyle={[
              styles.content,
              { paddingBottom: data.shareable ? spacing[20] : insets.bottom + spacing[32] },
            ]}
            style={styles.scroll}
            testID="communication-detail"
          >
            <CommunicationPublisher dateLabel={formatInboxDate(data.publishedAt)} society={data.society} />
            <AppText accessibilityRole="header" color="neutral" variant="headingLg">
              {data.title}
            </AppText>
            <CommunicationBody body={data.body} />
            {data.attachments.length > 0 ? <View style={styles.rule} /> : null}
            <CommunicationAttachments attachments={data.attachments} />
            {data.shareable ? null : (
              <View style={styles.microcopy}>
                <AppText color="neutralMuted" testID="communication-not-shareable" variant="bodySm">
                  {READ_SHARE_COPY.notShareable}
                </AppText>
                <View style={styles.notice}>
                  <Ionicons color={colors.textNeutralMuted} name="information-circle-outline" size={18} />
                  <AppText color="neutralMuted" style={styles.noticeText} variant="bodySm">
                    {COMMUNICATIONS_COPY.readOnOpenNotice}
                  </AppText>
                </View>
              </View>
            )}
          </ScrollView>
          {data.shareable ? (
            <View style={[styles.footer, { paddingBottom: insets.bottom + spacing[12] }]}>
              <Button
                accessibilityLabel={READ_SHARE_COPY.share}
                fullWidth
                label={READ_SHARE_COPY.share}
                onPress={() =>
                  share.open({
                    communicationId: data.communicationId,
                    society: data.society,
                    title: data.title,
                  })
                }
                size="lg"
                testID="communication-share-button"
              />
            </View>
          ) : null}
        </>
      )}
      {share.element}
    </View>
  );
}

/** §24: placeholder di publisher, titolo, corpo e file; nessuno spinner centrale. */
function DetailSkeleton() {
  return (
    <View accessibilityLabel="Caricamento comunicazione" style={styles.content} testID="communication-detail-loading">
      <View style={styles.skeletonPublisher}>
        <Skeleton.Circle />
        <View style={styles.skeletonLines}>
          <Skeleton.Row style={styles.skeletonShort} />
          <Skeleton.Row style={styles.skeletonShorter} />
        </View>
      </View>
      <Skeleton.Row style={styles.skeletonTitle} />
      <Skeleton.Row />
      <Skeleton.Row />
      <Skeleton.Row style={styles.skeletonShort} />
      <Skeleton.Row style={styles.skeletonFile} />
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
  footer: {
    backgroundColor: colors.surface,
    paddingHorizontal: spacing[20],
    paddingTop: spacing[12],
  },
  microcopy: {
    gap: spacing[12],
  },
  notice: {
    alignItems: "flex-start",
    backgroundColor: colors.surfaceMuted,
    borderRadius: radius[16],
    flexDirection: "row",
    gap: spacing[10],
    padding: spacing[14],
  },
  noticeText: {
    flex: 1,
  },
  root: {
    backgroundColor: colors.surface,
    flex: 1,
  },
  rule: {
    backgroundColor: colors.divider,
    height: 1,
  },
  scroll: {
    flex: 1,
  },
  skeletonFile: {
    height: 56,
  },
  skeletonLines: {
    flex: 1,
    gap: spacing[6],
  },
  skeletonPublisher: {
    alignItems: "center",
    flexDirection: "row",
    gap: spacing[12],
  },
  skeletonShort: {
    width: "60%",
  },
  skeletonShorter: {
    width: "35%",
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
});
