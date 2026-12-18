/**
 * Link pubblico di una Comunicazione aperto nell'app (DAS-REV-38 §8, §20, §21).
 *
 * Fallback in app dell'URL `/c/<token>` (la pagina web è la landing). La route è
 * pubblica nella guardia di sessione (`session-guard-presentation.ts`): senza
 * sessione si legge la sola proiezione pubblica, nessun login obbligatorio (§21).
 */
import { useLocalSearchParams } from "expo-router";

import { CommunicationLinkScreen } from "../../src/features/communications/detail/CommunicationLinkScreen";

export default function CommunicationLinkRoute() {
  const { token } = useLocalSearchParams<{ token: string }>();

  return <CommunicationLinkScreen token={token ?? ""} />;
}
