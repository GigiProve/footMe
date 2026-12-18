/**
 * Riga della Inbox Comunicazioni (DAS-REV-36 §15; screen 01, 05).
 *
 * Stemma, Società con check reale, titolo (fino a due righe), preview plain
 * text (due righe), data `published_at`. Non letta = titolo più pesante e un
 * piccolo punto blu, annunciati anche a parole (§25): niente rosso, niente
 * pill NON LETTA. Tutta la riga è il target; nessun Rispondi, Condividi o
 * Segna come letta.
 */
import { Pressable, StyleSheet, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";

import { colors, spacing, typography } from "../../../theme/tokens";
import { AppText, Avatar } from "../../../ui";
import { formatInboxDate, rowAccessibilityLabel } from "../communications-presentation";
import type { MyCommunicationRow } from "../communications-types";

const DOT_SIZE = 8;

type Props = {
  onPress: () => void;
  row: MyCommunicationRow;
  showDivider: boolean;
};

export function CommunicationRow({ onPress, row, showDivider }: Props) {
  const isUnread = row.readAt === null;

  return (
    <Pressable
      accessibilityLabel={rowAccessibilityLabel({
        isUnread,
        preview: row.preview,
        publishedAt: row.publishedAt,
        societyName: row.society.name,
        title: row.title,
      })}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.row, showDivider ? styles.divider : null, pressed ? styles.pressed : null]}
      testID={`communication-row-${row.communicationId}`}
    >
      <Avatar name={row.society.name} size="md" square tone="ink" uri={row.society.logoUrl} />
      <View style={styles.text}>
        <View style={styles.nameLine}>
          <AppText color="neutral" numberOfLines={1} style={styles.society} variant="metaStrong">
            {row.society.name}
          </AppText>
          {row.society.isVerified ? (
            <Ionicons color={colors.accent} name="checkmark-circle" size={14} />
          ) : null}
        </View>
        <AppText
          color="neutral"
          numberOfLines={2}
          style={isUnread ? styles.titleUnread : styles.titleRead}
          variant="titleSm"
        >
          {row.title}
        </AppText>
        {row.preview ? (
          <AppText color="neutralMuted" numberOfLines={2} variant="bodySm">
            {row.preview}
          </AppText>
        ) : null}
        <AppText color="neutralMuted" variant="meta">
          {formatInboxDate(row.publishedAt)}
        </AppText>
      </View>
      <View style={styles.dotSlot}>
        {isUnread ? <View style={styles.dot} testID="communication-unread-dot" /> : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  divider: {
    borderTopColor: colors.divider,
    borderTopWidth: 1,
  },
  dot: {
    backgroundColor: colors.accent,
    borderRadius: DOT_SIZE / 2,
    height: DOT_SIZE,
    width: DOT_SIZE,
  },
  dotSlot: {
    alignItems: "flex-end",
    paddingTop: spacing[6],
    width: spacing[12],
  },
  nameLine: {
    alignItems: "center",
    flexDirection: "row",
    gap: spacing[4],
  },
  pressed: {
    opacity: 0.7,
  },
  row: {
    alignItems: "flex-start",
    flexDirection: "row",
    gap: spacing[12],
    paddingVertical: spacing[14],
  },
  society: {
    flexShrink: 1,
  },
  text: {
    flex: 1,
    gap: spacing[4],
  },
  titleRead: {
    fontWeight: typography.fontWeight.semibold,
  },
  titleUnread: {
    fontWeight: typography.fontWeight.heavy,
  },
});
