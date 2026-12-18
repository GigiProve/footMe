/**
 * Eventi delle Comunicazioni (DAS-REV-36 §26).
 *
 * Mai titolo, corpo, query, nomi di persone o file, URL firmati: solo fatti
 * aggregati. `communication_first_read` parte una volta per destinatario,
 * dall'esito canonico del server (`first_read`), non a ogni mount, retry o
 * riapertura. L'apertura amministrativa è un evento distinto e non è mai una
 * lettura.
 *
 * Stato reale: `setAnalyticsSink` non è mai chiamato nel progetto, quindi
 * `trackEvent` è un no-op (vedi dashboard-analytics.ts).
 */
import { trackEvent } from "../../lib/analytics";
import type { CommunicationFilter } from "./communications-types";

export function trackCommunicationsInboxOpened(): void {
  trackEvent("communications_inbox_opened", {});
}

export function trackCommunicationOpened(wasUnread: boolean): void {
  trackEvent("communication_opened", { was_unread: wasUnread });
}

export function trackCommunicationFirstRead(): void {
  trackEvent("communication_first_read", {});
}

export function trackCommunicationsSearchUsed(filter: CommunicationFilter, hasResults: boolean): void {
  trackEvent("communications_search_used", { filter, has_results: hasResults });
}

export function trackSocietyCommunicationsCenterOpened(): void {
  trackEvent("society_communications_center_opened", {});
}

export function trackSocietyCommunicationDetailOpened(canSeeReads: boolean): void {
  trackEvent("society_communication_detail_opened", { can_see_reads: canSeeReads });
}
