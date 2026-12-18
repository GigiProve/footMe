/**
 * Pannello «Condividi» di una Communication (DAS-REV-38 §14; screen 06).
 *
 * Dentro il `BottomSheet` (la maniglia la disegna lui) sopra il dettaglio, che
 * resta visibile e oscurato dietro: titolo, preview compatta e tre righe
 * nell'ordine canonico — «Invia su PROLINK» (con chevron: porta al picker),
 * separatore, «Copia link», «Condividi tramite…». Niente corpo, conteggio
 * destinatari, letture né conversazioni recenti: restano nella lista iniziale
 * del picker (§14). Le app esterne le mostra il sistema operativo, non una
 * lista PROLINK (§14, §20).
 *
 * Copia link e Condividi tramite… non dipendono dalle conversazioni (§14). Un
 * errore sta qui, in una riga locale con «Riprova» dove ha senso, e il pannello
 * non si chiude (§20).
 */
import { Pressable, StyleSheet, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";

import { colors, sizes, spacing } from "../../../../theme/tokens";
import { AppText, Button, Divider } from "../../../../ui";
import { READ_SHARE_COPY } from "../../communications-copy";
import type { CommunicationShareNotice, CommunicationShareTarget } from "../communication-share-types";
import { CommunicationSharePreview } from "./CommunicationSharePreview";

type Props = {
  busy: boolean;
  notice: CommunicationShareNotice | null;
  onCopyLink: () => void;
  onExternalShare: () => void;
  onRetryNotice: () => void;
  onSendOnProlink: () => void;
  target: CommunicationShareTarget;
};

function ActionRow({
  chevron = false,
  disabled = false,
  icon,
  label,
  onPress,
  testID,
}: {
  chevron?: boolean;
  disabled?: boolean;
  icon: "link-outline" | "paper-plane-outline" | "share-outline";
  label: string;
  onPress: () => void;
  testID: string;
}) {
  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="button"
      accessibilityState={{ busy: disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.action, pressed ? styles.pressed : null]}
      testID={testID}
    >
      <Ionicons color={colors.accent} name={icon} size={20} />
      <AppText color="neutral" style={styles.actionLabel} variant="bodyLg">
        {label}
      </AppText>
      {chevron ? <Ionicons color={colors.textNeutralMuted} name="chevron-forward" size={18} /> : null}
    </Pressable>
  );
}

export function CommunicationSharePanel({
  busy,
  notice,
  onCopyLink,
  onExternalShare,
  onRetryNotice,
  onSendOnProlink,
  target,
}: Props) {
  return (
    <View style={styles.container} testID="communication-share-panel">
      <AppText accessibilityRole="header" color="neutral" variant="titleMd">
        {READ_SHARE_COPY.panelTitle}
      </AppText>
      <CommunicationSharePreview target={target} testID="communication-share-panel-preview" />

      <View>
        <ActionRow
          chevron
          icon="paper-plane-outline"
          label={READ_SHARE_COPY.sendOnProlink}
          onPress={onSendOnProlink}
          testID="communication-share-prolink"
        />
        <Divider />
        <ActionRow
          disabled={busy}
          icon="link-outline"
          label={READ_SHARE_COPY.copyLink}
          onPress={onCopyLink}
          testID="communication-share-copy-link"
        />
        <ActionRow
          disabled={busy}
          icon="share-outline"
          label={READ_SHARE_COPY.externalShare}
          onPress={onExternalShare}
          testID="communication-share-external"
        />
      </View>

      {notice ? (
        <View accessibilityLiveRegion="polite" style={styles.notice} testID="communication-share-notice">
          <AppText color="neutralMuted" style={styles.noticeText} variant="bodySm">
            {notice.message}
          </AppText>
          {notice.retry ? (
            <Button
              label={READ_SHARE_COPY.retry}
              onPress={onRetryNotice}
              size="sm"
              testID="communication-share-notice-retry"
              variant="tertiary"
            />
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  action: {
    alignItems: "center",
    flexDirection: "row",
    gap: spacing[12],
    minHeight: sizes.touchTarget + spacing[8],
  },
  actionLabel: {
    flex: 1,
  },
  container: {
    gap: spacing[12],
  },
  notice: {
    alignItems: "center",
    flexDirection: "row",
    gap: spacing[8],
  },
  noticeText: {
    flex: 1,
  },
  pressed: {
    opacity: 0.6,
  },
});
