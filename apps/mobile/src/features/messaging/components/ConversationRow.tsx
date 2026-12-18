import { Pressable, StyleSheet, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";

import { colors, spacing, typography } from "../../../theme/tokens";
import { AppText, Avatar, NotificationBadge } from "../../../ui";
import { GroupAvatar } from "../../dashboard/groups/components/GroupAvatar";
import { conversationMetaLabel, conversationRowA11yLabel } from "../inbox-helpers";

/*
  DAS-REV-35 §14: la riga GROUP porta il metadata leggero «Gruppo · {timestamp}»,
  un solo testo corto a destra del nome, su una riga; la DIRECT mostra il solo
  tempo, mai «Diretta». Il nome ha la precedenza: lo stato «Archiviato» sta in
  basso al posto del contatore (un gruppo archiviato non ne ha), non nel metadata,
  così nessuna riga in più e il nome non si riduce a pochi caratteri (QA-009).
  §8: i GROUP usano sempre GroupAvatar (immagine custom o fallback gruppo, mai lo
  stemma Società), con la stessa resa di Centro, Info e chat: nessun overlay
  «persone» sull'avatar, il tipo lo dice già «Gruppo ·». §5: testo ordinario nero neutro, metadata grigio neutro.
*/
type ConversationRowProps = {
  avatarUrl?: string | null;
  groupAvatarPath?: string | null;
  isGroup?: boolean;
  /**
   * DAS-REV-34 §10: conversazione silenziata. Una piccola icona accanto al
   * timestamp, compresente col badge dei non letti (mai al posto suo, QA-026).
   */
  isMuted?: boolean;
  lastMessage: string;
  name: string;
  onPress: () => void;
  /** DAS-REV-33 §21: metadata neutro («Archiviato») di un gruppo archiviato; non tocca gli unread. */
  statusLabel?: string | null;
  timestamp: string;
  unreadCount: number;
};

const MUTED_ICON_SIZE = 13;

export function ConversationRow({
  avatarUrl,
  groupAvatarPath = null,
  isGroup = false,
  isMuted = false,
  lastMessage,
  name,
  onPress,
  statusLabel = null,
  timestamp,
  unreadCount,
}: ConversationRowProps) {
  const hasUnread = unreadCount > 0;

  return (
    <Pressable
      accessibilityLabel={conversationRowA11yLabel({ isGroup, isMuted, name, statusLabel, unreadCount })}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        hasUnread ? styles.rowUnread : null,
        pressed ? styles.pressed : null,
      ]}
    >
      <View style={styles.avatarWrapper}>
        {isGroup ? (
          <GroupAvatar name={name} path={groupAvatarPath} size="lg" />
        ) : (
          <Avatar name={name} size="lg" uri={avatarUrl} />
        )}
      </View>
      <View style={styles.body}>
        <View style={styles.topLine}>
          {/* Su schermi stretti o con testo grande il nome va su due righe invece di ridursi a poche lettere. */}
          <AppText color="neutral" numberOfLines={2} style={styles.nameText} variant="titleSm">
            {name}
          </AppText>
          <View style={styles.meta}>
            {isMuted ? (
              <Ionicons
                color={colors.textNeutralMuted}
                name="notifications-off-outline"
                size={MUTED_ICON_SIZE}
                testID="conversation-row-muted"
              />
            ) : null}
            <AppText align="right" color="neutralMuted" numberOfLines={2} style={styles.metaText} variant="meta">
              {conversationMetaLabel({ isGroup, timestamp })}
            </AppText>
          </View>
        </View>
        <View style={styles.bottomLine}>
          <AppText
            color={hasUnread ? "neutral" : "neutralMuted"}
            numberOfLines={1}
            style={[styles.preview, hasUnread ? styles.previewUnread : null]}
            variant="bodySm"
          >
            {lastMessage}
          </AppText>
          {statusLabel ? (
            <AppText color="neutralMuted" variant="meta">
              {statusLabel}
            </AppText>
          ) : (
            // DAS-REV-34 §6: i badge usano l'accent standard (PNG 03/04), non il rosso.
            <NotificationBadge count={unreadCount} tone="accent" />
          )}
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[12],
    paddingHorizontal: spacing[16],
    paddingVertical: spacing[12],
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  rowUnread: {
    backgroundColor: colors.surfaceMuted,
  },
  pressed: {
    opacity: 0.7,
  },
  avatarWrapper: {
    position: "relative",
  },
  body: {
    flex: 1,
    gap: spacing[4],
  },
  topLine: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  nameText: {
    flex: 1,
  },
  // Metadata corto («Gruppo · 10:24»): su una riga quando entra; a 320 px o con
  // testo grande va a capo entro metà riga invece di uscire dal bordo. Il nome
  // (flex 1, due righe) ha comunque l'altra metà.
  meta: {
    alignItems: "center",
    flexDirection: "row",
    flexShrink: 1,
    gap: spacing[4],
    marginLeft: spacing[8],
    maxWidth: "50%",
  },
  metaText: {
    flexShrink: 1,
  },
  bottomLine: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing[8],
  },
  preview: {
    flex: 1,
  },
  previewUnread: {
    fontWeight: typography.fontWeight.semibold,
  },
});
