/*
 * DAS-REV-38 — Comunicazioni: lettura e condivisione.
 *
 * Cosa mancava dopo la 36/37 e perché:
 *   1. Stato lettura (§10–§11): la 36 dava solo l'aggregato `read_count`.
 *      Nuova `fetch_society_communication_reads`: stesso guard all-or-nothing
 *      della 36 con `communications_reads_view`, aggregati dell'intero
 *      snapshot, count filtrati autorevoli, keyset per sezione (Lette per
 *      read_at desc, Non lette per nome), ricerca SOLO dentro lo snapshot.
 *   2. Condivisione interna (§15–§19): il framework HOM-09 accettava quattro
 *      tipi del Feed. Si aggiunge `communication` nei suoi punti cablati
 *      (shape del messaggio, content_share_actions, send_content_share,
 *      disponibilità della card) invece di un secondo motore. La sorgente si
 *      condivide solo se SENT + shareable + disponibile e se il mittente ha
 *      l'accesso personale di destinatario (§17): il solo communication_id non
 *      autorizza nulla.
 *   3. Idempotenza (§18): in `send_content_share` una delivery_key già
 *      consegnata con contenuto o testo diversi non è più un successo
 *      silenzioso: esito `delivery_key_conflict`, non ritentabile. Vale per
 *      tutti i tipi (irrigidimento, nessun cambio per i client corretti).
 *   4. Shared view (§12, §19): `open_shared_communication(message_id)`. Il
 *      titolo di accesso è il MESSAGGIO visibile al lettore (partecipante,
 *      dentro il confine del periodo), non il communication_id. Un
 *      destinatario originale con accesso valido viene rimandato alla
 *      proiezione personale (lì l'ack della 36 fa la prima lettura); gli altri
 *      ricevono la proiezione condivisa. Nessuna scrittura.
 *   5. Link pubblico (§20–§21): token opaco stabile per Communication in
 *      `communication_public_links` (64 hex da due UUID v4: ~244 bit), valido
 *      solo finché la sorgente è SENT + shareable + disponibile. RPC anon
 *      `fetch_public_communication(token)` con proiezione minima (niente
 *      audience, conteggi, actor, id interni) e
 *      `resolve_public_communication_attachment(token, attachment_id)`, che
 *      verifica l'appartenenza del file alla Communication del token ed è
 *      eseguibile SOLO dal service role: la chiama la Edge Function
 *      `communication-attachment`, che firma lato server.
 *      `open_communication_link(token)` per l'app autenticata: proiezione
 *      personale se destinatario, altrimenti la stessa pubblica.
 *   6. Allegati (§22): `communication_attachment_readable` riemessa con un
 *      ramo in più (reference visibile in una conversazione accessibile +
 *      sorgente condivisibile). Nessuna policy anon: il pubblico si firma
 *      solo lato server dopo la verifica del token.
 *
 * Nessuna lettura nasce qui: nessuna di queste funzioni tocca read_at
 * (§7, QA-014/017/018). Nessun recipient, gruppo, notifica o Bell row nuovi.
 *
 * Limiti dichiarati:
 *   - Società come destinatario della share = «ponte titolare» HOM-09
 *     (decisione di Luigi 2026-12-18): non esiste una MessagingIdentity
 *     SOCIETY (QA-057/DOD-028 non soddisfatti).
 *   - `communication_recipients.profile_id` resta `on delete cascade`
 *     (decisione di Luigi 2026-12-18): un account eliminato esce dallo
 *     snapshot e dal denominatore. Punto tecnico aperto, nessuna nuova policy
 *     di retention introdotta qui (§6, QA-039).
 *   - Ruolo e squadra della riga Stato lettura vengono dagli incarichi
 *     ATTIVI nella Società (lo snapshot non li conserva): chi è uscito resta
 *     nella lista con lettura e nome, senza etichetta.
 *   - Una signed URL già emessa resta valida fino alla scadenza (60 s): la
 *     revoca blocca le nuove firme, non i byte già scaricati (§22).
 *   - `messages.content_snapshot` conserva titolo ed estratto (max 160
 *     caratteri del corpo) per la card: la timeline lo nasconde quando la
 *     sorgente non è più condivisibile, ma una SELECT diretta dei
 *     partecipanti sulla riga lo legge ancora (stesso rischio accettato in
 *     20261124090000). Da ripulire con il ritiro di DAS-REV-39.
 *   - `content_ref_id` del messaggio porta il communication_id ai partecipanti
 *     della chat: è un UUID non enumerabile e da solo non apre nulla.
 *   - Nessun canale realtime verso lo Stato lettura (decisione di Luigi):
 *     convergenza su focus, app attiva e pull-to-refresh.
 */


-- ============================================================
-- SEZIONE 1 — Disponibilità alla condivisione (§13, §20)
-- ============================================================

/**
 * Una Communication si redistribuisce solo se SENT, completa, già
 * pubblicata secondo l'orologio del server e con la policy shareable
 * fissata all'invio (§13). Un solo flag per interno ed esterno.
 */
create or replace function public.communication_share_available(p_communication_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.communications c
    where c.id = p_communication_id
      and c.shareable
      and c.published_at <= timezone('utc', now())
  )
  and public.communication_is_delivered(p_communication_id);
$$;

revoke all on function public.communication_share_available(uuid) from public, anon, authenticated;

/** La reference compare in un messaggio che il chiamante può leggere adesso. */
create or replace function public.communication_reference_visible(p_communication_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null
    and exists (
      select 1
      from public.messages m
      where m.message_kind = 'content_reference'
        and m.content_ref_type = 'communication'
        and m.content_ref_id = p_communication_id
        and m.seq >= coalesce(public.conversation_access_from_seq(m.conversation_id),
                              9223372036854775807)
    );
$$;

revoke all on function public.communication_reference_visible(uuid) from public, anon, authenticated;


-- ============================================================
-- SEZIONE 2 — Stato lettura (§10, §11, screen 02/03/12)
-- ============================================================

create index if not exists communication_recipients_read_order_idx
  on public.communication_recipients (communication_id, read_at desc, profile_id);

/**
 * getCommunicationReadStatus. Guard identico al dettaglio 36 con la chiave
 * nominativa: Società coerente, SENT consegnata, capability corrente e
 * copertura dell'INTERO ambito (all-or-nothing, QA-028). Non autorizzato o
 * inesistente: stesso errore. Nessuna scrittura (QA-015).
 *
 * p_filter: 'all' | 'read' | 'unread'. Ordine: Lette (read_at desc,
 * profile_id) poi Non lette (nome normalizzato, profile_id). Cursore keyset
 * opaco {s, t|n, id}: ogni persona compare una sola volta, anche fra le
 * sezioni. `summary` è sempre l'intero snapshot; `filtered` conta le righe
 * del filtro + ricerca correnti, per sezione. `version` cambia a ogni nuova
 * lettura: il client riconcilia senza mescolare versioni.
 */
create or replace function public.fetch_society_communication_reads(
  p_club_id          uuid,
  p_communication_id uuid,
  p_filter           text    default 'all',
  p_query            text    default null,
  p_cursor           text    default null,
  p_limit            integer default 30
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid     uuid := auth.uid();
  v_filter  text := coalesce(nullif(btrim(p_filter), ''), 'all');
  v_query   text := nullif(public.footme_normalize_lookup(p_query), '');
  v_limit   integer := least(greatest(coalesce(p_limit, 30), 1), 50);
  v_cursor  jsonb;
  v_teams   uuid[];
  v_summary jsonb;
  v_filtered jsonb;
  v_rows    jsonb;
  v_more    boolean;
  v_last    jsonb;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  if v_filter not in ('all', 'read', 'unread') then
    raise exception 'invalid_read_filter' using errcode = '22023';
  end if;

  if p_communication_id is null
     or not exists (
       select 1 from public.communications c
       where c.id = p_communication_id
         and c.sender_club_id = p_club_id
         and c.status = 'sent')
     or not public.communication_admin_covers(p_communication_id, 'communications_reads_view')
     or not public.communication_is_delivered(p_communication_id) then
    raise exception 'COMMUNICATION_UNAVAILABLE' using errcode = 'P0002';
  end if;

  begin
    v_cursor := public.society_group_cursor_decode(p_cursor);
  exception when others then
    raise exception 'invalid_cursor' using errcode = '22023';
  end;

  select coalesce(array_agg(t.team_id), array[]::uuid[])
  into v_teams
  from public.communication_audience_teams t
  where t.communication_id = p_communication_id;

  select jsonb_build_object(
      'recipient_count', count(*),
      'read_count',      count(*) filter (where r.read_at is not null),
      'unread_count',    count(*) filter (where r.read_at is null),
      'version',         md5(count(*)::text || ':'
                             || count(*) filter (where r.read_at is not null)::text || ':'
                             || coalesce(max(r.read_at)::text, '-')))
  into v_summary
  from public.communication_recipients r
  where r.communication_id = p_communication_id;

  with base as (
    select
      r.profile_id,
      r.read_at,
      p.full_name,
      p.avatar_url,
      public.footme_normalize_lookup(p.full_name) as name_norm,
      case when r.read_at is null then 1 else 0 end as section
    from public.communication_recipients r
    join public.profiles p on p.id = r.profile_id
    where r.communication_id = p_communication_id
  ),
  filtered as (
    select b.*
    from base b
    where (v_filter = 'all'
           or (v_filter = 'read' and b.read_at is not null)
           or (v_filter = 'unread' and b.read_at is null))
      and (v_query is null or b.name_norm like '%' || v_query || '%')
  )
  select jsonb_build_object(
      'total',  count(*),
      'read',   count(*) filter (where f.section = 0),
      'unread', count(*) filter (where f.section = 1)),
    coalesce((
      select jsonb_agg(to_jsonb(pg) order by pg.section, pg.read_at desc nulls last,
                       case when pg.section = 1 then pg.name_norm end, pg.profile_id)
      from (
        select f2.*
        from filtered f2
        where v_cursor is null
           or f2.section > (v_cursor ->> 's')::int
           or (f2.section = (v_cursor ->> 's')::int and f2.section = 0
               and (f2.read_at < (v_cursor ->> 't')::timestamptz
                    or (f2.read_at = (v_cursor ->> 't')::timestamptz
                        and f2.profile_id > (v_cursor ->> 'id')::uuid)))
           or (f2.section = (v_cursor ->> 's')::int and f2.section = 1
               and (f2.name_norm > (v_cursor ->> 'n')
                    or (f2.name_norm = (v_cursor ->> 'n')
                        and f2.profile_id > (v_cursor ->> 'id')::uuid)))
        /* Stesse chiavi del cursore: Lette (read_at desc, profile_id),
           Non lette (name_norm, profile_id). */
        order by f2.section, f2.read_at desc nulls last,
                 case when f2.section = 1 then f2.name_norm end, f2.profile_id
        limit v_limit + 1
      ) pg
    ), '[]'::jsonb)
  into v_filtered, v_rows
  from filtered f;

  v_more := jsonb_array_length(v_rows) > v_limit;

  if v_more then
    v_rows := v_rows - v_limit;
  end if;

  v_last := v_rows -> (jsonb_array_length(v_rows) - 1);

  return jsonb_build_object(
    'summary',  v_summary,
    'filtered', v_filtered,
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
          'profile_id',       (r ->> 'profile_id')::uuid,
          'full_name',        r ->> 'full_name',
          'avatar_url',       r ->> 'avatar_url',
          'read_at',          r -> 'read_at',
          'role_label',       ctx.role_label,
          'team_label',       ctx.team_label,
          'profile_openable', not public.footme_profiles_blocked(v_uid, (r ->> 'profile_id')::uuid))
        order by ord)
      from jsonb_array_elements(v_rows) with ordinality as e(r, ord)
      left join lateral (
        /* Un incarico attivo: prima una squadra dell'audience storica. */
        select public.club_assignment_role_label(a.structured_role_id, a.custom_role_name) as role_label,
               t.name as team_label
        from public.club_member_assignments a
        left join public.club_teams t on t.id = a.team_id
        where a.club_id = p_club_id
          and a.profile_id = (r ->> 'profile_id')::uuid
          and a.status = 'active'
        order by (a.team_id = any (v_teams)) desc nulls last, (a.team_id is null),
                 a.created_at, a.id
        limit 1
      ) ctx on true
    ), '[]'::jsonb),
    'next_cursor', case when v_more and v_last is not null then
      public.society_group_cursor_encode(jsonb_build_object(
        's',  (v_last ->> 'section')::int,
        't',  v_last ->> 'read_at',
        'n',  v_last ->> 'name_norm',
        'id', v_last ->> 'profile_id'))
      else null end
  );
end;
$$;

revoke all on function public.fetch_society_communication_reads(uuid, uuid, text, text, text, integer) from public, anon;
grant execute on function public.fetch_society_communication_reads(uuid, uuid, text, text, text, integer) to authenticated;


-- ============================================================
-- SEZIONE 3 — Il tipo `communication` nel framework HOM-09 (§15–§18)
-- ============================================================

/* Riemesso da 20261124090000 (ultima definizione): un tipo in più. */
alter table public.messages
  drop constraint if exists messages_content_reference_shape;

alter table public.messages
  add constraint messages_content_reference_shape
  check (
    (
      message_kind = 'content_reference'
      and content_ref_type in ('profile_post', 'club_media', 'media_profile', 'fan_media', 'communication')
      and content_ref_id is not null
      and share_batch_id is not null
      and share_delivery_key is not null
      and (content_snapshot is null or jsonb_typeof(content_snapshot) = 'object')
    )
    or (
      message_kind <> 'content_reference'
      and content_ref_type is null
      and content_ref_id is null
      and content_snapshot is null
      and share_batch_id is null
      and share_delivery_key is null
    )
  );

create index if not exists messages_communication_ref_idx
  on public.messages (content_ref_id)
  where content_ref_type = 'communication';

/* Riemesso da 20261124090000: il batch interno di una Communication è un
   record tecnico di idempotenza, non una metrica esposta (§29). */
alter table public.content_share_actions
  drop constraint if exists content_share_actions_content_type_check;

alter table public.content_share_actions
  add constraint content_share_actions_content_type_check
  check (content_type in ('profile_post', 'club_media', 'media_profile', 'fan_media', 'communication'));

/**
 * Snapshot minimo della card (§17, §19): publisher Società con verifica
 * reale, titolo, una riga di estratto. Mai il corpo intero, allegati,
 * audience o conteggi. Subordinato alla disponibilità (la timeline lo
 * restituisce solo se la reference è disponibile per il lettore).
 */
create or replace function public.communication_share_snapshot(p_communication_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'item_kind',            'communication',
    'title',                left(btrim(c.title), 160),
    'excerpt',              nullif(left(regexp_replace(btrim(c.body), '\s+', ' ', 'g'), 160), ''),
    'author_identity_type', 'society',
    'author_id',            club.id,
    'author_name',          club.name,
    'author_avatar_url',    club.logo_url,
    'author_is_verified',   club.verification_status = 'verified')
  from public.communications c
  join public.clubs club on club.id = c.sender_club_id
  where c.id = p_communication_id;
$$;

revoke all on function public.communication_share_snapshot(uuid) from public, anon, authenticated;

/**
 * Riemessa da 20261124090000 (ultima definizione). In più: per
 * `communication` la card è disponibile finché la sorgente è condivisibile
 * (§19): il messaggio visibile è la prova, la disponibilità è corrente.
 */
create or replace function public.content_share_message_available(p_message_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select case
           when m.content_ref_type = 'communication'
             then public.communication_share_available(m.content_ref_id)
           else public.footme_content_readable(auth.uid(), m.content_ref_type, m.content_ref_id)
         end
  from public.messages m
  where m.id = p_message_id
    and m.message_kind = 'content_reference'
    and auth.uid() is not null
    and m.seq >= coalesce(public.conversation_access_from_seq(m.conversation_id), 9223372036854775807);
$$;

revoke all on function public.content_share_message_available(uuid) from public;
revoke execute on function public.content_share_message_available(uuid) from anon;
grant execute on function public.content_share_message_available(uuid) to authenticated;

/**
 * Riemessa da 20261124090000 (ultima definizione). Cambia SOLO:
 *   · tipo `communication`: sorgente condivisibile (SENT + shareable +
 *     disponibile) E mittente destinatario originale con accesso personale
 *     valido (§17, QA-051); snapshot da `communication_share_snapshot`;
 *   · una delivery_key già consegnata vale come successo solo se il messaggio
 *     esistente porta lo stesso tipo, contenuto e testo (§18): altrimenti
 *     `delivery_key_conflict`, non ritentabile;
 *   · una consegna rifiutata dopo il get-or-create della DIRECT annulla la sua
 *     sotto-transazione (`CONTENT_SHARE_SKIP`): la DIRECT appena creata non
 *     resta vuota (§17, DOD-027). Vale per TUTTI i tipi, Feed compresi: prima
 *     una DIRECT creata per una consegna poi fallita restava visibile.
 * Tutto il resto (destinazioni, blocchi, get-or-create DIRECT, sotto-blocco
 * atomico per destinazione, una content_share_actions per batch) è identico.
 */
create or replace function public.send_content_share(
  p_batch_id      uuid,
  p_content_type  text,
  p_content_id    uuid,
  p_text          text,
  p_destinations  jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid       uuid := auth.uid();
  v_text      text;
  v_action    record;
  v_snapshot  jsonb;
  v_dest      jsonb;
  v_key       text;
  v_kind      text;
  v_seen      text[] := array[]::text[];
  v_outcomes  jsonb := '[]'::jsonb;
  v_ok        boolean;
  v_retry     boolean;
  v_reason    text;
  v_conv      uuid;
  v_msg       uuid;
  v_target    uuid;
  v_n_ok      integer := 0;
  v_n_fail    integer := 0;
  v_ok_total  integer;
  v_known     integer;
  v_existing  record;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  if p_batch_id is null or p_content_id is null then
    raise exception 'invalid_share_request' using errcode = '22023';
  end if;

  if p_content_type is null
     or p_content_type not in ('profile_post', 'club_media', 'media_profile', 'fan_media', 'communication') then
    raise exception 'invalid_content_type' using errcode = '22023';
  end if;

  v_text := btrim(coalesce(p_text, ''));
  if char_length(v_text) > 500 then
    raise exception 'share_text_too_long' using errcode = '22023';
  end if;

  if p_destinations is null
     or jsonb_typeof(p_destinations) <> 'array'
     or jsonb_array_length(p_destinations) = 0
     or jsonb_array_length(p_destinations) > 20 then
    raise exception 'invalid_destinations' using errcode = '22023';
  end if;

  for v_dest in select e.value from jsonb_array_elements(p_destinations) e loop
    if jsonb_typeof(v_dest) <> 'object'
       or nullif(btrim(v_dest ->> 'delivery_key'), '') is null
       or char_length(v_dest ->> 'delivery_key') > 200 then
      raise exception 'invalid_destinations' using errcode = '22023';
    end if;
  end loop;

  /* §212–§213 HOM-09, §17/§24 DAS-REV-38: sorgente non leggibile o non più
     condivisibile prima dell'invio → nessun invio. */
  if p_content_type = 'communication' then
    if not (public.communication_recipient_can_read(p_content_id)
            and public.communication_share_available(p_content_id)) then
      return jsonb_build_object('status', 'content_unavailable', 'outcomes', '[]'::jsonb);
    end if;

    v_snapshot := public.communication_share_snapshot(p_content_id);
  else
    if not public.footme_content_readable(v_uid, p_content_type, p_content_id) then
      return jsonb_build_object('status', 'content_unavailable', 'outcomes', '[]'::jsonb);
    end if;

    v_snapshot := public.footme_share_snapshot(p_content_type, p_content_id);
  end if;

  if v_snapshot is null then
    return jsonb_build_object('status', 'content_unavailable', 'outcomes', '[]'::jsonb);
  end if;

  /* Un batch appartiene a chi l'ha aperto, a quel contenuto, ed è interno. */
  select a.sharer_profile_id, a.content_type, a.content_id, a.action_kind
  into v_action
  from public.content_share_actions a
  where a.id = p_batch_id;

  if found and (
       v_action.sharer_profile_id <> v_uid
       or v_action.action_kind <> 'internal'
       or v_action.content_type <> p_content_type
       or v_action.content_id <> p_content_id
     ) then
    return jsonb_build_object('status', 'failed', 'outcomes', '[]'::jsonb, 'reason', 'batch_conflict');
  end if;

  for v_dest in select e.value from jsonb_array_elements(p_destinations) e loop
    v_key := btrim(v_dest ->> 'delivery_key');

    if v_key = any (v_seen) then
      continue;
    end if;
    v_seen := v_seen || v_key;

    v_ok := false;
    v_retry := false;
    v_reason := null;
    v_conv := null;
    v_msg := null;
    v_target := null;
    v_kind := null;

    /* Atomicità per destinazione (§226): la DIRECT creata e il messaggio sono
       una sola sotto-transazione; un fallimento non tocca le altre. */
    begin
      /* Idempotenza (§128–§129): la chiave è già stata consegnata. Con lo
         stesso payload è un replay; con un payload diverso è un conflitto
         (DAS-REV-38 §18), mai un successo silenzioso. */
      select m.id, m.conversation_id, m.content_ref_type, m.content_ref_id, m.body
      into v_existing
      from public.messages m
      where m.sender_profile_id = v_uid
        and m.share_delivery_key = v_key;

      if found then
        if v_existing.content_ref_type = p_content_type
           and v_existing.content_ref_id = p_content_id
           and v_existing.body = v_text then
          v_msg := v_existing.id;
          v_conv := v_existing.conversation_id;
          v_ok := true;
        else
          v_reason := 'delivery_key_conflict';
        end if;
      else
        v_kind := v_dest ->> 'kind';

        if v_kind = 'conversation' then
          v_conv := (v_dest ->> 'conversation_id')::uuid;
          if v_conv is null
             or not public.is_conversation_participant(v_conv)
             or not exists (
               select 1 from public.conversations c
               where c.id = v_conv and c.conversation_type in ('direct', 'group')
             ) then
            v_reason := 'conversation_unavailable';
          end if;

        elsif v_kind = 'profile' then
          v_target := (v_dest ->> 'profile_id')::uuid;

        else
          v_reason := 'invalid_destination';
        end if;

        if v_reason is null and v_kind = 'profile' then
          if v_target is null
             or not exists (select 1 from public.profiles p where p.id = v_target) then
            v_reason := 'recipient_unavailable';
          elsif v_target = v_uid then
            v_reason := 'invalid_recipient';
          elsif public.footme_profiles_blocked(v_uid, v_target) then
            /* Chi ha bloccato me resta selezionabile (D3): fallisce qui, con lo
               stesso codice di un destinatario non disponibile (nessuna
               differenza nel JSON che riveli il blocco subito). */
            v_reason := 'recipient_unavailable';
          else
            /* Get-or-create della DIRECT canonica (§51–§55, §125). */
            v_conv := public.open_direct_conversation(v_target);
          end if;
        end if;

        if v_reason is null then
          if not public.conversation_can_send(v_conv) then
            v_reason := 'conversation_closed';
          elsif public.is_direct_conversation_blocked(v_conv) then
            v_reason := 'recipient_unavailable';
          end if;
        end if;

        if v_reason is null then
          perform set_config('content_share.command', v_conv::text, true);

          insert into public.messages
            (conversation_id, sender_profile_id, body, message_kind,
             content_ref_type, content_ref_id, content_snapshot,
             share_batch_id, share_delivery_key)
          values
            (v_conv, v_uid, v_text, 'content_reference',
             p_content_type, p_content_id, v_snapshot,
             p_batch_id, v_key)
          returning id into v_msg;

          perform set_config('content_share.command', '', true);
          v_ok := true;
        else
          /* Una DIRECT appena creata per una consegna fallita non resta
             (§225, DOD-027): si annulla la sotto-transazione. */
          raise exception using errcode = 'P0001', message = 'CONTENT_SHARE_SKIP';
        end if;
      end if;
    exception
      when unique_violation then
        perform set_config('content_share.command', '', true);
        select m.id, m.conversation_id, m.content_ref_type, m.content_ref_id, m.body
        into v_existing
        from public.messages m
        where m.sender_profile_id = v_uid
          and m.share_delivery_key = v_key;

        if found and v_existing.content_ref_type = p_content_type
           and v_existing.content_ref_id = p_content_id
           and v_existing.body = v_text then
          v_msg := v_existing.id;
          v_conv := v_existing.conversation_id;
          v_ok := true;
          v_reason := null;
        elsif found then
          v_ok := false;
          v_msg := null;
          v_reason := 'delivery_key_conflict';
          v_retry := false;
        else
          v_ok := false;
          v_msg := null;
          v_reason := 'transient';
          v_retry := true;
        end if;
      when others then
        perform set_config('content_share.command', '', true);
        v_ok := false;
        v_msg := null;

        if sqlerrm = 'CONTENT_SHARE_SKIP' then
          /* v_reason già valorizzato sopra; nessuna DIRECT orfana. */
          v_conv := case when v_kind = 'conversation' then v_conv end;
        elsif sqlstate in ('40001', '40P01', '55P03', '57014', '53300') then
          v_reason := 'transient';
          v_retry := true;
        elsif sqlerrm like 'SOCIETY_GROUP_%' then
          v_reason := 'conversation_closed';
          v_retry := false;
        elsif sqlstate like '22%' or sqlstate like '23%' or sqlstate like '42%' then
          v_reason := 'invalid_destination';
          v_retry := false;
        else
          v_reason := 'transient';
          v_retry := true;
        end if;
    end;

    if v_ok then
      v_n_ok := v_n_ok + 1;
      v_retry := false;
    else
      v_n_fail := v_n_fail + 1;
      /* Le ragioni di dominio non cambiano al secondo tentativo (§216). */
      v_retry := coalesce(v_retry, false) and v_reason = 'transient';
    end if;

    v_outcomes := v_outcomes || jsonb_build_array(
      jsonb_build_object(
        'delivery_key', v_key,
        'ok', v_ok,
        'retryable', v_retry,
        'conversation_id', v_conv,
        'message_id', v_msg)
      || case when v_reason is not null then jsonb_build_object('reason', v_reason) else '{}'::jsonb end);
  end loop;

  /* Una azione per batch (§143, §199–§200): le consegne riuscite si ricontano
     sui messaggi del batch, le destinazioni distinte sono quelle con un
     messaggio più quelle fallite in questa chiamata. Il retry delle sole
     fallite non crea una seconda azione e non la «ricompleta». */
  select count(*)::integer
  into v_ok_total
  from public.messages m
  where m.share_batch_id = p_batch_id
    and m.sender_profile_id = v_uid;

  v_known := v_ok_total + v_n_fail;

  insert into public.content_share_actions
    (id, sharer_profile_id, content_type, content_id, action_kind,
     delivery_count, deliveries_ok, completed_at)
  values
    (p_batch_id, v_uid, p_content_type, p_content_id, 'internal',
     v_known, v_ok_total,
     case when v_ok_total > 0 then timezone('utc', now()) end)
  on conflict (id) do update
  set delivery_count = greatest(content_share_actions.delivery_count, excluded.delivery_count),
      deliveries_ok  = excluded.deliveries_ok,
      completed_at   = coalesce(content_share_actions.completed_at, excluded.completed_at);

  return jsonb_build_object(
    'status', case
                when v_n_fail = 0 then 'ok'
                when v_n_ok = 0   then 'failed'
                else 'partial'
              end,
    'outcomes', v_outcomes);
end;
$$;

revoke all on function public.send_content_share(uuid, text, uuid, text, jsonb) from public;
revoke execute on function public.send_content_share(uuid, text, uuid, text, jsonb) from anon;
grant execute on function public.send_content_share(uuid, text, uuid, text, jsonb) to authenticated;


-- ============================================================
-- SEZIONE 4 — Shared view dalla card in chat (§12, §19, screen 10)
-- ============================================================

/**
 * Proiezione di contenuto comune a shared view e pagina pubblica: Società,
 * titolo, data, corpo, allegati senza path. Interna.
 */
create or replace function public.communication_content_projection(p_communication_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
      'title',        c.title,
      'body',         c.body,
      'published_at', c.published_at,
      'society', jsonb_build_object(
        'name',        club.name,
        'logo_url',    club.logo_url,
        'is_verified', club.verification_status = 'verified'),
      'attachments', coalesce((
        select jsonb_agg(jsonb_build_object(
            'attachment_id', a.value ->> 'attachment_id',
            'file_name',     a.value ->> 'file_name',
            'mime_type',     a.value ->> 'mime_type',
            'size_bytes',    (a.value ->> 'size_bytes')::bigint,
            'is_available',  (a.value ->> 'is_available')::boolean) order by a.ordinality)
        from jsonb_array_elements(public.communication_attachments_json(c.id)) with ordinality a
      ), '[]'::jsonb))
  from public.communications c
  join public.clubs club on club.id = c.sender_club_id
  where c.id = p_communication_id;
$$;

revoke all on function public.communication_content_projection(uuid) from public, anon, authenticated;

/**
 * resolveCommunicationReference (§19): dal messaggio, mai dal solo id.
 *   · messaggio non visibile / non communication / sorgente non condivisibile
 *     e lettore non destinatario → `unavailable`;
 *   · destinatario originale con accesso valido → `personal` + id: il client
 *     apre il dettaglio personale, dove l'ack della 36 fa la prima lettura
 *     (QA-019); qui nessuna scrittura;
 *   · altrimenti → `shared` con la proiezione di contenuto e gli
 *     `storage_path` degli allegati (lo Storage li concede via reference).
 */
create or replace function public.open_shared_communication(p_message_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid  uuid := auth.uid();
  v_comm uuid;
  v_payload jsonb;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  select m.content_ref_id
  into v_comm
  from public.messages m
  where m.id = p_message_id
    and m.message_kind = 'content_reference'
    and m.content_ref_type = 'communication'
    and m.seq >= coalesce(public.conversation_access_from_seq(m.conversation_id), 9223372036854775807);

  if v_comm is null then
    return jsonb_build_object('projection', 'unavailable');
  end if;

  if public.communication_recipient_can_read(v_comm) then
    return jsonb_build_object('projection', 'personal', 'communication_id', v_comm);
  end if;

  if not public.communication_share_available(v_comm) then
    return jsonb_build_object('projection', 'unavailable');
  end if;

  v_payload := public.communication_content_projection(v_comm);

  return jsonb_build_object(
    'projection', 'shared',
    'communication', v_payload || jsonb_build_object(
      'attachments', coalesce((
        select jsonb_agg(jsonb_build_object(
            'attachment_id', a.value ->> 'attachment_id',
            'file_name',     a.value ->> 'file_name',
            'mime_type',     a.value ->> 'mime_type',
            'size_bytes',    (a.value ->> 'size_bytes')::bigint,
            'storage_path',  a.value ->> 'storage_path',
            'is_available',  (a.value ->> 'is_available')::boolean) order by a.ordinality)
        from jsonb_array_elements(public.communication_attachments_json(v_comm)) with ordinality a
      ), '[]'::jsonb)));
end;
$$;

revoke all on function public.open_shared_communication(uuid) from public, anon;
grant execute on function public.open_shared_communication(uuid) to authenticated;


-- ============================================================
-- SEZIONE 5 — Link pubblico (§20, §21, §25)
-- ============================================================

create table if not exists public.communication_public_links (
  communication_id uuid primary key references public.communications(id) on delete cascade,
  token            text not null unique,
  created_by       uuid references public.profiles(id) on delete set null,
  created_at       timestamptz not null default timezone('utc', now()),
  /* Invalidazione esplicita per il lifecycle futuro (DAS-REV-39). */
  revoked_at       timestamptz,
  constraint communication_public_links_token_shape check (token ~ '^[0-9a-f]{64}$')
);

alter table public.communication_public_links enable row level security;
revoke all on table public.communication_public_links from public, anon, authenticated;

comment on table public.communication_public_links is
  'DAS-REV-38 §20: un token opaco e stabile per Communication. Valido solo se '
  'non revocato e se la sorgente è SENT + shareable + disponibile. Chiusa ai client.';

/** Communication del token, se il link è attivo e la sorgente disponibile. */
create or replace function public.communication_public_link_target(p_token text)
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select l.communication_id
  from public.communication_public_links l
  where p_token ~ '^[0-9a-f]{64}$'
    and l.token = p_token
    and l.revoked_at is null
    and public.communication_share_available(l.communication_id);
$$;

revoke all on function public.communication_public_link_target(text) from public, anon, authenticated;

/**
 * Copia link / Condividi tramite… (§20, QA-073): il destinatario con accesso
 * personale ottiene il token stabile della Communication (creato al primo
 * uso, poi riusato). Nessun recipient, lettura o contatore.
 */
create or replace function public.get_communication_public_link(p_communication_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid   uuid := auth.uid();
  v_token text;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  if p_communication_id is null
     or not public.communication_recipient_can_read(p_communication_id)
     or not public.communication_share_available(p_communication_id) then
    return jsonb_build_object('status', 'unavailable');
  end if;

  insert into public.communication_public_links (communication_id, token, created_by)
  values (p_communication_id,
          replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
          v_uid)
  on conflict (communication_id) do nothing;

  select l.token into v_token
  from public.communication_public_links l
  where l.communication_id = p_communication_id
    and l.revoked_at is null;

  if v_token is null then
    return jsonb_build_object('status', 'unavailable');
  end if;

  return jsonb_build_object('status', 'ok', 'token', v_token);
end;
$$;

revoke all on function public.get_communication_public_link(uuid) from public, anon;
grant execute on function public.get_communication_public_link(uuid) to authenticated;

/**
 * Proiezione pubblica (§21, QA-080/081/083): solo contenuto e allegati
 * autorizzati, nessun id interno, audience, conteggio, actor o stato.
 * Token inesistente, revocato o sorgente non più disponibile: lo stesso
 * `unavailable`. Nessuna scrittura, anche con una sessione attiva (QA-018).
 */
create or replace function public.fetch_public_communication(p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_comm uuid := public.communication_public_link_target(p_token);
begin
  if v_comm is null then
    return jsonb_build_object('status', 'unavailable');
  end if;

  return jsonb_build_object(
    'status', 'ok',
    'communication', public.communication_content_projection(v_comm));
end;
$$;

revoke all on function public.fetch_public_communication(text) from public;
grant execute on function public.fetch_public_communication(text) to anon, authenticated;

/**
 * Asset resolve (§22, QA-087): il path dello Storage solo se l'allegato
 * appartiene alla Communication del token attivo. Un attachment_id di
 * un'altra Communication risponde null come uno inesistente.
 */
create or replace function public.resolve_public_communication_attachment(
  p_token         text,
  p_attachment_id uuid
)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select a.storage_path
  from public.communication_attachments a
  where a.id = p_attachment_id
    and a.communication_id = public.communication_public_link_target(p_token);
$$;

/* Solo service role: il path non esce mai verso i client (§22, §25). */
revoke all on function public.resolve_public_communication_attachment(text, uuid) from public, anon, authenticated;
grant execute on function public.resolve_public_communication_attachment(text, uuid) to service_role;

/**
 * Apertura del link nell'app autenticata (§8): un destinatario originale
 * valido va alla proiezione personale (l'ack vale solo lì); chiunque altro
 * riceve la stessa proiezione pubblica. Nessuna scrittura.
 */
create or replace function public.open_communication_link(p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_comm uuid := public.communication_public_link_target(p_token);
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  if v_comm is null then
    return jsonb_build_object('projection', 'unavailable');
  end if;

  if public.communication_recipient_can_read(v_comm) then
    return jsonb_build_object('projection', 'personal', 'communication_id', v_comm);
  end if;

  return jsonb_build_object(
    'projection', 'public',
    'communication', public.communication_content_projection(v_comm));
end;
$$;

revoke all on function public.open_communication_link(text) from public, anon;
grant execute on function public.open_communication_link(text) to authenticated;


-- ============================================================
-- SEZIONE 6 — Allegati nelle proiezioni condivisa e pubblica (§22)
-- ============================================================

/**
 * Riemessa da 20261205090000 (ultima definizione). In più (§22):
 *   · reference visibile al lettore in una conversazione + sorgente
 *     condivisibile (shared view).
 * Nessun ramo «link pubblico»: le policy di Storage valgono anche per
 * `list`, quindi un ramo legato al solo path permetterebbe di elencare la
 * cartella della Società e firmare i file senza token (§25). Il pubblico
 * passa dalla Edge Function `communication-attachment`, che verifica
 * token + appartenenza e firma col service role.
 */
create or replace function public.communication_attachment_readable(p_path text)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_communication uuid;
begin
  select a.communication_id into v_communication
  from public.communication_attachments a
  where a.storage_path = p_path;

  if v_communication is null then
    return auth.uid() is not null
       and exists (
         select 1 from public.communication_upload_assets u
         where u.storage_path = p_path
           and u.created_by = auth.uid());
  end if;

  return public.communication_recipient_can_read(v_communication)
      or public.communication_admin_covers(v_communication, 'communications_view')
      or (public.communication_share_available(v_communication)
          and public.communication_reference_visible(v_communication));
end;
$$;

revoke all on function public.communication_attachment_readable(text) from public, anon;
grant execute on function public.communication_attachment_readable(text) to authenticated;

/* Nessuna policy anon sul bucket: vedi sopra. Rimossa qui per idempotenza
   se una versione locale precedente di questa migrazione l'avesse creata. */
drop policy if exists "communication attachments readable by public link" on storage.objects;
