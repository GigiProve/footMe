/**
 * Testi delle Comunicazioni (DAS-REV-36 §15, §16, §19, §20, §24).
 * Le stringhe tra virgolette nella task sono riportate alla lettera.
 */
export const COMMUNICATIONS_COPY = {
  // Inbox personale (§15, §24)
  inboxSearchPlaceholder: "Cerca comunicazioni",
  filterAll: "Tutte",
  filterUnread: "Non lette",
  emptyTitle: "Nessuna comunicazione",
  emptyBody: "Le comunicazioni ufficiali delle Società compariranno qui.",
  unreadEmptyTitle: "Non hai comunicazioni da leggere",
  searchEmptyTitle: "Nessuna comunicazione trovata",
  loadError: "Non è stato possibile caricare le comunicazioni.",
  retry: "Riprova",
  unreadA11y: "Non letta",
  // Dettaglio personale (§16)
  readOnOpenNotice: "La comunicazione viene segnata come letta quando la apri.",
  attachmentsTitle: "Allegati",
  unavailableTitle: "Comunicazione non disponibile",
  unavailableBody: "Questa comunicazione non è più disponibile per te.",
  detailLoadError: "Non è stato possibile caricare la comunicazione.",
  back: "Indietro",
  backToMessages: "Torna ai Messaggi",
  // Allegati (§21, screen 08)
  attachmentUnavailable: "Allegato non disponibile",
  attachmentOpen: "Apri allegato",
  // Centro della Società (§19)
  centerTitle: "Comunicazioni",
  centerSupporting: "Le comunicazioni inviate dalla Società.",
  centerSearchPlaceholder: "Cerca comunicazione",
  centerEmptyTitle: "Nessuna comunicazione",
  centerEmptyBody: "Qui troverai le comunicazioni inviate dalla Società.",
  centerSearchEmptyTitle: "Nessuna comunicazione trovata",
  centerSearchEmptyBody: "Prova con un'altra parola del titolo o del testo.",
  centerNotAuthorizedTitle: "Accesso non disponibile",
  centerNotAuthorizedBody: "Non hai più accesso alle comunicazioni di questa Società.",
  centerNoSociety: "Seleziona una Società dalla Dashboard per vedere le sue comunicazioni.",
  centerOfflineBody: "Sei offline. Le comunicazioni torneranno disponibili appena sarai di nuovo connesso.",
  backToDashboard: "Torna alla Dashboard",
  // Dettaglio amministrativo (§20)
  recipientsLabel: "Destinatari",
  readsLabel: "Letture",
  sharingLabel: "Condivisione",
  sharingAllowed: "Consentita",
  sharingNotAllowed: "Non consentita",
  contentTitle: "Contenuto",
  // Riga della Dashboard Società (DAS-REV-32 §9 «Messaggi e comunicazioni»)
  dashboardRowTitle: "Comunicazioni",
  dashboardRowBody: "Avvisi inviati dalla Società alle persone.",
} as const;
