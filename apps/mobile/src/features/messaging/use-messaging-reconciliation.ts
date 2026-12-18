/**
 * Riconciliazione dei Messaggi con il server (DAS-REV-34 §9, §10, §22).
 *
 * Montato una volta dal layout delle tab, quindi vivo per tutta la sessione:
 *  · realtime sulle **proprie** righe di `conversation_actor_states`: un mute
 *    fatto da un altro dispositivo rilegge lo stato Notifiche della
 *    conversazione, l'Inbox (icona) e il badge (QA-035). Nessun polling;
 *  · ritorno in foreground: stato Notifiche, Inbox, Comunicazioni e badge si
 *    rileggono (la scadenza di un mute è lazy sul server e un mute scaduto a
 *    telefono spento deve tornare Attive senza riaprire nulla, QA-032).
 * Le cache sono per profilo: nessun dato di un altro account viene toccato (§25).
 *
 * DAS-REV-36 §23: realtime anche sulle **proprie** righe di
 * `communication_recipients` (la RLS consegna solo quelle, solo se l'avviso è
 * inviato e disponibile). Una prima lettura su DeviceA o un nuovo avviso
 * rileggono Inbox Comunicazioni, badge e — se l'actor amministra — i
 * riepiloghi Letture. Nessun read_at di altre persone viaggia sul canale. Un
 * avviso con disponibilità futura arriva al prossimo foreground o focus.
 */
import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";

import { useRefetchOnActive } from "../blocking/use-refetch-on-active";
import { COMMUNICATIONS_QK } from "../communications/communications-keys";
import { supabase } from "../../lib/supabase";
import { NOTIFICATION_STATE_QK_PREFIX, MESSAGING_QK } from "./messaging-keys";
import { unsubscribeFromConversation } from "./messaging-service";
import { subscribeToMyActorStates } from "./mute/mute-service";

export function useMessagingReconciliation(profileId: string) {
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!profileId) {
      return undefined;
    }

    const channel = subscribeToMyActorStates(profileId, ({ conversationId }) => {
      void queryClient.invalidateQueries({
        queryKey: conversationId
          ? MESSAGING_QK.notificationState(conversationId)
          : NOTIFICATION_STATE_QK_PREFIX,
      });
      void queryClient.invalidateQueries({ queryKey: MESSAGING_QK.inbox(profileId) });
      void queryClient.invalidateQueries({ queryKey: MESSAGING_QK.badge(profileId) });
    });

    const communications = supabase
      .channel(`communication-recipients:${profileId}`)
      .on(
        "postgres_changes",
        { event: "*", filter: `profile_id=eq.${profileId}`, schema: "public", table: "communication_recipients" },
        () => {
          void queryClient.invalidateQueries({ queryKey: MESSAGING_QK.communications(profileId) });
          void queryClient.invalidateQueries({ queryKey: MESSAGING_QK.badge(profileId) });
          void queryClient.invalidateQueries({ queryKey: COMMUNICATIONS_QK.societyAll(profileId) });
        },
      )
      .subscribe();

    return () => {
      void unsubscribeFromConversation(channel);
      void unsubscribeFromConversation(communications);
    };
  }, [profileId, queryClient]);

  useRefetchOnActive(() => {
    if (!profileId) {
      return;
    }

    void queryClient.invalidateQueries({ queryKey: NOTIFICATION_STATE_QK_PREFIX });
    void queryClient.invalidateQueries({ queryKey: MESSAGING_QK.inbox(profileId) });
    void queryClient.invalidateQueries({ queryKey: MESSAGING_QK.communications(profileId) });
    void queryClient.invalidateQueries({ queryKey: MESSAGING_QK.badge(profileId) });
  });
}
