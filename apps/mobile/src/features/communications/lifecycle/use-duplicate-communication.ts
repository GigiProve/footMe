/**
 * Duplica una Communication inviata in una nuova bozza (DAS-REV-39 §25;
 * screen 12 → 13).
 *
 * Il server crea una NUOVA bozza indipendente (titolo originale senza «Copia
 * di», corpo, policy, riferimenti agli allegati, definizione dell'audience; mai
 * destinatari, letture, date o link) e la restituisce già persistita: il
 * composer si apre su quell'id con «Salvata», senza attendere un altro carattere
 * (§25, screen 13). L'originale non cambia.
 *
 * Idempotenza (§25): un doppio tap non crea più bozze (`pending` blocca il
 * secondo comando); un retry dopo un errore o un timeout riusa la STESSA
 * chiave per la stessa origine, quindi riconcilia la bozza già creata; una
 * nuova azione intenzionale dopo un successo usa una chiave nuova e può
 * crearne un'altra.
 *
 * Il comando richiede `communications_send` e la lettura dell'originale: il
 * chiamante nasconde «Duplica» senza `canDuplicate`, il server rivalida.
 */
import { useRef, useState } from "react";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";

import { useToast } from "../../../ui";
import { useSession } from "../../auth/use-session";
import { newInviteSessionNonce } from "../../dashboard/invites/operation-key";
import { trackCommunicationDuplicated } from "../communications-analytics";
import { LIFECYCLE_COPY } from "../communications-copy";
import { COMMUNICATIONS_QK } from "../communications-keys";
import { COMMUNICATIONS_HREFS } from "../communications-routes";
import { duplicateCommunication, toCommunicationsError } from "../communications-service";
import { commandFailureMessage, commandFailureOf } from "./lifecycle-model";

export function useDuplicateCommunication(clubId: string): { duplicate: (sourceId: string) => void; pending: boolean } {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  const { profile } = useSession();
  const params = useLocalSearchParams<{ origin?: string }>();
  const actorId = profile?.id ?? "";
  const origin = params.origin === "messages" ? "messages" : "dashboard";
  const [pending, setPending] = useState(false);
  const inFlight = useRef(false);
  /** Tentativo non concluso per questa origine: il retry ne riconcilia l'esito. */
  const attempt = useRef<{ operationKey: string; sourceId: string } | null>(null);

  const duplicate = (sourceId: string) => {
    if (inFlight.current) {
      return;
    }

    inFlight.current = true;
    setPending(true);

    const operationKey =
      attempt.current?.sourceId === sourceId ? attempt.current.operationKey : `dup:${newInviteSessionNonce()}`;

    attempt.current = { operationKey, sourceId };

    void duplicateCommunication({ clubId, operationKey, sourceId })
      .then((editor) => {
        attempt.current = null;
        trackCommunicationDuplicated();
        void queryClient.invalidateQueries({ queryKey: COMMUNICATIONS_QK.society(actorId, clubId) });
        router.push(COMMUNICATIONS_HREFS.editDraft(clubId, editor.communicationId, origin) as never);
      })
      .catch((raw: unknown) => {
        const failure = commandFailureOf(toCommunicationsError(raw));

        /* Un rifiuto del server è certo: il prossimo tentativo è un'altra azione. Un esito incerto riusa la chiave. */
        if (failure.kind !== "uncertain") {
          attempt.current = null;
        }

        showToast({
          id: "communication-duplicate-failed",
          message: failure.kind === "uncertain" ? LIFECYCLE_COPY.duplicateFailed : commandFailureMessage(failure),
        });
      })
      .finally(() => {
        inFlight.current = false;
        setPending(false);
      });
  };

  return { duplicate, pending };
}
