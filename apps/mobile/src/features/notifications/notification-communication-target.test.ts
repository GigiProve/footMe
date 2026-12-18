/**
 * DAS-REV-39 §23: l'alert `communication_schedule_failed` e il tap sul push di una Communication.
 * Il resolver non decide mai se l'oggetto è visibile: costruisce solo la route, e il dettaglio
 * amministrativo rivalida accesso, scope e stato (§23, QA relative).
 */
import { describe, expect, it } from "vitest";

import { notificationUnavailableMessage, resolveNotificationTarget } from "./notification-target-resolver";
import { iconNameForNotificationType } from "./notifications-helpers";
import type { NotificationTargetSource } from "./notification-types";
import {
  communicationPushHref,
  extractCommunicationPush,
  extractConversationPush,
  extractNotificationId,
  isCommunicationPush,
  isConversationPush,
} from "./push/push-presentation";

const COMM = "5f3c1a52-1c2e-4a8f-9d6b-0a1b2c3d4e5f";
const CLUB = "a1b2c3d4-0000-4000-8000-000000000001";

function alert(params: Record<string, unknown>, id = COMM): NotificationTargetSource {
  return {
    actor: null,
    data: {},
    target: { id, params, type: "communication" },
    type: "communication_schedule_failed",
  };
}

describe("resolver: communication_schedule_failed", () => {
  it("apre il dettaglio amministrativo con la Società nel path", () => {
    expect(resolveNotificationTarget(alert({ club_id: CLUB }))).toEqual({
      href: `/society-communications/${COMM}?clubId=${CLUB}`,
      kind: "route",
    });
  });

  it("senza club_id non inventa una route: destinazione non disponibile", () => {
    expect(resolveNotificationTarget(alert({}))).toEqual({ kind: "unavailable" });
    expect(resolveNotificationTarget(alert({ club_id: "  " }))).toEqual({ kind: "unavailable" });
    expect(resolveNotificationTarget(alert({ club_id: 42 }))).toEqual({ kind: "unavailable" });
  });

  it("il copy neutro di un tap non risolvibile è quello del contenuto, non del profilo", () => {
    expect(notificationUnavailableMessage(alert({}))).not.toMatch(/profilo/i);
  });

  it("ha l'icona d'allarme, come il fallimento di un contenuto programmato", () => {
    expect(iconNameForNotificationType("communication_schedule_failed", "sistema")).toBe("alert-circle-outline");
  });
});

describe("push di una Communication ricevuta (§24)", () => {
  it("legge {communication_id, kind} e porta al dettaglio personale", () => {
    const payload = extractCommunicationPush({ communication_id: COMM, kind: "communication" });

    expect(payload).toEqual({ communicationId: COMM });
    expect(payload && communicationPushHref(payload)).toBe(`/comunicazioni/${COMM}`);
  });

  it("scarta kind diversi, id non uuid e payload non oggetto", () => {
    expect(extractCommunicationPush({ communication_id: COMM, kind: "message" })).toBeNull();
    expect(extractCommunicationPush({ communication_id: COMM })).toBeNull();
    expect(extractCommunicationPush({ communication_id: "../x", kind: "communication" })).toBeNull();
    expect(extractCommunicationPush({ communication_id: "a/b?c=1", kind: "communication" })).toBeNull();
    expect(extractCommunicationPush(null)).toBeNull();
    expect(extractCommunicationPush("communication")).toBeNull();
  });

  it("non si confonde con la push chat né con una riga del Centro", () => {
    const data = { communication_id: COMM, kind: "communication" };

    expect(isCommunicationPush(data)).toBe(true);
    expect(isConversationPush(data)).toBe(false);
    expect(extractConversationPush(data)).toBeNull();
    expect(extractNotificationId(data)).toBeNull();
    expect(isCommunicationPush({ conversation_id: COMM, kind: "message" })).toBe(false);
  });
});
