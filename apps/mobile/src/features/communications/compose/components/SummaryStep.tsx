/**
 * Step 3 — Riepilogo (DAS-REV-37 §17; screen 04, 06).
 *
 * Due macroaree separate da spazio e divider, non da card: «Dettagli invio»
 * (Da, Destinatari con sintesi e count del server, Condivisione — DAS-REV-38 §13) e
 * «Anteprima», che riusa il renderer della 36 — publisher, corpo, righe
 * allegato — sul payload esatto che verrà inviato, newline e ordine dei
 * file compresi. Nessuna data di invio inventata, nessuna Lettura, nessuna
 * Categoria: la Communication non esiste ancora.
 */
import type { ReactNode } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";

import { colors, spacing } from "../../../../theme/tokens";
import { AppText } from "../../../../ui";
import { COMPOSE_COPY } from "../../communications-copy";
import type { CommunicationAttachment, CommunicationSociety } from "../../communications-types";
import { CommunicationAttachmentRow } from "../../components/CommunicationAttachmentRow";
import { CommunicationBody } from "../../components/CommunicationContent";
import { CommunicationPublisher } from "../../components/CommunicationPublisher";

type Props = {
  attachments: readonly CommunicationAttachment[];
  audienceLabel: string;
  body: string;
  notice: ReactNode;
  recipientCount: number;
  shareable: boolean;
  society: CommunicationSociety;
  title: string;
};

function DetailRow({
  icon,
  label,
  testID,
  values,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  testID: string;
  values: string[];
}) {
  return (
    <View accessible accessibilityLabel={`${label}: ${values.join(", ")}`} style={styles.detailRow} testID={testID}>
      <Ionicons color={colors.textNeutralMuted} name={icon} size={20} />
      <AppText color="neutralMuted" style={styles.detailLabel} variant="bodySm">
        {label}
      </AppText>
      <View style={styles.detailValues}>
        {values.map((value, index) => (
          <AppText
            color={index === 0 ? "neutral" : "neutralMuted"}
            key={`${index}-${value}`}
            variant={index === 0 ? "metaStrong" : "meta"}
          >
            {value}
          </AppText>
        ))}
      </View>
    </View>
  );
}

export function SummaryStep({
  attachments,
  audienceLabel,
  body,
  notice,
  recipientCount,
  shareable,
  society,
  title,
}: Props) {
  return (
    <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false} testID="compose-summary">
      {notice}

      <View style={styles.details}>
        <AppText accessibilityRole="header" color="neutral" variant="titleSm">
          {COMPOSE_COPY.detailsTitle}
        </AppText>
        <DetailRow icon="person-outline" label={COMPOSE_COPY.from} testID="compose-summary-from" values={[society.name]} />
        <DetailRow
          icon="people-outline"
          label={COMPOSE_COPY.recipientsLabel}
          testID="compose-summary-recipients"
          values={[audienceLabel, COMPOSE_COPY.recipients(recipientCount)].filter(Boolean)}
        />
        <DetailRow
          icon="share-social-outline"
          label={COMPOSE_COPY.shareRowLabel}
          testID="compose-summary-share"
          values={[shareable ? COMPOSE_COPY.shareAllowed : COMPOSE_COPY.shareNotAllowed]}
        />
      </View>

      <View style={styles.divider} />

      <View style={styles.section} testID="compose-preview">
        <AppText accessibilityRole="header" color="neutral" variant="titleSm">
          {COMPOSE_COPY.previewTitle}
        </AppText>
        <CommunicationPublisher society={society} />
        <AppText color="neutral" variant="headingMd">
          {title}
        </AppText>
        <CommunicationBody body={body} />
        {attachments.map((attachment) => (
          <CommunicationAttachmentRow attachment={attachment} key={attachment.attachmentId} />
        ))}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: {
    gap: spacing[20],
    paddingBottom: spacing[32],
    paddingHorizontal: spacing[20],
    paddingTop: spacing[4],
  },
  detailLabel: {
    width: 104,
  },
  detailRow: {
    alignItems: "flex-start",
    flexDirection: "row",
    gap: spacing[12],
    paddingVertical: spacing[8],
  },
  details: {
    gap: spacing[4],
  },
  detailValues: {
    flex: 1,
    gap: spacing[4],
  },
  divider: {
    borderTopColor: colors.divider,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  section: {
    gap: spacing[12],
  },
});
