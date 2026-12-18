/**
 * Cornice del composer Comunicazioni (DAS-REV-37 §4, §16, §17; screen 01-08).
 *
 * Superficie focalizzata, senza bottom navigation: chiusura (step 1) o back
 * (step 2-3) a sinistra, «N di 3» a destra, titolo funzionale e poi la
 * Società publisher con stemma, verifica reale e «Società». Non è un
 * selector: la Società è fissata prima dello step 1 (§6).
 *
 * L'avviso inline serve a errori locali e al cambio di audience (screen
 * 06): tono informativo, mai rosso dominante per un cambio di destinatari.
 * Il footer è quello del wizard Gruppi (`GroupComposeFooter`).
 */
import { Pressable, StyleSheet, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";

import { colors, radius, sizes, spacing } from "../../../../theme/tokens";
import { AppText, Avatar, VerifiedCheck } from "../../../../ui";
import { COMPOSE_COPY } from "../../communications-copy";
import type { CommunicationSociety } from "../../communications-types";

export type ComposeStep = 1 | 2 | 3;

type HeaderProps = {
  onLeading: () => void;
  society: CommunicationSociety;
  step: ComposeStep;
  title: string;
};

export function ComposeHeader({ onLeading, society, step, title }: HeaderProps) {
  const isClose = step === 1;

  return (
    <View style={styles.header}>
      <View style={styles.bar}>
        <Pressable
          accessibilityLabel={isClose ? COMPOSE_COPY.close : COMPOSE_COPY.back}
          accessibilityRole="button"
          hitSlop={8}
          onPress={onLeading}
          style={({ pressed }) => [styles.leading, pressed ? styles.pressed : null]}
          testID="communication-compose-leading"
        >
          <Ionicons color={colors.textNeutral} name={isClose ? "close" : "arrow-back"} size={24} />
        </Pressable>
        <AppText color="neutralMuted" testID="communication-compose-step" variant="meta">
          {COMPOSE_COPY.stepOf(step)}
        </AppText>
      </View>

      <AppText accessibilityRole="header" color="neutral" variant="headingLg">
        {title}
      </AppText>

      <View
        accessible
        accessibilityLabel={`${society.name}, ${COMPOSE_COPY.societyKind}`}
        style={styles.society}
        testID="communication-compose-society"
      >
        <Avatar name={society.name} size="md" square tone="ink" uri={society.logoUrl ?? undefined} />
        <View style={styles.societyText}>
          <View style={styles.societyName}>
            <AppText color="neutral" numberOfLines={2} style={styles.societyNameText} variant="titleSm">
              {society.name}
            </AppText>
            {society.isVerified ? <VerifiedCheck size={15} /> : null}
          </View>
          <AppText color="neutralMuted" variant="meta">
            {COMPOSE_COPY.societyKind}
          </AppText>
        </View>
      </View>
    </View>
  );
}

type NoticeProps = {
  testID?: string;
  text: string;
  tone?: "error" | "info";
};

/** Screen 06: avviso informativo con icona; un errore usa il rosso tenue. */
export function ComposeNotice({ testID, text, tone = "info" }: NoticeProps) {
  const isError = tone === "error";

  return (
    <View
      accessibilityLiveRegion="polite"
      accessibilityRole={isError ? "alert" : undefined}
      style={[styles.notice, isError ? styles.noticeError : styles.noticeInfo]}
      testID={testID}
    >
      <Ionicons
        color={isError ? colors.danger : colors.accent}
        name={isError ? "alert-circle-outline" : "information-circle-outline"}
        size={20}
      />
      <AppText color={isError ? "danger" : "neutral"} style={styles.noticeText} variant="bodySm">
        {text}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "space-between",
    minHeight: sizes.touchTarget,
  },
  header: {
    backgroundColor: colors.surface,
    gap: spacing[8],
    paddingBottom: spacing[12],
    paddingHorizontal: spacing[20],
  },
  leading: {
    alignItems: "center",
    height: sizes.touchTarget,
    justifyContent: "center",
    marginLeft: -spacing[10],
    width: sizes.touchTarget,
  },
  notice: {
    alignItems: "flex-start",
    borderRadius: radius[12],
    flexDirection: "row",
    gap: spacing[10],
    padding: spacing[12],
  },
  noticeError: {
    backgroundColor: colors.dangerSoft,
  },
  noticeInfo: {
    backgroundColor: colors.accentSoft,
  },
  noticeText: {
    flex: 1,
  },
  pressed: {
    opacity: 0.7,
  },
  society: {
    alignItems: "center",
    flexDirection: "row",
    gap: spacing[12],
    paddingTop: spacing[4],
  },
  societyName: {
    alignItems: "center",
    flexDirection: "row",
    gap: spacing[4],
  },
  societyNameText: {
    flexShrink: 1,
  },
  societyText: {
    flex: 1,
  },
});
