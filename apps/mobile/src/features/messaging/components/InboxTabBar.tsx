import { Pressable, StyleSheet, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";

import { colors, radius, sizes, spacing } from "../../../theme/tokens";
import { AppText } from "../../../ui";

/*
  DAS-REV-35 §5/§21: tab inattive in grigio neutro accessibile (non il muted a
  basso contrasto); a 320 px o con testo grande l'etichetta si tronca dentro la
  sua metà invece di uscire dallo schermo, e cresce al massimo fino a
  sizes.chromeMaxFontScale come le altre etichette di chrome.
  DAS-REV-36 §18, §25 (screen 01, 05): il counter è una pill accanto
  all'etichetta, fuori dal testo troncabile — a 320 px «COMUNICAZIONI · 2»
  perdeva proprio il numero. Lo screen reader lo sente nell'etichetta del tab.
*/
export type InboxTab = "chat" | "comunicazioni";

type InboxTabBarProps = {
  activeTab: InboxTab;
  onTabChange: (tab: InboxTab) => void;
  chatCount?: number;
  comunicazioniCount?: number;
};

const TABS: { icon: keyof typeof Ionicons.glyphMap; label: string; value: InboxTab }[] = [
  { icon: "chatbubble-outline", label: "Chat", value: "chat" },
  { icon: "megaphone-outline", label: "Comunicazioni", value: "comunicazioni" },
];

export function InboxTabBar({
  activeTab,
  onTabChange,
  chatCount = 0,
  comunicazioniCount = 0,
}: InboxTabBarProps) {
  return (
    <View style={styles.container}>
      {TABS.map((tab) => {
        const isActive = tab.value === activeTab;
        const count = tab.value === "chat" ? chatCount : comunicazioniCount;
        const a11yLabel = count > 0 ? `${tab.label} · ${count}` : tab.label;

        return (
          <Pressable
            accessibilityLabel={a11yLabel}
            accessibilityRole="tab"
            accessibilityState={{ selected: isActive }}
            key={tab.value}
            onPress={() => onTabChange(tab.value)}
            style={[styles.tab, isActive ? styles.tabActive : null]}
          >
            <Ionicons
              color={isActive ? colors.accent : colors.textNeutralMuted}
              name={tab.icon}
              size={16}
            />
            <AppText
              color={isActive ? "accent" : "neutralMuted"}
              maxFontSizeMultiplier={sizes.chromeMaxFontScale}
              numberOfLines={1}
              style={styles.label}
              variant="overline"
            >
              {tab.label}
            </AppText>
            {count > 0 ? (
              <View style={[styles.counter, isActive ? styles.counterActive : null]}>
                <AppText
                  color={isActive ? "accent" : "neutralMuted"}
                  maxFontSizeMultiplier={sizes.chromeMaxFontScale}
                  variant="chipLabel"
                >
                  {count}
                </AppText>
              </View>
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
    flexDirection: "row",
  },
  tab: {
    alignItems: "center",
    borderBottomColor: "transparent",
    borderBottomWidth: 2,
    flex: 1,
    flexDirection: "row",
    gap: spacing[6],
    justifyContent: "center",
    minHeight: 48,
    paddingHorizontal: spacing[8],
  },
  tabActive: {
    borderBottomColor: colors.accent,
  },
  label: {
    flexShrink: 1,
    marginTop: 1,
  },
  counter: {
    alignItems: "center",
    backgroundColor: colors.surfaceMuted,
    borderRadius: radius.full,
    flexShrink: 0,
    justifyContent: "center",
    minWidth: 20,
    paddingHorizontal: spacing[6],
  },
  counterActive: {
    backgroundColor: colors.accentSoft,
  },
});
