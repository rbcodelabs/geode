import { nativeBackgroundVisibility, type BackgroundVisibility } from "../workspaces/background-visibility";
import { SourceOwnedNavigation, captureNavigationOrigin } from "../markdown/source-owned-navigation";
import { nativeRenderOwnership, ScopeCancelled, type RenderScope, type RenderToken, type RenderFailure, type PreparedRetirement } from "../workspaces/render-ownership";
import type { App } from "../app";
import { AUDIO_EXTENSIONS, FileSystemAdapter, IMAGE_EXTENSIONS, VIDEO_EXTENSIONS, type TFile } from "../types";
import { buildViewHeaderNavButtons, type View } from "../workspace";
import { parseCanvas, serializeCanvas, type CanvasDocument, type CanvasEdge, type CanvasNode, type CanvasSide, type CanvasTextNode } from "../canvas/canvas-data";
import { setIcon } from "../api/icons";
import { PromptModal, SuggestModal } from "../modals/modals";
import { loadEmbedBlobUrl, resolveEmbed, type EmbedKind } from "../markdown/embed";
import { isValidVaultFileDragPath, VAULT_FILE_DRAG_MIME } from "../file-drag";
import { CanvasTouchGesture } from "../canvas/touch-gesture";
import { resolveBoardTitle } from "../canvas/board-title";
import { ArtifactCanvasLodPool, type ArtifactLodWebview } from "../canvas/artifact-lod-pool";

const MIN_WIDTH = 80;
const MIN_HEIGHT = 50;
const MIN_SCALE = 0.05;
const MAX_SCALE = 4;
const DEFAULT_PAN: Point = { x: 80, y: 80 };
const TEXT_NODE_WIDTH = 250;
const TEXT_NODE_HEIGHT = 140;
const NOTE_NODE_WIDTH = 360;
const NOTE_NODE_HEIGHT = 280;
const LINK_NODE_WIDTH = 360;
const LINK_NODE_HEIGHT = 180;
const GROUP_PADDING = 40;
const DEFAULT_GROUP_WIDTH = 400;
const DEFAULT_GROUP_HEIGHT = 300;
const ALIGNMENT_SNAP_TOLERANCE_PX = 6;
const HISTORY_LIMIT = 100;
const INVALID_MARKDOWN_FILE_NAME = /[\\/:#|^\[\]]/;

type Point = { x: number; y: number };
type Bounds = { left: number; top: number; right: number; bottom: number };
type ResizeDirection = CanvasSide | "southeast";
type ResizeStart = Point & { pointerX: number; pointerY: number; width: number; height: number };
type SwappableFileKind = "note" | "image" | "audio" | "video";
type NodeActionCapability =
  | { kind: "text"; signature: "text" }
  | { kind: "swap"; signature: string; fileKind: SwappableFileKind }
  | { kind: "external"; signature: string; url: string }
  | { kind: "generic"; signature: string };

interface ConnectionPreview {
  document: CanvasDocument;
  file: TFile | null;
  filePath: string | null;
  vault: App["vault"];
  vaultRoot: string;
  bytes: string;
  edge?: CanvasEdge;
  node: CanvasNode;
  preview: Element;
  parent: Element;
  cancel: () => void;
  dispose: () => void;
  finished: boolean;
}
interface PreviewCloseIntent { preview: ConnectionPreview | null; document: CanvasDocument; file: TFile | null; filePath: string | null; vault: App["vault"]; vaultRoot: string; bytes: string }

interface NativeEditorReveal {
  table: HTMLElement; cell: HTMLElement; node: CanvasNode; nodeElement: HTMLElement; version: number;
  file: TFile | null; path: string | undefined; vault: App["vault"]; vaultRoot: string; scope: RenderScope; token: RenderToken;
  canvasScope: RenderScope; pan: Point; scale: number;
}

/** Screen-space movement only; hidden ancestor scrolling is never a camera substitute. */
function nativeEditorVerticalReveal(input: HTMLElement, surface: HTMLElement, viewport: HTMLElement): number | null {
  const rect = input.getBoundingClientRect(), visible = surface.getBoundingClientRect();
  const bounds = { left: Math.max(0, visible.left), top: Math.max(0, visible.top), right: Math.min(innerWidth, visible.right), bottom: Math.min(innerHeight, visible.bottom) };
  for (let parent = input.parentElement; parent; parent = parent.parentElement) {
    const style = getComputedStyle(parent), clip = parent.getBoundingClientRect();
    // The viewport's descendants move with the input: camera movement cannot
    // repair clipping inside them, and their old screen bounds are not fixed.
    if (viewport.contains(parent)) {
      if ((style.overflowX !== "visible" && (rect.left < clip.left || rect.right > clip.right)) || (style.overflowY !== "visible" && (rect.top < clip.top || rect.bottom > clip.bottom))) return null;
      continue;
    }
    if (style.overflowX !== "visible") { bounds.left = Math.max(bounds.left, clip.left); bounds.right = Math.min(bounds.right, clip.right); }
    if (style.overflowY !== "visible") { bounds.top = Math.max(bounds.top, clip.top); bounds.bottom = Math.min(bounds.bottom, clip.bottom); }
  }
  if (![rect.left, rect.top, rect.right, rect.bottom, ...Object.values(bounds)].every(Number.isFinite) || rect.width <= 0 || rect.height <= 0 || rect.left < bounds.left || rect.right > bounds.right) return null;
  const controls = [...surface.querySelectorAll<HTMLElement>(".canvas-toolbar, .canvas-controls, .canvas-selection-controls")]
    .filter(control => control.closest(".canvas-surface") === surface && getComputedStyle(control).visibility !== "hidden")
    .map(control => control.getBoundingClientRect()).filter(control => control.width > 0 && control.height > 0 && control.left < rect.right && control.right > rect.left);
  // A comfortable margin is a repair target, never a reason to move an
  // already exposed editor or disturb an otherwise stable camera.
  if (rect.top >= bounds.top && rect.bottom <= bounds.bottom && controls.every(control => rect.bottom <= control.top || rect.top >= control.bottom)) return 0;
  const margin = 8, minimum = bounds.top + margin - rect.top, maximum = bounds.bottom - margin - rect.bottom;
  if (minimum > maximum) return null;
  const candidates = [0, minimum, maximum, ...controls.flatMap(control => [control.top - margin - rect.bottom, control.bottom + margin - rect.top])];
  return candidates.filter(delta => Number.isFinite(delta) && delta >= minimum && delta <= maximum && controls.every(control => rect.bottom + delta <= control.top - margin || rect.top + delta >= control.bottom + margin))
    .sort((left, right) => Math.abs(left) - Math.abs(right))[0] ?? null;
}

function normalizeWebUrl(raw: string): string | null {
  try {
    const url = new URL(raw.trim());
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

function normalizeDroppedWebUrl(transfer: DataTransfer): string | null {
  if (transfer.types.includes("text/uri-list")) {
    for (const rawLine of transfer.getData("text/uri-list").split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith("#")) continue;
      const canonical = normalizeWebUrl(line);
      if (canonical) return canonical;
    }
  }
  if (!transfer.types.includes("text/plain")) return null;
  const plain = transfer.getData("text/plain").trim();
  return plain && !/[\r\n]/.test(plain) ? normalizeWebUrl(plain) : null;
}

function isSwappableFileKind(kind: EmbedKind): kind is SwappableFileKind {
  return kind === "note" || kind === "image" || kind === "audio" || kind === "video";
}

class CanvasFileSuggestModal extends SuggestModal<TFile> {
  constructor(
    app: App,
    private readonly files: TFile[],
    placeholder: string,
    private readonly choose: (file: TFile) => void,
  ) {
    super(app);
    this.inputEl.placeholder = placeholder;
  }

  getItems(): TFile[] { return this.files; }
  getItemText(file: TFile): string { return file.path; }
  onChooseItem(file: TFile): void { this.choose(file); }
}

export class CanvasView implements View {
  readonly viewType = "canvas";
  readonly containerEl: HTMLElement;
  file: TFile | null = null;

  private readonly titleEl: HTMLElement;
  /** "<artifact title> (board)" for a Design Canvas board.canvas; null for ordinary canvases. */
  private displayTitle: string | null = null;
  private readonly surfaceEl: HTMLElement;
  private readonly viewportEl: HTMLElement;
  private document: CanvasDocument = { nodes: [], edges: [] };
  private readonly selectedIds = new Set<string>();
  private readonly selectedEdgeIds = new Set<string>();
  private pan: Point = { ...DEFAULT_PAN };
  private scale = 1;
  private spacePressed = false;
  private lastKnownText: string | null = null;
  private pendingKnownText: string | null = null;
  private persistQueue: Promise<void> = Promise.resolve();
  private vaultSwitching = false;
  private persistRequestedWhileSuspended = false;
  private readonly undoStack: string[] = [];
  private readonly redoStack: string[] = [];
  private readonly objectUrls = new Set<string>();
  private readonly markdownContentEls = new Set<HTMLElement>();
  private readonly pendingConversions = new Map<string, string>();
  private readonly pendingConversionNames = new Map<string, string>();
  private pendingHistory: "undo" | "redo" | null = null;
  private renderVersion = 0;
  private readonly nodePresentations = new Map<string, { node: CanvasNode; signature: string; el: HTMLElement; version: number; colorKey?: string }>();
  private readonly presentationUrls = new Map<HTMLElement, Set<string>>();
  private edgesEl: SVGSVGElement | null = null;
  private readonly edgeElements = new Map<string, { signature: string; els: Element[] }>();
  private edgeOrderKey = "";
  private presentationChangeInProgress = false;
  private presentationRetirementFailed = false;
  private conflictGeneration = 0;
  private historyInProgress = false;
  private historyPriorInert: boolean | null = null;
  private readonly geometryGestures = new Set<() => void>();
  private selectionControlsEl: HTMLElement | null = null;
  private colorPaletteEl: HTMLElement | null = null;
  private edgeLabelEditorEl: HTMLInputElement | null = null;
  private edgeLabelEditorCancel: (() => void) | null = null;
  private recoveryError: string | null = null;
  private recoveryAlert: HTMLElement | null = null;
  private loadGeneration = 0;
  private suppressReconcileModify = false;
  private conflictReadOnly = false;
  private transientGestureCancel: (() => void) | null = null;
  private connectionPreview: ConnectionPreview | null = null;
  private readonly previewCloseIntents = new WeakMap<object, PreviewCloseIntent>();
  private readonly saveStatusEl: HTMLElement;
  private readonly touchGesture: CanvasTouchGesture;
  private readonly artifactLodPool: ArtifactCanvasLodPool;
  private readonly capturedTouchPointers = new Set<number>();
  private touchDragSnapshot: { id: string; x: number; y: number } | null = null;
  private readonly touchCleanups: Array<() => void> = [];

  readonly renderOwner: RenderScope;
  readonly sourceNavigation: SourceOwnedNavigation;
  readonly backgroundVisibility: BackgroundVisibility;
  constructor(private app: App, parentOwner?: RenderScope, sourceNavigation?: SourceOwnedNavigation, backgroundVisibility?: BackgroundVisibility) {
    const options = { writer: this, preflightClose: (context?: object) => this.assertCloseReady(context), prepareClose: (context?: object) => this.prepareClose(context), failureKey: "canvas-save", close: () => this.closeNative(), resume: () => { if (this.file && this.recoveryError === null && !this.connectionPreview) this.render(); }, recover: (failures: readonly RenderFailure[]) => this.recoverNativeWrites(failures) };
    this.renderOwner = parentOwner ? parentOwner.child(options) : nativeRenderOwnership(app).create(this, options);
    this.sourceNavigation = sourceNavigation ?? new SourceOwnedNavigation({
      capture: () => {
        const leaf = app.workspace.findLeafForView(this), file = this.file, vault = app.vault, root = vault.root, generation = this.loadGeneration;
        if (!leaf) throw new ScopeCancelled();
        return () => {
          if (app.workspace.findLeafForView(this) !== leaf || leaf.view !== this || this.file !== file || app.vault !== vault || vault.root !== root || this.loadGeneration !== generation) throw new ScopeCancelled();
        };
      },
      preflight: () => this.renderOwner.assertRetirementReady(),
      execute: (request, validate) => {
        const leaf = app.workspace.findLeafForView(this); if (!leaf) throw new ScopeCancelled();
        return app.navigateFromSource(request, leaf, validate);
      },
      notify: message => app.notify(message),
    });
    this.backgroundVisibility = backgroundVisibility ?? nativeBackgroundVisibility(app, this, () => [this.document, this.conflictGeneration]);
    this.containerEl = document.createElement("div");
    this.containerEl.className = "canvas-view";

    const header = document.createElement("div");
    header.className = "view-header";
    const left = document.createElement("div");
    left.className = "view-header-left";
    left.appendChild(buildViewHeaderNavButtons());
    this.titleEl = document.createElement("div");
    this.titleEl.className = "view-header-title";
    header.append(left, this.titleEl);

    this.surfaceEl = document.createElement("div");
    this.surfaceEl.className = "canvas-surface";
    this.surfaceEl.tabIndex = 0;
    this.viewportEl = document.createElement("div");
    this.viewportEl.className = "canvas-viewport";
    this.surfaceEl.appendChild(this.viewportEl);
    this.surfaceEl.appendChild(this.buildCameraControls());
    this.surfaceEl.appendChild(this.buildCanvasToolbar());
    this.saveStatusEl = document.createElement("div");
    this.saveStatusEl.className = "canvas-save-status";
    this.saveStatusEl.setAttribute("role", "status");
    this.saveStatusEl.setAttribute("aria-live", "polite");
    this.surfaceEl.appendChild(this.saveStatusEl);
    this.touchGesture = new CanvasTouchGesture({
      hitTest: (x, y) => this.touchNodeAt(x, y),
      canDrag: (id) => this.selectedIds.has(id),
      select: (id) => this.selectTouchNode(id),
      beginNodeDrag: (id) => this.beginTouchNodeDrag(id),
      moveNode: (id, dx, dy) => this.moveTouchNode(id, dx, dy),
      commitNode: () => this.commitTouchNodeDrag(),
      rollbackNode: () => this.rollbackTouchNodeDrag(),
      pan: (dx, dy) => { this.pan.x += dx; this.pan.y += dy; this.updateTransform(); },
      zoom: (factor, x, y) => this.zoomAt(factor, { x, y }),
    });
    this.artifactLodPool = new ArtifactCanvasLodPool({
      registerArtifact: (root) => window.geode.registerArtifact(root),
      unregisterArtifact: (registrationId) => window.geode.unregisterArtifact(registrationId),
      getArtifactState: (registrationId) => window.geode.getArtifactState(registrationId),
      captureThumbnail: (root, options) => window.geode.captureArtifactThumbnail(root, options),
      createWebview: () => document.createElement("webview") as unknown as ArtifactLodWebview,
      createObjectUrl: (blob) => URL.createObjectURL(blob),
      revokeObjectUrl: (url) => URL.revokeObjectURL(url),
    });
    this.containerEl.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && this.artifactLodPool.interactingNodeId) {
        event.preventDefault();
        event.stopPropagation();
        this.artifactLodPool.exitInteract();
      }
    });
    this.installCameraControls();
    this.installTouchControls();
    this.containerEl.append(header, this.surfaceEl);
    this.updateTransform();
  }

  getDisplayText(): string { return this.displayTitle ?? this.file?.basename ?? "Canvas"; }
  getIcon(): string { return "layout-dashboard"; }
  getFile(): TFile | null { return this.file; }
  /**
   * View-state identity, matching `BaseView`: the `.canvas` path. Lets the
   * workspace's Obsidian-compatible `setViewState({ type: "canvas", state:
   * { file } })` (and a plugin's `host.openView`) open a board in place.
   */
  getState(): { file: string | null } { return { file: this.file?.path ?? null }; }

  /**
   * Restore from `getState()` / a plugin-supplied `{ file }`. Tolerant like
   * `BaseView.setState`: a missing or non-canvas file leaves the view empty
   * rather than throwing out of `setViewState`.
   */
  async setState(state: unknown): Promise<void> {
    const filePath = (state as { file?: unknown } | null)?.file;
    if (typeof filePath !== "string") return;
    const file = this.app.vault.getFileByPath(filePath);
    if (!file || file.extension !== "canvas") return;
    await this.setFile(file);
  }
  getText(): string { return serializeCanvas(this.document); }
  getLastKnownText(): string { return this.lastKnownText ?? ""; }
  hasUnacknowledgedChanges(): boolean {
    return this.pendingKnownText !== null || this.touchDragSnapshot !== null || !this.matchesLastKnownDocument();
  }

  private matchesLastKnownDocument(): boolean {
    if (this.lastKnownText === null) return false;
    try {
      return this.getText() === serializeCanvas(parseCanvas(this.lastKnownText));
    } catch {
      return false;
    }
  }

  setFile(file: TFile, requireValid = false): Promise<void> {
    return this.renderOwner ? this.renderOwner.run(token => this.setFileNative(file, requireValid, token)) : this.setFileNative(file, requireValid);
  }

  private async setFileNative(file: TFile, requireValid: boolean, token?: RenderToken): Promise<void> {
    await this.persistQueue;
    token?.check();
    const text = await this.app.vault.read(file);
    token?.check();
    // Navigation is transactional: validate before changing the live file,
    // title, recovery state, or history owned by this view.
    if (requireValid) parseCanvas(text);
    const boardTitle = await resolveBoardTitle(file, this.app.vault);
    token?.check();
    const changed = await this.changePresentations(this.document.nodes, () => {
      token?.check();
      this.file = file;
      this.conflictReadOnly = false;
      this.surfaceEl.inert = false;
      this.lastKnownText = null;
      this.displayTitle = boardTitle;
      this.titleEl.textContent = boardTitle ?? file.basename;
      if (this.containerEl.classList.contains("canvas-embed-view")) this.containerEl.dataset.canvasPath = file.path;
      this.applyLoadedText(text, true);
    });
    if (!changed) throw new Error("Finish or recover the embedded Canvas editor before switching files.");
    if (boardTitle) this.app.workspace?.findLeafForView?.(this)?.updateHeader();
  }

  /** Mount the real Canvas surface without its normal workspace-tab header. */
  markEmbedded(): void {
    this.containerEl.classList.add("canvas-embed-view");
    const header = this.containerEl.querySelector<HTMLElement>(":scope > .view-header");
    if (header) header.style.display = "none";
    if (this.file) this.containerEl.dataset.canvasPath = this.file.path;
  }

  onOpen(): void { this.app.vault.on("modify", this.onVaultModify); }
  onClose(): Promise<void> {
    if (!this.renderOwner) return this.closeNative();
    const context = {};
    this.previewCloseIntents.set(context, { preview: this.connectionPreview, document: this.document, file: this.file, filePath: this.file?.path ?? null, vault: this.app.vault, vaultRoot: this.app.vault.root, bytes: this.getText() });
    const closing = this.renderOwner.close(context);
    void closing.finally(() => this.previewCloseIntents.delete(context)).catch(() => {});
    return closing;
  }

  /** Internal implicit replacement/disposal retains strict retirement guards. */
  closeImplicitly(): Promise<void> { return this.renderOwner.close(); }

  private assertCloseReady(context?: object): void {
    const intent = context && this.previewCloseIntents.get(context);
    if (!intent) { this.assertWorkspaceLoadReady(); return; }
    if (this.document !== intent.document || this.file !== intent.file || (this.file?.path ?? null) !== intent.filePath || this.app.vault !== intent.vault || this.app.vault.root !== intent.vaultRoot || this.getText() !== intent.bytes) throw new Error("Canvas preview changed during close.");
    const record = intent.preview;
    if (record) {
      if (record.document !== this.document || record.file !== this.file || record.filePath !== (this.file?.path ?? null) || record.vault !== this.app.vault || record.vaultRoot !== this.app.vault.root || record.bytes !== this.getText() ||
          this.document.nodes.find(node => node.id === record.node.id) !== record.node ||
          (record.edge && this.document.edges.find(edge => edge.id === record.edge!.id) !== record.edge)) throw new Error("Canvas preview model changed during close.");
      if (record.finished) {
        if (this.connectionPreview || this.transientGestureCancel || record.preview.parentElement) throw new Error("Canvas preview changed after retirement.");
      } else if (this.connectionPreview !== record || this.transientGestureCancel !== record.cancel || record.preview.parentElement !== record.parent || this.viewportEl.querySelector(".canvas-edges") !== record.parent) throw new Error("Canvas preview changed during close.");
    }
    this.assertNativeCloseReady(record && !record.finished ? record.cancel : undefined);
  }

  private async prepareClose(context?: object): Promise<void> {
    this.assertCloseReady(context);
    const record = context && this.previewCloseIntents.get(context)?.preview;
    if (record && !record.finished) record.dispose();
    await this.settleWorkspaceLoad();
  }

  onReveal(): void { this.backgroundVisibility?.reveal(); }

  private async closeNative(): Promise<void> {
    this.backgroundVisibility?.reveal();
    this.cancelTouchGesture();
    this.cancelTransientGesture();
    await this.persistQueue;
    this.app.vault.off("modify", this.onVaultModify);
    this.loadGeneration += 1;
    this.edgeLabelEditorCancel?.();
    this.renderVersion += 1;
    this.nodePresentations.clear();
    this.edgesEl = null;
    this.disposeMarkdownContents();
    this.revokeObjectUrls();
    await this.artifactLodPool?.dispose();
    for (const cleanup of this.touchCleanups.splice(0)) cleanup();
  }

  private readonly onVaultModify = async (file?: TFile) => {
    if (!file || file.path !== this.file?.path) return;
    if (this.suppressReconcileModify) {
      this.suppressReconcileModify = false;
      return;
    }
    if (!nativeRenderOwnership(this.app).admissionOpen) return;
    await this.reloadFromFile(true);
  };

  async acceptExternalText(text: string): Promise<void> {
    if (!await this.load(text, true)) throw new Error("Finish or recover the embedded Canvas editor before accepting external changes.");
    this.suppressReconcileModify = true;
  }

  presentConflict(externalText: string | null, conflictPath: string | null, recoveryOnly: boolean, _recoveryTier?: "memory" | "device"): void {
    const generation = ++this.conflictGeneration;
    this.conflictReadOnly = true;
    this.persistRequestedWhileSuspended = false;
    void this.prepareConflictPresentation(externalText, generation);
    this.containerEl.querySelector(".canvas-conflict-state")?.remove();
    const state = document.createElement("div");
    state.className = "canvas-conflict-state";
    state.setAttribute("role", "status");
    state.textContent = recoveryOnly
      ? "Local Canvas changes are retained for recovery."
      : "External and local Canvas changes were both preserved.";
    if (conflictPath) {
      const open = document.createElement("button");
      open.type = "button";
      // Explicit recovery remains available even when ordinary owner retirement is refused.
      open.textContent = "Open local conflict copy";
      open.addEventListener("click", () => {
        const file = this.app.vault.getFileByPath(conflictPath);
        if (file) void this.app.openFile(file, true);
      });
      state.appendChild(open);
    }
    this.containerEl.appendChild(state);
    this.containerEl.dataset.canvasConflictPath = conflictPath ?? "recovery";
  }

  private async prepareConflictPresentation(externalText: string | null, generation: number): Promise<void> {
    if (externalText !== null) {
      if (await this.load(externalText, true, () => generation === this.conflictGeneration) && generation === this.conflictGeneration) { this.conflictReadOnly = false; this.surfaceEl.inert = false; }
      return;
    }
    if (this.presentationChangeInProgress || this.presentationRetirementFailed || this.historyInProgress || this.geometryGestures.size || this.transientGestureCancel || this.touchDragSnapshot || this.touchGesture.pointerIds().length) {
      this.app.notify("Finish or recover the Canvas presentation change before locking its controls."); return;
    }
    const file = this.file; const model = this.document;
    let retirement: PreparedRetirement | undefined;
    try {
      const contents = [...this.markdownContentEls];
      for (const presentation of this.nodePresentations.values()) if (presentation.el.querySelector(".canvas-node-text-editor")) throw new Error("Finish or cancel the Canvas text draft before locking its controls.");
      this.app.markdownRenderer.preflightDisposal(contents);
      this.presentationChangeInProgress = true;
      retirement = await this.app.markdownRenderer.prepareDisposal(contents);
      if (this.file !== file || this.document !== model || generation !== this.conflictGeneration) throw new Error("Canvas changed while its conflict state was preparing.");
      // This path keeps the projection: preparation proves it is safe to make
      // read-only, and abort releases the temporary ownership freeze.
      retirement.abort(); retirement = undefined;
      this.surfaceEl.inert = true;
    } catch (error) {
      retirement?.abort();
      this.app.notify(error instanceof Error ? error.message : String(error));
    } finally { this.presentationChangeInProgress = false; }
  }

  private async reloadFromFile(resetHistory = false): Promise<void> {
    const reload = (token?: RenderToken) => this.reloadNative(resetHistory, token);
    try { await (this.renderOwner ? this.renderOwner.run(reload) : reload()); }
    catch (error) { if (!(error instanceof ScopeCancelled)) throw error; }
  }

  private async reloadNative(resetHistory: boolean, token?: RenderToken): Promise<void> {
    const file = this.file;
    if (!file) return;
    const cached = this.app.vault.getCachedContent(file.path);
    if (cached !== undefined && cached === this.lastKnownText) return;
    const generation = ++this.loadGeneration;
    const text = await this.app.vault.read(file); token?.check();
    if (generation !== this.loadGeneration || file !== this.file || text === (this.pendingKnownText ?? this.lastKnownText)) return;
    await this.load(text, resetHistory);
  }

  private load(text: string, resetHistory = false, current: () => boolean = () => true): Promise<boolean> {
    return this.changePresentations(this.document.nodes, () => this.applyLoadedText(text, resetHistory), current);
  }

  private applyLoadedText(text: string, resetHistory: boolean): void {
    let parsed: CanvasDocument;
    try { parsed = parseCanvas(text); }
    catch (error) {
      this.lastKnownText = text;
      if (resetHistory) this.clearHistory();
      this.enterRecoveryMode((error as Error).message); return;
    }
    this.lastKnownText = text;
    if (resetHistory) this.clearHistory();
    this.document = parsed;
    this.recoveryError = null;
    this.containerEl.classList.remove("has-error");
    this.recoveryAlert?.remove(); this.recoveryAlert = null;
    this.render();
  }

  private enterRecoveryMode(detail: string): void {
    this.recoveryError = detail;
    this.containerEl.classList.add("has-error");
    this.document = { nodes: [], edges: [] };
    this.selectedIds.clear();
    this.selectedEdgeIds.clear();
    this.spacePressed = false;
    this.edgeLabelEditorCancel?.();
    this.renderVersion += 1;
    this.nodePresentations.clear();
    this.edgesEl = null;
    this.disposeMarkdownContents();
    this.revokeObjectUrls();
    void this.artifactLodPool?.dispose();
    this.selectionControlsEl?.remove();
    this.selectionControlsEl = null;
    this.colorPaletteEl?.remove();
    this.colorPaletteEl = null;
    this.viewportEl.replaceChildren();

    const error = document.createElement("div");
    error.className = "canvas-error";
    this.recoveryAlert = error;
    error.setAttribute("role", "alert");
    const title = document.createElement("div");
    title.className = "canvas-error-title";
    title.textContent = "Could not open canvas.";
    const message = document.createElement("div");
    message.className = "canvas-error-message";
    message.textContent = detail;
    const retry = document.createElement("button");
    retry.type = "button";
    retry.className = "canvas-error-retry";
    retry.textContent = "Retry";
    retry.addEventListener("click", () => { void this.reloadFromFile(true); });
    error.append(title, message, retry);
    this.viewportEl.appendChild(error);
  }

  /** Refusal and preparation precede authoritative model, history and DOM changes. */
  private interactionBlocked(): boolean {
    return this.recoveryError !== null || this.presentationChangeInProgress || this.historyInProgress || this.presentationRetirementFailed || this.conflictReadOnly || this.vaultSwitching || !!this.renderOwner && !this.renderOwner.admissionAllowed;
  }

  private async changePresentations(nodes: readonly CanvasNode[], change: () => void, current: () => boolean = () => true): Promise<boolean> {
    if (this.presentationChangeInProgress || this.presentationRetirementFailed || this.historyInProgress || this.geometryGestures.size || this.transientGestureCancel || this.touchDragSnapshot || this.touchGesture.pointerIds().length || this.renderOwner && !this.renderOwner.admissionAllowed) {
      this.app.notify("Finish the current Canvas operation before changing cards."); return false;
    }
    const wrappers = nodes.flatMap(node => { const entry = this.nodePresentations.get(node.id); return entry ? [entry.el] : []; });
    const contents = [...this.markdownContentEls].filter(content => wrappers.some(wrapper => wrapper.contains(content)));
    const file = this.file; const model = this.document;
    const snapshot = serializeCanvas(model);
    const selection = JSON.stringify([[...this.selectedIds], [...this.selectedEdgeIds]]);
    const conflict = this.conflictGeneration;
    const isCurrent = () => current() && conflict === this.conflictGeneration && this.file === file && this.document === model && serializeCanvas(model) === snapshot && JSON.stringify([[...this.selectedIds], [...this.selectedEdgeIds]]) === selection && (!this.renderOwner || this.renderOwner.admissionAllowed) && !this.geometryGestures.size && !this.transientGestureCancel && !this.touchDragSnapshot && !this.touchGesture.pointerIds().length;
    let retirement: PreparedRetirement | undefined;
    const interaction = wrappers.map(el => ({ el, inert: el.inert }));
    try {
      for (const wrapper of wrappers) if (wrapper.querySelector(".canvas-node-text-editor")) throw new Error("Finish or cancel the Canvas text draft before changing cards.");
      this.app.markdownRenderer.preflightDisposal(contents);
      this.presentationChangeInProgress = true;
      for (const { el } of interaction) el.inert = true;
      retirement = await this.app.markdownRenderer.prepareDisposal(contents);
      if (!isCurrent()) {
        retirement.abort(); throw new Error("Canvas changed while its embedded cards were preparing. Retry the action.");
      }
      await retirement.commit();
      if (!isCurrent()) throw new Error("The Canvas action was superseded during teardown. Its previous model is retained.");
      for (const node of nodes) {
        const presentation = this.nodePresentations.get(node.id);
        if (presentation) presentation.signature = "retired-projection";
      }
      for (const content of contents) this.markdownContentEls.delete(content);
      for (const { el, inert } of interaction) el.inert = inert;
      this.presentationChangeInProgress = false;
      change();
      return true;
    } catch (error) {
      if (!retirement?.destructionStarted) {
        retirement?.abort();
        for (const { el, inert } of interaction) el.inert = inert;
      } else {
        this.presentationRetirementFailed = true;
        this.setSaveStatus("Canvas card teardown failed. Its state is retained; recover it before changing this Canvas.", true, false);
      }
      this.app.notify(error instanceof Error ? error.message : String(error));
      return false;
    } finally { this.presentationChangeInProgress = false; }
  }

  private render(): void {
    if (this.recoveryError !== null || this.presentationChangeInProgress || this.presentationRetirementFailed || this.renderOwner && !this.renderOwner.admissionAllowed) return;
    this.edgeLabelEditorCancel?.();
    const version = ++this.renderVersion;
    // Keep unchanged wrappers connected: moving them through a fragment or
    // appending them again can blur an embedded native editor.
    const nodesById = new Map(this.document.nodes.map(node => [node.id, node]));
    for (const [id, presentation] of this.nodePresentations) {
      const node = nodesById.get(id);
      if (node === presentation.node && this.presentationSignature(node) === presentation.signature) continue;
      this.retirePresentation(presentation.el);
      this.nodePresentations.delete(id);
    }
    this.syncEdgesLayer();
    for (const [index, node] of this.document.nodes.entries()) {
      let presentation = this.nodePresentations.get(node.id);
      if (!presentation) {
        const el = this.renderNode(node, version);
        presentation = { node, signature: this.presentationSignature(node), el, version };
        this.nodePresentations.set(node.id, presentation);
        this.viewportEl.appendChild(el);
      }
      const el = presentation.el;
      // Write only what changed: every write on an unchanged card is a DOM
      // mutation the compositor can repaint (visible as flicker during a drag).
      const geometry = { left: `${node.x}px`, top: `${node.y}px`, width: `${node.width}px`, height: `${node.height}px`, zIndex: String(index + 1) };
      for (const key of Object.keys(geometry) as Array<keyof typeof geometry>) if (el.style[key] !== geometry[key]) el.style[key] = geometry[key];
      if (el.dataset.width !== String(node.width)) el.dataset.width = String(node.width);
      if (el.dataset.height !== String(node.height)) el.dataset.height = String(node.height);
      const artboardDims = typeof el.querySelector === "function" ? el.querySelector<HTMLElement>(".canvas-artboard-dims") : null;
      if (artboardDims) {
        const dimsText = `${Math.round(node.width)}×${Math.round(node.height)}`;
        if (artboardDims.textContent !== dimsText) artboardDims.textContent = dimsText;
        this.artifactLodPool?.updateNodeSize(node.id, node.width, node.height);
      }
      el.classList.toggle("is-selected", this.selectedIds.has(node.id));
      // Colour attributes are only rewritten when the node's colour changed.
      const colorKey = node.color ?? "";
      if (presentation.colorKey !== colorKey) {
        presentation.colorKey = colorKey;
        delete el.dataset.canvasColor;
        el.style.removeProperty("--canvas-node-color");
        if (node.color && /^[1-6]$/.test(node.color)) el.dataset.canvasColor = node.color;
        else if (node.color) el.style.setProperty("--canvas-node-color", node.color);
      }
    }
    this.updateSelectionControls();
  }

  private captureNodeNavigationOrigin(node: CanvasNode, element: HTMLElement, version: number): () => () => void {
    return () => {
      const currentScope = captureNavigationOrigin(this.renderOwner)(), signature = this.presentationSignature(node);
      const validate = () => {
        currentScope();
        const presentation = this.nodePresentations.get(node.id);
        if (!this.document.nodes.includes(node) || this.presentationSignature(node) !== signature || presentation?.node !== node ||
          presentation.signature !== signature || presentation.version !== version || presentation.el !== element || !this.isLiveNodeRender(version, element)) throw new ScopeCancelled();
      };
      validate(); return validate;
    };
  }

  private presentationSignature(node: CanvasNode): string {
    const { x, y, width, height, color, ...source } = node;
    return JSON.stringify([this.file?.path ?? "", source]);
  }

  private retirePresentation(el: HTMLElement): void {
    for (const content of this.markdownContentEls) {
      if (!el.contains(content)) continue;
      this.app.markdownRenderer.dispose(content);
      this.markdownContentEls.delete(content);
    }
    for (const url of this.presentationUrls.get(el) ?? []) {
      URL.revokeObjectURL(url);
      this.objectUrls.delete(url);
    }
    this.presentationUrls.delete(el);
    if (el.dataset?.nodeId) this.artifactLodPool?.removeNode(el.dataset.nodeId);
    el.remove();
  }

  private retainPresentationUrl(el: Element, url: string): void {
    this.objectUrls.add(url);
    for (const presentation of this.nodePresentations.values()) {
      if (!presentation.el.contains(el)) continue;
      let urls = this.presentationUrls.get(presentation.el);
      if (!urls) this.presentationUrls.set(presentation.el, urls = new Set());
      urls.add(url);
      break;
    }
  }

  /**
   * Keep one edges svg (with its marker defs) across renders and rebuild only
   * the edges whose rendered inputs changed. Recreating the whole layer on
   * every pointermove of a node drag churned the DOM of every other card.
   */
  private syncEdgesLayer(): void {
    let svg = this.edgesEl;
    if (!svg || svg.parentNode !== this.viewportEl) {
      svg?.remove();
      svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.classList.add("canvas-edges");
      svg.setAttribute("viewBox", "-100000 -100000 200000 200000");
      const defs = document.createElementNS(svg.namespaceURI, "defs");
      const marker = document.createElementNS(svg.namespaceURI, "marker");
      marker.setAttribute("id", "canvas-arrow");
      marker.setAttribute("viewBox", "0 0 10 10");
      marker.setAttribute("refX", "9");
      marker.setAttribute("refY", "5");
      marker.setAttribute("markerWidth", "7");
      marker.setAttribute("markerHeight", "7");
      marker.setAttribute("orient", "auto-start-reverse");
      const arrow = document.createElementNS(svg.namespaceURI, "path");
      arrow.setAttribute("d", "M 0 0 L 10 5 L 0 10 z");
      marker.appendChild(arrow);
      defs.appendChild(marker);
      svg.appendChild(defs);
      this.edgesEl = svg;
      this.edgeElements.clear();
      this.edgeOrderKey = "";
      this.viewportEl.appendChild(svg);
    }
    const ids = this.document.edges.map((edge) => edge.id);
    const orderKey = ids.join("\u0000");
    if (orderKey !== this.edgeOrderKey || new Set(ids).size !== ids.length) {
      // Edge set, order or ids changed: rebuild every edge.
      for (const cached of this.edgeElements.values()) for (const node of cached.els) node.remove();
      this.edgeElements.clear();
      this.edgeOrderKey = orderKey;
    }
    for (const edge of this.document.edges) {
      const signature = this.edgeSignature(edge);
      const cached = this.edgeElements.get(edge.id);
      if (cached?.signature === signature) continue;
      const tail = svg.lastChild;
      this.renderEdge(svg, edge);
      const els: Element[] = [];
      for (let node = tail ? tail.nextSibling : svg.firstChild; node; node = node.nextSibling) els.push(node as Element);
      if (cached) {
        // Rebuilt in place so later edges keep painting above this one.
        const anchor = cached.els[0]?.parentNode === svg ? cached.els[0] : null;
        if (anchor) for (const node of els) svg.insertBefore(node, anchor);
        for (const node of cached.els) node.remove();
      }
      this.edgeElements.set(edge.id, { signature, els });
    }
    // Selection is not part of the signature: it can change without a render.
    if (this.document.edges.length) this.applyEdgeSelection(svg);
  }

  private edgeGeometry(edge: CanvasEdge) {
    const from = this.document.nodes.find((node) => node.id === edge.fromNode)!;
    const to = this.document.nodes.find((node) => node.id === edge.toNode)!;
    const a = this.edgePoint(from, edge.fromSide, to);
    const b = this.edgePoint(to, edge.toSide, from);
    const fromSide = edge.fromSide ?? this.automaticSide(from, to);
    const toSide = edge.toSide ?? this.automaticSide(to, from);
    return { from, to, a, b, fromSide, toSide, d: this.edgePath(a, fromSide, b, toSide) };
  }

  /** Everything renderEdge reads, so an equal signature means identical output. */
  private edgeSignature(edge: CanvasEdge): string {
    const { a, b, fromSide, toSide, d } = this.edgeGeometry(edge);
    return JSON.stringify([d, a, b, fromSide, toSide, edge.color, edge.toEnd, edge.label,
      document.body.classList.contains("is-mobile") ? this.scale : 0]);
  }

  private renderEdge(svg: SVGSVGElement, edge: CanvasEdge): void {
    const { from, to, a, b, d } = this.edgeGeometry(edge);
    const hit = document.createElementNS("http://www.w3.org/2000/svg", "path");
    hit.classList.add("canvas-edge-hit");
    hit.dataset.edgeId = edge.id;
    hit.setAttribute("d", d);
    hit.setAttribute("tabindex", "0");
    hit.setAttribute("role", "button");
    hit.setAttribute("aria-label", `Select connection ${edge.id}`);
    hit.addEventListener("pointerdown", (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (event.pointerType === "touch") this.selectEdge(edge.id);
    });
    hit.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      this.selectEdge(edge.id, event.shiftKey);
      hit.focus();
    });
    hit.addEventListener("dblclick", (event) => {
      event.preventDefault();
      event.stopPropagation();
      this.selectEdge(edge.id);
      this.editEdgeLabelInline(edge.id, hit);
    });
    hit.addEventListener("contextmenu", (event) => {
      event.preventDefault();
      event.stopPropagation();
      this.selectEdge(edge.id);
      this.app.showMenu(event, [
        { title: "Edit label", action: () => this.editEdgeLabel(edge.id) },
        { title: "Go to target", action: () => this.focusEdgeEndpoint(edge.id, "target") },
        { title: "Go to source", action: () => this.focusEdgeEndpoint(edge.id, "source") },
        { title: "Remove", action: () => this.removeEdge(edge.id) },
      ]);
    });
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.classList.add("canvas-edge");
    path.classList.toggle("is-selected", this.selectedEdgeIds.has(edge.id));
    path.dataset.edgeId = edge.id;
    path.setAttribute("d", d);
    if (edge.color) path.style.stroke = this.canvasColor(edge.color);
    if (edge.toEnd !== "none") path.setAttribute("marker-end", "url(#canvas-arrow)");
    svg.append(hit, path);
    this.renderEdgeEndpointHandle(svg, edge, "source", this.outsetPoint(a, edge.fromSide ?? this.automaticSide(from, to)));
    this.renderEdgeEndpointHandle(svg, edge, "target", this.outsetPoint(b, edge.toSide ?? this.automaticSide(to, from)));
    if (edge.label) {
      const label = document.createElementNS("http://www.w3.org/2000/svg", "text");
      label.classList.add("canvas-edge-label");
      label.dataset.edgeId = edge.id;
      label.setAttribute("x", String((a.x + b.x) / 2));
      label.setAttribute("y", String((a.y + b.y) / 2 - 7));
      label.textContent = edge.label;
      svg.appendChild(label);
    }
  }

  private renderEdgeEndpointHandle(
    svg: SVGSVGElement,
    edge: CanvasEdge,
    endpoint: "source" | "target",
    point: Point,
  ): void {
    const handle = document.createElementNS("http://www.w3.org/2000/svg", "circle");
    const selected = this.selectedEdgeIds.size === 1 && this.selectedEdgeIds.has(edge.id);
    handle.classList.add("canvas-edge-endpoint-handle");
    handle.classList.toggle("is-selected", selected);
    handle.dataset.edgeId = edge.id;
    handle.dataset.endpoint = endpoint;
    handle.setAttribute("cx", String(point.x));
    handle.setAttribute("cy", String(point.y));
    handle.setAttribute("r", "8");
    handle.setAttribute("role", "button");
    handle.setAttribute("aria-label", `Reconnect ${endpoint} of ${edge.id}`);
    handle.setAttribute("aria-hidden", String(!selected));
    handle.setAttribute("tabindex", selected ? "0" : "-1");
    handle.addEventListener("pointerdown", (event) => this.beginEdgeReconnect(event, edge.id, endpoint));
    svg.appendChild(handle);
    if (document.body.classList.contains("is-mobile")) {
      const touchHit = document.createElementNS(svg.namespaceURI, "circle") as SVGCircleElement;
      touchHit.classList.add("canvas-edge-endpoint-touch-hit");
      touchHit.dataset.edgeId = edge.id;
      touchHit.dataset.endpoint = endpoint;
      touchHit.classList.toggle("is-selected", selected);
      touchHit.setAttribute("cx", String(point.x));
      touchHit.setAttribute("cy", String(point.y));
      touchHit.setAttribute("r", String(22 / this.scale));
      touchHit.setAttribute("role", "button");
      touchHit.setAttribute("aria-label", `Reconnect ${endpoint} of ${edge.id}`);
      touchHit.setAttribute("aria-hidden", String(!selected));
      touchHit.addEventListener("pointerdown", (event) => this.beginEdgeReconnect(event as PointerEvent, edge.id, endpoint));
      svg.appendChild(touchHit);
    }
  }

  private edgePoint(node: CanvasNode, explicit: CanvasSide | undefined, other: CanvasNode): Point {
    const side = explicit ?? this.automaticSide(node, other);
    return this.sidePoint(node, side);
  }

  private automaticSide(node: CanvasNode, other: CanvasNode): CanvasSide {
    return other.x > node.x + node.width ? "right" : other.x + other.width < node.x ? "left" : other.y > node.y ? "bottom" : "top";
  }

  private outsetPoint(point: Point, side: CanvasSide): Point {
    const distance = 10;
    if (side === "left") return { x: point.x - distance, y: point.y };
    if (side === "right") return { x: point.x + distance, y: point.y };
    if (side === "top") return { x: point.x, y: point.y - distance };
    return { x: point.x, y: point.y + distance };
  }

  private sidePoint(node: CanvasNode, side: CanvasSide): Point {
    if (side === "left") return { x: node.x, y: node.y + node.height / 2 };
    if (side === "right") return { x: node.x + node.width, y: node.y + node.height / 2 };
    if (side === "top") return { x: node.x + node.width / 2, y: node.y };
    return { x: node.x + node.width / 2, y: node.y + node.height };
  }

  private oppositeSide(side: CanvasSide): CanvasSide {
    if (side === "left") return "right";
    if (side === "right") return "left";
    if (side === "top") return "bottom";
    return "top";
  }

  private edgePath(from: Point, fromSide: CanvasSide, to: Point, toSide: CanvasSide): string {
    const distance = Math.max(40, Math.hypot(to.x - from.x, to.y - from.y) * 0.35);
    const control = (point: Point, side: CanvasSide): Point => {
      if (side === "left") return { x: point.x - distance, y: point.y };
      if (side === "right") return { x: point.x + distance, y: point.y };
      if (side === "top") return { x: point.x, y: point.y - distance };
      return { x: point.x, y: point.y + distance };
    };
    const a = control(from, fromSide);
    const b = control(to, toSide);
    return `M ${from.x} ${from.y} C ${a.x} ${a.y}, ${b.x} ${b.y}, ${to.x} ${to.y}`;
  }

  private renderNode(node: CanvasNode, version: number): HTMLElement {
    const el = document.createElement("div");
    el.className = `canvas-node canvas-node-${node.type}`;
    el.dataset.nodeId = node.id;
    el.tabIndex = -1;
    el.dataset.width = String(node.width);
    el.dataset.height = String(node.height);
    el.classList.toggle("is-selected", this.selectedIds.has(node.id));
    Object.assign(el.style, {
      left: `${node.x}px`,
      top: `${node.y}px`,
      width: `${node.width}px`,
      height: `${node.height}px`,
      zIndex: String(this.document.nodes.indexOf(node) + 1),
    });
    if (node.color && /^[1-6]$/.test(node.color)) el.dataset.canvasColor = node.color;
    else if (node.color) el.style.setProperty("--canvas-node-color", node.color);
    if (node.type === "group") {
      if (node.background && node.backgroundStyle) void this.loadGroupBackground(node, el, version);
      const label = document.createElement("div");
      label.className = "canvas-group-label";
      label.textContent = node.label ?? "Group";
      label.addEventListener("pointerdown", (event) => event.stopPropagation());
      label.addEventListener("dblclick", (event) => {
        event.preventDefault();
        event.stopPropagation();
        this.editGroupLabel(node.id);
      });
      el.appendChild(label);
    } else if (node.type === "text") {
      const text = document.createElement("div");
      text.className = "canvas-node-text";
      el.appendChild(text);
      this.markdownContentEls.add(text);
      void this.app.markdownRenderer.render(node.text, text, this.file?.path ?? "", undefined, this.renderOwner, this.sourceNavigation, this.backgroundVisibility).catch(() => { if (this.isLiveNodeRender(version, text)) text.textContent = "Could not render Canvas text."; });
      el.addEventListener("dblclick", (event) => { if (this.isEmbeddedInteraction(event.target)) return; event.stopPropagation(); this.editTextNode(el, node); });
    } else if (node.type === "file") {
      el.dataset.filePath = node.file;
      this.renderFileNode(el, node, version);
      el.addEventListener("dblclick", (event) => {
        if (this.isEmbeddedInteraction(event.target)) return;
        const file = this.app.vault.getFileByPath(node.file);
        if (file?.name === "artifact.json") {
          event.preventDefault();
          event.stopPropagation();
          this.openArtifactNode(file, node, node.subpath ?? "");
          return;
        }
        if (file) void this.sourceNavigation.prepareNavigation({ kind: "file", file, newTab: true }, this.captureNodeNavigationOrigin(node, el, version)).dispatch();
      });
    } else {
      this.renderWebNode(el, node);
    }
    el.addEventListener("pointerdown", (event) => this.beginNodeDrag(event, node));
    el.addEventListener("contextmenu", (event) => {
      if (this.interactionBlocked() || this.isEmbeddedInteraction(event.target)) return;
      event.preventDefault();
      event.stopPropagation();
      if (!this.selectedIds.has(node.id)) {
        this.selectedIds.clear();
        this.selectedIds.add(node.id);
        this.selectedEdgeIds.clear();
        this.updateSelectionClasses();
      }
      const items = [
        { title: "Zoom to selection", action: () => this.fitToSelection() },
      ];
      if (node.type === "text") {
        items.push({ title: "Edit", action: () => this.editTextNode(el, node) });
      }
      if (node.type === "file") {
        const resolved = resolveEmbed(node.file + (node.subpath ?? ""), this.file?.path ?? "", this.app);
        if (resolved.file && isSwappableFileKind(resolved.kind)) {
          const kind = resolved.kind;
          items.push({ title: "Swap file", action: () => this.openSwapFilePicker(node.id, kind) });
        }
      }
      if (node.type === "link") {
        const canonical = normalizeWebUrl(node.url);
        if (canonical) items.push({ title: "Open in browser", action: () => { void window.geode.openExternal(canonical); } });
      }
      if (node.type === "text") {
        items.push({ title: "Convert to file…", action: () => this.openConvertTextNodePrompt(node.id) });
      }
      if (node.type === "group") {
        const menuPoint = { x: event.clientX, y: event.clientY };
        items.push({ title: "Edit label", action: () => this.editGroupLabel(node.id) });
        items.push({ title: "Set background", action: () => this.openGroupBackgroundPicker(node.id, menuPoint) });
        if (node.background) {
          items.push({
            title: "Set background style",
            action: () => this.openCurrentGroupBackgroundStyleMenu(node.id, menuPoint),
          });
          items.push({ title: "Remove background", action: () => this.removeGroupBackground(node.id) });
        }
      }
      if (node.type !== "group") {
        items.push({ title: "Create group", action: () => this.openGroupPrompt() });
      }
      items.push({ title: "Delete", action: () => this.deleteSelection() });
      this.app.showMenu(event, items);
    });
    for (const side of ["top", "right", "bottom", "left"] as const) {
      const handle = document.createElement("button");
      handle.type = "button";
      handle.className = "canvas-node-connection-handle";
      handle.dataset.nodeId = node.id;
      handle.dataset.side = side;
      handle.setAttribute("aria-label", `Connect from ${side}`);
      handle.addEventListener("pointerdown", (event) => this.beginConnection(event, node, side));
      el.appendChild(handle);
      if (document.body.classList.contains("is-mobile")) {
        const touchHit = document.createElement("div");
        touchHit.className = "canvas-node-connection-touch-hit";
        touchHit.dataset.nodeId = node.id;
        touchHit.dataset.side = side;
        touchHit.setAttribute("aria-hidden", "true");
        touchHit.addEventListener("pointerdown", (event) => this.beginConnection(event, node, side));
        el.appendChild(touchHit);
      }
    }
    const resize = document.createElement("div");
    resize.className = "canvas-node-resize-handle";
    resize.addEventListener("pointerdown", (event) => this.beginResize(event, node));
    el.appendChild(resize);
    if (document.body.classList.contains("is-mobile")) {
      const resizeTouchHit = document.createElement("div");
      resizeTouchHit.className = "canvas-node-resize-touch-hit";
      resizeTouchHit.setAttribute("aria-hidden", "true");
      resizeTouchHit.addEventListener("pointerdown", (event) => this.beginResize(event, node));
      el.appendChild(resizeTouchHit);
    }
    for (const direction of ["top", "right", "bottom", "left"] as const) {
      const edge = document.createElement("div");
      edge.className = "canvas-node-resize-edge";
      edge.dataset.direction = direction;
      edge.addEventListener("pointerdown", (event) => this.beginResize(event, node, direction));
      el.appendChild(edge);
    }
    return el;
  }

  private async loadGroupBackground(
    node: Extract<CanvasNode, { type: "group" }>,
    el: HTMLElement,
    version: number,
  ): Promise<void> {
    const resolved = resolveEmbed(node.background!, this.file?.path ?? "", this.app);
    if (!resolved.file || resolved.kind !== "image") return;
    try {
      const url = await loadEmbedBlobUrl(this.app, resolved.file);
      if (!this.isLiveNodeRender(version, el)) {
        URL.revokeObjectURL(url);
        return;
      }
      this.retainPresentationUrl(el, url);
      el.style.backgroundImage = `url(${JSON.stringify(url)})`;
      if (node.backgroundStyle === "repeat") {
        el.style.backgroundPosition = "left top";
        el.style.backgroundSize = "auto";
        el.style.backgroundRepeat = "repeat";
      } else {
        el.style.backgroundPosition = "center";
        el.style.backgroundSize = node.backgroundStyle === "cover" ? "cover" : "contain";
        el.style.backgroundRepeat = "no-repeat";
      }
    } catch {
      // Missing and unreadable images leave the group background unset.
    }
  }

  private renderWebNode(el: HTMLElement, node: Extract<CanvasNode, { type: "link" }>): void {
    const canonical = normalizeWebUrl(node.url);
    const action = document.createElement("button");
    action.type = "button";
    action.className = "canvas-node-link canvas-node-web-link";
    const host = document.createElement("div");
    host.className = "canvas-node-web-host";
    const url = document.createElement("div");
    url.className = "canvas-node-web-url";
    if (canonical) {
      const parsed = new URL(canonical);
      const preview = document.createElement("webview") as HTMLElement & { src: string };
      preview.className = "canvas-node-web-preview";
      // Distinct from the real Web Viewer's "persist:webviewer" partition:
      // this guest auto-loads and executes the target page's JS the instant
      // a canvas containing this link node is viewed, with no explicit "open
      // in Web Viewer" gesture. Sharing "persist:webviewer" would let a
      // canvas link node pointing at a trusted connector hostname (e.g.
      // compass.rbcodelabs.com) silently stand up a live event bridge just
      // by being viewed. See src/main/main.ts's `will-attach-webview`, which
      // only wires the bridge preload for "persist:webviewer" guests.
      preview.setAttribute("partition", "persist:canvas-preview");
      preview.setAttribute("title", `Live preview of ${parsed.hostname}`);
      preview.src = canonical;
      host.textContent = parsed.hostname;
      url.textContent = canonical;
      action.setAttribute("aria-label", canonical);
      action.addEventListener("pointerdown", (event) => event.stopPropagation());
      action.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        if (event.metaKey || event.ctrlKey) void window.geode.openExternal(canonical);
        else this.app.openExternalLink(canonical);
      });
      el.appendChild(preview);
    } else {
      host.textContent = "Invalid web address";
      url.textContent = node.url;
      action.disabled = true;
      action.setAttribute("aria-label", "Invalid web address");
    }
    action.append(host, url);
    el.appendChild(action);
  }

  /**
   * Whether an async node load started by render generation `version` may still
   * write into `el`.
   *
   * Deliberately does *not* test `el.isConnected`. A Canvas renders inside
   * `setFile`, and every open path — `App.mountDocumentInLeaf` and the
   * workspace's `restoreLeafView` both do `await view.setFile(file)` and only
   * then `await leaf.setView(view)` — attaches the view to the document
   * afterwards. A load that resolves in that window belongs to the live render
   * even though nothing is connected yet, and nothing re-renders once the view
   * is finally attached, so dropping it left the card permanently blank.
   *
   * Containment plus the owning presentation generation remains accurate
   * before the view is attached. Geometry redraws retain that generation;
   * replaced presentations cannot publish through an old asynchronous callback.
   */
  private isLiveNodeRender(version: number, el: Element): boolean {
    return this.viewportEl.contains(el) && [...this.nodePresentations.values()].some(presentation => presentation.version === version && presentation.el.contains(el));
  }

  private renderFileNode(el: HTMLElement, node: Extract<CanvasNode, { type: "file" }>, version: number): void {
    const target = node.file + (node.subpath ?? "");
    const resolved = resolveEmbed(target, this.file?.path ?? "", this.app);
    if (!resolved.file) {
      this.renderFileFallback(el, target, "Missing file");
      return;
    }
    const file = resolved.file;
    if (resolved.kind === "note") {
      const content = document.createElement("div");
      content.className = "canvas-node-file canvas-node-note";
      content.textContent = "Loading…";
      el.appendChild(content);
      this.markdownContentEls.add(content);
      void this.app.markdownRenderer
        .renderNoteEmbed(file, resolved.subpath, this.file?.path ?? "", content, undefined, this.renderOwner, this.sourceNavigation, this.backgroundVisibility)
        .then(() => {
          if (this.isLiveNodeRender(version, content)) return;
          this.app.markdownRenderer.dispose(content);
          this.markdownContentEls.delete(content);
        })
        .catch(() => {
          this.app.markdownRenderer.dispose(content);
          if (this.isLiveNodeRender(version, content)) this.renderFileFallback(el, target, "Could not load note");
          this.markdownContentEls.delete(content);
        });
      return;
    }
    if (resolved.kind === "image" || resolved.kind === "audio" || resolved.kind === "video") {
      const media: HTMLImageElement | HTMLAudioElement | HTMLVideoElement = resolved.kind === "image"
        ? document.createElement("img")
        : resolved.kind === "audio"
          ? document.createElement("audio")
          : document.createElement("video");
      media.className = "canvas-node-file canvas-node-media";
      if (media instanceof HTMLImageElement) media.alt = file.name;
      else media.controls = true;
      el.appendChild(media);
      void this.loadFileMedia(file, media, version);
      return;
    }
    if (resolved.kind === "artifact") {
      this.renderArtifactNode(el, node, file, resolved.subpath, version);
      return;
    }
    this.renderFileFallback(el, file.name, "File");
  }

  private resolveArtifactNodeRoot(file: TFile): string | null {
    if (!this.app.host.capabilities.artifacts || !(this.app.vault.adapter instanceof FileSystemAdapter)) return null;
    return this.app.vault.adapter.getFullPath(file.parent);
  }

  private openArtifactNode(file: TFile, node: Extract<CanvasNode, { type: "file" }>, subpath: string): void {
    const root = this.resolveArtifactNodeRoot(file);
    if (!root) return;
    const entry = subpath.replace(/^#/, "").trim() || undefined;
    void this.app.openArtifact(root, {
      entry,
      viewport: { preset: "custom", width: Math.round(node.width), height: Math.round(node.height) },
    });
  }

  private renderArtifactNode(
    el: HTMLElement,
    node: Extract<CanvasNode, { type: "file" }>,
    file: TFile,
    subpath: string,
    version: number,
  ): void {
    const entry = subpath.replace(/^#/, "").trim() || undefined;
    const root = this.resolveArtifactNodeRoot(file);
    const wrapper = document.createElement("div");
    wrapper.className = "canvas-node-file canvas-node-artifact";
    if (entry) wrapper.dataset.artifactEntry = entry;

    const header = document.createElement("div");
    header.className = "canvas-artboard-header";
    const title = document.createElement("span");
    title.className = "canvas-artboard-title";
    title.textContent = file.parent.split("/").pop() || "Design artboard";
    header.appendChild(title);

    if (entry) {
      const entryEl = document.createElement("span");
      entryEl.className = "canvas-artboard-entry";
      entryEl.textContent = entry;
      header.appendChild(entryEl);
    }

    const dims = document.createElement("span");
    dims.className = "canvas-artboard-dims";
    dims.textContent = `${Math.round(node.width)}×${Math.round(node.height)}`;
    header.appendChild(dims);

    const interactBtn = document.createElement("button");
    interactBtn.type = "button";
    interactBtn.className = "clickable-icon canvas-artboard-interact-btn";
    interactBtn.title = "Interact with live artboard";
    interactBtn.setAttribute("aria-label", "Interact with artboard");
    interactBtn.setAttribute("aria-pressed", "false");
    interactBtn.disabled = !root;
    setIcon(interactBtn, "mouse-pointer-click");
    interactBtn.addEventListener("pointerdown", (event) => event.stopPropagation());
    interactBtn.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      void this.artifactLodPool.toggleInteract(node.id);
    });
    header.appendChild(interactBtn);

    const openBtn = document.createElement("button");
    openBtn.type = "button";
    openBtn.className = "clickable-icon canvas-artboard-open-btn";
    openBtn.title = "Open in Artifact View";
    openBtn.setAttribute("aria-label", "Open in Artifact View");
    setIcon(openBtn, "external-link");
    openBtn.addEventListener("pointerdown", (event) => event.stopPropagation());
    openBtn.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      this.openArtifactNode(file, node, subpath);
    });
    header.appendChild(openBtn);

    const stage = document.createElement("div");
    stage.className = "canvas-artboard-stage";
    const status = document.createElement("div");
    status.className = "canvas-artboard-status";
    status.textContent = root ? "Rendering artboard…" : "Artifact preview requires desktop";
    stage.appendChild(status);

    wrapper.append(header, stage);
    el.appendChild(wrapper);

    if (root) {
      this.artifactLodPool.registerArtboard({
        nodeId: node.id,
        root,
        entry,
        width: node.width,
        height: node.height,
        titleEl: title,
        stageEl: stage,
        wrapperEl: wrapper,
        interactBtn,
        isAlive: () => this.isLiveNodeRender(version, stage),
      });
    }
  }

  private renderFileFallback(el: HTMLElement, label: string, kind: string): void {
    el.querySelector(".canvas-node-file")?.remove();
    const type = document.createElement("div");
    type.className = "canvas-node-kind";
    type.textContent = kind;
    const name = document.createElement("div");
    name.className = "canvas-node-file canvas-node-file-fallback";
    name.textContent = label;
    el.append(type, name);
  }

  private disposeMarkdownContents(): void {
    for (const content of this.markdownContentEls) this.app.markdownRenderer.dispose(content);
    this.markdownContentEls.clear();
  }

  private async loadFileMedia(file: TFile, media: HTMLImageElement | HTMLAudioElement | HTMLVideoElement, version: number): Promise<void> {
    let url: string;
    try {
      url = await loadEmbedBlobUrl(this.app, file);
    } catch {
      // A card of the live render never stays silently blank: an unreadable
      // file always resolves to the visible fallback. `isLiveNodeRender`
      // guarantees the media element is inside the viewport, so it has a
      // parent to replace.
      if (this.isLiveNodeRender(version, media)) this.renderFileFallback(media.parentElement!, file.name, "Could not load file");
      return;
    }
    if (!this.isLiveNodeRender(version, media)) {
      // A superseded render's subtree was already discarded wholesale, so
      // there is no card left to fill in or to fall back for — the only thing
      // owed here is the object URL this load just created.
      URL.revokeObjectURL(url);
      return;
    }
    this.retainPresentationUrl(media, url);
    media.src = url;
  }

  private revokeObjectUrls(): void {
    for (const media of this.viewportEl.querySelectorAll<HTMLImageElement | HTMLMediaElement>(".canvas-node-media")) {
      if (!this.objectUrls.has(media.src)) continue;
      media.removeAttribute("src");
      if (media instanceof HTMLMediaElement) media.load();
    }
    for (const url of this.objectUrls) URL.revokeObjectURL(url);
    this.objectUrls.clear();
    this.presentationUrls.clear();
  }

  private async editTextNode(el: HTMLElement, node: CanvasTextNode, isNew = false, rollbackNew?: () => void): Promise<void> {
    if (this.conflictReadOnly || el.querySelector("textarea")) return;
    await this.changePresentations([node], () => this.editTextNodePrepared(el, node, isNew, rollbackNew));
  }

  private editTextNodePrepared(el: HTMLElement, node: CanvasTextNode, isNew: boolean, rollbackNew?: () => void): void {
    const presentation = this.nodePresentations.get(node.id);
    if (presentation) presentation.signature = this.presentationSignature(node);
    const originalText = node.text;
    const editor = document.createElement("textarea");
    editor.className = "canvas-node-text-editor";
    editor.value = node.text;
    el.querySelector(".canvas-node-text")?.replaceWith(editor);
    let finished = false;
    const finish = (commit: boolean) => {
      if (finished) return;
      finished = true;
      const presentation = this.nodePresentations.get(node.id);
      if (presentation) presentation.signature = "retired-source-editor";
      if (!commit) {
        if (isNew) {
          this.document.nodes = this.document.nodes.filter((candidate) => candidate !== node);
          this.selectedIds.delete(node.id);
          rollbackNew?.();
        } else {
          node.text = originalText;
        }
        this.render();
        return;
      }
      node.text = editor.value;
      this.render();
      void this.persist();
    };
    editor.addEventListener("blur", () => finish(true), { once: true });
    editor.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        event.stopPropagation();
        finish(true);
      }
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        finish(false);
      }
    });
    editor.focus();
    editor.select();
  }

  private editTextNodeById(nodeId: string): void {
    const node = this.document.nodes.find((candidate) => candidate.id === nodeId);
    if (!node || node.type !== "text") return;
    const el = this.viewportEl.querySelector<HTMLElement>(`.canvas-node[data-node-id="${CSS.escape(nodeId)}"]`);
    if (el) this.editTextNode(el, node);
  }

  private addTextCardAt(worldPoint: Point): void {
    if (this.interactionBlocked()) return;
    const node: CanvasTextNode = {
      id: this.nextTextNodeId(),
      type: "text",
      x: worldPoint.x - TEXT_NODE_WIDTH / 2,
      y: worldPoint.y - TEXT_NODE_HEIGHT / 2,
      width: TEXT_NODE_WIDTH,
      height: TEXT_NODE_HEIGHT,
      text: "",
    };
    this.document.nodes.push(node);
    this.selectedEdgeIds.clear();
    this.selectedIds.clear();
    this.selectedIds.add(node.id);
    this.render();
    const el = this.viewportEl.querySelector<HTMLElement>(`.canvas-node[data-node-id="${CSS.escape(node.id)}"]`);
    if (el) this.editTextNode(el, node, true);
  }

  private nextTextNodeId(): string {
    const ids = new Set(this.document.nodes.map((node) => node.id));
    let sequence = 1;
    while (ids.has(`text-${sequence}`)) sequence += 1;
    return `text-${sequence}`;
  }

  private createFileCard(file: TFile, worldPoint: Point): CanvasNode {
    const kind = this.fileKind(file);
    const [width, height] = kind === "note"
      ? [NOTE_NODE_WIDTH, NOTE_NODE_HEIGHT]
      : kind === "audio"
        ? [320, 100]
        : kind === "other"
          ? [300, 120]
          : [360, 240];
    return {
      id: this.nextFileNodeId(),
      type: "file",
      x: worldPoint.x - width / 2,
      y: worldPoint.y - height / 2,
      width,
      height,
      file: file.path,
    };
  }

  private addFileCardsAt(files: TFile[], worldPoint: Point): void {
    if (this.interactionBlocked()) return;
    if (files.length === 0) return;
    const nodes: CanvasNode[] = [];
    for (const [index, file] of files.entries()) {
      const node = this.createFileCard(file, {
        x: worldPoint.x + (index % 3) * 400,
        y: worldPoint.y + Math.floor(index / 3) * 320,
      });
      nodes.push(node);
      this.document.nodes.push(node);
    }
    this.selectedEdgeIds.clear();
    this.selectedIds.clear();
    for (const node of nodes) this.selectedIds.add(node.id);
    this.render();
    void this.persist();
  }

  private addFileCardAt(file: TFile, worldPoint: Point): void {
    this.addFileCardsAt([file], worldPoint);
  }

  private nextFileNodeId(): string {
    const ids = new Set(this.document.nodes.map((node) => node.id));
    let sequence = 1;
    while (ids.has(`file-${sequence}`)) sequence += 1;
    return `file-${sequence}`;
  }

  private createLinkCard(canonicalUrl: string, worldPoint: Point): CanvasNode {
    return {
      id: this.nextLinkNodeId(),
      type: "link" as const,
      x: worldPoint.x - LINK_NODE_WIDTH / 2,
      y: worldPoint.y - LINK_NODE_HEIGHT / 2,
      width: LINK_NODE_WIDTH,
      height: LINK_NODE_HEIGHT,
      url: canonicalUrl,
    };
  }

  private addLinkCardAt(canonicalUrl: string, worldPoint: Point): void {
    if (this.interactionBlocked()) return;
    const node = this.createLinkCard(canonicalUrl, worldPoint);
    this.document.nodes.push(node);
    this.selectedEdgeIds.clear();
    this.selectedIds.clear();
    this.selectedIds.add(node.id);
    this.render();
    void this.persist();
  }

  private nextLinkNodeId(): string {
    const ids = new Set(this.document.nodes.map((node) => node.id));
    let sequence = 1;
    while (ids.has(`link-${sequence}`)) sequence += 1;
    return `link-${sequence}`;
  }

  private openWebPagePrompt(worldPoint?: Point, choose?: (canonicalUrl: string) => void): void {
    if (this.interactionBlocked()) return;
    new PromptModal(this.app, {
      placeholder: "Enter web page URL…",
      allowEmptySubmit: true,
      onSubmit: (raw) => {
        const canonical = normalizeWebUrl(raw);
        if (!canonical) {
          this.app.notify("Enter a valid http:// or https:// URL.");
          return;
        }
        if (choose) choose(canonical);
        else this.addLinkCardAt(canonical, worldPoint ?? this.viewportCenter());
      },
    }).open();
  }

  private openGroupPrompt(worldPoint?: Point): void {
    if (this.interactionBlocked()) return;
    const selectedCards = worldPoint
      ? []
      : this.document.nodes.filter((node) => node.type !== "group" && this.selectedIds.has(node.id));
    new PromptModal(this.app, {
      placeholder: "Group label…",
      allowEmptySubmit: true,
      onSubmit: (label) => this.addGroup(selectedCards, label, worldPoint),
    }).open();
  }

  private addGroup(selectedCards: CanvasNode[], label: string, worldPoint?: Point): void {
    if (this.interactionBlocked()) return;
    let x: number;
    let y: number;
    let width: number;
    let height: number;
    if (selectedCards.length > 0) {
      const left = Math.min(...selectedCards.map((node) => node.x));
      const top = Math.min(...selectedCards.map((node) => node.y));
      const right = Math.max(...selectedCards.map((node) => node.x + node.width));
      const bottom = Math.max(...selectedCards.map((node) => node.y + node.height));
      x = left - GROUP_PADDING;
      y = top - GROUP_PADDING;
      width = right - left + GROUP_PADDING * 2;
      height = bottom - top + GROUP_PADDING * 2;
    } else {
      const center = worldPoint ?? this.viewportCenter();
      x = center.x - DEFAULT_GROUP_WIDTH / 2;
      y = center.y - DEFAULT_GROUP_HEIGHT / 2;
      width = DEFAULT_GROUP_WIDTH;
      height = DEFAULT_GROUP_HEIGHT;
    }
    const group: CanvasNode = {
      id: this.nextGroupNodeId(),
      type: "group",
      x,
      y,
      width,
      height,
      ...(label ? { label } : {}),
    };
    const firstCard = this.document.nodes.findIndex((node) => node.type !== "group");
    this.document.nodes.splice(firstCard < 0 ? this.document.nodes.length : firstCard, 0, group);
    this.selectedEdgeIds.clear();
    this.selectedIds.clear();
    this.selectedIds.add(group.id);
    this.render();
    void this.persist();
  }

  private nextGroupNodeId(): string {
    const ids = new Set(this.document.nodes.map((node) => node.id));
    let sequence = 1;
    while (ids.has(`group-${sequence}`)) sequence += 1;
    return `group-${sequence}`;
  }

  private editGroupLabel(groupId: string): void {
    const group = this.document.nodes.find((node) => node.id === groupId);
    if (!group || group.type !== "group") return;
    new PromptModal(this.app, {
      placeholder: "Group label…",
      initialValue: group.label ?? "",
      allowEmptySubmit: true,
      onSubmit: (label) => {
        if (this.interactionBlocked() || !this.document.nodes.includes(group)) return;
        const current = this.document.nodes.find((node) => node.id === groupId);
        if (!current || current.type !== "group") return;
        if (label) current.label = label;
        else delete current.label;
        this.render();
        void this.persist();
      },
    }).open();
  }

  private fileKind(file: TFile): EmbedKind {
    if (file.extension === "md") return "note";
    if (IMAGE_EXTENSIONS.has(file.extension)) return "image";
    if (AUDIO_EXTENSIONS.has(file.extension)) return "audio";
    if (VIDEO_EXTENSIONS.has(file.extension)) return "video";
    return "other";
  }

  private viewportCenter(): Point {
    return {
      x: (this.surfaceEl.clientWidth / 2 - this.pan.x) / this.scale,
      y: (this.surfaceEl.clientHeight / 2 - this.pan.y) / this.scale,
    };
  }

  private screenToWorld(clientX: number, clientY: number): Point {
    const rect = this.surfaceEl.getBoundingClientRect();
    return {
      x: (clientX - rect.left - this.pan.x) / this.scale,
      y: (clientY - rect.top - this.pan.y) / this.scale,
    };
  }

  private openFilePicker(kind: "note" | "media", worldPoint?: Point, choose?: (file: TFile) => void): void {
    if (this.interactionBlocked()) return;
    const onChoose = choose ?? ((file: TFile) => this.addFileCardAt(file, worldPoint ?? this.viewportCenter()));
    if (kind === "note") {
      this.openNotePicker(onChoose);
      return;
    }
    new CanvasFileSuggestModal(
      this.app,
      this.app.vault.getFiles().filter((file) => file.extension !== "md"),
      "Search media…",
      onChoose,
    ).open();
  }

  private openNotePicker(choose: (file: TFile) => void): void {
    if (this.interactionBlocked()) return;
    new CanvasFileSuggestModal(
      this.app,
      this.app.vault.getMarkdownFiles(),
      "Search notes…",
      choose,
    ).open();
  }

  private openGroupBackgroundPicker(nodeId: string, menuPoint: Point): void {
    if (this.interactionBlocked()) return;
    new CanvasFileSuggestModal(
      this.app,
      this.app.vault.getFiles().filter((file) => IMAGE_EXTENSIONS.has(file.extension)),
      "Search images…",
      (file) => this.openGroupBackgroundStyleMenu(nodeId, file.path, menuPoint),
    ).open();
  }

  private openGroupBackgroundStyleMenu(nodeId: string, background: string, menuPoint: Point): void {
    this.app.showMenu({ clientX: menuPoint.x, clientY: menuPoint.y } as MouseEvent, [
      { title: "Cover", action: () => this.setGroupBackground(nodeId, background, "cover") },
      { title: "Ratio", action: () => this.setGroupBackground(nodeId, background, "ratio") },
      { title: "Repeat", action: () => this.setGroupBackground(nodeId, background, "repeat") },
    ]);
  }

  private openCurrentGroupBackgroundStyleMenu(nodeId: string, menuPoint: Point): void {
    const node = this.document.nodes.find((candidate) => candidate.id === nodeId);
    if (!node || node.type !== "group" || !node.background) return;
    this.openGroupBackgroundStyleMenu(nodeId, node.background, menuPoint);
  }

  private setGroupBackground(
    nodeId: string,
    background: string,
    backgroundStyle: "cover" | "ratio" | "repeat",
  ): void {
    if (this.interactionBlocked()) return;
    const node = this.document.nodes.find((candidate) => candidate.id === nodeId);
    if (!node || node.type !== "group") return;
    node.background = background;
    node.backgroundStyle = backgroundStyle;
    this.render();
    void this.persist();
  }

  private removeGroupBackground(nodeId: string): void {
    if (this.interactionBlocked()) return;
    const node = this.document.nodes.find((candidate) => candidate.id === nodeId);
    if (!node || node.type !== "group" || !node.background) return;
    delete node.background;
    delete node.backgroundStyle;
    this.render();
    void this.persist();
  }

  private openSwapFilePicker(nodeId: string, kind: SwappableFileKind): void {
    if (this.interactionBlocked()) return;
    const files = kind === "note"
      ? this.app.vault.getMarkdownFiles()
      : this.app.vault.getFiles().filter((file) => this.fileKind(file) === kind);
    const ownerFile = this.file; const model = this.document;
    const node = model.nodes.find(candidate => candidate.id === nodeId);
    if (!node || node.type !== "file") return;
    const target = node.file; const subpath = node.subpath;
    new CanvasFileSuggestModal(
      this.app,
      files,
      kind === "note" ? "Search notes…" : `Search ${kind} files…`,
      (file) => {
        if (this.file !== ownerFile || this.document !== model || !model.nodes.includes(node) || node.file !== target || node.subpath !== subpath) return;
        void this.changePresentations([node], () => {
          node.file = file.path;
          delete node.subpath;
          this.render();
          void this.persist();
        });
      },
    ).open();
  }

  private nodeActionCapability(node: CanvasNode): NodeActionCapability {
    if (node.type === "text") return { kind: "text", signature: "text" };
    if (node.type === "file") {
      const resolved = resolveEmbed(node.file + (node.subpath ?? ""), this.file?.path ?? "", this.app);
      if (resolved.file && isSwappableFileKind(resolved.kind)) {
        return { kind: "swap", signature: `swap:${resolved.kind}`, fileKind: resolved.kind };
      }
      return { kind: "generic", signature: "file:generic" };
    }
    if (node.type === "link") {
      const url = normalizeWebUrl(node.url);
      return url
        ? { kind: "external", signature: `external:${url}`, url }
        : { kind: "generic", signature: "link:generic" };
    }
    return { kind: "generic", signature: "group" };
  }

  private openConvertTextNodePrompt(nodeId: string): void {
    if (this.interactionBlocked()) return;
    new PromptModal(this.app, {
      placeholder: "File name…",
      initialValue: "Untitled",
      allowEmptySubmit: true,
      onSubmit: (name) => { void this.convertTextNodeToFile(nodeId, name); },
    }).open();
  }

  private async convertTextNodeToFile(nodeId: string, rawName: string): Promise<void> {
    if (this.conflictReadOnly || this.renderOwner && !this.renderOwner.admissionAllowed) return;
    const name = rawName.trim().replace(/\.md$/i, "").trim();
    if (!name || INVALID_MARKDOWN_FILE_NAME.test(name)) { this.app.notify("Enter a valid file name."); return; }
    const node = this.document.nodes.find(candidate => candidate.id === nodeId);
    if (!node || node.type !== "text" && !this.pendingConversions.has(nodeId)) return;
    const file = this.file; const model = this.document;
    let task: Promise<void> | undefined;
    const changed = await this.changePresentations([node], () => {
      this.pendingConversionNames.set(nodeId, rawName);
      task = this.queueOwnedWrite(`conversion:${nodeId}`, token => {
        if (this.file !== file || this.document !== model || !model.nodes.includes(node)) throw new ScopeCancelled();
        return this.convertTextNodeToFileNative(nodeId, rawName, token);
      }, true);
      void task.catch(() => {
        const path = this.pendingConversions.get(nodeId);
        if (path) this.app.notify(`Conversion paused. ${path} was preserved; retry Convert to file to finish.`);
      });
      void task.then(() => this.pendingConversionNames.delete(nodeId), () => {});
    });
    if (changed) await task;
  }

  private async convertTextNodeToFileNative(nodeId: string, rawName: string, token?: RenderToken): Promise<void> {
    if (this.interactionBlocked()) return;
    const base = rawName.trim().replace(/\.md$/i, "").trim();
    if (!base || INVALID_MARKDOWN_FILE_NAME.test(base)) {
      this.app.notify("Enter a valid file name.");
      return;
    }
    const node = this.document.nodes.find((candidate) => candidate.id === nodeId);
    if (!node || (node.type !== "text" && !this.pendingConversions.has(nodeId))) return;
    const filePath = this.pendingConversions.get(nodeId) ?? this.app.vault.availablePath(this.file?.parent ?? "", base, "md");
    token?.check();
    if (!this.pendingConversions.has(nodeId) && node.type === "text") {
      await this.app.vault.create(filePath, node.text);
      this.pendingConversions.set(nodeId, filePath);
    }
    token?.check();
    if (!this.document.nodes.includes(node)) return;
    const converted = node as unknown as Record<string, unknown>;
    converted.type = "file";
    converted.file = filePath;
    delete converted.text;
    delete converted.subpath;
    this.render();
    await this.doPersist(token);
    this.pendingConversions.delete(nodeId);
  }

  private canvasColor(color: string): string {
    return /^[1-6]$/.test(color) ? `var(--canvas-color-${color})` : color;
  }

  private select(node: CanvasNode, additive = false): void {
    if (this.interactionBlocked()) return;
    this.selectedEdgeIds.clear();
    if (additive && this.selectedIds.has(node.id)) {
      this.selectedIds.delete(node.id);
    } else {
      if (!additive) this.selectedIds.clear();
      this.selectedIds.add(node.id);
      this.promote(node);
    }
    this.updateSelectionClasses();
  }

  private promote(node: CanvasNode): void {
    if (this.interactionBlocked()) return;
    const index = this.document.nodes.indexOf(node);
    if (index < 0 || index === this.document.nodes.length - 1) return;
    this.document.nodes.splice(index, 1);
    this.document.nodes.push(node);
    this.document.nodes.forEach((orderedNode, zIndex) => {
      const el = this.viewportEl.querySelector<HTMLElement>(`.canvas-node[data-node-id="${CSS.escape(orderedNode.id)}"]`);
      if (el) el.style.zIndex = String(zIndex + 1);
    });
    void this.persist();
  }

  /** Idempotent: other code toggles these classes directly, so cached edges must be re-synced from state. */
  private applyEdgeSelection(root: ParentNode): void {
    for (const el of root.querySelectorAll<SVGPathElement>(".canvas-edge")) {
      el.classList.toggle("is-selected", this.selectedEdgeIds.has(el.dataset.edgeId ?? ""));
    }
    for (const el of root.querySelectorAll<SVGCircleElement>(".canvas-edge-endpoint-handle, .canvas-edge-endpoint-touch-hit")) {
      const selected = this.selectedEdgeIds.size === 1 && this.selectedEdgeIds.has(el.dataset.edgeId ?? "");
      el.classList.toggle("is-selected", selected);
      const hidden = String(!selected), tabindex = selected ? "0" : "-1";
      if (el.getAttribute("aria-hidden") !== hidden) el.setAttribute("aria-hidden", hidden);
      if (el.getAttribute("tabindex") !== tabindex) el.setAttribute("tabindex", tabindex);
    }
  }

  private updateSelectionClasses(): void {
    for (const el of this.viewportEl.querySelectorAll<HTMLElement>(".canvas-node")) {
      el.classList.toggle("is-selected", this.selectedIds.has(el.dataset.nodeId ?? ""));
    }
    this.applyEdgeSelection(this.viewportEl);
    this.updateSelectionControls();
  }

  private updateSelectionControls(): void {
    const hasSelection = this.selectedIds.size > 0 || this.selectedEdgeIds.size > 0;
    if (!hasSelection) {
      this.selectionControlsEl?.remove();
      this.selectionControlsEl = null;
      this.colorPaletteEl = null;
      return;
    }
    const soleEdgeId = this.selectedEdgeIds.size === 1 ? [...this.selectedEdgeIds][0] : null;
    const soleNodeId = this.selectedEdgeIds.size === 0 && this.selectedIds.size === 1 ? [...this.selectedIds][0] : null;
    const soleNode = soleNodeId ? this.document.nodes.find((node) => node.id === soleNodeId) : null;
    const soleGroup = soleNode?.type === "group" ? soleNode : null;
    const nodeCapability = soleNode && !soleGroup ? this.nodeActionCapability(soleNode) : null;
    const selectedNodes = this.selectedEdgeIds.size === 0 && this.selectedIds.size >= 2
      ? this.document.nodes.filter((node) => this.selectedIds.has(node.id))
      : [];
    const canGroupSelection = selectedNodes.length === this.selectedIds.size
      && selectedNodes.length >= 2
      && selectedNodes.every((node) => node.type !== "group");
    const selectionKind = soleEdgeId ? "edge" : this.selectedEdgeIds.size > 1 ? "edges" : soleGroup ? "group" : "nodes";
    const selectionKey = soleEdgeId
      ? `${selectionKind}:${soleEdgeId}`
      : soleGroup
        ? `${selectionKind}:${soleGroup.id}:${soleGroup.background ? "background" : "plain"}`
        : soleNode && nodeCapability
          ? `node:${soleNode.id}:${nodeCapability.signature}`
          : selectionKind === "nodes" && this.selectedIds.size >= 2
            ? `${selectionKind}:${canGroupSelection ? "groupable" : "mixed"}`
            : selectionKind;
    if (this.selectionControlsEl?.isConnected && this.selectionControlsEl.dataset.selectionKey === selectionKey) return;
    this.selectionControlsEl?.remove();
    this.colorPaletteEl = null;
    const controls = document.createElement("div");
    controls.className = "canvas-selection-controls";
    controls.dataset.selectionKind = selectionKind;
    controls.dataset.selectionKey = selectionKey;
    const setColor = document.createElement("button");
    setColor.type = "button";
    setColor.textContent = "Set color";
    setColor.setAttribute("aria-label", "Set color");
    setColor.addEventListener("click", () => this.openColorPalette());
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "canvas-selection-remove";
    remove.title = "Remove";
    remove.setAttribute("aria-label", "Remove");
    setIcon(remove, "trash-2");
    remove.addEventListener("click", () => this.deleteSelection());
    controls.appendChild(setColor);
    const action = (title: string, handler: () => void, mobileOnly = false) => {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = title;
      button.setAttribute("aria-label", title);
      button.addEventListener("click", handler);
      if (mobileOnly) button.dataset.mobileOnly = "true";
      controls.appendChild(button);
    };
    if (soleEdgeId) {
      const editLabel = document.createElement("button");
      editLabel.type = "button";
      editLabel.textContent = "Edit label";
      editLabel.setAttribute("aria-label", "Edit label");
      editLabel.addEventListener("click", () => this.editEdgeLabel(soleEdgeId));
      controls.appendChild(editLabel);
    }
    if (soleNode && nodeCapability) {
      if (nodeCapability.kind === "text") {
        action("Edit", () => this.editTextNodeById(soleNode.id));
        action("Convert to file…", () => this.openConvertTextNodePrompt(soleNode.id));
      } else if (nodeCapability.kind === "swap") {
        action("Swap file", () => this.openSwapFilePicker(soleNode.id, nodeCapability.fileKind));
      } else if (nodeCapability.kind === "external") {
        action("Open in browser", () => { void window.geode.openExternal(nodeCapability.url); });
      }
      if (document.body.classList.contains("is-mobile")) action("Duplicate", () => this.duplicateSelection(), true);
    }
    if (selectedNodes.length === 2 && document.body.classList.contains("is-mobile")) {
      action("Connect selected nodes", () => this.connectSelectedNodes(), true);
    }
    if (canGroupSelection) action("Create group", () => this.openGroupPrompt());
    if (soleGroup) {
      const menuPoint = () => {
        const rect = controls.getBoundingClientRect();
        return {
          x: Math.max(0, Math.min(rect.left, window.innerWidth - 1)),
          y: Math.max(0, Math.min(rect.bottom, window.innerHeight - 1)),
        };
      };
      action("Edit label", () => this.editGroupLabel(soleGroup.id));
      action("Set background", () => this.openGroupBackgroundPicker(soleGroup.id, menuPoint()));
      if (soleGroup.background) {
        action("Set background style", () => this.openCurrentGroupBackgroundStyleMenu(soleGroup.id, menuPoint()));
        action("Remove background", () => this.removeGroupBackground(soleGroup.id));
      }
    }
    controls.appendChild(remove);
    this.surfaceEl.appendChild(controls);
    this.selectionControlsEl = controls;
  }

  private openColorPalette(): void {
    if (this.interactionBlocked()) return;
    const controls = this.selectionControlsEl;
    if (!controls) return;
    this.colorPaletteEl?.remove();
    const palette = document.createElement("div");
    palette.className = "canvas-color-palette";
    for (let index = 1; index <= 6; index += 1) {
      const color = String(index);
      const button = document.createElement("button");
      button.type = "button";
      button.className = "canvas-color-preset";
      button.setAttribute("aria-label", `Color ${index}`);
      button.title = `Color ${index}`;
      button.style.backgroundColor = this.canvasColor(color);
      button.addEventListener("click", () => this.applySelectionColor(color));
      palette.appendChild(button);
    }
    const custom = document.createElement("button");
    custom.type = "button";
    custom.className = "canvas-color-custom";
    custom.textContent = "Custom color…";
    custom.addEventListener("click", () => this.openCustomColorPrompt());
    palette.appendChild(custom);
    if (document.body.classList.contains("is-mobile")) {
      palette.classList.add("is-canvas-surface-palette");
      this.surfaceEl.appendChild(palette);
    } else {
      controls.appendChild(palette);
    }
    this.colorPaletteEl = palette;
  }

  private openCustomColorPrompt(): void {
    if (this.interactionBlocked()) return;
    this.colorPaletteEl?.remove();
    this.colorPaletteEl = null;
    new PromptModal(this.app, {
      placeholder: "CSS color…",
      initialValue: this.commonSelectionColor(),
      allowEmptySubmit: true,
      onSubmit: (rawColor) => {
        const color = rawColor.trim();
        if (!color || !CSS.supports("color", color)) {
          this.app.notify("Enter a valid CSS color.");
          return;
        }
        this.applySelectionColor(color);
      },
    }).open();
  }

  private commonSelectionColor(): string {
    const colors = this.selectedEdgeIds.size > 0
      ? this.document.edges.filter((edge) => this.selectedEdgeIds.has(edge.id)).map((edge) => edge.color)
      : this.document.nodes.filter((node) => this.selectedIds.has(node.id)).map((node) => node.color);
    const first = colors[0];
    return first && colors.every((color) => color === first) ? first : "";
  }

  private applySelectionColor(color: string): void {
    if (this.interactionBlocked()) return;
    if (this.selectedEdgeIds.size > 0) {
      let changed = false;
      for (const edge of this.document.edges) {
        if (!this.selectedEdgeIds.has(edge.id)) continue;
        edge.color = color;
        changed = true;
      }
      if (!changed) return;
    } else if (this.selectedIds.size > 0) {
      for (const node of this.document.nodes) {
        if (this.selectedIds.has(node.id)) node.color = color;
      }
    } else {
      return;
    }
    this.colorPaletteEl?.remove();
    this.colorPaletteEl = null;
    this.render();
    void this.persist();
  }

  private clearSelection(): void {
    if (this.interactionBlocked()) return;
    this.selectedIds.clear();
    this.selectedEdgeIds.clear();
    this.updateSelectionClasses();
  }

  private duplicateSelection(): void {
    if (this.interactionBlocked()) return;
    const sources = this.document.nodes.filter((node) => this.selectedIds.has(node.id) && node.type !== "group");
    if (sources.length === 0) return;
    const used = new Set(this.document.nodes.map((node) => node.id));
    const usedEdges = new Set(this.document.edges.map((edge) => edge.id));
    let edgeSequence = 1;
    const duplicateEdgeId = () => {
      while (usedEdges.has(`edge-${edgeSequence}`)) edgeSequence += 1;
      const id = `edge-${edgeSequence++}`;
      usedEdges.add(id);
      return id;
    };
    const idMap = new Map<string, string>();
    const clones = sources.map((source) => {
      const clone = structuredClone(source) as CanvasNode;
      clone.id = this.nextDuplicateNodeId(source.id, used);
      clone.x += 32;
      clone.y += 32;
      idMap.set(source.id, clone.id);
      return clone;
    });
    const edges = this.document.edges.flatMap((edge) => {
      const fromNode = idMap.get(edge.fromNode);
      const toNode = idMap.get(edge.toNode);
      return fromNode && toNode ? [{ ...structuredClone(edge), id: duplicateEdgeId(), fromNode, toNode }] : [];
    });
    this.document.nodes.push(...clones);
    this.document.edges.push(...edges);
    this.selectedIds.clear();
    for (const clone of clones) this.selectedIds.add(clone.id);
    this.render();
    void this.persist();
  }

  private connectSelectedNodes(): void {
    if (this.interactionBlocked()) return;
    const nodes = this.document.nodes.filter((node) => this.selectedIds.has(node.id));
    if (nodes.length !== 2) return;
    if (this.document.edges.some((edge) => edge.fromNode === nodes[0].id && edge.toNode === nodes[1].id)) return;
    this.document.edges.push({
      id: this.nextEdgeId(), fromNode: nodes[0].id, fromSide: "right", fromEnd: "none",
      toNode: nodes[1].id, toSide: "left", toEnd: "arrow",
    });
    this.render();
    void this.persist();
  }

  private selectEdge(edgeId: string, additive = false): void {
    if (this.interactionBlocked()) return;
    this.selectedIds.clear();
    if (additive && this.selectedEdgeIds.has(edgeId)) this.selectedEdgeIds.delete(edgeId);
    else {
      if (!additive) this.selectedEdgeIds.clear();
      this.selectedEdgeIds.add(edgeId);
    }
    this.updateSelectionClasses();
  }

  private editEdgeLabel(edgeId: string): void {
    const edge = this.document.edges.find((candidate) => candidate.id === edgeId);
    if (!edge) return;
    new PromptModal(this.app, {
      placeholder: "Edge label…",
      initialValue: edge.label ?? "",
      allowEmptySubmit: true,
      onSubmit: (label) => {
        if (this.interactionBlocked() || !this.document.edges.includes(edge)) return;
        const current = this.document.edges.find((candidate) => candidate.id === edgeId);
        if (!current) return;
        if (label) current.label = label;
        else delete current.label;
        this.render();
        void this.persist();
      },
    }).open();
  }

  private editEdgeLabelInline(edgeId: string, hit: SVGPathElement): void {
    const edge = this.document.edges.find((candidate) => candidate.id === edgeId);
    if (!edge) return;
    this.edgeLabelEditorCancel?.();
    const point = hit.getPointAtLength(hit.getTotalLength() / 2);
    const input = document.createElement("input");
    input.type = "text";
    input.className = "canvas-edge-label-editor";
    input.dataset.edgeId = edgeId;
    input.setAttribute("aria-label", `Edit connection label ${edgeId}`);
    input.value = edge.label ?? "";
    input.style.left = `${point.x}px`;
    input.style.top = `${point.y}px`;
    let finished = false;
    const finish = (commit: boolean) => {
      if (finished) return;
      finished = true;
      if (this.edgeLabelEditorEl === input) {
        this.edgeLabelEditorEl = null;
        this.edgeLabelEditorCancel = null;
      }
      input.remove();
      if (!commit) return;
      const current = this.document.edges.find((candidate) => candidate.id === edgeId);
      if (!current) return;
      const label = input.value.trim();
      if (label) current.label = label;
      else delete current.label;
      this.render();
      void this.persist();
    };
    this.edgeLabelEditorEl = input;
    this.edgeLabelEditorCancel = () => finish(false);
    input.addEventListener("pointerdown", (event) => event.stopPropagation());
    input.addEventListener("dblclick", (event) => event.stopPropagation());
    input.addEventListener("blur", () => finish(true), { once: true });
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        event.stopPropagation();
        finish(true);
      } else if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        finish(false);
      }
    });
    this.viewportEl.appendChild(input);
    input.focus();
    input.select();
  }

  private focusEdgeEndpoint(edgeId: string, endpoint: "source" | "target"): void {
    const edge = this.document.edges.find((candidate) => candidate.id === edgeId);
    if (!edge) return;
    const nodeId = endpoint === "source" ? edge.fromNode : edge.toNode;
    const node = this.document.nodes.find((candidate) => candidate.id === nodeId);
    if (!node) return;
    this.selectedEdgeIds.clear();
    this.selectedIds.clear();
    this.selectedIds.add(node.id);
    this.updateSelectionClasses();
    const padding = 40;
    const fitScale = Math.min(
      (this.surfaceEl.clientWidth - padding * 2) / node.width,
      (this.surfaceEl.clientHeight - padding * 2) / node.height,
    );
    this.scale = Math.max(MIN_SCALE, Math.min(this.scale, fitScale));
    this.pan = {
      x: this.surfaceEl.clientWidth / 2 - (node.x + node.width / 2) * this.scale,
      y: this.surfaceEl.clientHeight / 2 - (node.y + node.height / 2) * this.scale,
    };
    this.updateTransform();
  }

  private removeEdge(edgeId: string): void {
    if (this.interactionBlocked()) return;
    const length = this.document.edges.length;
    this.document.edges = this.document.edges.filter((edge) => edge.id !== edgeId);
    if (this.document.edges.length === length) return;
    this.selectedEdgeIds.delete(edgeId);
    this.render();
    void this.persist();
  }

  private beginEdgeReconnect(event: PointerEvent, edgeId: string, endpoint: "source" | "target"): void {
    if (this.interactionBlocked()) return;
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    this.surfaceEl.focus({ preventScroll: true });
    this.selectEdge(edgeId);
    const edge = this.document.edges.find((candidate) => candidate.id === edgeId);
    if (!edge) return;
    const edgeSnapshot = structuredClone(edge);
    const fromNode = this.document.nodes.find((node) => node.id === edge.fromNode);
    const toNode = this.document.nodes.find((node) => node.id === edge.toNode);
    const svg = this.viewportEl.querySelector<SVGSVGElement>(".canvas-edges");
    if (!fromNode || !toNode || !svg) return;
    const fromSide = edge.fromSide ?? this.automaticSide(fromNode, toNode);
    const toSide = edge.toSide ?? this.automaticSide(toNode, fromNode);
    const from = this.sidePoint(fromNode, fromSide);
    const to = this.sidePoint(toNode, toSide);
    const preview = document.createElementNS(svg.namespaceURI, "path");
    this.containerEl.classList.add("is-connecting");
    preview.classList.add("canvas-edge-preview");
    preview.setAttribute("d", this.edgePath(from, fromSide, to, toSide));
    svg.appendChild(preview);
    const toWorld = (pointer: PointerEvent): Point => {
      const rect = this.surfaceEl.getBoundingClientRect();
      return {
        x: (pointer.clientX - rect.left - this.pan.x) / this.scale,
        y: (pointer.clientY - rect.top - this.pan.y) / this.scale,
      };
    };
    const move = (next: PointerEvent) => {
      if (finished || !this.renderOwner.admissionAllowed) return;
      const point = toWorld(next);
      preview.setAttribute("d", endpoint === "source"
        ? this.edgePath(point, fromSide, to, toSide)
        : this.edgePath(from, fromSide, point, toSide));
    };
    let finished = false;
    const cleanup = (rollback: boolean) => {
      if (finished) return;
      finished = true;
      record.finished = true;
      if (this.connectionPreview === record) this.connectionPreview = null;
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancelFromPointer);
      preview.remove();
      this.containerEl.classList.remove("is-connecting");
      if (this.transientGestureCancel === cancel) this.transientGestureCancel = null;
      if (rollback) {
        Object.assign(edge, edgeSnapshot);
        this.render();
      }
    };
    const cancel = () => cleanup(true);
    const cancelFromPointer = () => { if (!finished && this.renderOwner.admissionAllowed) cancel(); };
    const up = (next: PointerEvent) => {
      if (finished || !this.renderOwner.admissionAllowed) return;
      cleanup(false);
      const targetHandle = [...this.viewportEl.querySelectorAll<HTMLElement>(".canvas-node-connection-handle")].find((candidate) => {
        const rect = candidate.getBoundingClientRect();
        return next.clientX >= rect.left && next.clientX <= rect.right && next.clientY >= rect.top && next.clientY <= rect.bottom;
      });
      const nodeEl = [...this.viewportEl.querySelectorAll<HTMLElement>(".canvas-node")].reverse().find((candidate) => {
        const rect = candidate.getBoundingClientRect();
        return next.clientX >= rect.left && next.clientX <= rect.right && next.clientY >= rect.top && next.clientY <= rect.bottom;
      });
      if (!targetHandle && !nodeEl) {
        this.removeEdge(edgeId);
        return;
      }
      const node = this.document.nodes.find((candidate) => candidate.id === (targetHandle?.dataset.nodeId ?? nodeEl?.dataset.nodeId));
      if (!node || (!targetHandle && node.type === "group")) return;
      const otherNodeId = endpoint === "source" ? edge.toNode : edge.fromNode;
      const currentNodeId = endpoint === "source" ? edge.fromNode : edge.toNode;
      if (node.id === otherNodeId || node.id === currentNodeId) return;
      const side = (targetHandle?.dataset.side as CanvasSide | undefined) ?? this.closestSide(node, toWorld(next));
      if (endpoint === "source") {
        edge.fromNode = node.id;
        edge.fromSide = side;
      } else {
        edge.toNode = node.id;
        edge.toSide = side;
      }
      this.render();
      void this.persist();
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancelFromPointer);
    this.cancelTransientGesture();
    this.transientGestureCancel = cancel;
    const record: ConnectionPreview = { document: this.document, file: this.file, filePath: this.file?.path ?? null, vault: this.app.vault, vaultRoot: this.app.vault.root, bytes: this.getText(), node: fromNode, edge, preview, parent: svg, cancel, dispose: () => cleanup(false), finished: false };
    this.connectionPreview = record;
  }

  private closestSide(node: CanvasNode, point: Point): CanvasSide {
    const distances: Array<[CanvasSide, number]> = [
      ["left", Math.abs(point.x - node.x)],
      ["right", Math.abs(point.x - (node.x + node.width))],
      ["top", Math.abs(point.y - node.y)],
      ["bottom", Math.abs(point.y - (node.y + node.height))],
    ];
    distances.sort((a, b) => a[1] - b[1]);
    return distances[0][0];
  }

  private alignmentTargets(excludedIds: Set<string>): { x: number[]; y: number[] } {
    const x: number[] = [];
    const y: number[] = [];
    for (const peer of this.document.nodes) {
      if (excludedIds.has(peer.id)) continue;
      x.push(peer.x, peer.x + peer.width / 2, peer.x + peer.width);
      y.push(peer.y, peer.y + peer.height / 2, peer.y + peer.height);
    }
    return { x, y };
  }

  private closestAlignmentDelta(moving: number[], targets: number[]): number {
    const tolerance = ALIGNMENT_SNAP_TOLERANCE_PX / this.scale;
    let best = 0;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (const value of moving) {
      for (const target of targets) {
        const delta = target - value;
        const distance = Math.abs(delta);
        if (distance <= tolerance && distance < bestDistance) {
          best = delta;
          bestDistance = distance;
        }
      }
    }
    return best;
  }

  private boundsFor(nodes: Array<{ node: CanvasNode; x: number; y: number }>): Bounds {
    return {
      left: Math.min(...nodes.map(({ x }) => x)),
      top: Math.min(...nodes.map(({ y }) => y)),
      right: Math.max(...nodes.map(({ node, x }) => x + node.width)),
      bottom: Math.max(...nodes.map(({ node, y }) => y + node.height)),
    };
  }

  private expandGroupToContain(group: Extract<CanvasNode, { type: "group" }>, members: CanvasNode[]): void {
    const memberBounds = this.boundsFor(members.map((member) => ({ node: member, x: member.x, y: member.y })));
    const previousRight = group.x + group.width;
    const previousBottom = group.y + group.height;
    const left = Math.min(group.x, memberBounds.left - GROUP_PADDING);
    const top = Math.min(group.y, memberBounds.top - GROUP_PADDING);
    const right = Math.max(previousRight, memberBounds.right + GROUP_PADDING);
    const bottom = Math.max(previousBottom, memberBounds.bottom + GROUP_PADDING);
    group.x = left;
    group.y = top;
    group.width = right - left;
    group.height = bottom - top;
  }

  private trackGestureSpaceBypass(): { pressed: () => boolean; dispose: () => void } {
    let pressed = this.spacePressed;
    const down = (event: KeyboardEvent) => { if (event.code === "Space") pressed = true; };
    const up = (event: KeyboardEvent) => { if (event.code === "Space") pressed = false; };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return {
      pressed: () => pressed,
      dispose: () => {
        window.removeEventListener("keydown", down);
        window.removeEventListener("keyup", up);
      },
    };
  }

  private snapResize(
    node: CanvasNode,
    direction: ResizeDirection,
    start: ResizeStart,
    shiftKey: boolean,
    targets: { x: number[]; y: number[] },
    southeastDriver: "x" | "y" | null,
  ): void {
    const minimumScale = Math.max(MIN_WIDTH / start.width, MIN_HEIGHT / start.height);
    if (shiftKey) {
      if (direction === "southeast") {
        if (southeastDriver === "x") {
          const delta = this.closestAlignmentDelta([node.x + node.width], targets.x);
          const scale = (node.width + delta) / start.width;
          if (delta && scale >= minimumScale) {
            node.width = start.width * scale;
            node.height = start.height * scale;
          }
        } else {
          const delta = this.closestAlignmentDelta([node.y + node.height], targets.y);
          const scale = (node.height + delta) / start.height;
          if (delta && scale >= minimumScale) {
            node.width = start.width * scale;
            node.height = start.height * scale;
          }
        }
        return;
      }
      if (direction === "left" || direction === "right") {
        const active = direction === "left" ? node.x : node.x + node.width;
        const delta = this.closestAlignmentDelta([active], targets.x);
        if (!delta) return;
        const fixed = direction === "left" ? start.x + start.width : start.x;
        const width = direction === "left" ? fixed - (active + delta) : active + delta - fixed;
        const scale = width / start.width;
        if (scale < minimumScale) return;
        node.width = start.width * scale;
        node.height = start.height * scale;
        node.x = direction === "left" ? start.x + start.width - node.width : start.x;
        node.y = start.y + (start.height - node.height) / 2;
        return;
      }
      const active = direction === "top" ? node.y : node.y + node.height;
      const delta = this.closestAlignmentDelta([active], targets.y);
      if (!delta) return;
      const fixed = direction === "top" ? start.y + start.height : start.y;
      const height = direction === "top" ? fixed - (active + delta) : active + delta - fixed;
      const scale = height / start.height;
      if (scale < minimumScale) return;
      node.width = start.width * scale;
      node.height = start.height * scale;
      node.x = start.x + (start.width - node.width) / 2;
      node.y = direction === "top" ? start.y + start.height - node.height : start.y;
      return;
    }

    if (direction === "southeast" || direction === "right") {
      const delta = this.closestAlignmentDelta([node.x + node.width], targets.x);
      if (node.width + delta >= MIN_WIDTH) node.width += delta;
    } else if (direction === "left") {
      const delta = this.closestAlignmentDelta([node.x], targets.x);
      if (node.width - delta >= MIN_WIDTH) {
        node.x += delta;
        node.width -= delta;
      }
    }
    if (direction === "southeast" || direction === "bottom") {
      const delta = this.closestAlignmentDelta([node.y + node.height], targets.y);
      if (node.height + delta >= MIN_HEIGHT) node.height += delta;
    } else if (direction === "top") {
      const delta = this.closestAlignmentDelta([node.y], targets.y);
      if (node.height - delta >= MIN_HEIGHT) {
        node.y += delta;
        node.height -= delta;
      }
    }
  }

  private isEmbeddedInteraction(target: EventTarget | null): boolean {
    const owner = (target as HTMLElement | null)?.closest?.(".base-view, .canvas-view");
    return !!owner && owner !== this.containerEl;
  }

  private beginNodeDrag(event: PointerEvent, node: CanvasNode): void {
    if (this.interactionBlocked()) return;
    if (this.isEmbeddedInteraction(event.target)) return;
    if (event.pointerType === "touch") return;
    if ((event.target as HTMLElement).closest(".canvas-node-artifact.is-interacting .canvas-artboard-stage")) return;
    if (this.artifactLodPool?.interactingNodeId && this.artifactLodPool.interactingNodeId !== node.id) {
      this.artifactLodPool.exitInteract();
    }
    if (event.button !== 0 || (event.target as HTMLElement).closest("textarea, .canvas-node-resize-handle, .canvas-node-resize-touch-hit, .canvas-node-resize-edge, .canvas-node-connection-handle, .canvas-node-connection-touch-hit")) return;
    event.stopPropagation();
    this.surfaceEl.focus({ preventScroll: true });
    if (event.altKey && node.type !== "group") {
      this.beginNodeDuplication(event, node);
      return;
    }
    const wasSelected = this.selectedIds.has(node.id);
    if (node.type === "group") {
      this.selectedEdgeIds.clear();
      this.selectedIds.clear();
      this.selectedIds.add(node.id);
      this.updateSelectionClasses();
    }
    const start = { x: event.clientX, y: event.clientY, nodeX: node.x, nodeY: node.y };
    const carried = node.type === "group"
      ? this.document.nodes
        .filter((candidate) => candidate !== node
          && candidate.x >= node.x
          && candidate.y >= node.y
          && candidate.x + candidate.width <= node.x + node.width
          && candidate.y + candidate.height <= node.y + node.height)
        .map((candidate) => ({ node: candidate, x: candidate.x, y: candidate.y }))
      : wasSelected
        ? this.document.nodes
          .filter((candidate) => candidate.id !== node.id && candidate.type !== "group" && this.selectedIds.has(candidate.id))
          .map((candidate) => ({ node: candidate, x: candidate.x, y: candidate.y }))
        : [];
    const moving = [{ node, x: start.nodeX, y: start.nodeY }, ...carried];
    const autoExpandGroups = node.type === "group"
      ? []
      : this.document.nodes.flatMap((candidate) => {
        if (candidate.type !== "group") return [];
        const members = moving
          .filter((member) => member.x >= candidate.x
            && member.y >= candidate.y
            && member.x + member.node.width <= candidate.x + candidate.width
            && member.y + member.node.height <= candidate.y + candidate.height)
          .map((member) => member.node);
        return members.length > 0 ? [{ group: candidate, members }] : [];
      });
    const movingBounds = this.boundsFor(moving);
    const excludedIds = new Set(node.type === "group" || wasSelected ? this.selectedIds : [node.id]);
    for (const member of moving) excludedIds.add(member.node.id);
    const alignmentTargets = this.alignmentTargets(excludedIds);
    const spaceBypass = this.trackGestureSpaceBypass();
    let didMove = false;
    const move = (next: PointerEvent) => {
      if (this.interactionBlocked()) return;
      if (!didMove) {
        didMove = true;
        if (node.type !== "group" && !wasSelected) {
          this.selectedEdgeIds.clear();
          this.selectedIds.clear();
          this.selectedIds.add(node.id);
          this.updateSelectionClasses();
        }
      }
      let screenDx = next.clientX - start.x;
      let screenDy = next.clientY - start.y;
      let snapX = true;
      let snapY = true;
      if (node.type !== "group" && next.shiftKey) {
        if (Math.abs(screenDx) >= Math.abs(screenDy)) {
          screenDy = 0;
          snapY = false;
        } else {
          screenDx = 0;
          snapX = false;
        }
      }
      let dx = screenDx / this.scale;
      let dy = screenDy / this.scale;
      if (!spaceBypass.pressed()) {
        if (snapX) {
          dx += this.closestAlignmentDelta([
            movingBounds.left + dx,
            (movingBounds.left + movingBounds.right) / 2 + dx,
            movingBounds.right + dx,
          ], alignmentTargets.x);
        }
        if (snapY) {
          dy += this.closestAlignmentDelta([
            movingBounds.top + dy,
            (movingBounds.top + movingBounds.bottom) / 2 + dy,
            movingBounds.bottom + dy,
          ], alignmentTargets.y);
        }
      }
      node.x = start.nodeX + dx;
      node.y = start.nodeY + dy;
      for (const member of carried) {
        member.node.x = member.x + dx;
        member.node.y = member.y + dy;
      }
      for (const { group, members } of autoExpandGroups) {
        this.expandGroupToContain(group, members);
      }
      this.render();
    };
    const up = () => {
      this.geometryGestures.delete(up);
      window.removeEventListener("pointercancel", up);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      spaceBypass.dispose();
      if (!didMove && node.type !== "group") {
        this.select(node, event.shiftKey);
        return;
      }
      void this.persist();
    };
    this.geometryGestures.add(up);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  }

  private beginNodeDuplication(event: PointerEvent, draggedNode: CanvasNode): void {
    if (this.interactionBlocked()) return;
    event.preventDefault();
    const sourceNodes = this.selectedIds.has(draggedNode.id)
      ? this.document.nodes.filter((node) => node.type !== "group" && this.selectedIds.has(node.id))
      : [draggedNode];
    const sourceEdges = [...this.document.edges];
    const start = { x: event.clientX, y: event.clientY };
    let clones: Array<{ node: CanvasNode; x: number; y: number }> | null = null;

    const move = (next: PointerEvent) => {
      if (this.interactionBlocked()) return;
      const screenDx = next.clientX - start.x;
      const screenDy = next.clientY - start.y;
      if (!clones && Math.hypot(screenDx, screenDy) < 4) return;
      if (!clones) {
        const usedNodeIds = new Set(this.document.nodes.map((node) => node.id));
        const idMap = new Map<string, string>();
        clones = sourceNodes.map((source) => {
          const clone = structuredClone(source) as CanvasNode;
          clone.id = this.nextDuplicateNodeId(source.id, usedNodeIds);
          idMap.set(source.id, clone.id);
          return { node: clone, x: source.x, y: source.y };
        });
        this.document.nodes.push(...clones.map(({ node }) => node));
        for (const edge of sourceEdges) {
          const fromNode = idMap.get(edge.fromNode);
          const toNode = idMap.get(edge.toNode);
          if (!fromNode || !toNode) continue;
          this.document.edges.push({
            ...structuredClone(edge),
            id: this.nextEdgeId(),
            fromNode,
            toNode,
          });
        }
        this.selectedIds.clear();
        for (const { node } of clones) this.selectedIds.add(node.id);
        this.selectedEdgeIds.clear();
      }
      const dx = screenDx / this.scale;
      const dy = screenDy / this.scale;
      for (const clone of clones) {
        clone.node.x = clone.x + dx;
        clone.node.y = clone.y + dy;
      }
      this.render();
    };
    const up = () => {
      this.geometryGestures.delete(up);
      window.removeEventListener("pointercancel", up);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      if (clones) void this.persist();
    };
    this.geometryGestures.add(up);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  }

  private nextDuplicateNodeId(sourceId: string, usedIds: Set<string>): string {
    const base = `${sourceId}-copy`;
    let id = base;
    let sequence = 2;
    while (usedIds.has(id)) id = `${base}-${sequence++}`;
    usedIds.add(id);
    return id;
  }

  private beginResize(event: PointerEvent, node: CanvasNode, direction: ResizeDirection = "southeast"): void {
    if (this.interactionBlocked()) return;
    event.preventDefault();
    event.stopPropagation();
    this.surfaceEl.focus({ preventScroll: true });
    this.selectedEdgeIds.clear();
    this.selectedIds.clear();
    this.selectedIds.add(node.id);
    this.updateSelectionClasses();
    const start = {
      pointerX: event.clientX,
      pointerY: event.clientY,
      x: node.x,
      y: node.y,
      width: node.width,
      height: node.height,
    };
    const alignmentTargets = this.alignmentTargets(new Set([node.id]));
    const autoExpandGroups = node.type === "group"
      ? []
      : this.document.nodes.flatMap((candidate) => candidate.type === "group"
        && node.x >= candidate.x
        && node.y >= candidate.y
        && node.x + node.width <= candidate.x + candidate.width
        && node.y + node.height <= candidate.y + candidate.height
        ? [candidate]
        : []);
    const spaceBypass = this.trackGestureSpaceBypass();
    const move = (next: PointerEvent) => {
      if (this.interactionBlocked()) return;
      const dx = (next.clientX - start.pointerX) / this.scale;
      const dy = (next.clientY - start.pointerY) / this.scale;
      const minimumScale = Math.max(MIN_WIDTH / start.width, MIN_HEIGHT / start.height);
      let southeastDriver: "x" | "y" | null = null;
      if (direction === "southeast" && next.shiftKey) {
        const proportionalX = dx / start.width;
        const proportionalY = dy / start.height;
        southeastDriver = Math.abs(proportionalX) >= Math.abs(proportionalY) ? "x" : "y";
        const driver = southeastDriver === "x" ? proportionalX : proportionalY;
        const constrainedScale = Math.max(minimumScale, 1 + driver);
        node.width = start.width * constrainedScale;
        node.height = start.height * constrainedScale;
        node.x = start.x;
        node.y = start.y;
      } else if (direction === "southeast") {
        node.width = Math.max(MIN_WIDTH, start.width + dx);
        node.height = Math.max(MIN_HEIGHT, start.height + dy);
        node.x = start.x;
        node.y = start.y;
      } else if (direction === "left" || direction === "right") {
        const rawWidth = direction === "left" ? start.width - dx : start.width + dx;
        if (next.shiftKey) {
          const constrainedScale = Math.max(minimumScale, rawWidth / start.width);
          node.width = start.width * constrainedScale;
          node.height = start.height * constrainedScale;
          node.y = start.y + (start.height - node.height) / 2;
        } else {
          node.width = Math.max(MIN_WIDTH, rawWidth);
          node.height = start.height;
          node.y = start.y;
        }
        node.x = direction === "left" ? start.x + start.width - node.width : start.x;
      } else {
        const rawHeight = direction === "top" ? start.height - dy : start.height + dy;
        if (next.shiftKey) {
          const constrainedScale = Math.max(minimumScale, rawHeight / start.height);
          node.width = start.width * constrainedScale;
          node.height = start.height * constrainedScale;
          node.x = start.x + (start.width - node.width) / 2;
        } else {
          node.width = start.width;
          node.height = Math.max(MIN_HEIGHT, rawHeight);
          node.x = start.x;
        }
        node.y = direction === "top" ? start.y + start.height - node.height : start.y;
      }
      if (!spaceBypass.pressed()) {
        this.snapResize(node, direction, start, next.shiftKey, alignmentTargets, southeastDriver);
        for (const group of autoExpandGroups) this.expandGroupToContain(group, [node]);
      }
      this.render();
    };
    const up = () => {
      this.geometryGestures.delete(up);
      window.removeEventListener("pointercancel", up);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      spaceBypass.dispose();
      void this.persist();
    };
    this.geometryGestures.add(up);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  }

  private beginConnection(event: PointerEvent, node: CanvasNode, side: CanvasSide): void {
    if (this.interactionBlocked()) return;
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    this.surfaceEl.focus({ preventScroll: true });
    this.selectedEdgeIds.clear();
    this.selectedIds.clear();
    this.selectedIds.add(node.id);
    this.updateSelectionClasses();
    this.containerEl.classList.add("is-connecting");
    const svg = this.viewportEl.querySelector<SVGSVGElement>(".canvas-edges");
    if (!svg) return;
    const preview = document.createElementNS(svg.namespaceURI, "path");
    preview.classList.add("canvas-edge-preview");
    const from = this.sidePoint(node, side);
    preview.setAttribute("d", this.edgePath(from, side, from, side));
    svg.appendChild(preview);
    const toWorld = (pointer: PointerEvent): Point => {
      const rect = this.surfaceEl.getBoundingClientRect();
      return {
        x: (pointer.clientX - rect.left - this.pan.x) / this.scale,
        y: (pointer.clientY - rect.top - this.pan.y) / this.scale,
      };
    };
    const move = (next: PointerEvent) => {
      if (finished || !this.renderOwner.admissionAllowed) return;
      preview.setAttribute("d", this.edgePath(from, side, toWorld(next), this.oppositeSide(side)));
    };
    let finished = false;
    const cleanup = () => {
      if (finished) return;
      finished = true;
      record.finished = true;
      if (this.connectionPreview === record) this.connectionPreview = null;
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancelFromPointer);
      preview.remove();
      this.containerEl.classList.remove("is-connecting");
      if (this.transientGestureCancel === cancel) this.transientGestureCancel = null;
    };
    const cancel = () => cleanup();
    const cancelFromPointer = () => { if (!finished && this.renderOwner.admissionAllowed) cancel(); };
    const up = (next: PointerEvent) => {
      if (finished || !this.renderOwner.admissionAllowed) return;
      cleanup();
      const target = [...this.viewportEl.querySelectorAll<HTMLElement>(".canvas-node-connection-handle")].find((handle) => {
        const rect = handle.getBoundingClientRect();
        return next.clientX >= rect.left && next.clientX <= rect.right && next.clientY >= rect.top && next.clientY <= rect.bottom;
      });
      const targetNodeId = target?.dataset.nodeId;
      const targetSide = target?.dataset.side as CanvasSide | undefined;
      if (targetNodeId && targetSide) {
        if (targetNodeId === node.id) return;
        const targetNode = this.document.nodes.find((candidate) => candidate.id === targetNodeId);
        if (!targetNode) return;
        const edge: CanvasEdge = {
          id: this.nextEdgeId(),
          fromNode: node.id,
          fromSide: side,
          fromEnd: "none",
          toNode: targetNode.id,
          toSide: targetSide,
          toEnd: "arrow",
        };
        this.document.edges.push(edge);
        this.selectedIds.clear();
        this.selectedEdgeIds.clear();
        this.selectedEdgeIds.add(edge.id);
        this.render();
        void this.persist();
        return;
      }
      const nodeBody = [...this.viewportEl.querySelectorAll<HTMLElement>(".canvas-node")].reverse().find((candidate) => {
        const rect = candidate.getBoundingClientRect();
        return next.clientX >= rect.left && next.clientX <= rect.right && next.clientY >= rect.top && next.clientY <= rect.bottom;
      });
      if (nodeBody) return;
      const worldPoint = toWorld(next);
      this.app.showMenu(next, [
        { title: "Add text card", action: () => this.addConnectedTextCard(node, side, worldPoint) },
        {
          title: "Add note from vault",
          action: () => this.openFilePicker("note", worldPoint, (file) => this.addConnectedFileCard(node, side, file, worldPoint)),
        },
        {
          title: "Add media from vault",
          action: () => this.openFilePicker("media", worldPoint, (file) => this.addConnectedFileCard(node, side, file, worldPoint)),
        },
        {
          title: "Add web page",
          action: () => this.openWebPagePrompt(worldPoint, (url) => this.addConnectedLinkCard(node, side, url, worldPoint)),
        },
      ]);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancelFromPointer);
    this.cancelTransientGesture();
    this.transientGestureCancel = cancel;
    const record: ConnectionPreview = { document: this.document, file: this.file, filePath: this.file?.path ?? null, vault: this.app.vault, vaultRoot: this.app.vault.root, bytes: this.getText(), node: node,  preview, parent: svg, cancel, dispose: cleanup, finished: false };
    this.connectionPreview = record;
  }

  private addConnectedTextCard(source: CanvasNode, sourceSide: CanvasSide, worldPoint: Point): void {
    if (this.interactionBlocked()) return;
    const node: CanvasTextNode = {
      id: this.nextTextNodeId(),
      type: "text",
      x: worldPoint.x - TEXT_NODE_WIDTH / 2,
      y: worldPoint.y - TEXT_NODE_HEIGHT / 2,
      width: TEXT_NODE_WIDTH,
      height: TEXT_NODE_HEIGHT,
      text: "",
    };
    const targetSide = this.oppositeSide(sourceSide);
    const edge: CanvasEdge = {
      id: this.nextEdgeId(),
      fromNode: source.id,
      fromSide: sourceSide,
      fromEnd: "none",
      toNode: node.id,
      toSide: targetSide,
      toEnd: "arrow",
    };
    this.document.nodes.push(node);
    this.document.edges.push(edge);
    this.selectedEdgeIds.clear();
    this.selectedIds.clear();
    this.selectedIds.add(node.id);
    this.render();
    const el = this.viewportEl.querySelector<HTMLElement>(`.canvas-node[data-node-id="${CSS.escape(node.id)}"]`);
    if (!el) return;
    this.editTextNode(el, node, true, () => {
      this.document.edges = this.document.edges.filter((candidate) => candidate !== edge);
      this.selectedEdgeIds.clear();
      this.selectedIds.clear();
      if (this.document.nodes.includes(source)) this.selectedIds.add(source.id);
    });
  }

  private addConnectedFileCard(source: CanvasNode, sourceSide: CanvasSide, file: TFile, worldPoint: Point): void {
    if (this.interactionBlocked()) return;
    this.addConnectedCard(source, sourceSide, this.createFileCard(file, worldPoint));
  }

  private addConnectedLinkCard(source: CanvasNode, sourceSide: CanvasSide, url: string, worldPoint: Point): void {
    if (this.interactionBlocked()) return;
    this.addConnectedCard(source, sourceSide, this.createLinkCard(url, worldPoint));
  }

  private addConnectedCard(source: CanvasNode, sourceSide: CanvasSide, node: CanvasNode): void {
    if (this.interactionBlocked()) return;
    if (!this.document.nodes.includes(source)) return;
    const edge: CanvasEdge = {
      id: this.nextEdgeId(),
      fromNode: source.id,
      fromSide: sourceSide,
      fromEnd: "none",
      toNode: node.id,
      toSide: this.oppositeSide(sourceSide),
      toEnd: "arrow",
    };
    this.document.nodes.push(node);
    this.document.edges.push(edge);
    this.selectedEdgeIds.clear();
    this.selectedIds.clear();
    this.selectedIds.add(node.id);
    this.render();
    void this.persist();
  }

  private nextEdgeId(): string {
    const ids = new Set(this.document.edges.map((edge) => edge.id));
    let sequence = 1;
    while (ids.has(`edge-${sequence}`)) sequence += 1;
    return `edge-${sequence}`;
  }

  private touchNodeAt(clientX: number, clientY: number): string | null {
    const candidates = [...this.viewportEl.querySelectorAll<HTMLElement>(".canvas-node")].reverse();
    return candidates.find((node) => {
      const rect = node.getBoundingClientRect();
      return clientX >= rect.left && clientX <= rect.right && clientY >= rect.top && clientY <= rect.bottom;
    })?.dataset.nodeId ?? null;
  }

  private selectTouchNode(id: string): void {
    const node = this.document.nodes.find((candidate) => candidate.id === id);
    if (!node) return;
    this.selectedEdgeIds.clear();
    this.selectedIds.clear();
    this.selectedIds.add(id);
    this.updateSelectionClasses();
    this.containerEl.dataset.canvasSelected = id;
  }

  private beginTouchNodeDrag(id: string): void {
    const node = this.document.nodes.find((candidate) => candidate.id === id);
    if (!node) return;
    this.touchDragSnapshot = { id, x: node.x, y: node.y };
    this.containerEl.dataset.canvasGesture = "node-drag";
    this.containerEl.dataset.canvasDirty = "true";
  }

  private moveTouchNode(id: string, screenDx: number, screenDy: number): void {
    const snapshot = this.touchDragSnapshot;
    const node = this.document.nodes.find((candidate) => candidate.id === id);
    if (!snapshot || !node || snapshot.id !== id) return;
    node.x = snapshot.x + screenDx / this.scale;
    node.y = snapshot.y + screenDy / this.scale;
    this.render();
  }

  private commitTouchNodeDrag(): void {
    if (!this.touchDragSnapshot) return;
    this.touchDragSnapshot = null;
    this.containerEl.dataset.canvasGesture = "idle";
    void this.persist();
  }

  private rollbackTouchNodeDrag(): void {
    const snapshot = this.touchDragSnapshot;
    if (!snapshot) return;
    const node = this.document.nodes.find((candidate) => candidate.id === snapshot.id);
    if (node) {
      node.x = snapshot.x;
      node.y = snapshot.y;
    }
    this.touchDragSnapshot = null;
    this.containerEl.dataset.canvasGesture = "idle";
    this.containerEl.dataset.canvasDirty = String(this.hasUnacknowledgedChanges());
    this.render();
  }

  private releaseTouchCaptures(): void {
    for (const id of this.capturedTouchPointers) {
      if (this.surfaceEl.hasPointerCapture?.(id)) this.surfaceEl.releasePointerCapture(id);
    }
    this.capturedTouchPointers.clear();
    this.containerEl.dataset.canvasCapturedPointers = "0";
  }

  private cancelTouchGesture(): void {
    this.touchGesture.cancel();
    this.releaseTouchCaptures();
    this.containerEl.dataset.canvasGesture = "idle";
  }

  private cancelTransientGesture(): void {
    const cancel = this.transientGestureCancel;
    this.transientGestureCancel = null;
    cancel?.();
  }

  private installTouchControls(): void {
    const point = (event: PointerEvent) => ({ pointerId: event.pointerId, x: event.clientX, y: event.clientY });
    this.surfaceEl.addEventListener("pointerdown", (event) => {
      if (this.interactionBlocked() || this.isEmbeddedInteraction(event.target)) return;
      if (event.pointerType !== "touch" || (event.target as HTMLElement).closest(
        "button, textarea, input, .canvas-edge-hit, .canvas-edge-endpoint-handle, .canvas-edge-endpoint-touch-hit, .canvas-node-connection-handle, .canvas-node-connection-touch-hit, .canvas-node-resize-handle, .canvas-node-resize-touch-hit, .canvas-node-resize-edge"
      )) return;
      event.preventDefault();
      event.stopPropagation();
      this.touchGesture.down(point(event));
      this.capturedTouchPointers.add(event.pointerId);
      try { this.surfaceEl.setPointerCapture(event.pointerId); } catch { /* cancellation owns cleanup */ }
      this.containerEl.dataset.canvasCapturedPointers = String(this.capturedTouchPointers.size);
      this.containerEl.dataset.canvasGesture = "touch";
    }, { capture: true, passive: false });
    this.surfaceEl.addEventListener("pointermove", (event) => {
      if (this.interactionBlocked()) return;
      if (event.pointerType !== "touch" || !this.capturedTouchPointers.has(event.pointerId)) return;
      event.preventDefault();
      this.touchGesture.move(point(event));
    }, { capture: true, passive: false });
    this.surfaceEl.addEventListener("pointerup", (event) => {
      if (event.pointerType !== "touch" || !this.capturedTouchPointers.has(event.pointerId)) return;
      event.preventDefault();
      this.touchGesture.up(point(event));
      if (this.surfaceEl.hasPointerCapture?.(event.pointerId)) this.surfaceEl.releasePointerCapture(event.pointerId);
      this.capturedTouchPointers.delete(event.pointerId);
      this.containerEl.dataset.canvasCapturedPointers = String(this.capturedTouchPointers.size);
      if (this.capturedTouchPointers.size === 0) this.containerEl.dataset.canvasGesture = "idle";
    }, { capture: true, passive: false });
    this.surfaceEl.addEventListener("pointercancel", (event) => {
      if (event.pointerType === "touch") this.cancelTouchGesture();
    }, { capture: true });
    const visibility = () => {
      if (document.visibilityState !== "visible") {
        this.cancelTouchGesture();
        this.cancelTransientGesture();
      }
    };
    document.addEventListener("visibilitychange", visibility);
    this.touchCleanups.push(() => document.removeEventListener("visibilitychange", visibility));
    const viewport = window.visualViewport;
    if (viewport) {
      const syncKeyboard = () => {
        const offset = Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop);
        this.containerEl.style.setProperty("--canvas-keyboard-offset", `${offset}px`);
        const editor = this.containerEl.querySelector<HTMLElement>(".canvas-node-text-editor:focus");
        if (editor) editor.scrollIntoView({ block: "nearest" });
      };
      viewport.addEventListener("resize", syncKeyboard);
      viewport.addEventListener("scroll", syncKeyboard);
      this.touchCleanups.push(
        () => viewport.removeEventListener("resize", syncKeyboard),
        () => viewport.removeEventListener("scroll", syncKeyboard),
      );
      syncKeyboard();
    }
  }

  private readonly pendingEditorReveals = new WeakMap<HTMLElement, NativeEditorReveal>();
  private readonly editorRevealEvents = new WeakMap<Event, NativeEditorReveal>();

  /** Capture before the target handler; an existing editor is never a new reveal request. */
  private beginNativeEditorReveal(event: KeyboardEvent | MouseEvent): void {
    if (!event.isTrusted || !(event.target instanceof HTMLElement) || !this.renderOwner.admissionAllowed) return;
    if (event.type === "keydown" && ((event as KeyboardEvent).key !== "Enter" || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey)) return;
    const table = event.target.closest<HTMLElement>(".bases-table-container");
    if (!table || table.closest(".canvas-surface") !== this.surfaceEl) return;
    if (table.querySelector(".bases-cell-input")) { this.pendingEditorReveals.delete(table); return; }
    const cell = event.type === "dblclick" ? event.target.closest<HTMLElement>(".bases-cell") : event.target === table ? table.querySelector<HTMLElement>(".bases-cell.is-active") : null;
    const nodeElement = table.closest<HTMLElement>(".canvas-node"), presentation = nodeElement && this.nodePresentations.get(nodeElement.dataset.nodeId ?? "");
    const baseElement = table.closest(".base-view");
    const writer = this.renderOwner.writers().find(value => (value as { viewType?: string; containerEl?: HTMLElement } | null)?.viewType === "base" && (value as { containerEl: HTMLElement }).containerEl === baseElement) as { renderOwner: RenderScope } | undefined;
    if (!cell || cell.closest(".bases-table-container") !== table || !nodeElement || presentation?.el !== nodeElement || !writer?.renderOwner.admissionAllowed) return;
    const request: NativeEditorReveal = { table, cell, node: presentation.node, nodeElement, version: presentation.version, file: this.file, path: this.file?.path, vault: this.app.vault, vaultRoot: this.app.vault.root, scope: writer.renderOwner, token: writer.renderOwner.captureToken(), canvasScope: this.renderOwner, pan: { ...this.pan }, scale: this.scale };
    this.pendingEditorReveals.set(table, request); this.editorRevealEvents.set(event, request);
  }

  /** Bubble observes the exact newly created input, before any deferred replacement. */
  private finishNativeEditorReveal(event: Event): void {
    const request = this.editorRevealEvents.get(event); this.editorRevealEvents.delete(event);
    if (!request || this.pendingEditorReveals.get(request.table) !== request) return;
    const input = request.cell.querySelector<HTMLInputElement>(".bases-cell-input");
    if (!input || document.activeElement !== input) { this.pendingEditorReveals.delete(request.table); return; }
    queueMicrotask(() => {
      const current = () => {
        const presentation = this.nodePresentations.get(request.node.id);
        return this.pendingEditorReveals.get(request.table) === request && request.canvasScope === this.renderOwner && request.scope.admissionAllowed && request.token.current()
          && this.file === request.file && this.file?.path === request.path && this.app.vault === request.vault && this.app.vault.root === request.vaultRoot
          && this.document.nodes.includes(request.node) && presentation?.node === request.node && presentation.el === request.nodeElement && presentation.version === request.version && presentation.signature === this.presentationSignature(request.node)
          && this.isLiveNodeRender(request.version, request.nodeElement) && request.table.isConnected && input.isConnected && request.cell.contains(input)
          && request.cell.closest(".bases-table-container") === request.table && request.table.closest(".canvas-node") === request.nodeElement && request.table.closest(".canvas-surface") === this.surfaceEl && request.cell.querySelector(".bases-cell-input") === input && document.activeElement === input
          && this.pan.x === request.pan.x && this.pan.y === request.pan.y && this.scale === request.scale && Number.isFinite(this.scale) && this.scale > 0;
      };
      if (current()) {
        const delta = nativeEditorVerticalReveal(input, this.surfaceEl, this.viewportEl);
        if (delta !== null && delta !== 0 && current() && Number.isFinite(this.pan.y + delta)) { this.pan = { x: this.pan.x, y: this.pan.y + delta }; this.updateTransform(); }
      }
      if (this.pendingEditorReveals.get(request.table) === request) this.pendingEditorReveals.delete(request.table);
    });
  }

  private installCameraControls(): void {
    this.surfaceEl.addEventListener("keydown", event => this.beginNativeEditorReveal(event), true);
    this.surfaceEl.addEventListener("dblclick", event => this.beginNativeEditorReveal(event), true);
    this.surfaceEl.addEventListener("keydown", event => this.finishNativeEditorReveal(event));
    this.surfaceEl.addEventListener("dblclick", event => this.finishNativeEditorReveal(event));
    const isEmptyDropTarget = (target: EventTarget | null) => target === this.surfaceEl || target === this.viewportEl;
    this.surfaceEl.addEventListener("dragover", (event) => {
      if (this.interactionBlocked()) return;
      const types = event.dataTransfer?.types;
      if (
        !isEmptyDropTarget(event.target)
        || !types
        || ![VAULT_FILE_DRAG_MIME, "text/uri-list", "text/plain"].some((type) => types.includes(type))
      ) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "copy";
    });
    this.surfaceEl.addEventListener("drop", (event) => {
      if (this.interactionBlocked()) return;
      const transfer = event.dataTransfer;
      if (!isEmptyDropTarget(event.target) || !transfer) return;
      if (transfer.types.includes(VAULT_FILE_DRAG_MIME)) {
        event.preventDefault();
        event.stopPropagation();
        const path = transfer.getData(VAULT_FILE_DRAG_MIME);
        if (!isValidVaultFileDragPath(path)) return;
        const item = this.app.vault.getAbstractFileByPath(path);
        if (!item) return;
        const worldPoint = this.screenToWorld(event.clientX, event.clientY);
        if (item.kind === "file") {
          if (item.path === this.file?.path) return;
          this.addFileCardAt(item, worldPoint);
          return;
        }
        if (!item.path) return;
        const prefix = `${item.path}/`;
        const files = this.app.vault.getFiles()
          .filter((file) => file.path.startsWith(prefix) && file.path !== this.file?.path)
          .sort((a, b) => a.path.localeCompare(b.path));
        this.addFileCardsAt(files, worldPoint);
        return;
      }
      const canonicalUrl = normalizeDroppedWebUrl(transfer);
      if (!canonicalUrl) return;
      event.preventDefault();
      event.stopPropagation();
      this.addLinkCardAt(canonicalUrl, this.screenToWorld(event.clientX, event.clientY));
    });
    this.surfaceEl.addEventListener("dblclick", (event) => {
      if (this.interactionBlocked()) return;
      if (event.target !== this.surfaceEl && event.target !== this.viewportEl) return;
      this.addTextCardAt(this.screenToWorld(event.clientX, event.clientY));
    });
    this.surfaceEl.addEventListener("contextmenu", (event) => {
      if (this.interactionBlocked()) return;
      if (event.target !== this.surfaceEl && event.target !== this.viewportEl) return;
      event.preventDefault();
      event.stopPropagation();
      const worldPoint = this.screenToWorld(event.clientX, event.clientY);
      this.app.showMenu(event, [
        { title: "Add note from vault", action: () => this.openFilePicker("note", worldPoint) },
        { title: "Add media from vault", action: () => this.openFilePicker("media", worldPoint) },
        { title: "Add web page", action: () => this.openWebPagePrompt(worldPoint) },
        { title: "Create group", action: () => this.openGroupPrompt(worldPoint) },
      ]);
    });
    this.surfaceEl.addEventListener("pointerdown", (event) => {
      if (this.interactionBlocked()) return;
      if (event.pointerType === "touch") return;
      if (event.target !== this.surfaceEl && event.target !== this.viewportEl) return;
      this.artifactLodPool?.exitInteract();
      this.surfaceEl.focus({ preventScroll: true });
      if (event.button !== 0 && event.button !== 1) return;
      const selectionSnapshot = new Set(this.selectedIds);
      this.clearSelection();
      const isPan = event.button === 1 || (event.button === 0 && this.spacePressed);
      if (event.button === 0 && !isPan) {
        event.preventDefault();
        const rect = this.surfaceEl.getBoundingClientRect();
        const start = { x: event.clientX, y: event.clientY };
        let marqueeEl: HTMLElement | null = null;
        const move = (next: PointerEvent) => {
          if (this.interactionBlocked()) return;
          if (!marqueeEl && Math.hypot(next.clientX - start.x, next.clientY - start.y) < 4) return;
          if (!marqueeEl) {
            marqueeEl = document.createElement("div");
            marqueeEl.className = "canvas-marquee";
            this.surfaceEl.appendChild(marqueeEl);
          }
          const left = Math.min(start.x, next.clientX);
          const top = Math.min(start.y, next.clientY);
          const right = Math.max(start.x, next.clientX);
          const bottom = Math.max(start.y, next.clientY);
          Object.assign(marqueeEl.style, {
            left: `${left - rect.left}px`,
            top: `${top - rect.top}px`,
            width: `${right - left}px`,
            height: `${bottom - top}px`,
          });
          const worldLeft = (left - rect.left - this.pan.x) / this.scale;
          const worldTop = (top - rect.top - this.pan.y) / this.scale;
          const worldRight = (right - rect.left - this.pan.x) / this.scale;
          const worldBottom = (bottom - rect.top - this.pan.y) / this.scale;
          this.selectedIds.clear();
          if (event.shiftKey) {
            for (const id of selectionSnapshot) this.selectedIds.add(id);
          }
          for (const node of this.document.nodes) {
            if (
              node.x <= worldRight
              && node.x + node.width >= worldLeft
              && node.y <= worldBottom
              && node.y + node.height >= worldTop
            ) this.selectedIds.add(node.id);
          }
          this.updateSelectionClasses();
        };
        const up = () => {
          this.geometryGestures.delete(up);
          window.removeEventListener("pointercancel", up);
          marqueeEl?.remove();
          window.removeEventListener("pointermove", move);
          window.removeEventListener("pointerup", up);
        };
        this.geometryGestures.add(up);
        window.addEventListener("pointermove", move);
        window.addEventListener("pointerup", up);
        window.addEventListener("pointercancel", up);
        return;
      }
      if (!isPan) return;
      event.preventDefault();
      const start = { x: event.clientX, y: event.clientY, panX: this.pan.x, panY: this.pan.y };
      const move = (next: PointerEvent) => { this.pan = { x: start.panX + next.clientX - start.x, y: start.panY + next.clientY - start.y }; this.updateTransform(); };
      const up = () => { this.geometryGestures.delete(up); window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); window.removeEventListener("pointercancel", up); };
      this.geometryGestures.add(up);
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", up);
      window.addEventListener("pointercancel", up);
    });
    this.surfaceEl.addEventListener("keydown", (event) => this.handleKeyDown(event));
    this.surfaceEl.addEventListener("keyup", (event) => {
      if (event.code === "Space") this.spacePressed = false;
    });
    this.surfaceEl.addEventListener("blur", (event) => {
      if (!this.surfaceEl.contains(event.relatedTarget as Node | null)) this.spacePressed = false;
    });
    this.surfaceEl.addEventListener("wheel", (event) => {
      const target = event.target instanceof HTMLElement ? event.target : null;
      const scrollable = target?.closest<HTMLElement>(".canvas-node-text, .canvas-node-note");
      const nodeId = scrollable?.closest<HTMLElement>(".canvas-node")?.dataset.nodeId;
      if (
        !event.ctrlKey
        && !event.metaKey
        && !event.shiftKey
        && !this.spacePressed
        && scrollable
        && nodeId
        && this.selectedIds.has(nodeId)
        && scrollable.scrollHeight > scrollable.clientHeight
      ) return;
      event.preventDefault();
      if (event.ctrlKey || event.metaKey || this.spacePressed) {
        const rect = this.surfaceEl.getBoundingClientRect();
        this.zoomAt(Math.exp(-event.deltaY * 0.001), { x: event.clientX - rect.left, y: event.clientY - rect.top });
      } else if (event.shiftKey) {
        this.pan.x -= event.deltaY || event.deltaX;
        this.updateTransform();
      } else {
        this.pan.x -= event.deltaX;
        this.pan.y -= event.deltaY;
        this.updateTransform();
      }
    }, { passive: false });
  }

  private handleKeyDown(event: KeyboardEvent): void {
    if (this.interactionBlocked()) return;
    const target = event.target as HTMLElement;
    if (target.matches("textarea, input, [contenteditable=true]")) return;
    const modifier = event.ctrlKey || event.metaKey;
    const key = event.key.toLowerCase();
    if (modifier && (key === "z" || key === "y")) {
      event.preventDefault();
      event.stopPropagation();
      if (key === "y" || event.shiftKey) void this.restoreHistory("redo");
      else void this.restoreHistory("undo");
      return;
    }
    if (event.shiftKey && (event.code === "Digit1" || event.code === "Digit2")) {
      event.preventDefault();
      event.stopPropagation();
      if (event.code === "Digit1") this.fitToContent();
      else this.fitToSelection();
      return;
    }
    if (event.code === "Space") {
      this.spacePressed = true;
      event.preventDefault();
      return;
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "a") {
      event.preventDefault();
      this.selectedEdgeIds.clear();
      this.selectedIds.clear();
      for (const node of this.document.nodes) this.selectedIds.add(node.id);
      this.updateSelectionClasses();
      return;
    }
    if ((event.key === "Backspace" || event.key === "Delete") && (this.selectedEdgeIds.size > 0 || this.selectedIds.size > 0)) {
      event.preventDefault();
      this.deleteSelection();
    }
  }

  private async deleteSelection(): Promise<void> {
    if (this.interactionBlocked()) return;
    const nodes = new Set(this.selectedIds); const edges = new Set(this.selectedEdgeIds);
    const affected = edges.size ? [] : this.document.nodes.filter(node => nodes.has(node.id));
    await this.changePresentations(affected, () => this.deleteSelectionPrepared(nodes, edges));
  }

  private deleteSelectionPrepared(nodes: ReadonlySet<string>, edges: ReadonlySet<string>): void {
    if (edges.size > 0) {
      this.document.edges = this.document.edges.filter((edge) => !edges.has(edge.id));
    } else if (nodes.size > 0) {
      const removedNodes = nodes;
      this.document.nodes = this.document.nodes.filter((node) => !removedNodes.has(node.id));
      this.document.edges = this.document.edges.filter((edge) => !removedNodes.has(edge.fromNode) && !removedNodes.has(edge.toNode));
    } else {
      return;
    }
    this.selectedIds.clear();
    this.selectedEdgeIds.clear();
    this.render();
    void this.persist();
  }

  private buildCameraControls(): HTMLElement {
    const controls = document.createElement("div");
    controls.className = "canvas-controls";
    const actions: Array<{ action: string; label: string; title: string; run: () => void }> = [
      { action: "zoom-in", label: "+", title: "Zoom in", run: () => this.zoomAroundCenter(1.2) },
      { action: "zoom-out", label: "−", title: "Zoom out", run: () => this.zoomAroundCenter(1 / 1.2) },
      { action: "fit", label: "Fit", title: "Zoom to fit", run: () => this.fitToContent() },
      { action: "reset", label: "100%", title: "Reset zoom", run: () => this.resetCamera() },
    ];
    for (const { action, label, title, run } of actions) {
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.canvasAction = action;
      button.title = title;
      button.setAttribute("aria-label", title);
      button.textContent = label;
      button.addEventListener("click", run);
      controls.appendChild(button);
    }
    return controls;
  }

  private buildCanvasToolbar(): HTMLElement {
    const toolbar = document.createElement("div");
    toolbar.className = "canvas-toolbar";
    const action = (title: string, iconName: string, run: () => void, mobileOnly = false) => {
      const button = document.createElement("button");
      button.type = "button";
      button.title = title;
      button.setAttribute("aria-label", title);
      const icon = document.createElement("span");
      setIcon(icon, iconName);
      button.appendChild(icon);
      button.addEventListener("click", () => {
        if (!this.interactionBlocked()) run();
      });
      if (mobileOnly) button.dataset.mobileOnly = "true";
      toolbar.appendChild(button);
      return button;
    };
    action("Add text card", "file-plus", () => this.addTextCardAt(this.viewportCenter()));
    action("Add note from vault", "file-text", () => this.openFilePicker("note"));
    action("Add media from vault", "image-plus", () => this.openFilePicker("media"));
    action("Add web page", "globe", () => this.openWebPagePrompt());
    action("Add group", "group", () => this.openGroupPrompt());
    if (document.body.classList.contains("is-mobile")) {
      action("Select all cards", "scan", () => {
        this.selectedEdgeIds.clear();
        this.selectedIds.clear();
        for (const node of this.document.nodes) this.selectedIds.add(node.id);
        this.updateSelectionClasses();
      }, true);
      action("Undo Canvas change", "undo-2", () => { void this.restoreHistory("undo").catch(() => {}); }, true);
      action("Redo Canvas change", "redo-2", () => { void this.restoreHistory("redo").catch(() => {}); }, true);
    }
    return toolbar;
  }

  private zoomAroundCenter(factor: number): void {
    this.zoomAt(factor, { x: this.surfaceEl.clientWidth / 2, y: this.surfaceEl.clientHeight / 2 });
  }

  private zoomAt(factor: number, cursor: Point): void {
    const world = { x: (cursor.x - this.pan.x) / this.scale, y: (cursor.y - this.pan.y) / this.scale };
    const next = Math.max(MIN_SCALE, Math.min(MAX_SCALE, this.scale * factor));
    this.pan = { x: cursor.x - world.x * next, y: cursor.y - world.y * next };
    this.scale = next;
    this.updateTransform();
  }

  private fitToContent(): void {
    if (this.document.nodes.length === 0) {
      this.resetCamera();
      return;
    }
    this.fitToNodes(this.document.nodes);
  }

  private fitToSelection(): void {
    let nodes = this.document.nodes.filter((node) => this.selectedIds.has(node.id));
    if (nodes.length === 0 && this.selectedEdgeIds.size > 0) {
      const endpointIds = new Set<string>();
      for (const edge of this.document.edges) {
        if (!this.selectedEdgeIds.has(edge.id)) continue;
        endpointIds.add(edge.fromNode);
        endpointIds.add(edge.toNode);
      }
      nodes = this.document.nodes.filter((node) => endpointIds.has(node.id));
    }
    if (nodes.length > 0) this.fitToNodes(nodes);
  }

  private fitToNodes(nodes: CanvasNode[]): void {
    this.fitToBounds({
      left: Math.min(...nodes.map((node) => node.x)),
      top: Math.min(...nodes.map((node) => node.y)),
      right: Math.max(...nodes.map((node) => node.x + node.width)),
      bottom: Math.max(...nodes.map((node) => node.y + node.height)),
    });
  }

  private fitToBounds({ left, top, right, bottom }: Bounds): void {
    const padding = 80;
    const width = Math.max(1, right - left);
    const height = Math.max(1, bottom - top);
    this.scale = Math.max(MIN_SCALE, Math.min(MAX_SCALE,
      (this.surfaceEl.clientWidth - padding * 2) / width,
      (this.surfaceEl.clientHeight - padding * 2) / height,
    ));
    this.pan = {
      x: this.surfaceEl.clientWidth / 2 - (left + width / 2) * this.scale,
      y: this.surfaceEl.clientHeight / 2 - (top + height / 2) * this.scale,
    };
    this.updateTransform();
  }

  private resetCamera(): void {
    this.pan = { ...DEFAULT_PAN };
    this.scale = 1;
    this.updateTransform();
  }

  private updateTransform(): void {
    this.viewportEl.style.transform = `translate(${this.pan.x}px, ${this.pan.y}px) scale(${this.scale})`;
    this.viewportEl.style.setProperty("--canvas-scale", String(this.scale));
    for (const hit of this.viewportEl.querySelectorAll<SVGCircleElement>(".canvas-edge-endpoint-touch-hit")) {
      hit.setAttribute("r", String(22 / this.scale));
    }
    this.containerEl.dataset.scale = String(this.scale);
    this.containerEl.dataset.panX = String(this.pan.x);
    this.containerEl.dataset.panY = String(this.pan.y);
  }

  private queueOwnedWrite(key: string, write: (token?: RenderToken) => Promise<void>, retry = false): Promise<void> {
    if (this.renderOwner?.closed || this.conflictReadOnly) return Promise.resolve();
    if (this.vaultSwitching) {
      this.persistRequestedWhileSuspended = true;
      return Promise.resolve();
    }
    if (this.renderOwner && !this.renderOwner.admissionAllowed) { this.persistRequestedWhileSuspended = true; return Promise.resolve(); }
    const previous = this.persistQueue;
    const operation = async (token?: RenderToken): Promise<void> => { await previous.catch(() => {}); token?.check(); await write(token); };
    this.persistQueue = this.renderOwner ? retry ? this.renderOwner.retry(operation, key) : this.renderOwner.run(operation, key) : operation();
    // Most Canvas commands intentionally fire-and-forget; attach a rejection
    // observer while preserving the rejected queue for pause/switch callers.
    void this.persistQueue.catch(() => {});
    return this.persistQueue;
  }

  private persist(retry = false): Promise<void> { return this.queueOwnedWrite("canvas-save", token => this.doPersist(token), retry); }

  private async doPersist(token?: RenderToken): Promise<void> {
    if (!this.file || this.recoveryError !== null) return;
    const text = serializeCanvas(this.document);
    if (text === this.pendingKnownText || (this.pendingKnownText === null && this.matchesLastKnownDocument())) return;
    const prior = this.lastKnownText;
    this.pendingKnownText = text;
    this.containerEl.dataset.canvasDirty = "true";
    delete this.containerEl.dataset.canvasSaveError;
    this.setSaveStatus("Saving Canvas…", false, false);
    // Our own write echoes back through the vault's "modify" event (Vault.modify
    // updates its content cache and triggers synchronously, before this await
    // resolves and before lastKnownText below is updated) — reloadFromFile's
    // guard compares against the not-yet-updated lastKnownText and can never
    // catch it. Without this flag, every successful persist spuriously replays
    // reloadFromFile(true), swapping this.document for a freshly parsed clone
    // and silently discarding any in-flight edit (a just-typed text change, a
    // just-dropped node) that hasn't itself reached disk yet.
    this.suppressReconcileModify = true;
    try {
      token?.check();
      await this.app.vault.modify(this.file, text);
      if (prior !== null) this.pushHistory(this.undoStack, prior);
      this.redoStack.length = 0;
      this.lastKnownText = text;
      if (!token || token.current()) {
        this.containerEl.dataset.canvasDirty = "false";
        this.containerEl.dataset.canvasSaved = text;
        this.setSaveStatus("Canvas saved", false, false);
      }
    } catch (error) {
      // The write never reached the vault, so it never fired (and therefore
      // never consumed) the "modify" event that would otherwise clear this.
      this.suppressReconcileModify = false;
      this.containerEl.dataset.canvasSaveError = error instanceof Error ? error.message : String(error);
      this.containerEl.dataset.canvasDirty = "true";
      this.setSaveStatus("Canvas save failed", true, true);
      throw error;
    } finally {
      if (this.pendingKnownText === text) this.pendingKnownText = null;
    }
  }

  private restoreHistoryInteraction(): void {
    if (this.historyInProgress || this.historyPriorInert == null || this.vaultSwitching || this.renderOwner && !this.renderOwner.admissionAllowed) return;
    // A superseding conflict may have refused preparation while history owned
    // the barrier. Its old projection was already retired: keep those controls
    // disabled, while releasing the header and recovery banner outside it.
    if (this.conflictReadOnly) this.surfaceEl.inert = true;
    this.containerEl.inert = this.historyPriorInert;
    this.historyPriorInert = null;
  }

  private recoverNativeWrites(failures: readonly RenderFailure[]): void {
    this.restoreHistoryInteraction();
    const conversion = failures.find(failure => failure.key.startsWith("conversion:"));
    if (conversion) {
      const id = conversion.key.slice("conversion:".length); const name = this.pendingConversionNames.get(id);
      if (name !== undefined) this.setSaveStatus("Canvas conversion paused; its created note and draft are preserved.", true, () => this.convertTextNodeToFile(id, name));
    } else if (failures.some(failure => failure.key === "history") && this.pendingHistory) {
      const direction = this.pendingHistory;
      this.render();
      this.setSaveStatus("Canvas history save failed", true, () => this.restoreHistory(direction));
    } else if (failures.some(failure => failure.key === "canvas-save")) this.setSaveStatus("Canvas save failed", true, true);
  }

  private setSaveStatus(message: string, failed: boolean, retry: boolean | (() => Promise<void>)): void {
    this.saveStatusEl.replaceChildren();
    this.saveStatusEl.setAttribute("role", failed ? "alert" : "status");
    const text = document.createElement("span");
    text.textContent = message;
    this.saveStatusEl.appendChild(text);
    if (retry) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = "Retry Canvas save";
      button.addEventListener("click", () => { const task = typeof retry === "function" ? retry() : this.persist(true); void task.catch(() => {}); });
      this.saveStatusEl.appendChild(button);
    }
  }

  /** Refuse gestures before pauseAutosave can cancel or roll them back. */
  assertWorkspaceLoadReady(): void { this.assertNativeCloseReady(); }

  private assertNativeCloseReady(allowedPreview?: () => void): void {
    if (this.recoveryError !== null || this.conflictReadOnly) throw new Error("Resolve Canvas recovery or conflict before loading a workspace.");
    if (this.presentationChangeInProgress || this.presentationRetirementFailed || this.historyInProgress || this.geometryGestures.size) throw new Error("Finish or recover the Canvas presentation change before loading a workspace.");
    for (const presentation of this.nodePresentations.values()) if (presentation.el.querySelector(".canvas-node-text-editor")) throw new Error("Finish or cancel the Canvas text draft before loading a workspace.");
    if ((this.transientGestureCancel && this.transientGestureCancel !== allowedPreview) || this.touchDragSnapshot || this.touchGesture.pointerIds().length) throw new Error("Finish the Canvas gesture before loading a workspace.");
    if (this.persistRequestedWhileSuspended) throw new Error("Canvas changed during the workspace operation. Retry after its edits are saved.");
  }

  async settleWorkspaceLoad(): Promise<void> {
    this.assertWorkspaceLoadReady(); await this.persistQueue; this.assertWorkspaceLoadReady();
    this.persistQueue = this.persistQueue.then(() => this.doPersist());
    await this.persistQueue; this.assertWorkspaceLoadReady();
  }

  async prepareVaultSwitch(): Promise<void> {
    this.vaultSwitching = true;
    await this.artifactLodPool?.dispose();
    await this.persistQueue;
  }

  cancelVaultSwitch(): void {
    this.vaultSwitching = false;
    if (this.persistRequestedWhileSuspended) {
      this.persistRequestedWhileSuspended = false;
      void this.persist();
    }
  }

  async pauseAutosave(): Promise<void> {
    this.vaultSwitching = true;
    this.cancelTransientGesture();
    this.touchGesture.finish();
    this.releaseTouchCaptures();
    this.containerEl.inert = true;
    this.containerEl.setAttribute("aria-busy", "true");
    await this.persistQueue;
  }

  resumeAutosave(): void {
    this.containerEl.inert = false;
    this.containerEl.removeAttribute("aria-busy");
    this.cancelVaultSwitch();
  }

  private clearHistory(): void {
    this.undoStack.length = 0;
    this.redoStack.length = 0;
  }

  private pushHistory(stack: string[], snapshot: string): void {
    stack.push(snapshot);
    if (stack.length > HISTORY_LIMIT) stack.splice(0, stack.length - HISTORY_LIMIT);
  }

  private async restoreHistory(direction: "undo" | "redo"): Promise<void> {
    if (this.conflictReadOnly || this.renderOwner && !this.renderOwner.admissionAllowed) return;
    const source = direction === "undo" ? this.undoStack : this.redoStack;
    if (!source.length) return;
    let task: Promise<void> | undefined;
    const changed = await this.changePresentations(this.document.nodes, () => {
      this.pendingHistory = direction;
      this.historyInProgress = true;
      this.historyPriorInert = this.containerEl.inert;
      this.containerEl.inert = true;
      task = this.queueOwnedWrite("history", token => this.restoreHistoryNative(direction, token), true).finally(() => {
        this.historyInProgress = false;
        this.restoreHistoryInteraction();
      });
      void task.then(() => { this.pendingHistory = null; }, () => {});
    });
    if (changed) await task;
  }

  private async restoreHistoryNative(direction: "undo" | "redo", token?: RenderToken): Promise<void> {
    if (!this.file || this.recoveryError !== null) return;
    const source = direction === "undo" ? this.undoStack : this.redoStack;
    const target = direction === "undo" ? this.redoStack : this.undoStack;
    const snapshot = source[source.length - 1];
    const current = this.lastKnownText;
    if (snapshot === undefined || current === null) return;
    let restored: CanvasDocument;
    try {
      restored = parseCanvas(snapshot);
    } catch {
      return;
    }
    const currentDocument = this.document; const file = this.file; const conflict = this.conflictGeneration;
    this.containerEl.dataset.canvasDirty = "true";
    // Same self-write echo as doPersist() (see the comment there): this write
    // must not let its own "modify" event bounce back into a spurious reload.
    this.suppressReconcileModify = true;
    try {
      token?.check();
      await this.app.vault.modify(file, snapshot);
      // The in-flight write is acknowledged, but a newer conflict owns the
      // projection now. Suppress stale publication without inventing a failed
      // write that could permanently block its recovery.
      if (this.file !== file || this.conflictGeneration !== conflict) return;
      this.document = restored;
      this.selectedIds.clear();
      this.selectedEdgeIds.clear();
      if (!token || token.current()) this.render();
      source.pop();
      this.pushHistory(target, current);
      this.lastKnownText = snapshot;
      if (!token || token.current()) {
        this.containerEl.dataset.canvasDirty = "false";
        this.containerEl.dataset.canvasSaved = snapshot;
        delete this.containerEl.dataset.canvasSaveError;
      }
    } catch (error) {
      this.suppressReconcileModify = false;
      if (this.file === file && this.conflictGeneration === conflict) {
        this.document = currentDocument;
        this.containerEl.dataset.canvasSaveError = error instanceof Error ? error.message : String(error);
        if (!token || token.current()) this.render();
      }
      throw error;
    }
  }
}
