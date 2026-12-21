/**
 * pdf.js worker, built as a *classic* script (`dist/pdf.worker.js`). Module
 * workers can't load from a file:// origin, so `load-pdfjs.ts` constructs a
 * classic `Worker` from this file and hands it to pdf.js as `workerPort`.
 */
import "pdfjs-dist/build/pdf.worker.mjs";
