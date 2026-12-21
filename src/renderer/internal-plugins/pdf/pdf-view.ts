import type { App } from "../../app";
import type { TFile } from "../../types";
import { buildViewHeaderNavButtons, type View, type WorkspaceLeaf } from "../../workspace";
import {
  createPdfWorker, loadPdfJs,
  type PdfDocument, type PdfJsApi, type PdfPage, type PdfRenderTask, type PdfTextLayerInstance,
} from "./load-pdfjs";

export const PDF_VIEW_TYPE = "pdf";
const MIN_ZOOM = 0.25;
const MAX_ZOOM = 5;
const ZOOM_STEP = 1.2;

/** One page slot: sized up front so scrolling is stable, painted only when near the viewport. */
class PageSlot {
  readonly el = document.createElement("div");
  private canvas: HTMLCanvasElement | null = null;
  private textEl: HTMLElement | null = null;
  private task: PdfRenderTask | null = null;
  private textLayer: PdfTextLayerInstance | null = null;
  private renderedScale = 0;
  private token = 0;

  constructor(readonly pageNumber: number, private readonly page: PdfPage) {
    this.el.className = "pdf-page";
    this.el.dataset.page = String(pageNumber);
  }

  size(scale: number): void {
    const vp = this.page.getViewport({ scale });
    this.el.style.width = `${Math.floor(vp.width)}px`;
    this.el.style.height = `${Math.floor(vp.height)}px`;
    if (this.renderedScale !== scale) this.release();
  }

  async paint(api: PdfJsApi, scale: number): Promise<void> {
    if (this.renderedScale === scale) return;
    this.release();
    const token = ++this.token;
    const viewport = this.page.getViewport({ scale });
    const ratio = window.devicePixelRatio || 1;
    const canvas = document.createElement("canvas");
    canvas.width = Math.floor(viewport.width * ratio);
    canvas.height = Math.floor(viewport.height * ratio);
    canvas.style.width = `${Math.floor(viewport.width)}px`;
    canvas.style.height = `${Math.floor(viewport.height)}px`;
    const context = canvas.getContext("2d");
    if (!context) return;
    const task = this.page.render({
      canvasContext: context,
      viewport,
      transform: ratio === 1 ? undefined : [ratio, 0, 0, ratio, 0, 0],
    });
    this.task = task;
    try { await task.promise; } catch { return; } // cancelled by a newer paint/release
    if (token !== this.token) return;
    this.canvas = canvas;
    this.el.appendChild(canvas);

    const textEl = document.createElement("div");
    textEl.className = "pdf-text-layer";
    textEl.style.setProperty("--total-scale-factor", String(scale));
    this.el.appendChild(textEl);
    this.textEl = textEl;
    const layer = new api.TextLayer({ textContentSource: this.page.streamTextContent(), container: textEl, viewport });
    this.textLayer = layer;
    try { await layer.render(); } catch { /* selection layer is best-effort */ }
    if (token === this.token) this.renderedScale = scale;
  }

  release(): void {
    this.token++;
    this.task?.cancel();
    this.textLayer?.cancel();
    this.task = null;
    this.textLayer = null;
    this.canvas?.remove();
    this.textEl?.remove();
    this.canvas = null;
    this.textEl = null;
    this.renderedScale = 0;
    // Frees the 0×0 backing store promptly instead of waiting for GC.
    this.page.cleanup();
  }
}

/** Read-only, file-backed PDF tab (continuous scroll, zoom, page navigation, text selection). */
export class PdfView implements View {
  readonly viewType = PDF_VIEW_TYPE;
  readonly containerEl = document.createElement("div");
  file: TFile | null = null;

  private readonly titleEl = document.createElement("div");
  private readonly scrollEl = document.createElement("div");
  private readonly pagesEl = document.createElement("div");
  private readonly pageInput = document.createElement("input");
  private readonly pageCountEl = document.createElement("span");
  private readonly zoomLabel = document.createElement("span");
  private api: PdfJsApi | null = null;
  private doc: PdfDocument | null = null;
  private worker: { terminate(): void } | null = null;
  private slots: PageSlot[] = [];
  private observer: IntersectionObserver | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private visible = new Set<PageSlot>();
  private scale = 1;
  private fitWidth = true;
  private firstPageWidth = 612;
  private loadToken = 0;
  private closed = false;

  constructor(private readonly app: App, _leaf?: WorkspaceLeaf) {
    this.containerEl.className = "pdf-view";
    const header = document.createElement("div");
    header.className = "view-header";
    const left = document.createElement("div");
    left.className = "view-header-left";
    left.appendChild(buildViewHeaderNavButtons());
    const titleContainer = document.createElement("div");
    titleContainer.className = "view-header-title-container mod-at-start mod-fade mod-at-end";
    this.titleEl.className = "view-header-title";
    titleContainer.appendChild(this.titleEl);
    header.append(left, titleContainer);

    const toolbar = document.createElement("div");
    toolbar.className = "pdf-toolbar";
    const button = (label: string, text: string, onClick: () => void): HTMLButtonElement => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "pdf-toolbar-button";
      b.textContent = text;
      b.setAttribute("aria-label", label);
      b.addEventListener("click", onClick);
      return b;
    };
    this.pageInput.type = "number";
    this.pageInput.min = "1";
    this.pageInput.value = "1";
    this.pageInput.className = "pdf-page-input";
    this.pageInput.setAttribute("aria-label", "Page number");
    this.pageInput.addEventListener("change", () => this.goToPage(Number(this.pageInput.value)));
    this.pageCountEl.className = "pdf-page-count";
    this.zoomLabel.className = "pdf-zoom-label";
    toolbar.append(
      button("Previous page", "‹", () => this.goToPage(this.currentPage() - 1)),
      this.pageInput,
      this.pageCountEl,
      button("Next page", "›", () => this.goToPage(this.currentPage() + 1)),
      button("Zoom out", "−", () => this.setZoom(this.scale / ZOOM_STEP)),
      this.zoomLabel,
      button("Zoom in", "+", () => this.setZoom(this.scale * ZOOM_STEP)),
      button("Fit width", "Fit", () => { this.fitWidth = true; this.applyFit(); }),
    );

    this.scrollEl.className = "pdf-scroll";
    this.scrollEl.tabIndex = 0;
    this.pagesEl.className = "pdf-pages";
    this.scrollEl.appendChild(this.pagesEl);
    this.scrollEl.addEventListener("scroll", () => this.syncPageInput(), { passive: true });
    this.scrollEl.addEventListener("wheel", (e) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      this.setZoom(this.scale * (e.deltaY < 0 ? 1.1 : 1 / 1.1));
    }, { passive: false });
    this.containerEl.append(header, toolbar, this.scrollEl);
  }

  getDisplayText(): string { return this.file?.name ?? "PDF"; }
  getIcon(): string { return "file-text"; }
  getFile(): TFile | null { return this.file; }
  getState(): unknown { return this.file ? { file: this.file.path } : {}; }

  async setState(state: unknown): Promise<void> {
    const path = (state as { file?: unknown } | null)?.file;
    if (typeof path !== "string") return;
    const file = this.app.vault.getFileByPath(path);
    if (!file) { this.showMessage(`File not found: ${path}`); return; }
    await this.setFile(file);
  }

  async setFile(file: TFile): Promise<void> {
    const token = ++this.loadToken;
    this.file = file;
    this.titleEl.textContent = file.name;
    this.showMessage("Loading PDF…");
    try {
      const [api, bytes] = await Promise.all([loadPdfJs(), this.app.vault.readBinary(file)]);
      if (token !== this.loadToken || this.closed) return;
      this.teardownDocument();
      this.api = api;
      const worker = createPdfWorker(api);
      this.worker = worker;
      // pdf.js transfers the buffer to its worker; hand it a private copy.
      const task = api.getDocument({ data: new Uint8Array(bytes.slice(0)), worker: worker.worker });
      const doc = await task.promise;
      if (token !== this.loadToken || this.closed) { void doc.destroy(); worker.terminate(); return; }
      this.doc = doc;
      await this.buildPages(doc, token);
    } catch (error) {
      if (token !== this.loadToken) return;
      this.teardownDocument();
      this.showMessage(`Could not open PDF: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  onOpen(): void {}

  onClose(): void {
    this.closed = true;
    this.loadToken++;
    this.teardownDocument();
  }

  private showMessage(text: string): void {
    this.pagesEl.replaceChildren();
    const el = document.createElement("div");
    el.className = "pdf-message";
    el.textContent = text;
    this.pagesEl.appendChild(el);
    this.pageCountEl.textContent = "";
  }

  private teardownDocument(): void {
    this.observer?.disconnect();
    this.resizeObserver?.disconnect();
    this.observer = null;
    this.resizeObserver = null;
    this.visible.clear();
    for (const slot of this.slots) slot.release();
    this.slots = [];
    const doc = this.doc;
    this.doc = null;
    if (doc) void doc.destroy().catch(() => undefined);
    this.worker?.terminate();
    this.worker = null;
  }

  private async buildPages(doc: PdfDocument, token: number): Promise<void> {
    const pages = await Promise.all(Array.from({ length: doc.numPages }, (_, i) => doc.getPage(i + 1)));
    if (token !== this.loadToken || this.closed) return;
    this.firstPageWidth = pages[0]?.getViewport({ scale: 1 }).width ?? 612;
    this.slots = pages.map((page, i) => new PageSlot(i + 1, page));
    this.pagesEl.replaceChildren(...this.slots.map((s) => s.el));
    this.pageCountEl.textContent = `/ ${doc.numPages}`;
    this.pageInput.max = String(doc.numPages);

    this.observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        const slot = this.slots.find((s) => s.el === entry.target);
        if (!slot) continue;
        if (entry.isIntersecting) this.visible.add(slot); else { this.visible.delete(slot); slot.release(); }
      }
      this.paintVisible();
    }, { root: this.scrollEl, rootMargin: "100% 0px" });
    this.slots.forEach((s) => this.observer!.observe(s.el));

    this.resizeObserver = new ResizeObserver(() => { if (this.fitWidth) this.applyFit(); });
    this.resizeObserver.observe(this.scrollEl);
    this.fitWidth = true;
    this.applyFit();
  }

  private applyFit(): void {
    const available = this.scrollEl.clientWidth - 32;
    if (available <= 0 || !this.slots.length) return;
    this.applyScale(Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, available / this.firstPageWidth)));
  }

  private setZoom(scale: number): void {
    this.fitWidth = false;
    this.applyScale(Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, scale)));
  }

  private applyScale(scale: number): void {
    if (Math.abs(scale - this.scale) < 0.001 && this.slots[0]?.el.style.width) return;
    // Keep the reader on the same page across a zoom.
    const page = this.currentPage();
    this.scale = scale;
    this.zoomLabel.textContent = `${Math.round(scale * 100)}%`;
    for (const slot of this.slots) slot.size(scale);
    this.goToPage(page, false);
    this.paintVisible();
  }

  private paintVisible(): void {
    const api = this.api;
    if (!api) return;
    const scale = this.scale;
    for (const slot of this.visible) void slot.paint(api, scale);
  }

  private currentPage(): number {
    const top = this.scrollEl.scrollTop + this.scrollEl.clientHeight / 3;
    let current = 1;
    for (const slot of this.slots) {
      if (slot.el.offsetTop <= top) current = slot.pageNumber; else break;
    }
    return current;
  }

  private syncPageInput(): void {
    if (document.activeElement !== this.pageInput) this.pageInput.value = String(this.currentPage());
  }

  private goToPage(n: number, smooth = true): void {
    if (!this.slots.length || !Number.isFinite(n)) return;
    const slot = this.slots[Math.min(this.slots.length, Math.max(1, Math.round(n))) - 1];
    this.scrollEl.scrollTo({ top: slot.el.offsetTop - 8, behavior: smooth ? "smooth" : "auto" });
    this.pageInput.value = String(slot.pageNumber);
  }
}
