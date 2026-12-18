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
import { COMPOSE_COPY, LIFECYCLE_COPY } from "../../communications-copy";
import type { CommunicationSociety } from "../../communications-types";

export type ComposeStep = 1 | 2 | 3;

/** Microstato di salvataggio sotto la Società (DAS-REV-39 §12, screen 02): discreto, mai un toast. */
export type ComposeSaveState = {
  onRetry: (() => void) | null;
  text: string;
  tone: "error" | "muted";
};

type HeaderProps = {
  /** «Elimina bozza» (§11): assente finché la bozza non esiste sul server. */
  onMenu?: (() => void) | null;
  onLeading: () => void;
  saveState?: ComposeSaveState | null;
  society: CommunicationSociety;
  step: ComposeStep;
  title: string;
};

export function ComposeHeader({ onLeading, onMenu = null, saveState = null, society, step, title }: HeaderProps) {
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
        <View style={styles.barEnd}>
          <AppText color="neutralMuted" testID="communication-compose-step" variant="meta">
            {COMPOSE_COPY.stepOf(step)}
          </AppText>
          {onMenu ? (
            <Pressable
              accessibilityLabel={LIFECYCLE_COPY.menuLabel}
              accessibilityRole="button"
              hitSlop={8}
              onPress={onMenu}
              style={({ pressed }) => [styles.menu, pressed ? styles.pressed : null]}
              testID="communication-compose-menu"
            >
              <Ionicons color={colors.textNeutral} name="ellipsis-horizontal" size={22} />
            </Pressable>
          ) : null}
        </View>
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

      {saveState ? (
        <View
          /* Gli errori si annunciano; «Salvataggio…» / «Salvata» no, per non leggere un annuncio a ogni autosave (§31). */
          accessibilityLiveRegion={saveState.tone === "error" ? "polite" : "none"}
          style={styles.saveState}
          testID="compose-save-state"
        >
          <Ionicons
            color={saveState.tone === "error" ? colors.danger : colors.textNeutralMuted}
            name={saveState.tone === "error" ? "alert-circle-outline" : "cloud-done-outline"}
            size={16}
          />
          <AppText color={saveState.tone === "error" ? "danger" : "neutralMuted"} style={styles.saveText} variant="meta">
            {saveState.text}
          </AppText>
          {saveState.onRetry ? (
            <Pressable
              accessibilityRole="button"
              hitSlop={8}
              onPress={saveState.onRetry}
              style={styles.saveRetry}
              testID="compose-save-retry"
            >
              <AppText color="accent" variant="metaStrong">
                {LIFECYCLE_COPY.saveRetry}
              </AppText>
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

type NoticeProps = {
  /** Azione inline (es. «Ricarica», «Rimuovi»): sempre un testo, mai solo un'icona. */
  action?: { busy?: boolean; label: string; onPress: () => void; testID?: string } | null;
  testID?: string;
  text: string;
  tone?: "error" | "info";
};

/** Screen 06: avviso informativo con icona; un errore usa il rosso tenue. Screen 03: con azione «Ricarica». */
export function ComposeNotice({ action = null, testID, text, tone = "info" }: NoticeProps) {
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
      <View style={styles.noticeBody}>
        <AppText color={isError ? "danger" : "neutral"} style={styles.noticeText} variant="bodySm">
          {text}
        </AppText>
        {action ? (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ busy: action.busy === true, disabled: action.busy === true }}
            disabled={action.busy === true}
            hitSlop={8}
            onPress={action.onPress}
            style={styles.noticeAction}
            testID={action.testID}
          >
            <AppText color="accent" variant="metaStrong">
              {action.label}
            </AppText>
          </Pressable>
        ) : null}
      </View>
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
  barEnd: {
    alignItems: "center",
    flexDirection: "row",
    gap: spacing[8],
  },
  menu: {
    alignItems: "center",
    height: sizes.touchTarget,
    justifyContent: "center",
    marginRight: -spacing[10],
    width: sizes.touchTarget,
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
  noticeAction: {
    alignSelf: "flex-start",
    justifyContent: "center",
    minHeight: sizes.touchTarget,
  },
  noticeBody: {
    flex: 1,
  },
  noticeText: {
    flexShrink: 1,
  },
  pressed: {
    opacity: 0.7,
  },
  saveRetry: {
    justifyContent: "center",
    minHeight: sizes.touchTarget,
  },
  saveState: {
    alignItems: "center",
    flexDirection: "row",
    gap: spacing[6],
  },
  saveText: {
    flexShrink: 1,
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
