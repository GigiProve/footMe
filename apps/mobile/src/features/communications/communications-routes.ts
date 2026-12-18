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
 * Nessuna route di creazione: la 37 non esiste e §12 vieta una schermata
 * «Prossimamente». Il flag è `society_communications_compose` in
 * `dashboard-features.ts`.
 */
const enc = encodeURIComponent;

export const COMMUNICATIONS_HREFS = {
  myDetail: (communicationId: string) => `/comunicazioni/${enc(communicationId)}`,
  center: () => "/(tabs)/dashboard/communications",
  societyDetail: (clubId: string, communicationId: string) =>
    `/society-communications/${enc(communicationId)}?clubId=${enc(clubId)}`,
} as const;
