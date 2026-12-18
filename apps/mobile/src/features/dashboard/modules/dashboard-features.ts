/**
 * Disponibilità reale delle destinazioni della Dashboard.
 *
 * §4 della task: «Se una funzione di destinazione è già disponibile, integra
 * il percorso reale. Se è prevista ma non implementata, registra il blocco e
 * il pack responsabile, implementa il contratto di integrazione e mantieni la
 * funzione non disponibile nella composizione di produzione tramite
 * configurazione.»
 *
 * Questo file è quella configurazione. Un modulo con `available: false` non
 * viene composto in produzione: non diventa una CTA morta, una schermata
 * "Prossimamente" o un dato finto. Il contratto esiste già (tipi, adapter,
 * colonne nella RPC), così il pack competente deve solo invertire il flag.
 *
 * Ogni voce falsa dichiara **perché** è falsa e **chi** la risolve: un flag
 * senza quelle due informazioni diventa debito invisibile.
 */

export type DashboardFeatureKey =
  | "personal_applications"
  | "personal_availability"
  | "personal_event_registrations"
  | "personal_profile_requirements"
  | "personal_recent_updates"
  | "personal_saved_positions"
  | "society_applications"
  | "society_content_create"
  | "society_drafts"
  | "society_groups"
  | "society_article_composer"
  | "society_invites"
  | "society_join_links"
  | "society_management_areas"
  | "society_positions"
  | "society_recent_content"
  | "society_scheduled_content"
  | "society_seasons"
  | "society_selection_event_detail"
  | "society_selection_events"
  | "society_team_detail"
  | "society_team_group"
  | "society_teams";

type FeatureConfig = {
  available: boolean;
  /** Perché non è disponibile, e quale pack la rende tale. Vuoto se available. */
  blockedReason?: string;
  owner?: string;
};

export const DASHBOARD_FEATURES: Record<DashboardFeatureKey, FeatureConfig> = {
  // ── Disponibili: la destinazione esiste e funziona oggi ────────────────
  personal_applications: { available: true },
  personal_saved_positions: { available: true },
  personal_availability: { available: true },
  personal_profile_requirements: { available: true },
  personal_recent_updates: { available: true },
  society_positions: { available: true },
  society_applications: { available: true },
  society_teams: { available: true },
  society_drafts: { available: true },
  society_recent_content: { available: true },
  society_content_create: { available: true },
  society_management_areas: { available: true },
  /**
   * DAS-REV-10: il Centro Stagioni e storico esiste
   * (`app/(tabs)/dashboard/seasons`), con preparazione, configurazione della
   * corrente, correzione e inserimento dello storico, disattivazione e
   * riattivazione su dati e permessi reali.
   */
  society_seasons: { available: true },
  /**
   * DAS-REV-28: Centro Provini, stage e open day e wizard di creazione.
   * Entrambi esistono e funzionano su dati reali; la riga in «Aree di
   * gestione» si accende con questo flag e con `selection_events_view`.
   */
  society_selection_events: { available: true },
  /**
   * DAS-REV-32: Centro Gruppi, dettaglio amministrativo e wizard di
   * creazione esistono su dati reali. Anche la riga Comunicazioni del modulo
   * «Messaggi e comunicazioni» (DAS-REV-36) dipende da questo modulo e dalla
   * propria capability; il composer Comunicazioni (DAS-REV-37) non esiste e
   * nessuna sua CTA viene disegnata.
   */
  society_groups: { available: true },
  /**
   * DAS-REV-19: il centro "Inviti e richieste" esiste
   * (`app/(tabs)/dashboard/invites`), con le due tab, il filtro
   * multiselezione, il composer a tre passi, il dettaglio dell'invito
   * inviato e l'annullamento del pending, su dati e permessi reali.
   *
   * `requiresOwner` è caduto con la route legacy: il gate è ora sulle
   * capability `invites_view` / `member_requests_view`.
   */
  society_invites: { available: true },
  /**
   * DAS-REV-20: il centro "Link di invito" esiste
   * (`app/(tabs)/dashboard/join-links`), con le due tab, il composer, la
   * landing pubblica, il percorso del destinatario, la gestione di scadenza
   * e limite, la disattivazione e la rimozione del singolo incarico.
   *
   * §44: «capability/feature flag e API devono impedire di distribuire link
   * che il percorso destinatario non sa ancora completare». Il flag è vero
   * perché entrambe le metà esistono: emettere e riscattare.
   */
  society_join_links: { available: true },
  /**
   * DAS-REV-09: il dettaglio operativo della squadra esiste
   * (`app/(tabs)/dashboard/team/[teamId]`), con header, Organico, Posizioni,
   * Candidature e Inviti su dati e permessi reali.
   *
   * Da qui in poi la riga del Centro Squadre e la preview della Dashboard
   * Società aprono **lo stesso** dettaglio, non più il form di modifica.
   */
  society_team_detail: { available: true },

  // ── Non disponibili: contratto pronto, dominio assente ─────────────────
  /**
   * DAS-REV-03 §16: «Se provini o registrazioni non sono ancora disponibili
   * nel progetto: mantenere dichiarata l'integrazione; proteggerne la
   * disponibilità con il meccanismo esistente; non mostrare CTA non
   * funzionanti in produzione.»
   *
   * `dashboard_position_action_state` conosce già l'action type `register` nel
   * suo vocabolario e non lo emette mai: non esiste un Event con iscrizione.
   * Le scadenze promosse oggi sono quindi solo quelle delle Posizioni con
   * `application_deadline_at`, e nessuna CTA "Iscriviti" viene disegnata.
   */
  personal_event_registrations: {
    available: false,
    blockedReason:
      "Il dominio Eventi/provini non esiste: nessuna tabella di evento, " +
      "nessuna iscrizione, nessun termine di registrazione. La scadenza " +
      "promossa resta quella della Posizione (application_deadline_at) e " +
      "l'action type 'register' non viene mai emesso.",
    owner: "Pack Eventi (DAS-REV-28–31)",
  },
  /**
   * DAS-REV-28 §23: «Tap su evento operativo/storico usa il dettaglio
   * canonico quando disponibile … Non creare un dettaglio fittizio come
   * soluzione temporanea.» Le righe In programma e Storico restano senza
   * tap e senza chevron finché questo flag è spento; le Bozze aprono il
   * wizard, che esiste.
   */
  society_selection_event_detail: {
    /* DAS-REV-29: dettaglio canonico, condivisione, preview delle richieste
       e decisione manuale esistono. La gestione completa dei partecipanti
       resta della 30, che riusa la stessa route e gli stessi comandi. */
    available: true,
    owner: "Pack Eventi (DAS-REV-29)",
  },
  society_scheduled_content: {
    available: false,
    blockedReason:
      "club_media_posts.status ammette solo draft/published/archived: non " +
      "esiste uno stato 'scheduled' né un istante di pubblicazione futura. " +
      "La colonna scheduled_count della RPC resta null finché non esiste.",
    owner: "Pack editoriale Società (HOM)",
  },
  /**
   * DAS-REV-09 §17: il "Gruppo squadra" **non esiste come dominio**.
   *
   * `conversations` (20260309000000, estesa da 20260718090000 con
   * `conversation_type in ('direct','group')`, `title`, `avatar_url`) non ha
   * alcuna colonna verso `club_teams`, non esiste una tabella ponte, non
   * esiste una RPC di creazione e nessuna schermata dell'app crea un gruppo:
   * l'unico esistente è quello del seed demo, legato a una squadra soltanto
   * dal testo del titolo.
   *
   * §3 colloca «gestione completa di Gruppi, partecipanti e messaggistica»
   * fuori perimetro, quindi il pack si ferma al contratto: le colonne
   * `group_*` di `fetch_team_detail`, il tipo nell'adapter e la riga
   * `TeamGroupRow` esistono e sono testate, ma `group_supported` è `false` e
   * il modulo non viene composto — nessuna CTA senza destinazione (§35).
   */
  society_team_group: {
    available: false,
    blockedReason:
      "Il dominio Messaggi non conosce le squadre: conversations non ha " +
      "club_team_id né tabella ponte, non esiste una RPC di creazione gruppo " +
      "e nessuna schermata crea gruppi. Servono una colonna (o tabella " +
      "ponte), una creazione idempotente, la sincronizzazione dei " +
      "partecipanti da club_members e un punto di ingresso in Messaggi.",
    owner: "Pack Messaggi — gruppi operativi (non assegnato)",
  },
  society_article_composer: {
    available: false,
    blockedReason:
      "club_media_posts.kind ammette highlights/interview/market/statement/" +
      "training/event: il dominio editoriale della Società non distingue POST " +
      "da ARTICLE e ha un solo composer. Due pulsanti porterebbero alla stessa " +
      "destinazione, quindi §11 ne mostra uno finché HOM-06.1/06.2 non " +
      "introducono le due tipologie.",
    owner: "HOM-06.1 / HOM-06.2 — pack editoriale",
  },
};

export function isFeatureAvailable(key: DashboardFeatureKey): boolean {
  return DASHBOARD_FEATURES[key]?.available ?? false;
}

/** Elenco dei blocchi attivi, per la diagnostica e la consegna del pack. */
export function listBlockedFeatures(): {
  key: DashboardFeatureKey;
  owner: string;
  reason: string;
}[] {
  return (
    Object.entries(DASHBOARD_FEATURES) as [DashboardFeatureKey, FeatureConfig][]
  )
    .filter(([, config]) => !config.available)
    .map(([key, config]) => ({
      key,
      owner: config.owner ?? "non assegnato",
      reason: config.blockedReason ?? "non documentato",
    }));
}
