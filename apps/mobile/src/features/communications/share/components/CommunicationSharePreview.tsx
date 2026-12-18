/**
 * Preview compatta della Communication nel flusso Condividi (DAS-REV-38 §14,
 * §16; screen 06, 07): stemma Società, nome con verifica reale e titolo.
 *
 * Serve a riconoscere il contenuto, non a riprodurlo: nessun corpo, estratto,
 * conteggio destinatari o letture (§14). La verifica viene dai dati
 * autorizzati, mai inventata (§3). Superficie leggera: fondo `surfaceMuted`,
 * nessuna ombra.
 */
import { StyleSheet, View } from "react-native";

import { colors, radius, spacing } from "../../../../theme/tokens";
import { AppText, Avatar, VerifiedCheck } from "../../../../ui";
import type { CommunicationShareTarget } from "../communication-share-types";

type Props = {
  target: CommunicationShareTarget;
  testID?: string;
};

export function CommunicationSharePreview({ target, testID }: Props) {
  const { society, title } = target;

  return (
    <View
      accessible
      accessibilityLabel={`${society.name}${society.isVerified ? ", società verificata" : ""}. ${title}`}
      style={styles.card}
      testID={testID}
    >
      <Avatar name={society.name} size="md" square tone="ink" uri={society.logoUrl} />
      <View style={styles.text}>
        <View style={styles.nameLine}>
          <AppText color="neutral" numberOfLines={1} style={styles.name} variant="titleSm">
            {society.name}
          </AppText>
          {society.isVerified ? <VerifiedCheck size={14} /> : null}
        </View>
        <AppText color="neutralMuted" numberOfLines={2} variant="bodySm">
          {title}
        </AppText>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    alignItems: "center",
    backgroundColor: colors.surfaceMuted,
    borderRadius: radius[16],
    flexDirection: "row",
    gap: spacing[12],
    padding: spacing[12],
  },
  name: {
    flexShrink: 1,
  },
  nameLine: {
    alignItems: "center",
    flexDirection: "row",
    gap: spacing[4],
  },
  text: {
    flex: 1,
    gap: spacing[4],
  },
});
