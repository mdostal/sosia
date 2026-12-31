// Runs only in a bounded, short-lived worker. No image pixels are decoded.
import { parentPort, workerData } from "node:worker_threads";

let images = false;
// pdf.js removes over-limit images before emitting paint operators, and its
// getOperatorList currently swallows strict image-limit errors. Its exact
// diagnostic is emitted only after parsing an actual image resource. Keep
// this version-specific sentinel covered by the oversized-scan regression.
// The console replacement belongs to this worker, never to the app process.
console.warn = (...args: unknown[]) => {
  if (args.length === 1 && args[0] === "Warning: Image exceeded maximum allowed size and was removed.") images = true;
};

const { getDocument, OPS } = await import("pdfjs-dist/legacy/build/pdf.mjs");
const imageOps = new Set([
  OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintImageMaskXObject,
  OPS.paintImageXObjectRepeat, OPS.paintImageMaskXObjectRepeat,
  OPS.paintImageMaskXObjectGroup, OPS.paintInlineImageXObjectGroup, OPS.paintSolidColorImageMask,
]);
const task = getDocument({ data: workerData as Uint8Array, verbosity: 1, maxImageSize: 0, disableFontFace: true, useSystemFonts: false, stopAtErrors: false });
try {
  const doc = await task.promise;
  if (doc.numPages > 2000) throw new Error("Too many pages");
  for (let number = 1; number <= doc.numPages && !images; number++) {
    const page = await doc.getPage(number);
    const operators = await page.getOperatorList();
    if (operators.fnArray.length > 200000) throw new Error("Too many operators");
    images ||= operators.fnArray.some((op) => imageOps.has(op));
    page.cleanup();
  }
} finally {
  await task.destroy();
}
parentPort!.postMessage(images);
