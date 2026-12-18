import { Pressable, StyleSheet, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";

import { colors, sizes, spacing } from "../../../theme/tokens";
import { AppText, Avatar, Input } from "../../../ui";
import { GroupAvatar } from "../../dashboard/groups/components/GroupAvatar";

/*
  DAS-REV-35 §5: nome nero neutro, sottotitolo e stato grigio neutro (#686868).
  §21: i pulsanti icon-only hanno target 44×44; l'identità che apre Info gruppo
  è un pulsante con il nome come label e «Apri info gruppo» come hint.
*/
const ICON_SIZE = 22;
const ACTIONS_ICON_SIZE = 20;

type ChatHeaderProps = {
  avatarUrl?: string | null;
  /*
    DAS-REV-32 §25: in un GROUP l'identità è il gruppo (avatar con iniziali di
    fallback), non esiste un profilo da aprire: niente azione «Apri profilo».
  */
  /*
    DAS-REV-33 §5: toccare l'identità del gruppo apre Info gruppo. Senza
    `onOpenInfo` (route non ancora disponibile) l'identità non è un controllo.
  */
  group?: { avatarPath: string | null; onOpenInfo?: () => void } | null;
  isSearchMode: boolean;
  name: string;
  onBack: () => void;
  onCloseSearch: () => void;
  onOpenActions: () => void;
  onOpenProfile: () => void;
  onSearchQueryChange: (value: string) => void;
  resultsCount: number | null;
  searchQuery: string;
  /** DAS-REV-33 §21: etichetta neutra di stato («Archiviato») sotto il sottotitolo. */
  statusLabel?: string;
  subtitle?: string;
};

export function ChatHeader({
  avatarUrl,
  group = null,
  isSearchMode,
  name,
  onBack,
  onCloseSearch,
  onOpenActions,
  onOpenProfile,
  onSearchQueryChange,
  resultsCount,
  searchQuery,
  statusLabel,
  subtitle,
}: ChatHeaderProps) {
  const isIdentityPressable = group ? !!group.onOpenInfo : true;

  return (
    <View style={styles.header}>
      <Pressable
        accessibilityLabel="Torna ai messaggi"
        accessibilityRole="button"
        onPress={onBack}
        style={styles.iconButton}
      >
        <Ionicons color={colors.textNeutral} name="chevron-back" size={ICON_SIZE} />
      </Pressable>

      {isSearchMode ? (
        <View style={styles.searchWrap}>
          <Input
            autoFocus
            onChangeText={onSearchQueryChange}
            placeholder="Cerca nella conversazione..."
            value={searchQuery}
          />
          {resultsCount !== null ? (
            <AppText color="neutralMuted" variant="caption">
              {resultsCount} risultati
            </AppText>
          ) : null}
        </View>
      ) : (
        <Pressable
          accessibilityHint={isIdentityPressable ? (group ? "Apri info gruppo" : "Apri profilo") : undefined}
          accessibilityLabel={name}
          accessibilityRole={isIdentityPressable ? "button" : undefined}
          disabled={!isIdentityPressable}
          onPress={group ? group.onOpenInfo : onOpenProfile}
          style={styles.identity}
        >
          {group ? (
            <GroupAvatar name={name} path={group.avatarPath} size="sm" />
          ) : (
            <Avatar name={name} size="sm" uri={avatarUrl} />
          )}
          <View style={styles.textBlock}>
            <AppText color="neutral" numberOfLines={1} variant="titleSm">
              {name}
            </AppText>
            {subtitle ? (
              <AppText color="neutralMuted" numberOfLines={1} variant="caption">
                {subtitle}
              </AppText>
            ) : null}
            {statusLabel ? (
              <AppText color="neutralMuted" numberOfLines={1} variant="caption">
                {statusLabel}
              </AppText>
            ) : null}
          </View>
        </Pressable>
      )}

      <View style={styles.actions}>
        {isSearchMode ? (
          <Pressable
            accessibilityLabel="Chiudi ricerca"
            accessibilityRole="button"
            onPress={onCloseSearch}
            style={styles.iconButton}
          >
            <Ionicons color={colors.textNeutral} name="close" size={ICON_SIZE} />
          </Pressable>
        ) : (
          <>
            {group ? null : (
              <Pressable
                accessibilityLabel="Apri profilo"
                accessibilityRole="button"
                onPress={onOpenProfile}
                style={styles.iconButton}
              >
                <Ionicons color={colors.textNeutral} name="information-circle-outline" size={ICON_SIZE} />
              </Pressable>
            )}
            <Pressable
              accessibilityLabel="Azioni chat"
              accessibilityRole="button"
              onPress={onOpenActions}
              style={styles.iconButton}
            >
              <Ionicons color={colors.textNeutral} name="ellipsis-vertical" size={ACTIONS_ICON_SIZE} />
            </Pressable>
          </>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  actions: {
    alignItems: "center",
    flexDirection: "row",
  },
  header: {
    alignItems: "center",
    backgroundColor: colors.surface,
    borderBottomColor: colors.border,
    borderBottomWidth: 1,
    flexDirection: "row",
    gap: spacing[8],
    // minHeight: con la riga di stato («Archiviato») la testata cresce.
    minHeight: sizes.chatHeaderHeight,
    // I pulsanti icona sono 44×44: il padding compensa lo spazio interno dell'icona.
    paddingHorizontal: spacing[4],
    paddingVertical: spacing[4],
  },
  iconButton: {
    alignItems: "center",
    justifyContent: "center",
    minHeight: sizes.touchTarget,
    minWidth: sizes.touchTarget,
  },
  identity: {
    alignItems: "center",
    flexDirection: "row",
    flex: 1,
    gap: spacing[10],
    minHeight: sizes.touchTarget,
  },
  searchWrap: {
    flex: 1,
  },
  textBlock: {
    flex: 1,
  },
});
