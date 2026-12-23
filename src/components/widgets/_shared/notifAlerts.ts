/**
 * Welche Meldungen zeigt die Benachrichtigungs-Kachel gerade?
 *
 * Reine Funktion: alte Meldungen, Regeln und Zustände hinein, neue Meldungen
 * heraus. So lässt sie sich prüfen, ohne Minuten zu warten
 * (test/notifications/alerts.mjs).
 *
 * Der Grundsatz: Eine Meldung gehört zu EINEM Umschalten in Home Assistant. Ihre
 * Uhr läuft ab dann, und wer sie wegwischt oder ablaufen lässt, hat genau dieses
 * Umschalten erledigt. Woran man es erkennt, steht in `last_changed`: Home
 * Assistant ändert den Wert nur, wenn der Status sich ändert.
 *
 * Bis 1.5.16 wurde eine abgelaufene Meldung gelöscht, obwohl ihr Schalter noch
 * an war. Der nächste Abgleich fünf Sekunden später fand einen Schalter ohne
 * Meldung, hielt ihn für neu und zeigte sie wieder, mit frischer Uhr.
 *
 * Die eine Ausnahme: Startet Home Assistant neu, bekommt jede Entität ein neues
 * `last_changed`, auch wenn niemand etwas geschaltet hat. Deshalb merkt sich die
 * Meldung in `lost`, dass Home Assistant zwischendurch keine Antwort gab.
 */

export interface AlertRule {
    entityId?: string;
    triggerState?: string;
    durationMinutes?: number;
    clearEntityId?: string;
    clearStateVal?: string;
    clearMatchMode?: "fixed" | "change";
    quitMode?: "time" | "entity" | "both";
    dropOnTriggerLoss?: boolean;
}

export interface Alert<R extends AlertRule = AlertRule> {
    rule: R;
    key: string;
    triggerTime: number;
    configIndex: number;
    /** `last_changed` des Auslösers: das Umschalten, zu dem diese Meldung gehört. */
    changedAt?: string;
    initialClearLastChanged?: string;
    /** Weggewischt oder durch die Quittierungs-Entität erledigt. */
    ack?: boolean;
    /** Die Dauer ist um, der Auslöser steht aber noch an. */
    expired?: boolean;
    /** Home Assistant kannte die Entität zuletzt nicht: Neustart oder Ausfall. */
    lost?: boolean;
}

type HaState = { state?: unknown; last_changed?: string };

export const isAlertVisible = (alert: Alert) => !alert.ack && !alert.expired;

const id = (value?: string) => (value ?? "").trim();
const lower = (value: unknown) => String(value ?? "").toLowerCase();
const isSilent = (state: unknown) => ["unavailable", "unknown"].includes(lower(state));

/** Zwei Zeitangaben meinen denselben Moment. Fehlt eine, ist nichts bewiesen. */
function movedOn(from?: string, to?: string): boolean {
    if (!from || !to || from === to) return false;
    const a = Date.parse(from);
    const b = Date.parse(to);
    return Number.isNaN(a) || Number.isNaN(b) || a !== b;
}

function isOver(alert: Alert, rule: AlertRule, now: number): boolean {
    const minutes = Number(rule.durationMinutes) || 0;
    if (minutes <= 0 || rule.quitMode === "entity") return false;
    return now - alert.triggerTime > minutes * 60_000;
}

function isCleared(alert: Alert, rule: AlertRule, states: Record<string, HaState>): boolean {
    if (rule.quitMode === "time" || !id(rule.clearEntityId)) return false;
    const clear = states[id(rule.clearEntityId)];
    if (!clear) return false;
    if (rule.clearMatchMode === "change") return movedOn(alert.initialClearLastChanged, clear.last_changed);
    return lower(clear.state) === lower(rule.clearStateVal || "on");
}

function evaluateRule<R extends AlertRule>(
    before: Alert<R> | undefined,
    rule: R,
    index: number,
    states: Record<string, HaState>,
    now: number,
    mountedAt: number,
): Alert<R> | undefined {
    const entityId = id(rule.entityId);
    if (!entityId) return undefined;

    // An dieser Stelle steht jetzt eine andere Regel: Ihre Meldung fängt neu an.
    let alert = before;
    if (alert && (id(alert.rule?.entityId) !== entityId || lower(alert.rule?.triggerState) !== lower(rule.triggerState))) {
        alert = undefined;
    }

    // Home Assistant sagt gerade nichts zu dieser Entität. Dann auch nichts ändern,
    // nur merken. Manche Entitäten sind nach einem Neustart erst „unavailable“; was
    // erledigt war, bleibt auch darüber erledigt.
    const trigger = states[entityId];
    const silent = !trigger || (isSilent(trigger.state) && !isSilent(rule.triggerState));
    if (!trigger || (silent && alert && !isAlertVisible(alert))) {
        return alert && !alert.lost ? { ...alert, lost: true } : alert;
    }

    // Text, Farbe und Dauer immer aus der heutigen Einstellung.
    if (alert && alert.rule !== rule) alert = { ...alert, rule };

    const isTriggered = lower(trigger.state) === lower(rule.triggerState);

    if (alert && isTriggered) {
        // Zwischen zwei Abgleichen aus und wieder an, oder während dieser
        // Bildschirm aus war: Das ist ein neues Umschalten.
        // Nach einem Ausfall beweist die neue Zeit nichts, dann gilt sie ab jetzt.
        if (!alert.lost && movedOn(alert.changedAt, trigger.last_changed)) alert = undefined;
        // `changedAt` fehlt bei Meldungen einer Version, die sich das noch nicht gemerkt hat.
        else if (alert.lost || (!alert.changedAt && trigger.last_changed)) {
            alert = { ...alert, lost: undefined, changedAt: trigger.last_changed ?? alert.changedAt };
        }
    }

    // Erledigt. Der Eintrag bleibt, solange der Auslöser ansteht, sonst käme die
    // Meldung beim nächsten Abgleich wieder.
    if (alert && !isAlertVisible(alert)) return isTriggered ? alert : undefined;

    if (alert && isCleared(alert, rule, states)) return { ...alert, ack: true };

    if (isTriggered) {
        if (!alert) {
            // last_changed nur, wenn es NACH dem Start dieser Seite liegt: Es ist
            // dann wirklich "gerade eben passiert". Liegt es davor, hat der
            // Schalter schon vorher an gestanden. Dann zählt der Moment, in dem
            // dieses Display die Meldung zum ersten Mal zeigt, sonst wäre sie
            // sofort abgelaufen.
            const changed = Date.parse(trigger.last_changed ?? "");
            alert = {
                rule,
                key: `alert-${index}-${now}`,
                triggerTime: changed >= mountedAt ? changed : now,
                configIndex: index,
                changedAt: trigger.last_changed,
                initialClearLastChanged: states[id(rule.clearEntityId)]?.last_changed,
            };
        }
        return isOver(alert, rule, now) ? { ...alert, expired: true } : alert;
    }

    // Der Auslöser ist weg. Die Meldung bleibt nur, wenn die Regel es so will.
    if (!alert || rule.dropOnTriggerLoss) return undefined;
    if (rule.quitMode !== "time" && !id(rule.clearEntityId)) return undefined;
    return isOver(alert, rule, now) ? undefined : alert;
}

/**
 * Gleicht die Meldungen mit den Zuständen ab. Hat sich nichts geändert, kommt
 * dieselbe Map zurück: Dann zeichnet React nichts neu, und es wird nichts
 * gespeichert.
 */
export function evaluateAlerts<R extends AlertRule>(
    before: Map<number, Alert<R>>,
    rules: R[],
    states: Record<string, HaState>,
    now: number,
    mountedAt: number,
): Map<number, Alert<R>> {
    const after = new Map<number, Alert<R>>();
    let changed = false;
    rules.forEach((rule, index) => {
        const alert = evaluateRule(before.get(index), rule, index, states, now, mountedAt);
        if (alert) after.set(index, alert);
        if (alert !== before.get(index)) changed = true;
    });
    return changed || after.size !== before.size ? after : before;
}
