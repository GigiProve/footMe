/**
 * Aggancio React del saver della bozza (DAS-REV-39 §11-§13).
 *
 * Un `DraftSaver` per composer montato (il wizard è montato con `key` = actor
 * + Società, quindi un cambio di account o di Società ne crea uno nuovo e non
 * eredita nulla, §13). Lo stato osservabile passa da `useSyncExternalStore`;
 * il contenuto del form entra con `update`, ma solo con la bozza abilitata:
 * per chi non ha `can_draft` il saver non salva mai e il composer resta quello
 * della 37 (decisione 3).
 *
 * Le chiavi d'idempotenza hanno un nonce di sessione: la creazione ne ha UNA,
 * gli update una per (bozza, versione attesa, contenuto), così un retry dopo
 * una risposta persa è lo stesso intento (§12, §21).
 */
import { useEffect, useState, useSyncExternalStore } from "react";

import { useQueryClient } from "@tanstack/react-query";

import { newInviteSessionNonce, operationKeyOf } from "../../dashboard/invites/operation-key";
import { trackCommunicationDraftAutosaved, trackCommunicationDraftCreated } from "../communications-analytics";
import { COMMUNICATIONS_QK } from "../communications-keys";
import { fetchCommunicationEditor, saveCommunicationDraft } from "../communications-service";
import type { CommunicationComposeOrigin, CommunicationEditor } from "../communications-types";
import { DraftSaver, type SaverSnapshot } from "./draft-saver";
import { fieldsKey, type DraftFields } from "./lifecycle-model";

type Options = {
  actorId: string;
  clubId: string;
  enabled: boolean;
  fields: DraftFields;
  /** Bozza ripresa o duplicata: versione e contenuto confermati dal server. */
  initial: CommunicationEditor | null;
  origin: CommunicationComposeOrigin;
};

export type CommunicationDraft = {
  adopt: (editor: CommunicationEditor) => void;
  flush: DraftSaver["flush"];
  report: DraftSaver["report"];
  resume: DraftSaver["resume"];
  settle: DraftSaver["settle"];
  snapshot: SaverSnapshot;
};

export function useCommunicationDraft({ actorId, clubId, enabled, fields, initial, origin }: Options): CommunicationDraft {
  const queryClient = useQueryClient();
  const [saver] = useState(() => {
    const nonce = newInviteSessionNonce();

    return new DraftSaver({
      clubId,
      createKey: operationKeyOf(nonce, `create|${clubId}`),
      fetchCurrent: (communicationId) => fetchCommunicationEditor({ clubId, communicationId }),
      initial,
      onCreated: () => trackCommunicationDraftCreated(origin),
      onOutcome: trackCommunicationDraftAutosaved,
      /* Il Centro e il dettaglio si rileggono al prossimo ritorno a fuoco: dati
         vecchi non restano, ma nemmeno si rifà una lista a ogni autosave. */
      onSaved: () => {
        void queryClient.invalidateQueries({
          queryKey: COMMUNICATIONS_QK.society(actorId, clubId),
          refetchType: "none",
        });
      },
      operationKey: (signature) => operationKeyOf(nonce, signature),
      save: saveCommunicationDraft,
    });
  });

  const snapshot = useSyncExternalStore(saver.subscribe, saver.getSnapshot, saver.getSnapshot);
  const key = fieldsKey(fields);

  useEffect(() => {
    if (enabled) {
      saver.update(fields);
    }
    // `fields` è nuovo a ogni render: conta solo il suo contenuto normalizzato (`key`).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, key, saver]);

  useEffect(() => () => saver.pause(), [saver]);

  return {
    adopt: (editor) => saver.adopt(editor),
    flush: () => saver.flush(),
    report: (error) => saver.report(error),
    resume: () => saver.resume(),
    settle: () => saver.settle(),
    snapshot,
  };
}
