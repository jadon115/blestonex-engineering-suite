// End-to-end test of the SLD in real Chrome against the built app, with made-up data only.
// npm run build && node tests/e2e/sld.mjs   (BES_URL=https://.../ tests a published copy)
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';

const ROOT = path.resolve(import.meta.dirname, '../..');
const CHROME = process.env.CHROME || '/usr/bin/google-chrome';
const OUT = process.env.BES_E2E_OUT || '/tmp/bes-e2e-sld';
const PORT = 4177;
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

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bes-sld-'));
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
const sstep = (id) => page.locator(`[data-sstep=${id}]`).click();
const setField = async (loc, v) => { await loc.waitFor(); await sleep(60); await loc.fill(String(v)); await loc.press('Tab'); await sleep(60); };
const card = (kind, tag) => page.locator(`[data-testid=${kind}-card][data-tag="${tag}"]`);
const way = (tag) => page.getByTestId('way-table').locator(`tr[data-tag="${tag}"]`);
const working = async (btn) => { await btn.click(); const t = await page.getByTestId('working').innerText(); await page.locator('.modal-actions').getByRole('button', { name: 'Close' }).click(); await page.getByTestId('working').waitFor({ state: 'detached' }); return t; };
const list = 'Load tag\tLoad name\tkW\tPF\tEff %\tStarter\tInput A\tDuty\tBreaker\tIcu\tCable size\tCable type\tLength m\tCable rating\n'
  + '-M1\tBlower 1\t45\t0.95\t91.2\tVFD\t80\tduty\tMCCB 100\t36\t4x35\tNYCWY\t85\t120\n'
  + '-M2\tBlower 2\t45\t0.95\t91.2\tVFD\t80\tstandby\tMCCB 100\t36\t4x35\tNYCWY\t90\t120\n'
  + '-M3\tSludge pump\t7,5\t0.83\t89\tDOL\t\tduty\tMPCB 13-18\t50\t4x4\tNYY\t60\t30\n'
  + '-M4\tMixer\tfour\t0.8\t85\tDOL\t\tduty\t10\t\t4x2.5\tNYY\t40\t\n'
  + 'Spare\t\t\t\t\t\t\t\t63\t36\t\t\t\t\n';

try {
  await page.goto(URL0);
  await page.locator('[data-module=sld]').click();
  await page.getByRole('button', { name: 'New project' }).click();
  const m = page.locator('.modal');
  await m.getByLabel('Project number').fill('T-950');
  await m.getByLabel('Project name').fill('Test works');
  await m.getByRole('button', { name: 'Create' }).click();
  await page.getByTestId('sld-step-supply').waitFor();
  ok(true, 'new project opens straight into the SLD when chosen from the module bar');

  // ---- 1. sources ----
  await page.getByTestId('add-transformer').click();
  const T = card('source', '-T1');
  await setField(T.getByLabel('Rating kVA'), 500);
  await setField(T.getByLabel('Impedance uk % (nameplate)'), 4);
  await setField(T.getByLabel('Breaker rating'), 800);
  await setField(T.getByLabel('Breaking capacity kA'), 36);
  await setField(T.getByLabel('Cable size'), '3x(4x240)');
  await setField(T.getByLabel('Length m'), 20);
  await setField(T.getByLabel('Rating of one cable A, from its table'), 400);
  ok(await T.getByTestId('src-in').innerText() === '721.7 A' && await T.getByTestId('src-fault').innerText() === '18.0 kA', '500 kVA, 4 %: 721.7 A and 18.0 kA');
  ok(/721\.7 A × 100 \/ 4 = 18\.0 kA/.test(await working(T.getByTestId('src-fault'))), 'clicking the fault level shows its working');
  await setField(T.getByLabel('Breaker rating'), 'abc');
  ok(await T.getByLabel('Breaker rating').inputValue() === '800', 'a rating that is not a number is refused and the old one stays');
  await page.getByTestId('add-generator').click();
  const G = card('source', '-G1');
  await setField(G.getByLabel('Rating kVA'), 50);
  await setField(G.getByLabel('Breaker rating'), 160);
  await setField(G.getByLabel('Cable size'), '4x95');
  await setField(G.getByLabel('Length m'), 15);

  // ---- 2. boards ----
  await sstep('boards');
  const MDB = card('board', '+MDB');
  ok(/2 supplies but no changeover/.test(await MDB.getByTestId('board-findings').innerText()), 'two sources without a changeover are flagged');
  await MDB.getByTestId('changeover').selectOption('auto');
  await setField(MDB.getByLabel('Changeover rating'), 800);
  await waitFor(async () => !(await MDB.getByTestId('board-findings').innerText()).trim() || !/no changeover/.test(await MDB.getByTestId('board-findings').innerText()), 5000, 'changeover accepted');
  await page.getByTestId('add-board').click();
  await setField(card('board', '+DB1').getByLabel('Board tag'), '+MDB');
  ok(await card('board', '+DB1').getByLabel('Board tag').inputValue() === '+DB1', 'a board tag that is already used is refused');
  await setField(card('board', '+DB1').getByLabel('Board tag'), '+MCC1');
  await setField(card('board', '+MCC1').getByLabel('Board name'), 'Blower MCC');
  await page.screenshot({ path: `${OUT}/boards.png`, fullPage: true });

  // ---- 3. feeder list ----
  await MDB.getByTestId('open-feeders').click();
  await page.getByTestId('way-add').click();
  await page.getByTestId('way-table').locator('tbody tr').first().getByLabel(/^Kind of/).selectOption('board');
  await page.getByLabel('Board fed by this way').selectOption({ label: '+MCC1' });
  const toMcc = way('+MCC1');
  await setField(toMcc.getByLabel(/^Breaker rating/), 250);
  await setField(toMcc.getByLabel(/^Breaking capacity/), 36);
  await setField(toMcc.getByLabel(/^Cable size/), '4x120');
  await setField(toMcc.getByLabel(/^Cable length/), 40);
  await page.getByTestId('board-pick').selectOption({ label: '+MCC1 Blower MCC' });
  await page.getByTestId('way-paste').click();
  await page.getByTestId('way-paste-text').fill(list);
  await page.locator('.modal').getByRole('button', { name: 'Next' }).click();
  await page.getByTestId('way-preview').click();
  ok(/kW "four" is not a valid number/.test(await page.getByTestId('way-import-errors').innerText()), 'a bad row is reported, not guessed');
  await page.getByTestId('way-apply').click();
  await waitFor(async () => (await page.getByTestId('way-table').locator('tbody tr').count()) === 4, 8000, 'four ways');
  ok(await way('-M3').getByLabel('Load of -M3').inputValue() === '7.5' && await way('-M3').getByLabel('Breaker rating of -M3').inputValue() === '13-18', 'pasted list keeps 7,5 kW and the 13-18 A range');
  ok(await way('-M1').getByTestId('way-ib').innerText() === '80.0 A' && await way('-M3').getByTestId('way-ib').innerText() === '14.7 A', 'load currents 80.0 A (drive input) and 14.7 A');
  ok(/7\.5 kW \/ 89\.00 %/.test(await working(way('-M3').getByTestId('way-ib'))), 'clicking a current shows its working');
  await setField(way('-M3').getByLabel('Load of -M3'), '11,5');
  await waitFor(async () => /above the breaker rating/.test(await way('-M3').innerText()), 5000, 'breaker flagged');
  ok(await way('-M3').getByLabel('Load of -M3').inputValue() === '11.5' && /above the breaker rating 18 A/.test(await way('-M3').innerText()), 'a typed decimal comma is read as 11.5 kW and the breaker is flagged at once');
  await page.keyboard.press('Control+z');
  await setField(way('-M3').getByLabel('Load of -M3'), 7.5);
  await setField(way('-M3').getByLabel('Cable length of -M3'), 200);
  ok(/voltage drop .* over the limit of 5 %/.test(await way('-M3').innerText()), 'a long run is flagged');
  await way('-M3').getByLabel('Details of -M3').click();
  await setField(page.getByTestId('accept'), 'Existing cable, client agreed');
  await waitFor(async () => /accepted/.test(await way('-M3').innerText()), 5000, 'accepted');
  await setField(page.getByTestId('way-details').getByLabel('Derating factor'), 0.5);
  ok(/above the cable rating 15\.0 A after derating/.test(await way('-M3').innerText()), 'derating is used: 30 A × 0.5 is below the 18 A breaker');
  ok(/1 to fix/.test(await way('-M3').innerText()), 'the reason given for the voltage drop does not cover the new failure');
  await setField(page.getByTestId('way-details').getByLabel('Derating factor'), 1);
  await page.getByTestId('way-add').click();
  ok(await way('-M4').count() === 1, 'Add way copies the last load and counts the tag up');
  await way('-M4').getByLabel('Delete -M4').click();

  await way('-M3').getByLabel('Details of -M3').click();
  await sleep(5000);
  await page.screenshot({ path: `${OUT}/feeders.png` });

  // ---- 4. checks ----
  await sstep('checks');
  const errs = await page.getByTestId('sld-errors').innerText();
  ok(/-G1: overloaded/.test(errs), 'the 50 kVA generator is flagged as overloaded');
  await page.screenshot({ path: `${OUT}/checks.png`, fullPage: true });
  await sstep('sissue');
  ok(await page.getByTestId('sld-issue').isDisabled(), 'issue is blocked while a check fails');
  await sstep('supply');
  await setField(G.getByLabel('Rating kVA'), 250);
  await sstep('checks');
  ok(await page.getByTestId('sld-errors').count() === 0, 'a 250 kVA generator clears it');

  // ---- 5. sheets ----
  await sstep('sheets');
  await page.getByTestId('sheet-svg').waitFor();
  const svg = () => page.getByTestId('sheet-svg').textContent();
  const over = await svg();
  ok(['-T1', '-G1', '+MDB', '+MCC1', 'automatic changeover'].every((x) => over.includes(x)), 'overall diagram shows sources, changeover and both boards');
  const opts = await page.getByTestId('sld-pick').locator('option').allInnerTexts();
  await page.getByTestId('sld-pick').selectOption({ index: opts.findIndex((o) => /\+MCC1/.test(o)) });
  const mcc = await svg();
  ok(['-M1', '-M3', 'Spare', '80.0 A', 'MPCB 13-18 A', '4x35 mm² Cu', 'From +MDB'].every((x) => mcc.includes(x)), 'board diagram shows ways, currents, protection and cables');
  await page.screenshot({ path: `${OUT}/sheet.png` });

  // ---- 6. BOQ ----
  await sstep('boq');
  const boq = await page.getByTestId('boq-table').innerText();
  ok(/MCCB 100 A, 36 kA/.test(boq) && /Variable frequency drive for 45 kW/.test(boq) && /-W3 NYY 4x4/.test(boq), 'BOQ lists breakers, drives and cables');
  ok(/board \+MCC1/.test((await pdfText(await download(() => page.getByTestId('boq-pdf').click(), 'boq.pdf')))[0]), 'BOQ PDF is for the board');

  // ---- 7. issue ----
  await sstep('sissue');
  await page.getByTestId('srev-by').fill('NO');
  await page.getByTestId('sld-preview').click();
  await page.locator('.modal').waitFor();
  await page.keyboard.press('Escape');
  const pdf0 = await pdfText(await download(() => page.getByTestId('sld-issue').click(), 'sld-A3.pdf'));
  ok(pdf0.length === opts.length && pdf0.every((t) => /First issue/.test(t) && /T-950-SLD/.test(t)), `rev 0 PDF has every sheet (${pdf0.length}) with number and revision`);
  ok(pdf0.some((t) => /Existing cable, client agreed/.test(t)), 'the accepted check is printed with its reason');
  await page.getByTestId('sld-unchanged').waitFor();
  ok(true, 'after issuing, nothing has changed');
  await sstep('sheets');
  await page.getByTestId('sld-size').selectOption('A4');
  await sstep('sissue');
  await page.getByTestId('sld-changed').waitFor();
  await page.getByTestId('srev-desc').fill('On A4');
  ok((await pdfText(await download(() => page.getByTestId('sld-issue').click(), 'sld-A4.pdf'))).every((t) => /First issue/.test(t) && /On A4/.test(t)), 'rev 1 on A4 lists both revisions');

  await page.locator('[data-module=redline]').click();
  await page.getByRole('button', { name: /Import drawings/ }).waitFor();
  await page.locator('[data-module=sld]').click();
  await page.getByTestId('sld-step-sissue').waitFor();
  ok(true, 'the module bar switches between Redline and the SLD in an open project');

  // ---- save and open the file, reload, offline ----
  const bes = await download(() => page.keyboard.press('Control+s'), 'sld.bes');
  ok(fs.statSync(bes).size > 1000, 'project file saved');
  await sleep(1200);
  await page.evaluate(() => navigator.serviceWorker?.ready);
  await sleep(1500);
  await page.reload();
  await ctx.setOffline(true);
  await page.reload();
  await page.locator('.card.proj').first().click();
  await page.locator('[data-module=sld]').click();
  await card('source', '-T1').waitFor();
  ok(await card('source', '-G1').count() === 1, 'the SLD survives a reload, offline');
  await sstep('sissue');
  await page.getByTestId('srev-desc').fill('Offline');
  ok((await pdfText(await download(() => page.getByTestId('sld-issue').click(), 'sld-offline.pdf'))).length === pdf0.length, 'issued with no internet');
  await page.locator('.brand').click();
  const [ch] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Open .bes file…' }).click()]);
  await ch.setFiles(bes);
  await page.getByRole('button', { name: 'Keep both (open as copy)' }).click();
  await page.locator('[data-module=sld]').click();
  await sstep('feeders');
  await page.getByTestId('way-table').waitFor();
  ok(await page.getByTestId('way-table').locator('tbody tr').count() >= 1, 'the saved .bes file opens with its SLD');
  await ctx.setOffline(false);

  // ---- phone screens ----
  await page.getByTestId('board-pick').selectOption({ index: 1 });
  for (const width of [360, 390]) {
    await page.setViewportSize({ width, height: 844 });
    for (const s of ['supply', 'boards', 'feeders', 'checks', 'sheets', 'boq', 'sissue']) {
      await sstep(s);
      await sleep(150);
      const w = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      ok(w <= 1, `phone ${width}px: ${s} fits the screen width (overflow ${w}px)`);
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
console.log(failures ? `\n${failures} check(s) failed` : '\nAll SLD end-to-end checks passed');
process.exit(failures ? 1 : 0);
