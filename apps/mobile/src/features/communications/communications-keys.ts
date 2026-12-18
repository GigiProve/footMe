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
import type { AudienceIntent, CenterStatusFilter, CommunicationFilter, ReadStatusFilter } from "./communications-types";

export const COMMUNICATIONS_QK = {
  mine: (profileId: string) => ["communications", profileId] as const,
  myList: (profileId: string, filter: CommunicationFilter, query: string) =>
    ["communications", profileId, "list", filter, query] as const,
  myListPrefix: (profileId: string) => ["communications", profileId, "list"] as const,
  myDetail: (profileId: string, communicationId: string) =>
    ["communications", profileId, "detail", communicationId] as const,
  society: (actorId: string, clubId: string) => ["society-communications", actorId, clubId] as const,
  /**
   * DAS-REV-39 §10, §29: filtro di stato E ricerca nella chiave. Una risposta
   * lenta di un'altra vista (altro filtro, altra query) finisce sotto un'altra
   * chiave e non sostituisce quella corrente (QA-004).
   */
  societyList: (actorId: string, clubId: string, status: CenterStatusFilter, query: string) =>
    ["society-communications", actorId, clubId, "list", status, query] as const,
  societyListAll: (actorId: string, clubId: string) => ["society-communications", actorId, clubId, "list"] as const,
  /**
   * DAS-REV-39 §11: la bozza/programmata ripresa nel composer, per account e Società.
   * Fuori dal prefisso `society-communications`: le invalidazioni dei comandi
   * (invio, programma, elimina) non devono rileggere l'editor ancora montato,
   * che dopo l'invio risponderebbe «già inviata» e rifarebbe la navigazione.
   */
  societyEditor: (actorId: string, clubId: string, communicationId: string) =>
    ["society-communication-editor", actorId, clubId, communicationId] as const,
  societyDetail: (actorId: string, clubId: string, communicationId: string) =>
    ["society-communications", actorId, clubId, "detail", communicationId] as const,
  /**
   * DAS-REV-38 §11, §24: Stato lettura sotto la famiglia amministrativa
   * (account + Società + avviso), con filtro e ricerca. `societyReadsAll`
   * invalida tutte le combinazioni di un avviso insieme al dettaglio.
   */
  societyReadsAll: (actorId: string, clubId: string, communicationId: string) =>
    ["society-communications", actorId, clubId, "reads", communicationId] as const,
  societyReads: (actorId: string, clubId: string, communicationId: string, filter: ReadStatusFilter, query: string) =>
    ["society-communications", actorId, clubId, "reads", communicationId, filter, query] as const,
  /**
   * DAS-REV-38 §4, §24: proiezioni condivisa e pubblica in famiglie proprie,
   * per account: mai la cache del dettaglio personale o amministrativo.
   */
  shared: (profileId: string, messageId: string) => ["communication-shared", profileId, "message", messageId] as const,
  publicLink: (profileId: string, token: string) => ["communication-shared", profileId, "link", token] as const,
  sharedAll: (profileId: string) => ["communication-shared", profileId] as const,
  /** Tutte le Società dell'actor: un read personale può cambiare le Letture (§17). */
  societyAll: (actorId: string) => ["society-communications", actorId] as const,
  /**
   * DAS-REV-37 §24: il composer ha una famiglia propria, per account e
   * Società. Una revoca la rimuove intera; un cambio di account non la
   * eredita. La preview porta l'intento normalizzato: una risposta lenta di
   * un intento precedente finisce sotto un'altra chiave (§15, QA-040).
   */
  publishers: (actorId: string) => ["communication-compose", actorId, "publishers"] as const,
  compose: (actorId: string, clubId: string) => ["communication-compose", actorId, clubId] as const,
  composeContext: (actorId: string, clubId: string) => ["communication-compose", actorId, clubId, "context"] as const,
  composePeople: (actorId: string, clubId: string, query: string, teamIds: readonly string[]) =>
    ["communication-compose", actorId, clubId, "people", query, [...teamIds].sort().join(",")] as const,
  composePreview: (actorId: string, clubId: string, intent: AudienceIntent) =>
    [
      "communication-compose",
      actorId,
      clubId,
      "preview",
      intent.mode,
      intent.mode === "society" ? "" : [...intent.teamIds].sort().join(","),
      intent.mode === "society" ? "" : [...intent.personIds].sort().join(","),
    ] as const,
} as const;
