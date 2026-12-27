// End-to-end test of the Project Advisor in real Chrome against the built app, with made-up data only.
// npm run build && node tests/e2e/advisor.mjs   (BES_URL=https://.../ tests a published copy)
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';

const ROOT = path.resolve(import.meta.dirname, '../..');
const CHROME = process.env.CHROME || '/usr/bin/google-chrome';
const OUT = process.env.BES_E2E_OUT || '/tmp/bes-e2e-advisor';
const PORT = 4179;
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

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bes-advisor-'));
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
const step = (id) => page.locator(`[data-astep=${id}]`).click();
const setField = async (loc, v) => { await loc.waitFor(); await sleep(60); await loc.fill(String(v)); await loc.press('Tab'); await sleep(60); };
const eq = (tag) => page.getByTestId('eq-table').locator(`tr[data-tag="${tag}"]`);
const rec = (text) => page.getByTestId('rec-table').locator('tr[data-key]').filter({ hasText: text });
const key = (k) => page.locator(`tr[data-key="${k}"]`);
const answer = (q, v) => page.getByTestId(`q-${q}`).locator('select').selectOption(v);
/** Direct reads and writes in the browser's database, for made-up priced parts and an older project. */
const db = (fn, arg) => page.evaluate(async ([src, a]) => {
  const d = await new Promise((r, j) => { const q = indexedDB.open('bes'); q.onsuccess = () => r(q.result); q.onerror = () => j(q.error); });
  const p = (q) => new Promise((r, j) => { q.onsuccess = () => r(q.result); q.onerror = () => j(q.error); });
  try { return await (0, eval)(`(${src})`)(d, p, a); } finally { d.close(); }
}, [fn.toString(), arg]);
const PARTS = [
  ['x1', 'Testdrive', 'TD-15', 'Test drive 15 kW', 'vfd', { kW: 15 }, 800000, ''],
  ['x2', 'Testdrive', 'TD-15-OLD', 'Test drive 15 kW, old series', 'vfd', { kW: 15 }, 100000, 'Discontinued by the maker'],
  ['x3', 'Otherdrive', 'OD-11', 'Other drive 11 kW', 'vfd', { kW: 11 }, 90000, ''],
  ['x4', 'Testlevel', 'TL-1', 'Radar level transmitter', 'instrument', { measure: 'level', output: '4-20 mA' }, 250000, ''],
];

try {
  await page.goto(URL0);
  await page.getByRole('button', { name: 'New project' }).waitFor();
  await sleep(800);
  // a library made before this version: no advisor records, plus some made-up parts with prices
  await db(async (d, p, parts) => {
    const t = d.transaction('lib', 'readwrite'), s = t.objectStore('lib');
    for (const k of await p(s.getAllKeys())) if (String(k).startsWith('advisor:')) s.delete(k);
    for (const [id, manufacturer, partNumber, description, category, tech, cost, notes] of parts) s.put({ id, manufacturer, partNumber, description, category, tech, notes, unit: 'each', tags: [], accessories: [], datasheets: [], supply: { supplier: '', leadTimeWeeks: null, moq: null, preferred: true }, price: { currency: 'NGN', cost, date: '2026-12-01', source: 'test', landedFactor: 1, markupPct: 0, fxOverride: null }, priceHistory: [] }, `items:${id}`);
    await new Promise((r) => { t.oncomplete = r; });
  }, PARTS);
  await page.reload();
  await page.locator('[data-module=advisor]').click();
  await page.getByRole('button', { name: 'New project' }).click();
  const m = page.locator('.modal');
  await m.getByLabel('Project number').fill('T-960');
  await m.getByLabel('Project name').fill('Test works');
  await m.getByRole('button', { name: 'Create' }).click();
  await page.getByTestId('brief-text').waitFor();
  await page.getByTestId('skip-brief').click();
  await page.getByTestId('advisor-step-questions').waitFor();
  ok(true, 'new project opens straight into the Advisor; an older library gets the starter rules');

  // ---- 1. questions ----
  await answer('platform', { label: 'Rockwell CompactLogix 5380' });
  await answer('voltage', '400');
  await answer('unstable', 'no');
  await answer('hmi', '?');
  ok(/Operator display: Yes assumed \(not sure\)/.test(await page.getByTestId('assumed-hmi').innerText()), '"Not sure" shows the assumption');
  ok(/Confirm this before ordering/.test(await page.getByTestId('assumed-hazardous').innerText()), 'the unanswered hazardous area question asks to be confirmed');
  await page.screenshot({ path: `${OUT}/questions.png`, fullPage: true });

  // ---- 2. equipment ----
  await step('equipment');
  const add = async (label, n) => { await page.getByTestId('eq-pick').selectOption({ label }); await page.getByTestId('eq-qty').fill(String(n)); await page.getByTestId('eq-add').click(); await sleep(100); };
  await add('Blower, variable speed', 2); await add('Pump, fixed speed', 2); await add('Dissolved oxygen analyser', 1); await add('Level transmitter', 1);
  ok(await eq('+CP1').count() === 1 && await eq('-M4').count() === 1 && await eq('AIT-101').count() === 1, 'items get tags; the control panel is there from the start');
  ok(/Enter the motor kW/.test(await page.getByTestId('advisor-errors').innerText()), 'a motor without kW is reported');
  for (const [t, kw] of [['-M1', 15], ['-M2', 15], ['-M3', '2,2'], ['-M4', 2.2]]) await setField(eq(t).getByLabel('Motor kW'), kw);
  await eq('-M2').getByLabel('Duty').selectOption('standby');
  ok(await eq('-M3').getByLabel('Motor kW').inputValue() === '2.2', 'decimal comma 2,2 is read as 2.2');
  const totals = (await page.getByTestId('signal-totals').innerText()).replace(/\s+/g, ' ');
  ok(/14 DI 17 with 20% spare.*4 DO 5 with 20% spare.*4 AI 5 with 20% spare.*2 AO 3 with 20% spare/.test(totals), `signals 14/4/4/2, with spare 17/5/5/3 (${totals})`);
  await eq('LIT-101').getByLabel('Remove LIT-101').click();
  await eq('LIT-101').waitFor({ state: 'detached' });
  await page.locator('h2').first().click();
  await page.keyboard.press('Control+z');
  await eq('LIT-101').waitFor();
  ok(true, 'Ctrl+Z brings a removed item back');
  await eq('-M4').getByRole('button', { name: 'Copy' }).click();
  await eq('-M5').getByTestId('eq-signals').click();
  ok(/M5-RUN/.test(await page.getByTestId('signal-rows').innerText()), 'a copied item has its own signals');
  await eq('-M5').getByLabel('Remove -M5').click();
  await page.screenshot({ path: `${OUT}/equipment.png` });

  // ---- 3. recommendations ----
  await step('recommend');
  const DI = 'ctl|pf_clx5380|DI';
  ok(/2/.test(await key(DI).locator('td').nth(1).innerText()) && /5069-IB16/.test(await key(DI).innerText()) && /1 module would be enough at 14% spare/.test(await key(DI).innerText()), 'digital inputs: 2 x 5069-IB16, one would do at 14% spare');
  ok(/TD-15\b/.test(await rec('Drive').first().innerText()) && !/OLD/.test(await rec('Drive').first().innerText()), 'drive: the 15 kW one in production, not the cheaper discontinued one');
  ok(/no part yet/.test(await rec('Contactor').innerText()) && /AC-3 rating 2\.2 kW/.test(await rec('Contactor').innerText()), 'no contactor in the Library: the specification is shown');
  ok(/Incomplete total/.test(await page.getByTestId('rec-total').innerText()), 'the total is marked incomplete');
  await key(DI).getByTestId('why').click();
  const why = await page.getByTestId('why-panel').innerText();
  ok(/2\.8/.test(why) && /17/.test(why) && /Rockwell CompactLogix 5380/.test(why), '"Why" shows the working and the rule');
  await page.screenshot({ path: `${OUT}/recommendations.png`, fullPage: true });
  await page.getByTestId('lock').click();
  await step('questions');
  await setField(page.getByTestId('q-spare').locator('input'), 150);
  await step('recommend');
  ok(/locked/.test(await key(DI).innerText()) && /^2/.test(await key(DI).locator('td').nth(1).innerText()) && /^2/.test(await key('ctl|pf_clx5380|AI').locator('td').nth(1).innerText()), 'changing the spare moves the other lines, not the locked one');
  await step('questions');
  await setField(page.getByTestId('q-spare').locator('input'), 20);
  await step('recommend');
  await key(DI).getByTestId('why').click();
  await page.getByTestId('unlock').click();
  await key(DI).getByTestId('why').click();
  await rec('Drive').first().getByTestId('why').click();
  await page.getByTestId('choose-part').selectOption('x3');
  await waitFor(async () => /OD-11 does not meet the specification/.test(await page.getByTestId('advisor-errors').innerText()), 5000, 'too small');
  ok(true, 'choosing an 11 kW drive for a 15 kW motor is an error');
  await page.getByTestId('use-suggestion').click();
  await rec('Drive').first().getByTestId('why').click();
  await rec('Operator display').getByTestId('why').click();
  await page.getByTestId('skip-reason').fill('Client supplies it');
  await page.getByTestId('skip').click();
  ok(/not needed: Client supplies it/.test(await rec('Operator display').innerText()), 'a line can be left out with a reason');

  // ---- 4. BOQ and issue ----
  await step('estimate');
  ok(/1,850,000/.test(await page.getByTestId('boq-total').innerText()) && /not copied/.test(await page.getByTestId('boq-table').innerText()), 'Library prices count before they are copied, and are marked');
  await page.getByTestId('boq-copy').click();
  await waitFor(async () => !/not copied/.test(await page.getByTestId('boq-table').innerText()), 5000, 'copied');
  await waitFor(async () => /1,850,000/.test(await page.getByTestId('boq-total').innerText()), 5000, 'total');
  ok(true, 'total is 2 x 800,000 + 250,000 = 1,850,000');
  ok(await page.getByTestId('incomplete').count() === 1, 'and still marked incomplete');
  await page.getByTestId('boq-add-manual').click();
  const man = page.locator('.card', { hasText: 'Manual lines' }).locator('tbody tr').first();
  await setField(man.getByLabel('Description'), 'Labour'); await setField(man.getByLabel('Price'), '150,000'); await setField(man.getByLabel('Reason'), 'Own estimate');
  await waitFor(async () => /2,000,000/.test(await page.getByTestId('boq-total').innerText()), 5000, 'total with labour');
  ok(true, 'a manual line is added: 2,000,000');
  await page.screenshot({ path: `${OUT}/estimate.png`, fullPage: true });
  await page.getByTestId('arev-by').fill('NO');
  const pdf = await pdfText(await download(() => page.getByTestId('adv-issue').click(), 'estimate.pdf'));
  const allText = pdf.join(' ');
  ok(pdf.every((t) => /T-960-EST/.test(t) && /First estimate/.test(t)), `PDF: ${pdf.length} sheets with number and revision`);
  ok(/INCOMPLETE TOTAL/.test(allText) && /2,000,000/.test(allText) && /5069-IB16/.test(allText) && /Client supplies it/.test(allText) && /Assumed by BES/.test(allText), 'PDF shows the total, parts, what was left out and the assumptions');
  await waitFor(async () => /Nothing changed since revision 0/.test(await page.getByTestId('adv-changed').innerText()), 5000, 'unchanged');
  ok(true, 'after issuing, nothing has changed');

  // ---- 5. send ----
  await step('send');
  ok(await page.getByTestId('send').innerText() === 'Send 28 row(s)', '4 motors and 24 signals ready to send');
  await page.getByTestId('send').click();
  await waitFor(async () => await page.getByTestId('send').innerText() === 'Send 0 row(s)', 5000, 'sent');
  ok(await page.getByTestId('send').isDisabled(), 'sending again adds nothing');
  await page.screenshot({ path: `${OUT}/send.png` });
  await page.getByRole('button', { name: 'Open the feeder list' }).click();
  await page.getByTestId('way-table').waitFor();
  const way = page.getByTestId('way-table').locator('tr[data-tag="-M1"]');
  ok(await way.getByLabel('Load of -M1').inputValue() === '15' && await page.getByTestId('way-table').locator('tr[data-tag]').count() === 4, 'the SLD has the four motors');
  await setField(way.getByLabel('Load of -M1'), 18.5);
  await page.locator('[data-module=advisor]').click();
  await page.getByTestId('advisor-step-send').waitFor();
  ok(/18\.5 kW there, 15 kW here/.test(await page.getByTestId('send-ways').innerText()), 'a change made in the SLD is shown, not overwritten');
  await page.getByRole('button', { name: 'Open the I/O list' }).click();
  await waitFor(async () => (await page.locator('.io-table tbody tr').count()) >= 24, 8000, 'I/O rows');
  ok(true, 'Panel Designer has the 24 signals');
  await page.locator('[data-module=advisor]').click();
  await step('estimate');
  ok(/Panel \+CP1/.test(await page.getByTestId('compare').innerText()) && /do not add them together/.test(await page.getByTestId('compare').innerText()), 'detailed BOQs are listed beside the estimate');

  // ---- rules in the Library ----
  await page.locator('[data-module=library]').click();
  await page.getByRole('tab', { name: 'Advisor' }).click();
  await page.locator('[data-id=ru_dol]').click();
  ok(/The rule applies/.test(await page.getByTestId('try-result').innerText()), '"Try it" runs the rule');
  await setField(page.getByLabel('Try kW'), 9);
  ok(/does not apply/.test(await page.getByTestId('try-result').innerText()), 'a 9 kW motor is outside the DOL rule');
  await setField(page.getByTestId('rule-when').getByLabel('Value').last(), 11);
  ok(/The rule applies/.test(await page.getByTestId('try-result').innerText()), 'after changing the limit to 11 kW it applies');
  await page.getByTestId('adv-reviewed').check();
  ok(/reviewed/.test(await page.locator('[data-id=ru_dol]').innerText()), 'a rule can be marked reviewed');
  await page.screenshot({ path: `${OUT}/rules.png`, fullPage: true });
  await page.locator('[data-kind=platform]').click(); await page.locator('[data-id=pf_clx5380]').click();
  ok(await page.getByTestId('pf-cpus').getByLabel('Most I/O modules').inputValue() === '8', 'platform page shows the module limit');
  await page.locator('[data-kind=type]').click(); await page.locator('[data-id=eq_blower_vfd]').click();
  ok(await page.getByTestId('signal-rows').locator('tbody tr').count() === 6, 'equipment type shows its signals');
  await page.locator('[data-module=advisor]').click();
  await step('questions');
  ok(/1 rule change/.test(await page.getByTestId('rules-used').innerText()), 'the project says the Library rules changed, and keeps its own');
  await page.getByTestId('rules-update').click();
  await page.locator('.modal').getByRole('button', { name: 'Use them' }).click();
  await waitFor(async () => await page.getByTestId('rules-update').count() === 0, 5000, 'rules updated');
  ok(true, 'and takes them over when asked');

  // ---- file, reload, offline ----
  const bes = await download(() => page.keyboard.press('Control+s'), 'advisor.bes');
  await sleep(1200);
  await page.evaluate(() => navigator.serviceWorker?.ready);
  await sleep(1500);
  await page.reload();
  await ctx.setOffline(true);
  await page.reload();
  await page.locator('.card.proj').first().click();
  await page.locator('[data-module=advisor]').click();
  await step('estimate');
  ok(/2,000,000/.test(await page.getByTestId('boq-total').innerText()), 'the estimate survives a reload, offline');
  await page.getByTestId('arev-desc').fill('Offline');
  ok((await pdfText(await download(() => page.getByTestId('adv-issue').click(), 'offline.pdf'))).length === pdf.length, 'issued with no internet');
  await page.locator('.brand').click();
  const [ch] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Open .bes file…' }).click()]);
  await ch.setFiles(bes);
  await page.getByRole('button', { name: 'Keep both (open as copy)' }).click();
  await page.locator('[data-module=advisor]').click();
  await step('equipment');
  ok(await page.getByTestId('eq-table').locator('tr[data-tag]').count() === 7, 'the saved .bes file opens with its equipment');
  await ctx.setOffline(false);

  // ---- a project from before this version ----
  await sleep(800);
  const oldId = await db(async (d, p) => {
    const t = d.transaction('projects', 'readwrite'), s = t.objectStore('projects'), q = (await p(s.getAll()))[0];
    delete q.advisor; q.schemaVersion = 5; q.id = 'prj_old'; q.meta.number = 'OLD-1'; q.updatedAt = '2099-01-01T00:00:00.000Z';
    s.put(q, 'prj_old'); await new Promise((r) => { t.oncomplete = r; });
    return JSON.stringify([q.feeders, q.ioPoints]);
  });
  await page.reload();
  await page.locator('.card.proj', { hasText: 'OLD-1' }).click();
  await page.locator('[data-module=advisor]').click();
  await page.getByTestId('brief-text').waitFor();
  await sleep(600);
  const kept = await db(async (d, p) => { const q = await p(d.transaction('projects').objectStore('projects').get('prj_old')); return JSON.stringify([q.feeders, q.ioPoints]); });
  ok(kept === oldId, 'an older project opens and nothing in it changed');

  // ---- the job in plain words ----
  const box = page.getByTestId('brief-text'), found = page.getByTestId('brief-items').locator('tbody tr');
  await page.locator('.brand').click();
  await page.getByRole('button', { name: 'New project' }).click();
  await m.getByLabel('Project number').fill('T-961');
  await m.getByLabel('Project name').fill('Brief test');
  await m.getByRole('button', { name: 'Create' }).click();
  await page.locator('[data-module=advisor]').click();
  await ctx.setOffline(true);
  await page.getByTestId('brief-example').click();
  ok(await found.count() === 3 && await found.nth(0).getByLabel('Quantity').inputValue() === '2' && await found.nth(0).getByLabel('Of which standby').inputValue() === '1' && await found.nth(0).getByLabel('Motor kW').inputValue() === '15' && await found.nth(0).getByLabel('Type').inputValue() === 'eq_blower_vfd', 'the example is read as 2 blowers with VFD, 15 kW, one standby, offline');
  ok(/Where the panel stands|outdoor/i.test(await page.getByTestId('brief-answers').innerText()), 'the outdoor panel is found as an answer');
  await page.screenshot({ path: `${OUT}/brief-example.png`, fullPage: true });
  const TEXT = '2 blowers 15 kW with VFD, one duty one standby.\n3 boosters 5,5 kW star-delta, 1 pressure transmitter, 1 crane. Outdoor panel, 25% spare';
  await box.fill(TEXT);
  const unused = async () => page.getByTestId('brief-notes').innerText();
  ok(/boosters/.test(await unused()) && /crane/.test(await unused()), 'words it does not know are listed');
  ok(await page.getByTestId('brief-read').locator('p mark.w-unused', { hasText: 'boosters' }).count() === 1, 'and marked in the text');
  ok(await page.evaluate(() => !document.querySelector('.brief-read p').innerText.includes('undefined')) && (await page.getByTestId('brief-read').locator('p').innerText()).trim() === TEXT, 'the marked text is the typed text, nothing missing');
  await page.getByRole('button', { name: 'add it to your own words' }).click();
  await page.getByTestId('words-help').waitFor();
  await page.getByTestId('adv-new').click();
  await setField(page.getByTestId('adv-editor').getByLabel('Word or phrase, singular'), 'booster');
  await page.getByTestId('adv-editor').getByLabel('Means').selectOption('type:eq_pump');
  await page.getByTestId('adv-list').getByText('Pump, fixed speed').waitFor();
  await page.screenshot({ path: `${OUT}/own-words.png`, fullPage: true });
  await page.locator('.brand').click();
  await page.locator('.card.proj', { hasText: 'T-961' }).first().click();
  await page.locator('[data-module=advisor]').click();
  ok(await box.inputValue() === TEXT, 'the text is kept, also when the project is closed straight after a change');
  ok(await found.count() === 4 && await found.nth(1).getByLabel('Quantity').inputValue() === '3' && await found.nth(1).getByLabel('Motor kW').inputValue() === '5.5', 'after adding "booster" to the own words, 3 pumps of 5.5 kW are found');
  ok(/wrote star-delta, but your rules give DOL at 5.5 kW/.test(await found.nth(1).innerText()), 'a starter that differs from the rules is pointed out');
  ok(!/boosters/.test(await unused()) && /crane/.test(await unused()), 'only the crane is left as not used');
  await setField(found.nth(1).getByLabel('Quantity'), 2);
  await found.nth(2).locator('input[type=checkbox]').uncheck();
  await page.screenshot({ path: `${OUT}/brief.png`, fullPage: true });
  await page.getByTestId('brief-add').click();
  await page.getByTestId('eq-table').waitFor();
  const tags = async () => page.getByTestId('eq-table').locator('tr[data-tag]').evaluateAll((l) => l.map((x) => x.dataset.tag).sort().join());
  ok(await tags() === '+CP1,-M1,-M2,-M3,-M4', `only what was ticked is added, with the corrected quantity (${await tags()})`);
  await step('questions');
  ok(await page.getByTestId('q-location').locator('select').inputValue() === 'outdoor', 'the answer is filled in under Questions');
  await step('brief');
  await page.getByRole('button', { name: 'Add again…' }).click();
  await page.locator('.modal').getByRole('button', { name: 'Cancel' }).click();
  await step('equipment');
  ok(await tags() === '+CP1,-M1,-M2,-M3,-M4', 'the same text is not added twice without asking');
  await page.keyboard.press('Control+z');
  await sleep(200);
  ok(await tags() === '+CP1', 'one Ctrl+Z takes the whole addition back');
  await ctx.setOffline(false);

  // ---- phone screens ----
  await page.locator('.brand').click();
  await page.locator('.card.proj', { hasText: 'T-960' }).first().click();
  await page.locator('[data-module=advisor]').click();
  for (const width of [360, 390]) {
    await page.setViewportSize({ width, height: 844 });
    for (const s of ['brief', 'questions', 'equipment', 'recommend', 'estimate', 'send']) {
      await step(s); await sleep(150);
      if (s === 'brief') { await box.fill('2 blowers 15 kW with VFD, one duty one standby, DO control, outdoor panel, 1 crane'); await sleep(100); }
      if (s === 'recommend') await page.getByTestId('why').first().click();
      const w = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      ok(w <= 1, `phone ${width}px: ${s} fits the screen width (overflow ${w}px)`);
      if (width === 390) await page.screenshot({ path: `${OUT}/phone-${s}.png`, fullPage: true });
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
console.log(failures ? `\n${failures} check(s) failed` : '\nAll Advisor end-to-end checks passed');
process.exit(failures ? 1 : 0);
