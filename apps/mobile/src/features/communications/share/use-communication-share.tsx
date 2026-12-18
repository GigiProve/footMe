/**
 * Punto di ingresso del flusso Condividi per il dettaglio di una Communication
 * (DAS-REV-38 §12, §14; stesso schema di `useContentShare`, HOM-09 §174).
 *
 *   const share = useCommunicationShare();
 *   …onPress={() => share.open({ communicationId, society, title })}
 *   …return (<>{…}{share.element}</>);
 *
 * Il tap apre solo il pannello (§14): non invia, non crea conversazioni, non
 * chiede il link e non tocca la prima lettura (§12, §23). Ogni apertura monta un
 * flusso nuovo (`key`), con batch e stato propri; finché uno è aperto un secondo
 * tap è ignorato. L'origine resta montata sotto.
 */
import { useRef, useState, type ReactElement } from "react";

import { CommunicationShareHost } from "./components/CommunicationShareHost";
import type { CommunicationShareTarget } from "./communication-share-types";

export function useCommunicationShare(): {
  element: ReactElement | null;
  open: (target: CommunicationShareTarget) => void;
} {
  const [session, setSession] = useState<{ id: number; target: CommunicationShareTarget } | null>(null);
  const counter = useRef(0);
  const isOpen = useRef(false);

  const open = (target: CommunicationShareTarget) => {
    if (isOpen.current) {
      return;
    }

    isOpen.current = true;
    counter.current += 1;
    setSession({ id: counter.current, target });
  };

  const element = session ? (
    <CommunicationShareHost
      key={session.id}
      onClosed={() => {
        isOpen.current = false;
      }}
      target={session.target}
    />
  ) : null;

  return { element, open };
}
