/**
 * Lazy-loaded pdf.js chunk — a separate esbuild entry (`dist/pdfjs.js`), for the
 * same reason as mermaid-entry.ts: the renderer is a single-outfile IIFE, so a
 * plain `import "pdfjs-dist"` in the renderer graph would put ~1MB in every cold
 * start. `internal-plugins/pdf/load-pdfjs.ts` injects this on first PDF open.
 * Nothing in the renderer graph may import this module directly.
 */
import * as pdfjsLib from "pdfjs-dist";

(globalThis as { pdfjsLib?: unknown }).pdfjsLib = pdfjsLib;
