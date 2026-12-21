import type { App } from "../../app";
import { Plugin as GeodePlugin } from "../../plugin";
import type { PluginManifest } from "../../plugin-manifest";
import { PDF_VIEW_TYPE, PdfView } from "./pdf-view";

/**
 * PDF viewer, shipped as an internal plugin. Uses only the public plugin
 * surface a community plugin would: `registerView` for the tab and
 * `registerExtensions` so `app.openFile()` routes `.pdf` files to it.
 * pdf.js itself is a lazy chunk (see load-pdfjs.ts), never in cold start.
 */
export const PDF_PLUGIN_MANIFEST: PluginManifest = {
  id: "pdf-viewer",
  name: "PDF viewer",
  version: "1.0.0",
  minAppVersion: "0.1.0",
  description: "Opens PDF files in a tab with scrolling, zoom and text selection.",
  author: "Geode",
};

export class PdfPlugin extends GeodePlugin {
  constructor(app: App) {
    super(app, PDF_PLUGIN_MANIFEST);
  }

  onload(): void {
    this.registerView(PDF_VIEW_TYPE, (leaf) => new PdfView(this.app, leaf));
    this.app.registerFileExtensions(["pdf"], PDF_VIEW_TYPE);
    this.register(() => this.app.unregisterFileExtensions(["pdf"], PDF_VIEW_TYPE));
  }
}
