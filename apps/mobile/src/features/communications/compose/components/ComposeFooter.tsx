/**
 * Footer del composer (DAS-REV-37 §17; DAS-REV-39 §15; screen 01-04).
 *
 * Stessa forma del footer del wizard Gruppi (`GroupComposeFooter`): una sola
 * CTA primaria, e a sinistra il contatore del passo Destinatari. In più, solo
 * nel Riepilogo con bozza persistente, un'azione SECONDARIA in forma di
 * link — «Programma invio», screen 04 — sotto la primaria: mai due CTA
 * piene equivalenti (§15). Il footer del Gruppi non ha uno slot per
 * l'azione secondaria e non è di questo modulo, quindi la forma è ripetuta qui
 * invece di toccare un wizard che non è della task.
 */
import { StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { colors, spacing } from "../../../../theme/tokens";
import { AppText, Button } from "../../../../ui";

type Props = {
  /** Contatore a sinistra (step 2): annunciato come regione live. */
  counter?: string;
  disabled?: boolean;
  /** Perché la CTA non è disponibile, per il lettore di schermo (DAS-REV-37 §25). */
  hint?: string;
  label: string;
  loading?: boolean;
  onPress: () => void;
  /** Azione secondaria sotto la primaria (Riepilogo con bozza persistente). */
  secondary?: { disabled?: boolean; label: string; onPress: () => void; testID?: string } | null;
  testID?: string;
};

export function ComposeFooter({
  counter,
  disabled = false,
  hint,
  label,
  loading = false,
  onPress,
  secondary = null,
  testID,
}: Props) {
  const insets = useSafeAreaInsets();
  const primary = (
    <Button
      accessibilityHint={hint}
      disabled={disabled}
      fullWidth
      label={label}
      loading={loading}
      onPress={onPress}
      testID={testID}
    />
  );

  return (
    <View style={[styles.footer, { paddingBottom: insets.bottom + spacing[12] }]}>
      {counter !== undefined ? (
        <View style={styles.row}>
          <AppText
            accessibilityLiveRegion="polite"
            color="neutral"
            style={styles.counter}
            testID="group-compose-counter"
            variant="metaStrong"
          >
            {counter}
          </AppText>
          <View style={styles.action}>{primary}</View>
        </View>
      ) : (
        primary
      )}
      {secondary ? (
        <Button
          disabled={secondary.disabled}
          fullWidth
          label={secondary.label}
          onPress={secondary.onPress}
          style={styles.secondary}
          testID={secondary.testID}
          variant="link"
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  action: {
    minWidth: 150,
  },
  counter: {
    flex: 1,
  },
  footer: {
    backgroundColor: colors.surface,
    borderTopColor: colors.border,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: spacing[20],
    paddingTop: spacing[12],
  },
  row: {
    alignItems: "center",
    flexDirection: "row",
    gap: spacing[12],
  },
  secondary: {
    marginTop: spacing[4],
  },
});
