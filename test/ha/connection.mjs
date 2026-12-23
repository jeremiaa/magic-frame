// The one connection to Home Assistant, against a Home Assistant that misbehaves.
//
//   node test/ha/connection.mjs
//
// Real WebSockets on 127.0.0.1, the real class from src/, only the waiting times
// are shorter. Needs Node 22.18 or newer (runs the TypeScript source directly)
// and the installed dependencies (`ws`).
import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { WebSocketServer } from 'ws';
import { HaConnection } from '../../src/lib/ha-bridge/connection.ts';

let checks = 0;
const ok = (cond, msg) => { checks += 1; assert.ok(cond, msg); };
const eq = (actual, expected, msg) => { checks += 1; assert.deepEqual(actual, expected, msg); };
const step = (title) => console.log(`\n── ${title}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (cond, what, ms = 3000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (cond()) return; await sleep(5); }
  throw new Error(`waited ${ms} ms in vain: ${what}`);
};

const FAST = { pingMs: 60, silentMs: 150, openMs: 250, retryMs: 40, retryMaxMs: 160, recheckMs: 80 };
const TOKEN = 'good';

/** A Home Assistant with one lamp, and a few ways to go wrong. */
async function fakeHa(port = 0) {
  const ha = {
    lamp: 'off', sockets: 0, logins: 0, pings: 0,
    mute: false,        // takes everything, answers nothing: a frozen or vanished host
    neverGreets: false, // the port is open, Home Assistant is not up yet
  };
  const server = new WebSocketServer({ port, host: '127.0.0.1', path: '/api/websocket' });
  await new Promise((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });
  const state = () => ({ entity_id: 'light.kitchen', state: ha.lamp });
  const subscribed = new Set();
  server.on('connection', (socket) => {
    ha.sockets += 1;
    const say = (m) => { if (!ha.mute) socket.send(JSON.stringify(m)); };
    if (!ha.neverGreets) say({ type: 'auth_required' });
    socket.on('error', () => {});
    socket.on('close', () => subscribed.delete(say));
    socket.on('message', (raw) => {
      const m = JSON.parse(raw.toString());
      if (m.type === 'auth') {
        ha.logins += 1;
        if (m.access_token !== TOKEN) { say({ type: 'auth_invalid' }); socket.close(); return; }
        say({ type: 'auth_ok' });
      }
      if (m.type === 'get_states') say({ id: m.id, type: 'result', success: true, result: [state()] });
      if (m.type === 'subscribe_events') { subscribed.add(say); say({ id: m.id, type: 'result', success: true, result: null }); }
      if (m.type === 'ping') { ha.pings += 1; say({ id: m.id, type: 'pong' }); }
    });
  });
  ha.port = server.address().port;
  ha.url = `http://127.0.0.1:${ha.port}`;
  ha.open = () => server.clients.size;
  ha.turn = (value) => {
    ha.lamp = value;
    for (const say of subscribed) say({ type: 'event', event: { event_type: 'state_changed', data: { new_state: state() } } });
  };
  ha.stop = () => new Promise((resolve) => { for (const c of server.clients) c.terminate(); server.close(resolve); });
  return ha;
}

/** A connection plus everything a display would have been told. */
function display(load, timings = FAST) {
  const c = new HaConnection(load, timings);
  const told = [];
  c.on('status', (s) => told.push(s));
  c.on('snapshot', () => told.push(`lamp ${c.getCached('light.kitchen')?.state}`));
  c.on('state', (e) => told.push(`lamp ${e.state}`));
  c.told = told;
  c.end = () => { c.removeSubscriber(); c.removeSubscriber(); c.reconnect(); };
  return c;
}
const at = (ha, token = TOKEN) => async () => ({ haUrl: ha.url, haToken: token });

const quiet = { warn: console.warn, log: console.log };
const warnings = [];
console.warn = (...a) => warnings.push(a.join(' '));

step('two displays at the same moment share one connection');
{
  const ha = await fakeHa();
  // Reading the settings takes a moment, and that moment used to open two sockets.
  const c = display(async () => { await sleep(20); return { haUrl: ha.url, haToken: TOKEN }; });
  c.addSubscriber();
  c.addSubscriber();
  await until(() => c.isConnected() && c.getCached('light.kitchen'), 'the first snapshot');
  await sleep(60);
  eq([ha.sockets, ha.open()], [1, 1], 'one socket, not two');
  eq(c.getCachedMany(['light.kitchen', 'light.unknown']), { 'light.kitchen': { entity_id: 'light.kitchen', state: 'off' } }, 'the state is there');
  ha.turn('on');
  await until(() => c.getCached('light.kitchen').state === 'on', 'the change');
  eq(c.told, ['connected', 'lamp off', 'lamp on'], 'and the display hears about every step');
  eq(c.awayMs(), 0, 'nothing is missing');
  await sleep(400);
  eq(ha.sockets, 1, 'a quiet house is not a dead one: the connection stays');
  ok(ha.pings >= 3, 'because it is asked for a sign of life');
  c.end(); await ha.stop();
}

step('Home Assistant vanishes without closing the line');
{
  const ha = await fakeHa();
  const c = display(at(ha));
  c.addSubscriber();
  await until(() => c.getCached('light.kitchen'), 'the first snapshot');
  ha.mute = true;
  ha.turn('on');
  const from = Date.now();
  await until(() => !c.isConnected(), 'the display to notice');
  ok(Date.now() - from < FAST.silentMs + 3 * FAST.pingMs, 'it is noticed within two or three questions');
  ok(c.awayMs() >= 0 && c.getStatus() === 'connecting', 'and said');
  eq(c.getCached('light.kitchen').state, 'off', 'the last known value stays on the wall');
  await sleep(300);
  ok(c.awayMs() >= 250, 'the time without news is counted across all attempts');
  ha.mute = false;
  await until(() => c.isConnected() && c.getCached('light.kitchen').state === 'on', 'the missed change');
  eq([c.told.at(-2), c.told.at(-1)], ['connected', 'lamp on'], 'back again, with what changed in the meantime');
  await sleep(40);
  eq(ha.open(), 1, 'no dead sockets are left behind');
  c.end(); await ha.stop();
}

step('a restart: the port is gone, then open, then ready');
{
  const ha = await fakeHa();
  const c = display(at(ha));
  c.addSubscriber();
  await until(() => c.isConnected(), 'the connection');
  const { port } = ha;
  await ha.stop();
  await until(() => !c.isConnected(), 'the display to notice');
  await sleep(300);
  const again = await fakeHa(port);
  again.neverGreets = true;
  again.lamp = 'on';
  await until(() => again.sockets >= 2, 'a second try after a port that says nothing');
  eq(again.logins, 0, 'nothing was sent to a server that has not greeted');
  again.neverGreets = false;
  await until(() => c.getCached('light.kitchen').state === 'on', 'the new state');
  ok(c.isConnected(), 'connected again without anybody reloading a display');
  c.end(); await again.stop();
}

step('a refused token is sent once');
{
  const ha = await fakeHa();
  let token = 'revoked';
  const c = display(async () => ({ haUrl: ha.url, haToken: token }));
  c.addSubscriber();
  await until(() => c.getStatus() === 'refused', 'the refusal');
  await sleep(500);
  c.addSubscriber();
  await sleep(50);
  eq(ha.logins, 1, 'Home Assistant sees one failed login, not one a minute');
  eq(c.getStatus(), 'refused', 'and the display knows why');
  token = TOKEN;
  await until(() => c.isConnected(), 'the new token to be found');
  eq(ha.logins, 2, 'the new token is tried by itself');
  ok(!warnings.some((w) => w.includes('revoked')), 'no token in the log');
  c.end(); await ha.stop();
}

step('set up while the display is already on the wall');
{
  const ha = await fakeHa();
  let cred = { haUrl: '', haToken: '' };
  const c = display(async () => cred);
  c.addSubscriber();
  await until(() => c.getStatus() === 'unconfigured', 'the empty settings');
  cred = { haUrl: ha.url + '/', haToken: TOKEN };
  await until(() => c.isConnected(), 'the first connection');
  // Another address, saved in the settings.
  const other = await fakeHa();
  other.lamp = 'on';
  cred = { haUrl: other.url, haToken: TOKEN };
  c.reconnect();
  eq(c.getCached('light.kitchen'), undefined, 'the old house is forgotten at once');
  await until(() => c.getCached('light.kitchen')?.state === 'on', 'the other house');
  await sleep(40);
  eq([ha.open(), other.open()], [0, 1], 'the old connection is closed');
  c.end(); await ha.stop(); await other.stop();
}

step('saved twice while the settings are still being read');
{
  const ha = await fakeHa();
  const c = display(async () => { await sleep(30); return { haUrl: ha.url, haToken: TOKEN }; });
  c.addSubscriber();
  await sleep(10); c.reconnect();
  await sleep(10); c.reconnect();
  await until(() => c.isConnected(), 'the connection');
  await sleep(120);
  eq([ha.sockets, ha.open()], [1, 1], 'still one socket');
  c.end(); await ha.stop();
}

step('nonsense in the settings, and a database that is away');
{
  const ha = await fakeHa();
  const answers = [
    () => ({ haUrl: 'not an address', haToken: TOKEN }),
    () => { throw new Error('database away'); },
    () => ({ haUrl: ha.url, haToken: TOKEN }),
  ];
  let asked = 0;
  const c = display(async () => answers[Math.min(asked++, 2)]());
  c.addSubscriber();
  await until(() => c.isConnected(), 'the third answer');
  eq(asked, 3, 'neither stops it for good');
  c.end(); await ha.stop();
}

step('nobody is looking');
{
  const closed = await new Promise((resolve) => { const s = createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); }); });
  let asked = 0;
  const c = display(async () => { asked += 1; return { haUrl: `http://127.0.0.1:${closed}`, haToken: TOKEN }; });
  c.addSubscriber();
  await until(() => asked >= 2, 'a second try');
  c.removeSubscriber();
  await sleep(200);
  const before = asked;
  await sleep(400);
  eq(asked, before, 'without a display it stops trying');
  warnings.length = 0;
  c.addSubscriber();
  await sleep(500);
  ok(asked >= before + 2, 'with one it goes on');
  ok(warnings.length <= 1, 'and the log names the problem once, not at every try');
  c.end();
}

step('the line broke while nobody was looking');
{
  const ha = await fakeHa();
  const c = display(at(ha));
  c.addSubscriber();
  await until(() => c.isConnected(), 'the connection');
  c.removeSubscriber();
  const { port } = ha;
  await ha.stop();
  await until(() => !c.isConnected(), 'the end of the line');
  await sleep(300);
  const again = await fakeHa(port);
  c.addSubscriber();
  ok(c.awayMs() < 100, 'a display that comes later is not told about an outage nobody checked');
  await until(() => c.isConnected(), 'the connection');
  c.end(); await again.stop();
}

step('a refused token that is valid again');
{
  const ha = await fakeHa();
  const c = display(at(ha, 'locked'));
  c.addSubscriber();
  await until(() => c.getStatus() === 'refused', 'the refusal');
  c.reconnect(); // what the settings do when the same token is saved once more
  await until(() => ha.logins === 2, 'a second try');
  await until(() => c.getStatus() === 'refused', 'the second refusal');
  await sleep(300);
  eq(ha.logins, 2, 'one try per save, not more');
  c.end(); await ha.stop();
}

console.warn = quiet.warn;
console.log(`\nAll ${checks} checks passed.`);
