/**
 * Conferma di un comando di lifecycle (DAS-REV-39 §11, §15, §18; screen 08, 11).
 *
 * Una sola sheet per tre casi, perché la forma è la stessa: icona, titolo,
 * testo, eventuale nota, CTA e Annulla. «Elimina comunicazione» / «Elimina
 * bozza» sono distruttive (icona e CTA rosse, screen 08); «Inviare ora la
 * comunicazione?» è informativa (screen 11) e porta la nota «L'invio
 * programmato verrà annullato.». Non sono nuovi componenti di prodotto: è lo
 * stesso foglio di `SendConfirmSheet` della 37, con icona e tono scelti.
 *
 * Durante il comando la CTA mostra il caricamento, i doppi tap non passano e
 * Annulla sparisce: dopo il comando non è più una revoca (§15). Il fondale non
 * chiude un'operazione in corso (§6). `notice` è un avviso nel foglio (es.
 * «L'elenco dei destinatari è cambiato…»): la conferma resta aperta e chiede
 * di confermare di nuovo (§15).
 */
import { StyleSheet, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";

import { colors, radius, spacing } from "../../../theme/tokens";
import { AppText, BottomSheet, Button } from "../../../ui";
import { LIFECYCLE_COPY } from "../communications-copy";

type Props = {
  body: string;
  busy: boolean;
  confirmLabel: string;
  destructive?: boolean;
  notice?: string | null;
  note?: string | null;
  onCancel: () => void;
  onConfirm: () => void;
  testID: string;
  title: string;
  visible: boolean;
};

export function LifecycleConfirmSheet({
  body,
  busy,
  confirmLabel,
  destructive = false,
  notice = null,
  note = null,
  onCancel,
  onConfirm,
  testID,
  title,
  visible,
}: Props) {
  return (
    <BottomSheet onClose={busy ? () => undefined : onCancel} scrollable showHandle visible={visible}>
      <View style={styles.body} testID={testID}>
        <View style={[styles.icon, destructive ? styles.iconDanger : styles.iconAccent]}>
          <Ionicons
            color={destructive ? colors.danger : colors.accent}
            name={destructive ? "alert-circle-outline" : "paper-plane-outline"}
            size={26}
          />
        </View>
        <AppText accessibilityRole="header" color="neutral" style={styles.centered} variant="titleMd">
          {title}
        </AppText>
        <AppText color="neutralMuted" style={styles.centered} testID={`${testID}-body`} variant="bodySm">
          {body}
        </AppText>
        {note ? (
          <AppText color="neutralMuted" style={styles.centered} testID={`${testID}-note`} variant="meta">
            {note}
          </AppText>
        ) : null}
        {notice ? (
          <AppText
            accessibilityLiveRegion="polite"
            color="neutral"
            style={styles.centered}
            testID={`${testID}-notice`}
            variant="bodySm"
          >
            {notice}
          </AppText>
        ) : null}
        <Button
          destructive={destructive}
          disabled={busy}
          fullWidth
          label={confirmLabel}
          loading={busy}
          onPress={onConfirm}
          style={styles.primary}
          testID={`${testID}-confirm`}
        />
        {busy ? null : (
          <Button fullWidth label={LIFECYCLE_COPY.scheduleCancel} onPress={onCancel} testID={`${testID}-cancel`} variant="link" />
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
    borderRadius: radius.full,
    height: 56,
    justifyContent: "center",
    marginBottom: spacing[4],
    width: 56,
  },
  iconAccent: {
    backgroundColor: colors.accentSoft,
  },
  iconDanger: {
    backgroundColor: colors.dangerSoft,
  },
  primary: {
    marginTop: spacing[12],
  },
});
