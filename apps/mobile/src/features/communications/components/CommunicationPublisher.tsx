/**
 * Publisher del contenuto (DAS-REV-36 §5, §13, §16; screen 02, 04, 08).
 *
 * Sempre la Società: stemma, nome e check globale solo per una verifica
 * reale. Nessuna etichetta «Ufficiale», nessun actor tecnico, nessun
 * metadata di profilo («Società · Serie D»). Non è tappabile: nel dettaglio
 * la Società è chi pubblica, non un'identità con cui l'utente opera (§12).
 */
import { StyleSheet, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";

import { colors, spacing } from "../../../theme/tokens";
import { AppText, Avatar } from "../../../ui";
import type { CommunicationSociety } from "../communications-types";

type Props = {
  /** «Oggi · 14:32» nel dettaglio personale; assente in quello amministrativo. */
  dateLabel?: string | null;
  /** DAS-REV-38 §4: la proiezione condivisa non porta l'id della Società. */
  society: Omit<CommunicationSociety, "id">;
};

export function CommunicationPublisher({ dateLabel, society }: Props) {
  return (
    <View style={styles.row}>
      <Avatar name={society.name} size="md" square tone="ink" uri={society.logoUrl} />
      <View style={styles.text}>
        <View style={styles.nameLine}>
          <AppText color="neutral" numberOfLines={2} style={styles.name} variant="titleSm">
            {society.name}
          </AppText>
          {society.isVerified ? (
            <Ionicons
              accessibilityLabel="Società verificata"
              color={colors.accent}
              name="checkmark-circle"
              size={16}
            />
          ) : null}
        </View>
        {dateLabel ? (
          <AppText color="neutralMuted" variant="meta">
            {dateLabel}
          </AppText>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  name: {
    flexShrink: 1,
  },
  nameLine: {
    alignItems: "center",
    flexDirection: "row",
    gap: spacing[4],
  },
  row: {
    alignItems: "center",
    flexDirection: "row",
    gap: spacing[12],
  },
  text: {
    flex: 1,
    gap: spacing[4],
  },
});
