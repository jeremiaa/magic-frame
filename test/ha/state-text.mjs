// What a tile writes when Home Assistant reports a point in time.
//
//   node test/ha/state-text.mjs
//
// Runs itself again in three other time zones. Needs Node 22.18 or newer (runs
// the TypeScript source directly).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { stateText, valueText } from '../../src/lib/ha/state-text.ts';

const ZONE = process.env.TZ;
if (!ZONE) {
  for (const TZ of ['Europe/Berlin', 'UTC', 'America/New_York', 'Pacific/Auckland']) {
    const run = spawnSync(process.execPath, ['--no-warnings', fileURLToPath(import.meta.url)], { env: { ...process.env, TZ }, encoding: 'utf8' });
    process.stdout.write(run.stdout + run.stderr);
    if (run.status !== 0) process.exit(1);
  }
  process.exit(0);
}

let checks = 0;
const now = new Date(2026, 11, 23, 14, 0).getTime(); // Wednesday, on the clock of this display
const de = { locale: 'de-DE', hour12: false, now };
const en = { locale: 'en-US', hour12: true, now };
const tidy = (s) => s.replace(/[\u202f\u00a0]/g, ' ');
const is = (state, expected, options = de, entity_id = 'sensor.next_alarm') => {
  checks += 1;
  assert.equal(tidy(stateText({ entity_id, state }, options)), expected, `${state} on a ${options.locale} display in ${ZONE}`);
};
/** The same moment, the way Home Assistant writes it: in UTC. */
const utc = (y, mo, d, h, mi) => new Date(y, mo - 1, d, h, mi).toISOString().replace('Z', '+00:00');

// A moment, in the time zone of the display.
is(utc(2026, 12, 23, 18, 5), '18:05');
is(utc(2026, 12, 23, 0, 0), '00:00');
is(utc(2026, 12, 24, 6, 30), 'morgen 06:30');
is(utc(2026, 12, 22, 23, 59), 'gestern 23:59');
is(utc(2026, 12, 26, 9, 0), 'Sa 09:00');
is(utc(2026, 12, 29, 9, 0), 'Di 09:00');
is(utc(2026, 12, 30, 9, 0), '30. Dez. 09:00');   // a week from today: the weekday would mean today
is(utc(2026, 12, 21, 9, 0), '21. Dez. 09:00');   // two days ago: "Mo" would read like next Monday
is(utc(2027, 1, 4, 9, 0), '4. Jan. 2027 09:00');
is(utc(2026, 12, 24, 6, 30), 'tomorrow 6:30 AM', en);
is(utc(2026, 12, 23, 18, 5), '6:05 PM', en);
is(utc(2026, 12, 26, 9, 0), 'Sat 9:00 AM', en);
is(utc(2026, 12, 30, 9, 0), 'Dec 30 9:00 AM', en);
is(utc(2026, 12, 24, 6, 30), 'i morgen 06:30', { locale: 'nb-NO', hour12: false, now });
is(utc(2026, 12, 24, 6, 30), 'amanhã 06:30', { locale: 'pt-BR', hour12: false, now });
// The other ways to write one.
is(utc(2026, 12, 23, 18, 5).replace('+00:00', 'Z'), '18:05');
is(utc(2026, 12, 23, 18, 5).replace('T', ' ').replace('.000', '.123456'), '18:05');

// A date, a date with a time, a time: no time zone, so none is applied.
is('2026-12-23', 'heute');
is('2026-12-24', 'morgen');
is('2026-12-26', 'Samstag');
is('2027-02-01', '1. Feb. 2027');
is('2026-12-24 06:30:00', 'morgen 06:30', de, 'input_datetime.alarm');
is('06:30:00', '06:30', de, 'input_datetime.alarm');
is('18:30:00', '6:30 PM', en, 'time.lights_out');

// Everything else stays exactly what Home Assistant says.
for (const state of ['on', 'charging', '21.4', '-3', '', 'unavailable', '00:12:30', '1:05', '2026', '2026.12.1', '12-24',
  '2026-02-31', '2026-13-01', '2026-12-24T99:00:00+00:00', 'since 2026-12-24', '20261224']) is(state, state);
checks += 2;
assert.equal(stateText(null, de), '');
assert.equal(stateText({ entity_id: 'sensor.x', state: 21 }, de), '21');

// Tiles that show values: rounded where asked, a dash without one. A moment
// starts with a year and must not end up as "2026.0".
for (const [state, decimals, expected] of [
  ['21.456', 1, '21.5'], ['21.456', undefined, '21.456'], ['5', 2, '5.00'], ['charging', 1, 'charging'],
  ['unavailable', 1, '—'], ['unknown', undefined, '—'], [undefined, 1, '—'], ['', 1, ''],
  [utc(2026, 12, 24, 6, 30), 1, 'morgen 06:30'], ['2026-12-23', 0, 'heute'],
]) {
  checks += 1;
  assert.equal(tidy(valueText({ entity_id: 'sensor.x', state }, de, decimals)), expected, `value of ${state} with ${decimals} decimals`);
}
checks += 1;
assert.equal(valueText(undefined, de, 1), '—');

console.log(`state text: ${checks} checks passed (TZ=${ZONE})`);
