/**
 * Stato lettura di una Comunicazione (DAS-REV-38 §8, §10; screen 02, 03, 12).
 *
 * Vista focalizzata fuori dalle tab, figlia del dettaglio amministrativo: back,
 * nessuna bottom navigation. Società e avviso arrivano nella route
 * (`?clubId=`); capability, scope e identità li verifica il server a ogni
 * chiamata, quindi conoscere la route o l'ID non concede accesso (QA-026).
 */
import { useLocalSearchParams } from "expo-router";

import { CommunicationReadStatusScreen } from "../../../src/features/communications/manage/CommunicationReadStatusScreen";

export default function CommunicationReadStatusRoute() {
  const { communicationId } = useLocalSearchParams<{ communicationId: string }>();

  return <CommunicationReadStatusScreen communicationId={communicationId ?? ""} />;
}
