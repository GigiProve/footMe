/**
 * DAS-REV-39 §16, §10, §22 — date della programmazione nel FUSO DICHIARATO:
 * «Domani» calcolato nel fuso dichiarato (QA-044, QA-050), pre-controllo di
 * data e ora con la policy del server (QA-043), valori della fixture
 * «Riunione staff tecnico» (23/09 09:00, riprogrammata al 24/09 10:00, QA-042,
 * QA-067). Orologio iniettato: nessuna dipendenza da settembre 2026 né dal
 * fuso del telefono che esegue i test.
 */
import { describe, expect, it } from "vitest";

import {
  civilDayDiff,
  civilMinutes,
  civilOf,
  defaultScheduleValue,
  formatPickedDate,
  formatPlannedLine,
  formatScheduledSpoken,
  formatScheduledWhen,
  isRealCivilDate,
  scheduleIssue,
  scheduleIssueMessage,
  scheduleValueFrom,
  timezoneLabel,
} from "./lifecycle-dates";

/** 22 settembre 2026, 15:45 in Italia (CEST = UTC+2): il clock della tavola 1. */
const NOW = new Date("2026-09-22T13:45:00Z");
const ROME = "Europe/Rome";
const POLICY = { maxHorizonDays: 365, minLeadMinutes: 5 };

describe("giorno e ora nel fuso dichiarato", () => {
  it("un istante UTC si legge come giorno e ora civili di Roma, con l'ora legale", () => {
    expect(civilOf("2026-09-23T07:00:00Z", ROME)).toEqual({ date: "2026-09-23", time: "09:00" });
    /* Dopo il cambio d'ora (25 ottobre 2026) l'offset è UTC+1. */
    expect(civilOf("2026-12-01T08:00:00Z", ROME)).toEqual({ date: "2026-12-01", time: "09:00" });
    expect(civilOf("non-una-data", ROME)).toBeNull();
  });

  it("riprogramma: data e ora correnti precompilate come nella tavola 10", () => {
    expect(scheduleValueFrom("2026-09-24T08:00:00Z", ROME)).toEqual({ date: "2026-09-24", time: "10:00" });
  });

  it("calcolo civile: minuti, differenza di giorni, giorni inesistenti", () => {
    expect(civilMinutes({ date: "2026-09-22", time: "15:45" })).not.toBeNull();
    expect(
      (civilMinutes({ date: "2026-09-23", time: "09:00" }) as number) - (civilMinutes({ date: "2026-09-22", time: "15:45" }) as number),
    ).toBe(17 * 60 + 15);
    expect(civilMinutes({ date: "2026-09-22", time: "24:00" })).toBeNull();
    expect(civilDayDiff("2026-09-22", "2026-09-23")).toBe(1);
    expect(civilDayDiff("2026-09-22", "2026-09-21")).toBe(-1);
    expect(civilDayDiff("2026-12-31", "2027-01-01")).toBe(1);
    expect(isRealCivilDate("2026-02-30")).toBe(false);
    expect(isRealCivilDate("2026-09-23")).toBe(true);
  });
});

describe("etichette relative nel fuso dichiarato (screen 01, 06, 09)", () => {
  it("«Domani, 09:00» per il 23/09 alle 09:00 italiane, il giorno prima alle 15:45", () => {
    expect(formatScheduledWhen("2026-09-23T07:00:00Z", ROME, NOW)).toBe("Domani, 09:00");
    expect(formatScheduledSpoken("2026-09-23T07:00:00Z", ROME, NOW)).toBe("domani alle 09:00");
  });

  it("«Oggi» per lo stesso giorno, la data per gli altri, l'anno solo se diverso", () => {
    expect(formatScheduledWhen("2026-09-22T16:00:00Z", ROME, NOW)).toBe("Oggi, 18:00");
    expect(formatScheduledWhen("2026-09-24T08:00:00Z", ROME, NOW)).toBe("24 settembre, 10:00");
    expect(formatScheduledWhen("2027-09-24T08:00:00Z", ROME, NOW)).toBe("24 settembre 2027, 10:00");
    expect(formatScheduledSpoken("2026-09-24T08:00:00Z", ROME, NOW)).toBe("il 24 settembre alle 10:00");
  });

  it("mezzanotte: 22:30 UTC del 22 sono le 00:30 del 23 a Roma, quindi «Domani»", () => {
    expect(formatScheduledWhen("2026-09-22T22:30:00Z", ROME, NOW)).toBe("Domani, 00:30");
  });

  it("dopo il cambio giorno il «domani» di ieri diventa «Oggi» (QA-050)", () => {
    const nextDay = new Date("2026-09-23T05:00:00Z");

    expect(formatScheduledWhen("2026-09-23T07:00:00Z", ROME, nextDay)).toBe("Oggi, 09:00");
  });

  it("screen 09: «Previsto oggi alle 09:00»", () => {
    expect(formatPlannedLine("2026-09-22T07:00:00Z", ROME, NOW)).toBe("Previsto oggi alle 09:00");
  });

  it("una data non valida non diventa una data inventata", () => {
    expect(formatScheduledWhen("", ROME, NOW)).toBe("");
    expect(formatPlannedLine("boh", ROME, NOW)).toBe("");
  });

  it("«Ora italiana» per Europe/Rome, il fuso per gli altri; data dello sheet con l'anno", () => {
    expect(timezoneLabel("Europe/Rome")).toBe("Ora italiana");
    expect(timezoneLabel("Europe/London")).toBe("Fuso orario: Europe/London");
    expect(timezoneLabel(null)).toBe("");
    expect(formatPickedDate("2026-09-23")).toBe("23 settembre 2026");
    expect(formatPickedDate(null)).toBe("");
  });
});

describe("valori iniziali dello sheet (screen 05)", () => {
  it("domani alle 09:00 nel fuso dichiarato", () => {
    expect(defaultScheduleValue(NOW, ROME, POLICY)).toEqual({ date: "2026-09-23", time: "09:00" });
  });

  it("a cavallo della mezzanotte italiana il «domani» è quello di Roma, non quello UTC", () => {
    /* 22:30 UTC del 22 = 00:30 del 23 a Roma → domani è il 24. */
    expect(defaultScheduleValue(new Date("2026-09-22T22:30:00Z"), ROME, POLICY)).toEqual({ date: "2026-09-24", time: "09:00" });
  });
});

describe("pre-controllo di data e ora (§16; il server rivalida sempre)", () => {
  it("la fixture: 23/09/2026 alle 09:00 è valida", () => {
    expect(scheduleIssue({ date: "2026-09-23", time: "09:00" }, NOW, ROME, POLICY)).toBeNull();
    expect(scheduleIssue({ date: "2026-09-24", time: "10:00" }, NOW, ROME, POLICY)).toBeNull();
  });

  it("vuoto, formato, passato, troppo vicino, troppo lontano", () => {
    expect(scheduleIssue({ date: null, time: "09:00" }, NOW, ROME, POLICY)).toBe("missing");
    expect(scheduleIssue({ date: "2026-09-23", time: null }, NOW, ROME, POLICY)).toBe("missing");
    expect(scheduleIssue({ date: "2026-02-30", time: "09:00" }, NOW, ROME, POLICY)).toBe("format");
    expect(scheduleIssue({ date: "2026-09-23", time: "9:00" }, NOW, ROME, POLICY)).toBe("format");
    expect(scheduleIssue({ date: "2026-09-22", time: "15:00" }, NOW, ROME, POLICY)).toBe("in_past");
    expect(scheduleIssue({ date: "2026-09-22", time: "15:45" }, NOW, ROME, POLICY)).toBe("in_past");
    expect(scheduleIssue({ date: "2026-09-22", time: "15:47" }, NOW, ROME, POLICY)).toBe("too_soon");
    expect(scheduleIssue({ date: "2026-09-22", time: "15:51" }, NOW, ROME, POLICY)).toBeNull();
    expect(scheduleIssue({ date: "2028-01-01", time: "09:00" }, NOW, ROME, POLICY)).toBe("too_far");
  });

  it("senza policy (non ancora letta) il client non inventa soglie: decide il server", () => {
    const none = { maxHorizonDays: 0, minLeadMinutes: 0 };

    expect(scheduleIssue({ date: "2026-09-22", time: "15:47" }, NOW, ROME, none)).toBeNull();
    expect(scheduleIssue({ date: "2030-01-01", time: "09:00" }, NOW, ROME, none)).toBeNull();
  });

  it("il giorno è quello civile del fuso dichiarato: 00:30 italiane del 23 sono «oggi» se ora è il 23", () => {
    const lateNight = new Date("2026-09-22T22:40:00Z");

    /* Per Roma sono le 00:40 del 23: le 00:30 del 23 sono già passate. */
    expect(scheduleIssue({ date: "2026-09-23", time: "00:30" }, lateNight, ROME, POLICY)).toBe("in_past");
  });
});

describe("errori inline (§16, §31, QA-043, QA-045)", () => {
  it("copy italiano per ogni motivo del contratto, con la policy dal server", () => {
    expect(scheduleIssueMessage("in_past", POLICY)).toBe("Scegli una data e un'ora future.");
    expect(scheduleIssueMessage("too_soon", POLICY)).toBe("Scegli un orario con almeno 5 minuti di anticipo.");
    expect(scheduleIssueMessage("too_far", POLICY)).toBe("Puoi programmare l'invio entro 365 giorni.");
    expect(scheduleIssueMessage("nonexistent", POLICY)).toBe(
      "Quest'ora non esiste nel giorno del cambio dell'ora legale. Scegli un altro orario.",
    );
    expect(scheduleIssueMessage("format", POLICY)).toBe("Controlla data e ora.");
    expect(scheduleIssueMessage("timezone", POLICY)).toBe("Non è stato possibile usare il fuso orario. Riprova.");
    expect(scheduleIssueMessage("missing", POLICY)).toBe("Scegli data e ora.");
  });

  it("senza policy nota, «troppo vicino» ricade sul testo generale e non cita soglie inventate", () => {
    expect(scheduleIssueMessage("too_soon", { maxHorizonDays: 0, minLeadMinutes: 0 })).toBe("Scegli una data e un'ora future.");
    expect(scheduleIssueMessage("sconosciuto", POLICY)).toBe("Controlla data e ora.");
  });
});
