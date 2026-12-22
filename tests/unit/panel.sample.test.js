// Private check against a real vendor measurement sheet (four RN221N loops on one page). The sheet and the
// values to expect are in tests/fixtures/sample.local.json, which is never committed. Skipped without it.
import { describe, it, expect, beforeAll } from 'vitest';
import fs from 'node:fs';
import { SAMPLE, hasSample, openPdf } from '../helpers/sample.js';
import { createProject } from '../../src/core/model.js';
import { createPanel, createReceiver, createIoRow } from '../../src/panel/model.js';
import { allocatePanel } from '../../src/panel/allocate.js';
import { derivePanel } from '../../src/panel/derive.js';
import { RN221N_LOOP } from '../../src/library/typicals.js';

const P = SAMPLE?.panel;
const run = hasSample && P ? describe : describe.skip;

run('vendor measurement sheet rebuilt by Panel Designer', () => {
  // built in beforeAll: the describe body also runs when skipped (no fixture), so it must not touch P
  let lib, project, panel, d;
  beforeAll(() => {
    lib = { items: new Map(), typicals: new Map([[RN221N_LOOP.id, structuredClone(RN221N_LOOP)]]) };
    project = createProject({ number: 'TEST' });
    panel = createPanel({ tag: '+MEAS1', barrierStart: 1, cableStart: P.cable.start, strips: { AI: { tag: P.strip, start: P.firstTerminal } }, multiCable: { type: P.cable.type, cores: P.cable.cores, mm2: P.cable.mm2, itemId: '' } });
    panel.receivers.push(createReceiver({ tag: '-A1', channels: 8 }));
    project.assemblies.push(panel);
    for (const t of P.loops) project.ioPoints.push(createIoRow({ assemblyId: panel.id, tag: t, description: t, fieldLocation: 'field' }));
    allocatePanel(project, panel.id, lib);
    d = derivePanel(project, panel.id, lib);
  });

  it('allocates the same barriers, terminals, cable and core colours as the vendor sheet', () => {
    expect(d.errors).toEqual([]);
    expect(project.ioPoints.map((r) => r.alloc.barrier)).toEqual(P.expect.barriers);
    const used = d.terminals.filter((t) => !t.spare);
    expect(used.map((t) => t.strip)).toEqual(P.expect.terminals.map(() => P.strip));
    expect(used.map((t) => Number(t.number))).toEqual(P.expect.terminals);
    expect(used.map((t) => t.external[0].colour)).toEqual(P.expect.coreColours);
    expect(used.map((t) => t.internal[0].colour)).toEqual(P.expect.internalColours);
    expect(used.slice(0, 2).map((t) => t.internal[0].to.split(':')[1])).toEqual(P.expect.barrierInput);
    expect(d.cables).toHaveLength(1);
    expect(d.cables[0].cable).toMatchObject({ tag: P.cable.tag, type: P.cable.type, cores: P.cable.cores });
    const out = d.wires.filter((w) => w.cable === 'twisted pair' && w.rowTag === P.loops[0]).map((w) => w.colour);
    expect(out).toEqual(P.expect.outputColours);
  });

  it('matches the colours printed on the vendor PDF, read back from the page', async () => {
    const doc = await openPdf(fs.readFileSync(SAMPLE.pdf));
    const page = await doc.getPage(P.pdfPage);
    const items = (await page.getTextContent()).items.filter((i) => i.str.trim()).map((i) => ({ s: i.str.trim(), x: i.transform[4], y: Math.round(i.transform[5]) }));
    const stripX = items.filter((i) => i.s === P.strip).map((i) => i.x).sort((a, b) => a - b).at(-1);
    const stripRow = items.find((i) => i.s === P.cable.tag);
    // the cable's core colours sit on one line, right of the cable tag
    const cores = items.filter((i) => Math.abs(i.y - (stripRow.y - 12)) <= 1 && i.x > stripX && /^[A-Z]{2}$/.test(i.s)).sort((a, b) => a.x - b.x).map((i) => i.s);
    expect(cores).toEqual(d.terminals.filter((t) => !t.spare).map((t) => t.external[0].colour));
    const barrierTags = items.filter((i) => /^-T\d$/.test(i.s)).sort((a, b) => a.x - b.x).map((i) => i.s);
    expect(barrierTags).toEqual(project.ioPoints.map((r) => r.alloc.barrier));
  });
});
