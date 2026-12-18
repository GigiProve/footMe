/**
 * Pannello «Condividi» di una Communication (DAS-REV-38 §14; screen 06 — DAS-REV-39 §26;
 * screen 14, 15).
 *
 * Dentro il `BottomSheet` (la maniglia la disegna lui) sopra il dettaglio, che
 * resta visibile e oscurato dietro: titolo, preview compatta e le azioni.
 *
 * Destinatario (DAS-REV-38, `target.admin` assente): tre righe nell'ordine canonico —
 * «Invia su PROLINK» (con chevron: porta al picker), separatore, «Copia link»,
 * «Condividi tramite…». Niente corpo, conteggio destinatari, letture né conversazioni
 * recenti: restano nella lista iniziale del picker (§14). Le app esterne le mostra il
 * sistema operativo, non una lista PROLINK (§14, §20).
 *
 * Società proprietaria (DAS-REV-39 §26, `target.admin`): due sezioni, «Su PROLINK» (Crea
 * post da questa comunicazione con helper «Pubblica come post sul feed del club»; Invia su
 * PROLINK con helper «Condividi in una chat o in un gruppo») e «Fuori da PROLINK» (Copia
 * link, Condividi tramite…). Le righe presenti le decide `adminShareSections` (tabella §26):
 * una sezione senza azioni non si disegna e il dettaglio non apre un pannello vuoto. Righe
 * interamente tappabili, icone semplici, niente griglia né pulsanti di app esterne.
 *
 * Copia link e Condividi tramite… non dipendono dalle conversazioni (§14). Un
 * errore sta qui, in una riga locale con «Riprova» dove ha senso, e il pannello
 * non si chiude (§20).
 */
import { Pressable, StyleSheet, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";

import { colors, sizes, spacing } from "../../../../theme/tokens";
import { AppText, Button, Divider } from "../../../../ui";
import { READ_SHARE_COPY } from "../../communications-copy";
import { ADMIN_SHARE_COPY } from "../communication-share-admin-copy";
import { adminShareSections, type AdminShareAction } from "../communication-share-presentation";
import type { CommunicationShareNotice, CommunicationShareTarget } from "../communication-share-types";
import { CommunicationSharePreview } from "./CommunicationSharePreview";

type Props = {
  busy: boolean;
  notice: CommunicationShareNotice | null;
  onCopyLink: () => void;
  onCreatePost?: () => void;
  onExternalShare: () => void;
  onRetryNotice: () => void;
  onSendOnProlink: () => void;
  target: CommunicationShareTarget;
};

function ActionRow({
  chevron = false,
  disabled = false,
  helper,
  icon,
  label,
  onPress,
  testID,
}: {
  chevron?: boolean;
  disabled?: boolean;
  /** Riga di spiegazione sotto l'etichetta (solo pannello amministrativo, screen 14–15). */
  helper?: string;
  icon: "create-outline" | "link-outline" | "paper-plane-outline" | "share-outline";
  label: string;
  onPress: () => void;
  testID: string;
}) {
  return (
    <Pressable
      accessibilityHint={helper}
      accessibilityLabel={label}
      accessibilityRole="button"
      accessibilityState={{ busy: disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.action, pressed ? styles.pressed : null]}
      testID={testID}
    >
      <Ionicons color={colors.accent} name={icon} size={20} />
      <View style={styles.actionText}>
        <AppText color="neutral" variant="bodyLg">
          {label}
        </AppText>
        {helper ? (
          <AppText color="neutralMuted" variant="bodySm">
            {helper}
          </AppText>
        ) : null}
      </View>
      {chevron ? <Ionicons color={colors.textNeutralMuted} name="chevron-forward" size={18} /> : null}
    </Pressable>
  );
}

export function CommunicationSharePanel({
  busy,
  notice,
  onCopyLink,
  onCreatePost,
  onExternalShare,
  onRetryNotice,
  onSendOnProlink,
  target,
}: Props) {
  const adminSections = target.admin ? adminShareSections(target.admin) : null;

  function renderAdminAction(action: AdminShareAction) {
    switch (action) {
      case "createPost":
        return (
          <ActionRow
            helper={ADMIN_SHARE_COPY.createPostHelper}
            icon="create-outline"
            key={action}
            label={ADMIN_SHARE_COPY.createPost}
            onPress={() => onCreatePost?.()}
            testID="communication-share-create-post"
          />
        );
      case "sendOnProlink":
        return (
          <ActionRow
            chevron
            helper={ADMIN_SHARE_COPY.sendOnProlinkHelper}
            icon="paper-plane-outline"
            key={action}
            label={READ_SHARE_COPY.sendOnProlink}
            onPress={onSendOnProlink}
            testID="communication-share-prolink"
          />
        );
      case "copyLink":
        return (
          <ActionRow
            disabled={busy}
            icon="link-outline"
            key={action}
            label={READ_SHARE_COPY.copyLink}
            onPress={onCopyLink}
            testID="communication-share-copy-link"
          />
        );
      case "externalShare":
        return (
          <ActionRow
            disabled={busy}
            icon="share-outline"
            key={action}
            label={READ_SHARE_COPY.externalShare}
            onPress={onExternalShare}
            testID="communication-share-external"
          />
        );
    }
  }

  return (
    <View style={styles.container} testID="communication-share-panel">
      <AppText accessibilityRole="header" color="neutral" variant="titleMd">
        {READ_SHARE_COPY.panelTitle}
      </AppText>
      <CommunicationSharePreview target={target} testID="communication-share-panel-preview" />

      {adminSections ? (
        adminSections.map((section) => (
          <View key={section.key} style={styles.section} testID={`communication-share-section-${section.key}`}>
            <AppText accessibilityRole="header" color="neutral" variant="titleSm">
              {section.key === "prolink" ? ADMIN_SHARE_COPY.sectionProlink : ADMIN_SHARE_COPY.sectionExternal}
            </AppText>
            {section.actions.map((action, index) => (
              <View key={action}>
                {index > 0 ? <Divider /> : null}
                {renderAdminAction(action)}
              </View>
            ))}
          </View>
        ))
      ) : (
        <View>
          <ActionRow
            chevron
            icon="paper-plane-outline"
            label={READ_SHARE_COPY.sendOnProlink}
            onPress={onSendOnProlink}
            testID="communication-share-prolink"
          />
          <Divider />
          <ActionRow
            disabled={busy}
            icon="link-outline"
            label={READ_SHARE_COPY.copyLink}
            onPress={onCopyLink}
            testID="communication-share-copy-link"
          />
          <ActionRow
            disabled={busy}
            icon="share-outline"
            label={READ_SHARE_COPY.externalShare}
            onPress={onExternalShare}
            testID="communication-share-external"
          />
        </View>
      )}

      {notice ? (
        <View accessibilityLiveRegion="polite" style={styles.notice} testID="communication-share-notice">
          <AppText color="neutralMuted" style={styles.noticeText} variant="bodySm">
            {notice.message}
          </AppText>
          {notice.retry ? (
            <Button
              label={READ_SHARE_COPY.retry}
              onPress={onRetryNotice}
              size="sm"
              testID="communication-share-notice-retry"
              variant="tertiary"
            />
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  action: {
    alignItems: "center",
    flexDirection: "row",
    gap: spacing[12],
    minHeight: sizes.touchTarget + spacing[8],
    paddingVertical: spacing[4],
  },
  actionText: {
    flex: 1,
    gap: spacing[4],
  },
  container: {
    gap: spacing[12],
  },
  notice: {
    alignItems: "center",
    flexDirection: "row",
    gap: spacing[8],
  },
  noticeText: {
    flex: 1,
  },
  pressed: {
    opacity: 0.6,
  },
  section: {
    gap: spacing[4],
  },
});
