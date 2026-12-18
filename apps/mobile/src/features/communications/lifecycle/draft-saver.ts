/**
 * Autosave della bozza Communication (DAS-REV-39 §11, §12, §13).
 *
 * Il controller è una macchina pura (niente React, `save` iniettato): lo
 * stesso protocollo delle primitive di autosave di `features/publishing/
 * use-autosave` — debounce, un salvataggio alla volta, nuova risalvata se nel
 * frattempo l'input è cambiato, copia dell'idempotenza per sessione — ma sul
 * contratto della Communication: CAS con `expected_version`, chiave di
 * creazione unica per sessione di composer, proiezione del server come unico
 * ACK. Non è un secondo core: `use-autosave` è legato a `saveContentDraft`,
 * ai formati Post/Articolo e a una copia locale per formato, tutte cose che
 * qui non esistono (la bozza è sul server, §11).
 *
 * Garanzie, una per una (e provate in `draft-saver.test.ts`):
 *  · §11 la prima bozza nasce solo dopo una modifica significativa e una
 *    sola volta (la chiave di creazione non cambia: un doppio trigger o una
 *    risposta persa restituiscono la stessa bozza);
 *  · §12 «Salvata» solo se il server ha confermato il contenuto CORRENTE: un
 *    ACK per un input più vecchio lascia lo stato «Salvataggio…» e porta la
 *    versione al salvataggio successivo, mai il contrario;
 *  · §12 un salvataggio alla volta, quindi nessuna versione vecchia viaggia
 *    dopo una nuova; una risposta di una generazione superata (Ricarica, altro
 *    comando) si scarta;
 *  · §12 un errore di rete non è un fallimento: il tentativo resta
 *    «incerto» e, se poi il server risponde conflitto, si controlla se la
 *    versione l'abbiamo già scritta noi prima di dichiarare un conflitto;
 *  · §13 conflitto → stop, l'input locale resta intatto, nessun save senza
 *    versione e nessun «sovrascrivi».
 */
import { CommunicationsError, toCommunicationsError } from "../communications-service";
import type { CommunicationEditor, SaveDraftInput } from "../communications-types";
import {
  fieldsKey,
  fieldsOfEditor,
  isSignificant,
  normalizeFields,
  type DraftFields,
  type SaverStatus,
} from "./lifecycle-model";

export type SaverSnapshot = {
  /** Id della bozza sul server; null finché non è nata. */
  communicationId: string | null;
  error: CommunicationsError | null;
  status: SaverStatus;
  /** Motivo dello stato terminale (`sent`, `deleted`…). */
  terminalReason: string | null;
  /** Modifiche locali non ancora confermate dal server: è ciò che il guard di uscita protegge. */
  unsaved: boolean;
  version: number | null;
};

export type FlushResult =
  | { communicationId: string | null; ok: true; version: number | null }
  | { ok: false; reason: "conflict" | "denied" | "error" | "offline" | "terminal" };

export type DraftSaverOptions = {
  clubId: string;
  /** Chiave della creazione: una per sessione di composer (contratto `save_communication_draft`). */
  createKey: string;
  debounceMs?: number;
  /** Rilegge la bozza dal server per riconciliare un esito incerto (§12). */
  fetchCurrent: (communicationId: string) => Promise<CommunicationEditor>;
  /** Bozza già esistente (ripresa, duplicata): versione e contenuto confermati. */
  initial?: CommunicationEditor | null;
  /** Chiave di un update: legata a bozza, versione attesa e contenuto (stesso retry → stessa chiave). */
  operationKey: (signature: string) => string;
  onCreated?: (editor: CommunicationEditor) => void;
  onSaved?: (editor: CommunicationEditor) => void;
  onOutcome?: (outcome: "conflict" | "error" | "offline" | "saved") => void;
  retryMs?: number;
  save: (input: SaveDraftInput) => Promise<CommunicationEditor>;
};

const DEFAULT_DEBOUNCE_MS = 1200;
const DEFAULT_RETRY_MS = 15_000;

type Blocked = "conflict" | "denied" | "terminal";

export class DraftSaver {
  private readonly options: DraftSaverOptions;
  private desired: { fields: DraftFields; key: string } | null = null;
  private communicationId: string | null;
  private version: number | null;
  private savedKey: string | null;
  private blocked: Blocked | null = null;
  private terminalReason: string | null = null;
  private halted = false;
  private offline = false;
  private lastError: CommunicationsError | null = null;
  /**
   * Tentativi finiti senza risposta dall'ultima versione confermata: il server
   * potrebbe averne già scritto uno qualsiasi (§12, offline con digitazione
   * continua: A incerto, poi B incerto, poi conflitto che è il nostro A).
   */
  private readonly uncertainKeys = new Set<string>();
  /** Smontato o in pausa per un comando: nessun timer né nuovo giro di salvataggio. */
  private paused = false;
  private generation = 0;
  private inFlight: Promise<void> | null = null;
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly listeners = new Set<() => void>();
  private snapshot: SaverSnapshot;

  constructor(options: DraftSaverOptions) {
    this.options = options;
    this.communicationId = options.initial?.communicationId ?? null;
    this.version = options.initial?.version ?? null;
    this.savedKey = options.initial ? fieldsKey(fieldsOfEditor(options.initial)) : null;
    this.snapshot = this.compute();
  }

  // ── Store (useSyncExternalStore) ──────────────────────────────────────────

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);

    return () => {
      this.listeners.delete(listener);
    };
  };

  readonly getSnapshot = (): SaverSnapshot => this.snapshot;

  // ── Ingresso: il contenuto corrente del form ──────────────────────────────

  /** Chiamato a ogni render con il contenuto del form; fa qualcosa solo se la chiave cambia. */
  update(fields: DraftFields): void {
    const normalized = normalizeFields(fields);
    const key = fieldsKey(normalized);
    const changed = this.desired?.key !== key;

    this.desired = { fields: normalized, key };
    /* Un update arriva solo da un composer montato: la pausa dello smontaggio
       (o di un remount) finisce qui. */
    this.paused = false;

    if (changed) {
      /* L'utente ha cambiato input: un errore di contenuto non è più quello di adesso. */
      this.halted = false;

      if (!this.offline) {
        this.lastError = null;
      }
    }

    /* Anche a chiave invariata: dopo `pause()` (smontaggio, remount) il timer
       va riarmato. Senza lavoro da salvare non fa nulla. */
    if (changed || (!this.debounceTimer && !this.inFlight)) {
      this.arm();
    }

    if (changed) {
      this.emit();
    }
  }

  /** Il lavoro locale esiste e il server non l'ha confermato. */
  private isDirty(): boolean {
    if (!this.desired) {
      return false;
    }

    return this.communicationId !== null ? this.desired.key !== this.savedKey : isSignificant(this.desired.fields);
  }

  private canSave(): boolean {
    return this.blocked === null && this.desired !== null;
  }

  // ── Debounce, retry ───────────────────────────────────────────────────────

  private arm(): void {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }

    if (this.paused || !this.canSave() || this.halted || !this.isDirty()) {
      return;
    }

    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null;
      void this.drain();
    }, this.options.debounceMs ?? DEFAULT_DEBOUNCE_MS);
  }

  private armRetry(): void {
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }

    if (this.paused) {
      return;
    }

    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      this.halted = false;
      void this.drain();
    }, this.options.retryMs ?? DEFAULT_RETRY_MS);
  }

  /**
   * Smontaggio (anche «Esci senza salvare»): ferma i timer e impedisce che un
   * salvataggio in volo, finendo, riarmi un retry o salvi di nuovo un lavoro
   * ormai scartato. Un nuovo `update` (remount) la toglie.
   */
  pause(): void {
    this.paused = true;

    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    if (this.retryTimer) clearTimeout(this.retryTimer);

    this.debounceTimer = null;
    this.retryTimer = null;
  }

  /**
   * Prima di un comando che porta la versione (elimina): niente nuovi salvataggi
   * e attesa di quello in volo, così la versione restituita è quella vera e il
   * comando non si scontra con il nostro stesso autosave (§13).
   */
  async settle(): Promise<{ communicationId: string | null; version: number | null }> {
    this.pause();

    if (this.inFlight) {
      await this.inFlight;
    }

    return { communicationId: this.communicationId, version: this.version };
  }

  /** Il comando non è andato: l'autosave riprende da dove era. */
  resume(): void {
    this.paused = false;
    this.arm();
  }

  // ── Salvataggio ───────────────────────────────────────────────────────────

  private drain(): Promise<void> {
    if (this.inFlight) {
      return this.inFlight;
    }

    const run = (async () => {
      while (!this.paused && this.canSave() && !this.halted && this.isDirty()) {
        await this.saveOnce();
      }
    })();

    this.inFlight = run;

    /* Il rilascio sta fuori dall'async: se il ciclo termina senza attese,
       un `finally` interno scatterebbe prima dell'assegnazione e lascerebbe
       `inFlight` valorizzato per sempre. Registrato prima di ogni `await`
       dei chiamanti, quindi precede il loro risveglio. */
    void run
      .finally(() => {
        if (this.inFlight === run) {
          this.inFlight = null;
        }

        this.emit();
      })
      .catch(() => undefined);
    this.emit();

    return run;
  }

  private async saveOnce(): Promise<void> {
    const generation = this.generation;
    const sent = this.desired as { fields: DraftFields; key: string };
    const expectedVersion = this.version;
    const communicationId = this.communicationId;
    const operationKey =
      communicationId === null
        ? this.options.createKey
        : this.options.operationKey(`${communicationId}|${expectedVersion}|${sent.key}`);

    this.emit();

    let editor: CommunicationEditor;

    try {
      editor = await this.options.save({
        attachmentIds: sent.fields.attachmentIds,
        audience: sent.fields.audience,
        body: sent.fields.body,
        clubId: this.options.clubId,
        communicationId,
        expectedVersion,
        operationKey,
        shareable: sent.fields.shareable,
        title: sent.fields.title,
      });
    } catch (raw) {
      if (generation === this.generation) {
        await this.onFailure(toCommunicationsError(raw), sent.key, communicationId);
      }

      return;
    }

    /* Una risposta di una generazione superata (Ricarica, altro comando) non
       tocca né versione né «salvata» (§12): il form è già un altro. */
    if (generation !== this.generation) {
      return;
    }

    this.apply(editor, sent.key, expectedVersion);
  }

  private apply(editor: CommunicationEditor, sentKey: string, expectedVersion: number | null): void {
    /* Il server ha applicato QUESTO contenuto? In update lo dice la versione
       avanzata; in creazione la proiezione coincide con quanto inviato. Una
       creazione ripetuta con la stessa chiave dopo una risposta persa torna la
       bozza com'è, senza il contenuto più recente: si salva di nuovo, in update. */
    const applied = expectedVersion === null ? fieldsKey(fieldsOfEditor(editor)) === sentKey : editor.version > expectedVersion;
    const created = this.communicationId === null;

    this.communicationId = editor.communicationId;
    this.version = editor.version;
    this.savedKey = applied ? sentKey : fieldsKey(fieldsOfEditor(editor));
    this.uncertainKeys.clear();
    this.offline = false;
    this.lastError = null;

    if (!applied && expectedVersion !== null) {
      /* Nessun avanzamento senza errore: non si ripete in loop. */
      this.halted = true;
      this.lastError = new CommunicationsError("UNKNOWN", "SAVE_NOT_APPLIED");
      this.options.onOutcome?.("error");
      this.armRetry();

      return;
    }

    this.halted = false;

    if (created) {
      this.options.onCreated?.(editor);
    }

    this.options.onSaved?.(editor);
    this.options.onOutcome?.("saved");
  }

  private async onFailure(error: CommunicationsError, sentKey: string, communicationId: string | null): Promise<void> {
    switch (error.code) {
      case "VERSION_CONFLICT": {
        const generation = this.generation;

        /* §12: se il tentativo precedente era incerto, la versione che ci
           contesta può essere la nostra. Si legge il server prima di dire «conflitto». */
        if (this.uncertainKeys.size > 0 && communicationId !== null) {
          try {
            const current = await this.options.fetchCurrent(communicationId);

            if (generation !== this.generation) {
              return;
            }

            const currentKey = fieldsKey(fieldsOfEditor(current));

            if (this.uncertainKeys.has(currentKey)) {
              this.version = current.version;
              this.savedKey = currentKey;
              this.uncertainKeys.clear();
              this.halted = false;
              this.arm();
              this.options.onSaved?.(current);

              return;
            }
          } catch {
            if (generation !== this.generation) {
              return;
            }
          }
        }

        this.blocked = "conflict";
        this.options.onOutcome?.("conflict");

        return;
      }
      case "INVALID_STATE":
        this.blocked = "terminal";
        this.terminalReason = error.detail;

        return;
      case "FORBIDDEN":
      case "UNAVAILABLE":
        this.blocked = "denied";

        return;
      case "NETWORK":
        this.uncertainKeys.add(sentKey);
        this.offline = true;
        this.lastError = error;
        this.halted = true;
        this.options.onOutcome?.("offline");
        this.armRetry();

        return;
      case "UNKNOWN":
        this.uncertainKeys.add(sentKey);
        this.lastError = error;
        this.halted = true;
        this.options.onOutcome?.("error");
        this.armRetry();

        return;
      default:
        /* Contenuto o allegato rifiutato: si ripete solo se l'input cambia. */
        this.lastError = error;
        this.halted = true;
        this.options.onOutcome?.("error");
    }
  }

  /**
   * Risolve la coda pertinente (§12): prima di Continua, Programma, Invia o
   * dell'uscita. Esplicito, quindi ritenta anche dopo un errore. `ok` solo se
   * il server ha confermato tutto il contenuto corrente.
   */
  async flush(): Promise<FlushResult> {
    this.paused = false;

    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }

    this.halted = false;
    await this.drain();

    if (this.canSave() && this.isDirty()) {
      this.halted = false;
      await this.drain();
    }

    return this.result();
  }

  private result(): FlushResult {
    if (this.blocked === "conflict") return { ok: false, reason: "conflict" };
    if (this.blocked === "denied") return { ok: false, reason: "denied" };
    if (this.blocked === "terminal") return { ok: false, reason: "terminal" };

    if (this.isDirty()) {
      return { ok: false, reason: this.offline ? "offline" : "error" };
    }

    return { communicationId: this.communicationId, ok: true, version: this.version };
  }

  /**
   * Il server ha una versione che il form deve adottare: dopo Ricarica (§13) o
   * dopo un comando che ha cambiato la versione (programma, torna a bozza).
   * Una risposta ancora in volo di prima di questo punto viene scartata.
   */
  adopt(editor: CommunicationEditor): void {
    this.generation += 1;
    this.communicationId = editor.communicationId;
    this.version = editor.version;
    this.savedKey = fieldsKey(fieldsOfEditor(editor));
    this.blocked = null;
    this.terminalReason = null;
    this.halted = false;
    this.offline = false;
    this.lastError = null;
    this.uncertainKeys.clear();
    this.arm();
    this.emit();
  }

  /**
   * Un comando fuori dall'autosave (invia, programma, elimina) ha incontrato lo
   * stato reale del server: conflitto di versione, già inviata o eliminata,
   * permesso perso. Il saver si ferma allo stesso modo di un suo salvataggio
   * respinto, così nessun autosave riparte sopra uno stato superato (§13).
   */
  report(error: CommunicationsError): void {
    if (error.code === "VERSION_CONFLICT") {
      this.blocked = "conflict";
      this.options.onOutcome?.("conflict");
    } else if (error.code === "INVALID_STATE") {
      this.blocked = "terminal";
      this.terminalReason = error.detail;
    } else if (error.code === "FORBIDDEN" || error.code === "UNAVAILABLE") {
      this.blocked = "denied";
    } else {
      return;
    }

    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }

    this.emit();
  }

  // ── Stato osservabile ─────────────────────────────────────────────────────

  private compute(): SaverSnapshot {
    const unsaved = this.isDirty();
    let status: SaverStatus;

    if (this.blocked === "terminal") status = "terminal";
    else if (this.blocked === "denied") status = "denied";
    else if (this.blocked === "conflict") status = "conflict";
    else if (this.inFlight) status = "saving";
    else if (this.lastError && this.halted) status = this.offline ? "offline" : "error";
    else if (unsaved) status = "saving";
    else if (this.communicationId !== null) status = "saved";
    else status = "idle";

    return {
      communicationId: this.communicationId,
      error: this.lastError,
      status,
      terminalReason: this.terminalReason,
      unsaved,
      version: this.version,
    };
  }

  private emit(): void {
    const next = this.compute();
    const previous = this.snapshot;

    if (
      next.status === previous.status &&
      next.unsaved === previous.unsaved &&
      next.version === previous.version &&
      next.communicationId === previous.communicationId &&
      next.error === previous.error &&
      next.terminalReason === previous.terminalReason
    ) {
      return;
    }

    this.snapshot = next;
    this.listeners.forEach((listener) => listener());
  }
}
