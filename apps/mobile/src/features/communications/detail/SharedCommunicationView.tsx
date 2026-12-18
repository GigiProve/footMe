/**
 * Vista di sola lettura di una Communication condivisa o pubblica
 * (DAS-REV-38 §4, §12, §21; screen 10).
 *
 * Una sola resa per due ingressi: la shared view dal Message della chat e il
 * link pubblico aperto in app. Contenuto e basta: back, titolo «Comunicazione»,
 * publisher (stemma e verifica reali), titolo, «Inviata oggi alle 15:00», corpo
 * e allegati. Niente helper di prima lettura (la lettura personale non c'entra,
 * §12), niente Condividi, niente audience, conteggi o dati dei destinatari: il
 * tipo `SharedCommunicationContent` non ha campi in cui possano finire.
 *
 * Gli stati sono distinti (§21, §27): indisponibile = definitivo e senza motivo;
 * errore di caricamento = temporaneo, con Riprova. Un esito `personal` non si
 * rende qui: lo smista la schermata (replace al dettaglio personale), e nel
 * frattempo si vede lo skeleton.
 */
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { colors, sizes, spacing } from "../../../theme/tokens";
import { AppText, Button, Skeleton } from "../../../ui";
import { COMMUNICATIONS_COPY, READ_SHARE_COPY } from "../communications-copy";
import { formatSentLabel } from "../communications-presentation";
import type { CommunicationProjection, SharedCommunicationContent } from "../communications-types";
import { CommunicationAttachments, CommunicationBody } from "../components/CommunicationContent";
import { CommunicationPublisher } from "../components/CommunicationPublisher";

export type SharedCommunicationStatus = "error" | "loading" | "ready";

type Props = {
  onBack: () => void;
  onRetry: () => void;
  projection: CommunicationProjection | undefined;
  /** Vista pubblica (§22): il file si autorizza col token del link. */
  resolveAttachmentUrl?: (attachmentId: string) => Promise<string>;
  status: SharedCommunicationStatus;
  testIDPrefix: string;
};

export function SharedCommunicationView({
  onBack,
  onRetry,
  projection,
  resolveAttachmentUrl,
  status,
  testIDPrefix,
}: Props) {
  const insets = useSafeAreaInsets();
  const content = projection && "content" in projection ? projection.content : null;

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <View style={styles.bar}>
        <Pressable
          accessibilityLabel={COMMUNICATIONS_COPY.back}
          accessibilityRole="button"
          hitSlop={8}
          onPress={onBack}
          style={styles.back}
          testID={`${testIDPrefix}-back`}
        >
          <Ionicons color={colors.textNeutral} name="arrow-back" size={22} />
        </Pressable>
      </View>

      {status === "error" ? (
        <View accessibilityLiveRegion="polite" style={styles.state} testID={`${testIDPrefix}-error`}>
          <AppText color="neutral" style={styles.centered} variant="bodyLg">
            {READ_SHARE_COPY.loadContentError}
          </AppText>
          <Button
            label={READ_SHARE_COPY.retry}
            onPress={onRetry}
            style={styles.stateAction}
            testID={`${testIDPrefix}-retry`}
            variant="primary"
          />
        </View>
      ) : status === "ready" && projection?.projection === "unavailable" ? (
        <View style={styles.state} testID={`${testIDPrefix}-unavailable`}>
          <AppText color="neutral" style={styles.centered} variant="bodyLg">
            {READ_SHARE_COPY.publicUnavailable}
          </AppText>
        </View>
      ) : status === "ready" && content ? (
        <SharedContent content={content} resolveAttachmentUrl={resolveAttachmentUrl} testIDPrefix={testIDPrefix} />
      ) : (
        <ViewSkeleton testIDPrefix={testIDPrefix} />
      )}
    </View>
  );
}

function SharedContent({
  content,
  resolveAttachmentUrl,
  testIDPrefix,
}: {
  content: SharedCommunicationContent;
  resolveAttachmentUrl?: (attachmentId: string) => Promise<string>;
  testIDPrefix: string;
}) {
  const insets = useSafeAreaInsets();

  return (
    <ScrollView
      contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + spacing[32] }]}
      testID={`${testIDPrefix}-content`}
    >
      <AppText accessibilityRole="header" color="neutral" variant="screenTitle">
        {READ_SHARE_COPY.detailTitle}
      </AppText>
      <CommunicationPublisher society={content.society} />
      <View style={styles.titleBlock}>
        <AppText accessibilityRole="header" color="neutral" variant="headingLg">
          {content.title}
        </AppText>
        <AppText color="neutralMuted" variant="meta">
          {formatSentLabel(content.publishedAt)}
        </AppText>
      </View>
      <CommunicationBody body={content.body} />
      {content.attachments.length > 0 ? <View style={styles.rule} /> : null}
      <CommunicationAttachments attachments={content.attachments} resolveUrl={resolveAttachmentUrl} />
    </ScrollView>
  );
}

/** §24: placeholder di publisher, titolo, corpo e file; nessuno spinner centrale. */
function ViewSkeleton({ testIDPrefix }: { testIDPrefix: string }) {
  return (
    <View accessibilityLabel="Caricamento comunicazione" style={styles.content} testID={`${testIDPrefix}-loading`}>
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
  root: {
    backgroundColor: colors.surface,
    flex: 1,
  },
  rule: {
    backgroundColor: colors.divider,
    height: 1,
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
  titleBlock: {
    gap: spacing[4],
  },
});
