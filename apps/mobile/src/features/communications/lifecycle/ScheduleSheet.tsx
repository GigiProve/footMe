/**
 * Sheet «Programma invio» / «Riprogramma invio» (DAS-REV-39 §16; screen 05, 10).
 *
 * Uno sheet sul riepilogo o sul dettaglio, non un quarto passo né un popup
 * ridondante dopo la conferma (§15, §16): titolo, testo, Data e Ora, il fuso
 * dichiarato dal server («Ora italiana» per Europe/Rome), l'avviso che i
 * destinatari si aggiornano all'invio, la CTA e Annulla. Una sola
 * programmazione una tantum: nessuna ricorrenza (§16, QA-049).
 *
 * Il valore è CIVILE (`YYYY-MM-DD`, `HH:MM`) nel fuso ricevuto: lo sheet non
 * produce mai un istante, e il fuso del telefono non entra nel conto (QA-044).
 * Il pre-controllo locale è solo esperienza; se il tempo passa con lo sheet
 * aperto decide il server e l'errore compare inline, campi conservati
 * (QA-043). Una mutation in corso non si annulla chiudendo il foglio.
 *
 * Su iOS la ruota sta nello sheet sotto il campo toccato (un foglio dentro un
 * foglio non regge); su Android si usa il dialogo di sistema.
 */
import { useState } from "react";
import { Platform, Pressable, StyleSheet, View } from "react-native";
import DateTimePicker from "@react-native-community/datetimepicker";
import Ionicons from "@expo/vector-icons/Ionicons";

import { colors, radius, sizes, spacing } from "../../../theme/tokens";
import { AppText, BottomSheet, Button } from "../../../ui";
import { fromCivil, toCivil } from "../../dashboard/events/compose/components/CivilPickerSheet";
import { LIFECYCLE_COPY } from "../communications-copy";
import type { SchedulePolicy } from "../communications-types";
import {
  defaultScheduleValue,
  formatPickedDate,
  scheduleIssue,
  scheduleIssueMessage,
  timezoneLabel,
  type CivilDateTime,
} from "./lifecycle-dates";

type Props = {
  /** Errore del server per il tentativo appena fatto (§16): inline, campi conservati. */
  error: string | null;
  /** Valore corrente in Riprogramma; null in Programma → suggerimento «domani 09:00». */
  initial: CivilDateTime | null;
  mode: "reschedule" | "schedule";
  onCancel: () => void;
  onChange: () => void;
  onSubmit: (value: CivilDateTime) => void;
  policy: SchedulePolicy;
  submitting: boolean;
  timezone: string;
  visible: boolean;
};

type OpenPicker = "date" | "time" | null;

function FieldRow({
  icon,
  label,
  onPress,
  open,
  testID,
  value,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress: () => void;
  open: boolean;
  testID: string;
  value: string;
}) {
  return (
    <View style={styles.fieldRow}>
      <AppText color="neutralMuted" style={styles.fieldLabel} variant="bodySm">
        {label}
      </AppText>
      <Pressable
        accessibilityLabel={`${label}: ${value || LIFECYCLE_COPY.scheduleMissing}`}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={onPress}
        style={({ pressed }) => [styles.field, pressed ? styles.pressed : null]}
        testID={testID}
      >
        <Ionicons color={colors.accent} name={icon} size={20} />
        <AppText color="neutral" style={styles.fieldValue} variant="bodyLg">
          {value}
        </AppText>
      </Pressable>
    </View>
  );
}

export function ScheduleSheet({
  error,
  initial,
  mode,
  onCancel,
  onChange,
  onSubmit,
  policy,
  submitting,
  timezone,
  visible,
}: Props) {
  const [date, setDate] = useState<string | null>(null);
  const [time, setTime] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [picker, setPicker] = useState<OpenPicker>(null);
  const [opened, setOpened] = useState(false);

  /* Valori iniziali a ogni apertura (Annulla e riapri riparte da quelli veri,
     QA-047). Aggiustato durante il render, non in un effetto. */
  if (visible && !opened) {
    const now = new Date();
    /* Riprogramma (screen 10): la data corrente se è ancora valida; dopo un invio
       non effettuato è già passata e lo sheet riparte dal primo orario valido. */
    const start =
      initial && scheduleIssue(initial, now, timezone, policy) === null
        ? initial
        : defaultScheduleValue(now, timezone, policy);

    setOpened(true);
    setDate(start.date);
    setTime(start.time);
    setLocalError(null);
    setPicker(null);
  } else if (!visible && opened) {
    setOpened(false);
  }

  const reschedule = mode === "reschedule";
  const shownError = localError ?? error;
  const edit = (apply: () => void) => {
    apply();
    setLocalError(null);
    onChange();
  };

  const submit = () => {
    if (submitting) {
      return;
    }

    const issue = scheduleIssue({ date, time }, new Date(), timezone, policy);

    if (issue) {
      setLocalError(scheduleIssueMessage(issue, policy));

      return;
    }

    onSubmit({ date: date as string, time: time as string });
  };

  const toggle = (next: Exclude<OpenPicker, null>) => setPicker((current) => (current === next ? null : next));

  const nativePicker = (kind: Exclude<OpenPicker, null>) => {
    const value = fromCivil(kind, kind === "date" ? date : time);

    if (Platform.OS === "ios") {
      return (
        <DateTimePicker
          display="spinner"
          is24Hour
          locale="it-IT"
          mode={kind}
          onChange={(_event, picked) => {
            if (picked) {
              edit(() => (kind === "date" ? setDate(toCivil("date", picked)) : setTime(toCivil("time", picked))));
            }
          }}
          testID={`schedule-picker-${kind}`}
          value={value}
        />
      );
    }

    /* Android: dialogo di sistema, che conferma da sé. */
    return (
      <DateTimePicker
        display="default"
        is24Hour
        mode={kind}
        onChange={(event, picked) => {
          setPicker(null);

          if (event.type === "set" && picked) {
            edit(() => (kind === "date" ? setDate(toCivil("date", picked)) : setTime(toCivil("time", picked))));
          }
        }}
        testID={`schedule-picker-${kind}`}
        value={value}
      />
    );
  };

  return (
    <BottomSheet onClose={submitting ? () => undefined : onCancel} scrollable showHandle visible={visible}>
      <View style={styles.body} testID="schedule-sheet">
        <AppText accessibilityRole="header" color="neutral" variant="titleMd">
          {reschedule ? LIFECYCLE_COPY.rescheduleTitle : LIFECYCLE_COPY.scheduleTitle}
        </AppText>
        <AppText color="neutralMuted" variant="bodySm">
          {reschedule ? LIFECYCLE_COPY.rescheduleBody : LIFECYCLE_COPY.scheduleBody}
        </AppText>

        <View style={styles.fields}>
          <FieldRow
            icon="calendar-outline"
            label={LIFECYCLE_COPY.fieldDate}
            onPress={() => toggle("date")}
            open={picker === "date"}
            testID="schedule-date"
            value={formatPickedDate(date)}
          />
          {picker === "date" ? nativePicker("date") : null}

          <FieldRow
            icon="time-outline"
            label={LIFECYCLE_COPY.fieldTime}
            onPress={() => toggle("time")}
            open={picker === "time"}
            testID="schedule-time"
            value={time ?? ""}
          />
          {picker === "time" ? nativePicker("time") : null}
          <AppText color="neutralMuted" style={styles.zone} testID="schedule-timezone" variant="meta">
            {timezoneLabel(timezone)}
          </AppText>
        </View>

        <AppText color="neutralMuted" testID="schedule-dynamic-notice" variant="bodySm">
          {LIFECYCLE_COPY.dynamicAudience}
        </AppText>

        {shownError ? (
          <View accessibilityLiveRegion="polite" accessibilityRole="alert" style={styles.error} testID="schedule-error">
            <Ionicons color={colors.danger} name="alert-circle-outline" size={18} />
            <AppText color="danger" style={styles.errorText} variant="bodySm">
              {shownError}
            </AppText>
          </View>
        ) : null}

        <Button
          disabled={submitting}
          fullWidth
          label={reschedule ? LIFECYCLE_COPY.rescheduleCta : LIFECYCLE_COPY.scheduleCta}
          loading={submitting}
          onPress={submit}
          style={styles.primary}
          testID="schedule-submit"
        />
        {submitting ? null : (
          <Button fullWidth label={LIFECYCLE_COPY.scheduleCancel} onPress={onCancel} testID="schedule-cancel" variant="link" />
        )}
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  body: {
    gap: spacing[12],
    paddingBottom: spacing[8],
  },
  error: {
    alignItems: "flex-start",
    backgroundColor: colors.dangerSoft,
    borderRadius: radius[12],
    flexDirection: "row",
    gap: spacing[8],
    padding: spacing[12],
  },
  errorText: {
    flex: 1,
  },
  field: {
    alignItems: "center",
    backgroundColor: colors.surfaceMuted,
    borderRadius: radius[12],
    flex: 1,
    flexDirection: "row",
    gap: spacing[10],
    minHeight: sizes.touchTarget,
    paddingHorizontal: spacing[14],
  },
  fieldLabel: {
    width: 44,
  },
  fieldRow: {
    alignItems: "center",
    flexDirection: "row",
    gap: spacing[12],
  },
  fields: {
    gap: spacing[10],
    paddingTop: spacing[8],
  },
  fieldValue: {
    flexShrink: 1,
  },
  pressed: {
    opacity: 0.7,
  },
  primary: {
    marginTop: spacing[8],
  },
  zone: {
    paddingLeft: 56,
  },
});
