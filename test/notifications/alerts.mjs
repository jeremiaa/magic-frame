// When does an alert on the notification tile appear, stay, go and come back?
//
//   node test/notifications/alerts.mjs
//
// Runs the real function from src/ against a clock and a Home Assistant made of
// two variables. Needs Node 22.18 or newer (runs the TypeScript source directly).
import assert from 'node:assert/strict';
import { evaluateAlerts, isAlertVisible } from '../../src/components/widgets/_shared/notifAlerts.ts';

let checks = 0;
const eq = (actual, expected, msg) => { checks += 1; assert.deepEqual(actual, expected, msg); };
const step = (title) => console.log(`── ${title}`);

const MIN = 60_000;
const START = Date.parse('2026-12-23T08:00:00Z');

/**
 * A display on the wall. It asks every five seconds, like the real one, and
 * `set` is what happens in Home Assistant: last_changed moves only when the
 * state does.
 */
function wall(rules, initial) {
  let now = START;
  let mountedAt = START;
  let alerts = new Map();
  const states = {};
  const at = (ms) => new Date(ms).toISOString();
  for (const [id, state] of Object.entries(initial)) states[id] = { state, last_changed: at(START - 24 * 60 * MIN) };
  const w = {
    rules,
    poll() { const next = evaluateAlerts(alerts, w.rules, { ...states }, now, mountedAt); w.same = next === alerts; alerts = next; return w; },
    set(id, state) { if (states[id]?.state !== state) states[id] = { state, last_changed: at(now) }; return w; },
    forget(id) { delete states[id]; return w; },
    /** Time passes, and the display keeps asking. */
    wait(minutes) { for (const end = now + minutes * MIN; now < end;) { now += 5000; w.poll(); } return w; },
    /** Time passes, and nobody asks: the tablet is off. */
    off(minutes) { now += minutes * MIN; return w; },
    /** What a reload keeps: the stored list, as JSON. */
    reload() { alerts = new Map(JSON.parse(JSON.stringify([...alerts]))); mountedAt = now; return w.poll(); },
    dismiss(index = 0) { alerts = new Map(alerts).set(index, { ...alerts.get(index), ack: true }); return w; },
    old(entry) { alerts = new Map([[0, entry]]); return w; },
    get shown() { return [...alerts.values()].filter(isAlertVisible).map((a) => a.rule.message); },
    get age() { return Math.round((now - [...alerts.values()].find(isAlertVisible).triggerTime) / MIN); },
    get kept() { return alerts.size; },
  };
  return w;
}
const washer = { entityId: 'input_boolean.washer_done', triggerState: 'on', message: 'washer', durationMinutes: 15 };
const id = washer.entityId;

step('a switch that stays on: shown once, for as long as the rule says');
{
  const w = wall([washer], { [id]: 'off' }).poll();
  eq(w.shown, [], 'off means nothing to say');
  w.wait(1).set(id, 'on').wait(1);
  eq([w.shown, w.age], [['washer'], 1], 'on: the alert is there, its clock started with the switch');
  w.wait(13.5);
  eq(w.shown, ['washer'], 'still there after 14 and a half minutes');
  w.wait(1);
  eq(w.shown, [], 'gone after 15');
  w.wait(60);
  eq(w.shown, [], 'and it stays gone, although the switch is still on');
  w.reload().wait(5);
  eq(w.shown, [], 'a reload does not bring it back either');
  w.set(id, 'off').wait(1);
  eq([w.shown, w.kept], [[], 0], 'the switch goes off: nothing is left behind');
  w.set(id, 'on').wait(1);
  eq([w.shown, w.age], [['washer'], 1], 'the next time it is a new alert');
}

step('off and on again while nobody was looking');
{
  const w = wall([washer], { [id]: 'off' }).set(id, 'on').wait(20);
  eq(w.shown, [], 'expired');
  w.set(id, 'off').off(0.02).set(id, 'on').wait(1);
  eq(w.shown, ['washer'], 'too fast for two polls, but Home Assistant wrote down when');
  w.dismiss().wait(1);
  eq(w.shown, [], 'waved away');
  w.off(300).set(id, 'off').off(60).set(id, 'on').off(300).reload().wait(1);
  eq([w.shown, w.age], [['washer'], 1], 'the tablet was off for hours: today\'s washing is not yesterday\'s');
}

step('waved away');
{
  const w = wall([washer], { [id]: 'off' }).set(id, 'on').wait(2).dismiss().wait(120).reload().wait(1);
  eq(w.shown, [], 'stays away while the switch is on, also after a reload');
  w.set(id, 'off').wait(1).set(id, 'on').wait(1);
  eq(w.shown, ['washer'], 'comes with the next change');
}

step('the switch was on long before the display');
{
  const w = wall([washer], { [id]: 'on' }).poll();
  eq([w.shown, w.age], [['washer'], 0], 'counts from the moment somebody can see it, not from yesterday');
  w.wait(16).reload().wait(30);
  eq(w.shown, [], 'and then it is done');
}

step('switched on again while the alert is still up');
{
  const doorbell = { ...washer, message: 'bell', quitMode: 'time', durationMinutes: 5 };
  const w = wall([doorbell], { [id]: 'off' }).set(id, 'on').wait(0.5).set(id, 'off').wait(3.5);
  eq(w.shown, ['bell'], '"only when the time is up" survives the switch going off');
  w.set(id, 'on').wait(0.5).set(id, 'off').wait(3);
  eq([w.shown, w.age], [['bell'], 4], 'a second ring starts the clock again');
  w.wait(2);
  eq([w.shown, w.kept], [[], 0], 'then it is over');
}

step('no time limit');
{
  const w = wall([{ ...washer, durationMinutes: 0 }], { [id]: 'off' }).set(id, 'on').wait(600);
  eq(w.shown, ['washer'], '0 minutes means until the state changes');
  w.set(id, 'off').poll();
  eq(w.shown, [], 'and it did');
  const nan = wall([{ ...washer, durationMinutes: NaN }], { [id]: 'on' }).wait(60);
  eq(nan.shown, ['washer'], 'an empty field is no limit, not zero minutes');
}

step('a second entity takes the alert down');
{
  const door = 'binary_sensor.door';
  const rule = { ...washer, clearEntityId: door, clearStateVal: 'on' };
  const w = wall([rule], { [id]: 'off', [door]: 'off' }).set(id, 'on').wait(1).set(id, 'off').wait(5);
  eq(w.shown, ['washer'], 'stays although the switch is off: it waits for the door');
  w.set(door, 'on').poll();
  eq(w.shown, [], 'the door was opened');
  w.set(door, 'off').wait(1);
  eq([w.shown, w.kept], [[], 0], 'and nothing comes back');

  const any = wall([{ ...rule, clearMatchMode: 'change' }], { [id]: 'off', [door]: 'on' }).set(id, 'on').wait(1);
  eq(any.shown, ['washer'], 'any change: the old state of the door does not count');
  any.set(door, 'off').poll();
  eq(any.shown, [], 'its next change does');
  any.wait(30);
  eq(any.shown, [], 'for good');

  const only = wall([{ ...rule, quitMode: 'entity' }], { [id]: 'off', [door]: 'off' }).set(id, 'on').wait(90);
  eq(only.shown, ['washer'], '"only by the other entity" ignores the 15 minutes');
  only.set(door, 'on').wait(30);
  eq(only.shown, [], 'until the door opens');

  const drop = wall([{ ...rule, dropOnTriggerLoss: true }], { [id]: 'off', [door]: 'off' }).set(id, 'on').wait(1).set(id, 'off').poll();
  eq(drop.shown, [], 'or the switch goes off, if the rule says so');
}

step('Home Assistant is away, and somebody edits the rules');
{
  const w = wall([washer], { [id]: 'off' }).set(id, 'on').wait(1).forget(id).wait(1);
  eq(w.shown, ['washer'], 'no answer is not an answer: the alert stays');
  w.set(id, 'on').poll();
  w.rules = [{ ...washer, message: 'washing machine' }];
  w.poll();
  eq(w.shown, ['washing machine'], 'a new text is on the wall at once');
  w.dismiss();
  w.rules = [{ ...washer, entityId: 'input_boolean.dryer_done', message: 'dryer' }, w.rules[0]];
  w.set('input_boolean.dryer_done', 'on').poll();
  eq(w.shown, ['dryer', 'washing machine'], 'a rule in another place does not inherit what was waved away');
  w.rules = [w.rules[0]];
  w.poll();
  eq(w.shown, ['dryer'], 'a deleted rule takes its alert along');
}

step('Home Assistant restarts');
{
  // Everything gets a new last_changed, although nobody touched a thing.
  const restart = (w, first) => {
    w.forget(id).wait(1);
    if (first) w.set(id, first).wait(1);
    return w.set(id, 'on').wait(1);
  };
  for (const first of [null, 'unavailable', 'unknown']) {
    const how = first ? `, ${first} at first` : '';
    const waved = restart(wall([washer], { [id]: 'off' }).set(id, 'on').wait(1).dismiss().wait(1), first);
    eq(waved.shown, [], `waved away stays away${how}`);
    eq(restart(waved, first).reload().wait(5).shown, [], 'also the second time, and after a reload');
    waved.set(id, 'off').wait(1).set(id, 'on').wait(1);
    eq([waved.shown, waved.age], [['washer'], 1], 'the next real change is a new alert');
    eq(restart(wall([washer], { [id]: 'off' }).set(id, 'on').wait(20), first).shown, [], `expired stays expired${how}`);
  }
  const up = restart(wall([washer], { [id]: 'off' }).set(id, 'on').wait(5));
  eq([up.shown, up.age], [['washer'], 7], 'an alert that is up keeps its clock');
  const gone = wall([washer], { [id]: 'off' }).set(id, 'on').wait(1).dismiss().forget(id).wait(1).set(id, 'off').wait(1);
  eq(gone.kept, 0, 'off after the restart: done with');
  const w = wall([washer], { [id]: 'on' }).wait(1).forget(id).poll().poll();
  eq(w.same, true, 'a long outage does not redraw anything');
}

step('the list a display kept from an older version');
{
  const w = wall([washer], { [id]: 'on' }).old({ rule: washer, key: 'alert-0-1', triggerTime: START - 5 * MIN, configIndex: 0, ack: true }).wait(1);
  eq(w.shown, [], 'waved away before the update stays away');
  w.set(id, 'off').off(0.02).set(id, 'on').poll();
  eq(w.shown, ['washer'], 'and from then on it notices the next change');
}

step('nothing new, nothing to do');
{
  const w = wall([washer], { [id]: 'on' }).poll();
  eq(w.same, false, 'the first poll creates the alert');
  w.wait(1);
  eq(w.same, true, 'the following ones return the very same list: no redraw, no write');
  w.wait(20);
  eq(w.same, true, 'also once it has expired');
}

console.log(`\nAll ${checks} checks passed.`);
