/**
 * Conferma d'invio (DAS-REV-37 §18; screen 05).
 *
 * Una sheet sopra il Riepilogo, non uno Step 4: «Inviare la comunicazione?»,
 * il numero reale di persone e l'immutabilità del contenuto. Informativa,
 * niente rosso né caselle da spuntare. Durante l'invio la primaria mostra
 * il caricamento, i doppi tap non passano e «Annulla» sparisce: dopo il
 * comando non è più una revoca (§18). Il parent non è interagibile (Modal).
 */
import { StyleSheet, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";

import { colors, radius, spacing } from "../../../../theme/tokens";
import { AppText, BottomSheet, Button } from "../../../../ui";
import { COMPOSE_COPY } from "../../communications-copy";

type Props = {
  onCancel: () => void;
  onConfirm: () => void;
  recipientCount: number;
  sending: boolean;
  visible: boolean;
};

export function SendConfirmSheet({ onCancel, onConfirm, recipientCount, sending, visible }: Props) {
  return (
    <BottomSheet onClose={sending ? () => undefined : onCancel} showHandle visible={visible}>
      <View style={styles.body} testID="compose-confirm-sheet">
        <View style={styles.icon}>
          <Ionicons color={colors.accent} name="paper-plane-outline" size={26} />
        </View>
        <AppText accessibilityRole="header" color="neutral" style={styles.centered} variant="titleMd">
          {COMPOSE_COPY.confirmTitle}
        </AppText>
        <AppText color="neutralMuted" style={styles.centered} testID="compose-confirm-body" variant="bodySm">
          {COMPOSE_COPY.confirmBody(recipientCount)}
        </AppText>
        <Button
          disabled={sending}
          fullWidth
          label={COMPOSE_COPY.send}
          loading={sending}
          onPress={onConfirm}
          style={styles.primary}
          testID="compose-confirm-send"
        />
        {sending ? null : (
          <Button fullWidth label={COMPOSE_COPY.cancel} onPress={onCancel} testID="compose-confirm-cancel" variant="link" />
        )}
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  body: {
    alignItems: "center",
    gap: spacing[8],
    paddingBottom: spacing[8],
    paddingTop: spacing[8],
  },
  centered: {
    textAlign: "center",
  },
  icon: {
    alignItems: "center",
    backgroundColor: colors.accentSoft,
    borderRadius: radius.full,
    height: 56,
    justifyContent: "center",
    marginBottom: spacing[4],
    width: 56,
  },
  primary: {
    marginTop: spacing[12],
  },
});
