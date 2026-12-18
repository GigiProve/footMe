/**
 * Lettura di una proiezione condivisa/pubblica (DAS-REV-38 §8, §19, §21, §24).
 *
 * Una sola query per i due ingressi (Message della chat, token del link):
 *  · nessun ack di lettura, nessuna scrittura: il resolver sceglie la
 *    proiezione e solo il dettaglio personale fa la prima lettura (§8, §23);
 *  · un accesso negato è un esito (`unavailable`), non un errore: definitivo,
 *    senza motivo e senza retry. Rete e simili restano errori, con Riprova (§21);
 *  · nessuna copia cached (§24): `gcTime: 0`, così riaprire la vista rilegge
 *    sempre e una revoca non lascia contenuto dietro lo stato indisponibile;
 *  · `personal` smista al dettaglio personale con `replace`, perché Back non
 *    torni su una route che non rende nulla (§8, QA-019).
 */
import { useEffect } from "react";
import { useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";

import { MESSAGES_INBOX_ROUTE } from "../../messaging/messaging-routes";
import { COMMUNICATIONS_HREFS } from "../communications-routes";
import { isAccessDeniedError } from "../communications-service";
import type { CommunicationProjection } from "../communications-types";
import type { SharedCommunicationStatus } from "./SharedCommunicationView";

type Input = {
  enabled: boolean;
  fetchProjection: () => Promise<CommunicationProjection>;
  queryKey: readonly unknown[];
};

export function useCommunicationProjection({ enabled, fetchProjection, queryKey }: Input) {
  const router = useRouter();

  const query = useQuery<CommunicationProjection>({
    enabled,
    gcTime: 0,
    queryFn: async () => {
      try {
        return await fetchProjection();
      } catch (error) {
        if (isAccessDeniedError(error)) {
          return { projection: "unavailable" };
        }

        throw error;
      }
    },
    queryKey,
    retry: (count) => count < 2,
    staleTime: 0,
  });

  const projection = query.data;
  const personalId = projection?.projection === "personal" ? projection.communicationId : null;

  useEffect(() => {
    if (personalId) {
      router.replace(COMMUNICATIONS_HREFS.myDetail(personalId) as never);
    }
  }, [personalId, router]);

  const status: SharedCommunicationStatus = projection ? "ready" : query.isError ? "error" : "loading";

  return { projection, refetch: () => void query.refetch(), status };
}

/** Back verso la chat di provenienza; senza storia (deep link) verso i Messaggi. */
export function goBackOrToMessages(router: ReturnType<typeof useRouter>) {
  if (router.canGoBack()) {
    router.back();
    return;
  }

  router.replace(MESSAGES_INBOX_ROUTE as never);
}
