// Icons on a display without internet (#148): MDI and Lucide come from Magic
// Frame itself, other sets through the server. Against a THROWAWAY instance
// seeded with scripts/seed-demo.mjs (views w-sensor, w-button, w-text).
// Playwright is deliberately not a dependency:
//
//   npm i --no-save playwright && npx playwright install chromium
//   MF_TEST_URL=http://127.0.0.1:3000 node test/icons/offline.mjs [api] [browser]
//
// The browser part cuts the page off from Iconify, the way a wall panel
// without internet is. The machine running this needs internet: the API part
// holds the answers against api.iconify.design itself.
//
// With MF_TEST_SERVER_OFFLINE=1 the server is expected to have no way to
// Iconify either (block api.iconify.design in the app container first): MDI
// and Lucide must still come, other sets must send the display to Iconify.
import assert from 'node:assert/strict';

const BASE = process.env.MF_TEST_URL || 'http://127.0.0.1:3000';
const SERVER_OFFLINE = process.env.MF_TEST_SERVER_OFFLINE === '1';
const ICONIFY = 'https://api.iconify.design';
const parts = process.argv.slice(2);
const want = (p) => !parts.length || parts.includes(p);
let checks = 0;
const ok = (c, m) => { checks += 1; assert.ok(c, m); console.log(`  ok  ${m}`); };
const eq = (a, b, m) => { checks += 1; assert.deepEqual(a, b, m); console.log(`  ok  ${m}`); };
const step = (t) => console.log(`\n── ${t}`);

const ours = async (prefix, names) => {
  const t0 = Date.now();
  const r = await fetch(`${BASE}/api/icons/${prefix}.json?icons=${names.join(',')}`);
  const body = r.status === 200 ? await r.json() : null;
  return { status: r.status, body, ms: Date.now() - t0, cache: r.headers.get('cache-control') };
};
const theirs = async (prefix, names) => (await fetch(`${ICONIFY}/${prefix}.json?icons=${names.join(',')}`)).json();

/** The drawing behind a name, with its size, wherever it sits in an answer. */
const drawing = (set, name, depth = 0) => {
  const icon = set.icons?.[name];
  if (icon) return { body: icon.body, width: icon.width ?? set.width ?? 16, height: icon.height ?? set.height ?? 16 };
  const alias = set.aliases?.[name];
  if (!alias || depth > 5) return null;
  const parent = drawing(set, alias.parent, depth + 1);
  return parent && { ...parent, ...(alias.width ? { width: alias.width } : {}), ...(alias.height ? { height: alias.height } : {}),
    ...(alias.rotate ? { rotate: alias.rotate } : {}), ...(alias.hFlip ? { hFlip: true } : {}), ...(alias.vFlip ? { vFlip: true } : {}) };
};

// A spread of names: every 37th icon of the set and a few aliases.
const sample = async (prefix) => {
  const c = await (await fetch(`${ICONIFY}/collection?prefix=${prefix}`)).json();
  const all = [...new Set([...(c.uncategorized || []), ...Object.values(c.categories || {}).flat()])].sort();
  const aliases = Object.keys(c.aliases || {}).sort();
  return { names: all.filter((_, i) => i % 37 === 0), aliases: aliases.filter((_, i) => i % 97 === 0).slice(0, 20) };
};

const compare = async (prefix) => {
  const { names, aliases } = await sample(prefix);
  const asked = [...names, ...aliases];
  let same = 0;
  const differ = [];
  for (let i = 0; i < asked.length; i += 40) {
    const chunk = asked.slice(i, i + 40);
    const [a, b] = await Promise.all([ours(prefix, chunk), theirs(prefix, chunk)]);
    assert.equal(a.status, 200, `${prefix}: ${a.status} for ${chunk.slice(0, 3).join(',')}…`);
    for (const n of chunk) {
      const x = JSON.stringify(drawing(a.body, n));
      if (x !== 'null' && x === JSON.stringify(drawing(b, n))) same += 1;
      else differ.push(n);
    }
  }
  ok(asked.length > 50, `${prefix}: ${names.length} icons and ${aliases.length} aliases asked`);
  // Iconify hands out today's drawing, the image the one it was built with. An
  // icon redrawn since then differs without anything being wrong here.
  ok(differ.length <= asked.length * 0.05, `${prefix}: ${same} of ${asked.length} drawn exactly as Iconify draws them${differ.length ? ` — differ: ${differ.slice(0, 10).join(', ')}` : ''}`);
};

if (want('api')) {
  step('the answer has the shape Iconify expects');
  let a = await ours('mdi', ['thermometer', 'water-percent', 'molecule-co2', 'solar-power']);
  eq([a.status, a.body.prefix, Object.keys(a.body.icons).sort()], [200, 'mdi', ['molecule-co2', 'solar-power', 'thermometer', 'water-percent']], 'the four sensor icons, under their names');
  ok(a.body.icons.thermometer.body.startsWith('<path') && a.body.icons.thermometer.width === 24 && a.body.icons.thermometer.height === 24, 'with the drawing and its size of 24');
  ok(a.cache === 'public, max-age=86400', `and may be kept a day (${a.cache})`);
  a = await ours('lucide', ['moon', 'coffee', 'lock', 'utensils']);
  eq([a.status, Object.keys(a.body.icons).sort()], [200, ['coffee', 'lock', 'moon', 'utensils']], 'the Lucide icons of the button and text views');

  if (!SERVER_OFFLINE) {
    // Offline the server cannot fill in icons newer than the shipped ones, so
    // this runs only with the server online.
    step('the same drawings as Iconify, across both shipped sets');
    await compare('mdi');
    await compare('lucide');
  }

  step('what is not an icon');
  a = await ours('mdi', ['thermometer', 'no-such-icon-anywhere']);
  eq([a.status, Object.keys(a.body.icons), a.body.not_found], [200, ['thermometer'], ['no-such-icon-anywhere']], 'the known one comes, the unknown one is named as missing');
  ok(a.cache === 'no-store', 'an answer with a gap is not kept');
  for (const [what, url] of [
    ['no names', '/api/icons/mdi.json'],
    ['a name with a capital', '/api/icons/mdi.json?icons=Home'],
    ['a path in the name', '/api/icons/mdi.json?icons=..%2F..%2Fpackage'],
    ['a path in the set', '/api/icons/..%2Fpackage.json?icons=home'],
    ['no .json', '/api/icons/mdi?icons=home'],
    ['101 names', `/api/icons/mdi.json?icons=${Array.from({ length: 101 }, (_, i) => `a${i}`).join(',')}`],
  ]) {
    const r = await fetch(`${BASE}${url}`);
    ok(r.status === 400 || r.status === 404, `${what}: ${r.status}, nothing read`);
  }

  step(SERVER_OFFLINE ? 'another set, with the server cut off from Iconify' : 'another set, through the server');
  a = await ours('ph', ['house-bold', 'lightbulb']);
  if (SERVER_OFFLINE) {
    eq(a.status, 503, 'the server says it cannot help, so the display asks Iconify itself');
  } else {
    eq([a.status, Object.keys(a.body.icons).sort()], [200, ['house-bold', 'lightbulb']], 'Phosphor icons come through the server');
    eq(drawing(a.body, 'lightbulb'), drawing(await theirs('ph', ['lightbulb']), 'lightbulb'), '…drawn as Iconify draws them');
    a = await ours('ph', ['house-bold', 'lightbulb']);
    ok(a.status === 200 && a.ms < 1000, `the second time from memory (${a.ms} ms)`);
  }
}

if (want('browser')) {
  const { chromium } = await import('playwright');
  const browser = await chromium.launch();
  try {
    step('a display without internet: Iconify is out of reach');
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const toIconify = [];
    const toUs = [];
    await ctx.route(/iconify\.design/, (route) => { toIconify.push(route.request().url()); return route.abort('internetdisconnected'); });
    ctx.on('request', (r) => { if (r.url().includes('/api/icons/')) toUs.push(r.url()); });
    for (const [view, prefix, count] of [['w-sensor', 'mdi', 4], ['w-button', 'lucide', 3], ['w-text', 'lucide', 1]]) {
      const page = await ctx.newPage();
      const errs = [];
      page.on('pageerror', (e) => errs.push(String(e)));
      await page.goto(`${BASE}/view/${view}`, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('.react-grid-item', { timeout: 20_000 });
      const drawn = await page
        .waitForFunction((n) => {
          const svgs = [...document.querySelectorAll('.react-grid-item svg.iconify')].filter((s) => s.innerHTML.length > 20);
          return svgs.length >= n ? svgs.length : false;
        }, count, { timeout: 15_000 })
        .then((h) => h.jsonValue())
        .catch(() => 0);
      eq(drawn, count, `${view}: all ${count} ${prefix} icons are drawn`);
      ok(errs.length === 0, `${view}: no errors on the page${errs.length ? `: ${errs.join(' | ')}` : ''}`);
      await page.close();
    }
    ok(toUs.length > 0, `the icons came from Magic Frame (${toUs.length} requests to /api/icons)`);
    eq(toIconify, [], 'and nothing had to go to Iconify');
    await ctx.close();

    // A view with an icon from a set Magic Frame does not ship: a copy of the
    // text view, its icon swapped for Phosphor's cat. Needs an account.
    step(SERVER_OFFLINE
      ? 'an icon from another set, server cut off, display WITH internet'
      : 'an icon from another set, display without internet');
    const email = process.env.MF_TEST_EMAIL;
    if (!email) {
      console.log('  (skipped: needs MF_TEST_EMAIL and MF_TEST_PASSWORD)');
    } else {
      const login = await fetch(`${BASE}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password: process.env.MF_TEST_PASSWORD }),
      });
      const cookie = (login.headers.getSetCookie?.() ?? []).map((c) => c.split(';')[0]).join('; ');
      assert.ok(login.ok && cookie, `sign-in failed: ${login.status}`);
      const VIEW = 'icons-other';
      await fetch(`${BASE}/api/dashboards`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', cookie },
        body: JSON.stringify({ id: VIEW, name: VIEW, sourceId: 'w-text', orientation: 'landscape' }),
      }); // 400 when it is there from an earlier run — fine
      const view = await (await fetch(`${BASE}/api/layout/get?dashboardId=${VIEW}&t=${Date.now()}`, { headers: { cookie } })).json();
      assert.ok(Array.isArray(view.layout) && view.layout.length, `no ${VIEW} view`);
      const r = await fetch(`${BASE}/api/layout/sync`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', cookie },
        body: JSON.stringify({
          dashboardId: VIEW,
          layout: view.layout.map((w) => ({ ...w, config: { ...w.config, icon: 'ph:cat' } })),
          wallpaper: view.wallpaper,
          settings: view.settings,
        }),
      });
      assert.ok(r.ok, `sync ${r.status} ${await r.text()}`);

      const ctx2 = await browser.newContext({ viewport: { width: 800, height: 600 } });
      const direct = [];
      if (SERVER_OFFLINE) ctx2.on('request', (q) => { if (/iconify\.design/.test(q.url())) direct.push(q.url()); });
      else await ctx2.route(/iconify\.design/, (route) => { direct.push(route.request().url()); return route.abort('internetdisconnected'); });
      const page = await ctx2.newPage();
      await page.goto(`${BASE}/view/${VIEW}`, { waitUntil: 'domcontentloaded' });
      const drawn = await page
        .waitForFunction(() => [...document.querySelectorAll('.react-grid-item svg.iconify')].some((s) => s.innerHTML.length > 20), null, { timeout: 15_000 })
        .then(() => true)
        .catch(() => false);
      ok(drawn, 'the Phosphor cat is drawn');
      if (SERVER_OFFLINE) ok(direct.length > 0, `…because the display fetched it from Iconify itself (${direct.length} requests)`);
      else eq(direct, [], '…by the server, the display never went to Iconify');
      await ctx2.close();
    }
  } finally {
    await browser.close();
  }
}

console.log(`\nAll ${checks} checks passed.`);
