// End-to-end test of Panel Designer in real Chrome against the built app, with made-up data only.
// npm run build && node tests/e2e/panel.mjs   (BES_URL=https://.../ tests a published copy)
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';

const ROOT = path.resolve(import.meta.dirname, '../..');
const CHROME = process.env.CHROME || '/usr/bin/google-chrome';
const OUT = process.env.BES_E2E_OUT || '/tmp/bes-e2e-panel';
const PORT = 4175;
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

// made-up I/O list: 6 good rows (5 to one basin, 1 with no location) and 2 bad rows
const csv = [
  'Tag,Service,Signal,Range,Unit,Location,Ex',
  'QIT-101,pH,AI,0-14,pH,Basin A,no',
  'QIT-102,Redox,AI,-1500 ... 1500,mV,Basin A,no',
  'QIT-103,Oxygen,AI,0-20,mg/l,Basin A,no',
  'QIT-104,Turbidity,AI,0-4000,NTU,Basin A,no',
  'QIT-105,Sludge level,AI,0-8,m,Basin A,no',
  'BAD-1,Bad range,AI,5-1,x,Basin A,no',
  ',no tag,AI,0-1,x,,',
  'FIT-201,Flow,AI,0-250,m3/h,,no',
].join('\r\n');
fs.writeFileSync(path.join(OUT, 'io-list.csv'), csv);

const server = process.env.BES_URL ? null : spawn(path.join(ROOT, 'node_modules/.bin/vite'), ['preview', '--port', String(PORT), '--strictPort'], { cwd: ROOT, stdio: 'pipe' });
if (server) await waitFor(async () => (await fetch(`http://localhost:${PORT}/`)).ok, 20000, 'preview server');
const URL0 = process.env.BES_URL || `http://localhost:${PORT}/`;

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bes-panel-'));
const ctx = await chromium.launchPersistentContext(dir, { executablePath: CHROME, headless: true, acceptDownloads: true, viewport: { width: 1500, height: 950 }, args: ['--no-first-run'] });
const page = ctx.pages()[0] || await ctx.newPage();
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
const step = (id) => page.locator(`[data-pstep=${id}]`).click();
const cellIn = (table, tag, label) => page.getByTestId(table).locator(`tr[data-tag="${tag}"]`).getByRole(/Receiver|Cable of|Pair/.test(label) ? 'combobox' : 'textbox', { name: `${label} ${tag}` });

try {
  await page.goto(URL0);
  // Panel Designer needs a project
  await page.locator('[data-module=panel]').click();
  await page.getByRole('button', { name: 'New project' }).click();
  const m = page.locator('.modal');
  await m.getByLabel('Project number').fill('T-900');
  await m.getByLabel('Project name').fill('Test works');
  await m.getByLabel('Client').fill('Test client');
  await m.getByRole('button', { name: 'Create' }).click();
  await page.getByTestId('panel-step-panels').waitFor();
  ok(true, 'new project opens straight into Panel Designer when chosen from the module bar');

  // ---- 1. panel and receiver ----
  await page.getByTestId('add-panel').click();
  await page.getByTestId('panel-name').fill('Measurement panel');
  await page.getByTestId('panel-name').press('Tab');
  await page.getByTestId('strip-AI').fill('-X5');
  await page.getByTestId('strip-AI').press('Tab');
  await page.getByTestId('strip-start-AI').fill('4');
  await page.getByTestId('strip-start-AI').press('Tab');
  await page.getByTestId('cable-start').fill('2');
  await page.getByTestId('cable-start').press('Tab');
  await page.getByTestId('add-receiver').click();
  const rx = page.getByTestId('receivers').locator('tbody tr').first();
  await rx.getByLabel('Channels').fill('8');
  await rx.getByLabel('Channels').press('Tab');
  await rx.getByLabel('Receiver name').fill('AI card');
  await rx.getByLabel('Receiver name').press('Tab');
  ok(/Measurement panel/.test(await page.getByTestId('panel-card').innerText()), 'panel added and named');

  // ---- 2. I/O list import ----
  await step('io');
  const [ch] = await Promise.all([page.waitForEvent('filechooser'), page.getByTestId('io-import').click()]);
  await ch.setFiles(path.join(OUT, 'io-list.csv'));
  await page.getByTestId('io-preview').click();
  const pv = await page.getByTestId('io-import-preview').innerText();
  ok(/6 new/.test(pv) && /2 not imported/.test(pv), `import preview: 6 new, 2 not imported (${pv.split('\n')[0]})`);
  const errs = await page.getByTestId('io-import-errors').innerText();
  ok(/Row 7: Range low 5 is not below range high 1/.test(errs) && /Row 8: No tag/.test(errs), 'bad rows listed by row number');
  await page.getByTestId('io-apply').click();
  await waitFor(async () => (await page.getByTestId('io-table').locator('tbody tr').count()) === 6, 10000, 'six rows');
  ok(true, 'six rows imported');
  // paste two more rows from Excel (no header)
  await page.getByTestId('io-paste').click();
  await page.getByTestId('io-paste-text').fill('QIT-106\tConductivity\tAI\t0\t2000\tuS/cm\t2-wire\tno\tBasin B\nQIT-107\tTemperature\tAI\t0\t50\tdegC\t2-wire\tno\tBasin B');
  await page.locator('.modal').getByRole('button', { name: 'Next' }).click();
  await page.getByTestId('io-preview').click();
  await page.getByTestId('io-apply').click();
  await waitFor(async () => (await page.getByTestId('io-table').locator('tbody tr').count()) === 8, 10000, 'eight rows');
  ok(true, 'two rows pasted from Excel');
  // add a row: copies the last and counts the tag up
  await page.getByTestId('io-add').click();
  await waitFor(async () => (await page.getByTestId('io-table').locator('tr[data-tag="QIT-108"]').count()) === 1, 5000, 'QIT-108');
  ok(true, 'Add row counts the tag up (QIT-108)');
  await page.getByTestId('io-table').locator('tr[data-tag="QIT-108"]').getByRole('button', { name: 'Delete QIT-108' }).click();

  // ---- 3. typicals ----
  await step('typicals');
  const ty = await page.getByTestId('typical-rows').innerText();
  ok((ty.match(/Auto: RN221N/g) || []).length === 8, 'every AI row gets the RN221N typical by rule');

  // ---- 4. allocation ----
  await step('alloc');
  await page.getByTestId('allocate').click();
  await sleep(300);
  const val = async (tag, label) => cellIn('alloc-table', tag, label).inputValue();
  ok(await val('QIT-101', 'Barrier of') === '-T1' && await val('FIT-201', 'Barrier of') === '-T6', 'barriers -T1 … in I/O order');
  ok(await val('QIT-101', 'Strip of') === '-X5' && await val('QIT-101', 'First terminal of') === '4' && await val('QIT-102', 'First terminal of') === '6', 'terminals -X5:4, -X5:6 …');
  const cabRow = (tag) => page.getByTestId('cable-table').locator(`tr[data-tag="${tag}"]`).innerText();
  ok(/WH\/BN QIT-101, GN\/YE QIT-102, GY\/PK QIT-103, BU\/RD QIT-104/.test(await cabRow('-W2')), 'four Basin A loops share cable -W2 in DIN 47100 pairs');
  ok(/WH\/BN QIT-105/.test(await cabRow('-W3')), 'fifth Basin A loop gets a second cable (-W3)');
  // hand edit locks; re-allocate keeps it
  await cellIn('alloc-table', 'QIT-103', 'Barrier of').fill('-T20');
  await cellIn('alloc-table', 'QIT-103', 'Barrier of').press('Tab');
  await page.getByTestId('allocate').click();
  await sleep(300);
  ok(await val('QIT-103', 'Barrier of') === '-T20' && await val('QIT-104', 'Barrier of') === '-T3', 'locked barrier kept, others compact around it');
  ok(await page.getByRole('button', { name: 'Unlock barrier of QIT-103' }).count() === 1, 'lock shown on the hand-edited cell');
  await page.getByRole('button', { name: 'Unlock barrier of QIT-103' }).click();
  await page.getByTestId('allocate').click();
  await sleep(300);
  ok(await val('QIT-103', 'Barrier of') === '-T3', 'released lock returns to automatic');
  // cable length makes the cable permanent
  await page.getByTestId('cable-table').getByLabel('Length of -W2').fill('85');
  await page.getByTestId('cable-table').getByLabel('Length of -W2').press('Tab');
  await page.getByTestId('allocate').click();
  await sleep(300);
  ok(await page.getByTestId('cable-table').getByLabel('Length of -W2').inputValue() === '85', 'edited cable survives Allocate');
  ok(await page.getByTestId('panel-errors').count() === 0, 'no blocking problems after allocation');

  // ---- 5. sheets ----
  await step('sheets');
  await page.getByTestId('sheet-svg').waitFor();
  const opts = await page.getByTestId('sheet-pick').locator('option').allInnerTexts();
  ok(opts.filter((o) => /measurement loops/.test(o)).length === 2, `8 loops on A4 = 2 schematic sheets (${opts.length} sheets)`);
  await page.getByTestId('sheet-pick').selectOption({ index: 2 });
  const svgText = await page.getByTestId('sheet-svg').textContent();
  ok(/QIT-101/.test(svgText) && /-T1/.test(svgText) && /-W2/.test(svgText) && /\/24V/.test(svgText), 'schematic sheet shows tags, barrier, cable and rails');
  await page.screenshot({ path: `${OUT}/sheet-schematic.png` });
  await page.getByTestId('sheet-size').selectOption('A3');
  await sleep(200);
  const opts3 = await page.getByTestId('sheet-pick').locator('option').allInnerTexts();
  ok(opts3.filter((o) => /measurement loops/.test(o)).length === 2, 'A3: 6 + 2 loops = 2 schematic sheets');
  await page.getByTestId('sheet-size').selectOption('');

  // ---- 6. BOQ ----
  await step('boq');
  const boq = await page.getByTestId('boq-table').innerText();
  ok(/RN221N-8L1B/.test(boq) && /no price/.test(boq), 'BOQ lists the barriers and flags missing prices');
  const csvFile = await download(() => page.getByTestId('boq-csv').click(), 'boq.csv');
  ok(/RN221N-8L1B/.test(fs.readFileSync(csvFile, 'utf8')), 'BOQ CSV downloads');
  const boqPdf = await download(() => page.getByTestId('boq-pdf').click(), 'boq.pdf');
  ok((await pdfText(boqPdf))[0].includes('TOTAL (NGN)'), 'BOQ PDF downloads');

  // ---- 7. issue ----
  await step('pissue');
  await page.getByTestId('prev-by').fill('NO');
  const drawings = await download(() => page.getByTestId('panel-issue').click(), 'drawings.pdf');
  const pages = await pdfText(drawings);
  ok(pages.length === opts.length, `issued PDF has every sheet (${pages.length})`);
  ok(pages[2].includes('QIT-101') && pages[2].includes('-X5') && pages[2].includes('BLESTONEX'), 'issued schematic carries the loop, strip and the issuing party');
  ok(pages.every((t) => /First issue/.test(t)), 'revision 0 "First issue" in every title block');
  await page.getByTestId('issued-list').waitFor();
  ok(/First issue/.test(await page.getByTestId('issued-list').innerText()), 'issue recorded');
  ok(await page.getByTestId('issue-unchanged').count() === 1, 'issuing again warns that nothing changed');

  // ---- survives reload (autosave) ----
  await sleep(800);
  await page.reload();
  await page.locator('.card.proj').first().click();
  await page.locator('[data-module=panel]').click();
  await step('alloc');
  ok(await val('QIT-101', 'Barrier of') === '-T1', 'panel, rows and allocation survive a reload');

  // ---- phone screen (Samsung Internet / Chrome on Android size) ----
  await page.setViewportSize({ width: 390, height: 844 });
  for (const s of ['panels', 'io', 'alloc', 'sheets', 'boq', 'pissue']) {
    await step(s);
    await sleep(150);
    const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    ok(over <= 1, `phone: ${s} fits the screen width (overflow ${over}px)`);
  }
  await page.screenshot({ path: `${OUT}/phone-boq.png` });
  ok(errors.length === 0, `no console errors (${errors.slice(0, 3).join(' | ')})`);
} catch (e) {
  failures++;
  console.log('FAIL  exception:', e.message);
  await page.screenshot({ path: `${OUT}/error.png` }).catch(() => {});
} finally {
  await ctx.close().catch(() => {});
  server?.kill();
}
console.log(failures ? `\n${failures} check(s) failed` : '\nAll Panel Designer end-to-end checks passed');
process.exit(failures ? 1 : 0);
