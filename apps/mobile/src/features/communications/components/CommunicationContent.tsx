/**
 * Corpo e allegati, condivisi dai due dettagli (DAS-REV-36 §6, §16, §20, §21).
 *
 * Il corpo è testo semplice: niente HTML né editor ARTICLE (§6). React
 * Native non interpreta markup, quindi nessuno script è eseguibile; paragrafi
 * e interruzioni di riga restano quelli del testo. Nessun link attivo nuovo:
 * il renderer di Comunicazioni non introduce embed o protocolli (§16).
 */
import { StyleSheet, View } from "react-native";

import { spacing } from "../../../theme/tokens";
import { AppText } from "../../../ui";
import { COMMUNICATIONS_COPY } from "../communications-copy";
import type { SharedCommunicationAttachment } from "../communications-types";
import { CommunicationAttachmentRow } from "./CommunicationAttachmentRow";

export function CommunicationBody({ body }: { body: string }) {
  return (
    <AppText color="neutral" selectable style={styles.body} testID="communication-body" variant="feedBody">
      {body}
    </AppText>
  );
}

type AttachmentsProps = {
  attachments: SharedCommunicationAttachment[];
  /** DAS-REV-38 §22: vista pubblica, il file si autorizza con il token del link. */
  resolveUrl?: (attachmentId: string) => Promise<string>;
};

export function CommunicationAttachments({ attachments, resolveUrl }: AttachmentsProps) {
  if (attachments.length === 0) {
    return null;
  }

  return (
    <View style={styles.section}>
      <AppText accessibilityRole="header" color="neutral" variant="headingSm">
        {COMMUNICATIONS_COPY.attachmentsTitle}
      </AppText>
      {attachments.map((attachment) => (
        <CommunicationAttachmentRow
          attachment={attachment}
          key={attachment.attachmentId}
          resolveUrl={resolveUrl ? () => resolveUrl(attachment.attachmentId) : undefined}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  body: {
    lineHeight: 24,
  },
  section: {
    gap: spacing[12],
  },
});
