/**
 * Vista «Invia su PROLINK» di una Communication (DAS-REV-38 §15, §16, §18;
 * screen 07 e 08).
 *
 * UNA sola vista a schermo intero (la presentazione compatta del §16): header
 * con back, preview della Communication, ricerca, lista unica con check,
 * «Messaggio facoltativo» e footer con «N conversazioni» + «Invia». Nessun
 * secondo passo «Avanti», nessuna seconda conferma, nessun indicatore 1 di 3
 * (§3). Le destinazioni sono quelle del resolver HOM-09/MES
 * (`useShareRecipients`): DIRECT, GROUP, persone, Società (ponte titolare) e
 * Media in un'unica lista, deduplicata, con il check e senza chip (§15).
 *
 * Il successo parziale (screen 08) sostituisce la lista con gli esiti per
 * destinazione: «Inviato» / «Invio non riuscito», summary «2 invii riusciti ·
 * 1 da riprovare» e «Riprova invio», che rimanda le sole delivery ritentabili.
 * Niente banner rosso (§3). Una destinazione definitivamente non contattabile
 * dice «Non disponibile per i messaggi» e non offre un retry infinito (§18).
 *
 * La tastiera non copre input né CTA: il blocco sotto la lista è dentro un
 * `KeyboardAvoidingView` (§3, §28), come nel picker HOM-09.
 */
import { useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { SafeAreaView } from "react-native-safe-area-context";

import { colors, sizes, spacing } from "../../../../theme/tokens";
import { AppText, Button, Input, SearchField } from "../../../../ui";
import type { ComposeStatus, RecipientStatus } from "../../../share/share-batch";
import { RecipientAvatar } from "../../../share/components/RecipientAvatar";
import { ShareRecipientRow } from "../../../share/components/ShareRecipientRow";
import { ShareStepHeader } from "../../../share/components/ShareStepHeader";
import {
  clampShareText,
  SHARE_COPY,
  SHARE_MAX_DESTINATIONS,
  shareTextCounter,
  SHARE_TEXT_MAX,
} from "../../../share/share-presentation";
import type { ShareRecipient } from "../../../share/share-types";
import { useShareRecipients } from "../../../share/use-share-recipients";
import { READ_SHARE_COPY } from "../../communications-copy";
import {
  deliveryAccessibilityLabel,
  deliveryRowView,
  footerHint,
  outcomeStatuses,
  partialSummaryLine,
  retryHelperLine,
  shareCta,
  statusLine,
} from "../communication-share-presentation";
import type { CommunicationShareTarget } from "../communication-share-types";
import { CommunicationSharePreview } from "./CommunicationSharePreview";

type Props = {
  /**
   * DAS-REV-39 §27: la vista resta montata durante il passaggio a Modal chiuso
   * (anche quello di «Crea post», che parte dal pannello): la lista dei
   * destinatari si carica solo mentre il picker è davvero aperto.
   */
  active: boolean;
  deliveryCount: number;
  hasDelivered: boolean;
  onChangeText: (text: string) => void;
  onClose: () => void;
  onLeadingPress: () => void;
  onRetry: () => void;
  onSend: () => void;
  onToggle: (recipient: ShareRecipient) => void;
  profileId: string;
  selected: ShareRecipient[];
  status: ComposeStatus;
  target: CommunicationShareTarget;
  text: string;
  textLocked: boolean;
};

export function CommunicationShareSheet(props: Props) {
  const statuses = outcomeStatuses(props.status);

  return (
    <SafeAreaView style={styles.root} testID="communication-share-sheet">
      <ShareStepHeader
        leading={props.hasDelivered ? "close" : "back"}
        onLeadingPress={props.onLeadingPress}
        title={READ_SHARE_COPY.sendOnProlink}
      />
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={styles.flex}>
        {statuses ? <OutcomesView {...props} statuses={statuses} /> : <SelectionView {...props} />}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function runCta(action: "close" | "retry" | "send", props: Props) {
  if (action === "close") {
    props.onClose();
  } else if (action === "retry") {
    props.onRetry();
  } else {
    props.onSend();
  }
}

function SelectionView(props: Props) {
  const [query, setQuery] = useState("");
  // §16, §28 (QA tastiera): con il messaggio in scrittura la preview si nasconde,
  // così la lista con le selezioni resta visibile sopra campo e CTA.
  const [writing, setWriting] = useState(false);
  const recipients = useShareRecipients({ enabled: props.active, profileId: props.profileId, query });
  const selectedKeys = new Set(props.selected.map((item) => item.key));
  const isSending = props.status.kind === "sending";
  const cta = shareCta(props.status);
  const line = statusLine(props.status);
  const isInitialLoading = recipients.isLoading && recipients.items.length === 0;
  const atLimit = props.selected.length >= SHARE_MAX_DESTINATIONS;
  // §16: con nessuna destinazione «Invia» non è eseguibile e il footer dice perché.
  const sendDisabled = cta.action === "send" && props.deliveryCount === 0;

  return (
    <View style={styles.flex}>
      <View style={styles.top}>
        {writing ? null : (
          <CommunicationSharePreview target={props.target} testID="communication-share-preview" />
        )}
        <SearchField
          onChangeText={setQuery}
          onClear={() => setQuery("")}
          placeholder={READ_SHARE_COPY.searchTargets}
          testID="communication-share-search"
          value={query}
        />
      </View>

      {isInitialLoading ? (
        <View style={styles.centered} testID="communication-share-loading">
          <ActivityIndicator color={colors.accent} />
        </View>
      ) : recipients.isError ? (
        <View accessibilityLiveRegion="polite" style={styles.centered} testID="communication-share-search-error">
          <AppText align="center" color="neutralMuted">
            {SHARE_COPY.searchError}
          </AppText>
          <Button label={SHARE_COPY.retry} onPress={recipients.retry} variant="secondary" />
        </View>
      ) : recipients.items.length === 0 ? (
        <View style={styles.centered} testID="communication-share-empty">
          <AppText align="center" color="neutral" variant="titleMd">
            {READ_SHARE_COPY.noResultsTitle}
          </AppText>
          <AppText align="center" color="neutralMuted">
            {READ_SHARE_COPY.noResultsBody}
          </AppText>
        </View>
      ) : (
        <FlatList
          contentContainerStyle={styles.list}
          data={recipients.items}
          keyboardShouldPersistTaps="handled"
          keyExtractor={(item) => item.key}
          ListFooterComponent={
            recipients.isFetchingNextPage ? (
              <ActivityIndicator color={colors.accent} style={styles.footerSpinner} />
            ) : recipients.isNextPageError ? (
              <Button
                label={SHARE_COPY.retry}
                onPress={recipients.loadMore}
                style={styles.footerRetry}
                variant="tertiary"
              />
            ) : null
          }
          onEndReached={recipients.loadMore}
          onEndReachedThreshold={0.5}
          renderItem={({ item }) => (
            <ShareRecipientRow onToggle={props.onToggle} recipient={item} selected={selectedKeys.has(item.key)} />
          )}
          style={styles.flex}
        />
      )}

      <View style={styles.bottom}>
        <Input
          disabled={props.textLocked || isSending}
          helperText={shareTextCounter(props.text)}
          label={READ_SHARE_COPY.optionalMessage}
          maxLength={SHARE_TEXT_MAX}
          multiline
          onBlur={() => setWriting(false)}
          onChangeText={(value) => props.onChangeText(clampShareText(value))}
          onFocus={() => setWriting(true)}
          placeholder={READ_SHARE_COPY.optionalMessagePlaceholder}
          style={styles.message}
          testID="communication-share-message"
          value={props.text}
        />
        {atLimit ? (
          <AppText color="neutralMuted" variant="caption">
            {SHARE_COPY.selectionLimit}
          </AppText>
        ) : null}
        {line ? (
          <AppText
            accessibilityLiveRegion="polite"
            color={props.status.kind === "failed" ? "danger" : "neutral"}
            testID="communication-share-status"
            variant="bodySm"
          >
            {line}
          </AppText>
        ) : null}
        <View style={styles.footer}>
          <AppText color="neutralMuted" style={styles.footerHint} testID="communication-share-count" variant="bodySm">
            {footerHint(props.deliveryCount)}
          </AppText>
          <Button
            accessibilityLabel={cta.label}
            disabled={sendDisabled}
            label={cta.label}
            loading={isSending}
            onPress={() => runCta(cta.action, props)}
            testID="communication-share-cta"
            variant={cta.action === "close" ? "secondary" : "primary"}
          />
        </View>
      </View>
    </View>
  );
}

function OutcomesView(props: Props & { statuses: Record<string, RecipientStatus> }) {
  const { status } = props;
  const cta = shareCta(status);
  const isSending = status.kind === "sending";
  const summary =
    status.kind === "partial"
      ? partialSummaryLine({
          failedCount: status.failedCount,
          okCount: status.okCount,
          retryCount: status.retryCount,
        })
      : null;
  const helper = status.kind === "partial" ? retryHelperLine(status.retryCount) : null;

  return (
    <View style={styles.flex}>
      <ScrollView contentContainerStyle={styles.outcomes} style={styles.flex} testID="communication-share-outcomes">
        {summary ? (
          <AppText accessibilityLiveRegion="polite" color="accent" testID="communication-share-summary" variant="titleSm">
            {summary}
          </AppText>
        ) : null}
        {status.kind === "unavailable" ? (
          <AppText accessibilityLiveRegion="polite" color="neutral" testID="communication-share-status" variant="bodySm">
            {READ_SHARE_COPY.sourceUnavailable}
          </AppText>
        ) : null}

        {props.selected.map((recipient) => {
          const state = props.statuses[recipient.key] ?? "retryable";
          const view = deliveryRowView(state);

          return (
            <View
              accessible
              accessibilityLabel={deliveryAccessibilityLabel(recipient.displayName, state)}
              key={recipient.key}
              style={styles.outcomeRow}
              testID={`communication-share-outcome-${recipient.key}`}
            >
              <RecipientAvatar recipient={recipient} size="sm" />
              <View style={styles.outcomeText}>
                <AppText color="neutral" numberOfLines={2} variant="titleSm">
                  {recipient.displayName}
                </AppText>
                <AppText color="neutralMuted" variant="bodySm">
                  {view.label}
                </AppText>
              </View>
              {view.tone === "sent" ? (
                <Ionicons color={colors.accent} name="checkmark" size={22} />
              ) : view.tone === "retry" ? (
                <Ionicons color={colors.textNeutral} name="refresh" size={22} />
              ) : (
                <Ionicons color={colors.textNeutralMuted} name="alert-circle-outline" size={22} />
              )}
            </View>
          );
        })}
      </ScrollView>

      <View style={styles.outcomeFooter}>
        {helper ? (
          <AppText color="neutralMuted" testID="communication-share-helper" variant="bodySm">
            {helper}
          </AppText>
        ) : null}
        <Button
          accessibilityLabel={cta.label}
          fullWidth
          label={cta.label}
          loading={isSending}
          onPress={() => runCta(cta.action, props)}
          size="lg"
          testID="communication-share-cta"
          variant={cta.action === "close" ? "secondary" : "primary"}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bottom: {
    gap: spacing[8],
    paddingBottom: spacing[12],
    paddingHorizontal: spacing[20],
    paddingTop: spacing[8],
  },
  centered: {
    alignItems: "center",
    flex: 1,
    gap: spacing[12],
    justifyContent: "center",
    padding: spacing[24],
  },
  flex: {
    flex: 1,
  },
  footer: {
    alignItems: "center",
    flexDirection: "row",
    gap: spacing[12],
    justifyContent: "space-between",
  },
  footerHint: {
    flex: 1,
  },
  footerRetry: {
    alignSelf: "center",
  },
  footerSpinner: {
    padding: spacing[16],
  },
  list: {
    paddingHorizontal: spacing[20],
  },
  message: {
    minHeight: sizes.touchTarget + spacing[16],
  },
  outcomeFooter: {
    gap: spacing[12],
    paddingBottom: spacing[12],
    paddingHorizontal: spacing[20],
    paddingTop: spacing[8],
  },
  outcomeRow: {
    alignItems: "center",
    borderBottomColor: colors.divider,
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    gap: spacing[12],
    minHeight: sizes.touchTarget + spacing[16],
    paddingVertical: spacing[8],
  },
  outcomeText: {
    flex: 1,
    gap: spacing[4],
  },
  outcomes: {
    gap: spacing[8],
    paddingHorizontal: spacing[20],
    paddingTop: spacing[8],
  },
  root: {
    backgroundColor: colors.surface,
    flex: 1,
  },
  top: {
    gap: spacing[12],
    paddingHorizontal: spacing[20],
    paddingVertical: spacing[8],
  },
});
