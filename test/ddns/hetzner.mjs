// Dynamic DNS with Hetzner: does the record follow, and what do people read when
// it does not?
//
//   node test/ddns/hetzner.mjs
//
// Runs the real provider from src/ over real HTTP against the stand-in in
// fake-hetzner.mjs. Never tried on a real Hetzner account, so if Hetzner behaves
// differently from its own description, this test will not notice. Needs Node
// 22.18 or newer (runs the TypeScript source directly).
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { registerHooks } from 'node:module';
import { fakeHetzner } from './fake-hetzner.mjs';

// What Next does for the source files: `server-only` is a marker, and imports
// come without the file extension.
registerHooks({
  resolve(name, context, next) {
    if (name === 'server-only') return { url: 'data:text/javascript,', shortCircuit: true };
    return next(/^\.{1,2}\/[^.]+$/.test(name) ? `${name}.ts` : name, context);
  },
});
const { hetznerProvider } = await import('../../src/lib/ddns/providers/hetzner.ts');
const { translate } = await import('../../src/lib/i18n/translate.ts');

let checks = 0;
const eq = (actual, expected, msg) => { checks += 1; assert.deepEqual(actual, expected, msg); };
const ok = (cond, msg) => { checks += 1; assert.ok(cond, msg); };
const step = (title) => console.log(`── ${title}`);

const HOME = '198.51.100.7';
const MOVED = '203.0.113.20';

// The provider asks once a second whether a change is through. Not here.
const realTimeout = globalThis.setTimeout;
globalThis.setTimeout = (fn, ms, ...rest) => realTimeout(fn, Math.min(ms, 5), ...rest);

const realFetch = globalThis.fetch;
let via = '';
globalThis.fetch = (url, init) => {
  assert.ok(String(url).startsWith('https://api.hetzner.cloud/v1/'), `talks to somebody else: ${url}`);
  return realFetch(String(url).replace('https://api.hetzner.cloud', via), init);
};

/** One zone, one way to update it, and a list of what was asked for. */
async function withZone(options, run) {
  const hz = fakeHetzner(options);
  const server = createServer(hz.handler);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  via = `http://127.0.0.1:${server.address().port}`;
  const update = (ip, params = {}) => hetznerProvider.update({ apiToken: 'write', zone: hz.zone, record: `home.${hz.zone}`, ...params }, ip);
  const asked = () => hz.calls.splice(0).map((c) => `${c.method} ${c.path.replace('/v1/zones/', '')}`);
  try { await run(hz, update, asked); } finally { server.close(); server.closeAllConnections(); }
}
/** What went wrong, as the settings page shows it. */
const failure = async (promise) => { try { await promise; } catch (e) { return e; } throw new Error('did not fail'); };

step('the name follows the address');
await withZone({}, async (hz, update, asked) => {
  eq(await update(HOME), { changed: true, recordIp: HOME }, 'a new name is created');
  eq(hz.sets.get('home/A'), { ttl: 60, records: [{ value: HOME }] }, 'with a short lifetime');
  eq(asked(), ['GET example.com/rrsets/home/A', 'POST example.com/rrsets'], 'in two requests');

  eq(await update(HOME), { changed: false, recordIp: HOME }, 'nothing to do');
  eq(asked(), ['GET example.com/rrsets/home/A'], 'so nothing is written');

  eq(await update(MOVED), { changed: true, recordIp: MOVED }, 'a new address');
  eq(hz.values('home/A'), [MOVED], 'replaces the old one');
  eq(asked(), ['GET example.com/rrsets/home/A', 'POST example.com/rrsets/home/A/actions/set_records'], 'in the same record');
});

step('what somebody set up by hand stays');
await withZone({}, async (hz, update) => {
  hz.sets.set('home/A', { ttl: 300, records: [{ value: HOME, comment: 'the house' }] });
  hz.sets.set('home/TXT', { ttl: null, records: [{ value: '"hello"' }] });
  hz.sets.set('www/A', { ttl: null, records: [{ value: HOME }] });
  await update(MOVED);
  eq(hz.sets.get('home/A'), { ttl: 300, records: [{ value: MOVED, comment: 'the house' }] }, 'lifetime and comment');
  eq(hz.values('home/TXT'), ['"hello"'], 'other types under the same name');
  eq(hz.values('www/A'), [HOME], 'other names');

  for (const both of [[HOME, MOVED], [MOVED, HOME]]) {
    hz.sets.set('home/A', { ttl: null, records: both.map((value) => ({ value })) });
    eq(await update(MOVED), { changed: true, recordIp: MOVED }, 'two addresses, one of them ours');
    eq(hz.values('home/A'), [MOVED], 'the name leads here and nowhere else');
  }
});

step('names, the way people type them');
for (const [zone, typedZone, record, expected] of [
  ['example.com', 'example.com', 'home', 'home/A'],
  ['example.com', 'example.com', 'home.example.com', 'home/A'],
  ['example.com', ' Example.COM. ', 'Home.Example.com.', 'home/A'],
  ['example.com', 'example.com', 'a.b.example.com', 'a.b/A'],
  ['example.com', 'example.com', '*.home', '*.home/A'],
  ['example.com', 'example.com', '1', '1/A'],
  ['example.com', 'example.com', '@', '@/A'],
  ['example.com', 'example.com', 'example.com', '@/A'],
  ['example.com', 'example.com', 'notexample.com', 'notexample.com/A'],
  ['xn--mller-kva.example', 'Müller.example', 'küche.müller.example', 'xn--kche-0ra/A'],
]) {
  await withZone({ zone }, async (hz, update, asked) => {
    await update(HOME, { zone: typedZone, record });
    eq([...hz.sets.keys()], [expected], `"${record}" in "${typedZone}"`);
    eq(asked()[0], `GET ${zone}/rrsets/${expected}`, 'and is read back under the same name');
    eq(await update(HOME, { zone: typedZone, record }), { changed: false, recordIp: HOME }, 'also the second time');
  });
}

step('Hetzner takes its time');
await withZone({}, async (hz, update, asked) => {
  hz.polls = 3;
  await update(HOME);
  eq(hz.values('home/A'), [HOME], 'done means done');
  eq(asked().filter((a) => a.includes('actions/')).length, 3, 'after three questions');

  hz.polls = 1000;
  const late = await failure(update(MOVED));
  eq(late.name, 'TimeoutError', 'waiting has an end, and it is not a refusal');
  ok(/noch nicht eingetragen/.test(late.message), late.message);

  hz.polls = 1; hz.actionError = { code: 'action_failed', message: 'the name servers are on strike' };
  const failed = await failure(update(MOVED));
  eq(failed.message, 'Hetzner: the name servers are on strike', 'their reason is passed on');
  ok(failed.name !== 'TimeoutError', 'and counts as a refusal');
});

step('what people read when it does not work');
await withZone({}, async (hz, update, asked) => {
  const own = [];
  const read = async (what, params, expected) => {
    const { message, name } = await failure(update(HOME, params));
    ok(expected.test(message), `${what}: ${message}`);
    ok(name !== 'TimeoutError', `${what}: a refusal`);
    own.push(message);
  };
  await read('a token from the old DNS Console', { apiToken: 'old' }, /aus der Hetzner Console/);
  eq(asked().length, 1, 'one question is enough to know that');
  await read('a token that may only read', { apiToken: 'read' }, /„Lesen & Schreiben“/);
  await read('a zone in another project', { zone: 'example.org' }, /findet die Zone nicht/);
  eq(hz.sets.size, 0, 'and nothing was changed');
  hz.polls = 1000;
  own.push((await failure(update(HOME))).message);
  for (const text of own) {
    for (const locale of ['en', 'nb', 'nn']) ok(translate(locale, text) !== text, `${locale} is missing: ${text}`);
    ok(translate('nb', text) !== translate('en', text) && translate('nn', text) !== translate('en', text), `Norwegian falls back to English: ${text}`);
  }
  for (const text of [hetznerProvider.description, ...hetznerProvider.fields.flatMap((f) => [f.label, f.help ?? f.label])]) {
    ok(translate('en', text) !== text, `en is missing: ${text}`);
  }

  hz.polls = 0;
  hz.sets.set('home/A', { ttl: null, records: [{ value: MOVED }], locked: true });
  eq((await failure(update(HOME))).message, 'Hetzner: the RRSet is protected', 'everything else in their words');
});

console.log(`\n${checks} checks passed`);
