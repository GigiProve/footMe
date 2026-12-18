-- DAS-REV-35 — Gruppi: UI/UX premium e QA. Consolidamento backend di 32/33/34.
--
-- COSA MANCAVA (quattro difetti emersi dalla verifica del percorso completo,
-- §3, §13, §14, §16, §22 della task). Nessuna nuova entità, nessuna colonna,
-- nessuna tabella: solo funzioni, tutte compatibili all'indietro.
--
--   1. Inbox: un SYSTEM_EVENT cambiava ordine e preview della riga (§13).
--      `fetch_inbox_conversations` prendeva «l'ultimo messaggio visibile»
--      senza distinguere gli eventi: una rinomina o un'aggiunta faceva salire
--      il gruppo in cima all'Inbox e ne sostituiva l'anteprima con l'evento.
--      Il §13 lo vieta («non altera artificialmente l'ordine delle chat come
--      nuova attività conversazionale né sostituisce la preview dell'ultimo
--      messaggio ordinario»). Ma lo stesso lateral alimentava anche `max_seq`,
--      il cutoff che il client passa a `acknowledge_conversation_read`:
--      escludere gli eventi anche da lì lascerebbe il confine di lettura
--      sotto l'ultimo seq visibile, e `get_conversation_messages` mostra gli
--      eventi (restano visibili in timeline). Quindi due sorgenti separate:
--        · `last_message`  = ultimo messaggio ORDINARIO (message_kind <>
--                            'system_event') dentro la finestra del periodo:
--                            preview, mittente, sent_at e ordinamento;
--        · `seq_summary`   = massimo seq visibile, EVENTI INCLUSI, con lo
--                            stesso boundary `seq >= access_from_seq`: solo
--                            `max_seq`.
--      Un gruppo con soli eventi ha preview null e ordine su `c.created_at`.
--      unread_count e badge non cambiano (footme_conversation_unread_count
--      escludeva già i system_event). Firma e 27 colonne di ritorno identiche;
--      `last_message_system_event_type` e `last_message_system_payload`
--      restano per compatibilità del contratto ma, essendo la preview sempre
--      un messaggio ordinario, ora valgono sempre null.
--      Riemessa da 20261202090000 (ultima definizione: verificata con grep su
--      tutte le migrazioni e diff; le uniche differenze sono quelle sopra).
--
--   2. Timeline: nessuna paginazione (§22). `get_conversation_messages`
--      restituisce l'intera storia: un gruppo vivace scarica tutto a ogni
--      apertura. Nuova RPC `fetch_conversation_messages_page` a cursore keyset
--      su `seq` (indice messages_conversation_seq_idx): stesse colonne, stesso
--      boundary di periodo (`seq >= conversation_access_from_seq`), SECURITY
--      INVOKER, quindi la RLS dei messaggi resta in vigore. Il cursore non può
--      aggirare il periodo: `p_before_seq` può solo restringere, mai allargare
--      la finestra. Ordine seq DESC (il client inverte), limit 1..100, default
--      50. Un non-membro (manager Società, ex membro) ha access_from_seq null
--      e riceve zero righe. `get_conversation_messages` NON viene toccata.
--
--   3. Mute senza periodo (§16, QA-043). `set_conversation_mute` accettava
--      `p_period_id` null anche in un GROUP e lo risolveva al periodo
--      CORRENTE: un comando partito prima di un'uscita/rientro (client
--      vecchio, retry di una sessione precedente) si applicava al periodo
--      nuovo, che per §12 non eredita nulla. Ora, in un GROUP il cui
--      partecipante ha un periodo, `p_period_id` null → PERIOD_REQUIRED, come
--      già fa `acknowledge_conversation_read`. Il rifiuto avviene prima del
--      registro delle operazioni, quindi non consuma l'operation id. DIRECT e
--      gruppi legacy senza periodo (conversazioni 'group' non Society, con
--      period_id null per costruzione del trigger) restano invariati.
--      Riemessa da 20261202090000 (ultima definizione): unica differenza il
--      blocco PERIOD_REQUIRED.
--
--   4. Riattivazione: il flag non coincideva col comando (§11). In
--      `society_group_caps`, `can_reactivate` valeva `admin_count >= 1`
--      (ADMIN con periodo attivo), ma `society_group_reactivate` richiede,
--      al commit, almeno un ADMIN che soddisfi `society_group_person_maintains`
--      (titolo ufficiale ancora valido): il client poteva mostrare «Riattiva»
--      e ricevere SOCIETY_GROUP_REACTIVATE_REQUIRES_ADMIN. Ora il flag usa lo
--      stesso predicate, in un'unica sorgente (`v_valid_admins`). `admin_count`
--      e tutte le altre chiavi restano com'erano. Riemessa da
--      20261113100000 (unica definizione: i rami successivi la chiamano
--      soltanto, nessuna la ridefinisce).
--
-- ALTRE FUNZIONI CHE DERIVANO PREVIEW/ORDINE DAGLI EVENTI (controllate, NON
-- toccate): `fetch_messages_badge_count` e `footme_conversation_unread_count`
-- escludono già i system_event; `footme_conversation_advance_read` usa
-- volutamente il max seq visibile eventi inclusi (è il cutoff di lettura);
-- `get_conversation_summaries` è legacy, senza chiamanti in UI (solo il
-- wrapper `getConversationSummaries` in messaging-service.ts, mai usato).
--
-- ROLLOUT: solo `create or replace`/`drop if exists` su funzioni; nessun dato
-- toccato, nessuna notifica o unread generati, nessun reset di mute/archivio.
-- Rieseguibile. Il client che non conosce la nuova RPC continua a usare
-- `get_conversation_messages`; un client che invia mute senza periodo su un
-- GROUP riceve PERIOD_REQUIRED (il client aggiornato passa sempre il periodo
-- della riga Inbox).


-- ============================================================
-- SEZIONE 1 — Inbox: preview e ordine dai soli messaggi ordinari (§13, §14)
-- ============================================================

CREATE OR REPLACE FUNCTION public.fetch_inbox_conversations(p_limit integer DEFAULT 50, p_offset integer DEFAULT 0, p_include_archived boolean DEFAULT false)
 RETURNS TABLE(conversation_id uuid, conversation_type text, display_title text, avatar_url text, other_profile_id uuid, participant_count integer, last_message_body text, last_message_kind text, last_message_sent_at timestamp with time zone, last_message_sender_profile_id uuid, last_message_sender_name text, unread_count bigint, archived boolean, blocked_by_me boolean, can_send boolean, group_avatar_path text, group_status text, last_message_system_event_type text, last_message_system_payload jsonb, is_muted boolean, mute_option text, muted_until timestamp with time zone, period_id uuid, state_version bigint, last_read_seq bigint, max_seq bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  return query
  select
    c.id                                                            as conversation_id,
    c.conversation_type,
    coalesce(c.title, other_profile.full_name, 'Conversazione')      as display_title,
    coalesce(c.avatar_url, other_profile.avatar_url)                 as avatar_url,
    other_profile.id                                                 as other_profile_id,
    participant_summary.participant_count,
    last_message.body                                                as last_message_body,
    last_message.message_kind                                        as last_message_kind,
    last_message.sent_at                                             as last_message_sent_at,
    last_message.sender_profile_id                                   as last_message_sender_profile_id,
    last_message_sender.full_name                                    as last_message_sender_name,
    coalesce(public.footme_conversation_attention_unread(c.id, v_uid), 0) as unread_count,
    (my_participant.archived_at is not null)                         as archived,
    exists (
      select 1
      from public.user_blocks block_row
      where block_row.blocker_profile_id = v_uid
        and block_row.blocked_profile_id = other_profile.id
    )                                                                 as blocked_by_me,
    -- HOM-12 §90, §107: false se il blocco esiste in QUALUNQUE direzione, senza
    -- dire chi ha bloccato. I gruppi non sono toccati (§119-§125).
    (c.conversation_type <> 'direct'
      or not exists (
        select 1 from public.user_blocks block_row
        where (block_row.blocker_profile_id = v_uid and block_row.blocked_profile_id = other_profile.id)
           or (block_row.blocker_profile_id = other_profile.id and block_row.blocked_profile_id = v_uid)
      ))                                                              as can_send,
    group_info.storage_path                                          as group_avatar_path,
    group_info.status                                                as group_status,
    last_message.system_event_type                                   as last_message_system_event_type,
    last_message.system_payload                                      as last_message_system_payload,
    -- DAS-REV-34 §9, §10: mute personale del periodo corrente, scadenza lazy.
    coalesce(actor_state.mute_option = 'indefinite' or actor_state.mute_until > now(), false)
                                                                      as is_muted,
    case when actor_state.mute_option = 'indefinite' or actor_state.mute_until > now()
         then actor_state.mute_option end                             as mute_option,
    case when actor_state.mute_until > now() then actor_state.mute_until end
                                                                      as muted_until,
    my_participant.period_id                                          as period_id,
    coalesce(actor_state.state_version, 0)                            as state_version,
    my_participant.last_read_seq                                      as last_read_seq,
    seq_summary.max_seq                                               as max_seq
  from public.conversation_participants my_participant
  join public.conversations c
    on c.id = my_participant.conversation_id
  left join public.conversation_actor_states actor_state
    on actor_state.conversation_id = c.id
   and actor_state.profile_id = v_uid
   and actor_state.period_id is not distinct from my_participant.period_id
  left join lateral (
    select p2.id, p2.full_name, p2.avatar_url
    from public.conversation_participants other_participant
    join public.profiles p2 on p2.id = other_participant.profile_id
    where other_participant.conversation_id = c.id
      and other_participant.profile_id <> v_uid
    limit 1
  ) other_profile on c.conversation_type = 'direct'
  left join lateral (
    select count(*)::integer as participant_count
    from public.conversation_participants cp2
    where cp2.conversation_id = c.id
  ) participant_summary on true
  left join lateral (
    select m.body, m.message_kind, m.sent_at, m.sender_profile_id,
           m.system_event_type, m.system_payload
    from public.messages m
    where m.conversation_id = c.id
      and m.seq >= my_participant.access_from_seq
      and m.message_kind <> 'system_event'
    order by m.seq desc
    limit 1
  ) last_message on true
  left join lateral (
    select max(m.seq) as max_seq
    from public.messages m
    where m.conversation_id = c.id
      and m.seq >= my_participant.access_from_seq
  ) seq_summary on true
  left join public.profiles last_message_sender
    on last_message_sender.id = last_message.sender_profile_id
  left join lateral (
    select a.storage_path, g.status
    from public.society_groups g
    left join public.society_group_avatar_assets a on a.id = g.avatar_asset_id
    where g.conversation_id = c.id
  ) group_info on c.conversation_type = 'group'
  where my_participant.profile_id = v_uid
    and (p_include_archived or my_participant.archived_at is null)
    and not exists (
      select 1 from public.society_groups gd
      where gd.conversation_id = c.id and gd.deleted_at is not null
    )
  order by coalesce(last_message.sent_at, c.created_at) desc, c.id
  limit p_limit
  offset p_offset;
end;
$function$;

revoke all on function public.fetch_inbox_conversations(integer, integer, boolean) from public, anon;
grant execute on function public.fetch_inbox_conversations(integer, integer, boolean) to authenticated;

-- ============================================================
-- SEZIONE 2 — timeline paginata (§22)
-- ============================================================

drop function if exists public.fetch_conversation_messages_page(uuid, bigint, integer);

create or replace function public.fetch_conversation_messages_page(
  p_conversation_id uuid,
  p_before_seq      bigint  default null,
  p_limit           integer default 50
)
returns table (
  message_id uuid,
  body text,
  sent_at timestamptz,
  read_at timestamptz,
  sender_profile_id uuid,
  sender_full_name text,
  message_kind text,
  shared_contact_name text,
  shared_contact_phone text,
  media_url text,
  system_event_type text,
  system_payload jsonb,
  seq bigint,
  content_ref_type text,
  content_ref_id uuid,
  content_snapshot jsonb,
  content_available boolean
)
language sql
stable
security invoker
as $$
  select
    message.id as message_id,
    message.body,
    message.sent_at,
    message.read_at,
    message.sender_profile_id,
    sender_profile.full_name as sender_full_name,
    message.message_kind,
    message.shared_contact_name,
    message.shared_contact_phone,
    message.media_url,
    message.system_event_type,
    message.system_payload,
    message.seq,
    message.content_ref_type,
    message.content_ref_id,
    case when coalesce(availability.is_available, false) then message.content_snapshot end as content_snapshot,
    case when message.message_kind = 'content_reference'
         then coalesce(availability.is_available, false) end as content_available
  from public.messages message
  left join public.profiles sender_profile on sender_profile.id = message.sender_profile_id
  left join lateral (
    select public.content_share_message_available(message.id) as is_available
    where message.message_kind = 'content_reference'
  ) availability on true
  where message.conversation_id = p_conversation_id
    and message.seq >= (select public.conversation_access_from_seq(p_conversation_id))
    and (p_before_seq is null or message.seq < p_before_seq)
  order by message.seq desc
  limit least(greatest(coalesce(p_limit, 50), 1), 100);
$$;

revoke all on function public.fetch_conversation_messages_page(uuid, bigint, integer) from public, anon;
grant execute on function public.fetch_conversation_messages_page(uuid, bigint, integer) to authenticated;


-- ============================================================
-- SEZIONE 3 — set_conversation_mute: periodo obbligatorio nei GROUP (§16)
-- ============================================================

create or replace function public.set_conversation_mute(
  p_conversation_id uuid,
  p_option          text,
  p_operation_id    uuid,
  p_period_id       uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid    uuid := auth.uid();
  v_ctx    jsonb;
  v_period uuid;
  v_option text;
  v_until  timestamptz;
  v_new    integer;
  v_op     record;
  v_result jsonb;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  if p_option is null or p_option not in ('active', '1h', '8h', '1w', 'indefinite') then
    raise exception 'INVALID_OPTION';
  end if;

  if p_operation_id is null then
    raise exception 'INVALID_OPERATION_ID';
  end if;

  v_ctx := public.footme_conversation_actor_context(p_conversation_id, v_uid, p_period_id, true);
  v_period := (v_ctx ->> 'period_id')::uuid;

  /* DAS-REV-35 §16 (QA-043): in un GROUP con periodo il periodo è OBBLIGATORIO,
     come per acknowledge_conversation_read. Un comando senza periodo (client
     vecchio, retry di una sessione precedente) non deve applicarsi al periodo
     NUOVO di chi è rientrato. Va PRIMA del registro delle operazioni: un
     rifiuto non consuma l'operation id. Le DIRECT e i gruppi legacy (senza
     periodo, v_period null) restano com'erano. */
  if v_ctx ->> 'conversation_type' = 'group'
     and v_period is not null
     and p_period_id is null then
    raise exception 'PERIOD_REQUIRED';
  end if;

  /* Potatura a lotti piccoli: il registro serve ai retry, non alla storia. */
  delete from public.conversation_mute_operations o
  where o.operation_id in (
    select o2.operation_id
    from public.conversation_mute_operations o2
    where o2.created_at < timezone('utc', now()) - interval '30 days'
    limit 50);

  insert into public.conversation_mute_operations (operation_id, conversation_id, profile_id)
  values (p_operation_id, p_conversation_id, v_uid)
  on conflict (operation_id) do nothing;
  get diagnostics v_new = row_count;

  if v_new = 0 then
    select o.conversation_id, o.profile_id, o.result
    into v_op
    from public.conversation_mute_operations o
    where o.operation_id = p_operation_id;

    if v_op.conversation_id is distinct from p_conversation_id
       or v_op.profile_id is distinct from v_uid then
      raise exception 'INVALID_OPERATION_ID';
    end if;

    return v_op.result;
  end if;

  v_option := case when p_option = 'active' then null else p_option end;
  v_until := case p_option
    when '1h' then now() + interval '1 hour'
    when '8h' then now() + interval '8 hours'
    when '1w' then now() + interval '7 days'
    else null
  end;

  insert into public.conversation_actor_states as st
    (conversation_id, profile_id, period_id, mute_option, mute_until,
     last_mute_operation_id, state_version, updated_at)
  values
    (p_conversation_id, v_uid, v_period, v_option, v_until,
     p_operation_id, nextval('public.conversation_actor_states_version_seq'),
     timezone('utc', now()))
  on conflict (conversation_id, profile_id) do update
    set period_id              = excluded.period_id,
        mute_option            = excluded.mute_option,
        mute_until             = excluded.mute_until,
        last_mute_operation_id = excluded.last_mute_operation_id,
        state_version          = excluded.state_version,
        updated_at             = excluded.updated_at;

  v_result := public.footme_conversation_notification_state_json(
    p_conversation_id, v_uid, v_ctx ->> 'conversation_type', v_period);

  update public.conversation_mute_operations o
  set result = v_result
  where o.operation_id = p_operation_id;

  return v_result;
end;
$$;

revoke all on function public.set_conversation_mute(uuid, text, uuid, uuid) from public;
revoke execute on function public.set_conversation_mute(uuid, text, uuid, uuid) from anon;
grant execute on function public.set_conversation_mute(uuid, text, uuid, uuid) to authenticated;

-- ============================================================
-- SEZIONE 4 — society_group_caps: can_reactivate = predicate del comando (§11)
-- ============================================================

/* can_reactivate: ARCHIVED con almeno un ADMIN che mantiene un titolo valido
   (stesso predicate di society_group_reactivate) e (ADMIN o manager). */
create or replace function public.society_group_caps(p_conversation_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid     uuid := auth.uid();
  v_g       public.society_groups%rowtype;
  v_role    text;
  v_period  uuid;
  v_member  boolean;
  v_admin   boolean;
  v_manager boolean;
  v_deleter boolean;
  v_admins  integer;
  v_valid_admins integer;
  v_people  integer;
  v_active  boolean;
  v_arch    boolean;
  v_recover boolean;
begin
  if v_uid is null then
    return null;
  end if;

  select * into v_g from public.society_groups g where g.conversation_id = p_conversation_id;

  if not found then
    return null;
  end if;

  v_manager := public.society_group_can(v_g.club_id, v_g.team_id, 'manage');
  v_deleter := public.society_group_can(v_g.club_id, v_g.team_id, 'delete');

  if v_g.deleted_at is not null then
    return jsonb_build_object(
      'deleted', true,
      'known', exists (
          select 1 from public.society_group_membership_periods per
          where per.conversation_id = p_conversation_id and per.profile_id = v_uid)
        or public.society_group_can(v_g.club_id, v_g.team_id, 'view'));
  end if;

  select cp.member_role, cp.period_id into v_role, v_period
  from public.conversation_participants cp
  where cp.conversation_id = p_conversation_id and cp.profile_id = v_uid;

  v_member  := v_role is not null;
  v_admin   := v_role = 'admin';
  v_active  := v_g.status = 'active';
  v_arch    := v_g.status = 'archived';

  select count(*) filter (where cp.member_role = 'admin')::int, count(*)::int
  into v_admins, v_people
  from public.conversation_participants cp
  where cp.conversation_id = p_conversation_id;

  /* DAS-REV-35: gli ADMIN che il comando di riattivazione considera validi (periodo
     attivo + titolo mantenuto, stesso predicate di society_group_reactivate).
     `admin_count` resta il conteggio grezzo degli ADMIN con periodo attivo. */
  select count(*)::int into v_valid_admins
  from public.conversation_participants cp
  where cp.conversation_id = p_conversation_id
    and cp.member_role = 'admin'
    and public.society_group_person_maintains(v_g.club_id, cp.profile_id);

  v_recover := v_arch and v_admins = 0 and v_manager;

  return jsonb_build_object(
    'deleted',          false,
    'conversation_id',  p_conversation_id,
    'club_id',          v_g.club_id,
    'team_id',          v_g.team_id,
    'status',           v_g.status,
    'version',          v_g.version,
    'is_member',        v_member,
    'is_admin_member',  v_admin,
    'is_manager',       v_manager,
    'is_deleter',       v_deleter,
    'my_role',          v_role,
    'my_period_id',     v_period,
    'had_period',       exists (
      select 1 from public.society_group_membership_periods per
      where per.conversation_id = p_conversation_id and per.profile_id = v_uid),
    'admin_count',      v_admins,
    'people_count',     v_people,
    'caps', jsonb_build_object(
      'can_view_info',           v_member or v_manager or v_deleter,
      'can_access_conversation', v_member,
      'can_edit_name',           v_active and (v_admin or v_manager),
      'can_edit_avatar',         v_active and (v_admin or v_manager),
      'can_edit_team',           v_active and v_manager,
      'can_view_people',         v_member or v_manager,
      'can_manage_people',       (v_active and (v_admin or v_manager)) or v_recover,
      'can_manage_admins',       (v_active and (v_admin or v_manager)) or v_recover,
      'can_leave',               v_member,
      'can_archive',             v_active and (v_admin or v_manager),
      'can_reactivate',          v_arch and v_valid_admins >= 1 and (v_admin or v_manager),
      'can_delete',              v_deleter,
      'can_recover',             v_recover
    )
  );
end;
$$;

revoke all on function public.society_group_caps(uuid) from public, anon, authenticated;
