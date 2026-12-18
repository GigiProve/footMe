/**
 * Date e orari della programmazione (DAS-REV-39 §16, §10, §18, §22).
 *
 * Tutto ciò che il prodotto mostra o valida passa da qui, nel **fuso
 * dichiarato** dal server (`timezone` del contesto, `scheduled_timezone` della
 * programmata), mai in quello del telefono (§16: «Date relative come Domani
 * devono essere calcolate nel contesto di timezone dichiarato»). Il client
 * non produce mai un istante da inviare: sceglie un giorno e un'ora CIVILI e
 * li manda col fuso ricevuto; la conversione, l'ora legale (inesistente /
 * ambigua) e la finestra ammessa sono del server (decisioni 5 e 6).
 *
 * I controlli qui sono solo un pre-controllo di esperienza: il server li
 * ripete con il proprio orologio e con la stessa policy.
 *
 * Funzioni pure con `now` iniettato: si provano con un orologio controllato,
 * senza dipendere da settembre 2026 (§5).
 */
import { LIFECYCLE_COPY } from "../communications-copy";
import { formatCivilDate, parseCivilDate } from "../../dashboard/events/events-presentation";
import { nowInZone } from "../../dashboard/events/compose/event-compose-model";
import type { SchedulePolicy } from "../communications-types";

export type CivilDateTime = { date: string; time: string };

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;

/** Giorno e ora civili di un istante nel fuso dato; senza fuso, quelli del dispositivo. */
export function civilOf(instant: Date | string, timeZone: string | null): CivilDateTime | null {
  const date = typeof instant === "string" ? new Date(instant) : instant;

  if (Number.isNaN(date.getTime())) {
    return null;
  }

  if (timeZone) {
    return nowInZone(timeZone, date);
  }

  const pad = (value: number) => String(value).padStart(2, "0");

  return {
    date: `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`,
    time: `${pad(date.getHours())}:${pad(date.getMinutes())}`,
  };
}

/** Minuti civili assoluti: serve solo a confrontare e a sommare, mai come istante. */
export function civilMinutes(value: CivilDateTime): number | null {
  const parts = parseCivilDate(value.date);
  const time = /^(\d{2}):(\d{2})$/.exec(value.time);

  if (!parts || !time) {
    return null;
  }

  const [hours, minutes] = [Number(time[1]), Number(time[2])];

  if (hours > 23 || minutes > 59) {
    return null;
  }

  /* Date.UTC senza Date di calendario locale: nessun fuso del telefono nel conto. */
  return Date.UTC(parts.year, parts.month - 1, parts.day, hours, minutes) / MINUTE_MS;
}

/** Il giorno `YYYY-MM-DD` esiste davvero (30 febbraio no). */
export function isRealCivilDate(value: string): boolean {
  const parts = parseCivilDate(value);

  if (!parts) {
    return false;
  }

  const check = new Date(Date.UTC(parts.year, parts.month - 1, parts.day));

  return check.getUTCMonth() === parts.month - 1 && check.getUTCDate() === parts.day;
}

function civilDayNumber(date: string): number | null {
  const parts = parseCivilDate(date);

  return parts ? Date.UTC(parts.year, parts.month - 1, parts.day) / DAY_MS : null;
}

/** Giorni civili da `from` a `to`: 0 oggi, 1 domani, −1 ieri. */
export function civilDayDiff(from: string, to: string): number | null {
  const a = civilDayNumber(from);
  const b = civilDayNumber(to);

  return a === null || b === null ? null : b - a;
}

function addCivilDays(date: string, days: number): string {
  const parts = parseCivilDate(date);

  if (!parts) {
    return date;
  }

  const next = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + days));
  const pad = (value: number) => String(value).padStart(2, "0");

  return `${next.getUTCFullYear()}-${pad(next.getUTCMonth() + 1)}-${pad(next.getUTCDate())}`;
}

type WhenParts = { kind: "today" | "tomorrow" | "yesterday" | "date"; label: string; time: string };

function whenParts(iso: string, timeZone: string | null, now: Date): WhenParts | null {
  const at = civilOf(iso, timeZone);
  const today = civilOf(now, timeZone);

  if (!at || !today) {
    return null;
  }

  const diff = civilDayDiff(today.date, at.date);
  const currentYear = Number(today.date.slice(0, 4));
  const label = formatCivilDate(at.date, { currentYear }) ?? at.date;

  return {
    kind: diff === 0 ? "today" : diff === 1 ? "tomorrow" : diff === -1 ? "yesterday" : "date",
    label,
    time: at.time,
  };
}

/** Riga del Centro e dettaglio (screen 01, 06): «Domani, 09:00», «23 settembre, 09:00». */
export function formatScheduledWhen(iso: string, timeZone: string | null, now: Date = new Date()): string {
  const when = whenParts(iso, timeZone, now);

  if (!when) {
    return "";
  }

  const day = when.kind === "today" ? "Oggi" : when.kind === "tomorrow" ? "Domani" : when.kind === "yesterday" ? "Ieri" : when.label;

  return `${day}, ${when.time}`;
}

/** Variante parlata: «domani alle 09:00», «il 23 settembre alle 09:00». */
export function formatScheduledSpoken(iso: string, timeZone: string | null, now: Date = new Date()): string {
  const when = whenParts(iso, timeZone, now);

  if (!when) {
    return "";
  }

  const day =
    when.kind === "today" ? "oggi" : when.kind === "tomorrow" ? "domani" : when.kind === "yesterday" ? "ieri" : `il ${when.label}`;

  return `${day} alle ${when.time}`;
}

/** Screen 09: «Previsto oggi alle 09:00» — l'orario in cui l'invio avrebbe dovuto partire. */
export function formatPlannedLine(iso: string, timeZone: string | null, now: Date = new Date()): string {
  const spoken = formatScheduledSpoken(iso, timeZone, now);

  return spoken ? `${LIFECYCLE_COPY.rowPlanned} ${spoken}` : "";
}

/** «Ora italiana» per Europe/Rome (§16): un'etichetta comprensibile, non un offset fisso. */
export function timezoneLabel(timeZone: string | null): string {
  if (!timeZone) {
    return "";
  }

  return timeZone === "Europe/Rome" ? LIFECYCLE_COPY.timezoneRome : LIFECYCLE_COPY.timezoneOther(timeZone);
}

// ── Valori dello sheet (§16) ────────────────────────────────────────────────

/**
 * Valore iniziale di «Programma invio»: domani alle 09:00 nel fuso dichiarato
 * (screen 05), spostato in avanti di un giorno se non rispettasse comunque il
 * lead time. Solo un suggerimento: il server rivalida.
 */
export function defaultScheduleValue(now: Date, timeZone: string, policy: SchedulePolicy): CivilDateTime {
  const current = nowInZone(timeZone, now);
  let candidate: CivilDateTime = { date: addCivilDays(current.date, 1), time: "09:00" };
  const floor = (civilMinutes(current) ?? 0) + policy.minLeadMinutes;

  for (let guard = 0; guard < 3 && (civilMinutes(candidate) ?? 0) <= floor; guard += 1) {
    candidate = { date: addCivilDays(candidate.date, 1), time: candidate.time };
  }

  return candidate;
}

/** Valore dello sheet in Riprogramma: data e ora correnti, nel fuso con cui erano state scelte (§16). */
export function scheduleValueFrom(iso: string, timeZone: string | null): CivilDateTime | null {
  return civilOf(iso, timeZone);
}

export type ScheduleIssue = "missing" | "format" | "in_past" | "too_soon" | "too_far" | "nonexistent" | "timezone";

/**
 * Pre-controllo locale (§16): vuoto, non valido, passato, troppo vicino,
 * troppo lontano. Dopo il submit decide il server, anche se il tempo è
 * trascorso con lo sheet aperto (QA-043).
 */
export function scheduleIssue(
  value: { date: string | null; time: string | null },
  now: Date,
  timeZone: string,
  policy: SchedulePolicy,
): ScheduleIssue | null {
  if (!value.date || !value.time) {
    return "missing";
  }

  const picked = { date: value.date, time: value.time };
  const pickedMinutes = isRealCivilDate(picked.date) ? civilMinutes(picked) : null;

  if (pickedMinutes === null) {
    return "format";
  }

  const current = civilMinutes(nowInZone(timeZone, now));

  if (current === null) {
    return null;
  }

  if (pickedMinutes <= current) {
    return "in_past";
  }

  if (policy.minLeadMinutes > 0 && pickedMinutes < current + policy.minLeadMinutes) {
    return "too_soon";
  }

  if (policy.maxHorizonDays > 0 && pickedMinutes > current + policy.maxHorizonDays * 24 * 60) {
    return "too_far";
  }

  return null;
}

/** Testo inline per un motivo (locale o `COMMUNICATION_SCHEDULE_INVALID:<motivo>` del server). */
export function scheduleIssueMessage(issue: ScheduleIssue | string, policy: SchedulePolicy): string {
  switch (issue) {
    case "missing":
      return LIFECYCLE_COPY.scheduleMissing;
    case "in_past":
      return LIFECYCLE_COPY.scheduleInPast;
    case "too_soon":
      return policy.minLeadMinutes > 0 ? LIFECYCLE_COPY.scheduleTooSoon(policy.minLeadMinutes) : LIFECYCLE_COPY.scheduleInPast;
    case "too_far":
      return policy.maxHorizonDays > 0 ? LIFECYCLE_COPY.scheduleTooFar(policy.maxHorizonDays) : LIFECYCLE_COPY.scheduleFormat;
    case "nonexistent":
      return LIFECYCLE_COPY.scheduleNonexistent;
    case "timezone":
      return LIFECYCLE_COPY.scheduleTimezone;
    default:
      return LIFECYCLE_COPY.scheduleFormat;
  }
}

/** Data della riga dello sheet: «23 settembre 2026» (screen 05), con l'anno sempre. */
export function formatPickedDate(date: string | null): string {
  return (date && formatCivilDate(date, { withYear: true })) || "";
}
