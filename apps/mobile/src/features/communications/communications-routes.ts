/**
 * Destinazioni delle Comunicazioni (DAS-REV-36 §12).
 *
 * · Dettaglio personale: `app/comunicazioni/[communicationId]`, fuori dalle
 *   tab → focalizzato, senza bottom navigation (screen 02, 08).
 * · Centro della Società: Stack della tab Dashboard, Dashboard selezionata
 *   (screen 03).
 * · Dettaglio amministrativo: flusso focalizzato fuori dalle tab (screen 04).
 *   La Società è nella route: il server la confronta con quella del contenuto
 *   (QA-046), il client non la deduce da altro.
 *
 * · Composer (DAS-REV-37 §5): `app/communication-compose`, focalizzato.
 *   Una sola route per Dashboard e Messaggi; `origin` è solo contesto.
 *
 * · DAS-REV-38 §8: Stato lettura è una vista focalizzata figlia del dettaglio
 *   amministrativo (back → stesso dettaglio). La shared view parte dal
 *   MESSAGGIO della chat, non dal communication_id (§19); il link pubblico
 *   aperto in app parte dal token (§20). Nessuna route converte in silenzio
 *   la proiezione amministrativa in quella personale.
 */
const enc = encodeURIComponent;

export const COMMUNICATIONS_HREFS = {
  myDetail: (communicationId: string) => `/comunicazioni/${enc(communicationId)}`,
  center: () => "/(tabs)/dashboard/communications",
  societyDetail: (clubId: string, communicationId: string, origin?: "dashboard" | "messages", sent = false) =>
    `/society-communications/${enc(communicationId)}?clubId=${enc(clubId)}` +
    (origin ? `&origin=${origin}` : "") +
    (sent ? "&sent=1" : ""),
  compose: (origin: "dashboard" | "messages", clubId?: string | null) =>
    `/communication-compose?origin=${origin}` + (clubId ? `&clubId=${enc(clubId)}` : ""),
  messages: () => "/(tabs)/messages",
  readStatus: (clubId: string, communicationId: string) =>
    `/society-communications/reads/${enc(communicationId)}?clubId=${enc(clubId)}`,
  shared: (messageId: string) => `/comunicazioni/condivisa/${enc(messageId)}`,
  publicLink: (token: string) => `/c/${enc(token)}`,
} as const;
