// The Christmas and New Year effects in a real browser, against a THROWAWAY
// instance seeded with scripts/seed-demo.mjs (it uses the `home` view and its
// "Kitchen" light). Playwright is deliberately not a dependency:
//
//   npm i --no-save playwright && npx playwright install chromium
//   MF_TEST_URL=http://127.0.0.1:3000 MF_TEST_EMAIL=… MF_TEST_PASSWORD=… \
//     node test/festive/display.mjs [part…]
//
// Parts: off view taps fireworks midnight reduced perf editor. Without parts it
// runs all but perf. It changes the home view's settings and removes the
// festive key again at the end. Set MF_TEST_SHOTS=<dir> to keep screenshots.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';

const BASE = process.env.MF_TEST_URL || 'http://127.0.0.1:3000';
const VIEW = 'home';
const SHOTS = process.env.MF_TEST_SHOTS || '';
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const parts = process.argv.slice(2);
const want = (p) => (parts.length ? parts.includes(p) : p !== 'perf');
let checks = 0;
const ok = (c, m) => { checks += 1; assert.ok(c, m); console.log(`  ok  ${m}`); };
const step = (t) => console.log(`\n── ${t}`);
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: join(SHOTS, `${name}.png`) }); };

const cookieOf = (res) => (res.headers.getSetCookie?.() ?? []).map((c) => c.split(';')[0]).join('; ');
const login = await fetch(`${BASE}/api/auth/login`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: process.env.MF_TEST_EMAIL, password: process.env.MF_TEST_PASSWORD }),
});
const cookie = cookieOf(login);
assert.ok(login.ok && cookie, `sign-in failed: ${login.status}`);

const readView = async () =>
  (await fetch(`${BASE}/api/layout/get?dashboardId=${VIEW}&t=${Date.now()}`, { headers: { cookie } })).json();
const original = await readView();
assert.ok(Array.isArray(original.layout) && original.layout.length, 'the seeded home view is missing — run scripts/seed-demo.mjs');
const setFestive = async (festive) => {
  const settings = { ...(original.settings || {}) };
  if (festive) settings.festive = festive;
  else delete settings.festive;
  const r = await fetch(`${BASE}/api/layout/sync`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', cookie },
    body: JSON.stringify({ dashboardId: VIEW, layout: original.layout, wallpaper: original.wallpaper, settings }),
  });
  assert.ok(r.ok, `sync ${r.status} ${await r.text()}`);
};

const browser = await chromium.launch();
const ctxOpts = { viewport: { width: 1280, height: 800 }, timezoneId: 'Europe/Berlin' };
const errorsOf = (page) => {
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e)));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/Failed to load resource|WebSocket|ERR_/.test(m.text())) errs.push(m.text());
  });
  return errs;
};
const openView = async (ctx) => {
  const page = await ctx.newPage();
  const errs = errorsOf(page);
  await page.goto(`${BASE}/view/${VIEW}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.react-grid-item', { timeout: 20_000 });
  return { page, errs };
};
const noErrors = (errs) => ok(errs.length === 0, `no errors in the console${errs.length ? `: ${errs.join(' | ')}` : ''}`);

try {
  if (want('off')) {
    step('switched off: not a single element');
    await setFestive(null);
    const ctx = await browser.newContext(ctxOpts);
    const { page, errs } = await openView(ctx);
    await page.waitForTimeout(2500);
    ok((await page.locator('[data-festive]').count()) === 0, 'without the setting neither layer renders');
    noErrors(errs);
    await ctx.close();
  }

  if (want('view')) {
    step('snow, fir garland and fireworks on a display without a login');
    await setFestive({ snow: 'crystals', snowAmount: 'some', frame: 'garland', fireworks: 'gold', when: 'always' });
    const ctx = await browser.newContext(ctxOpts);
    const { page, errs } = await openView(ctx);
    await page.waitForSelector('[data-festive="front"] [data-festive-frame="garland"]', { timeout: 15_000 });
    ok(true, 'the garland lies in front of the tiles');
    ok((await page.locator('[data-festive="back"] [data-festive-snow="all"]').count()) === 1, 'the snow falls behind the tiles');
    ok((await page.locator('[data-festive="back"] [data-festive-fireworks="calm"]').count()) === 1, 'now-and-then fireworks behind the tiles');
    const z = await page.evaluate(() => {
      const zi = (sel) => Number(getComputedStyle(document.querySelector(sel)).zIndex);
      return { back: zi('[data-festive="back"]'), front: zi('[data-festive="front"]'), grid: zi('.dashboard-static-grid') };
    });
    ok(z.back < z.grid && z.front > z.grid, `layers: back ${z.back} < tiles ${z.grid} < front ${z.front}`);
    const pe = await page.evaluate(() => [...document.querySelectorAll('[data-festive]')].map((e) => getComputedStyle(e).pointerEvents));
    ok(pe.every((p) => p === 'none'), 'both layers: pointer-events none');
    await page.waitForTimeout(2500);
    await shot(page, 'view-garland-crystals');
    noErrors(errs);
    await ctx.close();
  }

  if (want('taps')) {
    step('taps go through the effects');
    await setFestive({ snow: 'soft', snowAmount: 'many', frame: 'lights-color', front: true, fireworks: 'color', when: 'always' });
    const ctx = await browser.newContext(ctxOpts);
    const { page } = await openView(ctx);
    await page.waitForSelector('[data-festive="front"] [data-festive-snow="near"]', { timeout: 15_000 });
    const hits = await page.evaluate(() =>
      [...document.querySelectorAll('.react-grid-item')].flatMap((el) => {
        const r = el.getBoundingClientRect();
        return [[r.left + r.width / 2, r.top + r.height / 2], [r.left + 12, r.top + 12], [r.right - 12, r.top + 12]].map(([x, y]) => {
          const hit = document.elementFromPoint(x, y);
          return !!hit && !hit.closest('[data-festive]') && el.contains(hit);
        });
      }),
    );
    ok(hits.length > 0 && hits.every(Boolean), `every probed point hits the tile, never an effect (${hits.length} points, corners under the lights too)`);
    const target = page.locator('.react-grid-item').getByText('Kitchen', { exact: true }).first();
    const box = await target.boundingBox();
    const req = page.waitForRequest((r) => r.url().includes('/api/ha/action'), { timeout: 6000 }).catch(() => null);
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    ok(!!(await req), 'a tap on "Kitchen" sends the action, straight through snow and lights');
    await ctx.close();
  }

  if (want('fireworks')) {
    step('a rocket rises and bursts');
    await setFestive({ fireworks: 'color', when: 'always' });
    const ctx = await browser.newContext(ctxOpts);
    const { page } = await openView(ctx);
    await page.waitForSelector('[data-festive-fireworks] canvas', { timeout: 15_000 });
    let lit = 0;
    for (let i = 0; i < 60 && lit <= 50; i++) {
      await page.waitForTimeout(300);
      lit = await page.evaluate(() => {
        const c = document.querySelector('[data-festive-fireworks] canvas');
        const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
        let n = 0;
        for (let k = 3; k < d.length; k += 16) if (d[k] > 30) n++;
        return n;
      });
    }
    ok(lit > 50, `within seconds the sky lights up (${lit} bright samples)`);
    await shot(page, 'view-fireworks');
    await ctx.close();
  }

  if (want('midnight')) {
    step('New Year\'s Eve: countdown, greeting, finale in front (fake clock in the browser)');
    await setFestive({ snow: 'soft', frame: 'gold', fireworks: 'gold' });
    const ctx = await browser.newContext(ctxOpts);
    const page = await ctx.newPage();
    const errs = errorsOf(page);
    await page.clock.install({ time: new Date('2026-12-31T23:59:44+01:00') });
    await page.goto(`${BASE}/view/${VIEW}`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.react-grid-item', { timeout: 20_000 });
    ok((await page.locator('[data-festive-frame="gold"]').count()) === 1, 'gold frame on New Year\'s Eve (holiday season)');
    ok((await page.locator('[data-festive="back"] [data-festive-fireworks="busy"]').count()) === 1, '23:59:4x: busy fireworks, still behind the tiles');
    await page.waitForSelector('[data-festive-countdown="5"]', { timeout: 15_000 });
    ok(true, '23:59:55 shows 5');
    ok((await page.locator('[data-festive-fireworks]').count()) === 0, 'the sky is quiet during the countdown');
    await shot(page, 'midnight-countdown');
    await page.waitForSelector('[data-festive-countdown="greeting"]', { timeout: 12_000 });
    await page.waitForTimeout(1600);
    const text = await page.locator('[data-festive-countdown="greeting"]').innerText();
    ok(/2027/.test(text) && /Frohes neues Jahr|Happy New Year|Godt nytt år|Feliz Ano Novo/i.test(text), `midnight: "${text.replace(/\n/g, ' · ')}"`);
    ok((await page.locator('[data-festive="front"] [data-festive-fireworks="finale"]').count()) === 1, 'the finale runs in front of the tiles');
    await shot(page, 'midnight-greeting');
    await page.clock.runFor(14_000);
    await page.waitForTimeout(500);
    ok((await page.locator('[data-festive-countdown]').count()) === 0, 'the greeting is gone after 12 seconds');
    noErrors(errs);
    await ctx.close();

    step('without the countdown, and on 7 January');
    await setFestive({ snow: 'soft', frame: 'gold', fireworks: 'gold', countdown: false });
    const c2 = await browser.newContext(ctxOpts);
    const p2 = await c2.newPage();
    await p2.clock.install({ time: new Date('2026-12-31T23:59:52+01:00') });
    await p2.goto(`${BASE}/view/${VIEW}`, { waitUntil: 'domcontentloaded' });
    await p2.waitForSelector('.react-grid-item', { timeout: 20_000 });
    await p2.waitForTimeout(1500);
    ok((await p2.locator('[data-festive-countdown]').count()) === 0, 'no countdown: no numbers');
    ok((await p2.locator('[data-festive-fireworks]').count()) === 1, '…and the fireworks keep going');
    await c2.close();
    const c3 = await browser.newContext(ctxOpts);
    const p3 = await c3.newPage();
    await p3.clock.install({ time: new Date('2027-01-07T10:00:00+01:00') });
    await p3.goto(`${BASE}/view/${VIEW}`, { waitUntil: 'domcontentloaded' });
    await p3.waitForSelector('.react-grid-item', { timeout: 20_000 });
    await p3.waitForTimeout(2500);
    ok((await p3.locator('[data-festive]').count()) === 0, '7 January: everything off by itself');
    await c3.close();
  }

  if (want('reduced')) {
    step('reduce motion: only the still border');
    await setFestive({ snow: 'crystals', frame: 'lights-warm', fireworks: 'color', when: 'always' });
    const ctx = await browser.newContext({ ...ctxOpts, reducedMotion: 'reduce' });
    const { page } = await openView(ctx);
    await page.waitForSelector('[data-festive-frame="lights-warm"]', { timeout: 15_000 });
    await page.waitForTimeout(2000);
    ok((await page.locator('[data-festive-snow]').count()) === 0, 'no snow');
    ok((await page.locator('[data-festive-fireworks]').count()) === 0, 'no fireworks');
    const moving = await page.evaluate(() =>
      [...document.querySelectorAll('[data-festive-frame] *')].some((e) => getComputedStyle(e).animationName !== 'none'),
    );
    ok(!moving, 'the lights do not twinkle');
    await ctx.close();
  }

  if (want('perf')) {
    step('main-thread time, 10 seconds each');
    const measure = async (label, festive) => {
      await setFestive(festive);
      const ctx = await browser.newContext(ctxOpts);
      const { page } = await openView(ctx);
      await page.waitForTimeout(4000);
      const cdp = await ctx.newCDPSession(page);
      await cdp.send('Performance.enable');
      const read = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
      const a = await read();
      await page.waitForTimeout(10_000);
      const b = await read();
      await ctx.close();
      const task = b.TaskDuration - a.TaskDuration;
      console.log(`  ${label.padEnd(28)} ${(task * 1000).toFixed(0).padStart(5)} ms of 10 000`);
      return task;
    };
    const off = await measure('off', null);
    const heavy = await measure('crystals, heavy + lights', { snow: 'crystals', snowAmount: 'many', frame: 'lights-color', when: 'always' });
    const light = await measure('gentle, light + garland', { snow: 'soft', frame: 'garland', when: 'always' });
    ok(heavy - off < 0.6, `heaviest snow costs under 6 % of the main thread (+${((heavy - off) * 100).toFixed(1)} %)`);
    ok(light - off < 0.2, `the default amount costs under 2 % (+${((light - off) * 100).toFixed(1)} %)`);
  }

  if (want('editor')) {
    step('editor: view settings, preview, rehearsal, save');
    await setFestive(null);
    const ctx = await browser.newContext({ ...ctxOpts, viewport: { width: 1440, height: 1000 } });
    await ctx.addCookies(cookie.split('; ').map((c) => {
      const [name, ...v] = c.split('=');
      return { name, value: v.join('='), url: BASE };
    }));
    const page = await ctx.newPage();
    const errs = errorsOf(page);
    await page.goto(`${BASE}/editor/views/${VIEW}`, { waitUntil: 'domcontentloaded' });
    // Only once the view has loaded — otherwise loading overwrites the choice.
    await page.waitForSelector('.react-grid-item', { timeout: 20_000 });
    await page.waitForTimeout(1500);
    await page.locator('button[title="View settings"], button[title="View-Einstellungen"]').first().click({ timeout: 20_000 });
    const box = page.locator('[data-festive-settings]');
    await box.waitFor({ timeout: 10_000 });
    ok((await box.locator('[data-festive-preview]').count()) === 0, 'all off: no preview, just three choices');
    await box.locator('select').nth(0).selectOption('crystals');
    await box.locator('[data-festive-preview]').waitFor({ timeout: 5000 });
    ok(true, 'snow on → the preview appears');
    await box.locator('select').nth(2).selectOption('garland');
    await box.locator('select').nth(3).selectOption('color');
    await page.waitForTimeout(2500);
    if (SHOTS) await box.screenshot({ path: join(SHOTS, 'editor-festive.png') });
    ok((await box.locator('[data-festive-preview] [data-festive-frame="garland"]').count()) === 1, 'the preview shows the garland');
    await box.getByRole('button').filter({ hasText: /Mitternacht|midnight|midnatt/i }).click();
    await box.locator('[data-festive-preview] [data-festive-countdown]').first().waitFor({ timeout: 4000 });
    ok(true, '"Try midnight" counts down in the preview');
    await box.locator('[data-festive-preview] [data-festive-countdown="greeting"]').waitFor({ timeout: 9000 });
    ok(true, '…and shows the New Year greeting');
    await page.keyboard.press('Escape');
    await page.mouse.click(5, 5);
    await page.getByRole('button', { name: /^(Save|Speichern|Lagre|Lagra)$/ }).first().click();
    await page.waitForTimeout(2500);
    const saved = (await readView()).settings?.festive;
    ok(saved?.snow === 'crystals' && saved?.frame === 'garland' && saved?.fireworks === 'color' && saved?.when === 'season',
      `saved through the editor: ${JSON.stringify(saved)}`);
    noErrors(errs);
    await ctx.close();
  }
} finally {
  await setFestive(null);
  await browser.close();
}
console.log(`\nfestive display: ${checks} checks passed`);
