/**
 * Link pubblico aperto nell'app (DAS-REV-38 §8, §20, §21; fallback in app).
 *
 * Con una sessione, dopo un tap intenzionale il resolver sceglie la proiezione
 * consentita: destinatario originale → dettaglio personale (prima lettura lì,
 * §8); altrimenti la stessa vista di sola lettura della shared view. Senza
 * sessione la route è pubblica (`session-guard-presentation`) e legge la sola
 * proiezione pubblica (§21: nessun login obbligatorio). Gli allegati si autorizzano col
 * token del link e con l'asset (§22), mai col path.
 *
 * Aprirlo non crea destinatario, Message, follow né read_at (§20).
 */
import { useEffect, useRef } from "react";
import { useRouter } from "expo-router";

import { useSession } from "../../auth/use-session";
import { trackCommunicationShare } from "../communications-analytics";
import { COMMUNICATIONS_QK } from "../communications-keys";
import { createPublicAttachmentUrl, fetchPublicCommunication, openCommunicationLink } from "../communications-service";
import { SharedCommunicationView } from "./SharedCommunicationView";
import { goBackOrToMessages, useCommunicationProjection } from "./use-communication-projection";

type Props = {
  token: string;
};

export function CommunicationLinkScreen({ token }: Props) {
  const router = useRouter();
  const { profile, session } = useSession();
  const profileId = profile?.id ?? "";
  const signedIn = !!session;

  const { projection, refetch, status } = useCommunicationProjection({
    enabled: !!token && (!signedIn || !!profileId),
    fetchProjection: () => (signedIn ? openCommunicationLink(token) : fetchPublicCommunication(token)),
    queryKey: COMMUNICATIONS_QK.publicLink(signedIn ? profileId : "anonymous", token),
  });

  /* §29: apertura del link in app, una volta per montaggio, senza token né contenuti. */
  const tracked = useRef(false);
  const isPublic = projection?.projection === "public";
  useEffect(() => {
    if (isPublic && !tracked.current) {
      tracked.current = true;
      trackCommunicationShare({ name: "communication_public_link_opened" });
    }
  }, [isPublic]);

  return (
    <SharedCommunicationView
      onBack={() => goBackOrToMessages(router)}
      onRetry={refetch}
      projection={projection}
      resolveAttachmentUrl={(attachmentId) => createPublicAttachmentUrl(token, attachmentId)}
      status={status}
      testIDPrefix="communication-link"
    />
  );
}
