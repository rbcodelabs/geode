/**
 * Lazy loader for pdf.js (see vendor/pdfjs-entry.ts). Same memoization contract
 * as `load-mermaid.ts`: concurrent callers share one load, success is cached,
 * failure clears the memo so a later open can retry.
 */

export interface PdfTextItem { str: string }
export interface PdfViewport { width: number; height: number; scale: number }
export interface PdfRenderTask { promise: Promise<void>; cancel(): void }
export interface PdfPage {
  getViewport(options: { scale: number }): PdfViewport;
  render(options: { canvasContext: CanvasRenderingContext2D; viewport: PdfViewport; transform?: number[] }): PdfRenderTask;
  streamTextContent(): unknown;
  cleanup(): void;
}
export interface PdfDocument {
  numPages: number;
  getPage(pageNumber: number): Promise<PdfPage>;
  destroy(): Promise<void>;
}
export interface PdfTextLayerInstance { render(): Promise<void>; cancel(): void }
export interface PdfJsApi {
  getDocument(options: { data: Uint8Array; worker?: unknown }): { promise: Promise<PdfDocument>; destroy(): Promise<void> };
  PDFWorker: new (options: { port: Worker }) => unknown;
  TextLayer: new (options: { textContentSource: unknown; container: HTMLElement; viewport: PdfViewport }) => PdfTextLayerInstance;
}

export function createPdfJsLoader(load: () => Promise<PdfJsApi>): () => Promise<PdfJsApi> {
  let pending: Promise<PdfJsApi> | null = null;
  return () => {
    if (pending) return pending;
    const attempt = load().catch((err) => {
      if (pending === attempt) pending = null;
      throw err;
    });
    pending = attempt;
    return attempt;
  };
}

/** Resolve a sibling of renderer.js, so dev checkouts and packaged apps both work. */
export function pdfAssetUrl(name: string, doc: Document = document): string {
  const renderer = doc.querySelector<HTMLScriptElement>('script[src*="renderer.js"]');
  const src = renderer?.getAttribute("src") ?? "../../dist/renderer.js";
  return src.replace(/renderer\.js(\?.*)?$/, name);
}

function injectPdfJs(): Promise<PdfJsApi> {
  return new Promise<PdfJsApi>((resolve, reject) => {
    const existing = (globalThis as { pdfjsLib?: PdfJsApi }).pdfjsLib;
    if (existing) { resolve(existing); return; }
    const script = document.createElement("script");
    script.src = pdfAssetUrl("pdfjs.js");
    script.addEventListener("load", () => {
      const api = (globalThis as { pdfjsLib?: PdfJsApi }).pdfjsLib;
      if (api) resolve(api);
      else reject(new Error("pdfjs.js loaded but did not define globalThis.pdfjsLib"));
    });
    script.addEventListener("error", () => {
      script.remove();
      reject(new Error(`Failed to load ${script.src}`));
    });
    document.head.appendChild(script);
  });
}

export const loadPdfJs: () => Promise<PdfJsApi> = createPdfJsLoader(injectPdfJs);

/** A fresh pdf.js worker wrapper per document, so closing a tab terminates its worker. */
export function createPdfWorker(api: PdfJsApi): { worker: unknown; terminate(): void } {
  const port = new Worker(pdfAssetUrl("pdf.worker.js"));
  return { worker: new api.PDFWorker({ port }), terminate: () => port.terminate() };
}
