/**
 * Skeleton della lista Messaggi (DAS-REV-35 §18): header, tab e ricerca restano,
 * al posto della lista righe con la stessa geometria di `ConversationRow`
 * (avatar + due righe). Nessuno spinner a pagina intera. Riusa le primitive di
 * `Skeleton`: nessun componente nuovo oltre la composizione.
 */
import { StyleSheet, View } from "react-native";

import { colors, radius, spacing } from "../../../theme/tokens";
import { Skeleton } from "../../../ui";

const SKELETON_ROWS = [0, 1, 2, 3, 4, 5];

export function InboxSkeleton() {
  return (
    <View accessibilityLabel="Caricamento messaggi" style={styles.root}>
      {SKELETON_ROWS.map((row) => (
        <View key={row} style={styles.row}>
          <Skeleton.Circle style={styles.avatar} />
          <View style={styles.text}>
            <Skeleton.Row style={styles.title} />
            <Skeleton.Row />
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  avatar: {
    // Stessa misura dell'avatar `lg` della riga (64).
    borderRadius: radius.full,
    height: 64,
    width: 64,
  },
  root: {
    backgroundColor: colors.surface,
  },
  row: {
    alignItems: "center",
    borderBottomColor: colors.border,
    borderBottomWidth: 1,
    flexDirection: "row",
    gap: spacing[12],
    paddingHorizontal: spacing[16],
    paddingVertical: spacing[12],
  },
  text: {
    flex: 1,
  },
  title: {
    width: "55%",
  },
});
