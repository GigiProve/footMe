/**
 * Crea comunicazione (DAS-REV-37 §5). `?origin=dashboard|messages` e
 * `?clubId=` opzionale: nessuna Communication viene creata all'apertura, e
 * il server rivalida capability e scope a ogni lettura e all'invio.
 *
 * DAS-REV-39 §11, §19: con `?communicationId=` la stessa route riprende una
 * bozza o una programmata esistente (`?step=2` riporta ai destinatari dopo un
 * «Invio non effettuato» per audience). La Società e l'id sono verificati dal
 * server, che dice anche lo stato reale (SENT non si riapre in modifica).
 */
import { CommunicationComposeScreen } from "../../src/features/communications/compose/CommunicationComposeScreen";

export default function CommunicationComposeRoute() {
  return <CommunicationComposeScreen />;
}
