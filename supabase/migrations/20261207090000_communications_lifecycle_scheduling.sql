-- ============================================================
-- DAS-REV-39 — Comunicazioni: lifecycle, scheduling e QA
--
-- COSA C'ERA (DAS-REV-36/37/38) E COSA MANCAVA
--
--   `communications` aveva già lo stato draft/scheduled/sent (36), ma l'unico
--   writer era `send_communication` (37), che scriveva direttamente SENT. Il
--   composer era locale. Mancavano:
--   1. Bozze persistenti: nessuna versione (CAS), nessun autosave lato
--      server, nessuna chiave idempotente di creazione, nessuna eliminazione
--      presend, nessun audit di chi modifica (§7, §11-§13).
--   2. Programmazione una tantum: nessun `scheduled_at`/fuso/`scheduled_by`,
--      nessuna generazione del job, nessun worker, nessun failure recuperabile
--      (§16-§22).
--   3. Un'unica pipeline: `send_communication` leggeva actor e scope da
--      `auth.uid()`. Il worker non ha sessione: resolver e capability con
--      attore esplicito (§20, come `footme_actor_club_permission` di HOM-06.2).
--   4. Alert di failure nel Centro Notifiche (§23) e push ai destinatari
--      (§24): la 36/37 li avevano rinviati qui.
--   5. Duplica (§25) e Crea post (§27-§28), più la share amministrativa della
--      Società proprietaria (§26): la 38 la consentiva solo ai destinatari.
--   6. Centro con filtri Tutte/Bozze/Programmate/Inviate e data rilevante
--      (§10): la lista era solo SENT.
--
-- DECISIONI DI LUIGI (2026-12-18)
--
--   · Ogni azione che scrive (bozza, programma, riprogramma, torna a bozza,
--     elimina, invia ora, duplica) richiede `communications_send`. Nessuna
--     chiave nuova, catalogo invariato (revisione 13).
--   · Bozze e programmate esistono solo per chi ha `communications_send` con
--     scope su TUTTA la Società (owner compreso): `communication_actor_can_draft`.
--     Un admin di squadra resta sul composer locale della 37, solo invio
--     immediato con `send_communication` (firma e contratto invariati).
--   · Duplica: gli allegati sono riferimenti condivisi allo stesso file. Cade
--     l'unicità di `communication_attachments.storage_path`; nessun file viene
--     cancellato da una bozza eliminata.
--   · Ora legale: il client manda data e ora LOCALI più il fuso della Società;
--     un'ora inesistente è rifiutata (`nonexistent`), un'ora ambigua prende la
--     prima occorrenza e la risposta lo dichiara (`ambiguous`).
--
-- SCELTE (§ = paragrafo della task)
--
--   · Una sola riga per tutto il percorso (§7): niente tabelle di bozza o di
--     job. Il «job» è la riga SCHEDULED con la sua `schedule_revision`: il
--     worker pubblica solo se la revisione letta è ancora quella al commit,
--     quindi un riprogramma, un torna a bozza o un delete rendono inerte ogni
--     vecchio passaggio (§17, §21). pg_cron è lo scheduler, come HOM-06.2 e
--     DAS-REV-31: la riga stessa è l'outbox, nessuna coda esterna da
--     riconciliare.
--   · CAS: `version` cresce a ogni scrittura accettata. Ogni comando porta la
--     versione attesa; `last_op_key`/`last_op_hash` fanno di un retry dopo
--     risposta persa un replay, non un conflitto (§12, §13).
--   · Pipeline unica `communication_publish_core` (§20, §21): la chiamano il
--     composer senza bozza (`send_communication`), Invia ora
--     (`send_communication_now`) e il worker. Trigger USER verifica il token
--     della conferma (AUDIENCE_CHANGED della 37); SCHEDULER applica la
--     definizione dinamica e non chiede conferme (§20).
--   · Failure (§22): il worker distingue blocchi di dominio (permesso, zero
--     destinatari, allegato, contenuto, audience non valida: failure subito) da
--     errori tecnici (al massimo 3 tentativi sulla stessa generazione, poi
--     `internal_error`). La riga resta SCHEDULED con `failure_code`: nessuna
--     quarta tab. Un episodio = (communication, schedule_revision): l'alert si
--     deduplica su quella chiave e una riprogrammazione esplicita apre un
--     episodio nuovo (§23). Un Invia ora fallito non è un failure del job:
--     l'errore torna a chi ha premuto, senza alert.
--   · Alert (§23): tipo `communication_schedule_failed`, categoria Sistema
--     (ricade nell'`else` di notifications_before_insert, senza riemetterla),
--     destinatari = chi ADESSO può gestire bozze della Società; la visibilità
--     di una riga storica segue la stessa regola (`footme_notification_
--     account_allowed`), così un ex amministratore non la vede più.
--   · Push destinatari (§24): kind `communication` nella coda unica della 34,
--     una delivery per destinatario (event_key `comm:<id>`), mai all'actor
--     autorizzante. Preferenza «Messaggi» e «Mostra anteprima»: titolo =
--     Società, corpo = titolo della Communication o «Nuova comunicazione». Un
--     errore dell'enqueue non annulla l'invio: dead-letter + replay (§21).
--   · Fuso (§16): `society_position_timezone` (oggi Europe/Rome per ogni
--     Società). Il server rifiuta un fuso diverso da quello della Società.
--
-- LIMITI DICHIARATI
--
--   · pg_cron deve essere attivo sul remoto (lo usano già 31/34/HOM-06.2).
--     Senza, le programmate restano SCHEDULED. In PGlite il worker si invoca a
--     mano (`run_scheduled_communication_sweep`).
--   · La precisione è quella del job: al più un minuto di ritardo (§20).
--   · Gli upload mai collegati restano come prima (cleanup = manutenzione).
--
-- Funzioni riemesse, ciascuna dalla sua ULTIMA definizione:
--   · communication_audience_resolve        ← 20261205090000 (wrapper di _as)
--   · communication_admin_covers            ← 20261205090000 (+ presend, + _send)
--   · send_communication                    ← 20261205090000 (pipeline unica)
--   · fetch_communication_compose_context   ← 20261205090000 (+ can_draft, fuso, policy)
--   · fetch_society_communication_detail    ← 20261204090000 (+ scheduled/draft)
--   · communication_attachment_readable     ← 20261206090000 (più parent)
--   · send_content_share                    ← 20261206090000 (+ admin, §26)
--   · get_communication_public_link         ← 20261206090000 (+ admin, §26)
--   · notifications_client_guard            ← 20261202100000 (+ tipo)
--   · footme_notification_default_title     ← 20261202100000 (+ tipo)
--   · footme_notification_push_category     ← 20261202100000 (+ tipo)
--   · footme_notification_priority          ← 20261202100000 (+ tipo)
--   · footme_notification_push_copy         ← 20261202100000 (+ tipo)
--   · footme_notification_account_allowed   ← 20261129090000 (+ tipo)
--   · claim_push_deliveries                 ← 20261202100000 (+ ramo communication)
--   · messaging_effects_replay              ← 20261202100000 (+ effetto)
-- Funzione sostituita (firma cambiata, drop + create):
--   · fetch_society_communications(uuid, text, timestamptz, uuid, integer)
--       → fetch_society_communications(uuid, text, text, timestamptz, uuid, integer)
-- ============================================================


-- ============================================================
-- SEZIONE 1 — Schema: versione, programmazione, failure, audit (§7)
-- ============================================================

alter table public.communications
  add column if not exists version                   integer not null default 1,
  add column if not exists audience_mode             text,
  add column if not exists scheduled_at              timestamptz,
  add column if not exists scheduled_timezone        text,
  add column if not exists scheduled_by_profile_id   uuid references public.profiles(id) on delete set null,
  add column if not exists schedule_revision         integer not null default 0,
  add column if not exists schedule_attempts         integer not null default 0,
  add column if not exists failure_code              text,
  add column if not exists failure_at                timestamptz,
  add column if not exists failure_revision          integer,
  add column if not exists duplicate_source_id       uuid references public.communications(id) on delete set null,
  add column if not exists last_edited_by_profile_id uuid references public.profiles(id) on delete set null,
  add column if not exists deleted_at                timestamptz,
  add column if not exists deleted_by_profile_id     uuid references public.profiles(id) on delete set null,
  add column if not exists last_op_key               text,
  add column if not exists last_op_hash              text;

/* Intenzione esplicita (§7): 'society' | 'selected' | null (nessuna scelta,
   solo in bozza). Nessun backfill dello storico: un UPDATE delle righe MES-01
   rivaluterebbe i vincoli NOT VALID della 36 (titolo/corpo vuoti o troppo
   lunghi farebbero fallire la migrazione) e il trigger riscriverebbe
   updated_at. Per una SENT il modo si ricava da audience_kind quando serve
   (Duplica). */

alter table public.communications
  drop constraint if exists communications_audience_mode_check,
  drop constraint if exists communications_audience_kind_check,
  drop constraint if exists communications_scheduled_complete,
  drop constraint if exists communications_sent_not_deleted,
  drop constraint if exists communications_failure_code_check;

alter table public.communications
  add constraint communications_audience_mode_check
    check (audience_mode is null or audience_mode in ('society', 'selected')),
  /* 'none' = bozza senza audience scelta (§11: la bozza può essere incompleta). */
  add constraint communications_audience_kind_check
    check (audience_kind in ('society', 'teams', 'custom', 'unknown', 'none')),
  add constraint communications_scheduled_complete
    check (status <> 'scheduled' or (scheduled_at is not null and scheduled_timezone is not null)),
  /* §8: nessuna cancellazione publisher di una SENT. */
  add constraint communications_sent_not_deleted
    check (status <> 'sent' or deleted_at is null),
  add constraint communications_failure_code_check
    check (failure_code is null or failure_code in (
      'forbidden', 'audience_empty', 'audience_unavailable',
      'attachment_invalid', 'content_invalid', 'internal_error'));

/* Data rilevante del Centro (§10): un'unica colonna, indicizzabile, mai
   ricalcolata dal client. */
alter table public.communications
  add column if not exists sort_at timestamptz
    generated always as (
      case status
        when 'draft'     then updated_at
        when 'scheduled' then scheduled_at
        else published_at
      end) stored;

create index if not exists communications_center_idx
  on public.communications (sender_club_id, sort_at desc, id desc)
  where deleted_at is null;

create index if not exists communications_due_idx
  on public.communications (scheduled_at, id)
  where status = 'scheduled' and deleted_at is null and failure_code is null;

comment on column public.communications.schedule_revision is
  'DAS-REV-39 §17: generazione operativa. Cresce a ogni programma, riprogramma, '
  'torna a bozza, delete e invio: un passaggio del worker pubblica solo se la '
  'revisione letta è ancora quella corrente.';

/* Allegati come riferimenti (§25, decisione di Luigi): lo stesso file può
   servire più Communication della stessa Società. */
alter table public.communication_attachments
  add column if not exists asset_id uuid references public.communication_upload_assets(id) on delete set null;

update public.communication_attachments a
set asset_id = u.id
from public.communication_upload_assets u
where a.asset_id is null
  and u.storage_path = a.storage_path;

alter table public.communication_attachments
  drop constraint if exists communication_attachments_storage_path_key;

drop index if exists public.communication_attachments_parent_path_uniq;
create unique index communication_attachments_parent_path_uniq
  on public.communication_attachments (communication_id, storage_path);

create index if not exists communication_attachments_path_idx
  on public.communication_attachments (storage_path);

/* Ricevute di creazione bozza e duplicazione (§11, §25): stessa chiave =
   stessa bozza, anche dopo una risposta persa. */
create table if not exists public.communication_draft_operations (
  idempotency_key  text primary key,
  actor_id         uuid not null references public.profiles(id) on delete cascade,
  club_id          uuid not null,
  kind             text not null check (kind in ('create', 'duplicate')),
  /* Duplica: la sorgente. Stessa chiave con un'altra sorgente = intento diverso. */
  source_id        uuid,
  /* Nessuna FK: una ricevuta sopravvive alla bozza eliminata. */
  communication_id uuid not null,
  created_at       timestamptz not null default timezone('utc', now())
);

alter table public.communication_draft_operations enable row level security;
revoke all on public.communication_draft_operations from anon, authenticated;


-- ============================================================
-- SEZIONE 2 — Autorità con attore esplicito (§9, §20)
-- ============================================================

/**
 * Stessa semantica di member_invite_allows + dashboard_club_capability_scope
 * per `communications_send`, ma con l'attore come parametro: il worker non ha
 * sessione e deve rivalidare l'autorità CORRENTE di chi ha programmato (§9).
 * o_allowed = false: nessuna capability (o accesso non attivo).
 * o_scope   = null: tutta la Società; altrimenti le squadre.
 */
create or replace function public.communication_actor_send_scope(
  p_actor uuid,
  p_club  uuid,
  out o_allowed boolean,
  out o_scope   uuid[]
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  o_allowed := false;
  o_scope := array[]::uuid[];

  if p_actor is null or p_club is null then
    return;
  end if;

  if exists (select 1 from public.clubs c where c.id = p_club and c.owner_profile_id = p_actor) then
    o_allowed := true;
    o_scope := null;
    return;
  end if;

  if not public.club_access_is_active(p_club, p_actor) then
    return;
  end if;

  if exists (
    select 1 from public.club_member_permissions perm
    where perm.club_id = p_club
      and perm.profile_id = p_actor
      and perm.team_id is null
      and perm.permission_key = 'communications_send') then
    o_allowed := true;
    o_scope := null;
    return;
  end if;

  select coalesce(array_agg(distinct perm.team_id), array[]::uuid[])
    into o_scope
  from public.club_member_permissions perm
  join public.club_teams ct on ct.id = perm.team_id and ct.club_id = perm.club_id
  where perm.club_id = p_club
    and perm.profile_id = p_actor
    and perm.team_id is not null
    and perm.permission_key = 'communications_send';

  o_allowed := cardinality(o_scope) > 0;
end;
$$;

revoke all on function public.communication_actor_send_scope(uuid, uuid) from public, anon, authenticated;

/** Decisione di Luigi: bozze e programmate = `communications_send` su tutta la Società. */
create or replace function public.communication_actor_can_draft(p_actor uuid, p_club uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select s.o_allowed and s.o_scope is null
    from public.communication_actor_send_scope(p_actor, p_club) s), false);
$$;

revoke all on function public.communication_actor_can_draft(uuid, uuid) from public, anon, authenticated;

create or replace function public.communication_can_draft(p_club uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null and public.communication_actor_can_draft(auth.uid(), p_club);
$$;

revoke all on function public.communication_can_draft(uuid) from public, anon;
grant execute on function public.communication_can_draft(uuid) to authenticated;


-- ============================================================
-- SEZIONE 3 — Resolver unico con attore esplicito (§14, §20)
-- ============================================================

/**
 * Corpo di `communication_audience_resolve` della 37, invariato nella
 * semantica, con l'attore come parametro: lo usano preview e invio (attore =
 * sessione) e il worker (attore = chi ha programmato). Interna.
 */
create or replace function public.communication_audience_resolve_as(
  p_actor      uuid,
  p_club_id    uuid,
  p_mode       text,
  p_team_ids   uuid[],
  p_person_ids uuid[],
  out o_kind                   text,
  out o_team_ids               uuid[],
  out o_person_ids             uuid[],
  out o_unavailable_team_ids   uuid[],
  out o_unavailable_person_ids uuid[],
  out o_recipients             uuid[],
  out o_extra_count            integer,
  out o_label                  text,
  out o_perimeter              uuid[],
  out o_token                  text
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_allowed    boolean;
  v_scope      uuid[];
  v_req_teams  uuid[];
  v_req_people uuid[];
  v_extra      uuid[];
  v_team_name  text;
  v_secret     text;
begin
  select s.o_allowed, s.o_scope into v_allowed, v_scope
  from public.communication_actor_send_scope(p_actor, p_club_id) s;

  if p_club_id is null or not coalesce(v_allowed, false) then
    raise exception 'COMMUNICATIONS_FORBIDDEN' using errcode = '42501';
  end if;

  if p_mode is null or p_mode not in ('society', 'selected') then
    raise exception 'COMMUNICATION_AUDIENCE_INVALID:mode';
  end if;

  select coalesce(array_agg(distinct x order by x), array[]::uuid[])
  into v_req_teams
  from unnest(coalesce(p_team_ids, array[]::uuid[])) as x
  where x is not null;

  select coalesce(array_agg(distinct x order by x), array[]::uuid[])
  into v_req_people
  from unnest(coalesce(p_person_ids, array[]::uuid[])) as x
  where x is not null;

  if cardinality(v_req_teams) > 200 or cardinality(v_req_people) > 2000 then
    raise exception 'COMMUNICATION_AUDIENCE_INVALID:size';
  end if;

  o_unavailable_team_ids := array[]::uuid[];
  o_unavailable_person_ids := array[]::uuid[];
  o_team_ids := array[]::uuid[];
  o_person_ids := array[]::uuid[];
  o_perimeter := null;

  if p_mode = 'society' then
    if cardinality(v_req_teams) > 0 or cardinality(v_req_people) > 0 then
      raise exception 'COMMUNICATION_AUDIENCE_INVALID:society_exclusive';
    end if;

    if v_scope is not null then
      raise exception 'COMMUNICATIONS_FORBIDDEN' using errcode = '42501';
    end if;

    o_kind := 'society';

    select coalesce(array_agg(x.profile_id order by x.profile_id), array[]::uuid[])
    into o_recipients
    from (
      select distinct a.profile_id
      from public.club_member_assignments a
      where a.club_id = p_club_id
        and a.status = 'active'
        and public.society_group_person_eligible(p_club_id, a.profile_id)
    ) x;

    o_extra_count := 0;
    o_label := 'Tutta la Società';
  else
    select coalesce(array_agg(t.id order by t.id), array[]::uuid[])
    into o_team_ids
    from public.club_teams t
    where t.id = any (v_req_teams)
      and t.club_id = p_club_id
      and public.club_team_is_assignable(p_club_id, t.id)
      and (v_scope is null or t.id = any (v_scope));

    select coalesce(array_agg(x order by x), array[]::uuid[])
    into o_unavailable_team_ids
    from unnest(v_req_teams) as x
    where not (x = any (o_team_ids));

    select coalesce(array_agg(x order by x), array[]::uuid[])
    into o_person_ids
    from unnest(v_req_people) as x
    where public.society_group_person_eligible(p_club_id, x)
      and public.society_group_person_visible(p_club_id, x, v_scope);

    select coalesce(array_agg(x order by x), array[]::uuid[])
    into o_unavailable_person_ids
    from unnest(v_req_people) as x
    where not (x = any (o_person_ids));

    select coalesce(array_agg(u.profile_id order by u.profile_id), array[]::uuid[])
    into o_recipients
    from (
      select a.profile_id
      from public.club_member_assignments a
      where a.club_id = p_club_id
        and a.status = 'active'
        and a.team_id = any (o_team_ids)
        and public.society_group_person_eligible(p_club_id, a.profile_id)
      union
      select x from unnest(o_person_ids) as x
    ) u;

    select coalesce(array_agg(x order by x), array[]::uuid[])
    into v_extra
    from unnest(o_person_ids) as x
    where not exists (
      select 1 from public.club_member_assignments a
      where a.club_id = p_club_id
        and a.profile_id = x
        and a.status = 'active'
        and a.team_id = any (o_team_ids));

    o_extra_count := cardinality(v_extra);

    o_kind := case
      when cardinality(o_person_ids) = 0 then 'teams'
      else 'custom'
    end;

    if v_scope is not null and o_kind = 'custom' then
      select coalesce(array_agg(distinct t order by t), array[]::uuid[])
      into o_perimeter
      from (
        select unnest(o_team_ids) as t
        union
        select a.team_id
        from public.club_member_assignments a
        where a.club_id = p_club_id
          and a.profile_id = any (o_person_ids)
          and a.status = 'active'
          and a.team_id = any (v_scope)
      ) s;
    end if;

    if cardinality(o_team_ids) = 1 then
      select t.name into v_team_name from public.club_teams t where t.id = o_team_ids[1];
    end if;

    o_label := concat_ws(' + ',
      case
        when cardinality(o_team_ids) = 0 then null
        when cardinality(o_team_ids) = 1 then v_team_name
        else cardinality(o_team_ids)::text || ' squadre'
      end,
      case
        when o_extra_count = 0 then null
        when o_extra_count = 1 then '1 persona'
        else o_extra_count::text || ' persone'
      end);

    if o_label = '' then
      o_label := null;
    end if;
  end if;

  select s.secret into v_secret from public.communication_private_settings s where s.id;

  o_token := md5(concat_ws('|',
    v_secret,
    p_actor::text,
    p_club_id::text,
    p_mode,
    array_to_string(o_team_ids, ','),
    array_to_string(o_person_ids, ','),
    array_to_string(o_recipients, ',')));
end;
$$;

revoke all on function public.communication_audience_resolve_as(uuid, uuid, text, uuid[], uuid[]) from public, anon, authenticated;

/* Riemessa da 20261205090000: stessa firma e stesse colonne, ora delega a
   `_as` con l'attore della sessione. */
create or replace function public.communication_audience_resolve(
  p_club_id    uuid,
  p_mode       text,
  p_team_ids   uuid[],
  p_person_ids uuid[],
  out o_kind                   text,
  out o_team_ids               uuid[],
  out o_person_ids             uuid[],
  out o_unavailable_team_ids   uuid[],
  out o_unavailable_person_ids uuid[],
  out o_recipients             uuid[],
  out o_extra_count            integer,
  out o_label                  text,
  out o_perimeter              uuid[],
  out o_token                  text
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  select r.o_kind, r.o_team_ids, r.o_person_ids, r.o_unavailable_team_ids, r.o_unavailable_person_ids,
         r.o_recipients, r.o_extra_count, r.o_label, r.o_perimeter, r.o_token
    into o_kind, o_team_ids, o_person_ids, o_unavailable_team_ids, o_unavailable_person_ids,
         o_recipients, o_extra_count, o_label, o_perimeter, o_token
  from public.communication_audience_resolve_as(auth.uid(), p_club_id, p_mode, p_team_ids, p_person_ids) r;
end;
$$;

revoke all on function public.communication_audience_resolve(uuid, text, uuid[], uuid[]) from public, anon, authenticated;

/** Preview JSON comune a resolver, invio e preview salvata (forma della 37). */
create or replace function public.communication_preview_json(
  p_team_ids               uuid[],
  p_unavailable_team_ids   uuid[],
  p_unavailable_person_ids uuid[],
  p_recipients             uuid[],
  p_extra_count            integer,
  p_label                  text,
  p_token                  text
)
returns jsonb
language sql
immutable
set search_path = public
as $$
  select jsonb_build_object(
    'recipient_count',        cardinality(p_recipients),
    'team_count',             cardinality(p_team_ids),
    'extra_count',            p_extra_count,
    'label',                  p_label,
    'token',                  p_token,
    'unavailable_team_ids',   to_jsonb(p_unavailable_team_ids),
    'unavailable_person_ids', to_jsonb(p_unavailable_person_ids));
$$;

revoke all on function public.communication_preview_json(uuid[], uuid[], uuid[], uuid[], integer, text, text) from public, anon, authenticated;


-- ============================================================
-- SEZIONE 4 — Copertura amministrativa con il presend (§9, §10)
-- ============================================================

/**
 * Riemessa da 20261205090000. Differenze:
 *   · una Communication eliminata (tombstone presend) non è coperta;
 *   · DRAFT e SCHEDULED: solo chi gestisce le bozze della Società
 *     (decisione di Luigi: niente bozze per gli admin di squadra);
 *   · accetta anche `communications_send` (gestione del presend).
 */
create or replace function public.communication_admin_covers(
  p_communication_id uuid,
  p_key              text
)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_club      uuid;
  v_kind      text;
  v_status    text;
  v_deleted   timestamptz;
  v_perimeter uuid[];
  v_scope     uuid[];
begin
  if auth.uid() is null
     or p_key not in ('communications_view', 'communications_reads_view', 'communications_send') then
    return false;
  end if;

  select c.sender_club_id, c.audience_kind, c.audience_scope_team_ids, c.status, c.deleted_at
    into v_club, v_kind, v_perimeter, v_status, v_deleted
  from public.communications c
  where c.id = p_communication_id;

  if v_club is null or v_deleted is not null then
    return false;
  end if;

  /* Presend: solo chi gestisce le bozze della Società, per qualunque chiave
     di lettura (decisione di Luigi). Le Letture non esistono prima del send. */
  if v_status <> 'sent' then
    return p_key in ('communications_view', 'communications_send')
       and public.communication_actor_can_draft(auth.uid(), v_club);
  end if;

  if public.owns_club(v_club) then
    return true;
  end if;

  if not public.club_access_is_active(v_club, auth.uid()) then
    return false;
  end if;

  if not (p_key = any (public.dashboard_club_capabilities(v_club))) then
    return false;
  end if;

  v_scope := public.dashboard_club_capability_scope(v_club, p_key);

  if v_scope is null then
    return true;
  end if;

  if v_kind = 'custom' then
    return coalesce(array_length(v_perimeter, 1), 0) > 0
       and v_perimeter <@ v_scope;
  end if;

  if v_kind <> 'teams' then
    return false;
  end if;

  return exists (
      select 1 from public.communication_audience_teams t
      where t.communication_id = p_communication_id)
    and not exists (
      select 1 from public.communication_audience_teams t
      where t.communication_id = p_communication_id
        and not (t.team_id = any (v_scope)));
end;
$$;

revoke all on function public.communication_admin_covers(uuid, text) from public, anon;
grant execute on function public.communication_admin_covers(uuid, text) to authenticated;


-- ============================================================
-- SEZIONE 5 — Definizione audience, allegati e proiezione editor (§7, §11, §14)
-- ============================================================

/**
 * Forma dell'audience in ingresso: {mode: 'society'|'selected'|null,
 * team_ids: uuid[], person_ids: uuid[]}. Valida la forma; la validità vera
 * (scope, eleggibilità, squadre archiviate) è del resolver al programma e
 * all'invio (§14). Un id di persona inesistente è un errore, non una scelta da
 * filtrare (§14: «un ID manipolato resta un errore»).
 */
create or replace function public.communication_parse_audience(
  p_club_id  uuid,
  p_audience jsonb,
  out o_mode   text,
  out o_teams  uuid[],
  out o_people uuid[]
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  o_mode := null;
  o_teams := array[]::uuid[];
  o_people := array[]::uuid[];

  if p_audience is null or p_audience = 'null'::jsonb then
    return;
  end if;

  if jsonb_typeof(p_audience) <> 'object'
     or coalesce(jsonb_typeof(p_audience -> 'team_ids'), 'array') <> 'array'
     or coalesce(jsonb_typeof(p_audience -> 'person_ids'), 'array') <> 'array'
     or coalesce(jsonb_typeof(p_audience -> 'mode'), 'null') not in ('string', 'null') then
    raise exception 'COMMUNICATION_AUDIENCE_INVALID:shape';
  end if;

  o_mode := p_audience ->> 'mode';

  if o_mode is not null and o_mode not in ('society', 'selected') then
    raise exception 'COMMUNICATION_AUDIENCE_INVALID:mode';
  end if;

  begin
    select coalesce(array_agg(distinct x::uuid order by x::uuid), array[]::uuid[])
      into o_teams
    from jsonb_array_elements_text(coalesce(p_audience -> 'team_ids', '[]'::jsonb)) as x;

    select coalesce(array_agg(distinct x::uuid order by x::uuid), array[]::uuid[])
      into o_people
    from jsonb_array_elements_text(coalesce(p_audience -> 'person_ids', '[]'::jsonb)) as x;
  exception when invalid_text_representation then
    raise exception 'COMMUNICATION_AUDIENCE_INVALID:shape';
  end;

  if cardinality(o_teams) > 200 or cardinality(o_people) > 2000 then
    raise exception 'COMMUNICATION_AUDIENCE_INVALID:size';
  end if;

  if o_mode = 'society' and (cardinality(o_teams) > 0 or cardinality(o_people) > 0) then
    raise exception 'COMMUNICATION_AUDIENCE_INVALID:society_exclusive';
  end if;

  if o_mode is null and (cardinality(o_teams) > 0 or cardinality(o_people) > 0) then
    o_mode := 'selected';
  end if;

  /* Solo squadre del club e persone che hanno (o hanno avuto) una relazione
     con la Società: un UUID qualunque non diventa un nome e un avatar letti
     dalla proiezione dell'editor. L'eleggibilità ATTUALE resta del resolver. */
  if exists (select 1 from unnest(o_teams) as x
             where not exists (select 1 from public.club_teams t where t.id = x and t.club_id = p_club_id)) then
    raise exception 'COMMUNICATION_AUDIENCE_INVALID:team';
  end if;

  if exists (select 1 from unnest(o_people) as x
             where not exists (select 1 from public.club_members m
                               where m.club_id = p_club_id and m.profile_id = x)) then
    raise exception 'COMMUNICATION_AUDIENCE_INVALID:person';
  end if;
end;
$$;

revoke all on function public.communication_parse_audience(uuid, jsonb) from public, anon, authenticated;

/** Scrive l'intenzione (non uno snapshot): modo, squadre e persone scelte. */
create or replace function public.communication_write_definition(
  p_communication_id uuid,
  p_mode             text,
  p_teams            uuid[],
  p_people           uuid[]
)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
begin
  delete from public.communication_audience_teams where communication_id = p_communication_id;
  delete from public.communication_audience_people where communication_id = p_communication_id;

  insert into public.communication_audience_teams (communication_id, team_id)
  select p_communication_id, x from unnest(coalesce(p_teams, array[]::uuid[])) as x
  on conflict do nothing;

  insert into public.communication_audience_people (communication_id, profile_id)
  select p_communication_id, x from unnest(coalesce(p_people, array[]::uuid[])) as x
  on conflict do nothing;

  update public.communications c
  set audience_mode = p_mode,
      audience_kind = case
        when p_mode is null then 'none'
        when p_mode = 'society' then 'society'
        when cardinality(coalesce(p_people, array[]::uuid[])) = 0 then 'teams'
        else 'custom'
      end
  where c.id = p_communication_id;
end;
$$;

revoke all on function public.communication_write_definition(uuid, text, uuid[], uuid[]) from public, anon, authenticated;

/** La definizione salvata, così come il resolver la vuole. */
create or replace function public.communication_stored_definition(
  p_communication_id uuid,
  out o_mode   text,
  out o_teams  uuid[],
  out o_people uuid[]
)
language sql
stable
security definer
set search_path = public
as $$
  select c.audience_mode,
         coalesce((select array_agg(t.team_id order by t.team_id)
                   from public.communication_audience_teams t
                   where t.communication_id = c.id), array[]::uuid[]),
         coalesce((select array_agg(p.profile_id order by p.profile_id)
                   from public.communication_audience_people p
                   where p.communication_id = c.id), array[]::uuid[])
  from public.communications c
  where c.id = p_communication_id;
$$;

revoke all on function public.communication_stored_definition(uuid) from public, anon, authenticated;

/**
 * Riferimenti agli allegati di una bozza (§11, §25). Ordine del client,
 * duplicati rimossi tenendo la prima posizione. L'asset deve essere della
 * stessa Società. Un file mai collegato resta del suo autore (37); chi
 * gestisce le bozze della Società può usare anche un file già referenziato da
 * una Communication della Società (bozza ripresa, Duplica: riferimento
 * condiviso, decisione di Luigi).
 */
create or replace function public.communication_write_attachments(
  p_communication_id uuid,
  p_club_id          uuid,
  p_actor            uuid,
  p_asset_ids        uuid[]
)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_limits  jsonb := public.communication_limits();
  v_assets  uuid[];
  v_bad     uuid;
  v_shared  boolean := public.communication_actor_can_draft(p_actor, p_club_id);
begin
  select coalesce(array_agg(x.id order by x.first_ord), array[]::uuid[])
  into v_assets
  from (
    select e.id, min(e.ord) as first_ord
    from unnest(coalesce(p_asset_ids, array[]::uuid[])) with ordinality as e(id, ord)
    where e.id is not null
    group by e.id
  ) x;

  if cardinality(v_assets) > (v_limits ->> 'attachmentMax')::int then
    raise exception 'COMMUNICATION_ATTACHMENT_INVALID:too_many';
  end if;

  select x into v_bad
  from unnest(v_assets) as x
  where not exists (
    select 1 from public.communication_upload_assets u
    where u.id = x
      and u.club_id = p_club_id
      and (u.created_by = p_actor
           or (v_shared and exists (
                 select 1
                 from public.communication_attachments ca
                 join public.communications c on c.id = ca.communication_id
                 where ca.asset_id = u.id
                   and c.sender_club_id = p_club_id
                   and c.deleted_at is null))))
  limit 1;

  if v_bad is not null then
    raise exception 'COMMUNICATION_ATTACHMENT_INVALID:%', v_bad;
  end if;

  delete from public.communication_attachments where communication_id = p_communication_id;

  insert into public.communication_attachments
    (communication_id, asset_id, storage_path, file_name, mime_type, size_bytes, sort_order)
  select p_communication_id, u.id, u.storage_path, u.file_name, u.mime_type, u.size_bytes, e.ord::int
  from unnest(v_assets) with ordinality as e(id, ord)
  join public.communication_upload_assets u on u.id = e.id;
end;
$$;

revoke all on function public.communication_write_attachments(uuid, uuid, uuid, uuid[]) from public, anon, authenticated;

/**
 * Sintesi dell'audience di una bozza o programmata (§10), dalla sola
 * definizione: nessun resolver per riga. Una SENT usa la propria
 * `audience_label` storica.
 */
create or replace function public.communication_definition_label(p_communication_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_mode   text;
  v_club   uuid;
  v_teams  integer;
  v_people integer;
  v_name   text;
begin
  select c.audience_mode, c.sender_club_id into v_mode, v_club
  from public.communications c where c.id = p_communication_id;

  if v_mode is null then
    return null;
  end if;

  if v_mode = 'society' then
    return 'Tutta la Società';
  end if;

  select count(*)::int into v_teams
  from public.communication_audience_teams t where t.communication_id = p_communication_id;
  select count(*)::int into v_people
  from public.communication_audience_people p where p.communication_id = p_communication_id;

  if v_teams = 1 then
    select ct.name into v_name
    from public.communication_audience_teams t
    join public.club_teams ct on ct.id = t.team_id and ct.club_id = v_club
    where t.communication_id = p_communication_id;
  end if;

  return nullif(concat_ws(' + ',
    case when v_teams = 0 then null
         when v_teams = 1 then coalesce(v_name, '1 squadra')
         else v_teams::text || ' squadre' end,
    case when v_people = 0 then null
         when v_people = 1 then '1 persona'
         else v_people::text || ' persone' end), '');
end;
$$;

revoke all on function public.communication_definition_label(uuid) from public, anon, authenticated;

/**
 * Proiezione dell'editor (§11, §19): tutto ciò che serve a riaprire il wizard
 * della 37. Nomi delle squadre solo se della stessa Società; persone con nome
 * e avatar (sono già state scelte da un gestore della Società). Interna: la
 * chiamano RPC che hanno già autorizzato l'actor.
 */
create or replace function public.communication_editor_projection(p_communication_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'communication_id', c.id,
    'club_id',          c.sender_club_id,
    'status',           c.status,
    'version',          c.version,
    'title',            c.title,
    'body',             c.body,
    'shareable',        c.shareable,
    'audience', jsonb_build_object(
      'mode',       c.audience_mode,
      'team_ids',   coalesce((select jsonb_agg(t.team_id order by t.team_id)
                              from public.communication_audience_teams t
                              where t.communication_id = c.id), '[]'::jsonb),
      'person_ids', coalesce((select jsonb_agg(p.profile_id order by p.profile_id)
                              from public.communication_audience_people p
                              where p.communication_id = c.id), '[]'::jsonb),
      'teams', coalesce((
        select jsonb_agg(jsonb_build_object('team_id', t.team_id, 'team_name', ct.name)
                         order by ct.sort_order, ct.name, t.team_id)
        from public.communication_audience_teams t
        join public.club_teams ct on ct.id = t.team_id and ct.club_id = c.sender_club_id
        where t.communication_id = c.id), '[]'::jsonb),
      'persons', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'profile_id', pr.id,
                 'full_name',  pr.full_name,
                 'avatar_url', pr.avatar_url)
               order by public.footme_normalize_lookup(coalesce(pr.full_name, '')), pr.id)
        from public.communication_audience_people p
        join public.profiles pr on pr.id = p.profile_id
        where p.communication_id = c.id), '[]'::jsonb)),
    'attachments', coalesce((
      select jsonb_agg(jsonb_build_object(
               'asset_id',     a.asset_id,
               'file_name',    a.file_name,
               'mime_type',    a.mime_type,
               'size_bytes',   a.size_bytes,
               'storage_path', a.storage_path,
               'is_available', a.asset_id is not null and exists (
                 select 1 from storage.objects o
                 where o.bucket_id = 'communication-attachments'
                   and o.name = a.storage_path))
             order by a.sort_order, a.id)
      from public.communication_attachments a
      where a.communication_id = c.id), '[]'::jsonb),
    'scheduled_at',       c.scheduled_at,
    'scheduled_timezone', c.scheduled_timezone,
    'failure', case when c.failure_code is null then null
                    else jsonb_build_object('code', c.failure_code, 'failed_at', c.failure_at) end,
    'updated_at',         c.updated_at)
  from public.communications c
  where c.id = p_communication_id;
$$;

revoke all on function public.communication_editor_projection(uuid) from public, anon, authenticated;

/** Chiave d'operazione: stessa regola della 37. */
create or replace function public.communication_check_operation_key(p_key text)
returns void
language plpgsql
immutable
set search_path = public
as $$
begin
  if p_key is null or length(btrim(p_key)) < 16 or length(p_key) > 200 then
    raise exception 'COMMUNICATION_AUDIENCE_INVALID:operation_key';
  end if;
end;
$$;

revoke all on function public.communication_check_operation_key(text) from public, anon, authenticated;

/**
 * Blocca la riga presend di una Società per un comando di lifecycle e
 * traduce lo stato in un errore del contratto. Inesistente o di un'altra
 * Società: UNAVAILABLE (non distinguibili). SENT o eliminata: INVALID_STATE.
 */
create or replace function public.communication_lock_presend(
  p_club_id          uuid,
  p_communication_id uuid
)
returns public.communications
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_row public.communications;
begin
  select * into v_row
  from public.communications c
  where c.id = p_communication_id
    and c.sender_club_id = p_club_id
  for update;

  if v_row.id is null then
    raise exception 'COMMUNICATION_UNAVAILABLE' using errcode = 'P0002';
  end if;

  if v_row.deleted_at is not null then
    raise exception 'COMMUNICATION_INVALID_STATE:deleted' using errcode = '55000';
  end if;

  if v_row.status = 'sent' then
    raise exception 'COMMUNICATION_INVALID_STATE:sent' using errcode = '55000';
  end if;

  return v_row;
end;
$$;

revoke all on function public.communication_lock_presend(uuid, uuid) from public, anon, authenticated;

/** Il solo gestore delle bozze della Società passa (decisione di Luigi). */
create or replace function public.communication_require_drafts(p_club_id uuid)
returns uuid
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  if p_club_id is null or not public.communication_actor_can_draft(auth.uid(), p_club_id) then
    raise exception 'COMMUNICATIONS_FORBIDDEN' using errcode = '42501';
  end if;

  return auth.uid();
end;
$$;

revoke all on function public.communication_require_drafts(uuid) from public, anon, authenticated;


-- ============================================================
-- SEZIONE 6 — Bozza persistente: salva, apri, elimina (§11-§13, §19)
-- ============================================================

/**
 * saveCommunicationDraft (§11, §12, §13, §19).
 *
 * Creazione (p_communication_id null): una chiave per sessione di composer.
 * La stessa chiave restituisce la stessa bozza senza riscriverla: un retry
 * dopo una risposta persa ritrova l'id e la versione, e il client prosegue
 * con un aggiornamento normale (§11, QA).
 *
 * Aggiornamento: CAS su p_expected_version. Un retry con la stessa chiave e
 * lo stesso payload dopo una risposta persa restituisce la proiezione
 * corrente invece di un conflitto. Vale anche per una SCHEDULED: contenuto
 * nuovo, stessa data, stessa generazione (§19). Titolo e corpo possono essere
 * vuoti; i limiti di lunghezza valgono sempre (§11).
 */
create or replace function public.save_communication_draft(
  p_club_id          uuid,
  p_communication_id uuid,
  p_expected_version integer,
  p_operation_key    text,
  p_title            text,
  p_body             text,
  p_attachment_ids   uuid[],
  p_shareable        boolean,
  p_audience         jsonb
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_uid     uuid := public.communication_require_drafts(p_club_id);
  v_limits  jsonb := public.communication_limits();
  v_title   text := public.communication_clean_text(p_title, true);
  v_body    text := public.communication_clean_text(p_body, false);
  v_aud     record;
  v_hash    text;
  v_receipt public.communication_draft_operations;
  v_row     public.communications;
  v_now     timestamptz := timezone('utc', now());
  v_id      uuid;
begin
  perform public.communication_check_operation_key(p_operation_key);

  if char_length(v_title) > (v_limits ->> 'titleMax')::int then
    raise exception 'COMMUNICATION_INVALID:title_too_long';
  end if;

  if char_length(v_body) > (v_limits ->> 'bodyMax')::int then
    raise exception 'COMMUNICATION_INVALID:body_too_long';
  end if;

  select * into v_aud from public.communication_parse_audience(p_club_id, p_audience);

  v_hash := md5(jsonb_build_object(
    'title',       v_title,
    'body',        v_body,
    'attachments', to_jsonb(coalesce(p_attachment_ids, array[]::uuid[])),
    'shareable',   coalesce(p_shareable, false),
    'mode',        v_aud.o_mode,
    'teams',       to_jsonb(v_aud.o_teams),
    'people',      to_jsonb(v_aud.o_people))::text);

  if p_communication_id is null then
    perform pg_advisory_xact_lock(hashtext('communication_draft:' || p_operation_key));

    select * into v_receipt
    from public.communication_draft_operations o
    where o.idempotency_key = p_operation_key;

    if found then
      if v_receipt.actor_id <> v_uid or v_receipt.club_id <> p_club_id or v_receipt.kind <> 'create' then
        raise exception 'OPERATION_CONTENT_CHANGED';
      end if;

      v_row := public.communication_lock_presend(p_club_id, v_receipt.communication_id);
      return public.communication_editor_projection(v_row.id);
    end if;

    insert into public.communications (
      sender_club_id, created_by_profile_id, last_edited_by_profile_id,
      category, title, body, audience_label, audience_kind, shareable,
      status, published_at, version, last_op_key, last_op_hash, created_at, updated_at)
    values (
      p_club_id, v_uid, v_uid,
      null, v_title, v_body, '', 'none', coalesce(p_shareable, false),
      'draft', null, 1, p_operation_key, v_hash, v_now, v_now)
    returning id into v_id;

    perform public.communication_write_definition(v_id, v_aud.o_mode, v_aud.o_teams, v_aud.o_people);
    perform public.communication_write_attachments(v_id, p_club_id, v_uid, p_attachment_ids);

    insert into public.communication_draft_operations
      (idempotency_key, actor_id, club_id, kind, communication_id)
    values (p_operation_key, v_uid, p_club_id, 'create', v_id);

    return public.communication_editor_projection(v_id);
  end if;

  v_row := public.communication_lock_presend(p_club_id, p_communication_id);

  if v_row.last_op_key = p_operation_key and v_row.last_op_hash = v_hash then
    return public.communication_editor_projection(v_row.id);
  end if;

  if p_expected_version is null or v_row.version <> p_expected_version then
    raise exception 'COMMUNICATION_VERSION_CONFLICT' using errcode = '40001';
  end if;

  update public.communications c
  set title                     = v_title,
      body                      = v_body,
      shareable                 = coalesce(p_shareable, false),
      version                   = c.version + 1,
      updated_at                = v_now,
      last_edited_by_profile_id = v_uid,
      last_op_key               = p_operation_key,
      last_op_hash              = v_hash
  where c.id = v_row.id;

  perform public.communication_write_definition(v_row.id, v_aud.o_mode, v_aud.o_teams, v_aud.o_people);
  perform public.communication_write_attachments(v_row.id, p_club_id, v_uid, p_attachment_ids);

  return public.communication_editor_projection(v_row.id);
end;
$$;

revoke all on function public.save_communication_draft(uuid, uuid, integer, text, text, text, uuid[], boolean, jsonb) from public, anon;
grant execute on function public.save_communication_draft(uuid, uuid, integer, text, text, text, uuid[], boolean, jsonb) to authenticated;

/** getCommunicationForEditor (§11, §19): riapre bozza o programmata. Non scrive. */
create or replace function public.fetch_communication_editor(
  p_club_id          uuid,
  p_communication_id uuid
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_status  text;
  v_deleted timestamptz;
begin
  perform public.communication_require_drafts(p_club_id);

  select c.status, c.deleted_at into v_status, v_deleted
  from public.communications c
  where c.id = p_communication_id and c.sender_club_id = p_club_id;

  if v_status is null then
    raise exception 'COMMUNICATION_UNAVAILABLE' using errcode = 'P0002';
  end if;

  if v_deleted is not null then
    raise exception 'COMMUNICATION_INVALID_STATE:deleted' using errcode = '55000';
  end if;

  if v_status = 'sent' then
    raise exception 'COMMUNICATION_INVALID_STATE:sent' using errcode = '55000';
  end if;

  return public.communication_editor_projection(p_communication_id);
end;
$$;

revoke all on function public.fetch_communication_editor(uuid, uuid) from public, anon;
grant execute on function public.fetch_communication_editor(uuid, uuid) to authenticated;

/**
 * deletePresendCommunication (§11, §18). Tombstone: la riga resta per l'audit
 * (deleted_by/deleted_at) ma esce da ogni lettura, e la generazione cresce,
 * quindi nessun passaggio del worker può più pubblicarla. Nessun file viene
 * cancellato: può servire ad altre Communication (§18). Ripetere la delete è
 * innocuo.
 */
create or replace function public.delete_communication(
  p_club_id          uuid,
  p_communication_id uuid,
  p_expected_version integer
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.communication_require_drafts(p_club_id);
  v_row public.communications;
begin
  select * into v_row
  from public.communications c
  where c.id = p_communication_id and c.sender_club_id = p_club_id
  for update;

  if v_row.id is null then
    raise exception 'COMMUNICATION_UNAVAILABLE' using errcode = 'P0002';
  end if;

  if v_row.deleted_at is not null then
    return jsonb_build_object('status', 'deleted');
  end if;

  if v_row.status = 'sent' then
    raise exception 'COMMUNICATION_INVALID_STATE:sent' using errcode = '55000';
  end if;

  if p_expected_version is null or v_row.version <> p_expected_version then
    raise exception 'COMMUNICATION_VERSION_CONFLICT' using errcode = '40001';
  end if;

  update public.communications c
  set deleted_at            = timezone('utc', now()),
      deleted_by_profile_id = v_uid,
      version               = c.version + 1,
      schedule_revision     = c.schedule_revision + 1,
      updated_at            = timezone('utc', now())
  where c.id = v_row.id;

  return jsonb_build_object('status', 'deleted');
end;
$$;

revoke all on function public.delete_communication(uuid, uuid, integer) from public, anon;
grant execute on function public.delete_communication(uuid, uuid, integer) to authenticated;


-- ============================================================
-- SEZIONE 7 — Programmazione: orario, programma, torna a bozza (§16-§19)
-- ============================================================

/**
 * Data e ora LOCALI nel fuso della Società → istante (§16, decisione di
 * Luigi sull'ora legale). Si cercano gli istanti la cui ora locale coincide
 * con quella scelta: nessuno = ora inesistente (salto in avanti), rifiutata;
 * due = ora ambigua (salto indietro), vale la prima occorrenza e lo si dice.
 * Poi lead time e orizzonte della policy centrale di HOM-06.2
 * (`footme_schedule_policy`, stessa soglia per composer, sheet, API e worker).
 */
create or replace function public.communication_schedule_instant(
  p_club_id    uuid,
  p_local_date text,
  p_local_time text,
  p_timezone   text,
  out o_at        timestamptz,
  out o_ambiguous boolean,
  out o_timezone  text
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_local timestamp;
  v_base  timestamptz;
  v_cands timestamptz[];
  v_pol   jsonb := public.footme_schedule_policy();
  v_now   timestamptz := clock_timestamp();
begin
  o_timezone := public.society_position_timezone(p_club_id);

  if p_timezone is null or p_timezone <> o_timezone
     or not exists (select 1 from pg_timezone_names z where z.name = p_timezone) then
    raise exception 'COMMUNICATION_SCHEDULE_INVALID:timezone' using errcode = '22023';
  end if;

  if coalesce(p_local_date, '') !~ '^\d{4}-\d{2}-\d{2}$'
     or coalesce(p_local_time, '') !~ '^\d{2}:\d{2}$' then
    raise exception 'COMMUNICATION_SCHEDULE_INVALID:format' using errcode = '22023';
  end if;

  begin
    v_local := (p_local_date || ' ' || p_local_time || ':00')::timestamp;
  exception when others then
    raise exception 'COMMUNICATION_SCHEDULE_INVALID:format' using errcode = '22023';
  end;

  if to_char(v_local, 'YYYY-MM-DD') <> p_local_date or to_char(v_local, 'HH24:MI') <> p_local_time then
    raise exception 'COMMUNICATION_SCHEDULE_INVALID:format' using errcode = '22023';
  end if;

  v_base := v_local at time zone p_timezone;

  select coalesce(array_agg(distinct x order by x), array[]::timestamptz[])
    into v_cands
  from unnest(array[v_base - interval '1 hour', v_base, v_base + interval '1 hour']) as x
  where (x at time zone p_timezone) = v_local;

  if cardinality(v_cands) = 0 then
    raise exception 'COMMUNICATION_SCHEDULE_INVALID:nonexistent' using errcode = '22023';
  end if;

  o_at := v_cands[1];
  o_ambiguous := cardinality(v_cands) > 1;

  if o_at <= v_now then
    raise exception 'COMMUNICATION_SCHEDULE_INVALID:in_past' using errcode = '22023';
  end if;

  if o_at < v_now + make_interval(mins => (v_pol ->> 'min_lead_minutes')::int) then
    raise exception 'COMMUNICATION_SCHEDULE_INVALID:too_soon' using errcode = '22023';
  end if;

  if o_at > v_now + make_interval(days => (v_pol ->> 'max_horizon_days')::int) then
    raise exception 'COMMUNICATION_SCHEDULE_INVALID:too_far' using errcode = '22023';
  end if;
end;
$$;

revoke all on function public.communication_schedule_instant(uuid, text, text, text) from public, anon, authenticated;

/**
 * Validazione di pubblicabilità di una riga (§17, §21): contenuto completo,
 * allegati ancora disponibili e della Società. Comune a programma e invio.
 */
create or replace function public.communication_assert_publishable(p_communication_id uuid)
returns void
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_row    public.communications;
  v_limits jsonb := public.communication_limits();
  v_bad    text;
begin
  select * into v_row from public.communications c where c.id = p_communication_id;

  if btrim(v_row.title) = '' then
    raise exception 'COMMUNICATION_INVALID:title_required';
  end if;

  if char_length(v_row.title) > (v_limits ->> 'titleMax')::int then
    raise exception 'COMMUNICATION_INVALID:title_too_long';
  end if;

  if btrim(v_row.body) = '' then
    raise exception 'COMMUNICATION_INVALID:body_required';
  end if;

  if char_length(v_row.body) > (v_limits ->> 'bodyMax')::int then
    raise exception 'COMMUNICATION_INVALID:body_too_long';
  end if;

  if (select count(*) from public.communication_attachments a
      where a.communication_id = p_communication_id) > (v_limits ->> 'attachmentMax')::int then
    raise exception 'COMMUNICATION_ATTACHMENT_INVALID:too_many';
  end if;

  select coalesce(a.asset_id::text, a.id::text) into v_bad
  from public.communication_attachments a
  where a.communication_id = p_communication_id
    and (a.asset_id is null
         or not exists (
           select 1 from public.communication_upload_assets u
           where u.id = a.asset_id and u.club_id = v_row.sender_club_id)
         or not exists (
           select 1 from storage.objects o
           where o.bucket_id = 'communication-attachments' and o.name = a.storage_path))
  order by a.sort_order, a.id
  limit 1;

  if v_bad is not null then
    raise exception 'COMMUNICATION_ATTACHMENT_INVALID:%', v_bad;
  end if;
end;
$$;

revoke all on function public.communication_assert_publishable(uuid) from public, anon, authenticated;

/**
 * scheduleCommunication / rescheduleCommunication (§16, §17, §18). Da DRAFT
 * programma, da SCHEDULED riprogramma: in entrambi i casi nuova generazione
 * (il vecchio passaggio del worker non vale più), scheduled_by = actor
 * corrente, failure azzerato. Nessun recipient, published_at, push o link
 * (§17). La validazione iniziale non sostituisce quella al send (§17).
 */
create or replace function public.schedule_communication(
  p_club_id          uuid,
  p_communication_id uuid,
  p_expected_version integer,
  p_local_date       text,
  p_local_time       text,
  p_timezone         text,
  p_operation_key    text
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_uid   uuid := public.communication_require_drafts(p_club_id);
  v_row   public.communications;
  v_when  record;
  v_def   record;
  r       record;
  v_hash  text;
begin
  perform public.communication_check_operation_key(p_operation_key);

  v_row := public.communication_lock_presend(p_club_id, p_communication_id);

  v_hash := md5(concat_ws('|', 'schedule', p_local_date, p_local_time, p_timezone));

  if v_row.last_op_key = p_operation_key then
    if v_row.last_op_hash <> v_hash or v_row.status <> 'scheduled' then
      raise exception 'OPERATION_CONTENT_CHANGED';
    end if;

    /* Replay dopo risposta persa: stessa proiezione, conteggio ricalcolato. */
    select * into v_def from public.communication_stored_definition(v_row.id);
    select * into r
    from public.communication_audience_resolve_as(v_uid, p_club_id, v_def.o_mode, v_def.o_teams, v_def.o_people);
    select * into v_when
    from (select (v_row.scheduled_at at time zone v_row.scheduled_timezone) as l) z
    cross join lateral (
      select count(*) > 1 as o_ambiguous
      from unnest(array[v_row.scheduled_at - interval '1 hour', v_row.scheduled_at + interval '1 hour']) as y
      where (y at time zone v_row.scheduled_timezone) = z.l) q;

    return public.communication_editor_projection(v_row.id)
      || jsonb_build_object('ambiguous', v_when.o_ambiguous, 'recipient_count', cardinality(r.o_recipients), 'replayed', true);
  end if;

  if p_expected_version is null or v_row.version <> p_expected_version then
    raise exception 'COMMUNICATION_VERSION_CONFLICT' using errcode = '40001';
  end if;

  select * into v_when
  from public.communication_schedule_instant(p_club_id, p_local_date, p_local_time, p_timezone);

  perform public.communication_assert_publishable(v_row.id);

  select * into v_def from public.communication_stored_definition(v_row.id);

  if v_def.o_mode is null then
    raise exception 'COMMUNICATION_AUDIENCE_EMPTY';
  end if;

  select * into r
  from public.communication_audience_resolve_as(v_uid, p_club_id, v_def.o_mode, v_def.o_teams, v_def.o_people);

  if cardinality(r.o_unavailable_team_ids) > 0 or cardinality(r.o_unavailable_person_ids) > 0 then
    raise exception 'COMMUNICATION_AUDIENCE_UNAVAILABLE';
  end if;

  if cardinality(r.o_recipients) = 0 then
    raise exception 'COMMUNICATION_AUDIENCE_EMPTY';
  end if;

  update public.communications c
  set status                  = 'scheduled',
      scheduled_at            = v_when.o_at,
      scheduled_timezone      = v_when.o_timezone,
      scheduled_by_profile_id = v_uid,
      schedule_revision       = c.schedule_revision + 1,
      schedule_attempts       = 0,
      failure_code            = null,
      failure_at              = null,
      failure_revision        = null,
      version                 = c.version + 1,
      updated_at              = timezone('utc', now()),
      last_edited_by_profile_id = v_uid,
      last_op_key             = p_operation_key,
      last_op_hash            = v_hash
  where c.id = v_row.id;

  return public.communication_editor_projection(v_row.id)
    || jsonb_build_object(
         'ambiguous',       v_when.o_ambiguous,
         'recipient_count', cardinality(r.o_recipients),
         'replayed',        false);
end;
$$;

revoke all on function public.schedule_communication(uuid, uuid, integer, text, text, text, text) from public, anon;
grant execute on function public.schedule_communication(uuid, uuid, integer, text, text, text, text) to authenticated;

/**
 * returnCommunicationToDraft (§18): SCHEDULED → DRAFT, contenuto conservato,
 * programmazione operativa rimossa e generazione invalidata. Già DRAFT:
 * nessuna scrittura (retry dopo risposta persa).
 */
create or replace function public.return_communication_to_draft(
  p_club_id          uuid,
  p_communication_id uuid,
  p_expected_version integer
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.communication_require_drafts(p_club_id);
  v_row public.communications;
begin
  v_row := public.communication_lock_presend(p_club_id, p_communication_id);

  if v_row.status = 'draft' then
    return public.communication_editor_projection(v_row.id);
  end if;

  if p_expected_version is null or v_row.version <> p_expected_version then
    raise exception 'COMMUNICATION_VERSION_CONFLICT' using errcode = '40001';
  end if;

  update public.communications c
  set status                  = 'draft',
      scheduled_at            = null,
      scheduled_timezone      = null,
      scheduled_by_profile_id = null,
      schedule_revision       = c.schedule_revision + 1,
      schedule_attempts       = 0,
      failure_code            = null,
      failure_at              = null,
      failure_revision        = null,
      version                 = c.version + 1,
      updated_at              = timezone('utc', now()),
      last_edited_by_profile_id = v_uid
  where c.id = v_row.id;

  return public.communication_editor_projection(v_row.id);
end;
$$;

revoke all on function public.return_communication_to_draft(uuid, uuid, integer) from public, anon;
grant execute on function public.return_communication_to_draft(uuid, uuid, integer) to authenticated;


-- ============================================================
-- SEZIONE 8 — Pipeline unica di pubblicazione (§20, §21)
-- ============================================================

/**
 * publishCommunication (§20, §21). UNA logica per invio immediato, Invia ora
 * e worker. Il chiamante tiene già il lock di riga (FOR UPDATE). Sequenza:
 *
 *   1. stato, generazione e istante (solo SCHEDULER: un passaggio vecchio o
 *      anticipato restituisce 'stale' senza scrivere);
 *   2. precondizioni bloccate fino al commit (come la 37: permessi
 *      dell'actor, relazioni, incarichi, squadre, Società) e autorità
 *      CORRENTE dell'actor; per il worker = chi ha programmato, che deve
 *      ancora poter gestire le bozze della Società (§9, QA-053);
 *   3. contenuto e allegati della versione SALVATA (§19: niente contenuto
 *      ibrido);
 *   4. resolver con la definizione passata dal chiamante;
 *   5. USER: token della conferma e nessun elemento non più valido, altrimenti
 *      'audience_changed' senza scritture. SCHEDULER: definizione dinamica,
 *      ma un elemento non più valido è un blocco (§20: non si allarga né si
 *      restringe l'intento in silenzio);
 *   6. zero destinatari = blocco;
 *   7. snapshot, SENT, published_at/by una volta sola, generazione chiusa;
 *   8. push in sotto-blocco: un errore va in dead-letter, l'invio resta.
 *
 * p_write_definition: il composer senza bozza scrive la definizione risolta
 * (comportamento della 37); una bozza ha già la propria intenzione.
 */
create or replace function public.communication_publish_core(
  p_communication_id  uuid,
  p_actor             uuid,
  p_trigger           text,
  p_token             text,
  p_expected_revision integer,
  p_mode              text,
  p_team_ids          uuid[],
  p_person_ids        uuid[],
  p_write_definition  boolean
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_row   public.communications;
  r       record;
  v_count integer;
  v_now   timestamptz := timezone('utc', now());
  v_state text;
begin
  if p_trigger not in ('user', 'scheduler') then
    raise exception 'COMMUNICATION_AUDIENCE_INVALID:trigger';
  end if;

  select * into v_row from public.communications c where c.id = p_communication_id for update;

  if v_row.id is null then
    raise exception 'COMMUNICATION_UNAVAILABLE' using errcode = 'P0002';
  end if;

  -- 1. Stato e generazione.
  if p_trigger = 'scheduler' then
    if v_row.deleted_at is not null
       or v_row.status <> 'scheduled'
       or v_row.schedule_revision is distinct from p_expected_revision
       or v_row.failure_code is not null
       or v_row.scheduled_at > clock_timestamp() then
      return jsonb_build_object('status', 'stale');
    end if;
  elsif v_row.deleted_at is not null then
    raise exception 'COMMUNICATION_INVALID_STATE:deleted' using errcode = '55000';
  elsif v_row.status = 'sent' then
    raise exception 'COMMUNICATION_INVALID_STATE:sent' using errcode = '55000';
  end if;

  -- 2. Precondizioni bloccate fino al commit (§19 della 37, QA-050).
  perform 1 from public.clubs c where c.id = v_row.sender_club_id for share;
  perform 1 from public.club_member_permissions perm
    where perm.club_id = v_row.sender_club_id and perm.profile_id = p_actor for share;
  perform 1 from public.club_admin_memberships am
    where am.club_id = v_row.sender_club_id and am.profile_id = p_actor for share;
  perform 1 from public.club_members m
    where m.club_id = v_row.sender_club_id and m.status = 'active' for share;
  perform 1 from public.club_member_assignments a
    where a.club_id = v_row.sender_club_id and a.status = 'active' for share;
  perform 1 from public.club_teams t where t.club_id = v_row.sender_club_id for share;

  if p_actor is null
     or not coalesce((select s.o_allowed from public.communication_actor_send_scope(p_actor, v_row.sender_club_id) s), false)
     or (p_trigger = 'scheduler' and not public.communication_actor_can_draft(p_actor, v_row.sender_club_id)) then
    raise exception 'COMMUNICATIONS_FORBIDDEN' using errcode = '42501';
  end if;

  -- 3. Contenuto e allegati della versione salvata.
  perform public.communication_assert_publishable(v_row.id);

  -- 4. Audience. Una bozza senza scelta non ha destinatari; il composer
  --    della 37 manda il proprio modo, che il resolver valida come allora.
  if p_mode is null and not p_write_definition then
    raise exception 'COMMUNICATION_AUDIENCE_EMPTY';
  end if;

  select * into r
  from public.communication_audience_resolve_as(
    p_actor, v_row.sender_club_id, p_mode, p_team_ids, p_person_ids);

  -- 5. Conferma (USER) o definizione dinamica (SCHEDULER).
  if p_trigger = 'user' then
    if r.o_token is distinct from p_token
       or cardinality(r.o_unavailable_team_ids) > 0
       or cardinality(r.o_unavailable_person_ids) > 0 then
      return jsonb_build_object(
        'status', 'audience_changed',
        'preview', public.communication_preview_json(
          r.o_team_ids, r.o_unavailable_team_ids, r.o_unavailable_person_ids,
          r.o_recipients, r.o_extra_count, r.o_label, r.o_token));
    end if;
  elsif cardinality(r.o_unavailable_team_ids) > 0 or cardinality(r.o_unavailable_person_ids) > 0 then
    raise exception 'COMMUNICATION_AUDIENCE_UNAVAILABLE';
  end if;

  -- 6. Almeno un destinatario.
  v_count := cardinality(r.o_recipients);

  if v_count = 0 then
    raise exception 'COMMUNICATION_AUDIENCE_EMPTY';
  end if;

  -- 7. Commit: snapshot e SENT.
  if p_write_definition then
    perform public.communication_write_definition(v_row.id, p_mode, r.o_team_ids, r.o_person_ids);
  end if;

  update public.communications c
  set status                  = 'sent',
      published_at            = v_now,
      published_by_profile_id = p_actor,
      audience_label          = coalesce(r.o_label, ''),
      audience_kind           = r.o_kind,
      audience_mode           = p_mode,
      audience_scope_team_ids = r.o_perimeter,
      schedule_revision       = c.schedule_revision + 1,
      failure_code            = null,
      failure_at              = null,
      failure_revision        = null,
      version                 = c.version + 1,
      updated_at              = v_now
  where c.id = v_row.id;

  insert into public.communication_recipients (communication_id, profile_id, read_at, available_at, created_at)
  select v_row.id, x, null, v_now, v_now
  from unnest(r.o_recipients) as x;

  -- 8. Push dopo l'acquisizione dell'invio, mai a chi lo ha autorizzato (§24).
  begin
    perform public.communication_push_enqueue(v_row.id, p_actor);
  exception when others then
    v_state := sqlstate;
    raise warning 'DAS-REV-39: push della comunicazione non accodata (%)', v_state;
    perform public.footme_effect_dead_letter(
      'communication_push', 'comm:' || v_row.id::text,
      jsonb_build_object('communication_id', v_row.id, 'actor', p_actor), v_state);
  end;

  return jsonb_build_object(
    'status',           'sent',
    'communication_id', v_row.id,
    'recipient_count',  v_count,
    'replayed',         false);
end;
$$;

revoke all on function public.communication_publish_core(uuid, uuid, text, text, integer, text, uuid[], uuid[], boolean) from public, anon, authenticated;

/**
 * Riemessa da 20261205090000. Contratto della 37 invariato (firma, esiti,
 * errori, ricevuta). La pubblicazione passa ora da communication_publish_core:
 * la riga nasce DRAFT nella stessa transazione e diventa SENT nel core; se il
 * core risponde AUDIENCE_CHANGED la riga viene tolta e nulla resta scritto.
 * Unica differenza di comportamento: un allegato già inviato in un'altra
 * Communication della stessa Società è un riferimento valido (decisione di
 * Luigi sulla Duplica); resta la regola «propri file» per chi non gestisce le
 * bozze della Società.
 */
create or replace function public.send_communication(
  p_club_id        uuid,
  p_title          text,
  p_body           text,
  p_attachment_ids uuid[],
  p_shareable      boolean,
  p_mode           text,
  p_team_ids       uuid[],
  p_person_ids     uuid[],
  p_audience_token text,
  p_operation_key  text,
  p_source         text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid         uuid := auth.uid();
  v_limits      jsonb := public.communication_limits();
  v_title       text := public.communication_clean_text(p_title, true);
  v_body        text := public.communication_clean_text(p_body, false);
  v_attachments uuid[];
  v_teams       uuid[];
  v_people      uuid[];
  v_fingerprint text;
  v_receipt     public.communication_send_operations;
  v_now         timestamptz := timezone('utc', now());
  v_id          uuid;
  v_result      jsonb;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  perform public.communication_check_operation_key(p_operation_key);

  if p_source is not null and p_source not in ('dashboard', 'messages') then
    raise exception 'COMMUNICATION_AUDIENCE_INVALID:source';
  end if;

  select coalesce(array_agg(x.id order by x.first_ord), array[]::uuid[])
  into v_attachments
  from (
    select e.id, min(e.ord) as first_ord
    from unnest(coalesce(p_attachment_ids, array[]::uuid[])) with ordinality as e(id, ord)
    where e.id is not null
    group by e.id
  ) x;

  select coalesce(array_agg(distinct x order by x), array[]::uuid[])
  into v_teams
  from unnest(coalesce(p_team_ids, array[]::uuid[])) as x where x is not null;

  select coalesce(array_agg(distinct x order by x), array[]::uuid[])
  into v_people
  from unnest(coalesce(p_person_ids, array[]::uuid[])) as x where x is not null;

  v_fingerprint := md5(jsonb_build_object(
    'club',        p_club_id,
    'title',       v_title,
    'body',        v_body,
    'attachments', to_jsonb(v_attachments),
    'shareable',   coalesce(p_shareable, false),
    'mode',        p_mode,
    'teams',       to_jsonb(v_teams),
    'people',      to_jsonb(v_people),
    'token',       p_audience_token
  )::text);

  -- 1. Una sola esecuzione per chiave; replay idempotente.
  perform pg_advisory_xact_lock(hashtext('communication_send:' || p_operation_key));

  select * into v_receipt
  from public.communication_send_operations o
  where o.idempotency_key = p_operation_key;

  if found then
    if v_receipt.actor_id <> v_uid
       or v_receipt.club_id is distinct from p_club_id
       or v_receipt.fingerprint <> v_fingerprint then
      raise exception 'OPERATION_CONTENT_CHANGED';
    end if;

    return jsonb_build_object(
      'status',           'sent',
      'communication_id', v_receipt.communication_id,
      'recipient_count',  (select count(*) from public.communication_recipients cr
                           where cr.communication_id = v_receipt.communication_id),
      'replayed',         true);
  end if;

  if p_club_id is null or not public.member_invite_allows(p_club_id, 'communications_send') then
    raise exception 'COMMUNICATIONS_FORBIDDEN' using errcode = '42501';
  end if;

  -- 2. Contenuto (§10): errori nell'ordine della 37, prima di scrivere.
  if v_title = '' then
    raise exception 'COMMUNICATION_INVALID:title_required';
  end if;
  if char_length(v_title) > (v_limits ->> 'titleMax')::int then
    raise exception 'COMMUNICATION_INVALID:title_too_long';
  end if;
  if v_body = '' then
    raise exception 'COMMUNICATION_INVALID:body_required';
  end if;
  if char_length(v_body) > (v_limits ->> 'bodyMax')::int then
    raise exception 'COMMUNICATION_INVALID:body_too_long';
  end if;

  -- 3. Riga transitoria DRAFT + allegati, poi la pipeline unica.
  insert into public.communications (
    sender_club_id, created_by_profile_id, last_edited_by_profile_id,
    category, title, body, audience_label, audience_kind, shareable,
    status, published_at, version, created_at, updated_at)
  values (
    p_club_id, v_uid, v_uid,
    null, v_title, v_body, '', 'none', coalesce(p_shareable, false),
    'draft', null, 1, v_now, v_now)
  returning id into v_id;

  perform 1 from public.communication_upload_assets u where u.id = any (v_attachments) for update;
  perform public.communication_write_attachments(v_id, p_club_id, v_uid, v_attachments);

  v_result := public.communication_publish_core(
    v_id, v_uid, 'user', p_audience_token, null, p_mode, v_teams, v_people, true);

  if v_result ->> 'status' <> 'sent' then
    delete from public.communications c where c.id = v_id;
    return v_result;
  end if;

  insert into public.communication_send_operations
    (idempotency_key, actor_id, club_id, fingerprint, communication_id, source)
  values
    (p_operation_key, v_uid, p_club_id, v_fingerprint, v_id, p_source);

  return v_result;
end;
$$;

revoke all on function public.send_communication(uuid, text, text, uuid[], boolean, text, uuid[], uuid[], text, text, text) from public, anon;
grant execute on function public.send_communication(uuid, text, text, uuid[], boolean, text, uuid[], uuid[], text, text, text) to authenticated;

/**
 * Preview della definizione SALVATA (§15, screen 11): conteggio attuale e
 * token per la conferma di Invia ora o di «Invia comunicazione» da bozza. Il
 * token è dell'actor e del set; la versione restituita lega la conferma a
 * questa revisione (send_communication_now la ricontrolla).
 */
create or replace function public.preview_communication_send(
  p_club_id          uuid,
  p_communication_id uuid
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid     uuid := public.communication_require_drafts(p_club_id);
  v_status  text;
  v_deleted timestamptz;
  v_version integer;
  v_def     record;
  r         record;
begin
  select c.status, c.deleted_at, c.version into v_status, v_deleted, v_version
  from public.communications c
  where c.id = p_communication_id and c.sender_club_id = p_club_id;

  if v_status is null then
    raise exception 'COMMUNICATION_UNAVAILABLE' using errcode = 'P0002';
  end if;
  if v_deleted is not null then
    raise exception 'COMMUNICATION_INVALID_STATE:deleted' using errcode = '55000';
  end if;
  if v_status = 'sent' then
    raise exception 'COMMUNICATION_INVALID_STATE:sent' using errcode = '55000';
  end if;

  select * into v_def from public.communication_stored_definition(p_communication_id);

  if v_def.o_mode is null then
    raise exception 'COMMUNICATION_AUDIENCE_EMPTY';
  end if;

  select * into r
  from public.communication_audience_resolve_as(v_uid, p_club_id, v_def.o_mode, v_def.o_teams, v_def.o_people);

  return public.communication_preview_json(
           r.o_team_ids, r.o_unavailable_team_ids, r.o_unavailable_person_ids,
           r.o_recipients, r.o_extra_count, r.o_label, r.o_token)
         || jsonb_build_object('version', v_version);
end;
$$;

revoke all on function public.preview_communication_send(uuid, uuid) from public, anon;
grant execute on function public.preview_communication_send(uuid, uuid) to authenticated;

/**
 * sendCommunicationNow (§15, §21): «Invia comunicazione» da bozza persistente e
 * «Invia ora» da programmata. Stessa pipeline del worker e della 37, stessa
 * ricevuta (`communication_send_operations`): una risposta persa si recupera
 * con fetch_communication_send_result. Doppio tap = replay. Invia ora contro
 * il worker: il lock di riga ne fa vincere uno; l'altro trova SENT.
 */
create or replace function public.send_communication_now(
  p_club_id          uuid,
  p_communication_id uuid,
  p_expected_version integer,
  p_audience_token   text,
  p_operation_key    text,
  p_source           text default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_uid         uuid := public.communication_require_drafts(p_club_id);
  v_fingerprint text;
  v_receipt     public.communication_send_operations;
  v_row         public.communications;
  v_def         record;
  v_result      jsonb;
begin
  perform public.communication_check_operation_key(p_operation_key);

  if p_source is not null and p_source not in ('dashboard', 'messages') then
    raise exception 'COMMUNICATION_AUDIENCE_INVALID:source';
  end if;

  v_fingerprint := md5(concat_ws('|', 'send_now', p_club_id, p_communication_id,
                                 p_expected_version, p_audience_token));

  perform pg_advisory_xact_lock(hashtext('communication_send:' || p_operation_key));

  select * into v_receipt
  from public.communication_send_operations o
  where o.idempotency_key = p_operation_key;

  if found then
    if v_receipt.actor_id <> v_uid
       or v_receipt.club_id is distinct from p_club_id
       or v_receipt.fingerprint <> v_fingerprint then
      raise exception 'OPERATION_CONTENT_CHANGED';
    end if;

    return jsonb_build_object(
      'status',           'sent',
      'communication_id', v_receipt.communication_id,
      'recipient_count',  (select count(*) from public.communication_recipients cr
                           where cr.communication_id = v_receipt.communication_id),
      'replayed',         true);
  end if;

  v_row := public.communication_lock_presend(p_club_id, p_communication_id);

  if p_expected_version is null or v_row.version <> p_expected_version then
    raise exception 'COMMUNICATION_VERSION_CONFLICT' using errcode = '40001';
  end if;

  select * into v_def from public.communication_stored_definition(v_row.id);

  v_result := public.communication_publish_core(
    v_row.id, v_uid, 'user', p_audience_token, null,
    v_def.o_mode, v_def.o_teams, v_def.o_people, false);

  if v_result ->> 'status' = 'sent' then
    insert into public.communication_send_operations
      (idempotency_key, actor_id, club_id, fingerprint, communication_id, source)
    values
      (p_operation_key, v_uid, p_club_id, v_fingerprint, v_row.id, p_source);
  elsif v_result ->> 'status' = 'audience_changed' then
    v_result := jsonb_set(v_result, '{preview,version}', to_jsonb(v_row.version));
  end if;

  return v_result;
end;
$$;

revoke all on function public.send_communication_now(uuid, uuid, integer, text, text, text) from public, anon;
grant execute on function public.send_communication_now(uuid, uuid, integer, text, text, text) to authenticated;


-- ============================================================
-- SEZIONE 9 — Duplica (§25)
-- ============================================================

/**
 * duplicateCommunication (§25, screen 13). Da una SENT che l'actor amministra,
 * una nuova DRAFT con nuovo id: titolo (senza «Copia di»), corpo, shareable,
 * allegati come riferimenti, definizione dell'audience. Nessun recipient,
 * lettura, data, stato, generazione o link pubblico (QA-079). Lo storico MES-01
 * senza definizione (`unknown`) nasce senza audience: da scegliere (§25).
 * Un allegato senza asset (storico) non viene trascinato.
 */
create or replace function public.duplicate_communication(
  p_club_id       uuid,
  p_source_id     uuid,
  p_operation_key text
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_uid     uuid := public.communication_require_drafts(p_club_id);
  v_src     public.communications;
  v_receipt public.communication_draft_operations;
  v_mode    text;
  v_id      uuid;
  v_now     timestamptz := timezone('utc', now());
begin
  perform public.communication_check_operation_key(p_operation_key);

  perform pg_advisory_xact_lock(hashtext('communication_draft:' || p_operation_key));

  select * into v_receipt
  from public.communication_draft_operations o
  where o.idempotency_key = p_operation_key;

  if found then
    if v_receipt.actor_id <> v_uid or v_receipt.club_id <> p_club_id or v_receipt.kind <> 'duplicate'
       or v_receipt.source_id is distinct from p_source_id then
      raise exception 'OPERATION_CONTENT_CHANGED';
    end if;
    return public.communication_editor_projection(v_receipt.communication_id);
  end if;

  select * into v_src
  from public.communications c
  where c.id = p_source_id and c.sender_club_id = p_club_id;

  if v_src.id is null
     or v_src.status <> 'sent'
     or not public.communication_is_delivered(v_src.id)
     or not public.communication_admin_covers(v_src.id, 'communications_view') then
    raise exception 'COMMUNICATION_UNAVAILABLE' using errcode = 'P0002';
  end if;

  v_mode := case v_src.audience_kind
              when 'society' then 'society'
              when 'teams'   then 'selected'
              when 'custom'  then 'selected'
            end;

  insert into public.communications (
    sender_club_id, created_by_profile_id, last_edited_by_profile_id,
    category, title, body, audience_label, audience_kind, shareable,
    status, published_at, version, duplicate_source_id, created_at, updated_at)
  values (
    p_club_id, v_uid, v_uid,
    null, v_src.title, v_src.body, '', 'none', v_src.shareable,
    'draft', null, 1, v_src.id, v_now, v_now)
  returning id into v_id;

  perform public.communication_write_definition(
    v_id, v_mode,
    case when v_mode = 'selected' then
      coalesce((select array_agg(t.team_id order by t.team_id)
                from public.communication_audience_teams t
                where t.communication_id = v_src.id), array[]::uuid[]) end,
    case when v_mode = 'selected' then
      coalesce((select array_agg(p.profile_id order by p.profile_id)
                from public.communication_audience_people p
                where p.communication_id = v_src.id), array[]::uuid[]) end);

  insert into public.communication_attachments
    (communication_id, asset_id, storage_path, file_name, mime_type, size_bytes, sort_order)
  select v_id, a.asset_id, a.storage_path, a.file_name, a.mime_type, a.size_bytes, a.sort_order
  from public.communication_attachments a
  join public.communication_upload_assets u on u.id = a.asset_id and u.club_id = p_club_id
  where a.communication_id = v_src.id;

  insert into public.communication_draft_operations
    (idempotency_key, actor_id, club_id, kind, communication_id, source_id)
  values (p_operation_key, v_uid, p_club_id, 'duplicate', v_id, p_source_id);

  return public.communication_editor_projection(v_id);
end;
$$;

revoke all on function public.duplicate_communication(uuid, uuid, text) from public, anon;
grant execute on function public.duplicate_communication(uuid, uuid, text) to authenticated;


-- ============================================================
-- SEZIONE 10 — Worker dell'invio programmato e failure (§20, §22)
-- ============================================================

/** Motivo di prodotto di un blocco di dominio; null = errore tecnico. */
create or replace function public.communication_failure_code(p_message text)
returns text
language sql
immutable
set search_path = public
as $$
  select case
    when p_message like 'COMMUNICATIONS_FORBIDDEN%'             then 'forbidden'
    when p_message like 'COMMUNICATION_AUDIENCE_EMPTY%'         then 'audience_empty'
    when p_message like 'COMMUNICATION_AUDIENCE_UNAVAILABLE%'   then 'audience_unavailable'
    when p_message like 'COMMUNICATION_AUDIENCE_INVALID%'       then 'audience_unavailable'
    when p_message like 'COMMUNICATION_ATTACHMENT_INVALID%'     then 'attachment_invalid'
    when p_message like 'COMMUNICATION_INVALID:%'               then 'content_invalid'
  end;
$$;

revoke all on function public.communication_failure_code(text) from public, anon, authenticated;

/**
 * Destinatari dell'alert (§23): chi ADESSO può gestire le bozze della Società
 * (owner + `communications_send` su tutta la Società, accesso attivo). Mai il
 * solo creatore, mai i destinatari, mai un ex amministratore.
 */
create or replace function public.communication_alert_accounts(p_club_id uuid)
returns setof uuid
language sql
stable
security definer
set search_path = public
as $$
  select c.owner_profile_id
  from public.clubs c
  where c.id = p_club_id and c.owner_profile_id is not null
  union
  select perm.profile_id
  from public.club_member_permissions perm
  where perm.club_id = p_club_id
    and perm.permission_key = 'communications_send'
    and perm.team_id is null
    and public.club_access_is_active(p_club_id, perm.profile_id);
$$;

revoke all on function public.communication_alert_accounts(uuid) from public, anon, authenticated;

/**
 * Alert di failure (§23) via il motore HOM-14 (footme_notify_event):
 * idempotenza per source key, push secondo le preferenze esistenti. La chiave
 * è l'episodio = (communication, generazione): i retry tecnici della stessa
 * generazione non producono un secondo item; una nuova programmazione fallita
 * di nuovo sì. L'alert non scritto va in dead-letter e il replay lo rigioca.
 */
create or replace function public.communication_notify_schedule_failed(
  p_communication_id uuid,
  p_revision         integer default null
)
returns integer
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_club  uuid;
  v_rev   integer;
  v_acct  uuid;
  v_count integer := 0;
begin
  select c.sender_club_id, coalesce(p_revision, c.schedule_revision) into v_club, v_rev
  from public.communications c where c.id = p_communication_id;

  /* Un replay tardivo non segnala un episodio ormai superato. */
  if v_club is null
     or not exists (select 1 from public.communications c
                    where c.id = p_communication_id and c.status = 'scheduled'
                      and c.deleted_at is null and c.failure_revision = v_rev) then
    return 0;
  end if;

  for v_acct in select a from public.communication_alert_accounts(v_club) as a loop
    v_count := v_count + public.footme_notify_event(
      'communication_schedule_failed',
      'COMM_SCHEDULE_FAILED:' || p_communication_id::text || ':' || v_rev::text,
      null, null, null,
      'society', v_club,
      'communication', p_communication_id,
      jsonb_build_object('club_id', v_club),
      null, null,
      jsonb_build_object('communication_id', p_communication_id, 'club_id', v_club),
      v_acct);
  end loop;

  return v_count;
end;
$$;

revoke all on function public.communication_notify_schedule_failed(uuid, integer) from public, anon, authenticated;

/**
 * runScheduledCommunicationSweep (§20, §22). Candidati SCHEDULED scaduti e
 * senza failure, bloccati con skip locked (un secondo worker salta ciò che il
 * primo tiene). Ogni riga in un sotto-blocco: un errore ne annulla solo le
 * scritture. Blocco di dominio → failure subito (+ alert). Errore tecnico →
 * nuovo tentativo al passaggio successivo, al massimo 3 per generazione, poi
 * `internal_error`. Un passaggio vecchio (generazione cambiata, riga eliminata
 * o già inviata) non scrive nulla.
 */
create or replace function public.run_scheduled_communication_sweep(p_limit integer default 50)
returns integer
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_limit  integer := least(greatest(coalesce(p_limit, 50), 1), 500);
  v_max    integer := greatest(public.footme_policy_int('communication_schedule.max_attempts', 3), 1);
  v_done   integer := 0;
  x        record;
  v_def    record;
  v_result jsonb;
  v_msg    text;
  v_code   text;
  v_tries  integer;
begin
  for x in
    select c.id, c.schedule_revision, c.scheduled_by_profile_id
    from public.communications c
    where c.status = 'scheduled'
      and c.deleted_at is null
      and c.failure_code is null
      and c.scheduled_at <= clock_timestamp()
    order by c.scheduled_at, c.id
    limit v_limit
    for update skip locked
  loop
    begin
      select * into v_def from public.communication_stored_definition(x.id);

      v_result := public.communication_publish_core(
        x.id, x.scheduled_by_profile_id, 'scheduler', null, x.schedule_revision,
        v_def.o_mode, v_def.o_teams, v_def.o_people, false);

      if v_result ->> 'status' = 'sent' then
        v_done := v_done + 1;
      end if;
    exception when others then
      v_msg := sqlerrm;
      v_code := public.communication_failure_code(v_msg);

      if v_code is null then
        update public.communications c
        set schedule_attempts = c.schedule_attempts + 1
        where c.id = x.id
        returning c.schedule_attempts into v_tries;

        if v_tries >= v_max then
          v_code := 'internal_error';
        else
          raise warning 'DAS-REV-39: invio programmato rimandato (%)', sqlstate;
        end if;
      end if;

      if v_code is not null then
        update public.communications c
        set failure_code     = v_code,
            failure_at       = timezone('utc', now()),
            failure_revision = c.schedule_revision
        where c.id = x.id
          and c.status = 'scheduled'
          and c.schedule_revision = x.schedule_revision;

        if found then
          begin
            perform public.communication_notify_schedule_failed(x.id);
          exception when others then
            raise warning 'DAS-REV-39: alert di failure non scritto (%)', sqlstate;
            perform public.footme_effect_dead_letter(
              'communication_alert', 'alert:' || x.id::text || ':' || x.schedule_revision::text,
              jsonb_build_object('communication_id', x.id, 'revision', x.schedule_revision), sqlstate);
          end;
        end if;
      end if;
    end;
  end loop;

  return v_done;
end;
$$;

revoke all on function public.run_scheduled_communication_sweep(integer) from public, anon, authenticated;

comment on function public.run_scheduled_communication_sweep(integer) is
  'DAS-REV-39 §20: pubblica le Communication programmate scadute con la pipeline unica, '
  'rivalidando l''autorità corrente di chi le ha programmate. Idempotente; nessun execute ai client.';

insert into public.app_policy_settings (key, value, description)
values ('communication_schedule.max_attempts', to_jsonb(3),
  'DAS-REV-39 §20 — tentativi tecnici per generazione prima del failure internal_error.')
on conflict (key) do nothing;

do $do$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
   begin
    create extension if not exists pg_cron;

    if exists (select 1 from cron.job where jobname = 'communication-scheduled-send') then
      perform cron.unschedule('communication-scheduled-send');
    end if;

    perform cron.schedule(
      'communication-scheduled-send',
      '* * * * *',
      'select public.run_scheduled_communication_sweep(50)');
   exception when others then
    raise warning 'DAS-REV-39: pg_cron non attivabile (%); invio programmato non schedulato.', sqlerrm;
   end;
  else
    raise notice 'DAS-REV-39: pg_cron non disponibile; invio programmato non schedulato in questo ambiente. Abilitare pg_cron prima del rilascio.';
  end if;
end;
$do$;


-- ============================================================
-- SEZIONE 11 — Alert nel Centro Notifiche (§23)
-- ============================================================

alter table public.notifications
  drop constraint if exists notifications_target_type_check;

alter table public.notifications
  add constraint notifications_target_type_check check (
    target_type is null
    or target_type in ('profile', 'content', 'comment', 'scheduled_content', 'conversation', 'communication'));

/**
 * Riemessa da 20261129090000 (unica definizione). In più: l'alert di failure
 * di una Communication è visibile, e consegnabile in push, solo a chi ADESSO
 * può gestire le bozze di quella Società (§23). Una riga storica non resta
 * visibile a un ex amministratore.
 */
create or replace function public.footme_notification_account_allowed(
  p_account uuid,
  p_type    text,
  p_rec_type text,
  p_rec_id   uuid
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select case
    when p_type = 'communication_schedule_failed' then
      p_rec_type = 'society'
      and p_rec_id is not null
      and public.communication_actor_can_draft(p_account, p_rec_id)
    else
      p_type in ('scheduled_content_published', 'scheduled_content_failed')
      or p_rec_type is distinct from 'society'
      or p_rec_id is null
      or exists (
        select 1 from public.footme_notification_recipients('society', p_rec_id) r
        where r = p_account)
  end;
$$;

revoke all on function public.footme_notification_account_allowed(uuid, text, text, uuid) from public;
revoke execute on function public.footme_notification_account_allowed(uuid, text, text, uuid) from anon, authenticated;


-- ============================================================
-- SEZIONE 12 — Push ai destinatari (§24)
-- ============================================================

alter table public.notification_push_deliveries
  add column if not exists communication_id uuid references public.communications(id) on delete cascade;

alter table public.notification_push_deliveries
  drop constraint if exists notification_push_deliveries_kind_check,
  drop constraint if exists notification_push_deliveries_shape_check;

alter table public.notification_push_deliveries
  add constraint notification_push_deliveries_kind_check
    check (kind in ('notification', 'chat_message', 'group_lifecycle', 'communication')),
  add constraint notification_push_deliveries_shape_check check (
    (kind = 'notification'
       and notification_id is not null and message_id is null and communication_id is null)
    or (kind in ('chat_message', 'group_lifecycle')
       and notification_id is null and message_id is not null
       and conversation_id is not null and event_key is not null and communication_id is null)
    or (kind = 'communication'
       and notification_id is null and message_id is null and conversation_id is null
       and communication_id is not null and event_key is not null));

create index if not exists notification_push_deliveries_communication_idx
  on public.notification_push_deliveries (communication_id)
  where communication_id is not null;

alter table public.messaging_effect_dead_letters
  drop constraint if exists messaging_effect_dead_letters_effect_check;
alter table public.messaging_effect_dead_letters
  add constraint messaging_effect_dead_letters_effect_check
  check (effect in ('group_notification', 'chat_push', 'communication_push', 'communication_alert'));

/**
 * Una delivery per destinatario dello snapshot (§24), idempotente
 * (recipient + event_key `comm:<id>`). Mai all'actor che ha autorizzato
 * l'invio: niente self-push, anche se rientra nell'audience e resta non letta.
 * Preferenza «Messaggi» spenta → `suppressed` subito (decisione storica, come
 * la chat della 34). Nessuna riga per chi non ha dispositivi. Nessuna
 * notifica in campanella.
 */
create or replace function public.communication_push_enqueue(
  p_communication_id uuid,
  p_actor            uuid
)
returns integer
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_rows integer;
begin
  if not public.communication_is_delivered(p_communication_id) then
    return 0;
  end if;

  insert into public.notification_push_deliveries
    (kind, notification_id, recipient_profile_id, revision, priority, category,
     status, reason, processed_at, communication_id, event_key, created_at)
  select 'communication', null, r.profile_id, 0, 'high', 'messages',
         case when s.reason is null then 'pending' else 'suppressed' end,
         s.reason,
         case when s.reason is null then null else clock_timestamp() end,
         p_communication_id, 'comm:' || p_communication_id::text,
         least(clock_timestamp(), r.available_at)
  from public.communication_recipients r
  cross join lateral (
    select case
             when not public.footme_notification_push_enabled(r.profile_id, 'messages') then 'preference_off'
           end as reason) s
  where r.communication_id = p_communication_id
    and r.profile_id is distinct from p_actor
    and exists (
      select 1 from public.notification_push_devices d
      where d.profile_id = r.profile_id and d.enabled)
  on conflict do nothing;

  get diagnostics v_rows = row_count;
  return v_rows;
end;
$$;

revoke all on function public.communication_push_enqueue(uuid, uuid) from public, anon, authenticated;

/**
 * Copy della push (§24): titolo = Società; corpo = titolo della Communication,
 * oppure «Nuova comunicazione» se «Mostra anteprima» è spenta ADESSO. Mai
 * corpo, allegati o nomi dei destinatari.
 */
create or replace function public.communication_push_copy(
  p_communication_id uuid,
  p_recipient        uuid,
  out o_title text,
  out o_body  text
)
language sql
stable
security definer
set search_path = public
as $$
  select club.name,
         case when public.footme_notification_push_enabled(p_recipient, 'message_preview')
              then left(btrim(regexp_replace(c.title, '\s+', ' ', 'g')), 120)
              else 'Nuova comunicazione' end
  from public.communications c
  join public.clubs club on club.id = c.sender_club_id
  where c.id = p_communication_id;
$$;

revoke all on function public.communication_push_copy(uuid, uuid) from public, anon, authenticated;


-- ============================================================
-- SEZIONE 13 — Riemissioni HOM-14 / DAS-REV-34 (§23, §24)
-- ============================================================

/* Riemessa da 20261202100000. Unica differenza: il tipo
   `communication_schedule_failed` è solo server-side (§23). */
create or replace function public.notifications_client_guard()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if current_user not in ('anon', 'authenticated')
     or coalesce(current_setting('footme.notify_internal', true), '') = 'on' then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.type in ('content_liked', 'content_commented', 'comment_replied', 'identity_mentioned',
                    'simple_reposted', 'post_reposted_with_text', 'new_follower',
                    'scheduled_content_published', 'scheduled_content_failed',
                    'group_member_added', 'group_member_removed', 'group_admin_promoted', 'group_admin_demoted', 'group_deleted',
                    'communication_schedule_failed')
       or new.actor_identity_type is not null or new.actor_identity_id is not null
       or new.recipient_identity_type is not null or new.recipient_identity_id is not null
       or new.target_type is not null or new.target_id is not null
       or new.target_params is distinct from '{}'::jsonb
       or new.event_count is distinct from 1
       or new.priority is distinct from 'medium'
       or new.source_event_key is not null
       or new.aggregate_key is not null
       or new.preview_snapshot is not null
       or new.push_state is not null then
      raise exception 'notification_internal_only' using errcode = '42501';
    end if;
    return new;
  end if;

  if (to_jsonb(new) - 'is_read' - 'read_revision' - 'seen_revision')
     is distinct from (to_jsonb(old) - 'is_read' - 'read_revision' - 'seen_revision') then
    raise exception 'notification_update_forbidden' using errcode = '42501';
  end if;

  if (new.read_revision is distinct from old.read_revision
      and (new.read_revision is null or new.read_revision > old.revision
           or new.read_revision < coalesce(old.read_revision, 0)))
     or (new.seen_revision is distinct from old.seen_revision
         and (new.seen_revision is null or new.seen_revision > old.revision
              or new.seen_revision < old.seen_revision)) then
    raise exception 'notification_update_forbidden' using errcode = '42501';
  end if;

  return new;
end;
$$;

revoke all on function public.notifications_client_guard() from public;
revoke execute on function public.notifications_client_guard() from anon, authenticated;

/* Riemessa da 20261202100000: + copy dell'alert di failure (§23). */
create or replace function public.footme_notification_default_title(p_type text)
returns text
language sql
immutable
as $$
  select case p_type
    when 'content_liked'               then 'Nuovo Mi piace'
    when 'content_commented'           then 'Nuovo commento'
    when 'comment_replied'             then 'Nuova risposta'
    when 'identity_mentioned'          then 'Nuova menzione'
    when 'simple_reposted'             then 'Nuovo repost'
    when 'post_reposted_with_text'     then 'Nuovo repost con testo'
    when 'new_follower'                then 'Nuovo follower'
    when 'scheduled_content_published' then 'Il contenuto programmato è stato pubblicato'
    when 'scheduled_content_failed'    then 'Non è stato possibile pubblicare un contenuto programmato'
    /* DAS-REV-34: ripiego; il produttore scrive il titolo col nome del gruppo */
    when 'group_member_added'          then 'Sei stato aggiunto a un gruppo'
    when 'group_member_removed'        then 'Non fai più parte di un gruppo'
    when 'group_admin_promoted'        then 'Ora sei amministratore di un gruppo'
    when 'group_admin_demoted'         then 'Non sei più amministratore di un gruppo'
    when 'group_deleted'               then 'Un gruppo è stato eliminato'
    /* DAS-REV-39 §23 */
    when 'communication_schedule_failed' then 'Non è stato possibile inviare una comunicazione programmata.'
    else 'Notifica'
  end;
$$;

revoke all on function public.footme_notification_default_title(text) from public;
revoke execute on function public.footme_notification_default_title(text) from anon, authenticated;

/* Riemessa da 20261202100000: l'alert segue il controllo push esistente dei
   contenuti programmati (§23: «nessuna nuova policy di push amministrativo»). */
create or replace function public.footme_notification_push_category(p_type text)
returns text
language sql
immutable
as $$
  select case p_type
    when 'content_commented'            then 'comments_replies'
    when 'comment_replied'              then 'comments_replies'
    when 'identity_mentioned'           then 'mentions'
    when 'simple_reposted'              then 'reposts'
    when 'post_reposted_with_text'      then 'reposts'
    when 'new_follower'                 then 'new_followers'
    when 'content_liked'                then 'likes'
    when 'scheduled_content_published'  then 'scheduled_content'
    when 'scheduled_content_failed'     then 'scheduled_content'
    /* DAS-REV-39 §23: stesso controllo dei contenuti programmati, nessuna policy nuova */
    when 'communication_schedule_failed' then 'scheduled_content'
    /* DAS-REV-34 §18: controllo globale = «Messaggi» */
    when 'group_member_added'             then 'messages'
    when 'group_member_removed'           then 'messages'
    when 'group_admin_promoted'           then 'messages'
    when 'group_admin_demoted'            then 'messages'
    when 'group_deleted'                  then 'messages'
    else null
  end;
$$;

revoke all on function public.footme_notification_push_category(text) from public;
revoke execute on function public.footme_notification_push_category(text) from anon, authenticated;

/* Riemessa da 20261202100000: priorità dell'alert come il failure HOM-06.2. */
create or replace function public.footme_notification_priority(p_type text)
returns text
language sql
immutable
as $$
  select case p_type
    when 'identity_mentioned'          then 'high'
    when 'comment_replied'             then 'high'
    when 'scheduled_content_failed'    then 'high'
    when 'communication_schedule_failed' then 'high'
    /* DAS-REV-34: cambiano accesso o ruolo, contatore orario HIGH separato */
    when 'group_member_added'             then 'high'
    when 'group_member_removed'           then 'high'
    when 'group_admin_promoted'           then 'high'
    when 'group_admin_demoted'            then 'high'
    when 'group_deleted'                  then 'high'
    when 'content_liked'               then 'low'
    else 'medium'
  end;
$$;

revoke all on function public.footme_notification_priority(text) from public;
revoke execute on function public.footme_notification_priority(text) from anon, authenticated;

/* Riemessa da 20261202100000: l'alert ha il copy nel titolo, nessun corpo. */
create or replace function public.footme_notification_push_copy(
  p_notification_id uuid,
  out o_title text,
  out o_body  text
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_n    public.notifications%rowtype;
  v_who  text;
  v_verb text;
  v_rec  text;
begin
  select n.* into v_n from public.notifications n where n.id = p_notification_id;
  if v_n.id is null then
    return;
  end if;

  o_title := v_n.title;

  /* DAS-REV-34: i cinque tipi dei gruppi hanno il copy nel titolo della riga
     (nome del gruppo incluso) e nessun corpo. */
  if v_n.type in ('scheduled_content_published', 'scheduled_content_failed', 'communication_schedule_failed',
                  'group_member_added', 'group_member_removed', 'group_admin_promoted', 'group_admin_demoted', 'group_deleted') then
    o_body := null;
    return;
  end if;

  select case v_n.actor_identity_type
           when 'society' then (select c.name from public.clubs c where c.id = v_n.actor_identity_id)
           when 'media'   then (select coalesce(nullif(btrim(m.entity_name), ''), nullif(btrim(p.full_name), ''))
                                from public.profiles p left join public.media_profiles m on m.profile_id = p.id
                                where p.id = v_n.actor_identity_id)
           else (select nullif(btrim(p.full_name), '') from public.profiles p where p.id = v_n.actor_identity_id)
         end into v_who;
  v_who := coalesce(v_who, 'Un profilo');

  if v_n.event_count > 1 then
    v_who := v_who || ' e altre ' || (v_n.event_count - 1)::text
             || case when v_n.event_count - 1 = 1 then ' persona' else ' persone' end;
  end if;

  v_verb := case v_n.type
    when 'content_liked'           then 'ha messo Mi piace al tuo contenuto'
    when 'content_commented'       then 'ha commentato il tuo contenuto'
    when 'comment_replied'         then 'ha risposto al tuo commento'
    when 'identity_mentioned'      then 'ti ha menzionato'
    when 'simple_reposted'         then 'ha ripostato il tuo contenuto'
    when 'post_reposted_with_text' then 'ha ripostato il tuo contenuto aggiungendo un testo'
    when 'new_follower'            then 'ha iniziato a seguirti'
    else 'ha una nuova attività'
  end;
  if v_n.event_count > 1 and left(v_verb, 3) = 'ha ' then
    v_verb := 'hanno ' || substr(v_verb, 4);
  end if;

  v_rec := case when v_n.recipient_identity_type = 'society'
                then (select c.name from public.clubs c where c.id = v_n.recipient_identity_id) end;

  o_body := v_who || ' ' || v_verb || case when v_rec is not null then ' (' || v_rec || ')' else '' end;
end;
$$;

revoke all on function public.footme_notification_push_copy(uuid) from public;
revoke execute on function public.footme_notification_push_copy(uuid) from anon, authenticated;

/**
 * Riemessa da 20261202100000 (ultima definizione). Unica differenza: il ramo
 * 'communication' (§24) per la rivalidazione e il copy. Stesse colonne OUT:
 * create or replace basta (d_kind vale 'communication').
 */
create or replace function public.claim_push_deliveries(p_limit integer default 50)
returns table (
  d_id              bigint,
  d_notification_id uuid,
  d_recipient       uuid,
  d_priority        text,
  d_title           text,
  d_body            text,
  d_data            jsonb,
  d_tokens          jsonb,
  d_kind            text,
  d_thread_id       text,
  d_ttl_seconds     integer
)
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_limit      integer := least(greatest(coalesce(p_limit, 50), 1), 200);
  v_max        integer := greatest(public.footme_policy_int('notification.push.max_attempts', 3), 1);
  v_msg_ttl    integer := greatest(public.footme_policy_int('notification.push.message_ttl_minutes', 360), 1) * 60;
  v_struct_ttl integer := greatest(public.footme_policy_int('notification.push.structural_ttl_minutes', 1440), 1) * 60;
  r            record;
  v_n          public.notifications%rowtype;
  v_m          public.messages%rowtype;
  v_cp         public.conversation_participants%rowtype;
  v_sg         public.society_groups%rowtype;
  v_ctype      text;
  v_age        integer;
  v_reason     text;
  v_tokens     jsonb;
  v_copy       record;
  v_title      text;
  v_body       text;
  v_data       jsonb;
  v_thread     text;
  v_ttl        integer;
  v_comm       record;
begin
  /* Tetto tentativi: una delivery rimasta pending oltre il massimo (worker
     caduto dopo la claim) non riparte più. */
  with dead as (
    update public.notification_push_deliveries d
    set status = 'failed', reason = 'max_attempts', processed_at = clock_timestamp()
    where d.status = 'pending' and d.attempts >= v_max
      and (d.claimed_at is null or d.claimed_at < clock_timestamp() - interval '5 minutes')
    returning d.notification_id
  )
  update public.notifications n set push_state = 'failed'
  from dead where n.id = dead.notification_id;

  for r in
    select d.id, d.kind, d.notification_id, d.revision, d.recipient_profile_id, d.priority, d.category,
           d.conversation_id, d.message_id, d.period_id, d.created_at, d.communication_id
    from public.notification_push_deliveries d
    where d.status = 'pending'
      and d.attempts < v_max
      and (d.next_attempt_at is null or d.next_attempt_at <= clock_timestamp())
      and (d.claimed_at is null or d.claimed_at < clock_timestamp() - interval '5 minutes')
    order by case d.priority when 'high' then 0 when 'medium' then 1 else 2 end, d.id
    limit v_limit
    for update skip locked
  loop
    v_reason := null;

    if r.kind = 'notification' then
      select n.* into v_n from public.notifications n where n.id = r.notification_id;

      if v_n.id is null then
        v_reason := 'notification_gone';
      elsif not public.footme_notification_push_enabled(r.recipient_profile_id, r.category) then
        v_reason := 'preference_off';
      elsif not public.footme_notification_account_allowed(
              r.recipient_profile_id, v_n.type, v_n.recipient_identity_type, v_n.recipient_identity_id) then
        v_reason := 'not_recipient';
      elsif coalesce(v_n.read_revision, 0) >= v_n.revision then
        v_reason := 'already_opened';
      elsif r.revision < v_n.revision and exists (
              select 1 from public.notification_push_deliveries x
              where x.notification_id = r.notification_id and x.revision > r.revision) then
        v_reason := 'superseded';
      /* §18, QA-088: Added / Promoted / Demoted non si recapitano in ritardo
         come se fossero attuali. Vale il periodo (e il ruolo) della notifica:
         se il destinatario non è più in quel periodo, o ha un altro ruolo, la
         push è stale. La riga di campanella storica resta. Removed e Deleted
         non hanno controllo: comunicano proprio la fine dell'accesso. */
      elsif v_n.type in ('group_member_added', 'group_admin_promoted', 'group_admin_demoted')
            and not exists (
              select 1 from public.conversation_participants cp
              where cp.conversation_id = v_n.target_id
                and cp.profile_id = r.recipient_profile_id
                and cp.period_id is not distinct from nullif(v_n.target_params ->> 'period_id', '')::uuid
                and (v_n.type <> 'group_admin_promoted' or cp.member_role = 'admin')
                and (v_n.type <> 'group_admin_demoted' or cp.member_role = 'member')) then
        v_reason := 'stale';
      elsif v_n.actor_identity_id is not null and (
              public.footme_notification_identities_blocked(
                v_n.actor_identity_type, v_n.actor_identity_id,
                v_n.recipient_identity_type, v_n.recipient_identity_id)
              or public.footme_identity_blocked(
                r.recipient_profile_id, v_n.actor_identity_type, v_n.actor_identity_id)) then
        v_reason := 'blocked';
      /* §268: follow tolto prima della consegna, Mi piace tolto (dell'ultimo
         attore mostrato): niente push per un evento che non esiste più. */
      elsif v_n.type = 'new_follower' and v_n.actor_identity_id is not null and not (
              case when v_n.recipient_identity_type = 'society'
                   then exists (select 1 from public.club_follows f
                                where f.profile_id = v_n.actor_identity_id and f.club_id = v_n.recipient_identity_id)
                   else exists (select 1 from public.profile_follows f
                                where f.follower_profile_id = v_n.actor_identity_id
                                  and f.followed_profile_id = v_n.recipient_identity_id)
              end) then
        v_reason := 'source_removed';
      elsif v_n.type = 'content_liked' and v_n.actor_identity_id is not null and not exists (
              select 1 from public.content_likes cl
              where cl.content_type = v_n.target_params ->> 'content_type'
                and cl.post_id = v_n.target_id
                and cl.actor_type = v_n.actor_identity_type
                and cl.actor_id = v_n.actor_identity_id) then
        v_reason := 'source_removed';
      elsif v_n.target_type = 'content' and not public.footme_content_readable(
              r.recipient_profile_id, v_n.target_params ->> 'content_type', v_n.target_id) then
        v_reason := 'content_unavailable';
      elsif v_n.target_type = 'comment' and not public.footme_comment_readable(
              r.recipient_profile_id, v_n.target_id) then
        v_reason := 'content_unavailable';
      end if;
    elsif r.kind = 'communication' then
      /* DAS-REV-39 §24: SENT, destinatario ancora nello snapshot e disponibile,
         non già letta, TTL dei messaggi, preferenza «Messaggi» adesso. */
      select c.id, c.status, rr.read_at, rr.available_at into v_comm
      from public.communications c
      left join public.communication_recipients rr
        on rr.communication_id = c.id and rr.profile_id = r.recipient_profile_id
      where c.id = r.communication_id;
      v_age := floor(extract(epoch from clock_timestamp() - r.created_at))::integer;

      if v_comm.id is null or not public.communication_is_delivered(r.communication_id) then
        v_reason := 'communication_gone';
      elsif v_comm.available_at is null or v_comm.available_at > timezone('utc', now()) then
        v_reason := 'not_recipient';
      elsif v_comm.read_at is not null then
        v_reason := 'already_read';
      elsif v_age > v_msg_ttl then
        v_reason := 'expired';
      elsif not public.footme_notification_push_enabled(r.recipient_profile_id, r.category) then
        v_reason := 'preference_off';
      end if;
    else
      /* chat_message | group_lifecycle */
      select m.* into v_m from public.messages m where m.id = r.message_id;
      select c.conversation_type into v_ctype from public.conversations c where c.id = r.conversation_id;
      select cp.* into v_cp from public.conversation_participants cp
      where cp.conversation_id = r.conversation_id and cp.profile_id = r.recipient_profile_id;
      select g.* into v_sg from public.society_groups g where g.conversation_id = r.conversation_id;
      v_age := floor(extract(epoch from clock_timestamp() - r.created_at))::integer;

      if v_m.id is null or v_ctype is null then
        v_reason := 'message_gone';
      elsif v_sg.deleted_at is not null then
        v_reason := 'group_deleted';
      /* Periodo finito, reingresso (period_id diverso) o messaggio fuori dalla
         finestra del periodo: la vecchia anteprima non torna consegnabile. */
      elsif v_cp.profile_id is null
            or v_cp.period_id is distinct from r.period_id
            or v_m.seq < v_cp.access_from_seq then
        v_reason := 'not_participant';
      elsif v_age > v_msg_ttl then
        v_reason := 'expired';
      elsif r.kind = 'chat_message' and v_cp.last_read_seq >= v_m.seq then
        v_reason := 'already_read';
      elsif public.footme_conversation_is_muted(r.conversation_id, r.recipient_profile_id) then
        v_reason := 'muted';
      elsif not public.footme_notification_push_enabled(r.recipient_profile_id, r.category) then
        v_reason := 'preference_off';
      /* Archive seguito da Reactivate (o il contrario) prima del dispatch:
         non si annuncia uno stato che non è più quello corrente. */
      elsif r.kind = 'group_lifecycle'
            and ((v_m.system_event_type = 'GROUP_ARCHIVED' and v_sg.status is distinct from 'archived')
              or (v_m.system_event_type = 'GROUP_REACTIVATED' and v_sg.status is distinct from 'active')) then
        v_reason := 'stale';
      elsif r.kind = 'chat_message' and v_ctype = 'direct' and v_m.sender_profile_id is not null
            and public.footme_identity_blocked(r.recipient_profile_id, 'person', v_m.sender_profile_id) then
        v_reason := 'blocked';
      end if;
    end if;

    if v_reason is null then
      select coalesce(jsonb_agg(jsonb_build_object('device_id', dv.id, 'token', dv.expo_push_token)), '[]'::jsonb)
        into v_tokens
      from public.notification_push_devices dv
      where dv.profile_id = r.recipient_profile_id and dv.enabled;

      if jsonb_array_length(v_tokens) = 0 then
        v_reason := 'no_device';
      end if;
    end if;

    if v_reason is not null then
      update public.notification_push_deliveries d
      set status = 'suppressed', reason = v_reason, processed_at = clock_timestamp()
      where d.id = r.id;
      update public.notifications n set push_state = 'suppressed' where n.id = r.notification_id;
      continue;
    end if;

    update public.notification_push_deliveries d
    set claimed_at = clock_timestamp(), attempts = d.attempts + 1
    where d.id = r.id;

    if r.kind = 'notification' then
      select * into v_copy from public.footme_notification_push_copy(r.notification_id);
      v_title  := v_copy.o_title;
      v_body   := v_copy.o_body;
      v_data   := jsonb_build_object('notification_id', r.notification_id);
      v_thread := case when v_n.target_type = 'conversation' then v_n.target_id::text end;
      v_ttl    := case when v_n.type in ('group_member_added', 'group_member_removed', 'group_admin_promoted',
                                         'group_admin_demoted', 'group_deleted')
                       then v_struct_ttl end;
    elsif r.kind = 'communication' then
      select * into v_copy from public.communication_push_copy(r.communication_id, r.recipient_profile_id);
      v_title  := v_copy.o_title;
      v_body   := v_copy.o_body;
      /* Solo identificativi tecnici (§24): il dettaglio rivalida al tap. */
      v_data   := jsonb_build_object('communication_id', r.communication_id, 'kind', 'communication');
      v_thread := null;
      v_ttl    := greatest(v_msg_ttl - v_age, 1);
    else
      select * into v_copy from public.footme_push_chat_copy(r.kind, r.message_id, r.recipient_profile_id);
      v_title  := v_copy.o_title;
      v_body   := v_copy.o_body;
      /* Solo identificativi tecnici: il testo non viaggia nei dati (§15). */
      v_data   := jsonb_build_object(
                    'conversation_id', r.conversation_id,
                    'period_id', r.period_id,
                    'kind', case r.kind when 'chat_message' then 'message' else 'lifecycle' end);
      v_thread := r.conversation_id::text;
      v_ttl    := greatest(v_msg_ttl - v_age, 1);
    end if;

    d_id              := r.id;
    d_notification_id := r.notification_id;
    d_recipient       := r.recipient_profile_id;
    d_priority        := r.priority;
    d_title           := v_title;
    d_body            := v_body;
    d_data            := v_data;
    d_tokens          := v_tokens;
    d_kind            := r.kind;
    d_thread_id       := v_thread;
    d_ttl_seconds     := v_ttl;
    return next;
  end loop;
end;
$$;

revoke all on function public.claim_push_deliveries(integer) from public, anon, authenticated;
grant execute on function public.claim_push_deliveries(integer) to service_role;

/* Riemessa da 20261202100000: + rigioco della push di una Communication
   (crash dopo il commit dell'invio, §21) e dell'alert di failure (§23). */
create or replace function public.messaging_effects_replay(p_limit integer default 100)
returns integer
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 100), 1), 1000);
  v_done  integer := 0;
  v_state text;
  r       record;
begin
  for r in
    select dl.id, dl.effect, dl.payload, dl.attempts
    from public.messaging_effect_dead_letters dl
    where dl.resolved_at is null
      and dl.attempts < 5
      and dl.next_attempt_at <= clock_timestamp()
    order by dl.id
    limit v_limit
    for update skip locked
  loop
    begin
      if r.effect = 'group_notification' then
        perform public.footme_group_notify(
          r.payload ->> 'type', r.payload ->> 'intent', r.payload ->> 'source_key',
          (r.payload ->> 'period_id')::uuid, (r.payload ->> 'conversation_id')::uuid,
          (r.payload ->> 'profile_id')::uuid, nullif(r.payload ->> 'actor', '')::uuid);
      elsif r.effect = 'communication_push' then
        perform public.communication_push_enqueue(
          (r.payload ->> 'communication_id')::uuid, nullif(r.payload ->> 'actor', '')::uuid);
      elsif r.effect = 'communication_alert' then
        perform public.communication_notify_schedule_failed(
          (r.payload ->> 'communication_id')::uuid, (r.payload ->> 'revision')::integer);
      else
        perform public.footme_message_push_enqueue(
          (r.payload ->> 'message_id')::uuid, nullif(r.payload ->> 'actor', '')::uuid);
      end if;

      update public.messaging_effect_dead_letters dl
      set resolved_at = clock_timestamp(), attempts = dl.attempts + 1
      where dl.id = r.id;
      v_done := v_done + 1;
    exception when others then
      v_state := sqlstate;
      update public.messaging_effect_dead_letters dl
      set attempts = dl.attempts + 1,
          sqlstate = v_state,
          next_attempt_at = clock_timestamp() + make_interval(mins => power(2, dl.attempts)::integer)
      where dl.id = r.id;
    end;
  end loop;

  /* Le righe risolte non servono oltre 30 giorni. */
  delete from public.messaging_effect_dead_letters dl
  where dl.resolved_at < clock_timestamp() - interval '30 days';

  return v_done;
end;
$$;

revoke all on function public.messaging_effects_replay(integer) from public;
revoke execute on function public.messaging_effects_replay(integer) from anon, authenticated;


-- ============================================================
-- SEZIONE 14 — Condivisione della Società proprietaria (§26)
-- ============================================================

/**
 * Riemessa da 20261206090000 (ultima definizione). Unica differenza (§26,
 * screen 14): oltre al destinatario con accesso personale, può condividere la
 * Società proprietaria, cioè chi ha la proiezione amministrativa
 * (`communications_view` che copre l'avviso). shareable=false continua a
 * bloccare tutti, anche con capability Post (QA-095).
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
    if not ((public.communication_recipient_can_read(p_content_id)
             or public.communication_admin_covers(p_content_id, 'communications_view'))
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

revoke all on function public.send_content_share(uuid, text, uuid, text, jsonb) from public, anon;
grant execute on function public.send_content_share(uuid, text, uuid, text, jsonb) to authenticated;

/* Riemessa da 20261206090000: Copia link / Condividi tramite… anche per la
   Società proprietaria (§26), stesse condizioni sulla sorgente. */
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
     or not (public.communication_recipient_can_read(p_communication_id)
             or public.communication_admin_covers(p_communication_id, 'communications_view'))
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


-- ============================================================
-- SEZIONE 15 — Contesto composer, Centro e dettaglio (§10, §16, §18)
-- ============================================================

/**
 * Riemessa da 20261205090000. In più: `can_draft` (bozze persistenti e
 * programmazione, decisione di Luigi), `timezone` della Società (§16) e la
 * policy di programmazione centrale (`footme_schedule_policy`, §16: stesse
 * soglie per sheet, API e worker).
 */
create or replace function public.fetch_communication_compose_context(p_club_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid   uuid := auth.uid();
  v_scope uuid[];
  v_pol   jsonb := public.footme_schedule_policy();
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  if p_club_id is null or not public.member_invite_allows(p_club_id, 'communications_send') then
    raise exception 'COMMUNICATIONS_FORBIDDEN' using errcode = '42501';
  end if;

  v_scope := case when public.owns_club(p_club_id) then null
                  else public.dashboard_club_capability_scope(p_club_id, 'communications_send') end;

  return jsonb_build_object(
    'society', (
      select jsonb_build_object(
        'id',          c.id,
        'name',        c.name,
        'logo_url',    c.logo_url,
        'is_verified', c.verification_status = 'verified')
      from public.clubs c where c.id = p_club_id),
    'can_whole_society', v_scope is null,
    'can_draft', public.communication_actor_can_draft(v_uid, p_club_id),
    'timezone', public.society_position_timezone(p_club_id),
    'schedule_policy', jsonb_build_object(
      'min_lead_minutes', (v_pol ->> 'min_lead_minutes')::int,
      'max_horizon_days', (v_pol ->> 'max_horizon_days')::int),
    'limits', public.communication_limits(),
    'teams', coalesce((
      select jsonb_agg(jsonb_build_object(
               'team_id',      t.id,
               'team_name',    t.name,
               'people_count', (
                 select count(distinct a.profile_id)::int
                 from public.club_member_assignments a
                 where a.club_id = p_club_id
                   and a.team_id = t.id
                   and a.status = 'active'
                   and public.society_group_person_eligible(p_club_id, a.profile_id)))
             order by t.sort_order, t.name, t.id)
      from public.club_teams t
      where t.club_id = p_club_id
        and public.club_team_is_assignable(p_club_id, t.id)
        and (v_scope is null or t.id = any (v_scope))
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.fetch_communication_compose_context(uuid) from public, anon;
grant execute on function public.fetch_communication_compose_context(uuid) to authenticated;

/**
 * «N destinatari attuali» di una programmata (§10, screen 01): resolver con
 * l'attore che guarda; null se non calcolabile (definizione non più valida,
 * permesso perso). Solo per le programmate della pagina (al più 50), mai per
 * bozze e inviate: le bozze non hanno un conteggio, le inviate hanno lo snapshot.
 */
create or replace function public.communication_current_count(p_actor uuid, p_communication_id uuid)
returns integer
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_def  record;
  v_club uuid;
  v_n    integer;
begin
  select c.sender_club_id into v_club from public.communications c where c.id = p_communication_id;
  select * into v_def from public.communication_stored_definition(p_communication_id);

  if v_club is null or v_def.o_mode is null then
    return null;
  end if;

  select cardinality(r.o_recipients) into v_n
  from public.communication_audience_resolve_as(p_actor, v_club, v_def.o_mode, v_def.o_teams, v_def.o_people) r;

  return v_n;
exception when others then
  return null;
end;
$$;

revoke all on function public.communication_current_count(uuid, uuid) from public, anon, authenticated;

drop function if exists public.fetch_society_communications(uuid, text, timestamptz, uuid, integer);

/**
 * listSocietyCommunications (§10). Sostituisce la versione della 37 (solo
 * SENT, cursore su published_at). Un'unica lista con filtro di stato e data
 * rilevante `sort_at` (updated_at / scheduled_at / published_at), ordine
 * decrescente con l'id come spareggio, ricerca su titolo e corpo combinabile
 * col filtro. Le SENT seguono la regola di scope della 37; bozze e
 * programmate compaiono solo a chi può gestirle (decisione di Luigi). Nessun
 * conteggio per riga per il presend (§10: niente resolver nella lista).
 */
create or replace function public.fetch_society_communications(
  p_club_id   uuid,
  p_status    text default 'all',
  p_query     text default null,
  p_cursor_at timestamptz default null,
  p_cursor_id uuid default null,
  p_limit     integer default 20
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid    uuid := auth.uid();
  v_limit  integer := least(greatest(coalesce(p_limit, 20), 1), 50);
  v_q      text := nullif(public.footme_normalize_lookup(p_query), '');
  v_status text := coalesce(nullif(btrim(p_status), ''), 'all');
  v_owner  boolean;
  v_scope  uuid[];
  v_drafts boolean;
  v_items  jsonb;
  v_count  integer;
  v_last   jsonb;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  if p_club_id is null then
    raise exception 'COMMUNICATIONS_FORBIDDEN' using errcode = '42501';
  end if;

  if v_status not in ('all', 'draft', 'scheduled', 'sent') then
    raise exception 'COMMUNICATION_FILTER_INVALID' using errcode = '22023';
  end if;

  v_owner := public.owns_club(p_club_id);

  if not v_owner and (
       not public.club_access_is_active(p_club_id, v_uid)
       or not ('communications_view' = any (public.dashboard_club_capabilities(p_club_id)))) then
    raise exception 'COMMUNICATIONS_FORBIDDEN' using errcode = '42501';
  end if;

  v_scope := case when v_owner then null
                  else public.dashboard_club_capability_scope(p_club_id, 'communications_view') end;
  v_drafts := public.communication_actor_can_draft(v_uid, p_club_id);

  with page as (
    select
      c.id      as communication_id,
      c.status,
      c.title,
      case when c.status = 'sent' then nullif(c.audience_label, '')
           else public.communication_definition_label(c.id) end as audience_label,
      c.sort_at,
      c.updated_at,
      case when c.status = 'scheduled' then c.scheduled_at end as scheduled_at,
      case when c.status = 'scheduled' then c.scheduled_timezone end as scheduled_timezone,
      c.published_at,
      case when c.status = 'sent' then
             (select count(*)::int from public.communication_recipients r where r.communication_id = c.id)
           when c.status = 'scheduled' then
             public.communication_current_count(v_uid, c.id)
      end as recipient_count,
      c.status = 'scheduled' and c.failure_code is not null as failed
    from public.communications c
    where c.sender_club_id = p_club_id
      and c.deleted_at is null
      and c.sort_at is not null
      and (v_status = 'all' or c.status = v_status)
      and (
        (c.status in ('draft', 'scheduled') and v_drafts)
        or (c.status = 'sent'
            and c.published_at is not null
            and btrim(c.title) <> ''
            and btrim(c.body) <> ''
            and (
              v_scope is null
              or (c.audience_kind = 'teams'
                  and exists (select 1 from public.communication_audience_teams t
                              where t.communication_id = c.id)
                  and not exists (select 1 from public.communication_audience_teams t
                                  where t.communication_id = c.id
                                    and not (t.team_id = any (v_scope))))
              or (c.audience_kind = 'custom'
                  and coalesce(array_length(c.audience_scope_team_ids, 1), 0) > 0
                  and c.audience_scope_team_ids <@ v_scope)))
      )
      and (v_q is null
           or public.footme_normalize_lookup(c.title || ' ' || c.body) like '%' || v_q || '%')
      and (p_cursor_at is null
           or (c.sort_at, c.id) < (p_cursor_at, coalesce(p_cursor_id, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid)))
    order by c.sort_at desc, c.id desc
    limit v_limit + 1
  )
  select coalesce(jsonb_agg(to_jsonb(page) order by page.sort_at desc, page.communication_id desc), '[]'::jsonb),
         count(*)
    into v_items, v_count
  from page;

  if v_count > v_limit then
    v_items := v_items - v_limit;
  end if;

  v_last := v_items -> (jsonb_array_length(v_items) - 1);

  return jsonb_build_object(
    'items',       v_items,
    'has_more',    v_count > v_limit,
    'next_cursor', case when v_count > v_limit and v_last is not null
                        then jsonb_build_object('at', v_last -> 'sort_at', 'id', v_last -> 'communication_id') end,
    'can_send',    public.member_invite_allows(p_club_id, 'communications_send'),
    'can_draft',   v_drafts);
end;
$$;

revoke all on function public.fetch_society_communications(uuid, text, text, timestamptz, uuid, integer) from public, anon;
grant execute on function public.fetch_society_communications(uuid, text, text, timestamptz, uuid, integer) to authenticated;

/**
 * Riemessa da 20261204090000 (unica definizione). La SENT è quella della 36
 * più `status`, `can_duplicate`, `can_create_post` (capability Post CORRENTE
 * della Società, §27) e `can_share`. In più:
 *   · SCHEDULED (screen 06, 09): contenuto, data, fuso, sintesi e conteggio
 *     ATTUALE (resolver dell'actor; null se non calcolabile), failure. Mai
 *     letture, recipient o published_at (§7, §18).
 *   · DRAFT: solo lo stato, il client apre il composer.
 * Presend solo per chi può gestire le bozze; per gli altri è UNAVAILABLE,
 * indistinguibile da un id inesistente.
 */
create or replace function public.fetch_society_communication_detail(
  p_club_id          uuid,
  p_communication_id uuid
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid       uuid := auth.uid();
  v_row       public.communications;
  v_can_reads boolean;
  v_def       record;
  v_count     integer;
  v_result    jsonb;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  select * into v_row
  from public.communications c
  where c.id = p_communication_id and c.sender_club_id = p_club_id;

  if v_row.id is null or v_row.deleted_at is not null then
    raise exception 'COMMUNICATION_UNAVAILABLE' using errcode = 'P0002';
  end if;

  if v_row.status <> 'sent' then
    if not public.communication_actor_can_draft(v_uid, p_club_id) then
      raise exception 'COMMUNICATION_UNAVAILABLE' using errcode = 'P0002';
    end if;

    if v_row.status = 'draft' then
      return jsonb_build_object('communication_id', v_row.id, 'status', 'draft');
    end if;

    v_count := public.communication_current_count(v_uid, v_row.id);

    select jsonb_build_object(
        'communication_id',        v_row.id,
        'status',                  'scheduled',
        'version',                 v_row.version,
        'title',                   v_row.title,
        'body',                    v_row.body,
        'shareable',               v_row.shareable,
        'audience_label',          public.communication_definition_label(v_row.id),
        'current_recipient_count', v_count,
        'scheduled_at',            v_row.scheduled_at,
        'scheduled_timezone',      v_row.scheduled_timezone,
        'failure', case when v_row.failure_code is null then null
                        else jsonb_build_object('code', v_row.failure_code, 'failed_at', v_row.failure_at) end,
        'society', jsonb_build_object(
          'id',          club.id,
          'name',        club.name,
          'logo_url',    club.logo_url,
          'is_verified', club.verification_status = 'verified'),
        'attachments', public.communication_attachments_json(v_row.id),
        'can_send',    true)
      into v_result
    from public.clubs club
    where club.id = v_row.sender_club_id;

    return v_result;
  end if;

  if not public.communication_admin_covers(p_communication_id, 'communications_view')
     or not public.communication_is_delivered(p_communication_id) then
    raise exception 'COMMUNICATION_UNAVAILABLE' using errcode = 'P0002';
  end if;

  v_can_reads := public.communication_admin_covers(p_communication_id, 'communications_reads_view');

  select jsonb_build_object(
      'communication_id', c.id,
      'status',           'sent',
      'title',            c.title,
      'body',             c.body,
      'published_at',     c.published_at,
      'shareable',        c.shareable,
      'audience_label',   c.audience_label,
      'audience_kind',    c.audience_kind,
      'recipient_count',  counts.recipient_count,
      'read_count',       case when v_can_reads then counts.read_count end,
      'can_duplicate',    public.communication_actor_can_draft(v_uid, p_club_id),
      'can_create_post',  public.footme_actor_club_permission(v_uid, c.sender_club_id, 'content_create'),
      'can_share',        public.communication_share_available(c.id),
      'society', jsonb_build_object(
        'id',          club.id,
        'name',        club.name,
        'logo_url',    club.logo_url,
        'is_verified', club.verification_status = 'verified'),
      'attachments', public.communication_attachments_json(c.id))
    into v_result
  from public.communications c
  join public.clubs club on club.id = c.sender_club_id
  cross join lateral (
    select count(*)                                      as recipient_count,
           count(*) filter (where r.read_at is not null) as read_count
    from public.communication_recipients r
    where r.communication_id = c.id
  ) counts
  where c.id = p_communication_id;

  return v_result;
end;
$$;

revoke all on function public.fetch_society_communication_detail(uuid, uuid) from public, anon;
grant execute on function public.fetch_society_communication_detail(uuid, uuid) to authenticated;


-- ============================================================
-- SEZIONE 16 — Crea post da questa comunicazione (§27, §28)
-- ============================================================

/**
 * startPostFromCommunication (§27, §28). DTO minimo per il composer Post:
 * Società, titolo e corpo. Fonte SENT della Società, actor con la proiezione
 * amministrativa E capability Post CORRENTE (`content_create`); la sola
 * capability Communication non basta (§27). Vale anche con shareable=false
 * (eccezione editoriale, §5.4). Nessun allegato, destinatario, lettura o
 * audience (QA-089). Non pubblica nulla: il Post nasce solo dal Pubblica
 * esplicito del composer, che rivalida identità e capability al commit.
 */
create or replace function public.fetch_communication_post_prefill(
  p_club_id          uuid,
  p_communication_id uuid
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid    uuid := auth.uid();
  v_result jsonb;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  if p_communication_id is null
     or not exists (select 1 from public.communications c
                    where c.id = p_communication_id and c.sender_club_id = p_club_id and c.status = 'sent')
     or not public.communication_is_delivered(p_communication_id)
     or not public.communication_admin_covers(p_communication_id, 'communications_view') then
    raise exception 'COMMUNICATION_UNAVAILABLE' using errcode = 'P0002';
  end if;

  if not public.footme_actor_club_permission(v_uid, p_club_id, 'content_create') then
    raise exception 'COMMUNICATIONS_FORBIDDEN' using errcode = '42501';
  end if;

  select jsonb_build_object(
      'society_id',   club.id,
      'society_name', club.name,
      'title',        c.title,
      'body',         c.body)
    into v_result
  from public.communications c
  join public.clubs club on club.id = c.sender_club_id
  where c.id = p_communication_id;

  return v_result;
end;
$$;

revoke all on function public.fetch_communication_post_prefill(uuid, uuid) from public, anon;
grant execute on function public.fetch_communication_post_prefill(uuid, uuid) to authenticated;


-- ============================================================
-- SEZIONE 17 — Allegati condivisi fra più Communication (§25)
-- ============================================================

/**
 * Riemessa da 20261206090000. Differenze: lo stesso file può avere più parent
 * (Duplica, decisione di Luigi): si apre se UNA delle parent è leggibile in
 * una delle proiezioni della 38; una bozza o programmata è una parent come le
 * altre (copertura presend = gestori delle bozze, §11: bozza ripresa da un
 * altro amministratore). Un file mai collegato resta del solo autore (37).
 */
create or replace function public.communication_attachment_readable(p_path text)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    return false;
  end if;

  if exists (
       select 1 from public.communication_attachments a
       where a.storage_path = p_path
         and (public.communication_recipient_can_read(a.communication_id)
              or public.communication_admin_covers(a.communication_id, 'communications_view')
              or (public.communication_share_available(a.communication_id)
                  and public.communication_reference_visible(a.communication_id)))) then
    return true;
  end if;

  /* Il ramo dell'autore vale solo finché il file non ha parent (come la 38):
     chi ha caricato un file poi inviato non lo legge dopo aver perso l'accesso. */
  return not exists (select 1 from public.communication_attachments a where a.storage_path = p_path)
     and exists (
       select 1 from public.communication_upload_assets u
       where u.storage_path = p_path
         and u.created_by = auth.uid());
end;
$$;

revoke all on function public.communication_attachment_readable(text) from public, anon;
grant execute on function public.communication_attachment_readable(text) to authenticated;
