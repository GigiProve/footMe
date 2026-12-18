/**
 * Query key delle Comunicazioni (DAS-REV-36 §11, §23).
 *
 * Due famiglie separate, una per proiezione: il dettaglio personale e quello
 * amministrativo della stessa `communicationId` non condividono mai la cache
 * (§11). Ogni chiave porta l'account; quelle amministrative anche la
 * Società, così un cambio di Società o di account non eredita dati (§23,
 * QA-046, QA-069). Il prefisso personale coincide con
 * `MESSAGING_QK.communications(profileId)`: la riconciliazione di Messaggi
 * (foreground, realtime) lo invalida già.
 */
import type { CommunicationFilter } from "./communications-types";

export const COMMUNICATIONS_QK = {
  mine: (profileId: string) => ["communications", profileId] as const,
  myList: (profileId: string, filter: CommunicationFilter, query: string) =>
    ["communications", profileId, "list", filter, query] as const,
  myListPrefix: (profileId: string) => ["communications", profileId, "list"] as const,
  myDetail: (profileId: string, communicationId: string) =>
    ["communications", profileId, "detail", communicationId] as const,
  society: (actorId: string, clubId: string) => ["society-communications", actorId, clubId] as const,
  societyList: (actorId: string, clubId: string, query: string) =>
    ["society-communications", actorId, clubId, "list", query] as const,
  societyDetail: (actorId: string, clubId: string, communicationId: string) =>
    ["society-communications", actorId, clubId, "detail", communicationId] as const,
  /** Tutte le Società dell'actor: un read personale può cambiare le Letture (§17). */
  societyAll: (actorId: string) => ["society-communications", actorId] as const,
} as const;
