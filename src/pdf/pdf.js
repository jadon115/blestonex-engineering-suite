// pdf.js integration: loading, page analysis, and rendering. Browser only.
import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { segmentsFromOperatorList } from '../core/snap.js';
import { toSheetItems } from '../core/titleblock.js';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

const docs = new Map(); // fileId -> Promise<PDFDocumentProxy>

export function loadPdf(fileId, bytes) {
  if (!docs.has(fileId)) {
    // pdf.js transfers the buffer to the worker, so give it a copy.
    const task = pdfjs.getDocument({ data: bytes.slice(0), isEvalSupported: false, enableScripting: false, verbosity: 0 });
    docs.set(fileId, task.promise.catch((e) => { docs.delete(fileId); throw e; }));
  }
  return docs.get(fileId);
}

export function forgetPdf(fileId) {
  const p = docs.get(fileId);
  docs.delete(fileId);
  p?.then((d) => d.destroy()).catch(() => {});
}

/** Size, vector/raster classification, text items and snap segments for one page. */
export async function analysePage(doc, pageIndex, { withSegments = false } = {}) {
  const page = await doc.getPage(pageIndex + 1);
  const vp = page.getViewport({ scale: 1 });
  const [x0, y0] = page.view;
  const text = await page.getTextContent();
  const items = toSheetItems(text.items, vp.height, x0, y0);
  // Rotated pages: pdf.js viewport already accounts for /Rotate; text conversion below assumes 0°.
  const ops = await page.getOperatorList();
  let paths = 0, images = 0;
  for (const fn of ops.fnArray) {
    if (fn === pdfjs.OPS.constructPath) paths++;
    else if (fn === pdfjs.OPS.paintImageXObject || fn === pdfjs.OPS.paintInlineImageXObject || fn === pdfjs.OPS.paintImageMaskXObject) images++;
  }
  const kind = paths >= 20 || items.length >= 10 ? 'vector' : 'raster';
  const result = { widthPt: vp.width, heightPt: vp.height, rotate: page.rotate, kind, items: page.rotate ? [] : items, paths, images };
  if (withSegments && kind === 'vector') result.segments = segmentsFromOperatorList(ops, pdfjs.OPS, undefined, vp.transform);
  return result;
}

/**
 * Render part of a page into a canvas.
 * scale = canvas pixels per point; region in sheet points {x, y, w, h}.
 */
export async function renderRegion(doc, pageIndex, canvas, scale, region, signal) {
  const page = await doc.getPage(pageIndex + 1);
  const vp = page.getViewport({ scale, offsetX: -region.x * scale, offsetY: -region.y * scale });
  const w = Math.max(1, Math.round(region.w * scale)), h = Math.max(1, Math.round(region.h * scale));
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d', { alpha: false });
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
  const task = page.render({ canvasContext: ctx, canvas, viewport: vp });
  if (signal) signal.addEventListener('abort', () => task.cancel(), { once: true });
  await task.promise;
}

export { pdfjs };
