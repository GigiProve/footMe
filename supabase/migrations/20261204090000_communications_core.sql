-- ============================================================
-- DAS-REV-36 — Comunicazioni: core, inbox e centro
--
-- COSA C'ERA (MES-01, 20260718090100/090200) E COSA MANCAVA
--
-- Il dominio esiste già ed è quello giusto da estendere (§4: niente
-- CommunicationV2): `communications` (contenuto condiviso, una riga per
-- avviso) e `communication_recipients` (una riga per PERSON, PK
-- communication_id + profile_id = l'unicità di §7). Ma era un prototipo:
--
--   1. Nessuno stato (§6, DOD-005): ogni riga era implicitamente inviata.
--      Nessun `published_by`, nessuno `shareable`, nessuna disponibilità
--      del destinatario (`available_at`, §7-§8).
--   2. Nessun ambito strutturato (§10, §31 DOD-013): solo `audience_label`,
--      una stringa. Uno scope di squadra non era dimostrabile.
--   3. Amministrazione = `clubs.owner_profile_id` scritto nella RLS (§10:
--      «non introdurre hardcode»): nessuna capability del catalogo DAS-REV-14.
--   4. La RLS lasciava leggere al destinatario la riga intera di
--      `communications`: actor di creazione, audience, CTA (§9: «non riceve
--      actor publisher, audience internal IDs»). E il dettaglio personale
--      restituiva `recipient_count` e `audience_label` (§11).
--   5. Lista senza ricerca, filtro né cursore: il client filtrava la pagina
--      scaricata (§22). Ordine senza spareggio (§15).
--   6. `mark_communication_read` restituiva solo un booleano: un retry non
--      recuperava il timestamp canonico (§17). Nessuna guardia di
--      monotonia su `read_at`.
--   7. `mark_inbox_all_read` segnava lette anche tutte le Comunicazioni.
--      Decisione di Luigi (2026-12-18): «Segna tutto come letto» resta per le
--      Chat; `read_at` nasce solo dall'apertura del dettaglio (§17).
--   8. Nessun allegato (§21).
--   9. Il badge Messaggi contava le comunicazioni senza stato né
--      disponibilità (§18).
--
-- SCELTE (§ = paragrafo della task)
--
--   · `status` draft/scheduled/sent con `published_at` nullable (§6). Le righe
--     esistenti diventano `sent`: erano già mostrate come inviate e hanno un
--     `published_at` NOT NULL proprio — nessuna data viene ricostruita da
--     `created_at` (§27). `published_by_profile_id` resta null per lo storico:
--     non si inventa l'actor.
--   · `shareable` default false; lo storico resta false (§8, §27: un valore
--     sconosciuto non abilita la pubblicazione esterna).
--   · Ambito = `audience_kind` (society / teams / custom / unknown) +
--     `communication_audience_teams` (riferimenti a `club_teams`, FK NO
--     ACTION come i gruppi). Lo storico è `unknown`. La label resta
--     `audience_label`: solo display, mai una guard (§7, §10).
--   · Copertura amministrativa (§10, «applica il resolver all'intero
--     contenuto»): scope Society-wide (null) copre tutto; uno scope di
--     squadre copre solo un avviso `teams` le cui squadre sono TUTTE nel
--     perimetro. `society`, `custom` e `unknown` richiedono lo scope
--     Society-wide: se la copertura non è dimostrabile si nega.
--   · Capability nuove (area `communications`, scope team, revisione 12):
--     `communications_view` (Centro, dettaglio, allegati) e
--     `communications_reads_view` (riepilogo Letture). Niente chiave di
--     creazione finché la 37 non esiste (decisione di Luigi, 2026-12-18).
--     Backfill (decisione di Luigi): il ruolo di sistema «Responsabile
--     comunicazione» e chi ha `content_create` sull'intera Società.
--   · Lettura diretta delle tabelle chiusa: `communications` non ha policy
--     SELECT (si legge solo dalle RPC, che proiettano i campi per
--     destinatario o amministratore). `communication_recipients` resta
--     leggibile dal solo destinatario, per le proprie righe consegnate: serve
--     al realtime cross-device (§23) e non contiene dati di altri.
--   · Prima lettura (§17): UPDATE … WHERE read_at IS NULL, timestamp del
--     server; il lock di riga serializza due dispositivi e il secondo trova
--     read_at già valorizzato. Ritorna sempre il read_at canonico e
--     `first_read`, così un retry non produce una seconda first-read. Un
--     trigger rende read_at monotono anche contro funzioni future.
--   · Allegati (§21): tabella di riferimenti + bucket privato
--     `communication-attachments`, stessa infrastruttura dei media chat
--     (Storage privato + URL firmati a TTL breve). La SELECT su
--     storage.objects risolve la parent dal path e autorizza per proiezione:
--     destinatario consegnato oppure copertura amministrativa. Il solo path
--     non basta. Nessuna policy di scrittura: il caricamento è della 37.
--     La disponibilità del file è l'esistenza dell'oggetto: un file mancante
--     diventa «Allegato non disponibile» (screen 08), non un errore di pagina.
--   · Nessuna Notification Center row né push (§18): niente trigger su
--     communication_recipients oltre alla guardia di monotonia.
--
-- Funzioni riemesse, ciascuna dalla sua ULTIMA definizione:
--   · dashboard_club_capabilities ← 20261113090000 (+2 chiavi)
--   · club_seed_admin_roles       ← 20261024090000 (+2 righe communication_manager)
--   · fetch_messages_badge_count  ← 20261202090000 (comunicazioni: SENT e disponibili)
--   · mark_inbox_all_read         ← 20261202090000 (non tocca più le comunicazioni)
-- Funzioni sostituite (firma o ritorno cambiati, drop + create):
--   · fetch_communications(int, int)      → fetch_communications(text, boolean, timestamptz, uuid, int)
--   · fetch_communication_detail(uuid)    → ritorno jsonb, proiezione destinatario
--   · mark_communication_read(uuid)       → ritorno jsonb (read_at canonico + first_read)
-- ============================================================


-- ============================================================
-- SEZIONE 1 — Communication: stato, publisher, ambito (§6)
-- ============================================================

alter table public.communications
  add column if not exists status text;

/* Storico MES-01: già mostrato come inviato, con published_at proprio. */
update public.communications
set status = 'sent'
where status is null;

alter table public.communications
  alter column status set not null,
  alter column status set default 'draft';

alter table public.communications
  drop constraint if exists communications_status_check;
alter table public.communications
  add constraint communications_status_check
  check (status in ('draft', 'scheduled', 'sent'));

/* Una DRAFT non ha data d'invio: published_at nasce con l'invio (§8). */
alter table public.communications
  alter column published_at drop not null,
  alter column published_at drop default;

alter table public.communications
  add column if not exists published_by_profile_id uuid
    references public.profiles(id) on delete set null,
  add column if not exists shareable boolean not null default false,
  add column if not exists audience_kind text;

update public.communications
set audience_kind = 'unknown'
where audience_kind is null;

alter table public.communications
  alter column audience_kind set not null;

alter table public.communications
  drop constraint if exists communications_audience_kind_check;
alter table public.communications
  add constraint communications_audience_kind_check
  check (audience_kind in ('society', 'teams', 'custom', 'unknown'));

/* §5: la categoria sperimentale non è un requisito V1 (resta compatibile,
   non esposta, non usata come filtro né come guard). */
alter table public.communications
  alter column category drop not null;

/* §6: una SENT ha titolo, corpo e data d'invio. NOT VALID: vale per ogni
   scrittura futura senza riscrivere lo storico; le letture filtrano comunque
   i record incompleti invece di pubblicarli (§6, QA-007). */
alter table public.communications
  drop constraint if exists communications_sent_complete;
alter table public.communications
  add constraint communications_sent_complete
  check (
    status <> 'sent'
    or (published_at is not null
        and btrim(title) <> ''
        and btrim(body) <> '')
  ) not valid;

/* Limiti centralizzati (§6): stessi valori di communication_limits(). */
alter table public.communications
  drop constraint if exists communications_length_check;
alter table public.communications
  add constraint communications_length_check
  check (char_length(title) <= 140 and char_length(body) <= 5000) not valid;

create index if not exists communications_club_sent_idx
  on public.communications (sender_club_id, status, published_at desc, id desc);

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
    'attachmentMaxBytes', 20971520,
    'attachmentMimeTypes', jsonb_build_array(
      'application/pdf', 'image/jpeg', 'image/png', 'image/webp')
  );
$$;

revoke all on function public.communication_limits() from public;
revoke execute on function public.communication_limits() from anon;
grant execute on function public.communication_limits() to authenticated;

/* Riferimenti strutturati dell'ambito (§10): squadre interne, non label. */
create table if not exists public.communication_audience_teams (
  communication_id uuid not null references public.communications(id) on delete cascade,
  team_id          uuid not null references public.club_teams(id),
  primary key (communication_id, team_id)
);

create index if not exists communication_audience_teams_team_idx
  on public.communication_audience_teams (team_id);

alter table public.communication_audience_teams enable row level security;
-- Nessuna policy: si legge solo dentro le funzioni SECURITY DEFINER.


-- ============================================================
-- SEZIONE 2 — CommunicationRecipient: snapshot storico (§7)
-- ============================================================

alter table public.communication_recipients
  add column if not exists id uuid not null default gen_random_uuid(),
  add column if not exists available_at timestamptz;

alter table public.communication_recipients
  drop constraint if exists communication_recipients_id_key;
alter table public.communication_recipients
  add constraint communication_recipients_id_key unique (id);

/* Storico: disponibile da quando era stata pubblicata (nessuna data nuova). */
update public.communication_recipients r
set available_at = c.published_at
from public.communications c
where c.id = r.communication_id
  and r.available_at is null
  and c.published_at is not null;

update public.communication_recipients r
set available_at = r.created_at
where r.available_at is null;

alter table public.communication_recipients
  alter column available_at set not null;

create index if not exists communication_recipients_profile_available_idx
  on public.communication_recipients (profile_id, available_at);

/**
 * §17: read_at è monotono e scritto una volta. Né il destinatario né il
 * collegamento con la Communication cambiano dopo la creazione (§7: lo
 * snapshot è storico). Vale anche contro funzioni future.
 */
create or replace function public.communication_recipients_guard()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.communication_id is distinct from old.communication_id
     or new.profile_id is distinct from old.profile_id
     or new.id is distinct from old.id then
    raise exception 'RECIPIENT_IMMUTABLE' using errcode = '23514';
  end if;

  if old.read_at is not null and new.read_at is distinct from old.read_at then
    raise exception 'READ_AT_IMMUTABLE' using errcode = '23514';
  end if;

  return new;
end;
$$;

revoke all on function public.communication_recipients_guard() from public;

drop trigger if exists communication_recipients_guard on public.communication_recipients;
create trigger communication_recipients_guard
  before update on public.communication_recipients
  for each row execute function public.communication_recipients_guard();


-- ============================================================
-- SEZIONE 3 — Predicati di accesso (§9, §10)
-- ============================================================

/** Contenuto inviato e completo (§6, §8): la sola cosa che un destinatario vede. */
create or replace function public.communication_is_delivered(p_communication_id uuid)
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
      and c.status = 'sent'
      and c.published_at is not null
      and btrim(c.title) <> ''
      and btrim(c.body) <> ''
  );
$$;

revoke all on function public.communication_is_delivered(uuid) from public, anon;
grant execute on function public.communication_is_delivered(uuid) to authenticated;

/**
 * Proiezione destinatario (§9): la PERSON corrente ha una riga snapshot,
 * disponibile secondo l'orologio del SERVER (QA-038), su un contenuto
 * consegnato. Nessuna capability Society: essere destinatari basta (§9).
 */
create or replace function public.communication_recipient_can_read(p_communication_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null
    and exists (
      select 1
      from public.communication_recipients r
      where r.communication_id = p_communication_id
        and r.profile_id = auth.uid()
        and r.available_at <= timezone('utc', now())
    )
    and public.communication_is_delivered(p_communication_id);
$$;

revoke all on function public.communication_recipient_can_read(uuid) from public, anon;
grant execute on function public.communication_recipient_can_read(uuid) to authenticated;

/**
 * Proiezione amministrativa (§10): capability del catalogo 14 + membership
 * attiva + copertura dell'INTERO ambito. Uno scope di squadre copre solo un
 * avviso `teams` con tutte le squadre nel perimetro; tutto il resto chiede lo
 * scope Society-wide. Essere destinatari non conta (§9, QA-044).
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
  v_club  uuid;
  v_kind  text;
  v_scope uuid[];
begin
  if auth.uid() is null
     or p_key not in ('communications_view', 'communications_reads_view') then
    return false;
  end if;

  select c.sender_club_id, c.audience_kind
    into v_club, v_kind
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
-- SEZIONE 4 — RLS (§9, §11)
-- ============================================================

alter table public.communications enable row level security;
alter table public.communication_recipients enable row level security;

/* La policy MES-01 esponeva la riga intera al destinatario e usava
   owner_profile_id: le letture passano solo dalle RPC di proiezione. */
drop policy if exists "recipients and club owner read communications" on public.communications;

drop policy if exists "recipient or club owner reads recipient rows" on public.communication_recipients;
drop policy if exists "recipients read own delivered rows" on public.communication_recipients;
create policy "recipients read own delivered rows"
on public.communication_recipients
for select
to authenticated
using (
  profile_id = auth.uid()
  and available_at <= timezone('utc', now())
  and public.communication_is_delivered(communication_id)
);

/* Realtime cross-device (§23): DeviceB riceve la propria prima lettura e i
   nuovi avvisi, filtrati dalla RLS (solo le proprie righe). */
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime'
         and schemaname = 'public'
         and tablename = 'communication_recipients'
     ) then
    alter publication supabase_realtime add table public.communication_recipients;
  end if;
end
$$;


-- ============================================================
-- SEZIONE 5 — Allegati (§21)
-- ============================================================

create table if not exists public.communication_attachments (
  id               uuid primary key default gen_random_uuid(),
  communication_id uuid not null references public.communications(id) on delete cascade,
  storage_path     text not null unique,
  file_name        text not null,
  mime_type        text not null,
  size_bytes       bigint not null,
  sort_order       integer not null default 0,
  created_at       timestamptz not null default timezone('utc', now()),
  constraint communication_attachments_name_check
    check (char_length(btrim(file_name)) between 1 and 200),
  constraint communication_attachments_size_check
    check (size_bytes >= 0)
);

create index if not exists communication_attachments_parent_idx
  on public.communication_attachments (communication_id, sort_order, id);

alter table public.communication_attachments enable row level security;
-- Nessuna policy: metadata solo dalle RPC di dettaglio.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'communication-attachments',
  'communication-attachments',
  false,
  20971520,
  array['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

/**
 * §21: l'oggetto si apre solo se la parent è leggibile in una delle due
 * proiezioni. Il path serve a trovare la parent, non è una prova d'accesso.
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
    return false;
  end if;

  return public.communication_recipient_can_read(v_communication)
      or public.communication_admin_covers(v_communication, 'communications_view');
end;
$$;

revoke all on function public.communication_attachment_readable(text) from public, anon;
grant execute on function public.communication_attachment_readable(text) to authenticated;

drop policy if exists "communication attachments readable by parent" on storage.objects;
create policy "communication attachments readable by parent"
on storage.objects
for select
to authenticated
using (
  bucket_id = 'communication-attachments'
  and public.communication_attachment_readable(name)
);

/** Allegati di una Communication con la disponibilità reale del file (screen 08). */
create or replace function public.communication_attachments_json(p_communication_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'attachment_id', a.id,
      'file_name',     a.file_name,
      'mime_type',     a.mime_type,
      'size_bytes',    a.size_bytes,
      'storage_path',  a.storage_path,
      'is_available',  exists (
        select 1 from storage.objects o
        where o.bucket_id = 'communication-attachments'
          and o.name = a.storage_path)
    ) order by a.sort_order, a.id), '[]'::jsonb)
  from public.communication_attachments a
  where a.communication_id = p_communication_id;
$$;

/* Interna: la chiamano solo le RPC che hanno già autorizzato la parent. */
revoke all on function public.communication_attachments_json(uuid) from public, anon, authenticated;


-- ============================================================
-- SEZIONE 6 — Proiezione destinatario (§11, §15, §16, §17)
-- ============================================================

drop function if exists public.fetch_communications(int, int);
drop function if exists public.fetch_communications(text, boolean, timestamptz, uuid, int);

/**
 * listMyCommunications (§11, §15, §22). Solo le SENT disponibili della PERSON
 * autenticata, filtrate dal server. Ricerca normalizzata (maiuscole, spazi,
 * accenti) su Società, titolo e corpo; Non lette; cursore keyset
 * (published_at, id) DESC. Preview plain text, mai il corpo intero.
 * Nessun dato di altri destinatari, nessuna audience, nessun actor.
 */
create or replace function public.fetch_communications(
  p_query               text default null,
  p_unread_only         boolean default false,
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
  v_uid   uuid := auth.uid();
  v_limit integer := least(greatest(coalesce(p_limit, 20), 1), 50);
  v_q     text := nullif(public.footme_normalize_lookup(p_query), '');
  v_items jsonb;
  v_count integer;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  with page as (
    select
      c.id            as communication_id,
      c.title,
      left(btrim(regexp_replace(c.body, '\s+', ' ', 'g')), 160) as preview,
      club.id         as society_id,
      club.name       as society_name,
      club.logo_url   as society_logo_url,
      club.verification_status = 'verified' as society_is_verified,
      c.published_at,
      r.read_at,
      exists (select 1 from public.communication_attachments a
              where a.communication_id = c.id) as has_attachments
    from public.communication_recipients r
    join public.communications c on c.id = r.communication_id
    join public.clubs club on club.id = c.sender_club_id
    where r.profile_id = v_uid
      and r.available_at <= timezone('utc', now())
      and c.status = 'sent'
      and c.published_at is not null
      and btrim(c.title) <> ''
      and btrim(c.body) <> ''
      and (not coalesce(p_unread_only, false) or r.read_at is null)
      and (v_q is null
           or public.footme_normalize_lookup(club.name || ' ' || c.title || ' ' || c.body)
              like '%' || v_q || '%')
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

  return jsonb_build_object('items', v_items, 'has_more', v_count > v_limit);
end;
$$;

revoke all on function public.fetch_communications(text, boolean, timestamptz, uuid, integer) from public, anon;
grant execute on function public.fetch_communications(text, boolean, timestamptz, uuid, integer) to authenticated;

drop function if exists public.fetch_communication_detail(uuid);

/**
 * getMyCommunication (§11, §16). Un GET non scrive mai read_at (§17): la
 * prima lettura è mark_communication_read, chiamata dal client solo quando
 * il dettaglio è aperto e il corpo è visibile. Non autorizzato, inesistente,
 * non ancora disponibile: stesso errore, niente da distinguere (§9, QA-016).
 */
create or replace function public.fetch_communication_detail(p_communication_id uuid)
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
     or not public.communication_recipient_can_read(p_communication_id) then
    raise exception 'COMMUNICATION_UNAVAILABLE' using errcode = 'P0002';
  end if;

  select jsonb_build_object(
      'communication_id', c.id,
      'title',            c.title,
      'body',             c.body,
      'published_at',     c.published_at,
      'read_at',          r.read_at,
      'shareable',        c.shareable,
      'society', jsonb_build_object(
        'id',          club.id,
        'name',        club.name,
        'logo_url',    club.logo_url,
        'is_verified', club.verification_status = 'verified'),
      'attachments', public.communication_attachments_json(c.id))
    into v_result
  from public.communications c
  join public.clubs club on club.id = c.sender_club_id
  join public.communication_recipients r
    on r.communication_id = c.id and r.profile_id = v_uid
  where c.id = p_communication_id;

  return v_result;
end;
$$;

revoke all on function public.fetch_communication_detail(uuid) from public, anon;
grant execute on function public.fetch_communication_detail(uuid) to authenticated;

drop function if exists public.mark_communication_read(uuid);

/**
 * markMyCommunicationRead (§17). Actor e recipient dal server; timestamp
 * del server; idempotente. Due dispositivi: il lock di riga dell'UPDATE fa
 * attendere il secondo, che rivaluta `read_at is null` e non scrive. Ritorna
 * sempre il read_at canonico e se QUESTA chiamata è la prima lettura: un
 * retry dopo una risposta persa non produce una seconda first-read.
 */
create or replace function public.mark_communication_read(p_communication_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid     uuid := auth.uid();
  v_read_at timestamptz;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  if p_communication_id is null
     or not public.communication_recipient_can_read(p_communication_id) then
    raise exception 'COMMUNICATION_UNAVAILABLE' using errcode = 'P0002';
  end if;

  update public.communication_recipients r
  set read_at = timezone('utc', now())
  where r.communication_id = p_communication_id
    and r.profile_id = v_uid
    and r.read_at is null
  returning r.read_at into v_read_at;

  if found then
    return jsonb_build_object(
      'communication_id', p_communication_id,
      'read_at',          v_read_at,
      'first_read',       true);
  end if;

  select r.read_at into v_read_at
  from public.communication_recipients r
  where r.communication_id = p_communication_id
    and r.profile_id = v_uid;

  return jsonb_build_object(
    'communication_id', p_communication_id,
    'read_at',          v_read_at,
    'first_read',       false);
end;
$$;

revoke all on function public.mark_communication_read(uuid) from public, anon;
grant execute on function public.mark_communication_read(uuid) to authenticated;


-- ============================================================
-- SEZIONE 7 — Proiezione amministrativa (§10, §11, §19, §20)
-- ============================================================

/**
 * listSocietyCommunications (§19). Solo SENT della Società richiesta, nello
 * scope dell'actor (stessa regola di communication_admin_covers, calcolata
 * una volta per la pagina). Nessun unread, ultimo lettore o activity: la
 * Dashboard non è una Inbox. Ricerca su titolo e corpo, non sulle persone.
 * Senza la capability: 42501, così il client distingue il permesso negato
 * dalla lista vuota (§24).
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

  return jsonb_build_object('items', v_items, 'has_more', v_count > v_limit);
end;
$$;

revoke all on function public.fetch_society_communications(uuid, text, timestamptz, uuid, integer) from public, anon;
grant execute on function public.fetch_society_communications(uuid, text, timestamptz, uuid, integer) to authenticated;

/**
 * getSocietyCommunication (§20). Contenuto, allegati, ambito storico,
 * destinatari e — solo con `communications_reads_view` che copre l'avviso —
 * le letture come aggregato. Nessuna lista nominativa, nessun ultimo lettore
 * (§11, QA-057). Non scrive read_at, nemmeno se l'actor è destinatario (§17,
 * QA-028). La Società viene dal contenuto e deve coincidere con il contesto
 * Dashboard richiesto (QA-046).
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
  v_can_reads boolean;
  v_result    jsonb;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  if p_communication_id is null
     or not exists (
       select 1 from public.communications c
       where c.id = p_communication_id
         and c.sender_club_id = p_club_id
         and c.status = 'sent')
     or not public.communication_admin_covers(p_communication_id, 'communications_view')
     or not public.communication_is_delivered(p_communication_id) then
    raise exception 'COMMUNICATION_UNAVAILABLE' using errcode = 'P0002';
  end if;

  v_can_reads := public.communication_admin_covers(p_communication_id, 'communications_reads_view');

  select jsonb_build_object(
      'communication_id', c.id,
      'title',            c.title,
      'body',             c.body,
      'published_at',     c.published_at,
      'shareable',        c.shareable,
      'audience_label',   c.audience_label,
      'audience_kind',    c.audience_kind,
      'recipient_count',  counts.recipient_count,
      'read_count',       case when v_can_reads then counts.read_count end,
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
    select count(*)                                  as recipient_count,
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
-- SEZIONE 8 — Badge Messaggi e «Segna tutto come letto» (§17, §18)
-- ============================================================

/* Riemessa da 20261202090000 (ultima definizione). Unica differenza: le
   comunicazioni contano solo se SENT complete e disponibili per orologio
   server (§8, §18). Unità = communication_id non letto della PERSON; mai il
   read_count della Società né gli avvisi amministrati (QA-070). */
create or replace function public.fetch_messages_badge_count()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid           uuid := auth.uid();
  v_conversations integer;
  v_communications integer;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  select count(*)::integer into v_conversations
  from public.conversation_participants cp
  where cp.profile_id = v_uid
    and cp.archived_at is null
    and public.footme_conversation_attention_unread(cp.conversation_id, v_uid, 1) > 0;

  select count(*)::integer into v_communications
  from public.communication_recipients r
  join public.communications c on c.id = r.communication_id
  join public.clubs club on club.id = c.sender_club_id
  where r.profile_id = v_uid
    and r.read_at is null
    and r.available_at <= timezone('utc', now())
    and c.status = 'sent'
    and c.published_at is not null
    and btrim(c.title) <> ''
    and btrim(c.body) <> '';

  return jsonb_build_object(
    'conversation_units',  v_conversations,
    'communication_units', v_communications,
    'total',               v_conversations + v_communications);
end;
$$;

revoke all on function public.fetch_messages_badge_count() from public;
revoke execute on function public.fetch_messages_badge_count() from anon;
grant execute on function public.fetch_messages_badge_count() to authenticated;

/* Riemessa da 20261202090000 (ultima definizione). Unica differenza: non
   aggiorna più communication_recipients (decisione di Luigi, 2026-12-18):
   una comunicazione è letta solo quando viene aperta (§17). Il ritorno
   resta «righe cambiate» e ora conta solo le Chat. */
create or replace function public.mark_inbox_all_read()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid                  uuid := auth.uid();
  v_conversations_count  integer := 0;
  v_messages_count       integer := 0;
  v_conv                 uuid;
  v_res                  jsonb;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  for v_conv in
    select cp.conversation_id
    from public.conversation_participants cp
    where cp.profile_id = v_uid
      and not exists (
        select 1 from public.society_groups g
        where g.conversation_id = cp.conversation_id
          and (g.status = 'archived' or g.deleted_at is not null)
      )
  loop
    v_res := public.footme_conversation_advance_read(v_conv, v_uid, null);
    v_conversations_count := v_conversations_count + 1;
    v_messages_count := v_messages_count + (v_res ->> 'receipts')::integer;
  end loop;

  return v_conversations_count + v_messages_count;
end;
$$;

revoke all on function public.mark_inbox_all_read() from public;
revoke execute on function public.mark_inbox_all_read() from anon;
grant execute on function public.mark_inbox_all_read() to authenticated;


-- ============================================================
-- SEZIONE 9 — Catalogo permessi DAS-REV-14 (§10)
-- ============================================================

/* Whitelist delle chiavi: si estende quella attuale (stesso metodo di
   20261129090000), senza riscriverla a mano. */
do $$
declare
  v_tbl  text;
  v_con  text;
  v_def  text;
  v_keys text[];
  v_new  text;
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
    foreach v_new in array array['communications_view', 'communications_reads_view'] loop
      if not (v_new = any (v_keys)) then
        v_keys := v_keys || v_new;
      end if;
    end loop;
    execute format('alter table public.%I drop constraint %I', v_tbl, v_con);
    execute format('alter table public.%I add constraint %I check (permission_key = any (%L::text[]))',
                   v_tbl, v_con, v_keys);
  end loop;
end
$$;

/* Area nuova in coda (published_content = 11). Scope team: un admin di
   squadra vede gli avvisi che restano dentro le sue squadre. */
insert into public.club_permission_areas
  (id, label, description, sort_order, scope_kind, is_available) values
  ('communications', 'Comunicazioni', 'Avvisi inviati dalla società alle persone.', 12, 'team', true)
on conflict (id) do update
  set label        = excluded.label,
      description  = excluded.description,
      sort_order   = excluded.sort_order,
      scope_kind   = excluded.scope_kind,
      is_available = excluded.is_available;

insert into public.club_permission_controls
  (id, area_id, label, helper, bundle, requires, sort_order, is_available) values
  ('communications_read', 'communications', 'Visualizza comunicazioni', null,
     'view', array[]::text[], 1, true),
  ('communications_reads', 'communications', 'Vedi riepilogo letture',
     'Necessario per visualizzare le comunicazioni',
     'manage', array['communications_read'], 2, true)
on conflict (id) do update
  set area_id      = excluded.area_id,
      label        = excluded.label,
      helper       = excluded.helper,
      bundle       = excluded.bundle,
      requires     = excluded.requires,
      sort_order   = excluded.sort_order,
      is_available = excluded.is_available;

insert into public.club_permission_control_keys (control_id, permission_key) values
  ('communications_read',  'communications_view'),
  ('communications_reads', 'communications_reads_view')
on conflict do nothing;

insert into public.app_policy_settings (key, value, description)
values ('admin_permission_catalog_revision', to_jsonb(12),
  'DAS-REV-14 §7 — revisione della tassonomia aree/controlli/chiavi. Va incrementata da ogni migrazione che cambia il catalogo.')
on conflict (key) do update set value = to_jsonb(12);

/* Backfill (decisione di Luigi, 2026-12-18): il ruolo di sistema
   «Responsabile comunicazione» e chi ha `content_create` sull'intera Società.
   Si scrivono sia i ruoli (configurazione) sia le righe effettive, come in
   20261129090000: una riga effettiva senza la chiave nel suo ruolo andrebbe
   persa al primo ricalcolo del ruolo, senza una revoca. Perimetro Società. */
insert into public.club_admin_role_permissions (role_id, permission_key)
select role.id, k.key
from public.club_admin_roles role
cross join (values ('communications_view'), ('communications_reads_view')) as k(key)
where role.system_key = 'communication_manager'
   or exists (
     select 1 from public.club_admin_role_permissions rp
     where rp.role_id = role.id and rp.permission_key = 'content_create')
on conflict do nothing;

insert into public.club_member_permissions
  (club_id, profile_id, permission_key, team_id, granted_by_profile_id)
select perm.club_id, perm.profile_id, k.key, null, perm.granted_by_profile_id
from public.club_member_permissions perm
cross join (values ('communications_view'), ('communications_reads_view')) as k(key)
where perm.permission_key = 'content_create'
  and perm.team_id is null
on conflict do nothing;

/* Riscritta da 20261024090000 (ultima definizione): due righe in più per
   `communication_manager`, così anche le Società nuove nascono allineate al
   backfill. Nessun'altra differenza. */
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
    ('communication_manager', 'communications_reads_view')
  ) as perm(system_key, permission_key)
    on perm.system_key = role.system_key
  where role.club_id = new.id
    and role.is_system
  on conflict do nothing;

  return new;
end;
$$;

revoke all on function public.club_seed_admin_roles() from public;

/* Riscritta da 20261113090000 (ultima definizione) con
   `communications_view` e `communications_reads_view` in entrambe le
   whitelist. Nessun'altra differenza. */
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
      'communications_reads_view'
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
            'communications_reads_view'
          )
      ),
      array[]::text[]
    )
  end;
$$;

revoke all on function public.dashboard_club_capabilities(uuid) from public;
grant execute on function public.dashboard_club_capabilities(uuid) to authenticated;
