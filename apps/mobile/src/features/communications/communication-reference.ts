/**
 * Card Communication in chat: derivazioni pure (DAS-REV-38 §17, §19; screen 09).
 *
 * Lo snapshot del Message è una cache di presentazione (§17): Società, verifica,
 * titolo, breve estratto. Non fa fede e non è una via per leggere ciò che non è
 * più autorizzato: se il server non conferma la disponibilità per QUESTO viewer
 * (`content_available` false, snapshot assente) o lo snapshot non è quello di
 * una Communication, la card è «Contenuto non disponibile» senza motivo (§19) e
 * nessuna preview privata resta dietro il fallback.
 *
 * Il tap non usa il `communication_id`: la shared view parte dal MESSAGGIO (§19),
 * così il resolver valida prima accesso alla conversazione e reference.
 */

/** Tipo di reference che il server scrive per una Communication (§17). */
export const COMMUNICATION_REF_TYPE = "communication";

const EXCERPT_MAX = 160;

export type CommunicationReferencePreview = {
  /** Una sola riga di estratto (§19), null se il server non ne ha mandato. */
  excerpt: string | null;
  isVerified: boolean;
  logoUrl: string | null;
  societyName: string;
  title: string;
};

export type CommunicationReferenceView =
  | { available: false }
  | { available: true; messageId: string; preview: CommunicationReferencePreview };

type CommunicationReferenceColumns = {
  content_available?: boolean | null;
  content_ref_type?: string | null;
  content_snapshot?: Record<string, unknown> | null;
  message_id: string;
};

/** Il renderer sceglie il ramo dal tipo: i tipi Feed restano a `readContentReference`. */
export function isCommunicationReference(message: { content_ref_type?: string | null }): boolean {
  return message.content_ref_type === COMMUNICATION_REF_TYPE;
}

function textOf(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }

  const collapsed = value.replace(/\s+/g, " ").trim();

  return collapsed.length > 0 ? collapsed : null;
}

function shorten(value: string | null): string | null {
  if (!value || value.length <= EXCERPT_MAX) {
    return value;
  }

  return `${value.slice(0, EXCERPT_MAX).trimEnd()}…`;
}

export function readCommunicationReference(message: CommunicationReferenceColumns): CommunicationReferenceView {
  const snapshot = message.content_snapshot;

  if (
    message.content_ref_type !== COMMUNICATION_REF_TYPE ||
    message.content_available === false ||
    !message.message_id ||
    !snapshot ||
    typeof snapshot !== "object" ||
    snapshot.item_kind !== COMMUNICATION_REF_TYPE
  ) {
    return { available: false };
  }

  const title = textOf(snapshot.title);
  const societyName = textOf(snapshot.author_name);

  /* Senza Società e titolo la card non si riconosce: meglio il fallback che una card vuota. */
  if (!title || !societyName) {
    return { available: false };
  }

  return {
    available: true,
    messageId: message.message_id,
    preview: {
      excerpt: shorten(textOf(snapshot.excerpt)),
      isVerified: snapshot.author_is_verified === true,
      logoUrl: textOf(snapshot.author_avatar_url),
      societyName,
      title,
    },
  };
}

export function communicationReferenceAccessibilityLabel(
  preview: CommunicationReferencePreview,
  cardLabel: string,
): string {
  return [
    preview.isVerified ? `${preview.societyName}, verificata` : preview.societyName,
    preview.title,
    cardLabel,
  ].join(". ");
}
