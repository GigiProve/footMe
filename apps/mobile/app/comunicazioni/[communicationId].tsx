/**
 * Dettaglio destinatario di una Comunicazione (DAS-REV-36 §12, §16; screen 02, 08).
 *
 * Fuori dalle tab: focalizzato, back, nessuna bottom navigation. Aprire la
 * route (anche da deep link) non segna letto: lo fa la schermata solo con il
 * corpo autorizzato e visibile.
 */
import { useLocalSearchParams } from "expo-router";

import { CommunicationDetailScreen } from "../../src/features/communications/detail/CommunicationDetailScreen";

export default function CommunicationDetailRoute() {
  const { communicationId } = useLocalSearchParams<{ communicationId: string }>();

  return <CommunicationDetailScreen communicationId={communicationId ?? ""} />;
}
