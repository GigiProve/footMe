/**
 * Evento di sistema nella timeline di un gruppo (DAS-REV-33 §24, PNG 22):
 * centrato, metadata grigio neutro (DAS-REV-35 §5), senza avatar, bolla, autore o
 * action row. §21: per lo screen reader è un elemento di testo con prefisso
 * «Evento del gruppo», distinto da un messaggio PERSON; non è un controllo e non
 * è una live region, quindi l'arrivo in realtime non ruba il focus.
 */
import { StyleSheet, View } from "react-native";

import { spacing } from "../../../theme/tokens";
import { AppText } from "../../../ui";
import { formatSystemEvent, systemEventA11yLabel } from "../group-chat-presentation";
import type { ConversationMessage } from "../messaging-service";

export function SystemEventMessage({ message }: { message: ConversationMessage }) {
  return (
    <View
      accessibilityLabel={systemEventA11yLabel(message.system_event_type, message.system_payload)}
      accessibilityRole="text"
      accessible
      style={styles.wrapper}
    >
      <AppText color="neutralMuted" style={styles.text} variant="caption">
        {formatSystemEvent(message.system_event_type, message.system_payload)}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  text: {
    textAlign: "center",
  },
  wrapper: {
    alignItems: "center",
    marginBottom: spacing[12],
    paddingHorizontal: spacing[24],
  },
});
