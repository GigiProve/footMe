# Mappa del codice — dove vive cosa

Aggiornata al 2026-11-07. Serve a orientarsi prima di aprire una task: qual è il
modulo canonico di un dominio, quali moduli sono legacy, e quali convenzioni
seguire dentro un modulo.

## Struttura

```
apps/mobile/
  app/                 route Expo Router — file sottili, nessuna logica
  src/features/<dom>/  dominio: screen, componenti, service, hook, tipi, test
  src/ui/              primitive condivise (AppText, Button, ContentModule, …)
  src/components/ui/   campi di form e layout condivisi (Screen, SelectField, …)
  src/theme/tokens.ts  token di design
  src/styles/          font e token derivati
  src/lib/             helper trasversali (supabase, query-client, analytics…)
supabase/migrations/   append-only, ~157 file
docs/                  questa documentazione
```

## Route → modulo

| Route | Modulo | Note |
| --- | --- | --- |
| `app/(auth)/*` | `features/auth` | welcome, sign-in, sign-up, forgot-password |
| `app/(onboarding)/profile.tsx` | `features/onboarding` | un solo entry point, rami per ruolo |
| `app/(tabs)/index.tsx` | `features/feed` | Home. HOM-13: Per te è una sessione server (`fetch_home_for_you_page`, cursore `feed_session_id` + `next_position`, `feed-session-presentation.ts`; il client non riordina, `feed-arrange.ts` resta solo dedup per `feed_unit_id`); Seguiti resta su `fetch_home_feed_page`. Moduli suggeriti per unit (`useFeedModuleRows`), primo accesso senza preferenze (`feed-intro-*`, `FeedPersonalizeModule`), eventi Feed su `record_feed_events` (coda `feed-events-*`, stessa meccanica di `content-events-*`; impression contenuti su `record_content_events` con `session_id` = `feed_session_id`). Preferenze del Feed (`feed-preferences-service`, `FeedPreferencesSheet`) rimosse |
| `app/content/insights/[type]/[id]` | `features/content-insights` | Dettagli e statistiche di un contenuto (HOM-05), fuori dalle tab; nello stesso modulo la coda eventi `content-events-*` che alimenta `record_content_events` |
| `app/post-compose/*` | `features/post-composer` | Composer Post (HOM-06.1); da HOM-06.2 anche bozze (`?draft_type=&draft_id=`), riga Pubblicazione e autosave server |
| `app/article-compose/*` | `features/article-editor` | Articolo (HOM-06.2): selector modalità, editor canonico (native e imported_text), Collega da un link, Incolla un articolo, Anteprima, `open` per ref. Documento strutturato in `article-document.ts` (mai HTML), parser degli appunti in `article-paste.ts`, renderer unico `ArticleDocumentView` usato anche dal dettaglio. Il composer Media legacy (`MediaPostComposer`) non è più raggiungibile |
| `app/drafts` | `features/publishing` | Bozze e programmati (HOM-06.2), fuori dalle tab. Modulo condiviso Post + Articolo: launcher «+» (`fetch_content_launcher`, `CreateContentSheet`), scheduler unico (`PublicationSheet`), autosave (`use-autosave`, CAS su `content_version`), comandi di lifecycle. Bozze e programmati sono STATI delle righe esistenti (`draft/scheduled/publishing/failed`), worker SQL `run_scheduled_content_sweep` via pg_cron |
| `app/(tabs)/cerca.tsx`, `app/search/*` | `features/search` | profili, società, posizioni, media |
| `app/(tabs)/dashboard/*` | `features/dashboard` | area più grande del repo |
| `app/(tabs)/messages.tsx`, `app/messages/*` | `features/messaging` | Core unico DIRECT + GROUP (MES-04 non esiste ancora). **DAS-REV-34**: stato personale owner-only in `conversation_actor_states` (mute legato al periodo, registro idempotente `conversation_mute_operations`), lettura per sequence (`last_read_seq`, `acknowledge_conversation_read` con periodo per i GROUP), badge tab = aggregato server `fetch_messages_badge_count` (conversazioni con unread + comunicazioni; GROUP archiviati esclusi). Mute in `messaging/mute/` (sheet condiviso: Info gruppo da origin Messaggi, menu ⋯ DIRECT). Chat visibile in `visible-conversation.ts` (soppressione push in primo piano). Fallback revoca/eliminazione su `app/messages/unavailable?reason=`; resolver server `resolve_conversation_target`. **DAS-REV-35**: timeline paginata keyset su `seq` (`fetch_conversation_messages_page`, `useInfiniteQuery` sulla stessa chiave, unione in `conversation-timeline-presentation.ts`; `get_conversation_messages` resta solo per compatibilità); in Inbox i SYSTEM_EVENT non fanno preview né ordinamento ma restano nel cutoff di lettura `max_seq`; riga GROUP «Gruppo · ora» |
| `app/(tabs)/profile/*`, `app/profile/*` | `features/profiles` | master profile + hub di modifica per ruolo |
| `app/comunicazioni/*`, `app/(tabs)/dashboard/communications/*`, `app/society-communications/*`, `app/communication-compose/*` | `features/communications` | Comunicazioni Società → PERSON (DAS-REV-36), dominio distinto da Conversation/Message/Notification. Contenuto unico in `communications` (`status` draft/scheduled/sent, `published_at`, `shareable`, ambito strutturato `audience_kind` + `communication_audience_teams`; `audience_label` solo display); snapshot storico `communication_recipients` (PK comunicazione+persona, `available_at`, `read_at` monotono da trigger); allegati `communication_attachments` + bucket privato `communication-attachments` (policy Storage che risolve la parent). Tabelle senza SELECT diretta: si legge dalle RPC di proiezione `fetch_communications` / `fetch_communication_detail` (destinatario) e `fetch_society_communications` / `fetch_society_communication_detail` (capability `communications_view`, Letture con `communications_reads_view`, scope di squadra solo su avvisi `teams` interamente coperti). Prima lettura solo da `mark_communication_read` chiamata dal dettaglio a fuoco (`use-communication-read-ack.ts`); «Segna tutto come letto» non tocca le Comunicazioni. Badge e counter tab = `fetch_messages_badge_count` (`fetchMessagesAttention`). Inbox = tab Comunicazioni di Messaggi (`CommunicationsInboxPane`); Centro nella Dashboard Società (modulo «Messaggi e comunicazioni»). Composer (DAS-REV-37, `features/communications/compose`): una route per Dashboard e Messaggi (`?origin=` solo contesto), capability `communications_send`; Società da `fetch_communication_publisher_societies`, squadre/limiti da `fetch_communication_compose_context`, persone da `search_communication_people`; un solo resolver server `communication_audience_resolve` (eleggibilità = `society_group_person_eligible` di DAS-REV-21/32) per `resolve_communication_audience_preview` e `send_communication` (atomico, lock FOR SHARE su permessi/incarichi/squadre, token di conferma legato al set, ricevute idempotenti `communication_send_operations`, esito recuperabile con `fetch_communication_send_result`); upload in `communication_upload_assets` via `register_communication_attachment`. **DAS-REV-38**: Stato lettura nominativo `fetch_society_communication_reads` (stesso guard all-or-nothing con `communications_reads_view`, keyset per sezione, ricerca solo nello snapshot; route `app/society-communications/reads/[id]`); la Communication è il tipo `communication` del framework HOM-09 (`send_content_share`, card in chat, shared view dal messaggio `open_shared_communication`, sorgente solo SENT+shareable+disponibile e mittente destinatario); link pubblico = token opaco in `communication_public_links` (`get_communication_public_link`, anon `fetch_public_communication`, in app `open_communication_link` o anon senza sessione; allegati pubblici solo via Edge Function `communication-attachment`, che chiama `resolve_public_communication_attachment` col service role e firma 60 s: il bucket non ha policy anon); pagina web in `communications/landing/` (handler Fetch API come la landing eventi, non deployato: dominio/hosting/universal link e deploy della Edge Function sono gate di rilascio). **DAS-REV-39**: una sola riga per tutto il lifecycle (`version` per il CAS, `schedule_revision` = generazione del job, `failure_code` su una SCHEDULED, tombstone `deleted_at`, colonna generata `sort_at` per il Centro). Bozze e programmate solo per chi ha `communications_send` su tutta la Società (`communication_actor_can_draft`); l'admin di squadra resta sul composer locale della 37. RPC `save_communication_draft` / `fetch_communication_editor` / `delete_communication` / `schedule_communication` (data e ora locali + fuso della Società, ora legale lato server) / `return_communication_to_draft` / `preview_communication_send` / `send_communication_now` / `duplicate_communication` / `fetch_communication_post_prefill`; Centro `fetch_society_communications(club, status, query, cursor_at, cursor_id, limit)`. Pipeline unica `communication_publish_core` (USER con token di conferma, SCHEDULER con definizione dinamica) usata anche da `send_communication`; worker `run_scheduled_communication_sweep` su pg_cron `communication-scheduled-send`. Failure → alert HOM-14 `communication_schedule_failed` (categoria Sistema, target `communication`, deduplicato per generazione, visibile solo ai gestori correnti). Push destinatari = kind `communication` della coda unica (mai all'actor, preferenze Messaggi/anteprima, dead-letter `communication_push`). Allegati come riferimenti condivisi (`communication_attachments.asset_id`, path non più unico). La Società proprietaria può condividere (shareable=true) e creare un Post dalla Communication (`content_create`; composer Post `?mode=communication`, prefill dal server). Client in `features/communications/lifecycle/` (saver con CAS e replay, sheet Programma nel fuso dichiarato, dettaglio programmata, Duplica); share admin in `communications/share/`; alert e push tap in `features/notifications` |
| `app/notifications.tsx`, `app/notification-preferences.tsx` | `features/notifications` | Centro unico HOM-14. **DAS-REV-34**: target `conversation` (5 notifiche strutturali dei gruppi, categoria Attività, prodotte da trigger sui periodi), push chat/lifecycle sulla stessa coda `notification_push_deliveries` (`kind`, decisione storica del mute, `threadId` = conversazione), dead-letter `messaging_effect_dead_letters` con replay; preferenze globali `push_messages` / `message_preview` |
| `app/position*/`, `app/society-position/*` | `features/dashboard/positions` | centro, composer, manage |
| `app/(tabs)/dashboard/my-applications/*` | `features/applications` | candidature inviate (lato persona); `app/applications/*` resta come redirect per i deep link già inviati |
| `app/(tabs)/dashboard/events/index`, `app/event-compose/*` | `features/dashboard/events` | Centro Provini, stage e open day (sezioni In programma/Bozze/Storico con cursore per sezione) e wizard a tre step su una sola route (DAS-REV-28); dominio `selection_events` unico per i tre tipi |
| `app/(tabs)/dashboard/events/[eventId]`, `.../events/request/[participationId]`, `app/event/[publicId]` | `features/dashboard/events/{detail,requests,link}` | Dettaglio canonico con proiezioni pubblica/personale/gestionale, iscrizione e ritiro della persona, decisione manuale della Società, link pubblico in app con ritorno dopo login (DAS-REV-29); partecipazioni in `selection_event_participations` (una per persona ed evento), matrice di disponibilità calcolata dal server in `selection_event_availability` |
| `app/(tabs)/dashboard/events/participants/[eventId]`, `app/event-invite/*` | `features/dashboard/events/{participants,invite}` | Centro Partecipanti a filtro singolo (sette filtri, count e cursore dal server), inviti diretti dal dettaglio o dal profilo con Shortlist come sorgente, accetta/rifiuta del destinatario nel dettaglio, revoca e rimozione (DAS-REV-30); stessa riga `selection_event_participations` con stati INVITED/DECLINED/REVOKED/REMOVED e generazione dell'invito; la preview richieste della 29 è sostituita dal riepilogo a tre righe |
| landing web dell'evento | `features/dashboard/events/landing` | Renderer HTML server-side puro (Fetch API, nessun React) e handler `/event/<public_id>` per un runtime edge qualunque; non è deployato: dominio, hosting e associazioni app sono gate di rilascio (DAS-REV-29) |
| `app/(tabs)/dashboard/groups/*`, `app/group-compose/*` | `features/dashboard/groups` | Centro Gruppi (proiezione amministrativa, ordine Squadre canonico poi Società, ricerca sul nome), dettaglio amministrativo con «Apri conversazione» solo per i partecipanti, wizard a tre step condiviso da Dashboard e Messaggi (DAS-REV-32). Un gruppo è **una** `conversations` di tipo `group` + metadata 1:1 in `society_groups`; ruolo ADMIN/MEMBER su `conversation_participants.member_role`; create atomica `create_society_group` con ricevuta idempotente; avatar privato in `society-group-avatars`. **DAS-REV-33**: gestione e lifecycle in `features/dashboard/groups/manage/` (Info gruppo unica per Messaggi e Dashboard su `app/group-info/[conversationId]?origin=…`, fuori dalle tab; Persone, Aggiungi, Successione; `ArchivedGroupsScreen` su `groups/archived`). Capability calcolate dal server (`society_group_caps`, chiavi Società `groups_manage`/`groups_delete`). `conversation_participants` = membership corrente, storia in `society_group_membership_periods` (chiusa; il client legge solo `society_group_member_access`), finestra di lettura `messages.seq >= access_from_seq`, `message_kind = 'system_event'` scritto solo dal server, tombstone `society_groups.deleted_at`, cessazione automatica al commit quando cade l'ultimo titolo (`society_group_person_maintains`) |
| `app/(tabs)/dashboard/shortlist/*` | `features/dashboard/shortlist` | centro, pool di Position con filtri, scheda «Profilo in shortlist» ed editor di valutazione (DAS-REV-24/25); pool condiviso in `use-shortlist-pool` + `ShortlistPoolList` |
| `app/(tabs)/dashboard/shortlist/list/[listId]`, `app/shortlist/recovery/*` | `features/dashboard/shortlist/custom` | Liste personalizzate: dettaglio, Gestisci lista, Gestisci accesso, Modifica lista con impatto ambito, Elimina, recupero amministrativo del proprietario (DAS-REV-27) |
| stella sul profilo (`app/profile/[id]`) | `features/dashboard/shortlist/profile` | selector Position/CUSTOM, riepilogo membership, azioni, crea e aggiungi, recupero (DAS-REV-26); il form CUSTOM canonico resta `features/shortlist/components/CreateListModal` |
| `app/shortlist/*` | `features/shortlist` | flusso RET-07 ancora usato da Cerca; il profilo usa il flusso DAS-REV-26; `index` e `[listId]` reindirizzano alla tab Dashboard (DAS-REV-27); il form CUSTOM canonico `CreateListModal` vive qui |
| `app/club-*`, `app/team-*`, `app/society-admin/*` | `features/clubs`, `features/teams` | |
| `app/role-link/*` | `features/role-link` | collegamento persona–società |
| `app/representation/*`, `app/assistito-invite/*` | `features/relationships` | procuratore ↔ assistito |
| `app/invite/*`, `app/invitation/*`, `app/*-invite/*` | `features/dashboard/invites`, `.../join-links` | |
| `app/saved/*`, `app/following/*` | `features/saved`, `features/following` | Saved Center (HOM-07): Contenuti \| Profili \| Società (squadre incluse) \| Posizioni su `list_saved`, scrittura unica `set_saved`. Lo stato «salvato» di OGNI superficie (Feed, dettaglio, Cerca, profilo, Posizioni) vive in `saved-store.ts`, store normalizzato per target con regola di freschezza (`fetchedAt`): nessuna copia per schermata |
| `app/likes/[type]/[id]` | `features/likes`, `features/interactions` | Lista Mi piace (HOM-07). Il Like è dell'identità di interazione (persona, Società, Media) in un'unica tabella `content_likes`; l'identità in Home è derivata senza selettore dall'ultima Dashboard (`use-interaction-identity`). Conteggi e stato in `like-store.ts`, stessa regola di freschezza dei Salvati |
| `app/content/*` | `features/content` | contenuti e tag |
| `app/content/[type]/[id]` (sezione Commenti) | `features/comments`, `features/feed/components/{ProfilePostDetail,PostOrEditorialDetail}`, `detail/ContentDetailFrame` | Commenti e Risposte (HOM-08) dentro il detail del contenuto, nessuna schermata a parte. Un solo dominio `content_comments` per tutti i tipi (le 5 tabelle legacy sono state migrate e rimosse), solo RPC. Integrazione unica: `useCommentsController` + `CommentsSection` (nello ScrollView) + `CommentComposerBar` (sticky) + `CommentsOverlays`; `?focus=comments\|composer` dalla cella Commenta. Post di persona, Società e Media nel detail canonico «← Post» (`fetch_post_detail`); Articolo/Video con `ContentActionRow`. Entità in `comment-store.ts`, conteggi in `comment-count-store.ts` (regola di freschezza HOM-07, seminati da Feed, card profilo via `fetch_comment_counts`, contesto); Like ai commenti = `content_likes` con tipo `comment`; mention da `post-composer/use-mention-autocomplete.ts` (core condiviso col composer Post); eventi Notifiche nell'outbox `content_comment_events` (nessuna UI) |
| pannello Condividi (nessuna route) | `features/share`, `messaging/components/ContentReferenceCard` | Condivisione contenuti (HOM-09). `useContentShare(origin)` montato dalla superficie d'origine (Feed, dettaglio Post, dettaglio Articolo/Video): `BottomSheet` + Modal a schermo intero sopra l'origine, che resta montata (niente navigazione, scroll preservato). Invio interno = messaggio `content_reference` (testo facoltativo + riferimento + snapshot costruito dal server) solo via `send_content_share` batch idempotente (`share_batch_id`, `delivery_key` per destinazione, esito per destinazione, retry dei soli falliti); ricerca unica `search_share_recipients` (cursore, dedup DIRECT/persona; Società = DIRECT col titolare, Media = DIRECT col profilo). Card in chat rivalidata per lettore in `get_conversation_messages` (`content_available`). Copia link/share sheet esterno con URL da `EXPO_PUBLIC_CONTENT_WEB_ORIGIN` o fallback `footme://`; metrica Condivisioni in `content_share_actions` (chiusa), letta da `fetch_content_insights` |
| riga «Repost» del pannello Condividi, `app/post-compose?mode=repost`, riga del reposter e card incorporata nel Feed (nessuna route propria) | `features/repost` | Repost (HOM-10). Una sola funzione per l'utente; il composer è il Post (`features/post-composer`) aperto con una **reference** (`?mode=repost&refType=&refId=`), non un editor nuovo. Body normalizzato (§62, invisibili inclusi): vuoto → Simple Repost `repost_content` (ottimistico, nessuna bozza, nessun `post_id`); significativo → `submit_content` con `reference: {content_type, content_id}` (bozze, programmazione, idempotenza di HOM-06.2). `fetch_repost_state` dà ripostabilità, identità con `can_repost` e snapshot dell'originale; `remove_repost` idempotente. Regole del composer in `repost-composer-presentation.ts` (importata da `composer-presentation`, solo tipi nell'altra direzione). Feed: `data.repost` → `ReposterRow` in `FeedItemHeader` (vale per Post/Articolo/Video), `data.reference` → `RepostEmbeddedCard` (su `SharePreviewCard` di HOM-09, un solo livello, nessuna action row). Il Simple Repost non ha engagement proprio e il suo `item.id` è `repost:<tipo>:<id>`: per cercare l'elemento usare `payload.postId` + `contentType`. Eventi di dominio in tabella chiusa lato server (nessuna UI Notifiche) |
| voci HOM-11 del menu ••• (Feed, dettaglio Post, commenti), `app/report/[targetType]/[id]` (fuori dalle tab) | `features/feed-feedback`, `features/moderation`, `features/following` (unfollow da contenuto), `feed/content-feedback-actions.ts` | Segnalazioni e Feedback (HOM-11). Tre domini senza cascate: **Non mi interessa** (`feed_not_interested`, RPC `mark_content_not_interested`/`set_not_interested_reason`/`undo_not_interested`, motivi da `fetch_feed_feedback_reasons`; solo origin `HOME_PER_TE` — whitelist server `footme_not_interested_origins()`; escluso da Per te, non da Seguiti; placeholder di sessione `hidden-content-store`), **Non seguire** (Follow globale esistente, nessuna tabella nuova; Toast con Annulla; Seguiti ripulito, Per te no; store di sessione riconciliato col dato server più nuovo), **Segnala** (`moderation_reports` + `moderation_report_categories` server-driven, `create_moderation_report` idempotente per `operation_key`, snapshot server-side, reporter = `auth.uid()`, identità Home solo metadata; tabelle chiuse ai client, nessuna «Le mie segnalazioni»). Payload: `viewer_follows_author`, `viewer_has_reported`, `capabilities.can_report` in `footme_post_payloads` e `footme_comment_cards`, `can_mark_not_interested` solo nelle righe Feed. CONTENT segnalato escluso dal Feed del reporter; COMMENT segnalato resta come «Commento segnalato». Le vecchie `club_reports`/`content_tag_reports`/`conversation_reports` sono domini stretti, non toccati |
| «Blocca {nome}» nel menu ••• del profilo (persona/media/fan e Società), chat DIRECT, `app/blocked-profiles.tsx` (Impostazioni → Privacy e sicurezza) | `features/blocking` | Blocca / Sblocca (HOM-12). **Un solo core**: `user_blocks` evoluta in `identity_blocks` (coppia orientata di identità person/society/media, `status` + `removed_at`, un solo attivo per coppia), `user_blocks` resta come **vista di compatibilità** (solo coppie person/media attive) per le ~35 funzioni che la leggono. RPC `block_identity` (idempotente, tronca i Follow nei due versi e li archivia in `identity_block_severed_follows`, mai ripristinati), `unblock_identity` (solo il blocker), `fetch_profile_availability` (cancello di profilo/club/posizione: `available`/`blocked_by_me`/`unavailable`, mai il motivo), `fetch_blocked_identities`. Blocco «come Società» solo con la chiave di catalogo `can_block_identity` (area `identity_safety`; titolare implicito, admin solo esplicito). Letture (Feed, Cerca, mention, share, suggerimenti, Like, commenti) filtrano lato server con l'identità personale dell'account (regola V1); nessuna propagazione Società ↔ titolare. Chat: storia intatta, `can_send` in meta/inbox, invio rifiutato con 42501. Profilo persona: cancello RPC prima del caricamento, RLS di `profiles` invariata. `block_user`/`unblock_user` sono wrapper deprecati |
| `app/(admin)/*` | `features/admin` | pannello interno |

### Moduli legacy — non costruirci sopra

`features/discovery`, `features/networking`, `features/recruiting`,
`features/home`, e le route `app/(tabs)/network.tsx` e
`app/(tabs)/announcements.tsx` (registrate con `href: null`, quindi fuori dalla
tab bar). La bottom nav attuale è **Home | Cerca | Dashboard | Messaggi | Profilo**.
Il dominio canonico della rete è `features/network`, quello del feed `features/feed`,
quello della ricerca `features/search`.

## Convenzioni dentro un modulo

I moduli recenti (Dashboard, role-link, teams, positions) seguono tutti lo
stesso schema. Replicalo invece di inventare:

| File | Ruolo |
| --- | --- |
| `<nome>-service.ts` | accesso dati: chiamate RPC/PostgREST e mapping riga → modello |
| `<nome>-types.ts` | tipi del dominio |
| `<nome>-presentation.ts` | derivazioni pure per la UI (etichette, stati, raggruppamenti) — qui va la logica testabile |
| `<nome>-keys.ts` | query key React Query, con tutte le dimensioni che la cache deve distinguere |
| `<nome>-routes.ts` | costruzione delle destinazioni: una sola definizione per schermata |
| `<nome>-analytics.ts` | eventi |
| `operation-key.ts` | chiave di idempotenza dei comandi (nonce + impronta del payload) |
| `components/` | componenti del dominio |
| `compose/`, `manage/`, `detail/` | sottoflussi, ciascuno con i propri file omonimi |
| `*.test.ts(x)` | accanto al file che coprono |

Due abitudini da conservare:

- **la logica derivabile sta in `-presentation.ts`**, non nella screen: è ciò
  che rende i test possibili senza render;
- **i file hanno un commento di testa** che cita il paragrafo della task che
  giustifica la scelta (`§24`, `§15`…). Scrivilo anche tu: è il modo in cui
  questo repository tiene traccia del *perché*.

## UI condivisa

**Primitive** — `src/ui/index.ts` esporta: `AppText`, `Button`, `Badge`,
`Card`, `ContentModule`, `SectionCard`, `TabBar`, `SearchField`, `Input`,
`Checkbox`, `Radio`, `Toggle`, `Avatar`, `Divider`, `EmptyState`, `Skeleton`,
`ListItem`, `StatCard`, `ActionSheet`, `BottomSheet`, `ConfirmModal`,
`ModalHeader`, `ScreenHeader`, `TopBar`, `Toast`, `NotificationBadge`,
`HeaderBell`, `icons`. La sidebar sta in `src/ui/sidebar` con un index proprio.

**Campi e layout condivisi** — `src/components/ui`: `Screen`,
`KeyboardAwareForm`, `KeyboardAwareScrollView`, `SelectField`,
`MultiSelectField`, `DatePickerField`, `WheelPickerField`,
`MediaPickerField`, `PhoneInputWithCountryCode`,
`NationalityAutocompleteInput`, `ResidenceCityInput`, i selector di
disponibilità per regione/provincia, e i preview media/video.

**`EditModalShell`** vive in `src/features/profiles/edit-modals/` ma è usata
ben oltre i profili (clubs, content, shortlist): è il guscio standard per la
modifica a schermo intero di una sezione.

Regole di design: [`mobile-ux-ui-guidelines.md`](./mobile-ux-ui-guidelines.md),
[`mobile-button-system.md`](./mobile-button-system.md) e la sezione «Design
system» di `.claude/CLAUDE.md`.

## Database

157 migrazioni in `supabase/migrations`, nome
`YYYYMMDDHHMMSS_<slug>.sql`, **append-only**. Le migrazioni recenti si aprono
con un commento lungo che spiega cosa mancava, quale regola della task lo
chiedeva e perché la soluzione è quella: è la documentazione di dominio più
aggiornata che esiste nel repository.

`docs/database-schema.md` descrive solo il primo slice del marzo 2026 ed è
superato. Per sapere com'è fatto un dominio oggi: parti dalla migrazione più
recente che lo nomina.

Trappole note e ricorrenti sono in
[`verification-playbook.md`](./verification-playbook.md#trappole-ricorrenti-sul-database).
