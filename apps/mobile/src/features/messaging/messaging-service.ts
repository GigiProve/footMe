import { RealtimeChannel } from "@supabase/supabase-js";

import { supabase } from "../../lib/supabase";
import {
  clampPageLimit,
  toMessagesPage,
  type ConversationMessagesPage,
} from "./conversation-timeline-presentation";
import type { GroupStatus } from "./group-chat-presentation";

export type ConversationSummary = {
  conversation_id: string;
  other_profile_id: string;
  other_full_name: string;
  other_role: string;
  other_region: string | null;
  other_city: string | null;
  other_primary_position: string | null;
  last_message_body: string | null;
  last_message_sent_at: string | null;
  last_message_sender_profile_id: string | null;
  unread_count: number;
};

export type MessageKind =
  | "text"
  | "contact_card"
  | "image"
  | "video"
  | "document"
  | "system_event"
  /** HOM-09 §95: testo opzionale + reference a un contenuto, un solo messaggio. */
  | "content_reference";

export type ConversationMessage = {
  message_id: string;
  body: string;
  message_kind: MessageKind;
  media_url: string | null;
  sent_at: string;
  read_at: string | null;
  shared_contact_name: string | null;
  shared_contact_phone: string | null;
  /** DAS-REV-33 §24: null solo per i SYSTEM_EVENT (nessun autore PERSON). */
  sender_profile_id: string | null;
  sender_full_name: string | null;
  system_event_type?: string | null;
  system_payload?: Record<string, unknown> | null;
  /** Ordine server della timeline (§17); assente sui payload precedenti a DAS-REV-33. */
  seq?: number;
  /**
   * HOM-09 §98–§102: solo per i `content_reference`. La reference punta al
   * contenuto canonico (§99); lo snapshot è il primo rendering e non fa fede
   * (§101). `content_available` è rivalidato dal server per il viewer (§122) e
   * lo snapshot arriva `null` se non è leggibile (§114–§118).
   */
  content_ref_type?: string | null;
  content_ref_id?: string | null;
  content_snapshot?: Record<string, unknown> | null;
  content_available?: boolean | null;
};

export async function getConversationSummaries() {
  const { data, error } = await supabase.rpc("get_conversation_summaries");

  if (error) {
    throw error;
  }

  return (data ?? []) as ConversationSummary[];
}

/**
 * DAS-REV-35 §22: una pagina della timeline, dalla più recente verso l'indietro.
 * `beforeSeq` null = ultima pagina. Il server applica il periodo di accesso e il
 * tetto del limite; qui si normalizzano ordine e cursore.
 */
export async function fetchConversationMessagesPage(input: {
  beforeSeq?: number | null;
  conversationId: string;
  limit?: number;
}): Promise<ConversationMessagesPage> {
  const limit = clampPageLimit(input.limit);
  const { data, error } = await supabase.rpc("fetch_conversation_messages_page", {
    p_before_seq: input.beforeSeq ?? null,
    p_conversation_id: input.conversationId,
    p_limit: limit,
  });

  if (error) {
    throw error;
  }

  return toMessagesPage((data ?? []) as ConversationMessage[], limit);
}

export async function markConversationRead(conversationId: string) {
  const { error } = await supabase.rpc("mark_conversation_read", {
    target_conversation_id: conversationId,
  });

  if (error) {
    throw error;
  }
}

/**
 * DAS-REV-34 §11: conferma di lettura fino a una sequence. Il server fa clamp ai
 * messaggi visibili, non retrocede mai il confine (`greatest`) e per i GROUP
 * rifiuta con `PERIOD_ENDED` un ack di un periodo non più corrente.
 */
export async function acknowledgeConversationRead(input: {
  conversationId: string;
  /** Solo GROUP: il periodo osservato dalla chat. */
  periodId: string | null;
  upToSeq: number;
}): Promise<{ lastReadSeq: number | null; unreadCount: number | null }> {
  const { data, error } = await supabase.rpc("acknowledge_conversation_read", {
    p_conversation_id: input.conversationId,
    p_period_id: input.periodId,
    p_up_to_seq: input.upToSeq,
  });

  if (error) {
    throw error;
  }

  const raw = (data ?? {}) as Record<string, unknown>;
  const num = (value: unknown) =>
    typeof value === "number" ? value : typeof value === "string" && /^\d+$/.test(value) ? Number(value) : null;

  return { lastReadSeq: num(raw.last_read_seq), unreadCount: num(raw.unread_count) };
}

/**
 * Attenzione Messaggi (DAS-REV-34 §10, DAS-REV-36 §18): un solo aggregato
 * server per badge della bottom navigation e counter della tab Comunicazioni.
 * Unità Chat = conversazioni con unread eleggibili; unità Comunicazioni =
 * avvisi disponibili non letti della PERSON. Mai il raw count dei messaggi.
 */
export type MessagesAttention = {
  communicationUnits: number;
  conversationUnits: number;
  total: number;
};

export async function fetchMessagesAttention(): Promise<MessagesAttention> {
  const { data, error } = await supabase.rpc("fetch_messages_badge_count");

  if (error) {
    throw error;
  }

  /* §18: un payload vuoto è un conteggio ignoto, non uno zero confermato. */
  if (!data || typeof data !== "object") {
    throw new Error("MESSAGES_ATTENTION_UNKNOWN");
  }

  const raw = data as Record<string, unknown>;
  const count = (value: unknown) => (typeof value === "number" && value > 0 ? value : 0);

  return {
    communicationUnits: count(raw.communication_units),
    conversationUnits: count(raw.conversation_units),
    total: count(raw.total),
  };
}

export async function sendMessage(input: {
  body: string;
  conversationId: string;
  senderProfileId: string;
}) {
  const body = input.body.trim();

  if (!body) {
    throw new Error("Scrivi un messaggio prima di inviare.");
  }

  const { error } = await supabase.from("messages").insert({
    body,
    conversation_id: input.conversationId,
    message_kind: "text",
    sender_profile_id: input.senderProfileId,
  });

  if (error) {
    throw error;
  }
}

export async function sendContactCardMessage(input: {
  contactName: string;
  conversationId: string;
  phone: string;
  senderProfileId: string;
}) {
  const contactName = input.contactName.trim();
  const phone = input.phone.trim();

  if (!contactName || !phone) {
    throw new Error("Aggiungi un numero di telefono valido prima di condividerlo.");
  }

  const { error } = await supabase.from("messages").insert({
    body: "Numero di telefono condiviso",
    conversation_id: input.conversationId,
    message_kind: "contact_card",
    sender_profile_id: input.senderProfileId,
    shared_contact_name: contactName,
    shared_contact_phone: phone,
  });

  if (error) {
    throw error;
  }
}

export async function getShareablePhoneContact(profileId: string) {
  const { data, error } = await supabase
    .from("profile_private_contacts")
    .select("phone, profiles!inner(full_name)")
    .eq("profile_id", profileId)
    .maybeSingle();

  if (error) {
    throw error;
  }

  // Supabase join payloads can be typed as either a nested object or a single-item
  // array depending on generated relation metadata, so normalize both shapes.
  const relatedProfile = Array.isArray(data?.profiles)
    ? data.profiles[0]
    : data?.profiles;

  return {
    fullName: relatedProfile?.full_name ?? "",
    phone: data?.phone ?? "",
  };
}

/**
 * `onChange` riceve il tipo dell'evento di sistema quando il cambio è un
 * SYSTEM_EVENT (DAS-REV-33 §24): la chat ricarica la testata del gruppo.
 */
export function subscribeToConversation(
  conversationId: string,
  onChange: (change?: { systemEventType: string | null }) => void,
) {
  const channel: RealtimeChannel = supabase
    .channel(`conversation:${conversationId}`)
    .on(
      "postgres_changes",
      {
        event: "*",
        filter: `conversation_id=eq.${conversationId}`,
        schema: "public",
        table: "messages",
      },
      (payload) => {
        const type = (payload.new as { system_event_type?: unknown } | null)?.system_event_type;

        onChange({ systemEventType: typeof type === "string" ? type : null });
      },
    )
    .subscribe();

  return channel;
}

/**
 * DAS-REV-33 §26: fine di un periodo di appartenenza del viewer. La RLS
 * mostra solo i propri periodi; il filtro per profilo evita il rumore.
 * `scope` distingue il canale della chat da quello dell'Inbox (due canali con
 * lo stesso topic non convivono). `onChange` riceve la riga grezza: la
 * decisione è in group-chat-presentation.
 */
export function subscribeToMyGroupPeriods(
  scope: string,
  profileId: string,
  onChange: (record: unknown) => void,
) {
  const channel: RealtimeChannel = supabase
    .channel(`group-periods:${scope}:${profileId}`)
    .on(
      "postgres_changes",
      {
        event: "UPDATE",
        filter: `profile_id=eq.${profileId}`,
        schema: "public",
        // Vista-tabella `society_group_member_access`: solo le righe proprie,
        // con id periodo, ended_at e revoked_kind. La tabella dei periodi è chiusa.
        table: "society_group_member_access",
      },
      (payload) => onChange(payload.new),
    )
    .subscribe();

  return channel;
}

export async function unsubscribeFromConversation(channel: RealtimeChannel) {
  await supabase.removeChannel(channel);
}

export type InboxConversation = {
  conversation_id: string;
  conversation_type: "direct" | "group";
  display_title: string;
  avatar_url: string | null;
  other_profile_id: string | null;
  participant_count: number;
  last_message_body: string | null;
  last_message_kind: string | null;
  last_message_sent_at: string | null;
  last_message_sender_profile_id: string | null;
  last_message_sender_name: string | null;
  unread_count: number;
  archived: boolean;
  blocked_by_me: boolean;
  /** HOM-12 §116: una DIRECT bloccata non è una destinazione di condivisione valida. */
  can_send?: boolean;
  /** DAS-REV-32 §5: path privato dell'immagine dei gruppi organizzativi, altrimenti null. */
  group_avatar_path: string | null;
  /** DAS-REV-33 §21: null per le non-gruppo e i gruppi legacy. */
  group_status?: GroupStatus | null;
  /**
   * DAS-REV-33 §24: colonne opzionali per formattare l'anteprima di un
   * SYSTEM_EVENT; se il server non le manda, l'anteprima usa il body.
   */
  last_message_system_event_type?: string | null;
  last_message_system_payload?: Record<string, unknown> | null;
  /**
   * DAS-REV-34 §10, §11: colonne in coda a `fetch_inbox_conversations`. Opzionali:
   * un server precedente non le manda e la riga resta quella di prima (nessun mute).
   * `is_muted` è il mute effettivo valutato dal server; `unread_count` resta il
   * numero reale di non letti (la riga muta non lo nasconde, QA-026).
   */
  is_muted?: boolean;
  mute_option?: string | null;
  muted_until?: string | null;
  period_id?: string | null;
  state_version?: number | null;
  last_read_seq?: number | null;
  max_seq?: number | null;
};

export async function fetchInboxConversations(
  limit = 50,
  offset = 0,
  includeArchived = false,
): Promise<InboxConversation[]> {
  const { data, error } = await supabase.rpc("fetch_inbox_conversations", {
    p_limit: limit,
    p_offset: offset,
    p_include_archived: includeArchived,
  });

  if (error) {
    throw error;
  }

  return (data ?? []) as InboxConversation[];
}

export type DirectConversationMeta = {
  other_profile_id: string;
  other_full_name: string;
  other_avatar_url: string | null;
  other_role: string;
  other_primary_position: string | null;
  club_id: string | null;
  club_name: string | null;
  club_category: string | null;
  mutual_follow: boolean;
  representation_active: boolean;
  representation_type: string | null;
  roster_linked: boolean;
  shortlisted: boolean;
  i_have_sent: boolean;
  other_has_sent: boolean;
  blocked_by_me: boolean;
  /**
   * HOM-12 §107, §110: `false` se c'è un Block in QUALUNQUE direzione, senza dire chi ha
   * bloccato. Assente su un server precedente: vale «si può scrivere» (il server rifiuta
   * comunque l'invio, §110).
   */
  can_send?: boolean;
  archived: boolean;
  application_id: string | null;
  application_status: string | null;
  ad_id: string | null;
  ad_title: string | null;
  applicant_full_name: string | null;
};

export async function openDirectConversation(
  targetProfileId: string,
  applicationId?: string,
): Promise<string> {
  const { data, error } = await supabase.rpc("open_direct_conversation", {
    target_profile_id: targetProfileId,
    p_application_id: applicationId ?? null,
  });

  if (error) {
    throw error;
  }

  return data as string;
}

export async function fetchDirectConversationMeta(
  conversationId: string,
): Promise<DirectConversationMeta | null> {
  const { data, error } = await supabase.rpc("fetch_direct_conversation_meta", {
    target_conversation_id: conversationId,
  });

  if (error) {
    throw error;
  }

  return (data?.[0] ?? null) as DirectConversationMeta | null;
}

export type ConversationType = "direct" | "group";

/**
 * Tipo della conversazione, letto dalla riga che la RLS rende visibile ai soli
 * partecipanti. Serve alla chat per scegliere quale meta chiedere senza
 * provocare un errore sul ramo sbagliato. Null se la riga non è visibile.
 */
export async function fetchConversationType(
  conversationId: string,
): Promise<ConversationType | null> {
  const { data, error } = await supabase
    .from("conversations")
    .select("conversation_type")
    .eq("id", conversationId)
    .maybeSingle();

  if (error) {
    throw error;
  }

  const type = data?.conversation_type;

  return type === "group" || type === "direct" ? type : null;
}

export type GroupConversationMeta = {
  title: string;
  avatarUrl: string | null;
  avatarPath: string | null;
  clubName: string | null;
  peopleCount: number;
  myRole: "admin" | "member";
  /** DAS-REV-33 §21: stato, scrittura e versioni arrivano dal server, mai derivati. */
  status: GroupStatus;
  canSend: boolean;
  groupVersion: number | null;
  periodId: string | null;
  periodVersion: number | null;
};

/** DAS-REV-32 §25: testata della chat di gruppo. Errore se non è un gruppo del viewer. */
export async function fetchGroupConversationMeta(
  conversationId: string,
): Promise<GroupConversationMeta> {
  const { data, error } = await supabase.rpc("fetch_group_conversation_meta", {
    p_conversation_id: conversationId,
  });

  if (error) {
    throw error;
  }

  const raw = (data ?? {}) as Record<string, unknown>;
  const text = (value: unknown) => (typeof value === "string" && value ? value : null);
  const num = (value: unknown) => (typeof value === "number" ? value : null);
  const status: GroupStatus = raw.status === "archived" ? "archived" : "active";

  return {
    avatarPath: text(raw.avatar_path),
    avatarUrl: text(raw.avatar_url),
    // Server precedente a DAS-REV-33: senza `can_send` vale lo stato.
    canSend: typeof raw.can_send === "boolean" ? raw.can_send : status === "active",
    clubName: text(raw.club_name),
    groupVersion: num(raw.group_version),
    myRole: raw.my_role === "admin" ? "admin" : "member",
    peopleCount: typeof raw.people_count === "number" ? raw.people_count : 0,
    periodId: text(raw.period_id),
    periodVersion: num(raw.period_version),
    status,
    title: text(raw.title) ?? "",
  };
}

/*
  HOM-12 §166: `blockUser`/`unblockUser` (MES-02, blocco a livello account) sono sostituiti
  dal dominio Block identity-to-identity in `features/blocking` (`block_identity`,
  `unblock_identity`). Le vecchie RPC restano sul server come wrapper deprecati (D5).
*/

export type ConversationReportReason =
  | "spam"
  | "messaggio_inappropriato"
  | "profilo_falso"
  | "molestie"
  | "altro";

export async function reportConversation(input: {
  conversationId: string;
  reason: ConversationReportReason;
  details?: string;
}): Promise<string> {
  const { data, error } = await supabase.rpc("report_conversation", {
    target_conversation_id: input.conversationId,
    p_reason: input.reason,
    p_details: input.details ?? null,
  });

  if (error) {
    throw error;
  }

  return data as string;
}

export async function setConversationArchived(
  conversationId: string,
  archived: boolean,
) {
  const { error } = await supabase.rpc("set_conversation_archived", {
    target_conversation_id: conversationId,
    p_archived: archived,
  });

  if (error) {
    throw error;
  }
}

export async function getChatMediaSignedUrl(
  path: string,
  expiresIn = 3600,
): Promise<string | null> {
  const { data, error } = await supabase.storage
    .from("chat-media")
    .createSignedUrl(path, expiresIn);

  if (error) {
    throw error;
  }

  return data?.signedUrl ?? null;
}

export async function markInboxAllRead(): Promise<number> {
  const { data, error } = await supabase.rpc("mark_inbox_all_read");

  if (error) {
    throw error;
  }

  return (data ?? 0) as number;
}
