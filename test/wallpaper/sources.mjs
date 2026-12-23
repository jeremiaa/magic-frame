// Unit tests for the "Image URL" list (#136) and the generated pictures (#142).
// No network: the picture service is played by a function with a clock.
//
//   node test/wallpaper/sources.mjs
//
// Needs Node 22.18 or newer (runs the TypeScript source directly).
import assert from 'node:assert/strict';
import { mock } from 'node:test';
import { playableImageUrls, readImageUrls } from '../../src/lib/wallpaper-engine/image-urls.ts';
import { GENERATED_COUNT, generatedUrls, loadOneByOne } from '../../src/lib/wallpaper-engine/generated.ts';

let checks = 0;
const ok = (cond, msg) => { checks += 1; assert.ok(cond, msg); };
const eq = (actual, expected, msg) => { checks += 1; assert.deepEqual(actual, expected, msg); };
const step = (title) => console.log(`\n── ${title}`);
const values = (raw) => readImageUrls(raw).map((e) => e.value);

step('one field, several addresses');
const A = 'https://example.com/image1.jpg';
const B = 'https://example.com/image2.jpg';
const C = 'http://192.0.2.7/image 3.jpg'.replace(' ', '%20');
eq(values(A), [A], 'a single address stays a single address');
eq(values(`${A};${B};${C}`), [A, B, C], 'semicolons, as asked for in #136');
eq(values(`${A},${B},${C}`), [A, B, C], 'commas, as asked for in #136');
eq(values(`${A}\n${B}\r\n\n  ${C}  `), [A, B, C], 'one per line, with blank lines and spaces');
eq(values(`${A} , ${B} ;  ${C};`), [A, B, C], 'spaces around the separators and one at the end');
eq(values(`${A} ${B}`), [A, B], 'pasted with only a space in between');
eq(values(`${A}\n${A}`), [A], 'the same address twice counts once');
eq(values(''), [], 'an empty field is an empty list');
eq([values(undefined), values(null)], [[], []], 'so is a view that never stored one');

step('addresses that contain the separators');
const cloudinary = 'https://res.cloudinary.com/demo/image/upload/w_1080,h_720,c_fill/beach.jpg';
eq(values(cloudinary), [cloudinary], 'commas inside an address do not split it');
const nested = 'https://images.example.com/cdn/width=80,quality=75/https://files.example.com/x.jpg';
eq(values(nested), [nested], 'an address inside an address stays whole');
const proxied = 'https://images.example.com/?url=https://files.example.com/x.jpg;v=2';
eq(values(proxied), [proxied], 'so does one passed as a parameter');
const inline = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';
eq(values(inline), [inline], 'an inline picture stays whole');
eq(values(`${cloudinary},${A}`), [cloudinary, A], 'and still splits before the next address');

step('what is not an address');
eq(readImageUrls('beach.jpg').map((e) => e.ok), [false], 'a bare file name is marked');
eq(readImageUrls('www.example.com/x.jpg').map((e) => e.ok), [false], 'so is an address without http');
eq(readImageUrls('https://').map((e) => e.ok), [false], 'and half an address');
eq(readImageUrls(`${A}\nftp://example.com/x.jpg`).map((e) => e.ok), [true, false], 'the good one next to it stays good');
eq(readImageUrls('/wallpapers/mf-01.jpg\n//cdn.example.com/x.jpg').map((e) => e.ok), [true, true], 'paths on this server work as before');
eq(playableImageUrls(`${A}\nbeach.jpg`), [A], 'a display skips what cannot load');
eq(playableImageUrls('beach.jpg'), ['beach.jpg'], 'nothing recognisable is tried as before');
eq(playableImageUrls(''), [], 'nothing in, nothing to play');

step('generated pictures: the same set for everybody, for a day');
const today = generatedUrls('nature,dark', '2026-12-23');
eq(today.length, GENERATED_COUNT, 'twenty pictures');
eq(new Set(today).size, GENERATED_COUNT, 'all different');
eq(generatedUrls('nature,dark', '2026-12-23'), today, 'a second display asks for the very same pictures');
ok(!generatedUrls('nature,dark', '2026-12-24').some((u) => today.includes(u)), 'the next day brings other ones');
ok(!generatedUrls('sea', '2026-12-23').some((u) => today.includes(u)), 'another theme as well');
ok(today.every((u) => Number(new URL(u).searchParams.get('seed')) < 2 ** 31), 'the seeds fit into what the service accepts');
ok(generatedUrls('a&seed=1/../x?y', '2026-12-23')[0].startsWith('https://image.pollinations.ai/prompt/a%26seed%3D1%2F..%2Fx%3Fy%20'), 'the words cannot change the request');

step('generated pictures: one at a time, at the pace of the service');
mock.timers.enable({ apis: ['setTimeout', 'Date'] });
const settle = async () => { for (let i = 0; i < 10; i += 1) await Promise.resolve(); };
// The service as measured on 23 December 2026: one new picture per 45 s and
// network, refusals do not push that back, finished pictures come at once.
const service = ({ takesMs = 6_000, down = false } = {}) => {
  let last = -Infinity;
  const finished = new Set();
  const log = [];
  return {
    log,
    set down(v) { down = v; },
    load: (url) => new Promise((resolve) => {
      const now = Date.now();
      if (down) { log.push([now, 'down']); return resolve(false); }
      if (finished.has(url)) { log.push([now, 'cached']); return setTimeout(() => resolve(true), 200); }
      if (now - last < 45_000) { log.push([now, 402]); return resolve(false); }
      last = now; finished.add(url); log.push([now, 'new']);
      return setTimeout(() => resolve(true), takesMs);
    }),
  };
};
const run = async (ms) => { for (let left = ms; left > 0; left -= 100) { mock.timers.tick(Math.min(100, left)); await settle(); } };

{
  const s = service();
  let ready = 0;
  const stop = loadOneByOne(today.slice(0, 5), s.load, (n) => { ready = n; });
  await run(5_000);
  eq(ready, 0, 'nothing is shown before it is there');
  await run(2_000);
  eq(ready, 1, 'the first picture as soon as it is made');
  await run(5 * 60_000);
  eq(ready, 5, 'all five within five minutes');
  eq(s.log.filter(([, r]) => r === 402).length, 0, 'without running into the limit once');
  const before = s.log.length;
  await run(10 * 60_000);
  eq(s.log.length, before, 'then it is quiet');

  // A second display in the same home: everything is ready.
  let second = 0;
  const stopSecond = loadOneByOne(today.slice(0, 5), s.load, (n) => { second = n; });
  await run(3_000);
  eq(second, 5, 'a second display has all of them within seconds');
  stop(); stopSecond();
}
{
  // Two displays start together: they share one limit.
  const s = service();
  const ready = [0, 0];
  const stops = [0, 1].map((i) => loadOneByOne(today.slice(0, 4), s.load, (n) => { ready[i] = n; }));
  await run(8 * 60_000);
  eq(ready, [4, 4], 'two displays at once both end up with every picture');
  stops.forEach((s2) => s2());
}
{
  const s = service({ down: true });
  let ready = 0;
  const stop = loadOneByOne(today, s.load, (n) => { ready = n; });
  await run(60 * 60_000);
  eq(ready, 0, 'service away: nothing is claimed to be there');
  ok(s.log.length <= 6 + 6, `and it is asked rarely, ${s.log.length} times in an hour`);
  s.down = false;
  await run(11 * 60_000);
  ok(ready >= 1, 'it recovers by itself');
  stop();
  const asked = s.log.length;
  await run(60 * 60_000);
  eq(s.log.length, asked, 'after stopping nobody asks any more');
}
mock.timers.reset();

console.log(`\nAll ${checks} checks passed.`);
