/**
 * Shared view dalla chat (DAS-REV-38 §12, §19; screen 10).
 *
 * Marco apre dalla card una Communication di cui non è destinatario: contenuto
 * e allegato in sola lettura, back verso la chat. L'id della route è quello del
 * MESSAGGIO, mai il `communication_id`: il resolver valida accesso alla
 * conversazione e reference (§19). Un destinatario originale valido viene
 * mandato al dettaglio personale, dove avviene la prima lettura (§8): qui non
 * si segna nulla e non si duplica l'ack della 36.
 */
import { useEffect, useRef } from "react";
import { useRouter } from "expo-router";

import { useSession } from "../../auth/use-session";
import { trackCommunicationShare } from "../communications-analytics";
import { COMMUNICATIONS_QK } from "../communications-keys";
import { openSharedCommunication } from "../communications-service";
import { SharedCommunicationView } from "./SharedCommunicationView";
import { goBackOrToMessages, useCommunicationProjection } from "./use-communication-projection";

type Props = {
  messageId: string;
};

export function SharedCommunicationScreen({ messageId }: Props) {
  const router = useRouter();
  const { profile } = useSession();
  const profileId = profile?.id ?? "";

  const { projection, refetch, status } = useCommunicationProjection({
    enabled: !!profileId && !!messageId,
    fetchProjection: () => openSharedCommunication(messageId),
    queryKey: COMMUNICATIONS_QK.shared(profileId, messageId),
  });

  /* §29: apertura della shared view, una volta per montaggio, senza contenuti. */
  const tracked = useRef(false);
  const isShared = projection?.projection === "shared";
  useEffect(() => {
    if (isShared && !tracked.current) {
      tracked.current = true;
      trackCommunicationShare({ name: "communication_shared_view_opened" });
    }
  }, [isShared]);

  return (
    <SharedCommunicationView
      onBack={() => goBackOrToMessages(router)}
      onRetry={refetch}
      projection={projection}
      status={status}
      testIDPrefix="shared-communication"
    />
  );
}
