/**
 * Dettaglio amministrativo di una Comunicazione (DAS-REV-36 §12, §20; screen 04).
 *
 * Flusso focalizzato fuori dalle tab: back, nessuna bottom navigation. La
 * Società arriva come `?clubId=` e il server la confronta con quella del
 * contenuto.
 */
import { useLocalSearchParams } from "expo-router";

import { SocietyCommunicationDetailScreen } from "../../src/features/communications/manage/SocietyCommunicationDetailScreen";

export default function SocietyCommunicationDetailRoute() {
  const { communicationId } = useLocalSearchParams<{ communicationId: string }>();

  return <SocietyCommunicationDetailScreen communicationId={communicationId ?? ""} />;
}
