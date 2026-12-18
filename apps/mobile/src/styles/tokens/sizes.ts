export const sizes = {
  touchTarget: 44,
  /**
   * DAS-REV-35 §21/§26: le etichette di chrome (tab, chip filtro, bottom nav)
   * crescono col testo dinamico fino a ×1.3, poi si fermano: oltre si
   * sovrapporrebbero ed uscirebbero dallo schermo. Il contenuto cresce senza tetto.
   */
  chromeMaxFontScale: 1.3,
  tabBarHeight: 72,
  /** Altezza fissa del rail azioni in fondo a un modulo (§1a). */
  actionRail: 44,
  /** Larghezza della barra blu di personalizzazione a sinistra del modulo. */
  personalizedRail: 3,
  /** Campo di ricerca in testa alle schermate Cerca / Annunci / Messaggi. */
  searchFieldHeight: 44,
  /** Icona della bottom nav, con indicatore attivo 16×3 sotto l'etichetta. */
  navIcon: 23,
  navIndicatorWidth: 16,
  navIndicatorHeight: 3,
  messageComposerMinHeight: 88,
  multilineFieldMinHeight: 110,
  recruitingDescriptionMinHeight: 120,
  orbHero: 220,
  orbAccent: 260,
  chatHeaderHeight: 56,
  chatComposerButton: 36,
  chatAvatar: 36,
  /** Maniglia in cima a un bottom sheet (HOM-09 §12). */
  sheetHandleWidth: 36,
  sheetHandleHeight: 4,
  /** Altezza massima di un bottom sheet scorrevole, in percentuale dello schermo. */
  sheetMaxHeight: "90%",
} as const;
