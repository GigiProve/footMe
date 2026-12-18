/**
 * Modello di identità e capability della Foundation Dashboard (DAS-REV-01).
 *
 * Tre concetti che il prodotto teneva confusi in un solo `profile.role`:
 *
 *   · **actor**            la persona autenticata che usa l'app;
 *   · **Dashboard Identity** il soggetto di cui sta gestendo le attività;
 *   · **capability/scope** ciò che quell'actor può fare per quella identità.
 *
 * Il `kind` è il tipo canonico PERSON / SOCIETY / MEDIA richiesto dal Common
 * Contract. Non è un rename di `app_role`: la mappatura vive nel database
 * (`fetch_dashboard_identities`) e l'enum resta quello che è.
 */

export type DashboardIdentityKind = "person" | "society" | "media";

/**
 * Chiavi di capability leggibili dalla Dashboard. Devono restare allineate al
 * CHECK di `club_member_permissions` (20261012090000_dashboard_foundation.sql,
 * esteso da 20261018090000_dashboard_society_overview.sql): una chiave che il
 * database non accetta non potrà mai essere concessa.
 */
export const DASHBOARD_CAPABILITIES = [
  "dashboard_view",
  "positions_view",
  "positions_create",
  // DAS-REV-15 §9: il controllo "Crea e gestisci posizioni" del catalogo
  // DAS-REV-14 concede **due** chiavi, e questa mancava qui pur essendo nel
  // CHECK SQL e nell'array dell'owner. Un ruolo che concedesse solo questa
  // sarebbe risultato senza poteri sulle Posizioni, in silenzio.
  "society_manage_positions",
  "applications_view",
  "teams_view",
  "content_view",
  "content_create",
  "invites_create",
  // DAS-REV-07 §14: leggere lo stato degli inviti non è spedirne. Un
  // amministratore può sapere a che punto è l'organico senza poter invitare.
  "invites_view",
  // DAS-REV-19 §8: annullare un pending altrui e leggere le richieste
  // ricevute sono due facoltà che §8 vieta di dedurre da un generico
  // Gestisci — e dalle quali dipendono due controlli distinti del Centro.
  "invites_cancel",
  "member_requests_view",
  // DAS-REV-07 §16: la riga "Shortlist" di Aree di gestione si decide con la
  // chiave del dominio Shortlist, che esiste dal 20260717090000, non con una
  // regola nuova inventata nella Dashboard.
  "shortlist_view",
  // DAS-REV-24 §5: «Distinguere almeno le capacità equivalenti a consultare,
  // creare liste personalizzate, aggiungere profili, scrivere note interne,
  // modificare valutazione/priorità e rimuovere profili.» Le altre cinque
  // chiavi esistono nel CHECK e nel catalogo DAS-REV-14 dal 20260717090000,
  // ma qui ne compariva una sola: un ruolo che concedesse soltanto
  // shortlist_add_profiles risultava senza poteri alla Dashboard, in
  // silenzio — lo stesso bug che DAS-REV-15 aveva corretto per
  // society_manage_positions.
  "shortlist_create_lists",
  "shortlist_add_profiles",
  "shortlist_add_notes",
  "shortlist_edit_status",
  "shortlist_remove_profiles",
  // DAS-REV-08 §5: quattro capability distinte sulle Squadre. Consultare non
  // è creare, e leggere i conteggi dell'organico è una terza cosa ancora —
  // `teams_view` da sola non autorizza nessuna delle altre due.
  "teams_create",
  "teams_edit",
  "roster_view",
  // DAS-REV-11 §5: otto operazioni distinte sulla rete societaria.
  // Consultare non è gestire, gestire una richiesta ricevuta non è
  // annullarne una inviata, e nessuna delle otto scende a scope di Team.
  "network_view",
  "network_requests_view",
  "network_request_send",
  "network_request_manage",
  "network_request_cancel",
  "network_invite_create",
  "network_terminate",
  "network_history_view",
  // DAS-REV-13 §23: quattro controlli distinti sul dominio amministrativo.
  // Leggere gli amministratori non è leggere gli inviti, e nessuno dei due è
  // poter invitare. Come le chiavi di rete, non scendono a scope di Team:
  // «uno scope Primavera non autorizza ad amministrare gli accessi
  // dell'intera Society».
  "admins_view",
  "admin_invites_view",
  "admins_invite",
  "admin_roles_view",
  // DAS-REV-14 §6: «Distinguere almeno lettura ruoli, creazione/modifica
  // ruoli, lettura amministratori, cambio ruolo, modifica scope, revoca
  // amministratore, lettura/annullamento inviti e trasferimento ownership.»
  // Le prime cinque diventano chiavi; il trasferimento no — §18 lo riserva
  // all'Owner corrente, e una chiave sarebbe il modo di farlo finire dentro
  // un bundle Gestisci.
  "admin_roles_manage",
  "admins_assign_role",
  "admins_manage_scope",
  "admins_revoke",
  "admin_invites_cancel",
  // DAS-REV-14 §7: la lettura dei dati societari non aveva una chiave ed era
  // derivata dal perimetro. Un ruolo che concede «Dati della società →
  // Visualizza» ora ha un effetto reale.
  "society_profile_view",
  "society_manage_profile",
  // DAS-REV-20 §8: «Distinguere almeno capacità di consultare link, creare
  // link, modificarne scadenza/limite, disattivarli, consultare le persone e
  // rimuovere un incarico.» Le persone si consultano con `roster_view`, che
  // già significa quello; restano cinque chiavi.
  //
  // `assignments_remove` non appartiene al dominio del link: lo stesso potere
  // termina un incarico nato da un invito individuale. §8 è esplicito — «Il
  // diritto di gestione link non implica da solo il diritto di rimuovere
  // persone».
  "join_links_view",
  "join_links_create",
  "join_links_manage",
  "join_links_revoke",
  "assignments_remove",
  // DAS-REV-28 §7: «Vedere eventi di selezione, Creare eventi di selezione,
  // Gestire eventi di selezione». La pubblicazione non ha una chiave propria:
  // §7 chiede di mapparla esplicitamente, e il server la lega a
  // `selection_events_create` sulla squadra dell'evento.
  "selection_events_view",
  "selection_events_create",
  "selection_events_manage",
  // DAS-REV-32 §8: consultare i gruppi della Società non è crearne; nessuna
  // delle due dà accesso alle conversazioni, che dipende dalla membership.
  "groups_view",
  "groups_create",
  // DAS-REV-36 §10: consultare il Centro Comunicazioni (contenuto e allegati)
  // e, separatamente, il riepilogo Letture. Lo scope di squadra copre solo
  // gli avvisi interamente dentro le sue squadre: lo decide il server.
  "communications_view",
  "communications_reads_view",
  // DAS-REV-37 §7: creare e inviare (composer). Richiede la consultazione; lo
  // scope di squadra limita squadre e persone selezionabili, mai «Tutta la Società».
  "communications_send",
  // HOM-12 §11–§12: bloccare un profilo COME la Società è un potere esplicito, mai
  // implicito nell'essere amministratore. Il titolare lo ha di suo (D3); il controllo
  // «Bloccare profili» del catalogo DAS-REV-14 lo concede ad altri (il client invia
  // sempre control id, mai chiavi). Va tenuto allineato al CHECK SQL.
  "can_block_identity",
] as const;

export type DashboardCapability = (typeof DASHBOARD_CAPABILITIES)[number];

export type DashboardIdentity = {
  avatarUrl: string | null;
  /**
   * Vuoto per l'identità personale: le risorse personali sono protette dalla
   * RLS dell'actor su se stesso, e capability fittizie darebbero l'illusione
   * di un controllo che non esiste.
   */
  capabilities: DashboardCapability[];
  id: string;
  isOwner: boolean;
  isVerified: boolean;
  kind: DashboardIdentityKind;
  name: string;
  /**
   * Limitazione comprensibile mostrata sotto il contesto ("Ambito: Primavera").
   * Null quando l'actor opera sull'intera Società. Lo scope non entra mai nel
   * nome dell'identità: una Squadra non è una Dashboard Identity (§10).
   */
  scopeLabel: string | null;
};

/** Etichetta di tipo mostrata sotto il nome nella riga identità e nel selector. */
export const IDENTITY_KIND_LABELS: Record<DashboardIdentityKind, string> = {
  media: "Media",
  person: "Personale",
  society: "Società",
};

export function hasCapability(
  identity: DashboardIdentity | null,
  capability: DashboardCapability,
): boolean {
  return identity?.capabilities.includes(capability) ?? false;
}

/**
 * Valutazione ALL: il modulo richiede tutte le capability indicate.
 * Un elenco vuoto è sempre soddisfatto — serve ai moduli personali, che non
 * sono governati da grant.
 */
export function hasEveryCapability(
  identity: DashboardIdentity | null,
  capabilities: readonly DashboardCapability[],
): boolean {
  return capabilities.every((capability) => hasCapability(identity, capability));
}

/** Valutazione ANY: almeno una delle capability indicate. */
export function hasSomeCapability(
  identity: DashboardIdentity | null,
  capabilities: readonly DashboardCapability[],
): boolean {
  return capabilities.some((capability) => hasCapability(identity, capability));
}
