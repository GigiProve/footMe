/**
 * Tipi del flusso Condividi di una Communication (DAS-REV-38 §14–§18).
 *
 * Il flusso estende il framework HOM-09 (`features/share`) senza riscriverlo: la
 * reference è `communication` + `communication_id` (§4, §17) e qui vive solo
 * ciò che serve a riconoscerla nel pannello e a comporre il payload esterno.
 * Mai corpo, allegati, destinatari o letture (§14, §20).
 */
import type { CommunicationSociety } from "../communications-types";

/** Quanto il dettaglio personale sa già: nessun fetch per aprire il pannello (§28). */
export type CommunicationShareTarget = {
  communicationId: string;
  society: CommunicationSociety;
  title: string;
};

/**
 * Messaggio locale del pannello (§20, §27). `retry` dice quale azione si può
 * riprovare dal messaggio stesso: l'indisponibilità della sorgente non si ritenta.
 */
export type CommunicationShareNotice = {
  message: string;
  retry: "copy" | "external" | null;
};
