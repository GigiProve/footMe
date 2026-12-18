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

// ── DAS-REV-39 §30 ─────────────────────────────────────────────────────────
// Lifecycle: solo fatti (mai titolo, corpo, destinatari, allegati, messaggio).

export function trackCommunicationDraftCreated(source: "dashboard" | "messages"): void {
  trackEvent("communication_draft_created", { source });
}

/** `outcome`: l'esito di un salvataggio, non il suo contenuto. */
export function trackCommunicationDraftAutosaved(outcome: "saved" | "conflict" | "error" | "offline"): void {
  trackEvent("communication_draft_autosaved", { outcome });
}

export function trackCommunicationDraftResumed(status: "draft" | "scheduled"): void {
  trackEvent("communication_draft_resumed", { status });
}

export function trackCommunicationScheduleOpened(reschedule: boolean): void {
  trackEvent("communication_schedule_opened", { reschedule });
}

export function trackCommunicationScheduled(input: { ambiguous: boolean; reschedule: boolean }): void {
  trackEvent(input.reschedule ? "communication_rescheduled" : "communication_scheduled", { ambiguous: input.ambiguous });
}

export function trackCommunicationScheduleFailed(reason: string): void {
  trackEvent("communication_schedule_rejected", { reason });
}

export function trackCommunicationReturnedToDraft(): void {
  trackEvent("communication_returned_to_draft", {});
}

export function trackCommunicationSendNow(outcome: "started" | "sent" | "failed" | "audience_changed"): void {
  trackEvent("communication_send_now", { outcome });
}

export function trackCommunicationPresendDeleted(status: "draft" | "scheduled"): void {
  trackEvent("communication_presend_deleted", { status });
}

export function trackCommunicationDuplicated(): void {
  trackEvent("communication_duplicated", {});
}

// ── DAS-REV-38 §29 ─────────────────────────────────────────────────────────
// Solo fatti tecnici: mai nomi, corpo, testo facoltativo, ricerche, token o
// URL. Nessun open rate, share count o visita pubblica esposti in Dashboard:
// questi eventi vanno al sink tecnico (oggi no-op).

export function trackCommunicationReadStatusOpened(): void {
  trackEvent("communication_read_status_opened", {});
}

export function trackCommunicationReadFilterUsed(filter: "all" | "read" | "unread", hasQuery: boolean): void {
  trackEvent("communication_read_filter_used", { filter, has_query: hasQuery });
}

export type CommunicationShareEvent =
  | { name: "communication_share_panel_opened" }
  | { name: "communication_share_target_selected"; selected: boolean }
  | { name: "communication_share_attempt"; deliveryCount: number; retry: boolean }
  | { name: "communication_share_accepted"; okCount: number; total: number }
  | { name: "communication_share_partial"; failedCount: number; okCount: number }
  | { name: "communication_share_failed"; total: number }
  | { name: "communication_link_copied" }
  | { name: "communication_native_sheet_opened" }
  | { name: "communication_shared_view_opened" }
  | { name: "communication_public_link_opened" };

export function trackCommunicationShare(event: CommunicationShareEvent): void {
  const { name, ...rest } = event;
  const props: Record<string, number | boolean> = {};

  for (const [key, value] of Object.entries(rest)) {
    props[key.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`)] = value as number | boolean;
  }

  trackEvent(name, props);
}
