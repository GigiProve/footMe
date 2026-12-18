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
} as const;
