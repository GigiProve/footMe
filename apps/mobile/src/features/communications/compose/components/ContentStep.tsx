/**
 * Step 1 — Comunicazione (DAS-REV-37 §10-§12; screen 01).
 *
 * Ordine fisso: Titolo, Messaggio, Allegati, Consenti condivisione (DAS-REV-38 §13: un flag per PROLINK e link).
 * Niente Categoria, Consenti risposte, rich text o template (§3, §10): una
 * superficie di scrittura, non una card che contiene altre card. Gli errori
 * stanno sotto il campo e non cancellano il testo; il contatore compare col
 * focus o vicino al limite (§10).
 *
 * Un file in caricamento non blocca la scrittura né «Continua» (§10): è
 * l'invio finale ad aspettare. Un file fallito resta nella sua riga con
 * «Riprova» e la rimozione (§11).
 */
import { forwardRef, useImperativeHandle, useRef, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";

import { colors, radius, sizes, spacing } from "../../../../theme/tokens";
import { AppText, Input, Toggle } from "../../../../ui";
import { COMPOSE_COPY } from "../../communications-copy";
import { attachmentKind, attachmentMeta } from "../../communications-presentation";
import { charCount, cleanBody, cleanTitle, showCounter, type ComposeAttachment } from "../communication-compose-model";

export type ContentStepHandle = {
  focusField: (field: "body" | "title") => void;
};

type Props = {
  attachments: readonly ComposeAttachment[];
  attachmentsNotice: string | null;
  body: string;
  bodyError: string | null;
  bodyMax: number;
  canAddAttachment: boolean;
  onAddAttachment: () => void;
  onBodyChange: (value: string) => void;
  onRemoveAttachment: (assetId: string) => void;
  onRetryAttachment: (assetId: string) => void;
  onShareableChange: (value: boolean) => void;
  onTitleChange: (value: string) => void;
  shareable: boolean;
  title: string;
  titleError: string | null;
  titleMax: number;
};

function Counter({ max, value }: { max: number; value: number }) {
  const over = value > max;

  return (
    <AppText color={over ? "danger" : "neutralMuted"} style={styles.counter} variant="meta">
      {COMPOSE_COPY.counter(value, max)}
    </AppText>
  );
}

function AttachmentDraftRow({
  item,
  onRemove,
  onRetry,
}: {
  item: ComposeAttachment;
  onRemove: () => void;
  onRetry: () => void;
}) {
  const isPdf = attachmentKind(item.mimeType, item.fileName) === "PDF";
  const meta = attachmentMeta(item.mimeType, item.fileName, item.sizeBytes);
  const status =
    item.status === "uploading" ? COMPOSE_COPY.attachmentUploading : item.status === "error" ? item.error : null;

  return (
    <View
      accessibilityLabel={[item.fileName, meta, status].filter(Boolean).join(", ")}
      style={[styles.fileRow, item.status === "error" ? styles.fileRowError : null]}
      testID={`compose-attachment-${item.assetId}`}
    >
      <Ionicons
        color={item.status === "error" ? colors.danger : isPdf ? colors.danger : colors.textNeutral}
        name={item.status === "error" ? "alert-circle-outline" : "document-text-outline"}
        size={24}
      />
      <View style={styles.fileText}>
        <AppText color="neutral" variant="titleSm">
          {item.fileName}
        </AppText>
        <AppText color="neutralMuted" variant="meta">
          {meta}
        </AppText>
        {status ? (
          <AppText
            accessibilityLiveRegion="polite"
            color={item.status === "error" ? "danger" : "neutralMuted"}
            testID={`compose-attachment-status-${item.assetId}`}
            variant="meta"
          >
            {status}
          </AppText>
        ) : null}
        {item.status === "error" ? (
          <Pressable
            accessibilityRole="button"
            hitSlop={8}
            onPress={onRetry}
            style={styles.retry}
            testID={`compose-attachment-retry-${item.assetId}`}
          >
            <AppText color="accent" variant="metaStrong">
              {COMPOSE_COPY.attachmentRetry}
            </AppText>
          </Pressable>
        ) : null}
      </View>
      {item.status === "uploading" ? <ActivityIndicator color={colors.accent} size="small" /> : null}
      <Pressable
        accessibilityLabel={COMPOSE_COPY.attachmentRemove(item.fileName)}
        accessibilityRole="button"
        hitSlop={8}
        onPress={onRemove}
        style={styles.remove}
        testID={`compose-attachment-remove-${item.assetId}`}
      >
        <Ionicons color={colors.textNeutralMuted} name="close" size={20} />
      </Pressable>
    </View>
  );
}

export const ContentStep = forwardRef<ContentStepHandle, Props>(function ContentStep(
  {
    attachments,
    attachmentsNotice,
    body,
    bodyError,
    bodyMax,
    canAddAttachment,
    onAddAttachment,
    onBodyChange,
    onRemoveAttachment,
    onRetryAttachment,
    onShareableChange,
    onTitleChange,
    shareable,
    title,
    titleError,
    titleMax,
  },
  ref,
) {
  const titleRef = useRef<TextInput>(null);
  const bodyRef = useRef<TextInput>(null);
  const [focused, setFocused] = useState<"body" | "title" | null>(null);

  /* §25: focus sul primo errore dopo «Continua». */
  useImperativeHandle(ref, () => ({
    focusField: (field) => (field === "title" ? titleRef.current : bodyRef.current)?.focus(),
  }));

  const titleCount = charCount(cleanTitle(title));
  const bodyCount = charCount(cleanBody(body));

  return (
    <ScrollView
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.field}>
        <AppText color="neutral" nativeID="compose-title-label" variant="titleSm">
          {COMPOSE_COPY.titleLabel}
        </AppText>
        <Input
          accessibilityLabel={COMPOSE_COPY.titleLabel}
          accessibilityLabelledBy="compose-title-label"
          autoCapitalize="sentences"
          blurOnSubmit
          error={titleError !== null}
          helperText={titleError ?? undefined}
          multiline
          onBlur={() => setFocused(null)}
          onChangeText={onTitleChange}
          onFocus={() => setFocused("title")}
          placeholder={COMPOSE_COPY.titlePlaceholder}
          ref={titleRef}
          returnKeyType="next"
          style={styles.titleInput}
          testID="compose-title"
          value={title}
        />
        {showCounter(title, titleMax, focused === "title") ? <Counter max={titleMax} value={titleCount} /> : null}
      </View>

      <View style={styles.field}>
        <AppText color="neutral" nativeID="compose-body-label" variant="titleSm">
          {COMPOSE_COPY.bodyLabel}
        </AppText>
        <Input
          accessibilityLabel={COMPOSE_COPY.bodyLabel}
          accessibilityLabelledBy="compose-body-label"
          autoCapitalize="sentences"
          error={bodyError !== null}
          helperText={bodyError ?? undefined}
          multiline
          onBlur={() => setFocused(null)}
          onChangeText={onBodyChange}
          onFocus={() => setFocused("body")}
          placeholder={COMPOSE_COPY.bodyPlaceholder}
          ref={bodyRef}
          style={styles.bodyInput}
          testID="compose-body"
          textAlignVertical="top"
          value={body}
        />
        {showCounter(body, bodyMax, focused === "body") ? <Counter max={bodyMax} value={bodyCount} /> : null}
      </View>

      <View style={styles.field}>
        <View style={styles.attachmentsHead}>
          <AppText accessibilityRole="header" color="neutral" variant="titleSm">
            {COMPOSE_COPY.attachmentsLabel}
          </AppText>
          {canAddAttachment ? (
            <Pressable
              accessibilityRole="button"
              hitSlop={8}
              onPress={onAddAttachment}
              style={styles.addAttachment}
              testID="compose-add-attachment"
            >
              <AppText color="accent" variant="metaStrong">
                {COMPOSE_COPY.addAttachment}
              </AppText>
            </Pressable>
          ) : null}
        </View>
        {attachmentsNotice ? (
          <AppText accessibilityLiveRegion="polite" color="danger" testID="compose-attachments-notice" variant="meta">
            {attachmentsNotice}
          </AppText>
        ) : null}
        {attachments.map((item) => (
          <AttachmentDraftRow
            item={item}
            key={item.assetId}
            onRemove={() => onRemoveAttachment(item.assetId)}
            onRetry={() => onRetryAttachment(item.assetId)}
          />
        ))}
      </View>

      <View style={styles.share}>
        <Toggle
          label={COMPOSE_COPY.shareLabel}
          onValueChange={onShareableChange}
          value={shareable}
          variant="row"
        />
        <AppText color="neutralMuted" variant="meta">
          {COMPOSE_COPY.shareHelper}
        </AppText>
      </View>
    </ScrollView>
  );
});

const styles = StyleSheet.create({
  addAttachment: {
    justifyContent: "center",
    minHeight: sizes.touchTarget,
  },
  attachmentsHead: {
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "space-between",
  },
  bodyInput: {
    minHeight: 140,
  },
  content: {
    gap: spacing[20],
    paddingBottom: spacing[32],
    paddingHorizontal: spacing[20],
    paddingTop: spacing[4],
  },
  counter: {
    alignSelf: "flex-end",
  },
  field: {
    gap: spacing[8],
  },
  fileRow: {
    alignItems: "center",
    borderColor: colors.border,
    borderRadius: radius[16],
    borderWidth: 1,
    flexDirection: "row",
    gap: spacing[12],
    minHeight: sizes.touchTarget,
    paddingLeft: spacing[14],
    paddingRight: spacing[4],
    paddingVertical: spacing[12],
  },
  fileRowError: {
    borderColor: colors.danger,
  },
  fileText: {
    flex: 1,
    gap: spacing[4],
  },
  remove: {
    alignItems: "center",
    height: sizes.touchTarget,
    justifyContent: "center",
    width: sizes.touchTarget,
  },
  retry: {
    alignSelf: "flex-start",
    paddingTop: spacing[4],
  },
  share: {
    gap: spacing[6],
  },
  titleInput: {
    minHeight: 52,
  },
});
