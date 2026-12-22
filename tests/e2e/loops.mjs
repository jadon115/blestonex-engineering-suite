// End-to-end test of Loops in real Chrome against the built app, with made-up data only.
// npm run build && node tests/e2e/loops.mjs   (BES_URL=https://.../ tests a published copy)
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';

const ROOT = path.resolve(import.meta.dirname, '../..');
const CHROME = process.env.CHROME || '/usr/bin/google-chrome';
const OUT = process.env.BES_E2E_OUT || '/tmp/bes-e2e-loops';
const PORT = 4176;
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${msg}`); if (!cond) failures++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(fn, ms = 20000, label = 'condition') {
  const t0 = Date.now();
  for (;;) {
    try { const v = await fn(); if (v) return v; } catch { /* retry */ }
    if (Date.now() - t0 > ms) throw new Error(`Timed out waiting for ${label}`);
    await sleep(150);
  }
}
async function pdfText(file) {
  const doc = await pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(file)), isEvalSupported: false, verbosity: 0 }).promise;
  const pages = [];
  for (let i = 1; i <= doc.numPages; i++) pages.push((await (await doc.getPage(i)).getTextContent()).items.map((t) => t.str).join(' '));
  return pages;
}

const server = process.env.BES_URL ? null : spawn(path.join(ROOT, 'node_modules/.bin/vite'), ['preview', '--port', String(PORT), '--strictPort'], { cwd: ROOT, stdio: 'pipe' });
if (server) await waitFor(async () => (await fetch(`http://localhost:${PORT}/`)).ok, 20000, 'preview server');
const URL0 = process.env.BES_URL || `http://localhost:${PORT}/`;

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bes-loops-'));
const ctx = await chromium.launchPersistentContext(dir, { executablePath: CHROME, headless: true, acceptDownloads: true, viewport: { width: 1500, height: 950 }, args: ['--no-first-run'] });
const page = ctx.pages()[0] || await ctx.newPage();
page.setDefaultTimeout(8000);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.addInitScript(() => { delete window.showSaveFilePicker; });
async function download(click, name) {
  const [d] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), click()]);
  const to = path.join(OUT, name || d.suggestedFilename());
  await d.saveAs(to);
  return to;
}
const pstep = (id) => page.locator(`[data-pstep=${id}]`).click();
const lstep = (id) => page.locator(`[data-lstep=${id}]`).click();
const row = (tag) => page.getByTestId('loop-table').locator(`tr[data-tag="${tag}"]`);
const setField = async (loc, v) => { await loc.fill(String(v)); await loc.press('Tab'); };
const paste = 'Tag\tService\tSignal\tLow\tHigh\tUnit\tLocation\tJunction box\tPLC tag\tHigh alarm\nLIT-101\tTank level\tAI\t0\t6\tm\tTank 1\t-JB1\tLT101_PV\t5\nAIT-102\tOxygen\tAI\t0\t20\tmg/l\tTank 1\t-JB1\t\t\nPIT-103\tAir pressure\tAI\t0\t1.6\tbar\tBlower room\t\t\t\nTIT-104\tAir temperature\tAI\t-10\t150\tdegC\t\t\t\t\nXV-105\tValve open\tDI\t\t\t\tTank 1\t\t\t';

try {
  await page.goto(URL0);
  await page.locator('[data-module=loop]').click();
  await page.getByRole('button', { name: 'New project' }).click();
  const m = page.locator('.modal');
  await m.getByLabel('Project number').fill('T-901');
  await m.getByLabel('Project name').fill('Test works');
  await m.getByLabel('Client').fill('Test client');
  await m.getByRole('button', { name: 'Create' }).click();
  await page.getByTestId('loop-step-list').waitFor();
  ok(true, 'new project opens straight into Loops when chosen from the module bar');
  await page.getByRole('button', { name: 'Open Panel Designer' }).click();
  await page.getByTestId('add-panel').click();
  await page.getByTestId('add-receiver').click();
  const rx = page.getByTestId('receivers').locator('tbody tr').first();
  await setField(rx.getByLabel('Channels'), 8);
  await pstep('io');
  await page.getByTestId('io-paste').click();
  await page.getByTestId('io-paste-text').fill(paste);
  await page.locator('.modal').getByRole('button', { name: 'Next' }).click();
  await page.getByTestId('io-preview').click();
  ok(/-JB1/.test(await page.getByTestId('io-import-preview').innerText()), 'import preview shows the junction box');
  await page.getByTestId('io-apply').click();
  await waitFor(async () => (await page.getByTestId('io-table').locator('tbody tr').count()) === 5, 10000, 'five rows');
  await pstep('typicals');
  const ty = page.getByTestId('typical-rows');
  for (const [tag, id] of [['AIT-102', 'typ_ai2w_24v'], ['PIT-103', 'typ_ai2w_card'], ['TIT-104', 'typ_ai2w_24v']]) await ty.locator('tr', { hasText: tag }).locator('select').first().selectOption(id);

  // ---- 1. loop list ----
  await page.locator('[data-module=loop]').click();
  ok(/0 ready, 4 missing data, 1 with no loop sheet/.test(await page.getByTestId('loop-counts').innerText()), 'before Allocate every loop is "missing data", the DI has no loop sheet');
  await page.getByTestId('loop-allocate').click();
  await waitFor(async () => /4 ready/.test(await page.getByTestId('loop-counts').innerText()), 5000, '4 ready');
  ok(true, 'Allocate makes four loops ready');
  ok(await row('LIT-101').getByLabel('H of LIT-101', { exact: true }).inputValue() === '5' && await row('LIT-101').getByLabel('PLC tag of LIT-101').inputValue() === 'LT101_PV', 'imported alarm and PLC tag are in the list');
  await setField(row('LIT-101').getByLabel('HH of LIT-101', { exact: true }), 4);
  ok(/Alarm H \(5\) must be below HH \(4\)/.test(await row('LIT-101').innerText()), 'alarms in the wrong order are refused');
  await setField(row('LIT-101').getByLabel('HH of LIT-101', { exact: true }), 5.5);
  await setField(row('LIT-101').getByLabel('Make of LIT-101'), 'Acme');
  // a second box made from a selection
  await page.getByLabel('Select PIT-103').check();
  await page.getByTestId('route-box').selectOption('new');
  await page.getByTestId('route-apply').click();
  ok(/-JB2/.test(await row('PIT-103').getByRole('combobox').locator('option:checked').innerText()) && /4 ready/.test(await page.getByTestId('loop-counts').innerText()), 'selected loop sent through a new box -JB2 and allocated');
  await page.screenshot({ path: `${OUT}/list.png` });

  // ---- 2. junction boxes ----
  await lstep('boxes');
  const box = (tag) => page.locator(`[data-testid=box-card][data-tag="${tag}"]`);
  ok(/-W101 WH/.test(await box('-JB1').innerText()) && /-W1 GN/.test(await box('-JB1').innerText()), 'box terminals show the instrument cable and the shared cable');
  await setField(box('-JB1').getByLabel('First box terminal of AIT-102'), 10);
  await waitFor(async () => /-XJ1:12/.test(await box('-JB1').innerText()), 5000, 'moved terminals');
  ok(await box('-JB1').getByLabel('Unlock box terminals of AIT-102').count() === 1, 'a typed box terminal is locked');
  await setField(box('-JB1').getByLabel('Box location'), 'Tank 1 handrail');
  await page.screenshot({ path: `${OUT}/boxes.png`, fullPage: true });

  // ---- 3. sheets ----
  await lstep('sheets');
  await page.getByTestId('sheet-svg').waitFor();
  const t1 = await page.getByTestId('sheet-svg').textContent();
  ok(['LIT-101', '-JB1', '-W101', '-W1', '-T1', 'LT101_PV', 'Loop check values', 'Tank 1 handrail'].every((x) => t1.includes(x)), 'first loop sheet shows box, cables, barrier, PLC tag and check values');
  await page.screenshot({ path: `${OUT}/sheet.png` });
  await page.getByTestId('check-values').uncheck();
  await waitFor(async () => !(await page.getByTestId('sheet-svg').textContent()).includes('Loop check values'), 5000, 'no check values');
  ok(true, 'check values switch off for the project');
  await page.getByTestId('check-values').check();
  const opts = await page.getByTestId('loop-pick').locator('option').allInnerTexts();
  ok(opts.filter((o) => /Loop diagram/.test(o)).length === 4 && opts.filter((o) => /Terminal plan/.test(o)).length === 2, `four loops, two box plans (${opts.length} sheets)`);

  // ---- 4. issue ----
  await lstep('lissue');
  await page.getByTestId('lrev-by').fill('NO');
  await page.getByTestId('loop-preview').click();
  await page.locator('.modal').waitFor();
  await page.keyboard.press('Escape');
  const pdf0 = await pdfText(await download(() => page.getByTestId('loop-issue').click(), 'loops-0.pdf'));
  ok(pdf0.length === opts.length && pdf0.every((t) => /First issue/.test(t)), `rev 0 PDF has every sheet (${pdf0.length}) with "First issue"`);
  await page.getByTestId('loop-issued').waitFor();
  ok(/New or changed \(0\)/.test(await page.locator('[role=radiogroup]').innerText()), 'nothing is new after issuing');
  ok(await page.getByTestId('loop-issue').isDisabled(), 'and an empty issue is refused');
  await lstep('list');
  await setField(row('TIT-104').getByLabel('Model of TIT-104'), 'TX-9');
  ok(/changed since 0/.test(await row('TIT-104').innerText()) && /rev 0/.test(await row('LIT-101').innerText()), 'only the edited loop is marked changed');
  await lstep('lissue');
  await page.getByTestId('mode-new').check();
  await page.getByTestId('lrev-desc').fill('Transmitter model added');
  const f1 = await download(() => page.getByTestId('loop-issue').click());
  const pdf1 = await pdfText(f1);
  ok(/T-901-CP1-L_1_loops\.pdf$/.test(f1), `file name carries drawing number and revision (${path.basename(f1)})`);
  ok(pdf1.filter((t) => /Loop diagram/.test(t)).length === 1 && pdf1.some((t) => /Loop diagram TIT-104/.test(t) && /First issue/.test(t) && /Transmitter model added/.test(t)), 'rev 1 holds only the changed loop, with both revisions on it');

  // ---- panel by others ----
  await page.locator('[data-module=panel]').click();
  await pstep('panels');
  await page.getByTestId('panel-by-others').check();
  await pstep('sheets');
  ok(await page.getByTestId('by-others').count() === 1, 'a panel by others offers its loop sheets instead of schematics');
  await page.getByRole('button', { name: 'Open its loop sheets' }).click();
  ok(/by others/.test(await page.getByTestId('sheet-svg').textContent()), 'its loop sheet says "by others"');
  await page.locator('[data-module=panel]').click();
  await pstep('panels');
  await page.getByTestId('panel-by-others').uncheck();
  await pstep('sheets');
  await page.getByTestId('sheet-svg').waitFor();
  await page.getByTestId('sheet-pick').selectOption({ index: 2 });
  ok(/-JB1/.test(await page.getByTestId('sheet-svg').textContent()), 'the panel schematic shows the junction box');

  // ---- reload, offline ----
  await sleep(1200);
  await page.evaluate(() => navigator.serviceWorker?.ready);
  await sleep(1500);
  await page.reload();
  await ctx.setOffline(true);
  await page.reload();
  await page.locator('.card.proj').first().click();
  await page.locator('[data-module=loop]').click();
  ok(/4 ready/.test(await page.getByTestId('loop-counts').innerText()) && /rev 1/.test(await row('TIT-104').innerText()), 'loops, boxes and issue record survive a reload, offline');
  await lstep('lissue');
  await page.getByTestId('mode-pick').check();
  await page.getByLabel('Issue LIT-101').check();
  await page.getByTestId('lrev-desc').fill('Offline issue');
  const pdf2 = await pdfText(await download(() => page.getByTestId('loop-issue').click(), 'loops-2.pdf'));
  ok(pdf2.filter((t) => /Loop diagram/.test(t)).length === 1 && pdf2.some((t) => /LIT-101/.test(t)), 'a chosen loop is issued with no internet');
  await ctx.setOffline(false);

  // ---- phone screens ----
  for (const width of [360, 390]) {
    await page.setViewportSize({ width, height: 844 });
    for (const s of ['list', 'boxes', 'sheets', 'lissue']) {
      await lstep(s);
      await sleep(150);
      const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      ok(over <= 1, `phone ${width}px: ${s} fits the screen width (overflow ${over}px)`);
      if (width === 390) await page.screenshot({ path: `${OUT}/phone-${s}.png` });
    }
  }
  ok(errors.length === 0, `no console errors (${errors.slice(0, 3).join(' | ')})`);
} catch (e) {
  failures++;
  console.log('FAIL  exception:', e.message);
  await page.screenshot({ path: `${OUT}/error.png` }).catch(() => {});
} finally {
  await ctx.close().catch(() => {});
  server?.kill();
}
console.log(failures ? `\n${failures} check(s) failed` : '\nAll Loops end-to-end checks passed');
process.exit(failures ? 1 : 0);
