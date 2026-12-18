/**
 * Dettaglio della Comunicazione programmata (DAS-REV-39 §18, §22; screen 06-09,
 * 11). Corpo completo, intestazione compresa: lo monta la route del dettaglio
 * amministrativo quando il server risponde `scheduled`.
 *
 * Mostra Società, «Programmata», titolo, data e ora d'invio, audience con il
 * conteggio ATTUALE, Condivisione, messaggio e allegati; la nota «I
 * destinatari saranno aggiornati al momento dell'invio.» spiega perché il
 * numero non è quello definitivo. Nessuna riga Letture, nemmeno «non
 * disponibile»: prima dell'invio quel dato non esiste (§18, QA-050).
 *
 * Gerarchia (§18): «Invia ora» primaria, «Modifica» secondaria; il menu •••
 * porta Riprogramma invio, Torna a bozza ed Elimina comunicazione. Non
 * cinque CTA equivalenti nel corpo. Dopo un fallimento il banner «Invio non
 * effettuato» è contenuto e leggibile anche senza il rosso (icona + testo,
 * §22, §31); il contenuto resta, le azioni lecite sono le stesse.
 *
 * Data e ora si leggono nel fuso della programmata (`scheduled_timezone`),
 * non in quello del telefono (§16).
 */
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useState } from "react";

import { colors, radius, sizes, spacing } from "../../../theme/tokens";
import { ActionSheet, AppText, Badge, Button } from "../../../ui";
import { COMMUNICATIONS_COPY, COMPOSE_COPY, LIFECYCLE_COPY } from "../communications-copy";
import { sharingLabel } from "../communications-presentation";
import type { ScheduledSocietyCommunicationDetail } from "../communications-types";
import { CommunicationAttachments, CommunicationBody } from "../components/CommunicationContent";
import { CommunicationPublisher } from "../components/CommunicationPublisher";
import { LifecycleConfirmSheet } from "./LifecycleConfirmSheet";
import { ScheduleSheet } from "./ScheduleSheet";
import { formatScheduledSpoken, formatScheduledWhen } from "./lifecycle-dates";
import { failureReason } from "./lifecycle-model";
import { useScheduledCommands } from "./use-scheduled-commands";

type Props = {
  clubId: string;
  detail: ScheduledSocietyCommunicationDetail;
  onBack: () => void;
};

function SummaryRow({
  icon,
  label,
  showDivider,
  testID,
  values,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  showDivider: boolean;
  testID: string;
  values: string[];
}) {
  return (
    <View
      accessible
      accessibilityLabel={`${label}: ${values.join(", ")}`}
      style={[styles.summaryRow, showDivider ? styles.summaryDivider : null]}
      testID={testID}
    >
      <Ionicons color={colors.textNeutralMuted} name={icon} size={20} />
      <AppText color="neutralMuted" style={styles.summaryLabel} variant="bodySm">
        {label}
      </AppText>
      <View style={styles.summaryValues}>
        {values.map((value, index) => (
          <AppText
            color={index === 0 ? "neutral" : "neutralMuted"}
            key={`${index}-${value}`}
            style={styles.summaryValue}
            variant={index === 0 ? "metaStrong" : "meta"}
          >
            {value}
          </AppText>
        ))}
      </View>
    </View>
  );
}

export function ScheduledCommunicationDetail({ clubId, detail, onBack }: Props) {
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ origin?: string }>();
  const origin = params.origin === "messages" ? "messages" : "dashboard";
  const [menuOpen, setMenuOpen] = useState(false);
  const commands = useScheduledCommands({ clubId, detail, onBack, origin });

  const zone = detail.scheduledTimezone || null;
  const failed = detail.failure !== null;
  const reason = detail.failure ? failureReason(detail.failure) : null;
  const when = formatScheduledWhen(detail.scheduledAt, zone);
  /* Screen 09: «Previsto oggi alle 09:00» — l'orario in cui l'invio doveva partire. */
  const plannedSpoken = formatScheduledSpoken(detail.scheduledAt, zone);
  const audience = [
    detail.audienceLabel?.trim() || null,
    detail.currentRecipientCount === null ? null : LIFECYCLE_COPY.currentRecipients(detail.currentRecipientCount),
  ].filter((value): value is string => !!value);
  const busy = commands.busy !== null || commands.sending || commands.scheduling;

  const menuActions = [
    { icon: "time-outline" as const, id: "reschedule", label: LIFECYCLE_COPY.reschedule, onPress: commands.openSchedule },
    { icon: "document-text-outline" as const, id: "return-to-draft", label: LIFECYCLE_COPY.returnToDraft, onPress: commands.returnToDraft },
    {
      destructive: true,
      dividerBefore: true,
      icon: "trash-outline" as const,
      id: "delete",
      label: LIFECYCLE_COPY.deleteScheduled,
      onPress: commands.openDelete,
    },
  ];

  return (
    <View style={[styles.root, { paddingTop: insets.top }]} testID="scheduled-communication-detail">
      <View style={styles.bar}>
        <Pressable
          accessibilityLabel={LIFECYCLE_COPY.back}
          accessibilityRole="button"
          hitSlop={8}
          onPress={onBack}
          style={styles.barButton}
          testID="scheduled-communication-back"
        >
          <Ionicons color={colors.textNeutral} name="arrow-back" size={22} />
        </Pressable>
        {detail.canSend ? (
          <Pressable
            accessibilityLabel={LIFECYCLE_COPY.menuLabel}
            accessibilityRole="button"
            disabled={busy}
            hitSlop={8}
            onPress={() => setMenuOpen(true)}
            style={styles.barButton}
            testID="scheduled-communication-menu"
          >
            <Ionicons color={colors.textNeutral} name="ellipsis-horizontal" size={22} />
          </Pressable>
        ) : null}
      </View>

      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: spacing[24] }]}
        keyboardShouldPersistTaps="handled"
      >
        {/* Screen 09: un invio fallito non si presenta più come «Programmata»: il
            titolo della comunicazione guida la pagina e il banner sta subito sotto (§22). */}
        {failed ? null : (
          <AppText accessibilityRole="header" color="neutral" variant="headingLg">
            {LIFECYCLE_COPY.scheduledTitle}
          </AppText>
        )}

        <View style={styles.publisher}>
          <View style={styles.publisherInfo}>
            <CommunicationPublisher society={detail.society} />
          </View>
          {failed ? null : <Badge label={LIFECYCLE_COPY.statusScheduled} size="md" variant="default" />}
        </View>

        <AppText accessibilityRole="header" color="neutral" variant={failed ? "headingLg" : "headingMd"}>
          {detail.title}
        </AppText>

        {failed ? (
          <View accessibilityRole="alert" style={styles.failure} testID="scheduled-failure-banner">
            <Ionicons color={colors.danger} name="alert-circle" size={22} />
            <View style={styles.failureText}>
              <AppText color="danger" variant="titleSm">
                {LIFECYCLE_COPY.failureTitle}
              </AppText>
              <AppText color="neutral" variant="bodySm">
                {LIFECYCLE_COPY.failureSupport}
              </AppText>
              {reason ? (
                <AppText color="neutralMuted" testID="scheduled-failure-reason" variant="meta">
                  {reason}
                </AppText>
              ) : null}
            </View>
          </View>
        ) : null}

        {commands.notice ? (
          <View accessibilityLiveRegion="polite" accessibilityRole="alert" style={styles.notice} testID="scheduled-notice">
            <Ionicons color={colors.danger} name="alert-circle-outline" size={18} />
            <AppText color="danger" style={styles.noticeText} variant="bodySm">
              {commands.notice}
            </AppText>
          </View>
        ) : null}

        <View style={styles.summary}>
          <SummaryRow
            icon="time-outline"
            label={failed ? LIFECYCLE_COPY.rowPlanned : LIFECYCLE_COPY.rowSend}
            showDivider={false}
            testID="scheduled-when"
            values={[failed ? plannedSpoken : when]}
          />
          <SummaryRow
            icon="people-outline"
            label={COMMUNICATIONS_COPY.recipientsLabel}
            showDivider
            testID="scheduled-audience"
            values={audience.length > 0 ? audience : [LIFECYCLE_COPY.dynamicAudience]}
          />
          <SummaryRow
            icon="share-social-outline"
            label={COMMUNICATIONS_COPY.sharingLabel}
            showDivider
            testID="scheduled-sharing"
            values={[sharingLabel(detail.shareable)]}
          />
        </View>

        <View style={styles.section}>
          <AppText accessibilityRole="header" color="neutral" variant="headingSm">
            {LIFECYCLE_COPY.messageTitle}
          </AppText>
          <CommunicationBody body={detail.body} />
        </View>

        <CommunicationAttachments attachments={detail.attachments} />

        <View style={styles.dynamicNote} testID="scheduled-dynamic-note">
          <Ionicons color={colors.textNeutralMuted} name="information-circle-outline" size={18} />
          <AppText color="neutralMuted" style={styles.dynamicNoteText} variant="meta">
            {LIFECYCLE_COPY.dynamicAudience}
          </AppText>
        </View>
      </ScrollView>

      {detail.canSend ? (
        <View style={[styles.footer, { paddingBottom: insets.bottom + spacing[12] }]}>
          <Button
            disabled={busy}
            fullWidth
            label={LIFECYCLE_COPY.sendNow}
            loading={commands.busy === "checking"}
            onPress={commands.startSendNow}
            testID="scheduled-send-now"
          />
          <Button
            disabled={busy}
            fullWidth
            label={LIFECYCLE_COPY.edit}
            onPress={commands.edit}
            testID="scheduled-edit"
            variant="secondary"
          />
        </View>
      ) : null}

      {detail.canSend ? (
        <>
          <ActionSheet
            accessibilityLabel={LIFECYCLE_COPY.manageTitle}
            actions={menuActions}
            cancelLabel={LIFECYCLE_COPY.scheduleCancel}
            onClose={() => setMenuOpen(false)}
            showGrabber
            title={LIFECYCLE_COPY.manageTitle}
            visible={menuOpen}
          />

          <ScheduleSheet
            error={commands.scheduleError}
            initial={commands.initialSchedule}
            mode="reschedule"
            onCancel={commands.closeSchedule}
            onChange={commands.clearScheduleError}
            onSubmit={commands.submitSchedule}
            policy={commands.policy}
            submitting={commands.scheduling}
            timezone={detail.scheduledTimezone}
            visible={commands.scheduleOpen}
          />

          <LifecycleConfirmSheet
            body={COMPOSE_COPY.confirmBody(commands.sendPreview?.recipientCount ?? 0)}
            busy={commands.sending}
            confirmLabel={COMPOSE_COPY.send}
            notice={commands.sendNotice}
            note={LIFECYCLE_COPY.sendNowNote}
            onCancel={commands.cancelSendNow}
            onConfirm={commands.confirmSendNow}
            testID="scheduled-send-now-sheet"
            title={LIFECYCLE_COPY.sendNowTitle}
            visible={commands.sendPreview !== null}
          />

          <LifecycleConfirmSheet
            body={LIFECYCLE_COPY.deleteScheduledBody}
            busy={commands.busy === "delete"}
            confirmLabel={LIFECYCLE_COPY.deleteScheduled}
            destructive
            onCancel={commands.closeDelete}
            onConfirm={commands.confirmDelete}
            testID="scheduled-delete-sheet"
            title={LIFECYCLE_COPY.deleteScheduledTitle}
            visible={commands.deleteOpen}
          />
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "space-between",
    paddingHorizontal: spacing[8],
  },
  barButton: {
    alignItems: "center",
    height: sizes.touchTarget,
    justifyContent: "center",
    width: sizes.touchTarget,
  },
  content: {
    gap: spacing[16],
    paddingHorizontal: spacing[20],
    paddingTop: spacing[4],
  },
  dynamicNote: {
    alignItems: "flex-start",
    flexDirection: "row",
    gap: spacing[8],
  },
  dynamicNoteText: {
    flex: 1,
  },
  failure: {
    alignItems: "flex-start",
    backgroundColor: colors.dangerSoft,
    borderRadius: radius[12],
    flexDirection: "row",
    gap: spacing[10],
    padding: spacing[12],
  },
  failureText: {
    flex: 1,
    gap: spacing[4],
  },
  footer: {
    backgroundColor: colors.surface,
    borderTopColor: colors.border,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: spacing[8],
    paddingHorizontal: spacing[20],
    paddingTop: spacing[12],
  },
  notice: {
    alignItems: "flex-start",
    backgroundColor: colors.dangerSoft,
    borderRadius: radius[12],
    flexDirection: "row",
    gap: spacing[8],
    padding: spacing[12],
  },
  noticeText: {
    flex: 1,
  },
  publisher: {
    alignItems: "center",
    flexDirection: "row",
    gap: spacing[12],
    justifyContent: "space-between",
  },
  publisherInfo: {
    flex: 1,
  },
  root: {
    backgroundColor: colors.surface,
    flex: 1,
  },
  section: {
    gap: spacing[8],
  },
  summary: {
    borderColor: colors.border,
    borderRadius: radius[16],
    borderWidth: 1,
    paddingHorizontal: spacing[14],
  },
  summaryDivider: {
    borderTopColor: colors.divider,
    borderTopWidth: 1,
  },
  /* La label non si comprime mai (QA 320 px): lo spazio residuo va ai valori. */
  summaryLabel: {
    flexShrink: 0,
  },
  summaryRow: {
    alignItems: "center",
    flexDirection: "row",
    gap: spacing[12],
    minHeight: 52,
    paddingVertical: spacing[12],
  },
  summaryValue: {
    textAlign: "right",
  },
  summaryValues: {
    alignItems: "flex-end",
    flex: 1,
    flexShrink: 1,
    gap: spacing[4],
  },
});
