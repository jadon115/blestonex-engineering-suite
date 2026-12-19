// End-to-end test of the Library in real Chrome against the built app. Uses only made-up data
// (no client drawings), so it runs anywhere: npm run build && node tests/e2e/library.mjs
// BES_URL=https://.../ tests a published copy instead of a local preview server.
import { chromium } from 'playwright-core';
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const ROOT = path.resolve(import.meta.dirname, '../..');
const CHROME = process.env.CHROME || '/usr/bin/google-chrome';
const OUT = process.env.BES_E2E_OUT || '/tmp/bes-e2e-lib';
const PORT = 4174;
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

// Same formula as the app, written out again here (Sell = roundup(Cost x Rate x 1.35 x 1.25, 1000)).
const sellOf = (cost, rate) => { const landed = Math.round(cost * rate * 1.35 * 100) / 100; return Math.ceil(Math.round(landed * 1.25 * 1e6) / 1e6 / 1000) * 1000; };
const naira = (n) => `₦${n.toLocaleString('en-NG')}`;

// ---- test files (made-up parts) ----
function priceCSV(n, { bump = 0, errors = true } = {}) {
  const rows = [['Part number', 'Manufacturer', 'Description', 'Price', 'Currency', 'Date']];
  for (let i = 1; i <= n; i++) {
    const cost = i * 1.5 * (bump && i % 10 === 5 && i <= 2000 ? 1 + bump : 1);
    rows.push([`PN-${i}`, 'Acme', `Test part ${i} ${['relay', 'contactor', 'terminal', 'breaker', 'cable'][i % 5]}`, cost.toFixed(2), i % 10 === 0 ? 'EUR' : 'USD', '2026-12-01']);
  }
  if (errors) { rows[11][3] = 'call us'; rows[21][0] = ''; rows[31][4] = 'DOLLARS'; rows[41][0] = 'PN-1'; rows[51][3] = '-4'; }
  return rows.map((r) => r.map((c) => (/[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(',')).join('\r\n');
}
fs.writeFileSync(path.join(OUT, 'acme-prices.csv'), priceCSV(2000));
fs.writeFileSync(path.join(OUT, 'acme-prices-v2.csv'), priceCSV(2000, { bump: 0.1 }));
fs.writeFileSync(path.join(OUT, 'acme-big.csv'), priceCSV(20000, { errors: false }));
fs.writeFileSync(path.join(OUT, 'limit-switch.svg'), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 40"><g transform="translate(10 0)"><line x1="0" y1="0" x2="0" y2="12"/><path d="M0 12 L 6 26"/><line x1="0" y1="28" x2="0" y2="40"/><path d="M 6 26 L 9 22 L 12 26"/><circle cx="0" cy="28" r="0.8" fill="#000" stroke="none"/></g></svg>');

// ---- server ----
const server = process.env.BES_URL ? null : spawn(path.join(ROOT, 'node_modules/.bin/vite'), ['preview', '--port', String(PORT), '--strictPort'], { cwd: ROOT, stdio: 'pipe' });
if (server) await waitFor(async () => (await fetch(`http://localhost:${PORT}/`)).ok, 20000, 'preview server');
const URL0 = process.env.BES_URL || `http://localhost:${PORT}/`;

const contexts = [];
async function openProfile(name) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `bes-${name}-`));
  const ctx = await chromium.launchPersistentContext(dir, { executablePath: CHROME, headless: true, acceptDownloads: true, viewport: { width: 1600, height: 1000 }, args: ['--no-first-run'] });
  contexts.push(ctx);
  const page = ctx.pages()[0] || await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.addInitScript(() => { delete window.showSaveFilePicker; });
  await page.goto(URL0);
  return { ctx, page, errors };
}
async function download(page, click, name) {
  const [d] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), click()]);
  const to = path.join(OUT, name || d.suggestedFilename());
  await d.saveAs(to);
  return to;
}
async function chooseFile(page, click, file) {
  const [ch] = await Promise.all([page.waitForEvent('filechooser'), click()]);
  await ch.setFiles(file);
}
const countText = (page) => page.getByTestId('cat-count').innerText();
async function search(page, q) { await page.getByLabel('Search catalogue').fill(q); await sleep(300); }
async function rowText(page, pn) { await search(page, pn); return page.locator(`.vrow[data-pn="${pn}"]`).innerText(); }
async function setRate(page, cur, rate, isNew) {
  await page.getByRole('tab', { name: 'Rates & markups' }).click();
  if (isNew) {
    await page.getByRole('button', { name: 'Add a currency rate…' }).click();
    await page.locator('.modal input').first().fill(cur);
  } else {
    await page.getByTestId('rates-table').locator('tr', { hasText: cur }).getByRole('button', { name: 'Update rate…' }).click();
  }
  await page.locator('.modal').getByLabel('Rate').fill(String(rate));
  await page.locator('.modal').getByLabel('Rate').press('Tab');
  await page.locator('.modal input').last().fill('test rate');
  const preview = await page.getByTestId('rate-preview').innerText().catch(() => '');
  await page.getByTestId('apply-rate').click();
  await page.locator('.modal').waitFor({ state: 'detached' });
  return preview;
}

const A = await openProfile('A');
let page = A.page;
try {
  // ---- first start: seed templates, no prices ----
  await page.locator('[data-module=library]').click();
  await waitFor(async () => /48 of 48/.test(await countText(page)), 20000, 'seed list');
  ok(true, 'Library opens with the 48 verified PLC template parts');
  ok(/unpriced/.test(await rowText(page, '6ES7214-1AG40-0XB0')), 'seed parts carry no price');

  // ---- rates ----
  const p0 = await setRate(page, 'USD', 1550.5, true);
  await setRate(page, 'EUR', 1690.25, true);
  ok(/0 part\(s\)/.test(p0), `rate preview before any priced parts: ${p0}`);

  // ---- price list import: 2,000 rows, 5 bad rows ----
  await page.getByRole('tab', { name: 'Catalogue' }).click();
  await page.getByRole('button', { name: 'Import price list…' }).click();
  await chooseFile(page, () => page.getByRole('button', { name: 'Choose file…' }).click(), path.join(OUT, 'acme-prices.csv'));
  await page.getByTestId('fixed-supplier').fill('Acme');
  await page.getByRole('button', { name: 'Preview' }).click();
  let counts = await page.getByTestId('import-counts').innerText();
  const errRows = await page.getByTestId('import-error').allInnerTexts();
  ok(/^1995 new, 0 changed, 0 unchanged, 5 with errors/.test(counts), `CSV import preview: ${counts}`);
  ok(errRows.map((t) => /^Row (\d+)/.exec(t)[1]).join(',') === '12,22,32,42,52', `bad rows listed by row number: ${errRows.join(' | ')}`);
  await page.getByTestId('apply-import').click();
  await waitFor(async () => /2043 of 2043/.test(await countText(page)), 10000, 'import applied');
  ok(true, 'import applied: 1,995 new parts');
  const pn10 = await rowText(page, 'PN-10'), pn7 = await rowText(page, 'PN-7');
  ok(pn10.includes(naira(sellOf(15, 1690.25))), `EUR part priced: ${pn10.replace(/\s+/g, ' ')}`);
  ok(pn7.includes(naira(sellOf(10.5, 1550.5))), `USD part priced: ${pn7.replace(/\s+/g, ' ')}`);

  // second import with 200 changed prices; the column matching is remembered for Acme
  await search(page, '');
  await page.getByRole('button', { name: 'Import price list…' }).click();
  await chooseFile(page, () => page.getByRole('button', { name: 'Choose file…' }).click(), path.join(OUT, 'acme-prices-v2.csv'));
  await page.getByRole('button', { name: 'Preview' }).click();
  counts = await page.getByTestId('import-counts').innerText();
  ok(/^0 new, 200 changed, 1795 unchanged, 5 with errors/.test(counts), `re-import preview: ${counts}`);
  await page.getByTestId('apply-import').click();
  await sleep(500);
  const pn5 = await rowText(page, 'PN-5');
  ok(pn5.includes((7.5 * 1.1).toFixed(2)), `changed cost applied: ${pn5.replace(/\s+/g, ' ')}`);

  // ---- EUR rate change re-prices only EUR parts; one undo restores ----
  const eurPreview = await setRate(page, 'EUR', 1800, false);
  ok(/200 part\(s\) in EUR/.test(eurPreview), `EUR rate preview: ${eurPreview.replace(/\s+/g, ' ')}`);
  await page.getByRole('tab', { name: 'Catalogue' }).click();
  const pn10b = await rowText(page, 'PN-10'), pn7b = await rowText(page, 'PN-7');
  ok(pn10b.includes(naira(sellOf(15, 1800))) && pn7b === pn7, 'after EUR change: EUR part re-priced, USD part unchanged');
  await page.locator('.vtable').click();
  await page.getByTestId('lib-undo').click();
  await sleep(300);
  ok((await rowText(page, 'PN-10')) === pn10, 'one Undo restores the EUR rate and prices');

  // ---- custom SVG symbol with two connection points ----
  await page.getByRole('tab', { name: 'Symbols' }).click();
  ok(await page.locator('[data-testid=symgrid] .symcard').count() >= 60, 'IEC symbol gallery shows the built-in set');
  await page.getByRole('button', { name: 'Add your own (SVG)…' }).click();
  await chooseFile(page, () => page.getByRole('button', { name: 'Choose SVG…' }).click(), path.join(OUT, 'limit-switch.svg'));
  const clickSym = async (x, y) => {
    const p = await page.evaluate(([x, y]) => { const svg = document.querySelector('.modal svg.symicon'); const pt = svg.createSVGPoint(); pt.x = x; pt.y = y; const s = pt.matrixTransform(svg.getScreenCTM()); return { x: s.x, y: s.y }; }, [x, y]);
    await page.mouse.click(p.x, p.y);
    await page.locator('.modal').nth(1).locator('input').press('Enter');
    await page.locator('.modal').nth(1).waitFor({ state: 'detached' });
  };
  await page.locator('.modal svg.symicon path').first().waitFor({ state: 'attached' });
  const ends = await page.evaluate(() => { const ds = [...document.querySelectorAll('.modal svg.symicon path')].map((p) => p.getAttribute('d')); return ds; });
  // the SVG is 40 units high, scaled to 20 and centred: the top line starts at (x,-10), the bottom line ends at (x,10)
  const top = /^M (\S+) (\S+)/.exec(ends[0]), bot = / L (\S+) (\S+)$/.exec(ends[2]);
  await clickSym(Number(top[1]) + 0.3, Number(top[2]) + 0.3); await clickSym(Number(bot[1]) - 0.3, Number(bot[2]) - 0.4);
  const conns = (await page.locator('.modal table').innerText()).replace(/\s+/g, ' ');
  ok(conns.includes(`1 (${top[1]}, ${top[2]})`) && conns.includes(`2 (${bot[1]}, ${bot[2]})`), `connection points snapped exactly to line ends: ${conns}`);
  await page.getByRole('button', { name: 'Save symbol' }).click();
  await page.locator('.symcard', { hasText: 'limit-switch' }).waitFor();
  ok(true, 'custom symbol saved to the library');

  // ---- search speed: 20,000 parts on a CPU slowed 4x (modest laptop) ----
  await page.getByRole('tab', { name: 'Catalogue' }).click();
  await page.getByRole('button', { name: 'Import price list…' }).click();
  await chooseFile(page, () => page.getByRole('button', { name: 'Choose file…' }).click(), path.join(OUT, 'acme-big.csv'));
  await page.getByRole('button', { name: 'Preview' }).click();
  counts = await page.getByTestId('import-counts').innerText({ timeout: 60000 });
  await page.getByTestId('apply-import').click();
  await waitFor(async () => /20048 of 20048/.test(await countText(page)), 60000, '20k parts');
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  const times = [];
  for (const q of ['relay 1999', 'PN-1234', 'breaker', 'nothing-matches-this']) {
    times.push(await page.evaluate(async (q) => {
      const input = document.querySelector('input[aria-label="Search catalogue"]');
      const count = document.querySelector('[data-testid=cat-count]');
      const before = count.textContent;
      const t0 = performance.now();
      input.value = q; input.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise((r) => { const mo = new MutationObserver(() => { if (count.textContent !== before) { mo.disconnect(); r(); } }); mo.observe(count, { childList: true, characterData: true, subtree: true }); });
      await new Promise((r) => requestAnimationFrame(() => r()));
      return performance.now() - t0;
    }, q));
  }
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  ok(Math.max(...times) < 200, `search of 20,048 parts with CPU slowed 4x: ${times.map((t) => `${Math.round(t)} ms`).join(', ')} (each under 200 ms)`);
  const pn5AtBackup = await rowText(page, 'PN-5'); // the 20,000-row list set PN-5 back to its first price
  await search(page, '');

  // ---- library backup ----
  await page.getByRole('tab', { name: /Backup/ }).click();
  const beslib = await download(page, () => page.getByTestId('save-backup').click(), 'backup.beslib');
  ok(fs.statSync(beslib).size > 10000, `.beslib saved (${Math.round(fs.statSync(beslib).size / 1024)} kB)`);
  ok(!/No backup/.test(await page.getByTestId('backup-status').innerText()), 'last backup time recorded');

  // ---- project: parts list, custom symbol stamp, issue ----
  await page.locator('[data-module=redline]').click();
  await page.getByText('New project').first().click();
  const inputs = page.locator('.modal input');
  await inputs.nth(0).fill('LIB-E2E-001'); await inputs.nth(1).fill('Library test');
  await page.getByRole('button', { name: 'Create' }).click();
  await page.getByRole('button', { name: 'Add blank A4 sheet' }).click();
  await page.locator('.sheet-table tbody tr').first().getByRole('button', { name: 'Mark up' }).click();
  await page.locator('.canvas-wrap').waitFor();
  await sleep(1500);
  const box = await page.locator('.sheet-layer').boundingBox();
  const at = (fx, fy) => ({ x: box.x + box.width * fx, y: box.y + box.height * fy });
  const key = async (k) => { await page.locator('.canvas-wrap').focus(); await page.keyboard.press(k); };
  await key('c');
  let a = at(0.3, 0.3), c = at(0.6, 0.6);
  await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(c.x, c.y, { steps: 5 }); await page.mouse.up();
  await key('s');
  await page.getByLabel('Search symbols').fill('limit-switch');
  await page.locator('.stampbtn').first().click();
  a = at(0.45, 0.45);
  await page.mouse.click(a.x, a.y);
  await page.locator('.modal input').fill('-S77'); await page.keyboard.press('Enter');
  await page.locator('.modal').waitFor({ state: 'detached' });
  await page.locator('.chg input').first().fill('Limit switch -S77 added'); await page.locator('.chg input').first().press('Enter');
  await sleep(900);
  const stamped = await page.evaluate(async () => {
    const db = await new Promise((r) => { const q = indexedDB.open('bes'); q.onsuccess = () => r(q.result); });
    const all = await new Promise((r) => { const q = db.transaction('projects').objectStore('projects').getAll(); q.onsuccess = () => r(q.result); });
    const m = all.find((x) => x.meta.number === 'LIB-E2E-001').marks.find((x) => x.tool === 'symbol');
    return m && { id: m.geom.symbolId, paths: m.geom.sym?.paths?.length, text: m.text };
  });
  ok(stamped && /^sym_/.test(stamped.id) && stamped.paths >= 4 && stamped.text === '-S77', `custom symbol stamped with its own copy of the drawing: ${JSON.stringify(stamped)}`);

  await page.getByRole('tab', { name: 'Project' }).click();
  await page.getByLabel('Add part from library').fill('PN-10 ');
  await page.locator('.dropdown button', { hasText: /^\s*PN-10\s/ }).click();
  await page.getByLabel('Add part from library').fill('PN-7 ');
  await page.locator('.dropdown button', { hasText: /^\s*PN-7\s/ }).click();
  await page.getByTestId('parts-table').getByLabel('Quantity').first().fill('3');
  await page.getByTestId('parts-table').getByLabel('Quantity').first().press('Tab');
  await sleep(400);
  const partsTxt = await page.getByTestId('parts-table').innerText();
  const firstPn = /PN-\d+/.exec(partsTxt)[0];
  const unitA = { 'PN-10': sellOf(15, 1690.25), 'PN-7': sellOf(10.5, 1550.5) };
  const expectTotal = firstPn === 'PN-10' ? unitA['PN-10'] * 3 + unitA['PN-7'] : unitA['PN-7'] * 3 + unitA['PN-10'];
  const totalA = await page.getByTestId('parts-total').innerText();
  ok(totalA === naira(expectTotal), `parts list total ${totalA} = ${naira(expectTotal)}`);
  await page.locator('.grid3 input').nth(4).fill('NO'); await page.locator('.grid3 input').nth(4).press('Tab');

  // issue: the as-built PDF must contain the custom symbol and its tag
  await page.getByRole('tab', { name: 'Issue' }).click();
  await page.locator('.issue-grid').waitFor();
  await page.locator('.grid2 input').nth(2).fill('NO');
  const pdfs = [];
  page.on('download', async (d) => { const to = path.join(OUT, d.suggestedFilename()); await d.saveAs(to); pdfs.push(to); });
  await page.getByRole('button', { name: /^Issue revision 0$/ }).click();
  await page.locator('.modal').getByRole('button', { name: /Issue revision 0/ }).click();
  await page.getByText(/Revision 0 issued/).waitFor({ timeout: 90000 });
  await waitFor(() => pdfs.length >= 2 && pdfs.every((f) => fs.existsSync(f)), 30000, 'issued PDFs');
  const asb = pdfs.find((f) => /AS-BUILT/.test(f));
  const bboxHtml = execFileSync('pdftotext', ['-bbox', asb, '-']).toString();
  const w = /<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">-S77<\/word>/.exec(bboxHtml);
  ok(!!w, 'as-built PDF has the tag -S77');
  if (w) {
    // render the region left of the tag (where the symbol is) and count dark pixels
    const [x0, y0] = [Number(w[1]), Number(w[2])];
    const png = path.join(OUT, 'symbol-crop');
    execFileSync('pdftoppm', ['-r', '288', '-png', '-singlefile', '-x', String(Math.round((x0 - 16) * 4)), '-y', String(Math.round((y0 - 12) * 4)), '-W', '64', '-H', '112', asb, png]);
    const dark = execFileSync('python3', ['-I', '-c', 'import sys;from PIL import Image;im=Image.open(sys.argv[1]).convert("L");print(sum(1 for p in im.tobytes() if p<128))', `${png}.png`]).toString().trim();
    ok(Number(dark) > 150, `custom symbol drawn in the as-built PDF next to its tag (${dark} dark pixels)`);
  }
  const asbBytes = fs.readFileSync(asb);

  // ---- branding lives in the Library; editing it does not change issued drawings ----
  await page.locator('[data-module=library]').click();
  await page.getByRole('tab', { name: 'Branding' }).click();
  await page.getByTestId('party-list').getByText('BLESTONEX GLOBAL SERVICES LTD').click();
  await page.getByTestId('party-editor').locator('input').nth(2).fill('www.example.test');
  await page.getByTestId('save-party').click();
  await page.locator('[data-module=redline]').click();
  await page.getByRole('tab', { name: 'Project' }).click();
  ok(await page.getByTestId('update-party-copy').isVisible(), 'project notices the library profile changed and offers to update its copy');
  await page.getByRole('tab', { name: 'Issue' }).click();
  const again = await download(page, () => page.getByRole('button', { name: 'As-built PDF' }).first().click(), 'asbuilt-again.pdf');
  ok(Buffer.compare(fs.readFileSync(again), asbBytes) === 0, 'issued as-built is byte-for-byte unchanged after the profile edit');
  const asbText = execFileSync('pdftotext', [asb, '-']).toString();
  ok(/www\.blestonex\.com/.test(asbText) && !/example\.test/.test(asbText), 'issued as-built keeps the Blestonex website line');
  const bes = await download(page, () => page.getByRole('button', { name: /Save file/ }).click(), 'lib-test.bes');

  ok(A.errors.length === 0, `profile A: no console errors (${A.errors.slice(0, 3).join(' | ')})`);

  // ---- second laptop: empty library, open the project ----
  const B = await openProfile('B');
  page = B.page;
  await chooseFile(page, () => page.getByRole('button', { name: 'Open .bes file…' }).click(), bes);
  await page.getByText(/Opened/).waitFor({ timeout: 30000 });
  await page.getByRole('tab', { name: 'Project' }).click();
  ok((await page.getByTestId('parts-total').innerText()) === totalA, 'project opens on a second profile with the same prices');
  await page.getByTestId('refresh-prices').click();
  const missing = await page.getByTestId('refresh-table').innerText();
  ok((missing.match(/not in this library/g) || []).length === 2, 'refresh on the empty library: both parts reported missing, project prices kept');
  await page.locator('.modal-actions').getByRole('button', { name: 'Close' }).click();

  // merge the backup
  await page.locator('[data-module=library]').click();
  await page.getByRole('tab', { name: /Backup/ }).click();
  await chooseFile(page, () => page.getByTestId('open-backup').click(), beslib);
  const sum = await page.getByTestId('merge-summary').innerText();
  ok(/Parts: 20000 new, 0 changed, 48 unchanged/.test(sum.replace(/\s+/g, ' ')), `merge preview: ${sum.replace(/\s+/g, ' ').slice(0, 160)}`);
  await page.locator('details', { hasText: 'Your symbols' }).getByRole('button', { name: 'Tick all new' }).click().catch(() => {});
  await page.locator('details', { hasText: 'Settings' }).getByRole('button', { name: 'Tick all changed' }).click().catch(() => {});
  await page.getByTestId('apply-merge').click();
  await page.getByRole('tab', { name: 'Catalogue' }).click();
  await waitFor(async () => /20048 of 20048/.test(await countText(page)), 20000, 'merged parts');
  ok(true, 'merge brought all 20,048 parts to the second profile');
  await setRate(page, 'USD', 1600, false);
  await page.locator('[data-module=redline]').click();
  await page.getByRole('tab', { name: 'Project' }).click();
  await page.getByTestId('refresh-prices').click();
  const ref = (await page.getByTestId('refresh-table').innerText()).replace(/\s+/g, ' ');
  ok(ref.includes(`PN-7 ${naira(unitA['PN-7'])} ${naira(sellOf(10.5, 1600))} 1550.5 → 1600`) && !ref.includes('PN-10'), `refresh shows old and new: ${ref}`);
  await page.getByTestId('apply-refresh').click();
  const totalB = await page.getByTestId('parts-total').innerText();
  const qty7 = firstPn === 'PN-7' ? 3 : 1, qty10 = firstPn === 'PN-10' ? 3 : 1;
  ok(totalB === naira(sellOf(10.5, 1600) * qty7 + unitA['PN-10'] * qty10), `total after refresh ${totalB}`);
  ok(B.errors.length === 0, `profile B: no console errors (${B.errors.slice(0, 3).join(' | ')})`);

  // ---- back on A: wipe the library, restore it from the backup ----
  page = A.page;
  await page.locator('[data-module=library]').click();
  await page.evaluate(async () => {
    const db = await new Promise((r) => { const q = indexedDB.open('bes'); q.onsuccess = () => r(q.result); });
    await new Promise((r) => { const t = db.transaction('lib', 'readwrite'); t.objectStore('lib').clear(); t.oncomplete = r; });
  });
  await page.reload();
  await page.locator('[data-module=library]').click();
  await waitFor(async () => /48 of 48/.test(await countText(page)), 20000, 'fresh library after wipe');
  ok(true, 'library wiped (back to the 48 seed parts)');
  await page.getByRole('tab', { name: /Backup/ }).click();
  await chooseFile(page, () => page.getByTestId('open-backup').click(), beslib);
  await page.getByRole('button', { name: 'Replace all…' }).click();
  await page.locator('.modal').last().getByRole('button', { name: 'Replace all' }).click();
  await page.getByRole('tab', { name: 'Catalogue' }).click();
  await waitFor(async () => /20048 of 20048/.test(await countText(page)), 20000, 'restored parts');
  const r10 = await rowText(page, 'PN-10'), r5 = await rowText(page, 'PN-5');
  ok(r10 === pn10 && r5 === pn5AtBackup, `restore brings back parts and prices (${r10.replace(/\s+/g, ' ')} | ${r5.replace(/\s+/g, ' ')})`);
  await page.getByRole('tab', { name: 'Symbols' }).click();
  ok(await page.locator('.symcard', { hasText: 'limit-switch' }).count() === 1, 'restore brings back the custom symbol');
  await page.getByRole('tab', { name: 'Rates & markups' }).click();
  const rates = await page.getByTestId('rates-table').innerText();
  ok(/1,690\.25/.test(rates) && /1,550\.5/.test(rates), 'restore brings back the rates');
  await page.getByRole('tab', { name: 'Typicals' }).click();
  await page.getByTestId('typical-preview').waitFor();
  ok(/RN221N/.test(await page.getByTestId('typical-list').innerText()), 'built-in RN221N typical present');
  await page.screenshot({ path: `${OUT}/typicals.png` });
  ok(A.errors.length === 0, `no console errors at the end (${A.errors.slice(0, 3).join(' | ')})`);
} catch (e) {
  failures++;
  console.log('FAIL  exception:', e.message);
  await page.screenshot({ path: `${OUT}/error.png` }).catch(() => {});
} finally {
  for (const c of contexts) await c.close().catch(() => {});
  server?.kill();
}
console.log(failures ? `\n${failures} check(s) failed` : '\nAll library end-to-end checks passed');
process.exit(failures ? 1 : 0);
