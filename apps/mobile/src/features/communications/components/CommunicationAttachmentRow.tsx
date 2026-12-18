/**
 * Riga allegato (DAS-REV-36 §21; screen 02, 04, 08).
 *
 * Disponibile: icona di formato, nome (va a capo), «PDF · 240 KB», azione di
 * apertura. L'URL firmato si chiede al tap, mai in prefetch, e la policy di
 * Storage autorizza sulla parent nella proiezione corrente: il path non è una
 * prova d'accesso. Il rosso dell'icona PDF è il colore del formato, non un
 * errore.
 *
 * Non disponibile (screen 08): stessa riga, icona neutra, «Allegato non
 * disponibile», nessuna azione. Se lo Storage nega o non trova il file, la riga
 * passa allo stesso stato locale: il corpo resta consultabile e la lettura già
 * registrata non cambia (QA-075, QA-076). Un errore di rete invece lascia la
 * riga com'è: un nuovo tap ritenta (§21), senza un pulsante nuovo.
 *
 * DAS-REV-38 §22: nella vista pubblica il file si autorizza con il token del
 * link, non con il path (`resolveUrl`); nella shared view il path c'è solo se
 * lo Storage lo concede via reference. Senza path né resolver la riga è
 * «Allegato non disponibile»: mai un URL inventato.
 */
import { useState } from "react";
import { Linking, Pressable, StyleSheet, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";

import { colors, radius, sizes, spacing } from "../../../theme/tokens";
import { AppText } from "../../../ui";
import { COMMUNICATIONS_COPY } from "../communications-copy";
import { attachmentAccessibilityLabel, attachmentKind, attachmentMeta } from "../communications-presentation";
import { createAttachmentUrl, isAccessDeniedError } from "../communications-service";
import type { SharedCommunicationAttachment } from "../communications-types";

type Props = {
  /** `CommunicationAttachment` è un caso particolare: `storagePath` sempre presente. */
  attachment: SharedCommunicationAttachment;
  /** Se presente sostituisce `createAttachmentUrl(storagePath)`. */
  resolveUrl?: () => Promise<string>;
};

export function CommunicationAttachmentRow({ attachment, resolveUrl }: Props) {
  const [failed, setFailed] = useState(false);
  const [opening, setOpening] = useState(false);
  const storagePath = attachment.storagePath;
  const canResolve = !!resolveUrl || !!storagePath;
  const isAvailable = attachment.isAvailable && canResolve && !failed;
  const isPdf = attachmentKind(attachment.mimeType, attachment.fileName) === "PDF";
  const meta = attachmentMeta(attachment.mimeType, attachment.fileName, attachment.sizeBytes);

  async function open() {
    if (!isAvailable || opening) return;

    setOpening(true);

    try {
      const url = resolveUrl ? await resolveUrl() : await createAttachmentUrl(storagePath as string);
      await Linking.openURL(url);
    } catch (error) {
      if (isAccessDeniedError(error)) {
        setFailed(true);
      }
    } finally {
      setOpening(false);
    }
  }

  const iconColor = !isAvailable ? colors.textNeutralMuted : isPdf ? colors.danger : colors.textNeutral;

  return (
    <Pressable
      accessibilityLabel={attachmentAccessibilityLabel({ ...attachment, isAvailable })}
      accessibilityRole="button"
      accessibilityState={{ busy: opening, disabled: !isAvailable }}
      disabled={!isAvailable}
      onPress={() => void open()}
      style={({ pressed }) => [styles.row, pressed && isAvailable ? styles.pressed : null]}
      testID={`communication-attachment-${attachment.attachmentId}`}
    >
      <Ionicons color={iconColor} name="document-text-outline" size={24} />
      <View style={styles.text}>
        <AppText color="neutral" variant="titleSm">
          {attachment.fileName}
        </AppText>
        <AppText color="neutralMuted" variant="meta">
          {meta}
        </AppText>
        {!isAvailable ? (
          <AppText color="neutralMuted" testID="communication-attachment-unavailable" variant="meta">
            {COMMUNICATIONS_COPY.attachmentUnavailable}
          </AppText>
        ) : null}
      </View>
      {isAvailable ? (
        <View style={styles.action}>
          <Ionicons color={colors.accent} name="download-outline" size={22} />
        </View>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  action: {
    alignItems: "center",
    height: sizes.touchTarget,
    justifyContent: "center",
    width: sizes.touchTarget,
  },
  pressed: {
    opacity: 0.7,
  },
  row: {
    alignItems: "center",
    borderColor: colors.border,
    borderRadius: radius[16],
    borderWidth: 1,
    flexDirection: "row",
    gap: spacing[12],
    minHeight: sizes.touchTarget,
    paddingLeft: spacing[14],
    paddingRight: spacing[4],
    paddingVertical: spacing[12],
  },
  text: {
    flex: 1,
    gap: spacing[4],
  },
});
