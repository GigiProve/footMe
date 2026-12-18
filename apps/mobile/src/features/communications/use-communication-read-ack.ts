/**
 * Prima lettura del destinatario (DAS-REV-36 §17, §23).
 *
 * L'ack parte SOLO quando il dettaglio personale è autorizzato, il corpo è
 * già sullo schermo, la schermata è a fuoco e l'app è in primo piano. Un
 * prefetch, una riga di lista o un GET non sono questa azione (QA-018,
 * QA-027). Il server deriva persona e timestamp; qui si trasmette solo
 * l'intento.
 *
 * Retry limitato e idempotente sugli errori di rete (il server non crea una
 * seconda first-read), nessun popup e nessun «Ho letto». Se il commit non
 * arriva, l'intento resta: si ritenta al prossimo focus o ritorno in primo
 * piano (offline, QA-089). Sul successo si aggiornano dettaglio, Inbox (anche
 * il filtro Non lette), badge Messaggi e i riepiloghi amministrativi
 * dell'actor, senza decrementi locali: il badge si rilegge dal server.
 */
import { useCallback, useRef } from "react";
import { AppState } from "react-native";
import { useFocusEffect } from "expo-router";
import { useMutation, useQueryClient, type InfiniteData } from "@tanstack/react-query";

import { useRefetchOnActive } from "../blocking/use-refetch-on-active";
import { MESSAGING_QK } from "../messaging/messaging-keys";
import { trackCommunicationFirstRead } from "./communications-analytics";
import { COMMUNICATIONS_QK } from "./communications-keys";
import { applyReadToPages, monotonicReadAt } from "./communications-presentation";
import { isAccessDeniedError, markMyCommunicationRead } from "./communications-service";
import type {
  CommunicationFilter,
  CommunicationsPage,
  MyCommunicationDetail,
  MyCommunicationRow,
} from "./communications-types";

const MAX_RETRIES = 2;

export function useCommunicationReadAck(input: {
  communicationId: string;
  /** Il corpo è stato caricato e reso: senza questo nessun ack (§16, QA-026). */
  isContentVisible: boolean;
  profileId: string;
  readAt: string | null;
}) {
  const { communicationId, isContentVisible, profileId, readAt } = input;
  const queryClient = useQueryClient();
  const inFlight = useRef(false);

  const mutation = useMutation({
    mutationFn: () => markMyCommunicationRead(communicationId),
    onSettled: () => {
      inFlight.current = false;
    },
    onSuccess: (ack) => {
      if (!ack.readAt) {
        return;
      }

      const confirmedAt = ack.readAt;

      queryClient.setQueryData<MyCommunicationDetail>(
        COMMUNICATIONS_QK.myDetail(profileId, communicationId),
        (current) => (current ? { ...current, readAt: monotonicReadAt(current.readAt, confirmedAt) } : current),
      );

      for (const [key, data] of queryClient.getQueriesData<InfiniteData<CommunicationsPage<MyCommunicationRow>>>({
        queryKey: COMMUNICATIONS_QK.myListPrefix(profileId),
      })) {
        if (!data) continue;
        const filter = (key[3] === "unread" ? "unread" : "all") as CommunicationFilter;
        queryClient.setQueryData(key, {
          ...data,
          pages: applyReadToPages(data.pages, communicationId, confirmedAt, filter),
        });
      }

      void queryClient.invalidateQueries({ queryKey: COMMUNICATIONS_QK.myListPrefix(profileId) });
      void queryClient.invalidateQueries({ queryKey: MESSAGING_QK.badge(profileId) });
      void queryClient.invalidateQueries({ queryKey: COMMUNICATIONS_QK.societyAll(profileId) });

      if (ack.firstRead) {
        trackCommunicationFirstRead();
      }
    },
    retry: (count, error) => !isAccessDeniedError(error) && count < MAX_RETRIES,
    retryDelay: (attempt) => Math.min(1000 * 2 ** attempt, 8000),
  });

  const { mutate } = mutation;

  const attempt = useCallback(() => {
    if (!communicationId || !profileId || !isContentVisible || readAt) return;
    /* In background (o con un AppState non ancora noto al runtime) nessun ack. */
    const appState = AppState?.currentState;
    if (inFlight.current || (appState && appState !== "active")) return;

    inFlight.current = true;
    mutate();
  }, [communicationId, isContentVisible, mutate, profileId, readAt]);

  /* useCallback necessario: useFocusEffect riesegue a ogni nuova identità. */
  useFocusEffect(attempt);
  useRefetchOnActive(attempt);

  return {
    /** Stato locale distinto dalla conferma server (§17): utile ai test, non mostrato. */
    isPending: mutation.isPending,
  };
}
