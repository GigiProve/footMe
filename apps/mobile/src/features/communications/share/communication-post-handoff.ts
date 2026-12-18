/**
 * «Crea post da questa comunicazione» — consegna dal dettaglio al composer Post
 * (DAS-REV-39 §27, screen 16; decisione 9).
 *
 * Il testo NON viaggia mai nell'URL né in uno store: la route porta solo gli id
 * (`composer-routes.ts → communicationComposerHref`) e il composer chiede qui il
 * prefill al server, che rivalida a ogni apertura accesso amministrativo
 * all'originale SENT e `content_create` della Società. Il server restituisce
 * soltanto Società, titolo e corpo: nessun allegato, destinatario, conteggio o
 * lettura (§27). Quindi nessun PDF interno diventa contenuto pubblico per
 * inerzia.
 *
 * Questo file tiene la sola RPC e la composizione del testo, pura e testabile:
 * titolo come prima riga, poi il corpo (§27, «nel mockup il titolo è la prima
 * riga del testo»). Non esiste un campo Titolo del Post.
 */
import { supabase } from "../../../lib/supabase";
import { toCommunicationsError } from "../communications-service";

export type CommunicationPostPrefill = {
  body: string;
  societyId: string;
  societyName: string;
  title: string;
};

type RawPrefill = {
  body?: unknown;
  society_id?: unknown;
  society_name?: unknown;
  title?: unknown;
};

function str(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/** `null` se la risposta non ha una Società: non si apre un composer senza identità proprietaria. */
export function mapCommunicationPostPrefill(raw: unknown): CommunicationPostPrefill | null {
  const row = (Array.isArray(raw) ? raw[0] : raw) as RawPrefill | null | undefined;
  const societyId = str(row?.society_id);

  if (!row || societyId.length === 0) {
    return null;
  }

  return {
    body: str(row.body),
    societyId,
    societyName: str(row.society_name),
    title: str(row.title),
  };
}

/**
 * §27: «titolo come prima riga, poi il corpo». Una riga vuota li separa, come nella tavola.
 * Il limite del Post (`maxBodyLength`, dal server) taglia il testo: l'utente lo vede e lo
 * accorcia, non si pubblica nulla di troncato in silenzio perché Pubblica è esplicito.
 */
export function composePostBodyFromCommunication(
  prefill: Pick<CommunicationPostPrefill, "body" | "title">,
  maxLength: number,
): string {
  const title = prefill.title.trim();
  const body = prefill.body.trim();
  const text = title && body ? `${title}\n\n${body}` : title || body;

  /* Il composer Post conta in unità UTF-16 (`body.length`): si taglia con quel
     metro, ma a confine di code point, così una emoji non resta spezzata. */
  let out = "";

  for (const char of text) {
    if (out.length + char.length > Math.max(0, maxLength)) {
      break;
    }

    out += char;
  }

  return out;
}

export async function fetchCommunicationPostPrefill(input: {
  clubId: string;
  communicationId: string;
}): Promise<CommunicationPostPrefill> {
  const { data, error } = await supabase.rpc("fetch_communication_post_prefill", {
    p_club_id: input.clubId,
    p_communication_id: input.communicationId,
  });

  if (error) {
    throw toCommunicationsError(error);
  }

  const prefill = mapCommunicationPostPrefill(data);

  if (!prefill) {
    // Risposta senza Società: per il client è come «non disponibile» (non distinguibili, §27).
    throw toCommunicationsError({ message: "COMMUNICATION_UNAVAILABLE" });
  }

  return prefill;
}
