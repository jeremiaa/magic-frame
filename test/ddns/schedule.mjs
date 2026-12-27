// When does the dynamic DNS timer look up the address, and when does it talk to
// the DNS service?
//
//   node test/ddns/schedule.mjs
//
// Runs the real decisions from src/ minute by minute, for weeks, against a home
// connection and a DNS service made of a few variables. Needs Node 22.18 or
// newer (runs the TypeScript source directly).
import assert from 'node:assert/strict';
import { afterConfirmed, afterRefused, checkDue, providerDue } from '../../src/lib/ddns/schedule.ts';

let checks = 0;
const eq = (actual, expected, msg) => { checks += 1; assert.deepEqual(actual, expected, msg); };
const ok = (cond, msg) => { checks += 1; assert.ok(cond, msg); };
const step = (title) => console.log(`── ${title}`);

const MIN = 60_000;
const HOUR = 60;
const DAY = 24 * HOUR;
const START = Date.parse('2026-12-27T08:00:00Z');
const iso = (ms) => new Date(ms).toISOString();

/** A house with a changing address. */
function home({ intervalMin = 5, readsRecord = false, savedAt = iso(START), memory = {} } = {}) {
  let now = START;
  let ip = '198.51.100.7';
  let accepts = true;
  let m = { ...memory };
  const h = {
    asked: [], // minutes at which the service was spoken to
    looked: [], // minutes at which the address was looked up
    ip: (v) => { ip = v; return h; },
    accepts: (v) => { accepts = v; return h; },
    save: () => { savedAt = iso(now); return h; },
    memory: () => m,
    run(minutes) {
      for (let i = 0; i < minutes; i += 1) {
        now += MIN + (i % 3) - 1; // a timer is never exact to the millisecond
        const at = Math.round((now - START) / MIN);
        if (!checkDue(m, intervalMin, savedAt, now)) continue;
        h.looked.push(at);
        m = { ...m, lastCheck: iso(now) };
        if (!providerDue(m, ip, savedAt, now, readsRecord)) continue;
        h.asked.push(at);
        m = { ...m, ...(accepts ? afterConfirmed(ip, iso(now)) : afterRefused(m, savedAt, iso(now))) };
      }
      return h;
    },
  };
  return h;
}

step('an address that stays the same');
{
  const h = home().run(24 * DAY);
  eq(h.asked, [1], 'the service hears from us once, not every five minutes');
  eq(h.looked.slice(0, 4), [1, 6, 11, 16], 'the address itself is looked up at every interval');
  h.run(30 * DAY);
  eq(h.asked.length, 3, 'after 25 days a sign of life, so the name is not dropped as abandoned');
}

step('the address changes');
{
  const h = home().run(DAY);
  h.ip('203.0.113.20').run(5);
  eq(h.asked.length, 2, 'the service knows within one interval');
  h.run(DAY);
  eq(h.asked.length, 2, '…and is left alone again');
  h.ip('198.51.100.7').run(5);
  eq(h.asked.length, 3, 'going back to an earlier address is a change too');
}

step('the service refuses');
{
  const h = home().accepts(false).run(DAY);
  const gaps = h.asked.slice(1).map((x, i) => x - h.asked[i]);
  eq(gaps.slice(0, 4), [30, 60, 120, 120], 'half an hour of quiet, then an hour, then two');
  ok(h.asked.length <= 14, `a wrong password is tried ${h.asked.length} times a day, not 288 times`);
  h.save().run(1);
  const n = h.asked.length;
  eq(h.asked.at(-1), DAY + 1, 'saving new details tries again within the minute');
  eq(h.memory().refusals, 1, '…and the pauses start short again');
  h.accepts(true).run(30);
  eq(h.asked.length, n + 1, 'the next try after the pause goes through');
  h.run(DAY);
  eq(h.asked.length, n + 1, '…and then it is quiet');
  eq(h.memory().refusals, 0, 'the refusals are forgotten');
}

step('a service that looks at the record first (Cloudflare)');
{
  const h = home({ readsRecord: true }).run(HOUR);
  eq(h.asked, h.looked, 'may be asked every time, it only writes when something differs');
  eq(h.asked.length, 12, 'twelve times an hour');
  const no = home({ readsRecord: true }).accepts(false).run(3 * HOUR);
  eq(no.asked, [1, 31, 91], 'but a refused token gets the same pause');
}

step('the shortest interval');
eq(home({ intervalMin: 1 }).run(60).looked.length, 60, 'one minute means every minute, although the timer jitters');

step('what an older version left behind');
{
  const old = { lastCheck: iso(START - 40 * DAY * MIN), lastIp: '198.51.100.7' };
  const h = home({ savedAt: null, memory: old }).run(3 * DAY);
  eq(h.asked, [1], 'one question to get to know each other, then quiet');
}

step('a clock that was wrong');
{
  const ahead = { lastCheck: iso(START + 400 * DAY * MIN), lastIp: '198.51.100.7', confirmedAt: iso(START + 400 * DAY * MIN) };
  const h = home({ savedAt: null, memory: ahead }).run(10);
  eq(h.looked, [1, 6], 'times from the future do not stop the timer');
}

console.log(`\nschedule: ${checks} checks passed`);
