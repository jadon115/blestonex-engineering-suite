// End-to-end test of drawing and ending lines and wires, with mouse and touch, on a blank sheet.
// Needs no client drawing. Usage: npm run build && node tests/e2e/lines.mjs   (needs Chrome; set CHROME=/path/to/chrome)
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '../..');
const PORT = 4177;
const OUT = process.env.BES_E2E_OUT;
let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${msg}`); if (!cond) failures++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const server = process.env.BES_URL ? null : spawn(path.join(ROOT, 'node_modules/.bin/vite'), ['preview', '--port', String(PORT), '--strictPort'], { cwd: ROOT, stdio: 'ignore' });
const URL0 = process.env.BES_URL || `http://localhost:${PORT}/`;
for (let i = 0; server && i < 100; i++) { if (await fetch(URL0).then((r) => r.ok, () => false)) break; await sleep(150); }
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome' });

async function open(options) {
  const ctx = await browser.newContext(options);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(URL0);
  await page.getByText('New project').first().click();
  await page.locator('.modal input').nth(0).fill('LINES');
  await page.getByRole('button', { name: 'Create' }).click();
  await page.getByRole('button', { name: 'Add blank A4 sheet' }).click();
  await page.locator('.sheet-table tbody tr').first().getByRole('button', { name: 'Mark up' }).click();
  await page.locator('.blank-sheet').waitFor();
  await sleep(300);
  await page.getByTitle('Fit sheet (F)').click();
  await sleep(200);
  const box = await page.locator('.blank-sheet').boundingBox();
  const at = (fx, fy) => [box.x + box.width * fx, box.y + box.height * fy];
  const marks = async () => {
    await sleep(900); // autosave
    return page.evaluate(async () => {
      const db = await new Promise((r) => { const q = indexedDB.open('bes'); q.onsuccess = () => r(q.result); });
      const all = await new Promise((r) => { const q = db.transaction('projects').objectStore('projects').getAll(); q.onsuccess = () => r(q.result); });
      db.close();
      return all[0].marks.map((m) => ({ tool: m.tool, text: m.text, points: m.geom.points }));
    });
  };
  const drafting = () => page.locator('.draft polyline').count();
  const tool = (id) => page.locator(`[data-tool="${id}"]`).click();
  return { ctx, page, errors, at, marks, drafting, tool };
}

async function check(name, fn) { try { await fn(); } catch (e) { ok(false, `${name}: ${e.message.split('\n')[0]}`); } }

async function suite(label, options, touch) {
  const s = await open(options);
  const { page, at, marks, drafting, tool } = s;
  page.setDefaultTimeout(4000);
  const press = (p) => (touch ? page.touchscreen.tap(...p) : page.mouse.click(...p));
  const dbl = async (p) => { if (touch) { await press(p); await sleep(90); await press([p[0] + 5, p[1] + 4]); } else await page.mouse.dblclick(...p); };
  const reset = async () => { await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); };
  let n = 0;

  await check('double-click', async () => {
    await tool('line');
    await press(at(0.2, 0.2)); await sleep(600); await press(at(0.4, 0.2)); await sleep(600);
    await dbl(at(0.4, 0.4));
    const m = await marks();
    ok(m.length === n + 1 && m.at(-1).points.length === 3, `${label}: double-click ends the line at that point (${m.at(-1)?.points.length} points)`);
    ok(!(await drafting()), `${label}: nothing still follows the pointer`);
    n = m.length;
  });
  await reset();

  await check('double-click start', async () => {
    await tool('line');
    await dbl(at(0.6, 0.2)); await sleep(600);
    await press(at(0.8, 0.2)); await sleep(600); await press(at(0.8, 0.2));
    const m = await marks();
    ok(m.length === n + 1 && m.at(-1).points.length === 2, `${label}: a double-click start adds one point; clicking the last point again ends the line`);
    n = m.length;
  });
  await reset();

  await check('quick clicks', async () => {
    await tool('line');
    await press(at(0.2, 0.5)); await press(at(0.3, 0.5)); await press(at(0.3, 0.6)); await press(at(0.4, 0.6));
    ok(await drafting() === 1, `${label}: quick clicks in different places keep drawing`);
    await page.getByRole('button', { name: 'Undo point' }).click();
    if (OUT) await page.screenshot({ path: `${OUT}/lines-${label}.png` });
    await page.getByRole('button', { name: 'Finish line' }).click();
    const m = await marks();
    ok(m.length === n + 1 && m.at(-1).points.length === 3, `${label}: Undo point and Finish line buttons work`);
    n = m.length;
  });
  await reset();

  await check('cancel', async () => {
    await tool('line');
    await press(at(0.2, 0.7));
    await page.locator('.draft-ctl').getByRole('button', { name: 'Cancel' }).click();
    ok(!(await drafting()) && (await marks()).length === n, `${label}: Cancel drops the unfinished line`);
  });
  await reset();

  await check('wire', async () => {
    await tool('wire');
    await press(at(0.6, 0.5)); await sleep(600);
    await dbl(at(0.8, 0.5));
    await sleep(500);
    ok(await page.locator('.modal').count() === 1, `${label}: double-click ends a wire and the wire number box stays open`);
    await page.locator('.modal input').fill('101'); await page.locator('.modal').getByRole('button', { name: 'OK' }).click();
    const m = await marks();
    ok(m.length === n + 1 && m.at(-1).tool === 'wire' && m.at(-1).text === '101' && m.at(-1).points.length === 2, `${label}: wire saved with its number`);
    n = m.length;
  });
  await reset();

  await check('text', async () => {
    await tool('text');
    await press(at(0.5, 0.8)); await sleep(500);
    ok(await page.locator('.modal').count() === 1, `${label}: text box stays open after placing text`);
    await page.locator('.modal').getByRole('button', { name: 'Cancel' }).click();
  });
  ok(s.errors.length === 0, `${label}: no page errors ${s.errors.join('; ')}`);
  await s.ctx.close();
}

try {
  await Promise.all([
    suite('mouse', { viewport: { width: 1366, height: 768 } }, false),
    suite('touch', { viewport: { width: 915, height: 412 }, hasTouch: true, isMobile: true }, true),
  ]);
} finally {
  await browser.close();
  server?.kill();
}
console.log(failures ? `${failures} FAILED` : 'ALL PASS');
process.exit(failures ? 1 : 0);
