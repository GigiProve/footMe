/**
 * Crea comunicazione (DAS-REV-37 §5). `?origin=dashboard|messages` e
 * `?clubId=` opzionale: nessuna Communication viene creata all'apertura, e
 * il server rivalida capability e scope a ogni lettura e all'invio.
 */
import { CommunicationComposeScreen } from "../../src/features/communications/compose/CommunicationComposeScreen";

export default function CommunicationComposeRoute() {
  return <CommunicationComposeScreen />;
}
