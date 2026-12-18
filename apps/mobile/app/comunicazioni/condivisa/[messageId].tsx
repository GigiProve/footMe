/**
 * Shared view dalla chat (DAS-REV-38 §12, §19; screen 10).
 *
 * Il parametro è l'id del MESSAGGIO, non della Communication: il resolver
 * valida accesso alla conversazione e reference. Aprire la route non segna
 * nulla come letto.
 */
import { useLocalSearchParams } from "expo-router";

import { SharedCommunicationScreen } from "../../../src/features/communications/detail/SharedCommunicationScreen";

export default function SharedCommunicationRoute() {
  const { messageId } = useLocalSearchParams<{ messageId: string }>();

  return <SharedCommunicationScreen messageId={messageId ?? ""} />;
}
