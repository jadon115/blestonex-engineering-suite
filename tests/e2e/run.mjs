// End-to-end test in real Chrome against the built app and a real client drawing set
// described in tests/fixtures/sample.local.json (never committed; client drawings are confidential).
// Usage: npm run build && node tests/e2e/run.mjs   (needs Chrome; set CHROME=/path/to/chrome)
import { chromium } from 'playwright-core';
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const ROOT = path.resolve(import.meta.dirname, '../..');
const CHROME = process.env.CHROME || '/usr/bin/google-chrome';
const FIX = JSON.parse(fs.readFileSync(process.env.BES_SAMPLE_FIXTURE || path.join(ROOT, 'tests/fixtures/sample.local.json'), 'utf8'));
const SAMPLE = process.env.BES_SAMPLE_PDF || FIX.pdf;
const re = (s) => new RegExp(s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&'));
const OUT = process.env.BES_E2E_OUT || '/tmp/bes-e2e';
const PORT = 4173;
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

// ---- server ----
// BES_URL=https://.../ tests a published copy instead of a local preview server.
const server = process.env.BES_URL ? null : spawn(path.join(ROOT, 'node_modules/.bin/vite'), ['preview', '--port', String(PORT), '--strictPort'], { cwd: ROOT, stdio: 'pipe' });
if (server) await waitFor(async () => (await fetch(`http://localhost:${PORT}/`)).ok, 20000, 'preview server');
const URL0 = process.env.BES_URL || `http://localhost:${PORT}/`;

// ---- browser we can kill hard (power-cut simulation) ----
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'bes-profile-'));
function startChrome() {
  const port = 9300 + Math.floor(Math.random() * 500);
  const proc = spawn(CHROME, [`--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--headless=new', '--no-first-run', '--no-default-browser-check', '--window-size=1600,1000', 'about:blank'], { stdio: 'ignore' });
  return { proc, port };
}
async function connect(port) {
  const b = await waitFor(() => chromium.connectOverCDP(`http://127.0.0.1:${port}`).catch(() => null), 20000, 'chrome');
  const ctx = b.contexts()[0];
  const page = ctx.pages()[0] || await ctx.newPage();
  await page.setViewportSize({ width: 1600, height: 1000 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  return { b, ctx, page, errors };
}

let { proc, port } = startChrome();
let { b, page, errors } = await connect(port);
const cdp = await page.context().newCDPSession(page);
await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: OUT, eventsEnabled: true }).catch(() => {});

try {
  await page.goto(URL0);
  // Make file saves fall back to downloads (the native save dialog cannot be automated).
  await page.addInitScript(() => { delete window.showSaveFilePicker; });
  await page.reload();
  await page.getByText('New project').first().click();
  const inputs = page.locator('.modal input');
  await inputs.nth(0).fill('BGS-E2E-001');
  await inputs.nth(1).fill('Plant upgrade');
  await inputs.nth(2).fill('CONTRACTOR');
  await inputs.nth(3).fill('Test site');
  await page.getByRole('button', { name: 'Create' }).click();
  await page.getByText("Import the client's drawings").waitFor();
  ok(true, 'project created');

  // ---- import ----
  const t0 = Date.now();
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Import drawings…' }).click()]);
  await chooser.setFiles(SAMPLE);
  await page.getByText(/Imported .*40 page\(s\), 40 vector/).waitFor({ timeout: 120000 });
  ok(true, `imported 40-page set in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  const pageGuess = await page.locator('.sheet-table tbody tr').first().locator('td').nth(2).locator('input').inputValue();
  ok(pageGuess === '40', `page number read without template on first sheet: "${pageGuess}"`);

  // ---- title-block template by dragging boxes ----
  await page.getByRole('button', { name: /title-block template/ }).click();
  await page.locator('.tpl-box canvas').waitFor();
  await sleep(1500);
  // whole page must fit in the dialog without scrolling
  const fullBox = await page.locator('.tpl-box').boundingBox();
  const vpH = page.viewportSize().height;
  ok(fullBox.y + fullBox.height <= vpH, `template page fits on screen (bottom ${Math.round(fullBox.y + fullBox.height)} <= ${vpH})`);
  await page.getByLabel('Zoom to title block').check();
  await sleep(1500);
  const tplBox = await page.locator('.tpl-box').boundingBox();
  const sc = tplBox.width / 836.22;
  const y0 = 589.606 * 0.75;
  const dragRect = async (label, r) => {
    await page.locator('.modal .chip').filter({ hasText: new RegExp('^' + label) }).click();
    const X = (x) => tplBox.x + x * sc, Y = (y) => tplBox.y + (y - y0) * sc;
    await page.mouse.move(X(r.x), Y(r.y));
    await page.mouse.down();
    await page.mouse.move(X(r.x + r.w / 2), Y(r.y + r.h / 2), { steps: 3 });
    await page.mouse.move(X(r.x + r.w), Y(r.y + r.h), { steps: 3 });
    await page.mouse.up();
  };
  await dragRect('Drawing number', { x: 28, y: 566, w: 88, h: 10 });
  await dragRect('Structure', { x: 636, y: 574, w: 60, h: 8 });
  await dragRect('Page', { x: 800, y: 566, w: 36, h: 7 });
  await dragRect('Title', { x: 358, y: 557, w: 140, h: 9 });
  await dragRect('Whole title block', { x: 0, y: 555, w: 836, h: 34 });
  const prevText = await page.locator('.tpl-preview').innerText();
  ok(re(FIX.structure1).test(prevText) && re(FIX.docNumber).test(prevText) && re(`Page: ${FIX.page1}`).test(prevText), `template preview: ${prevText.replace(/\s+/g, ' ')}`);
  await page.screenshot({ path: `${OUT}/01-template.png` });
  await page.getByRole('button', { name: /Save and read all 40 pages/ }).click();
  await page.getByText(/Title block read on 40 page/).waitFor({ timeout: 60000 });
  const row2 = page.locator('.sheet-table tbody tr').nth(1);
  ok((await row2.locator('td').nth(1).locator('input').inputValue()) === FIX.structure2, 'second sheet structure read from its own title block');
  // set original revision info
  const setFields = page.locator('.setcard .grid4 input');
  await setFields.nth(1).fill(FIX.maker); await setFields.nth(1).press('Tab');
  await setFields.nth(2).fill('A'); await setFields.nth(2).press('Tab');
  await setFields.nth(3).fill('2026-10-02');
  await page.screenshot({ path: `${OUT}/02-sheets.png` });

  // ---- markup ----
  await page.locator('.sheet-table tbody tr').first().getByRole('button', { name: 'Mark up' }).click();
  await page.locator('.canvas-wrap canvas').first().waitFor();
  await sleep(2500);
  const getView = async () => page.evaluate(() => {
    const el = document.querySelector('.sheet-layer');
    const m = /translate\(([-\d.]+)px, ([-\d.]+)px\) scale\(([-\d.]+)\)/.exec(el.style.transform);
    const r = document.querySelector('.canvas-wrap').getBoundingClientRect();
    return { panX: +m[1], panY: +m[2], zoom: +m[3], left: r.left, top: r.top };
  });
  let v = await getView();
  const S = (x, y) => ({ x: v.left + v.panX + x * v.zoom, y: v.top + v.panY + y * v.zoom });
  const key = async (k) => { await page.locator('.canvas-wrap').focus(); await page.keyboard.press(k); };

  // Cloud around -X5:4/5 / -W2 area (change 1)
  await key('c');
  let a = S(205, 300), c = S(262, 340); // well inside grid column 2 (167.8–251.1 at centre)
  await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(c.x, c.y, { steps: 5 }); await page.mouse.up();
  await waitFor(() => page.locator('.chg').count().then((n) => n === 1), 5000, 'change 1');
  ok(true, 'cloud created change #1');

  // Strike-out the "WH BN" text, snapping
  await key('k');
  a = S(228, 316.5); c = S(252, 316.5);
  await page.mouse.click(a.x, a.y); await page.mouse.click(c.x, c.y);
  // Text "BN WH"
  await key('t');
  a = S(229, 312);
  await page.mouse.click(a.x, a.y);
  await page.locator('.modal textarea').fill('BN      WH');
  await page.keyboard.press('Control+Enter');
  await page.locator('.modal').waitFor({ state: 'detached' });

  // Change 2: cloud + crossout + terminal symbol + wire + callout
  await key('c');
  a = S(560, 270); c = S(630, 325);
  await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(c.x, c.y, { steps: 5 }); await page.mouse.up();
  await key('x');
  a = S(594, 311); c = S(604, 321);
  await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(c.x, c.y, { steps: 3 }); await page.mouse.up();
  await key('s');
  a = S(620, 290); await page.mouse.click(a.x, a.y);
  await page.locator('.modal input').fill('12'); await page.keyboard.press('Enter');
  await page.locator('.modal').waitFor({ state: 'detached' });
  await key('w');
  a = S(620, 296); c = S(620, 318);
  await page.mouse.click(a.x, a.y); await page.mouse.click(c.x, c.y); await key('Enter');
  await page.locator('.modal input').fill('SPARE'); await page.keyboard.press('Enter');
  await page.locator('.modal').waitFor({ state: 'detached' });
  await key('o');
  a = S(622, 300); c = S(640, 262);
  await page.mouse.click(a.x, a.y); await page.mouse.click(c.x, c.y);
  await page.locator('.modal textarea').fill('Verify at next shutdown'); await page.keyboard.press('Control+Enter');
  await page.locator('.modal').waitFor({ state: 'detached' });

  const marks = await page.evaluate(async () => {
    const db = await new Promise((r) => { const q = indexedDB.open('bes'); q.onsuccess = () => r(q.result); });
    await new Promise((r) => setTimeout(r, 800));
    const all = await new Promise((r) => { const q = db.transaction('projects').objectStore('projects').getAll(); q.onsuccess = () => r(q.result); });
    const p = all.find((x) => x.meta.number === 'BGS-E2E-001');
    return { marks: p.marks.map((m) => ({ tool: m.tool, changeId: m.changeId, geom: m.geom, maskRects: m.maskRects })), changes: p.changes.length };
  });
  ok(marks.marks.length === 8, `8 marks stored (got ${marks.marks.length})`);
  ok(marks.changes === 2, `2 changes (got ${marks.changes})`);
  ok(marks.marks.every((m) => m.changeId), `every mark belongs to a change ${JSON.stringify(marks.marks.filter((m) => !m.changeId))}`);
  const strike = marks.marks.find((m) => m.tool === 'strike');
  ok(!!strike, 'strike mark exists');
  ok(strike?.maskRects?.length === 2, `strike hides the 2 struck words WH and BN (got ${strike?.maskRects?.length})`);

  // Snapping: start a line near a known vector endpoint (title block border end at 834.787, 581.665)
  await key('l');
  a = S(833.8, 580.6); c = S(700, 581.7);
  await page.mouse.click(a.x, a.y); await page.mouse.click(c.x, c.y); await key('Enter');
  const lineStart = await page.evaluate(async () => {
    await new Promise((r) => setTimeout(r, 800));
    const db = await new Promise((r) => { const q = indexedDB.open('bes'); q.onsuccess = () => r(q.result); });
    const all = await new Promise((r) => { const q = db.transaction('projects').objectStore('projects').getAll(); q.onsuccess = () => r(q.result); });
    const p = all.find((x) => x.meta.number === 'BGS-E2E-001');
    return p.marks.filter((m) => m.tool === 'line').pop()?.geom.points[0];
  });
  ok(lineStart && Math.abs(lineStart.x - 834.787) < 0.01 && Math.abs(lineStart.y - 581.665) < 0.01, `line snapped to vector endpoint exactly: ${JSON.stringify(lineStart)}`);
  // the line sits outside the clouds: issue must be blocked until it is clouded; delete it instead
  await key('Delete');

  // descriptions
  const descInputs = page.locator('.chg input');
  await descInputs.nth(0).fill('-W2 core colours corrected as found (WH/BN swapped at -X5:4/5)'); await descInputs.nth(0).press('Enter');
  await descInputs.nth(1).fill('Terminal -X5:12 added for spare signal; -X5:11 RD core removed'); await descInputs.nth(1).press('Enter');
  await sleep(500);
  // zoom in to check the detail render
  await key('l'); // a drawing tool is active while zooming with the buttons
  for (let i = 0; i < 6; i++) await page.locator('.zoom-ctl button').first().click();
  await sleep(1500);
  await page.mouse.move(S(500, 200).x, S(500, 200).y); await sleep(200);
  ok(await page.evaluate(() => document.querySelectorAll('.canvas-wrap g.draft *').length === 0), 'zoom buttons do not place line points');
  await key('Escape'); await key('v');
  await page.screenshot({ path: `${OUT}/03-markup-zoom.png` });
  await page.locator('.zoom-ctl button').nth(2).click();
  await sleep(800);
  await page.screenshot({ path: `${OUT}/04-markup.png` });
  await page.getByRole('button', { name: 'As-built preview' }).click();
  await sleep(500);
  await page.screenshot({ path: `${OUT}/05-asbuilt-preview.png` });
  await page.getByRole('button', { name: 'Redline', exact: true }).click();

  // ---- power cut: kill Chrome hard, restart, check marks survived ----
  await sleep(1200); // > autosave delay
  proc.kill('SIGKILL');
  await sleep(1000);
  ({ proc, port } = startChrome());
  ({ b, page, errors } = await connect(port));
  await page.addInitScript(() => { delete window.showSaveFilePicker; });
  await page.goto(URL0);
  await page.getByText('BGS-E2E-001 Plant upgrade').click();
  await page.locator('.chg').first().waitFor({ timeout: 20000 });
  const after = await page.evaluate(async () => {
    const db = await new Promise((r) => { const q = indexedDB.open('bes'); q.onsuccess = () => r(q.result); });
    const all = await new Promise((r) => { const q = db.transaction('projects').objectStore('projects').getAll(); q.onsuccess = () => r(q.result); });
    const p = all.find((x) => x.meta.number === 'BGS-E2E-001');
    return { marks: p.marks.length, desc: p.changes.map((c) => c.description) };
  });
  ok(after.marks === 8 && after.desc.every((d) => d.length > 10), `after hard kill: ${after.marks} marks, descriptions kept`);

  // ---- register CSV ----
  const cdp2 = await page.context().newCDPSession(page);
  await cdp2.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: OUT }).catch(() => {});
  await page.getByRole('tab', { name: /Change register/ }).click();
  await page.locator('table.register').waitFor();
  const regText = await page.locator('table.register').innerText();
  ok(re(`${FIX.structure1}/${FIX.page1}.2`).test(regText) && re(`${FIX.structure1}/${FIX.page1}.7`).test(regText), `register shows EPLAN-style locations (columns 2 and 7): ${regText.replace(/\s+/g, ' ').slice(0, 300)}`);
  await page.screenshot({ path: `${OUT}/06-register.png` });

  // ---- issue ----
  await page.getByRole('tab', { name: 'Project' }).click();
  await page.locator('.grid3 input').nth(4).fill('NO'); await page.locator('.grid3 input').nth(4).press('Tab');
  await page.getByRole('tab', { name: 'Issue' }).click();
  await page.locator('.issue-grid').waitFor();
  await page.locator('.grid2 input').nth(2).fill('NO');
  const blockers = await page.locator('.errorbox').count();
  ok(blockers === 0, 'no blockers before issue');
  await page.getByRole('button', { name: 'Preview as-built' }).click();
  await page.locator('.preview-canvas').waitFor({ timeout: 60000 });
  await sleep(2500);
  await page.screenshot({ path: `${OUT}/07-preview.png` });
  await page.locator('.modal-actions').getByRole('button', { name: 'Close' }).click();
  for (const f of fs.readdirSync(OUT)) if (f.endsWith('.pdf') || f.endsWith('.bes')) fs.unlinkSync(path.join(OUT, f));
  await page.getByLabel(/corrected drawing alone/).check();
  await page.getByRole('button', { name: /^Issue revision 0$/ }).click();
  await page.locator('.modal').getByRole('button', { name: /Issue revision 0/ }).click();
  await page.getByText(/Revision 0 issued/).waitFor({ timeout: 90000 });
  await waitFor(() => fs.readdirSync(OUT).filter((f) => f.endsWith('.pdf') && !f.endsWith('.crdownload')).length >= 3, 30000, 'three PDFs downloaded');
  const pdfs = fs.readdirSync(OUT).filter((f) => f.endsWith('.pdf'));
  ok(pdfs.some((f) => /AS-BUILT/.test(f)) && pdfs.some((f) => /REDLINE/.test(f)), `downloaded: ${pdfs.join(', ')}`);
  ok(pdfs.some((f) => /CORRECTED/.test(f)), 'corrected drawing downloaded too');
  for (const f of pdfs) {
    const txt = execFileSync('pdftotext', [path.join(OUT, f), '-']).toString();
    ok(txt.includes(FIX.keptText), `${f}: original vector text kept`);
    if (/CORRECTED/.test(f)) ok(!/AS-BUILT|www\.blestonex\.com/.test(txt) && /SPARE/.test(txt), `${f}: correction present, no panel`);
    else ok(/AS-BUILT|REDLINE/.test(txt) && /www\.blestonex\.com/.test(txt), `${f}: panel present`);
    const info = execFileSync('pdfinfo', [path.join(OUT, f)]).toString();
    ok(/Pages:\s+1\b/.test(info), `${f}: 1 page (only the sheet with changes)`);
    execFileSync('pdftoppm', ['-r', '110', '-png', '-singlefile', path.join(OUT, f), path.join(OUT, f.replace('.pdf', ''))]);
  }
  await page.getByRole('tab', { name: /Change register/ }).click();
  await page.getByRole('button', { name: 'All' }).click();
  const reg2 = await page.locator('table.register').innerText();
  ok(/Incorporated/.test(reg2), 'changes marked incorporated after issue');

  // ---- save .bes, delete, reopen ----
  await page.getByRole('button', { name: /Save file/ }).click();
  await waitFor(() => fs.readdirSync(OUT).some((f) => f.endsWith('.bes')), 30000, '.bes download');
  const besFile = fs.readdirSync(OUT).find((f) => f.endsWith('.bes'));
  const besSize = fs.statSync(path.join(OUT, besFile)).size;
  ok(besSize > 2_000_000, `.bes saved (${(besSize / 1048576).toFixed(1)} MB)`);
  await page.locator('.brand').click();
  await page.locator('.proj').first().getByRole('button', { name: 'Delete' }).click();
  await page.locator('.modal').getByRole('button', { name: 'Delete' }).click();
  await page.getByText('No projects yet').waitFor();
  const [ch2] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Open .bes file…' }).click()]);
  await ch2.setFiles(path.join(OUT, besFile));
  await page.getByText(/Opened/).waitFor({ timeout: 30000 });
  await page.getByRole('tab', { name: 'Issue' }).click();
  const hist = await page.locator('.card', { hasText: 'Issued revisions' }).innerText();
  ok(/As-built PDF/.test(hist) && /Redline PDF/.test(hist), 'reopened .bes keeps revision 0 and its issued PDFs');
  await page.getByRole('tab', { name: 'Markup' }).click();
  await sleep(2000);
  await page.screenshot({ path: `${OUT}/08-reopened.png` });

  // ---- a corrupt file is refused with a clear message ----
  fs.writeFileSync(path.join(OUT, 'broken.bes'), 'not a zip');
  await page.locator('.brand').click();
  const [ch3] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Open .bes file…' }).click()]);
  await ch3.setFiles(path.join(OUT, 'broken.bes'));
  await page.getByText(/not a BES project file/).waitFor({ timeout: 10000 });
  ok(true, 'broken .bes refused with a readable message');

  // ---- offline: the installed app must open and issue PDFs with no network ----
  await page.reload();
  await waitFor(() => page.evaluate(() => !!navigator.serviceWorker?.controller), 20000, 'service worker in control');
  await waitFor(() => page.evaluate(async () => { let n = 0; for (const k of await caches.keys()) n += (await (await caches.open(k)).keys()).length; return n >= 10; }), 20000, 'precache filled');
  await page.context().setOffline(true);
  await page.reload();
  await page.getByText('BGS-E2E-001 Plant upgrade').waitFor({ timeout: 15000 });
  const offAssets = await page.evaluate(async () => {
    const names = ['DejaVuSansCondensed.ttf', 'DejaVuSansCondensed-Bold.ttf', 'blestonex-logo.pdf'];
    const r = await Promise.all(names.map((n) => fetch(`./static/${n}`).then((x) => x.ok).catch(() => false)));
    return r.every(Boolean);
  });
  ok(offAssets, 'offline: app opens with no network, and fonts + logo for PDF output are cached');
  await page.context().setOffline(false);

  ok(errors.filter((e) => !/ERR_INTERNET_DISCONNECTED/.test(e)).length === 0, `no console errors (${errors.slice(0, 3).join(' | ')})`);
} catch (e) {
  failures++;
  console.log('FAIL  exception:', e.message);
  await page.screenshot({ path: `${OUT}/error.png` }).catch(() => {});
} finally {
  await b.close().catch(() => {});
  proc.kill('SIGKILL');
  server?.kill();
}
console.log(failures ? `\n${failures} check(s) failed` : '\nAll end-to-end checks passed');
process.exit(failures ? 1 : 0);
