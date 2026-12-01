// When the Christmas and New Year effects run (src/lib/festive/schedule.ts).
// Pure date logic, so it runs on any machine without an app:
//
//   node test/festive/schedule.mjs
//   TZ=Australia/Sydney node test/festive/schedule.mjs   # summer time at Christmas
//
// Every date below is local time — the display's own clock decides.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const temp = await mkdtemp(join(tmpdir(), 'mf-festive-'));
let checks = 0;
const eq = (a, b, m) => { checks += 1; assert.deepEqual(a, b, m); };
const at = (y, mo, d, h = 0, mi = 0, s = 0, ms = 0) => new Date(y, mo - 1, d, h, mi, s, ms);
const day = (dt) => `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;

try {
  const outfile = join(temp, 'schedule.mjs');
  await build({ entryPoints: [join(root, 'src/lib/festive/schedule.ts')], outfile, bundle: true, platform: 'node', format: 'esm' });
  const m = await import(pathToFileURL(outfile).href);

  // First Sunday of Advent: the fourth Sunday before the 25th.
  for (const [year, want] of [[2022, '2022-11-27'], [2023, '2023-12-03'], [2024, '2024-12-01'], [2025, '2025-11-30'], [2026, '2026-11-29'], [2027, '2027-11-28']])
    eq(day(m.firstAdvent(year)), want, `first Advent ${year}`);

  // The season: first Advent 0:00 through 6 January.
  eq(m.inChristmasSeason(at(2026, 11, 28, 23, 59, 59)), false, 'the evening before Advent');
  eq(m.inChristmasSeason(at(2026, 11, 29)), true, 'first Advent, midnight');
  eq(m.inChristmasSeason(at(2026, 12, 31, 23, 59)), true, 'New Year\'s Eve');
  eq(m.inChristmasSeason(at(2027, 1, 6, 23, 59, 59)), true, 'Epiphany, last second');
  eq(m.inChristmasSeason(at(2027, 1, 7)), false, '7 January');
  eq(m.inChristmasSeason(at(2026, 7, 1)), false, 'summer');
  eq(m.inChristmasSeason(at(2026, 11, 1)), false, 'early November');
  eq(day(m.seasonStart(at(2026, 12, 1))), '2026-11-29', 'start, inside');
  eq(day(m.seasonEnd(at(2026, 12, 1))), '2027-01-06', 'end, inside');
  eq(day(m.seasonStart(at(2027, 1, 3))), '2026-11-29', 'start, in January');
  eq(day(m.seasonEnd(at(2027, 1, 3))), '2027-01-06', 'end, in January');
  eq(day(m.seasonStart(at(2027, 3, 1))), '2027-11-28', 'next start, in spring');
  eq(day(m.seasonEnd(at(2027, 3, 1))), '2028-01-06', 'next end, in spring');
  eq(day(m.seasonStart(at(2026, 11, 20))), '2026-11-29', 'start, just before');

  // New Year's Eve, minute by minute.
  for (const [when, want] of [
    [at(2026, 12, 31, 17, 59, 59), 'off'],
    [at(2026, 12, 31, 18), 'calm'],
    [at(2026, 12, 31, 23, 49, 59), 'calm'],
    [at(2026, 12, 31, 23, 50), 'busy'],
    [at(2026, 12, 31, 23, 59, 49, 999), 'busy'],
    [at(2026, 12, 31, 23, 59, 50), 'countdown'],
    [at(2026, 12, 31, 23, 59, 59, 999), 'countdown'],
    [at(2027, 1, 1), 'finale'],
    [at(2027, 1, 1, 0, 2, 59), 'finale'],
    [at(2027, 1, 1, 0, 3), 'after'],
    [at(2027, 1, 1, 0, 19, 59), 'after'],
    [at(2027, 1, 1, 0, 20), 'calm'],
    [at(2027, 1, 1, 0, 59, 59), 'calm'],
    [at(2027, 1, 1, 1), 'off'],
    [at(2027, 1, 2), 'off'],
    [at(2026, 12, 30, 23, 59, 55), 'off'],
  ]) eq(m.newYearPhase(when), want, `phase at ${when.toString().slice(4, 24)}`);

  // What a view with fireworks gets.
  const fw = (o) => m.readFestive({ fireworks: 'gold', ...o });
  eq(m.fireworksPhase(m.readFestive({}), at(2026, 12, 31, 23, 59, 55)), 'off', 'fireworks off stays off at midnight');
  eq(m.fireworksPhase(fw({}), at(2026, 12, 15, 20)), 'off', 'season: no fireworks in mid-December');
  eq(m.fireworksPhase(fw({ when: 'always' }), at(2026, 12, 15, 20)), 'calm', 'always: now and then');
  eq(m.fireworksPhase(fw({ when: 'always' }), at(2026, 7, 1, 12)), 'calm', 'always: even in July');
  eq(m.fireworksPhase(fw({}), at(2026, 12, 31, 23, 59, 55)), 'countdown', 'countdown');
  eq(m.fireworksPhase(fw({ countdown: false }), at(2026, 12, 31, 23, 59, 55)), 'busy', 'no countdown: keeps going');
  eq(m.fireworksPhase(fw({ when: 'always' }), at(2027, 1, 1, 0, 1)), 'finale', 'always: the finale too');

  // The numbers and the greeting.
  eq(m.countdownNumber(at(2026, 12, 31, 23, 59, 50)), 10, '10');
  eq(m.countdownNumber(at(2026, 12, 31, 23, 59, 59, 500)), 1, '1');
  eq(m.countdownNumber(at(2026, 12, 31, 23, 59, 49)), 0, 'not yet');
  eq(m.countdownNumber(at(2027, 1, 1)), 0, 'over');
  eq(m.greetingAge(at(2027, 1, 1)), 0, 'greeting starts at midnight');
  eq(m.greetingAge(at(2027, 1, 1, 0, 0, 11, 999)), 11999, 'greeting still up');
  eq(m.greetingAge(at(2027, 1, 1, 0, 0, 12)), -1, 'greeting gone after 12 s');
  eq(m.greetingAge(at(2026, 12, 31, 23, 59, 59)), -1, 'no greeting before midnight');

  // How often a display looks at the clock.
  eq(m.msUntilNextCheck(at(2026, 12, 31, 23, 59, 20)), 30000, 'lands exactly on 23:59:50');
  eq(m.msUntilNextCheck(at(2026, 12, 31, 23, 59, 49, 900)), 100, 'lands exactly on 23:59:50 (late)');
  eq(m.msUntilNextCheck(at(2026, 12, 31, 23, 59, 55, 300)), 700, 'every second in the countdown');
  eq(m.msUntilNextCheck(at(2027, 1, 1, 0, 0, 5, 250)), 750, 'every second during the greeting');
  const lazy = m.msUntilNextCheck(at(2026, 12, 10, 12, 0, 7, 250));
  eq(lazy > 0 && lazy <= 30000, true, 'otherwise at most every 30 s');

  // Reading what a view stored: unknown is "off", never an error.
  eq(m.readFestive(undefined), m.FESTIVE_DEFAULTS, 'nothing stored');
  eq(m.readFestive('snow'), m.FESTIVE_DEFAULTS, 'a string');
  eq(m.readFestive([1, 2]), m.FESTIVE_DEFAULTS, 'an array');
  eq(m.readFestive({ snow: 'blizzard', frame: 7, fireworks: null, when: 'sometimes' }), m.FESTIVE_DEFAULTS, 'junk values');
  eq(m.readFestive({ snow: 'crystals', snowAmount: 'many', frame: 'garland', fireworks: 'color', countdown: false, front: true, when: 'always' }),
    { snow: 'crystals', snowAmount: 'many', frame: 'garland', fireworks: 'color', countdown: false, front: true, when: 'always' }, 'everything set');
  eq(m.readFestive({ front: 'yes', countdown: 0 }).front, false, 'front only on a real true');
  eq(m.readFestive({ countdown: 0 }).countdown, true, 'countdown only off on a real false');
  eq(m.festiveIsOn(m.readFestive({})), false, 'defaults are off');
  eq(m.festiveIsOn(m.readFestive({ frame: 'gold' })), true, 'a frame alone is on');
  eq(m.decorationsActive(m.readFestive({ frame: 'frost' }), at(2026, 8, 1)), false, 'season: no frost in August');
  eq(m.decorationsActive(m.readFestive({ frame: 'frost', when: 'always' }), at(2026, 8, 1)), true, 'always: frost in August');

  console.log(`festive schedule: ${checks} checks passed (TZ=${process.env.TZ || Intl.DateTimeFormat().resolvedOptions().timeZone})`);
} finally {
  await rm(temp, { recursive: true, force: true });
}
