import WebSocket from "ws";
import { EventEmitter } from "events";

/**
 * Die eine Verbindung zu Home Assistant, von der alle Bildschirme leben.
 *
 *  - verbindet erst, wenn der erste Bildschirm etwas wissen will
 *  - meldet sich an, holt alle Zustände und abonniert die Änderungen
 *  - merkt sich die letzten Zustände für Bildschirme, die später dazukommen
 *  - fragt regelmäßig nach einem Lebenszeichen und baut neu auf, wenn keins kommt
 *
 * Das Letzte fehlte bis 1.5.16. Verschwindet Home Assistant, ohne die Leitung
 * zu schließen (Neustart der VM, WLAN, Router), erfährt ein WebSocket davon
 * nichts. Er wartet einfach weiter, und die Bildschirme zeigten stundenlang alte
 * Werte, ohne dass irgendwo ein Fehler stand.
 *
 * Bewusst ohne "server-only" und ohne Datenbank, damit test/ha/connection.mjs
 * sie gegen ein nachgebautes Home Assistant laufen lassen kann. Die App benutzt
 * sie über broadcaster.ts.
 */

export type HaCredentials = { haUrl: string; haToken: string };

export type HaStatus =
  /** Angemeldet, Werte sind aktuell. */
  | "connected"
  /** Nicht erreichbar, es wird weiter versucht. */
  | "connecting"
  /** Home Assistant nimmt den Token nicht an. */
  | "refused"
  /** Es ist keine Adresse oder kein Token eingetragen. */
  | "unconfigured";

const TIMINGS = {
  /** So oft wird nach einem Lebenszeichen gefragt. */
  pingMs: 25_000,
  /** Kam so lange gar nichts, gilt die Leitung als tot. Zwei Fragen lang Zeit. */
  silentMs: 55_000,
  /** So lange darf es vom Verbinden bis zur Anmeldung dauern. */
  openMs: 30_000,
  /** Pause nach einem Abbruch. Verdoppelt sich bis zur Obergrenze. */
  retryMs: 2_000,
  retryMaxMs: 60_000,
  /** Ohne brauchbare Zugangsdaten: so oft nachsehen, ob es inzwischen welche gibt. */
  recheckMs: 60_000,
};

export type HaTimings = typeof TIMINGS;

export class HaConnection extends EventEmitter {
  private readonly loadCredentials: () => Promise<HaCredentials>;
  private readonly timings: HaTimings;

  private ws: WebSocket | null = null;
  private msgId = 1;
  private attempt = 0;
  private connecting = false;
  private status: HaStatus = "connecting";
  /** Seit wann keine aktuellen Werte mehr kommen. null, solange alles gut ist. */
  private awaySince: number | null = null;
  /** Adresse und Token, die Home Assistant abgelehnt hat. */
  private refusedKey = "";
  private lastProblem = "";
  private retryDelay: number;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private subscriberCount = 0;
  private stateCache = new Map<string, any>();

  constructor(loadCredentials: () => Promise<HaCredentials>, timings: Partial<HaTimings> = {}) {
    super();
    this.loadCredentials = loadCredentials;
    this.timings = { ...TIMINGS, ...timings };
    this.retryDelay = this.timings.retryMs;
    this.setMaxListeners(1000);
  }

  /** Returns the last known state for an entity (or undefined). */
  getCached(entityId: string): any | undefined {
    return this.stateCache.get(entityId);
  }

  /** Returns a fresh dict of {entityId: state} for the given ids. */
  getCachedMany(entityIds: string[]): Record<string, any> {
    const out: Record<string, any> = {};
    for (const id of entityIds) {
      const s = this.stateCache.get(id);
      if (s) out[id] = s;
    }
    return out;
  }

  isConnected(): boolean {
    return this.status === "connected";
  }

  getStatus(): HaStatus {
    return this.status;
  }

  /** Wie lange schon keine aktuellen Werte mehr kommen, in ms. 0, solange alles gut ist. */
  awayMs(): number {
    return this.awaySince === null ? 0 : Math.max(0, Date.now() - this.awaySince);
  }

  /** Wie viele Entitäten der Live-Speicher kennt; undefined, solange keine Verbindung steht. */
  entityCount(): number | undefined {
    return this.isConnected() && this.stateCache.size > 0 ? this.stateCache.size : undefined;
  }

  addSubscriber() {
    // Riss die Leitung ab, während niemand zusah, hat seitdem auch niemand
    // versucht, sie wieder aufzubauen. Diese Zeit sagt nichts über Home
    // Assistant, also zählt sie nicht als Ausfall.
    if (this.subscriberCount === 0 && this.status === "connecting" && !this.connecting && !this.retryTimer) {
      this.awaySince = null;
    }
    this.subscriberCount++;
    void this.connect();
  }

  removeSubscriber() {
    this.subscriberCount = Math.max(0, this.subscriberCount - 1);
    // Intentionally keep connection open even at 0 subscribers — ein
    // paar Sekunden später kommt meist der nächste Client, und der
    // Cache ist dann schon warm.
  }

  /**
   * Neu verbinden, nachdem Adresse oder Token geändert wurden. Sonst hielte die
   * alte Verbindung bis zum nächsten Neustart, und ein gerade eingetragenes
   * Home Assistant bliebe stumm.
   */
  reconnect() {
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    const old = this.ws;
    // Erst umhängen, dann schließen: Die Handler der alten Verbindung erkennen
    // dann, dass sie nicht mehr zuständig ist.
    this.ws = null;
    this.attempt++;
    this.connecting = false;
    this.refusedKey = "";
    this.retryDelay = this.timings.retryMs;
    this.stateCache.clear();
    this.setStatus("connecting");
    old?.terminate();
    if (this.subscriberCount > 0) void this.connect();
  }

  private setStatus(next: HaStatus) {
    if (next === "connected") this.awaySince = null;
    else if (this.awaySince === null) this.awaySince = Date.now();
    if (next === this.status) return;
    this.status = next;
    this.emit("status", next);
  }

  /** Ein Problem einmal melden, nicht bei jedem der Versuche danach wieder. */
  private report(problem: string) {
    if (problem === this.lastProblem) return;
    this.lastProblem = problem;
    console.warn(`[HA Broadcaster] ${problem}`);
  }

  private tryAgainIn(ms: number) {
    if (this.retryTimer || this.subscriberCount === 0) return;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      if (this.subscriberCount > 0) void this.connect();
    }, ms);
  }

  private retry() {
    const delay = this.retryDelay;
    this.retryDelay = Math.min(this.timings.retryMaxMs, delay * 2);
    this.tryAgainIn(delay);
  }

  private async connect() {
    if (this.isConnected() || this.connecting) return;
    // Vor dem ersten await setzen: Zwei Bildschirme, die gleichzeitig kommen,
    // öffneten sonst zwei Verbindungen, und eine davon blieb für immer liegen.
    this.connecting = true;
    const attempt = ++this.attempt;
    if (this.awaySince === null) this.awaySince = Date.now();

    let credentials: HaCredentials;
    try {
      credentials = await this.loadCredentials();
    } catch (e) {
      if (attempt !== this.attempt) return;
      this.connecting = false;
      this.report(`Einstellungen nicht lesbar: ${reason(e)}`);
      this.retry();
      return;
    }
    // Während des Lesens kam reconnect() dazwischen.
    if (attempt !== this.attempt) return;

    const { haUrl, haToken } = credentials;
    const key = `${haUrl}\n${haToken}`;
    const configured = Boolean(haUrl && haToken);
    if (!configured || key === this.refusedKey) {
      // Verbinden bringt hier nichts. Einen abgelehnten Token noch einmal zu
      // schicken schadet sogar: Home Assistant zählt jeden Versuch als falsche
      // Anmeldung und kann die Adresse danach sperren. Also nur nachsehen, ob
      // jemand die Zugangsdaten geändert hat.
      this.connecting = false;
      this.setStatus(configured ? "refused" : "unconfigured");
      this.tryAgainIn(this.timings.recheckMs);
      return;
    }
    this.setStatus("connecting");

    // Socket LOKAL festhalten: bei einem Reconnect zeigt this.ws sonst
    // schon auf die neue, noch verbindende Verbindung — ein verspäteter
    // Handler der alten hat dann auf die neue gesendet und den Prozess
    // mit "WebSocket is not open: readyState 0" aussteigen lassen.
    let ws: WebSocket;
    try {
      ws = new WebSocket(haUrl.replace(/\/$/, "").replace(/^http/i, "ws") + "/api/websocket");
    } catch (e) {
      this.connecting = false;
      this.report(`Adresse nicht brauchbar: ${reason(e)}`);
      this.retry();
      return;
    }
    this.ws = ws;

    const send = (payload: object) => {
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(payload));
    };
    let lastHeard = Date.now();
    let refused = false;
    let pulse: ReturnType<typeof setInterval> | undefined;
    const openDeadline = setTimeout(() => {
      this.report("Home Assistant nimmt die Verbindung an, antwortet aber nicht.");
      ws.terminate();
    }, this.timings.openMs);

    ws.on("message", (data) => {
      // Eine Verbindung, die reconnect() abgelöst hat, spricht nicht mehr mit.
      if (this.ws !== ws) return;
      lastHeard = Date.now();
      let msg: any;
      try {
        msg = JSON.parse(data.toString());
      } catch {
        return;
      }

      if (msg.type === "auth_required") {
        send({ type: "auth", access_token: haToken });
      } else if (msg.type === "auth_ok") {
        clearTimeout(openDeadline);
        this.connecting = false;
        this.retryDelay = this.timings.retryMs;
        if (this.lastProblem) console.log("[HA Broadcaster] Verbindung zu Home Assistant steht wieder.");
        this.lastProblem = "";
        this.setStatus("connected");
        // Initialer Snapshot + Event-Subscription
        send({ id: this.msgId++, type: "get_states" });
        send({ id: this.msgId++, type: "subscribe_events", event_type: "state_changed" });
        pulse = setInterval(() => {
          if (Date.now() - lastHeard > this.timings.silentMs) {
            // close() würde auf eine Antwort warten, die nicht mehr kommt.
            this.report("Home Assistant antwortet nicht mehr, Verbindung wird neu aufgebaut.");
            ws.terminate();
            return;
          }
          send({ id: this.msgId++, type: "ping" });
        }, this.timings.pingMs);
      } else if (msg.type === "auth_invalid") {
        refused = true;
        this.refusedKey = key;
        this.report("Home Assistant lehnt den Token ab. Bitte unter Integrationen einen neuen eintragen.");
        ws.close();
      } else if (msg.type === "result" && Array.isArray(msg.result)) {
        // get_states-Antwort: der ganze Stand, also auch ohne das, was es nicht mehr gibt.
        this.stateCache = new Map(
          msg.result.filter((e: any) => e?.entity_id).map((e: any) => [e.entity_id, e]),
        );
        this.emit("snapshot");
      } else if (msg.type === "event" && msg.event?.event_type === "state_changed") {
        const entity = msg.event.data?.new_state;
        if (entity?.entity_id) {
          this.stateCache.set(entity.entity_id, entity);
          this.emit("state", entity);
        }
      }
    });

    ws.on("close", () => {
      clearTimeout(openDeadline);
      if (pulse) clearInterval(pulse);
      // Nur reagieren, wenn das noch DIE aktuelle Verbindung ist.
      if (this.ws !== ws) return;
      this.ws = null;
      this.connecting = false;
      this.setStatus(refused ? "refused" : "connecting");
      if (refused) this.tryAgainIn(this.timings.recheckMs);
      else this.retry();
    });

    ws.on("error", (err) => {
      // close folgt immer, neu verbunden wird dort.
      if (this.ws === ws) this.report(`Home Assistant nicht erreichbar: ${reason(err)}`);
    });
  }
}

function reason(e: unknown): string {
  const err = e as { code?: string; message?: string } | undefined;
  return err?.code || err?.message || String(e);
}
