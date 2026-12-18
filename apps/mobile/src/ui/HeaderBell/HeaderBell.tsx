import { Pressable, StyleSheet, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";

import { colors, spacing } from "../../styles";
import { NotificationBadge } from "../NotificationBadge/NotificationBadge";

const HIT_SLOP = 7;

type HeaderBellProps = {
  count: number;
  onPress: () => void;
};

export function HeaderBell({ count, onPress }: HeaderBellProps) {
  return (
    <Pressable
      accessibilityLabel={
        count > 0 ? `Notifiche, ${count} ${count === 1 ? "nuova" : "nuove"}` : "Notifiche"
      }
      accessibilityRole="button"
      // DAS-REV-35 §21: area di tocco ≥44 senza cambiare l'header (22 + 2·4 + 2·7).
      hitSlop={HIT_SLOP}
      onPress={onPress}
      style={styles.bellWrapper}
    >
      <Ionicons color={colors.textMuted} name="notifications-outline" size={22} />
      {count > 0 ? (
        <View style={styles.badgePosition}>
          <NotificationBadge count={count} tone="accent" />
        </View>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bellWrapper: {
    padding: spacing[4],
  },
  badgePosition: {
    position: "absolute",
    top: -2,
    right: -2,
  },
});
