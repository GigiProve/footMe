/**
 * Copy del pannello Condividi amministrativo e del menu del dettaglio SENT
 * (DAS-REV-39 §25, §26; screen 12, 14, 15). Le stringhe della tavola sono alla lettera.
 *
 * Sta nel modulo `share/` e non in `communications-copy.ts`: quel file è del lifecycle
 * (composer, Centro) e le due aree non si toccano.
 */
export const ADMIN_SHARE_COPY = {
  createPost: "Crea post da questa comunicazione",
  createPostHelper: "Pubblica come post sul feed del club",
  duplicate: "Duplica comunicazione",
  moreActions: "Altre azioni",
  sectionExternal: "Fuori da PROLINK",
  sectionProlink: "Su PROLINK",
  sendOnProlinkHelper: "Condividi in una chat o in un gruppo",
} as const;
