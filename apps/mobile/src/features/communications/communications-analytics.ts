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

// ── DAS-REV-37 §26 ─────────────────────────────────────────────────────────
// Mai titolo, corpo, nomi, ricerche, file o ID di profili: solo fatti.

export type CommunicationAudienceType = "whole_society" | "teams" | "people" | "mixed";

export function trackCommunicationCreateStarted(source: "dashboard" | "messages"): void {
  trackEvent("communication_create_started", { source });
}

export function trackCommunicationCreateStepCompleted(source: "dashboard" | "messages", step: 1 | 2): void {
  trackEvent("communication_create_step_completed", { source, step });
}

export function trackCommunicationAudienceChanged(source: "dashboard" | "messages"): void {
  trackEvent("communication_audience_changed", { source });
}

export function trackCommunicationSendStarted(input: {
  audienceType: CommunicationAudienceType;
  hasAttachments: boolean;
  shareable: boolean;
  source: "dashboard" | "messages";
}): void {
  trackEvent("communication_send_started", {
    audience_type: input.audienceType,
    has_attachments: input.hasAttachments,
    shareable: input.shareable,
    source: input.source,
  });
}

/** `recovered` = esito recuperato dopo una risposta persa (§21), non un secondo invio. */
export function trackCommunicationSent(input: {
  audienceType: CommunicationAudienceType;
  hasAttachments: boolean;
  recovered: boolean;
  shareable: boolean;
  source: "dashboard" | "messages";
}): void {
  trackEvent("communication_sent", {
    audience_type: input.audienceType,
    has_attachments: input.hasAttachments,
    recovered: input.recovered,
    shareable: input.shareable,
    source: input.source,
  });
}

export function trackCommunicationSendFailed(source: "dashboard" | "messages", category: string): void {
  trackEvent("communication_send_failed", { category, source });
}
