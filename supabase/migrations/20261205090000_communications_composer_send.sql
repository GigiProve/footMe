-- ============================================================
-- DAS-REV-37 — Comunicazioni: composer e invio immediato
--
-- COSA C'ERA (DAS-REV-36, 20261204090000) E COSA MANCAVA
--
--   Il dominio Communication / CommunicationRecipient è quello della 36 e
--   resta l'unico (§2: niente CommunicationV2). Mancava tutto il lato di
--   scrittura:
--   1. Nessuna capability di invio (decisione di Luigi del 2026-12-18:
--      «solo con la 37»).
--   2. Nessun modo di caricare un allegato: il bucket privato esisteva, ma
--      senza policy di scrittura né riferimento a un file non ancora inviato.
--   3. Nessun resolver dell'audience, quindi nessun conteggio autorevole:
--      «Tutta la Società», Squadre e persone specifiche andavano unite e
--      deduplicate sul server (§14-§15).
--   4. Nessun comando di invio atomico e idempotente, e nessun modo di
--      recuperare l'esito di una risposta persa (§20-§21).
--   5. Uno scope di squadra copriva solo gli avvisi `teams`. Un avviso misto
--      (Squadra + persone) inviato da un manager Primavera-only diventava
--      `custom` e il suo autore non lo vedeva più nel Centro (§22).
--
-- SCELTE (§ = paragrafo della task)
--
--   · Chiave `communications_send` (controllo «Crea e invia comunicazioni»,
--     area `communications`, richiede «Visualizza comunicazioni»). Backfill
--     come la 36 (decisione di Luigi, 2026-12-18): ruolo di sistema
--     «Responsabile comunicazione» e chi ha `content_create` sull'intera
--     Società. Catalogo a revisione 13.
--   · Eleggibilità (§13): si riusa il predicato canonico di DAS-REV-21/32
--     `society_group_person_eligible` (incarico attivo su relazione attiva,
--     solo PERSON) e la visibilità di scope `society_group_person_visible`.
--     Nessuna eccezione per il creator: chi invia è destinatario solo se
--     rientra nell'audience (§7, QA-009).
--   · «Tutta la Società» richiede lo scope Society-wide della chiave (§14):
--     tutte le squadre visibili non bastano (QA-023).
--   · Il resolver (`communication_audience_resolve`) è uno solo e serve
--     preview e invio. Gli elementi non più validi (squadra archiviata o fuori
--     scope, persona non più eleggibile) non bloccano la preview: tornano in
--     `unavailable_*` (ID che il client conosce già, niente da rivelare) e
--     all'invio rendono l'esito AUDIENCE_CHANGED, mai un invio al resto.
--   · Conferma legata al set (§15, §19): `token` = md5(segreto server ‖ actor
--     ‖ Società ‖ definizione normalizzata ‖ set di destinatari ordinato). Il
--     set non viene mai esposto; il segreto rende il token non ricostruibile
--     dal client. Una sostituzione 26 → 26 cambia il token (QA-045); un cambio
--     di ruolo che lascia identico il set no (QA-047).
--   · Invio (§20): un solo comando SECURITY DEFINER. Lock consultivo sulla
--     chiave, ricevuta idempotente, poi lock FOR SHARE su permessi
--     dell'actor, relazioni e incarichi attivi della Società e squadre: una
--     revoca, una cessazione o un'archiviazione concorrente aspetta il commit
--     o vince prima della rivalidazione. Nessuna finestra tra verifica e
--     scrittura (§19, QA-050). Un ingresso concorrente (riga nuova) si
--     ordina dopo l'invio: non riceve l'avviso, come chi entra dopo (§13).
--     Limiti dichiarati: `profiles.role` (che esclude club_admin/media) non
--     è bloccato; un deadlock con un aggiornamento multi-riga concorrente è
--     possibile ma raro, e il client lo tratta come esito da verificare.
--   · Stato SENT, published_at e available_at nascono nello stesso INSERT del
--     commit: niente è visibile prima del commit e un errore annulla tutto.
--   · Propagazione (§20.8, §26): le righe `communication_recipients` sono già
--     nella publication `supabase_realtime` (36). Il WAL è l'outbox: ogni
--     destinatario riceve solo la propria riga, dopo il commit, e chi è
--     offline la ritrova al focus/foreground. Nessuna Notification Center
--     row, nessuna push (39).
--   · Idempotenza (§21): `communication_send_operations` come
--     `society_group_operations`. Stessa chiave + stesso payload = stesso
--     avviso; stessa chiave + payload diverso = OPERATION_CONTENT_CHANGED. Il
--     token fa parte del payload: una riconferma dopo AUDIENCE_CHANGED è un
--     intento nuovo. `fetch_communication_send_result` recupera l'esito di
--     una risposta persa, solo per lo stesso actor.
--   · Allegati (§11): `communication_upload_assets` registra un file già in
--     Storage (MIME e peso letti dall'oggetto reale, non dal client), legato
--     a Società e actor. Si collega una sola volta, all'invio. Il wizard può
--     aprire i propri file non ancora inviati; nessun accesso club-wide.
--   · Perimetro di squadra (§22, QA-010): un avviso misto inviato con scope di
--     squadra salva in `audience_scope_team_ids` le squadre che giustificano
--     ogni destinatario; `communication_admin_covers` e il Centro lo usano.
--     Il perimetro nasce dallo scope di invio e si confronta con quello di
--     visualizzazione: con i ruoli coincidono (stesse squadre per tutte le
--     chiavi di area team). Se divergono, il dettaglio post-invio mostra
--     «Comunicazione inviata» senza dettaglio amministrativo, mai un errore.
--   · Limiti centrali (§10): quelli di `communication_limits()` della 36
--     (titolo 140, messaggio 5000) più `attachmentMax`. Conteggio in code
--     point dopo la normalizzazione delle newline, come il client.
--
-- Funzioni riemesse, ciascuna dalla sua ULTIMA definizione:
--   · dashboard_club_capabilities      ← 20261204090000 (+ communications_send)
--   · club_seed_admin_roles            ← 20261204090000 (+ communications_send)
--   · communication_limits             ← 20261204090000 (+ attachmentMax)
--   · communication_admin_covers       ← 20261204090000 (+ perimetro `custom`)
--   · communication_attachment_readable← 20261204090000 (+ file del wizard)
--   · fetch_society_communications     ← 20261204090000 (+ perimetro, + can_send)
-- ============================================================


-- ============================================================
-- SEZIONE 1 — Capability di invio (§7)
-- ============================================================

do $$
declare
  v_tbl  text;
  v_con  text;
  v_def  text;
  v_keys text[];
begin
  foreach v_tbl in array array['club_member_permissions', 'club_admin_role_permissions'] loop
    v_con := v_tbl || '_key_check';
    select pg_get_constraintdef(c.oid) into v_def
      from pg_constraint c
     where c.conname = v_con and c.conrelid = ('public.' || v_tbl)::regclass;
    v_keys := string_to_array(substring(v_def from '\{([^}]*)\}'), ',');
    if v_keys is null or array_length(v_keys, 1) < 50 then
      raise exception 'whitelist % non riconosciuta: %', v_con, v_def;
    end if;
    if not ('communications_send' = any (v_keys)) then
      v_keys := v_keys || 'communications_send'::text;
    end if;
    execute format('alter table public.%I drop constraint %I', v_tbl, v_con);
    execute format('alter table public.%I add constraint %I check (permission_key = any (%L::text[]))',
                   v_tbl, v_con, v_keys);
  end loop;
end
$$;

insert into public.club_permission_controls
  (id, area_id, label, helper, bundle, requires, sort_order, is_available) values
  ('communications_send', 'communications', 'Crea e invia comunicazioni',
     'Necessario per visualizzare le comunicazioni',
     'manage', array['communications_read'], 3, true)
on conflict (id) do update
  set area_id      = excluded.area_id,
      label        = excluded.label,
      helper       = excluded.helper,
      bundle       = excluded.bundle,
      requires     = excluded.requires,
      sort_order   = excluded.sort_order,
      is_available = excluded.is_available;

insert into public.club_permission_control_keys (control_id, permission_key) values
  ('communications_send', 'communications_send')
on conflict do nothing;

insert into public.app_policy_settings (key, value, description)
values ('admin_permission_catalog_revision', to_jsonb(13),
  'DAS-REV-14 §7 — revisione della tassonomia aree/controlli/chiavi. Va incrementata da ogni migrazione che cambia il catalogo.')
on conflict (key) do update set value = to_jsonb(13);

/* Backfill (decisione di Luigi, 2026-12-18): stessa popolazione della 36.
   Ruoli (configurazione) e righe effettive, perimetro Società. Chi ha
   «Invia» ha anche «Visualizza» (requires): la 36 l'ha già data agli
   stessi. */
insert into public.club_admin_role_permissions (role_id, permission_key)
select role.id, 'communications_send'
from public.club_admin_roles role
where role.system_key = 'communication_manager'
   or exists (
     select 1 from public.club_admin_role_permissions rp
     where rp.role_id = role.id and rp.permission_key = 'content_create')
on conflict do nothing;

insert into public.club_member_permissions
  (club_id, profile_id, permission_key, team_id, granted_by_profile_id)
select perm.club_id, perm.profile_id, 'communications_send', null, perm.granted_by_profile_id
from public.club_member_permissions perm
where perm.permission_key = 'content_create'
  and perm.team_id is null
on conflict do nothing;

/* Riscritta da 20261204090000 (ultima definizione): una riga in più per
   `communication_manager`. Nessun'altra differenza. */
create or replace function public.club_seed_admin_roles()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.club_admin_roles (club_id, name, system_key, is_system)
  values
    (new.id, 'Direttore sportivo',         'sporting_director',     true),
    (new.id, 'Responsabile recruiting',    'recruiting_manager',    true),
    (new.id, 'Team manager',               'team_manager',          true),
    (new.id, 'Responsabile comunicazione', 'communication_manager', true)
  on conflict do nothing;

  insert into public.club_admin_role_permissions (role_id, permission_key)
  select role.id, perm.permission_key
  from public.club_admin_roles role
  join (values
    ('sporting_director',     'dashboard_view'),
    ('sporting_director',     'positions_view'),
    ('sporting_director',     'positions_create'),
    ('sporting_director',     'applications_view'),
    ('sporting_director',     'teams_view'),
    ('sporting_director',     'roster_view'),
    ('sporting_director',     'shortlist_view'),
    ('sporting_director',     'shortlist_add_profiles'),
    ('sporting_director',     'shortlist_add_notes'),
    ('sporting_director',     'shortlist_edit_status'),
    ('sporting_director',     'invites_view'),
    ('sporting_director',     'invites_create'),
    ('recruiting_manager',    'dashboard_view'),
    ('recruiting_manager',    'positions_view'),
    ('recruiting_manager',    'applications_view'),
    ('recruiting_manager',    'shortlist_view'),
    ('recruiting_manager',    'shortlist_create_lists'),
    ('recruiting_manager',    'shortlist_add_profiles'),
    ('recruiting_manager',    'shortlist_add_notes'),
    ('recruiting_manager',    'shortlist_edit_status'),
    ('recruiting_manager',    'shortlist_remove_profiles'),
    ('recruiting_manager',    'notif_new_applications'),
    ('recruiting_manager',    'notif_shortlist_updates'),
    ('team_manager',          'dashboard_view'),
    ('team_manager',          'teams_view'),
    ('team_manager',          'roster_view'),
    ('team_manager',          'applications_view'),
    ('team_manager',          'invites_view'),
    ('team_manager',          'invites_create'),
    ('communication_manager', 'dashboard_view'),
    ('communication_manager', 'content_view'),
    ('communication_manager', 'content_create'),
    ('communication_manager', 'society_publish_media'),
    ('communication_manager', 'communications_view'),
    ('communication_manager', 'communications_reads_view'),
    ('communication_manager', 'communications_send')
  ) as perm(system_key, permission_key)
    on perm.system_key = role.system_key
  where role.club_id = new.id
    and role.is_system
  on conflict do nothing;

  return new;
end;
$$;

revoke all on function public.club_seed_admin_roles() from public;

/* Riscritta da 20261204090000 (ultima definizione) con
   `communications_send` in entrambe le whitelist. Nessun'altra differenza. */
create or replace function public.dashboard_club_capabilities(p_club_id uuid)
returns text[]
language sql
stable
security definer
set search_path = public
as $$
  select case
    when public.owns_club(p_club_id) then array[
      'dashboard_view',
      'positions_view',
      'positions_create',
      'positions_publish',
      'society_manage_positions',
      'applications_view',
      'shortlist_view',
      'shortlist_create_lists',
      'shortlist_add_profiles',
      'shortlist_add_notes',
      'shortlist_edit_status',
      'shortlist_remove_profiles',
      'teams_view',
      'teams_create',
      'teams_edit',
      'roster_view',
      'content_view',
      'content_create',
      'society_publish_media',
      'society_profile_view',
      'society_manage_profile',
      'invites_create',
      'invites_view',
      'invites_cancel',
      'member_requests_view',
      'join_links_view',
      'join_links_create',
      'join_links_manage',
      'join_links_revoke',
      'assignments_remove',
      'seasons_prepare',
      'seasons_history_view',
      'seasons_history_edit',
      'seasons_history_add',
      'teams_lifecycle',
      'network_view',
      'network_requests_view',
      'network_request_send',
      'network_request_manage',
      'network_request_cancel',
      'network_invite_create',
      'network_terminate',
      'network_history_view',
      'admins_view',
      'admin_invites_view',
      'admins_invite',
      'admin_roles_view',
      'admin_roles_manage',
      'admins_assign_role',
      'admins_manage_scope',
      'admins_revoke',
      'admin_invites_cancel',
      'member_requests_resolve',
      'assignments_manage',
      'members_remove',
      'selection_events_view',
      'selection_events_create',
      'selection_events_manage',
      'selection_events_participants_view',
      'selection_events_invite',
      'groups_view',
      'groups_create',
      'groups_manage',
      'groups_delete',
      'communications_view',
      'communications_reads_view',
      'communications_send'
    ]::text[]
    else coalesce(
      (
        select array_agg(distinct perm.permission_key order by perm.permission_key)
        from public.club_member_permissions perm
        where perm.club_id = p_club_id
          and perm.profile_id = auth.uid()
          and public.club_access_is_active(p_club_id, auth.uid())
          and (
            perm.team_id is null
            or exists (
              select 1
              from public.club_permission_control_keys ck
              join public.club_permission_controls c on c.id = ck.control_id
              join public.club_permission_areas a on a.id = c.area_id
              where ck.permission_key = perm.permission_key
                and a.scope_kind = 'team'
            )
          )
          and perm.permission_key in (
            'dashboard_view',
            'positions_view',
            'positions_create',
            'positions_publish',
            'society_manage_positions',
            'applications_view',
            'shortlist_view',
            'shortlist_create_lists',
            'shortlist_add_profiles',
            'shortlist_add_notes',
            'shortlist_edit_status',
            'shortlist_remove_profiles',
            'teams_view',
            'teams_create',
            'teams_edit',
            'roster_view',
            'content_view',
            'content_create',
            'society_publish_media',
            'society_profile_view',
            'society_manage_profile',
            'invites_create',
            'invites_view',
            'invites_cancel',
            'member_requests_view',
            'join_links_view',
            'join_links_create',
            'join_links_manage',
            'join_links_revoke',
            'assignments_remove',
            'seasons_prepare',
            'seasons_history_view',
            'seasons_history_edit',
            'seasons_history_add',
            'teams_lifecycle',
            'network_view',
            'network_requests_view',
            'network_request_send',
            'network_request_manage',
            'network_request_cancel',
            'network_invite_create',
            'network_terminate',
            'network_history_view',
            'admins_view',
            'admin_invites_view',
            'admins_invite',
            'admin_roles_view',
            'admin_roles_manage',
            'admins_assign_role',
            'admins_manage_scope',
            'admins_revoke',
            'admin_invites_cancel',
            'member_requests_resolve',
            'assignments_manage',
            'members_remove',
            'selection_events_view',
            'selection_events_create',
            'selection_events_manage',
            'selection_events_participants_view',
            'selection_events_invite',
            'groups_view',
            'groups_create',
            'groups_manage',
            'groups_delete',
            'communications_view',
            'communications_reads_view',
            'communications_send'
          )
      ),
      array[]::text[]
    )
  end;
$$;

revoke all on function public.dashboard_club_capabilities(uuid) from public;
grant execute on function public.dashboard_club_capabilities(uuid) to authenticated;


-- ============================================================
-- SEZIONE 2 — Limiti e pulizia del testo (§10)
-- ============================================================

/* Riemessa da 20261204090000: stessi valori, più `attachmentMax`. */
create or replace function public.communication_limits()
returns jsonb
language sql
stable
set search_path = public
as $$
  select jsonb_build_object(
    'titleMax',        140,
    'bodyMax',         5000,
    'previewMax',      160,
    'pageMax',         50,
    'attachmentMax',   10,
    'attachmentMaxBytes', 20971520,
    'attachmentMimeTypes', jsonb_build_array(
      'application/pdf', 'image/jpeg', 'image/png', 'image/webp')
  );
$$;

revoke all on function public.communication_limits() from public;
revoke execute on function public.communication_limits() from anon;
grant execute on function public.communication_limits() to authenticated;

/**
 * Normalizzazione condivisa con il client (`communication-compose-model.ts`,
 * stessi passi nello stesso ordine): newline CRLF/CR → LF, via i caratteri
 * di controllo diversi da LF e TAB, nel titolo LF/TAB → spazio, poi trim di
 * spazi e newline ai bordi. Gli spazi interni restano (§10).
 */
create or replace function public.communication_clean_text(
  p_value       text,
  p_single_line boolean
)
returns text
language sql
immutable
set search_path = public
as $$
  select regexp_replace(
           case when p_single_line
                then regexp_replace(
                       regexp_replace(
                         regexp_replace(coalesce(p_value, ''), E'\\r\\n?', E'\n', 'g'),
                         E'[\\x01-\\x08\\x0B\\x0C\\x0E-\\x1F\\x7F]', '', 'g'),
                       E'[\\n\\t]', ' ', 'g')
                else regexp_replace(
                       regexp_replace(coalesce(p_value, ''), E'\\r\\n?', E'\n', 'g'),
                       E'[\\x01-\\x08\\x0B\\x0C\\x0E-\\x1F\\x7F]', '', 'g')
           end,
           E'^[ \\t\\n]+|[ \\t\\n]+$', '', 'g');
$$;

revoke all on function public.communication_clean_text(text, boolean) from public, anon, authenticated;


-- ============================================================
-- SEZIONE 3 — Intenzione strutturata e perimetro (§8, §22)
-- ============================================================

alter table public.communications
  add column if not exists audience_scope_team_ids uuid[];

comment on column public.communications.audience_scope_team_ids is
  'DAS-REV-37 §22: squadre che giustificano ogni destinatario di un avviso '
  'misto inviato con scope di squadra. null = serve lo scope Society-wide.';

/* Persone scelte esplicitamente (§8, §14): intenzione, non snapshot. */
create table if not exists public.communication_audience_people (
  communication_id uuid not null references public.communications(id) on delete cascade,
  profile_id       uuid not null references public.profiles(id) on delete cascade,
  primary key (communication_id, profile_id)
);

alter table public.communication_audience_people enable row level security;
-- Nessuna policy: si legge solo dentro le funzioni SECURITY DEFINER.

/* Segreto del token di conferma (§15). Mai leggibile dai client. */
create table if not exists public.communication_private_settings (
  id     boolean primary key default true check (id),
  secret text not null
);

insert into public.communication_private_settings (id, secret)
values (true, replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''))
on conflict (id) do nothing;

alter table public.communication_private_settings enable row level security;
revoke all on public.communication_private_settings from anon, authenticated;

/**
 * Riemessa da 20261204090000. Unica differenza: con uno scope di squadre,
 * un avviso `custom` è coperto se ha un perimetro dichiarato al commit e
 * tutte le sue squadre sono nello scope (§22).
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
  v_perimeter uuid[];
  v_scope     uuid[];
begin
  if auth.uid() is null
     or p_key not in ('communications_view', 'communications_reads_view') then
    return false;
  end if;

  select c.sender_club_id, c.audience_kind, c.audience_scope_team_ids
    into v_club, v_kind, v_perimeter
  from public.communications c
  where c.id = p_communication_id;

  if v_club is null then
    return false;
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
-- SEZIONE 4 — Allegati del composer (§11)
-- ============================================================

create table if not exists public.communication_upload_assets (
  id           uuid primary key,
  club_id      uuid not null references public.clubs(id) on delete cascade,
  storage_path text not null unique,
  file_name    text not null,
  mime_type    text not null,
  size_bytes   bigint not null check (size_bytes > 0),
  created_by   uuid not null references public.profiles(id) on delete cascade,
  created_at   timestamptz not null default timezone('utc', now()),
  constraint communication_upload_assets_name_check
    check (char_length(file_name) between 1 and 200)
);

create index if not exists communication_upload_assets_club_idx
  on public.communication_upload_assets (club_id, created_by, created_at desc);

alter table public.communication_upload_assets enable row level security;
revoke all on public.communication_upload_assets from anon, authenticated;

comment on table public.communication_upload_assets is
  'DAS-REV-37 §11: file caricati dal composer. Una riga nasce solo da '
  'register_communication_attachment, che legge l''oggetto reale in Storage; '
  'all''invio diventa una communication_attachments (stesso storage_path, '
  'una volta sola). Gli upload mai inviati restano privati al loro autore: '
  'il cleanup è manutenzione (nessun job nel repository, limite dichiarato).';

/** Nome leggibile e sicuro (§11): niente path, niente controlli, max 200. */
create or replace function public.communication_clean_file_name(p_name text)
returns text
language sql
immutable
set search_path = public
as $$
  select coalesce(
    nullif(
      left(
        btrim(regexp_replace(
          regexp_replace(
            regexp_replace(coalesce(p_name, ''), E'^.*[/\\\\]', ''),
            E'[\\x01-\\x1F\\x7F]', '', 'g'),
          E'\\s+', ' ', 'g')),
        200),
      ''),
    'Allegato');
$$;

revoke all on function public.communication_clean_file_name(text) from public, anon, authenticated;

/** Percorso `<club_id>/<asset_id>.<ext>` e capability di invio. */
create or replace function public.communication_attachment_can_upload(p_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_club uuid;
begin
  if auth.uid() is null
     or p_name !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(pdf|jpg|png|webp)$' then
    return false;
  end if;

  begin
    v_club := (storage.foldername(p_name))[1]::uuid;
  exception when others then
    return false;
  end;

  return public.member_invite_allows(v_club, 'communications_send');
end;
$$;

revoke all on function public.communication_attachment_can_upload(text) from public, anon;
grant execute on function public.communication_attachment_can_upload(text) to authenticated;

drop policy if exists "communication attachments upload by senders" on storage.objects;
create policy "communication attachments upload by senders"
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'communication-attachments'
  and public.communication_attachment_can_upload(name)
);

/* Nessuna policy di update/delete: un file non si sovrascrive e rimuoverlo
   dal composer scollega il riferimento senza cancellare l'oggetto (§11). */

/**
 * Riemessa da 20261204090000. In più: l'autore apre il proprio file non
 * ancora inviato (anteprima nel wizard, §17). Una volta collegato vale solo
 * la regola della parent.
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
      or public.communication_admin_covers(v_communication, 'communications_view');
end;
$$;

revoke all on function public.communication_attachment_readable(text) from public, anon;
grant execute on function public.communication_attachment_readable(text) to authenticated;

/**
 * Registra un file già caricato. MIME e peso vengono dall'oggetto in
 * Storage (§11, QA-017): il client dichiara solo il nome visualizzato.
 * Limite dichiarato, come per gli avatar dei gruppi: Storage confronta il
 * content-type con `allowed_mime_types`; l'ispezione dei byte richiede un
 * servizio esterno che il repository non ha.
 */
create or replace function public.register_communication_attachment(
  p_club_id   uuid,
  p_asset_id  uuid,
  p_file_name text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid    uuid := auth.uid();
  v_limits jsonb := public.communication_limits();
  v_object record;
  v_mime   text;
  v_size   bigint;
  v_asset  public.communication_upload_assets;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  if p_club_id is null or p_asset_id is null
     or not public.member_invite_allows(p_club_id, 'communications_send') then
    raise exception 'COMMUNICATIONS_FORBIDDEN' using errcode = '42501';
  end if;

  select * into v_asset from public.communication_upload_assets a where a.id = p_asset_id;

  if found then
    if v_asset.club_id <> p_club_id or v_asset.created_by <> v_uid then
      raise exception 'COMMUNICATION_ATTACHMENT_INVALID:%', p_asset_id;
    end if;
  else
    select o.name, o.metadata into v_object
    from storage.objects o
    where o.bucket_id = 'communication-attachments'
      and o.name in (
        p_club_id::text || '/' || p_asset_id::text || '.pdf',
        p_club_id::text || '/' || p_asset_id::text || '.jpg',
        p_club_id::text || '/' || p_asset_id::text || '.png',
        p_club_id::text || '/' || p_asset_id::text || '.webp')
      and o.owner_id = v_uid::text
    limit 1;

    if v_object.name is null then
      raise exception 'COMMUNICATION_ATTACHMENT_INVALID:%', p_asset_id;
    end if;

    v_mime := lower(coalesce(v_object.metadata ->> 'mimetype', ''));
    v_size := coalesce((v_object.metadata ->> 'size')::bigint, 0);

    if not (v_limits -> 'attachmentMimeTypes') ? v_mime then
      raise exception 'COMMUNICATION_ATTACHMENT_FORMAT:%', p_asset_id;
    end if;

    if v_size <= 0 or v_size > (v_limits ->> 'attachmentMaxBytes')::bigint then
      raise exception 'COMMUNICATION_ATTACHMENT_TOO_LARGE:%', p_asset_id;
    end if;

    insert into public.communication_upload_assets
      (id, club_id, storage_path, file_name, mime_type, size_bytes, created_by)
    values
      (p_asset_id, p_club_id, v_object.name, public.communication_clean_file_name(p_file_name),
       v_mime, v_size, v_uid)
    on conflict (id) do nothing
    returning * into v_asset;

    if v_asset.id is null then
      select * into v_asset from public.communication_upload_assets a where a.id = p_asset_id;
    end if;
  end if;

  return jsonb_build_object(
    'asset_id',     v_asset.id,
    'storage_path', v_asset.storage_path,
    'file_name',    v_asset.file_name,
    'mime_type',    v_asset.mime_type,
    'size_bytes',   v_asset.size_bytes);
end;
$$;

revoke all on function public.register_communication_attachment(uuid, uuid, text) from public, anon;
grant execute on function public.register_communication_attachment(uuid, uuid, text) to authenticated;


-- ============================================================
-- SEZIONE 5 — Contesto del composer (§6, §7, §16)
-- ============================================================

/**
 * listCommunicationPublisherSocieties (§6): Società in cui l'actor può
 * inviare, in qualunque scope. Le altre non vengono restituite.
 */
create or replace function public.fetch_communication_publisher_societies()
returns table (
  club_id     uuid,
  club_name   text,
  logo_url    text,
  is_verified boolean
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  return query
  select c.id, c.name, c.logo_url, (c.verification_status = 'verified')
  from public.clubs c
  where (
      c.owner_profile_id = v_uid
      or exists (
        select 1 from public.club_member_permissions perm
        where perm.club_id = c.id
          and perm.profile_id = v_uid
          and perm.permission_key = 'communications_send'
      )
    )
    and public.member_invite_allows(c.id, 'communications_send')
  order by public.footme_normalize_lookup(c.name), c.id;
end;
$$;

revoke all on function public.fetch_communication_publisher_societies() from public, anon;
grant execute on function public.fetch_communication_publisher_societies() to authenticated;

/**
 * getCommunicationComposerContext + listCommunicationEligibleTeams (§7,
 * §16): Società, se «Tutta la Società» è disponibile (solo scope
 * Society-wide), limiti e squadre assegnabili nello scope con il numero
 * reale di persone eleggibili (informativo, non sommabile).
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
 * searchCommunicationEligiblePeople (§15): PERSON eleggibili e visibili
 * nello scope, ricerca sul nome, cursore keyset. Prima chi è selezionabile,
 * poi chi è già incluso da una Squadra selezionata (`covered_by_team_name`:
 * «Già inclusa»). Solo nome, avatar, un ruolo e una squadra che l'actor può
 * vedere: mai recapiti, candidature, note (§15, QA-029).
 */
create or replace function public.search_communication_people(
  p_club_id  uuid,
  p_query    text default null,
  p_team_ids uuid[] default null,
  p_cursor   text default null,
  p_limit    integer default 30
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid    uuid := auth.uid();
  v_scope  uuid[];
  v_teams  uuid[];
  v_query  text := nullif(public.footme_normalize_lookup(p_query), '');
  v_limit  integer := least(greatest(coalesce(p_limit, 30), 1), 50);
  v_cursor jsonb := public.society_group_cursor_decode(p_cursor);
  v_rows   jsonb;
  v_more   boolean;
  v_last   jsonb;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  if p_club_id is null or not public.member_invite_allows(p_club_id, 'communications_send') then
    raise exception 'COMMUNICATIONS_FORBIDDEN' using errcode = '42501';
  end if;

  v_scope := case when public.owns_club(p_club_id) then null
                  else public.dashboard_club_capability_scope(p_club_id, 'communications_send') end;

  /* Solo le squadre selezionate valide contano per «Già inclusa». */
  select coalesce(array_agg(distinct t.id), array[]::uuid[])
  into v_teams
  from public.club_teams t
  where t.id = any (coalesce(p_team_ids, array[]::uuid[]))
    and t.club_id = p_club_id
    and public.club_team_is_assignable(p_club_id, t.id)
    and (v_scope is null or t.id = any (v_scope));

  with people as (
    select distinct a.profile_id
    from public.club_member_assignments a
    where a.club_id = p_club_id
      and a.status = 'active'
  ),
  eligible as (
    select
      p.id                                        as profile_id,
      p.full_name,
      p.avatar_url,
      public.footme_normalize_lookup(p.full_name) as name_norm,
      (
        select t.name
        from public.club_member_assignments a
        join public.club_teams t on t.id = a.team_id
        where a.club_id = p_club_id and a.profile_id = p.id and a.status = 'active'
          and a.team_id = any (v_teams)
        order by t.sort_order, t.name, t.id
        limit 1
      )                                           as covered_by_team_name,
      (
        /* Un solo incarico che l'actor può vedere (§13: nessun incarico
           fuori scope per giustificare la selezione). */
        select jsonb_build_object(
                 'role', public.club_assignment_role_label(a.structured_role_id, a.custom_role_name),
                 'team', t.name)
        from public.club_member_assignments a
        left join public.club_teams t on t.id = a.team_id
        where a.club_id = p_club_id and a.profile_id = p.id and a.status = 'active'
          and (v_scope is null or a.team_id = any (v_scope))
        order by (a.team_id = any (v_teams)) desc nulls last, (a.team_id is null) desc,
                 a.created_at, a.id
        limit 1
      )                                           as context
    from people x
    join public.profiles p on p.id = x.profile_id
    where public.society_group_person_eligible(p_club_id, p.id)
      and public.society_group_person_visible(p_club_id, p.id, v_scope)
  ),
  filtered as (
    select e.*, (e.covered_by_team_name is not null)::int as covered
    from eligible e
    where v_query is null or e.name_norm like '%' || v_query || '%'
  ),
  paged as (
    select *
    from filtered f
    where v_cursor is null
       or (f.covered, f.name_norm, f.profile_id::text)
          > ((v_cursor ->> 'c')::int, v_cursor ->> 'n', v_cursor ->> 'id')
    order by f.covered, f.name_norm, f.profile_id::text
    limit v_limit + 1
  )
  select coalesce(jsonb_agg(to_jsonb(p) order by p.covered, p.name_norm, p.profile_id::text), '[]'::jsonb)
  into v_rows
  from paged p;

  v_more := jsonb_array_length(v_rows) > v_limit;

  if v_more then
    v_rows := v_rows - v_limit;
  end if;

  v_last := v_rows -> (jsonb_array_length(v_rows) - 1);

  return jsonb_build_object(
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'profile_id',           r -> 'profile_id',
        'full_name',            r -> 'full_name',
        'avatar_url',           r -> 'avatar_url',
        'role_label',           r -> 'context' -> 'role',
        'team_label',           r -> 'context' -> 'team',
        'covered_by_team_name', r -> 'covered_by_team_name') order by ord)
      from jsonb_array_elements(v_rows) with ordinality as e(r, ord)
    ), '[]'::jsonb),
    'next_cursor', case when v_more and v_last is not null then
      public.society_group_cursor_encode(jsonb_build_object(
        'c',  (v_last ->> 'covered')::int,
        'n',  v_last ->> 'name_norm',
        'id', v_last ->> 'profile_id'))
      else null end
  );
end;
$$;

revoke all on function public.search_communication_people(uuid, text, uuid[], text, integer) from public, anon;
grant execute on function public.search_communication_people(uuid, text, uuid[], text, integer) to authenticated;


-- ============================================================
-- SEZIONE 6 — Resolver unico dell'audience (§13-§15, §19)
-- ============================================================

/**
 * Interna: la chiamano preview e invio, che hanno la stessa semantica.
 *
 * `p_mode`: 'society' (Tutta la Società, esclusiva: squadre e persone
 * devono essere vuote) o 'selected' (unione di squadre e persone).
 * Solleva COMMUNICATIONS_FORBIDDEN senza capability, o per 'society' senza
 * scope Society-wide (QA-022). Gli elementi non più validi tornano in
 * `o_unavailable_*` e restano fuori dal set.
 */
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
declare
  v_uid       uuid := auth.uid();
  v_scope     uuid[];
  v_req_teams uuid[];
  v_req_people uuid[];
  v_extra     uuid[];
  v_team_name text;
  v_secret    text;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  if p_club_id is null or not public.member_invite_allows(p_club_id, 'communications_send') then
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

  v_scope := case when public.owns_club(p_club_id) then null
                  else public.dashboard_club_capability_scope(p_club_id, 'communications_send') end;

  o_unavailable_team_ids := array[]::uuid[];
  o_unavailable_person_ids := array[]::uuid[];
  o_team_ids := array[]::uuid[];
  o_person_ids := array[]::uuid[];
  o_perimeter := null;

  if p_mode = 'society' then
    /* §14: esclusiva. Criteri granulari nel payload = intento ambiguo. */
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
    -- Squadre: della Società, assegnabili, nello scope (§16, QA-027, QA-028).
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

    -- Persone: eleggibili e visibili nello scope (§13, QA-025, QA-029).
    select coalesce(array_agg(x order by x), array[]::uuid[])
    into o_person_ids
    from unnest(v_req_people) as x
    where public.society_group_person_eligible(p_club_id, x)
      and public.society_group_person_visible(p_club_id, x, v_scope);

    select coalesce(array_agg(x order by x), array[]::uuid[])
    into o_unavailable_person_ids
    from unnest(v_req_people) as x
    where not (x = any (o_person_ids));

    -- Unione distinta per person_id (§14, QA-036-QA-038).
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

    /* «Persone aggiunte» = extra effettivi rispetto all'unione delle squadre. */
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

    /* §22: chi ha scope di squadra dichiara le squadre che giustificano
       ciascuna persona scelta (solo quelle nel suo scope). */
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
    v_uid::text,
    p_club_id::text,
    p_mode,
    array_to_string(o_team_ids, ','),
    array_to_string(o_person_ids, ','),
    array_to_string(o_recipients, ',')));
end;
$$;

revoke all on function public.communication_audience_resolve(uuid, text, uuid[], uuid[]) from public, anon, authenticated;

/**
 * resolveCommunicationAudiencePreview (§15): conteggio univoco, sintesi,
 * elementi non più validi e token di conferma. Non scrive nulla (QA-041) e
 * non espone il set.
 */
create or replace function public.resolve_communication_audience_preview(
  p_club_id    uuid,
  p_mode       text,
  p_team_ids   uuid[] default null,
  p_person_ids uuid[] default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  r record;
begin
  select * into r
  from public.communication_audience_resolve(p_club_id, p_mode, p_team_ids, p_person_ids);

  return jsonb_build_object(
    'recipient_count',        cardinality(r.o_recipients),
    'team_count',             cardinality(r.o_team_ids),
    'extra_count',            r.o_extra_count,
    'label',                  r.o_label,
    'token',                  r.o_token,
    'unavailable_team_ids',   to_jsonb(r.o_unavailable_team_ids),
    'unavailable_person_ids', to_jsonb(r.o_unavailable_person_ids));
end;
$$;

revoke all on function public.resolve_communication_audience_preview(uuid, text, uuid[], uuid[]) from public, anon;
grant execute on function public.resolve_communication_audience_preview(uuid, text, uuid[], uuid[]) to authenticated;


-- ============================================================
-- SEZIONE 7 — Invio atomico e idempotente (§20, §21)
-- ============================================================

create table if not exists public.communication_send_operations (
  idempotency_key  text primary key,
  actor_id         uuid not null references public.profiles(id) on delete cascade,
  club_id          uuid not null,
  fingerprint      text not null,
  /* Nessuna FK: una ricevuta sopravvive alla risorsa. */
  communication_id uuid not null,
  source           text,
  created_at       timestamptz not null default timezone('utc', now())
);

create index if not exists communication_send_operations_actor_idx
  on public.communication_send_operations (actor_id, created_at desc);

alter table public.communication_send_operations enable row level security;
revoke all on public.communication_send_operations from anon, authenticated;

comment on table public.communication_send_operations is
  'DAS-REV-37 §21: ricevute di sendCommunication. Stessa chiave + stesso '
  'payload = stessa Communication; stessa chiave + payload diverso = '
  'OPERATION_CONTENT_CHANGED. È anche l''audit dell''intento confermato '
  '(fingerprint) e dell''origine.';

/**
 * sendCommunication (§20). Il client manda l'intento: Società, testo,
 * allegati ordinati, shareable, audience strutturata, token della conferma,
 * chiave. Actor, timestamp, stato e destinatari sono del server.
 *
 * Esiti:
 *   { status: 'sent', communication_id, recipient_count, replayed }
 *   { status: 'audience_changed', preview: {…} }   ← nessuna scrittura
 * Errori (il client li mappa allo step pertinente):
 *   COMMUNICATIONS_FORBIDDEN (42501)           → capability o scope persi
 *   COMMUNICATION_INVALID:title_required|title_too_long|body_required|body_too_long
 *   COMMUNICATION_ATTACHMENT_INVALID:<id>      → file non utilizzabile
 *   COMMUNICATION_ATTACHMENT_INVALID:too_many
 *   COMMUNICATION_AUDIENCE_EMPTY               → nessun destinatario
 *   COMMUNICATION_AUDIENCE_INVALID:<motivo>    → intento malformato
 *   OPERATION_CONTENT_CHANGED                  → chiave riusata, payload diverso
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
  v_bad         uuid;
  v_count       integer;
  r             record;
  v_now         timestamptz := timezone('utc', now());
  v_id          uuid;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  if p_operation_key is null or length(btrim(p_operation_key)) < 16 or length(p_operation_key) > 200 then
    raise exception 'COMMUNICATION_AUDIENCE_INVALID:operation_key';
  end if;

  if p_source is not null and p_source not in ('dashboard', 'messages') then
    raise exception 'COMMUNICATION_AUDIENCE_INVALID:source';
  end if;

  /* Allegati: ordine del client, duplicati rimossi tenendo la prima posizione. */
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

  /* Payload canonico (§21): contenuto, policy, intento e conferma. L'origine
     non entra: è navigazione, non contenuto. */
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

    /* L'esito resta quello: un permesso perso dopo il commit non lo
       trasforma in fallimento (§22, QA-010). */
    return jsonb_build_object(
      'status',           'sent',
      'communication_id', v_receipt.communication_id,
      'recipient_count',  (select count(*) from public.communication_recipients cr
                           where cr.communication_id = v_receipt.communication_id),
      'replayed',         true);
  end if;

  -- 2. Precondizioni bloccate fino al commit (§19, QA-050): permessi
  --    dell'actor, relazioni e incarichi attivi, squadre e Società.
  perform 1 from public.clubs c where c.id = p_club_id for share;
  perform 1 from public.club_member_permissions perm
    where perm.club_id = p_club_id and perm.profile_id = v_uid for share;
  perform 1 from public.club_admin_memberships am
    where am.club_id = p_club_id and am.profile_id = v_uid for share;
  perform 1 from public.club_members m
    where m.club_id = p_club_id and m.status = 'active' for share;
  perform 1 from public.club_member_assignments a
    where a.club_id = p_club_id and a.status = 'active' for share;
  perform 1 from public.club_teams t where t.club_id = p_club_id for share;

  if p_club_id is null or not public.member_invite_allows(p_club_id, 'communications_send') then
    raise exception 'COMMUNICATIONS_FORBIDDEN' using errcode = '42501';
  end if;

  -- 3. Contenuto (§10).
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

  -- 4. Allegati: pronti, della Società, dell'actor, mai già inviati (§11).
  if cardinality(v_attachments) > (v_limits ->> 'attachmentMax')::int then
    raise exception 'COMMUNICATION_ATTACHMENT_INVALID:too_many';
  end if;

  perform 1 from public.communication_upload_assets u
    where u.id = any (v_attachments) for update;

  select x into v_bad
  from unnest(v_attachments) as x
  where not exists (
          select 1
          from public.communication_upload_assets u
          join storage.objects o
            on o.bucket_id = 'communication-attachments' and o.name = u.storage_path
          where u.id = x
            and u.club_id = p_club_id
            and u.created_by = v_uid)
     or exists (
          select 1
          from public.communication_upload_assets u
          join public.communication_attachments ca on ca.storage_path = u.storage_path
          where u.id = x)
  limit 1;

  if v_bad is not null then
    raise exception 'COMMUNICATION_ATTACHMENT_INVALID:%', v_bad;
  end if;

  -- 5. Audience corrente contro la conferma (§19).
  select * into r
  from public.communication_audience_resolve(p_club_id, p_mode, v_teams, v_people);

  if r.o_token is distinct from p_audience_token
     or cardinality(r.o_unavailable_team_ids) > 0
     or cardinality(r.o_unavailable_person_ids) > 0 then
    return jsonb_build_object(
      'status', 'audience_changed',
      'preview', jsonb_build_object(
        'recipient_count',        cardinality(r.o_recipients),
        'team_count',             cardinality(r.o_team_ids),
        'extra_count',            r.o_extra_count,
        'label',                  r.o_label,
        'token',                  r.o_token,
        'unavailable_team_ids',   to_jsonb(r.o_unavailable_team_ids),
        'unavailable_person_ids', to_jsonb(r.o_unavailable_person_ids)));
  end if;

  v_count := cardinality(r.o_recipients);

  if v_count = 0 then
    raise exception 'COMMUNICATION_AUDIENCE_EMPTY';
  end if;

  -- 6. Commit: contenuto SENT, intento, snapshot, allegati, ricevuta (§20).
  insert into public.communications (
    sender_club_id, created_by_profile_id, published_by_profile_id,
    category, title, body, audience_label, audience_kind, audience_scope_team_ids,
    shareable, status, published_at, created_at, updated_at)
  values (
    p_club_id, v_uid, v_uid,
    null, v_title, v_body, coalesce(r.o_label, ''), r.o_kind, r.o_perimeter,
    coalesce(p_shareable, false), 'sent', v_now, v_now, v_now)
  returning id into v_id;

  insert into public.communication_audience_teams (communication_id, team_id)
  select v_id, x from unnest(r.o_team_ids) as x;

  insert into public.communication_audience_people (communication_id, profile_id)
  select v_id, x from unnest(r.o_person_ids) as x;

  insert into public.communication_recipients (communication_id, profile_id, read_at, available_at, created_at)
  select v_id, x, null, v_now, v_now
  from unnest(r.o_recipients) as x;

  insert into public.communication_attachments
    (communication_id, storage_path, file_name, mime_type, size_bytes, sort_order)
  select v_id, u.storage_path, u.file_name, u.mime_type, u.size_bytes, e.ord::int
  from unnest(v_attachments) with ordinality as e(id, ord)
  join public.communication_upload_assets u on u.id = e.id;

  insert into public.communication_send_operations
    (idempotency_key, actor_id, club_id, fingerprint, communication_id, source)
  values
    (p_operation_key, v_uid, p_club_id, v_fingerprint, v_id, p_source);

  return jsonb_build_object(
    'status',           'sent',
    'communication_id', v_id,
    'recipient_count',  v_count,
    'replayed',         false);
end;
$$;

revoke all on function public.send_communication(uuid, text, text, uuid[], boolean, text, uuid[], uuid[], text, text, text) from public, anon;
grant execute on function public.send_communication(uuid, text, text, uuid[], boolean, text, uuid[], uuid[], text, text, text) to authenticated;

/**
 * getCommunicationSendResult (§21): esito di una risposta persa. Solo
 * l'actor che ha inviato può interrogare la propria chiave (QA-084); una
 * chiave sconosciuta è «non trovata», mai «non inviata» con certezza
 * assoluta per una richiesta ancora in corso: il client lo tratta come tale
 * solo dopo che la richiesta originale è terminata.
 */
create or replace function public.fetch_communication_send_result(p_operation_key text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid     uuid := auth.uid();
  v_receipt public.communication_send_operations;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  select * into v_receipt
  from public.communication_send_operations o
  where o.idempotency_key = p_operation_key
    and o.actor_id = v_uid;

  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;

  return jsonb_build_object(
    'status',           'sent',
    'communication_id', v_receipt.communication_id,
    'club_id',          v_receipt.club_id);
end;
$$;

revoke all on function public.fetch_communication_send_result(text) from public, anon;
grant execute on function public.fetch_communication_send_result(text) to authenticated;


-- ============================================================
-- SEZIONE 8 — Centro: perimetro `custom` e CTA (§5, §22)
-- ============================================================

/**
 * Riemessa da 20261204090000. Differenze: la regola di scope include il
 * perimetro degli avvisi `custom` (come communication_admin_covers) e la
 * risposta dice se l'actor può creare (`can_send`), così il Centro mostra
 * «Crea comunicazione» solo a chi può davvero (§5).
 */
create or replace function public.fetch_society_communications(
  p_club_id             uuid,
  p_query               text default null,
  p_before_published_at timestamptz default null,
  p_before_id           uuid default null,
  p_limit               integer default 20
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid     uuid := auth.uid();
  v_limit   integer := least(greatest(coalesce(p_limit, 20), 1), 50);
  v_q       text := nullif(public.footme_normalize_lookup(p_query), '');
  v_owner   boolean;
  v_scope   uuid[];
  v_items   jsonb;
  v_count   integer;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  if p_club_id is null then
    raise exception 'COMMUNICATIONS_FORBIDDEN' using errcode = '42501';
  end if;

  v_owner := public.owns_club(p_club_id);

  if not v_owner and (
       not public.club_access_is_active(p_club_id, v_uid)
       or not ('communications_view' = any (public.dashboard_club_capabilities(p_club_id)))) then
    raise exception 'COMMUNICATIONS_FORBIDDEN' using errcode = '42501';
  end if;

  v_scope := case when v_owner then null
                  else public.dashboard_club_capability_scope(p_club_id, 'communications_view') end;

  with page as (
    select
      c.id              as communication_id,
      c.title,
      c.audience_label,
      c.audience_kind,
      c.published_at,
      (select count(*) from public.communication_recipients r
        where r.communication_id = c.id) as recipient_count
    from public.communications c
    where c.sender_club_id = p_club_id
      and c.status = 'sent'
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
            and c.audience_scope_team_ids <@ v_scope)
      )
      and (v_q is null
           or public.footme_normalize_lookup(c.title || ' ' || c.body) like '%' || v_q || '%')
      and (p_before_published_at is null
           or (c.published_at, c.id) < (p_before_published_at, coalesce(p_before_id, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid)))
    order by c.published_at desc, c.id desc
    limit v_limit + 1
  )
  select coalesce(jsonb_agg(to_jsonb(page) order by page.published_at desc, page.communication_id desc), '[]'::jsonb),
         count(*)
    into v_items, v_count
  from page;

  if v_count > v_limit then
    v_items := v_items - v_limit;
  end if;

  return jsonb_build_object(
    'items',    v_items,
    'has_more', v_count > v_limit,
    'can_send', public.member_invite_allows(p_club_id, 'communications_send'));
end;
$$;

revoke all on function public.fetch_society_communications(uuid, text, timestamptz, uuid, integer) from public, anon;
grant execute on function public.fetch_society_communications(uuid, text, timestamptz, uuid, integer) to authenticated;
