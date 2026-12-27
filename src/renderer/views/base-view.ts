import { nativeBackgroundVisibility, type BackgroundVisibility, type BackgroundEditCapture } from "../workspaces/background-visibility";
import { rejectPausedBaseEdit, type BaseSyncFocusReceipt } from "./bases/paused-edit";
import { SourceOwnedNavigation, captureNavigationOrigin } from "../markdown/source-owned-navigation";
import { nativeRenderOwnership, ScopeCancelled, type RenderScope, type RenderToken, type RenderFailure } from "../workspaces/render-ownership";
import type { App } from "../app";
import { parseBaseFile, runQuery, type BaseDefinition, type BaseViewDefinition, type QueryResult } from "../bases";
import { stringifyBaseFile } from "../bases/base-file-write";
import { buildExportMatrix, matrixToCsv, matrixToTsv } from "../bases/base-export";
import { valueToDisplayString } from "../bases/coerce";
import { matchesSearch } from "../bases/search-match";
import type { QueryRow } from "../bases/query-engine";
import { enumerateFrontmatterKeys, frontmatterKeyForColumn, parseEditedValue, resolveColumns } from "../bases/columns";
import { PromptModal } from "../modals/modals";
import type { TFile } from "../types";
import { buildViewHeaderNavButtons, type View } from "../workspace";
import { openFilterEditor, type FilterEditorScope } from "./bases/filter-editor";
import { patchFrontmatter, patchFrontmatterText } from "../frontmatter-io";
import { openPropertiesMenu } from "./bases/properties-menu";
import { openSortGroupMenu, type SortGroupValue } from "./bases/sort-group-menu";
import { BasesTableView, type RowHeight } from "./bases/table-view";
import { BasesCardsView } from "./bases/cards-view";
import { BasesToolbar, type BaseViewTypeOption, type ToolbarHandlers } from "./bases/toolbar";
import { BasesPluginViewHost } from "./bases/plugin-view-host";
import { BUILTIN_BASES_VIEW_NAMES, BUILTIN_BASES_VIEW_TYPES } from "../api/bases-view";
import { parseExpression } from "../bases/parser";
import type { Expr } from "../bases/ast";

interface FailedBaseRow {
  file: TFile;
  filePath: string;
  ownerFile: TFile | null;
  ownerPath: string | null;
  vault: unknown;
  columnPath: string;
  rawText: string;
  sequence: number;
}

const DEFAULT_CARD_ASPECT_RATIO = 16 / 9;
const DEFAULT_CARD_SIZE = 240;

const FILE_NAMESPACE_FIELDS = [
  "file.name",
  "file.path",
  "file.folder",
  "file.ext",
  "file.size",
  "file.ctime",
  "file.mtime",
  "file.tags",
  "file.links",
  "file.backlinks",
  "file.embeds",
];

/**
 * Whether a freshly-read `.base` text should be discarded rather than parsed.
 *
 * A zero-length read of a file we already hold a definition for is not an empty
 * base — it is a read that observed a write in flight, because writing a file
 * truncates it before it refills. The window is small but it is hit in normal
 * use: a plugin-provided view persists its own settings into the `.base` (the
 * Kanban board writes column and card order on every drag), each write raises a
 * `modify` event, and the reload that event triggers can land inside it.
 *
 * Parsing `""` yields a definition with no views, which `applyText` would
 * "repair" by synthesizing the default table view and switching to it — hiding
 * a plugin's board behind a table. Worse, `this.def` is what the next persist
 * writes back, so that synthesized default would overwrite the user's real view
 * configuration, along with every passthrough key commit 2 exists to preserve.
 * Data loss, from a read that happened to be early.
 *
 * A base with genuinely no views is only reachable on first load, before any
 * definition exists — which is why the guard requires one. The trade is that
 * emptying a `.base` externally (`> Board.base`) is ignored until it has
 * content again; keeping the last good definition is the safer failure.
 */
export function shouldIgnoreBaseReload(text: string, currentViewCount: number): boolean {
  return text.trim() === "" && currentViewCount > 0;
}

function defaultBaseYaml(): string {
  return stringifyBaseFile({
    filters: undefined,
    formulas: {},
    properties: {},
    summaries: {},
    views: [{ type: "table", name: "Table" }],
  });
}

/**
 * The Bases view: parses a `.base` file, runs its current view's query, and
 * renders the toolbar plus the active view type (Table or Cards). File-backed
 * like `MarkdownView`, mirroring its `containerEl`/`setFile`/header structure.
 */
export class BaseView implements View {
  readonly viewType = "base";
  containerEl: HTMLElement;
  file: TFile | null = null;

  private headerEl: HTMLElement;
  private titleEl: HTMLElement;
  private bodyEl: HTMLElement;
  private errorEl: HTMLElement;

  private toolbar: BasesToolbar;
  private tableView: BasesTableView;
  private cardsView: BasesCardsView;
  private pluginViewHost: BasesPluginViewHost;

  private def: BaseDefinition | null = null;
  private currentViewName = "";
  private searchQuery = "";
  private rowHeights = new Map<string, RowHeight>();
  private lastColumns: string[] = [];
  private lastResult: QueryResult | null = null;
  private renderScheduled = false;
  private projectionRefreshPending = false;
  /**
   * The exact text we last knew to be on disk for this file — set both
   * right before `persist()` writes it (predicting the write's outcome)
   * and every time `reloadFromDisk()` actually reads it. Used to make the
   * "did our own file change externally?" check idempotent against content
   * rather than a single-consume flag.
   *
   * This file's writes are echoed by up to *two* "modify" events: one
   * synchronous one from `Vault.modify()` itself, and a second, later one
   * from the main-process chokidar watcher noticing the same write on disk
   * (see `src/main/main.ts`'s `startWatcher`). A single-consume "skip the
   * next reload" flag only absorbs the first of those — the later watcher
   * echo would still trigger a real `reloadFromDisk()`, which replaces
   * `this.def` with freshly parsed objects and silently orphans any view/def
   * object reference an already-open Sort/Filter/Properties panel is still
   * holding (its next edit would land on the orphaned object and never
   * reach the file — this caused a real, reproducible flake in
   * `bases.spec.ts`). Comparing content instead is immune to however many
   * duplicate/delayed echoes arrive: if the file's current text already
   * matches what we expect, there's nothing to reload.
   */
  private lastKnownText: string | null = null;
  private pendingKnownText: string | null = null;
  // Invalidate at persist admission, pending/known transitions, apply, and
  // file/inline/open/close lifecycle changes (see ADR0041).
  private definitionRevision = 0;
  private reloadOwnerGeneration = 0;
  private nativeLifecycleGeneration = 0;
  private reloadRequestGeneration = 0;
  private reloadHandledGeneration = 0;
  private reloadInFlight: Promise<void> | null = null;
  private reloadClosed = false;
  private vaultSwitching = false;
  private persistRequestedWhileSuspended = false;
  private suppressReconcileModify = false;
  private sourceEdit: { file: TFile; columnPath: string; rawText: string; originalText: Promise<string> } | null = null;
  private readonly sourcePersistsInFlight = new Set<Promise<void>>();
  private readonly sourcePersistPaths = new Map<Promise<void>, string>();
  private readonly rowFailures = new Map<string, FailedBaseRow>();
  private retainedNativeFailures: readonly RenderFailure[] = [];
  private rowSubmissionSequence = 0;
  private rowRefreshFailed = false;
  private definitionWritesPending = 0;
  private sourceConflictReadOnly = false;
  private readonly saveStatusEl: HTMLElement;
  private readonly mobileCleanups: Array<() => void> = [];

  /**
   * When set, this base is an *embedded* base (a ```base code block in a
   * note) rather than a standalone `.base` file: `this.file` is the host
   * note (supplying the `this` context and new-file folder), reads come from
   * the inline YAML, and persistence goes through this callback (which
   * rewrites the code block in the host note) instead of `vault.modify`.
   */
  private inlinePersist: ((text: string) => Promise<void>) | null = null;

  private readonly onVaultChange = (changedFile?: TFile) => {
    if (!nativeRenderOwnership(this.app).admissionOpen) return;
    if (changedFile && this.file && changedFile.path === this.file.path) {
      if (this.suppressReconcileModify) {
        this.suppressReconcileModify = false;
        return;
      }
      // For an embedded base the host note's own changes must NOT be
      // re-parsed as base YAML — the inline text we hold is authoritative,
      // and our own persist writes back to that same host note (ignoring it
      // here also avoids a write→modify→reload loop).
      if (this.inlinePersist) return;
      void this.reloadIfChangedExternally().catch(error => { if (!(error instanceof ScopeCancelled)) this.app.notify(`Could not reload Base: ${error instanceof Error ? error.message : String(error)}`); });
      return;
    }
    if (changedFile && [...this.sourcePersistPaths.values()].includes(changedFile.path)) return;
    // Some other file changed (a row's frontmatter was edited, a note was
    // created/deleted, etc.) — re-run the query against the current
    // (unchanged) `.base` definition, no need to re-parse it from disk.
    this.scheduleRerender();
  };

  /**
   * The metadata cache emits "resolved" as the last step of every index mutation. A formula/group column reads
   * frontmatter at query time, so a board built while notes were still being indexed (or one that missed an
   * intermediate "changed" echo) would otherwise stay stale: on macOS CI a Kanban grouped by `formula.*` was
   * observed with the cache correct but cards still in the unresolved-formula column. Re-running the query once the
   * index settles makes the board converge regardless of how the intermediate events were coalesced or dropped.
   */
  private readonly onMetadataResolved = () => {
    if (!nativeRenderOwnership(this.app).admissionOpen) return;
    this.scheduleRerender();
  };

  /** Re-parse from disk only if the file's current content differs from what we last wrote/read — see `lastKnownText`'s doc comment. */
  private reloadIfChangedExternally(): Promise<void> {
    this.reloadRequestGeneration++;
    return this.startExternalReloadDrain();
  }

  private startExternalReloadDrain(): Promise<void> {
    if (this.reloadInFlight) return this.reloadInFlight;
    // Register before running: synchronous modify echoes may request a reload,
    // but the write itself must never await the drain waiting on its tail.
    const operation = Promise.resolve().then(() => {
      const reload = (token?: RenderToken) => this.drainExternalReloads(token);
      return this.renderOwner ? this.renderOwner.run(reload) : reload();
    });
    const task: Promise<void> = operation.then(() => {
      if (this.reloadInFlight === task) this.reloadInFlight = null;
      // Include requests arriving between the drain's final check and cleanup
      // in the same coalesced promise rather than silently losing the last one.
      if (!this.reloadClosed && this.reloadHandledGeneration !== this.reloadRequestGeneration) return this.startExternalReloadDrain();
    }, error => {
      if (this.reloadInFlight === task) this.reloadInFlight = null;
      // A rejected write/read is not an invitation to replace a failed draft.
      throw error;
    });
    this.reloadInFlight = task;
    return task;
  }

  private async drainExternalReloads(token?: RenderToken): Promise<void> {
    for (;;) {
      const request = this.reloadRequestGeneration;
      const file = this.file, vault = this.app.vault, root = vault.root;
      const path = file?.path, owner = this.reloadOwnerGeneration;
      const inline = this.inlinePersist, revision = this.definitionRevision;
      const currentOwner = () => !this.reloadClosed && owner === this.reloadOwnerGeneration
        && this.file === file && file?.path === path && this.app.vault === vault
        && vault.root === root && this.inlinePersist === inline;
      if (!file || inline || !currentOwner()) { this.reloadHandledGeneration = request; return; }
      const tail = this.persistQueue;
      token?.check();
      await tail; // Even an already-rejected tail must reject this drain.
      if (!currentOwner()) { this.reloadHandledGeneration = request; return; }
      if (tail !== this.persistQueue || revision !== this.definitionRevision || request !== this.reloadRequestGeneration) continue;
      const cached = vault.getCachedContent(path!);
      if (cached !== undefined && cached === this.lastKnownText) { this.reloadHandledGeneration = request; return; }
      const text = await vault.read(file); token?.check();
      if (!currentOwner()) { this.reloadHandledGeneration = request; return; }
      if (tail !== this.persistQueue || revision !== this.definitionRevision || request !== this.reloadRequestGeneration) continue;
      if (text !== (this.pendingKnownText ?? this.lastKnownText)) await this.applyText(text);
      this.reloadHandledGeneration = request;
      // applyText advances the local revision itself; only a new request needs
      // another iteration after a current result has been accepted.
      if (request === this.reloadRequestGeneration) return;
    }
  }

  readonly renderOwner: RenderScope;
  readonly sourceNavigation: SourceOwnedNavigation;
  readonly backgroundVisibility: BackgroundVisibility;
  private releaseBackgroundEdit?: () => void;
  constructor(private app: App, parentOwner?: RenderScope, sourceNavigation?: SourceOwnedNavigation, backgroundVisibility?: BackgroundVisibility) {
    const options = this.nativeRenderOptions();
    this.renderOwner = parentOwner ? parentOwner.child(options) : nativeRenderOwnership(app).create(this, options);
    this.sourceNavigation = sourceNavigation ?? new SourceOwnedNavigation({
      capture: () => {
        const leaf = app.workspace.findLeafForView(this), file = this.file, vault = app.vault, root = vault.root, token = this.renderOwner.captureToken();
        if (!leaf) throw new ScopeCancelled();
        return () => {
          if (app.workspace.findLeafForView(this) !== leaf || leaf.view !== this || this.file !== file || app.vault !== vault || vault.root !== root) throw new ScopeCancelled();
          token.check();
        };
      },
      preflight: () => this.renderOwner.assertRetirementReady(),
      execute: (request, validate) => {
        const leaf = app.workspace.findLeafForView(this); if (!leaf) throw new ScopeCancelled();
        return app.navigateFromSource(request, leaf, validate);
      },
      notify: message => app.notify(message),
    });
    this.backgroundVisibility = backgroundVisibility ?? nativeBackgroundVisibility(app, this, () => [this.reloadOwnerGeneration, this.nativeLifecycleGeneration, this.definitionRevision]);
    this.releaseBackgroundEdit = this.backgroundVisibility.register(() => this.captureBackgroundEdit());
    this.containerEl = document.createElement("div");
    this.containerEl.className = "base-view";

    this.headerEl = document.createElement("div");
    this.headerEl.className = "view-header";
    const left = document.createElement("div");
    left.className = "view-header-left";
    left.appendChild(buildViewHeaderNavButtons());
    const titleContainer = document.createElement("div");
    titleContainer.className = "view-header-title-container mod-at-start mod-fade mod-at-end";
    this.titleEl = document.createElement("div");
    this.titleEl.className = "view-header-title";
    titleContainer.appendChild(this.titleEl);
    this.headerEl.append(left, titleContainer);

    const handlers: ToolbarHandlers = {
      onSwitchView: (name) => this.switchView(name),
      onAddView: (type) => this.addView(type),
      onSetViewType: (type) => this.setViewType(type),
      onRenameView: (name) => this.renameView(name),
      onDeleteView: (name) => this.deleteView(name),
      onMoveView: (name, dir) => this.moveView(name, dir),
      onOpenFilter: (anchorEl) => this.openFilterPanel(anchorEl),
      onOpenSort: (anchorEl) => this.openSortPanel(anchorEl),
      onOpenProperties: (anchorEl) => this.openPropertiesPanel(anchorEl),
      onSearch: (query) => this.setSearchQuery(query),
      onNewFile: () => this.createNewFileInFolder(),
      onRowHeightChange: (height) => this.setRowHeight(height),
      onCopy: () => void this.copyViewToClipboard(),
      onExportCsv: () => this.exportViewAsCsv(),
    };
    this.toolbar = new BasesToolbar(app, handlers);

    this.errorEl = document.createElement("div");
    this.errorEl.className = "bases-error";
    this.errorEl.style.display = "none";

    this.tableView = new BasesTableView(app, {
      onOpenFile: (file, newTab) => { void this.sourceNavigation.prepareNavigation({ kind: "file", file, newTab }, captureNavigationOrigin(this.renderOwner)).dispatch(); },
      onEditCell: (file, columnPath, rawText) => this.editCell(file, columnPath, rawText),
      preserveBackgroundBlur: input => this.backgroundVisibility.preserves(input),
      onEditStart: (file, columnPath, rawText) => this.beginSourceEdit(file, columnPath, rawText),
      onEditDraft: (rawText) => { if (this.sourceEdit) this.sourceEdit.rawText = rawText; },
      onEditEnd: identity => this.endSourceEdit(identity),
    }, this.sourceNavigation, this.renderOwner);

    this.cardsView = new BasesCardsView(app, {
      onOpenFile: (file, newTab) => { void this.sourceNavigation.prepareNavigation({ kind: "file", file, newTab }, captureNavigationOrigin(this.renderOwner)).dispatch(); },
    }, this.sourceNavigation, this.renderOwner);

    this.bodyEl = document.createElement("div");
    this.bodyEl.className = "base-view-body";
    this.saveStatusEl = document.createElement("div");
    this.saveStatusEl.className = "bases-save-status";
    this.saveStatusEl.setAttribute("role", "status");
    this.saveStatusEl.setAttribute("aria-live", "polite");
    this.pluginViewHost = new BasesPluginViewHost(app, () => void this.persist());

    this.bodyEl.append(
      this.toolbar.containerEl,
      this.saveStatusEl,
      this.errorEl,
      this.tableView.containerEl,
      this.cardsView.containerEl,
      this.pluginViewHost.containerEl
    );

    this.containerEl.append(this.headerEl, this.bodyEl);
    if (document.body.classList.contains("is-mobile") && window.visualViewport) {
      const viewport = window.visualViewport;
      const syncKeyboard = () => {
        const offset = Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop);
        this.containerEl.style.setProperty("--bases-keyboard-offset", `${offset}px`);
        this.containerEl.querySelector<HTMLElement>(".bases-cell-input:focus")?.scrollIntoView({ block: "nearest", inline: "nearest" });
      };
      viewport.addEventListener("resize", syncKeyboard);
      viewport.addEventListener("scroll", syncKeyboard);
      this.mobileCleanups.push(
        () => viewport.removeEventListener("resize", syncKeyboard),
        () => viewport.removeEventListener("scroll", syncKeyboard),
      );
      syncKeyboard();
    }
  }

  getDisplayText(): string {
    return this.file?.basename ?? "Base";
  }

  getIcon(): string {
    return "layout-grid";
  }

  getFile(): TFile | null {
    return this.file;
  }

  /**
   * Serialized state for `WorkspaceLeaf.getViewState()` / workspace restore.
   * The `.base` file path is the whole of this view's identity — everything
   * else (active view name, filters, sort) lives in the file itself. Named
   * `file` to match the `PersistedLeaf.file` convention used for markdown and
   * canvas tabs. An *embedded* base has no tab of its own and is never
   * serialized, so the host-note case doesn't need special handling here.
   */
  getState(): { file: string | null } {
    return { file: this.file?.path ?? null };
  }

  /**
   * Restore from `getState()`. Deliberately tolerant: a `.base` file that was
   * deleted or renamed while Geode was closed leaves an empty Bases tab
   * rather than throwing out of `setViewState` (which restore does not catch
   * per-leaf).
   */
  async setState(state: unknown): Promise<void> {
    const filePath = (state as { file?: unknown } | null)?.file;
    if (typeof filePath !== "string") return;
    const file = this.app.vault.getFileByPath(filePath);
    if (!file) return;
    await this.setFile(file);
  }

  setFile(file: TFile, requireValid = false): Promise<void> {
    return this.renderOwner ? this.renderOwner.run(token => this.setFileNative(file, requireValid, token)) : this.setFileNative(file, requireValid);
  }

  private async setFileNative(file: TFile, requireValid: boolean, token?: RenderToken): Promise<void> {
    this.definitionRevision++; this.reloadOwnerGeneration++;
    await this.persistQueue;
    await Promise.all([...this.sourcePersistsInFlight]);
    token?.check();
    const text = await this.app.vault.read(file);
    token?.check();
    const parsed = parseBaseFile(text);
    if (requireValid && "error" in parsed) throw new Error(`Couldn't parse base: ${parsed.error}`);
    this.tableView.resetForFile();
    this.tableView.cancelNavigation();
    this.cardsView.destroy();
    this.pluginViewHost.destroy();
    this.sourceEdit = null;
    this.sourceConflictReadOnly = false;
    this.vaultSwitching = false;
    this.persistRequestedWhileSuspended = false;
    this.suppressReconcileModify = false;
    this.inlinePersist = null;
    this.searchQuery = "";
    this.currentViewName = "";
    this.rowHeights.clear();
    this.lastColumns = [];
    this.lastResult = null;
    this.containerEl.querySelector(".bases-conflict-state")?.remove();
    delete this.containerEl.dataset.basesConflictPath;
    this.setSaveStatus("", false);
    this.definitionRevision++; this.reloadOwnerGeneration++;
    this.file = file;
    this.containerEl.inert = false;
    this.bodyEl.inert = false;
    this.tableView.setReadOnly(false);
    this.titleEl.textContent = file.basename;
    await this.applyText(text);
  }

  /**
   * Mount this base from inline YAML — an embedded ```base code block. The
   * host note supplies the `this` context and the folder for the "New"
   * button; edits persist via `persist` (which rewrites the code block in
   * the note). Used by the Markdown renderer for embedded bases; the tab
   * header is hidden since an embed has no tab of its own.
   */
  mountInline(
    hostFile: TFile,
    text: string,
    persist: (text: string) => Promise<void>,
    viewName?: string
  ): Promise<void> {
    const initialize = async (token?: RenderToken) => {
      this.definitionRevision++; this.reloadOwnerGeneration++;
      token?.check(); this.inlinePersist = persist; this.file = hostFile; this.markEmbedded();
      if (viewName) this.currentViewName = viewName;
      await this.applyText(text); token?.check();
    };
    return this.renderOwner ? this.renderOwner.run(initialize) : initialize();
  }

  /** Hide the tab-style header and mark the container as an embed — used when this view is embedded/transcluded inside a note. */
  markEmbedded(): void {
    this.headerEl.style.display = "none";
    this.containerEl.classList.add("bases-embed-view");
  }

  /** Select a specific view by name (used by `![[File.base#ViewName]]` transclusion); no-op if it doesn't exist. */
  selectView(name: string): void {
    if (!this.def || !this.def.views.some((v) => v.name === name)) return;
    this.currentViewName = name;
    this.runAndRender();
  }

  private async reloadFromDisk(): Promise<void> {
    if (!this.file) return;
    const text = await this.app.vault.read(this.file);
    await this.applyText(text);
  }

  /** Parse `text` (freshly read from disk) into `this.def` and re-render. Records `text` as the current known-good state (see `lastKnownText`). */
  private async applyText(text: string): Promise<void> {
    // Leave `lastKnownText` alone too: this read told us nothing, so the next
    // one must still count as a change.
    if (shouldIgnoreBaseReload(text, this.def?.views.length ?? 0)) return;
    this.definitionRevision++;
    this.lastKnownText = text;
    const parsed = parseBaseFile(text);
    if ("error" in parsed) {
      this.showError(`Couldn't parse base: ${parsed.error}`);
      return;
    }
    this.def = parsed.def;
    if (this.def.views.length === 0) this.def.views.push({ type: "table", name: "Table" });
    if (document.body.classList.contains("is-mobile") && this.file) {
      const saved = localStorage.getItem(`geode:bases-view:${encodeURIComponent(this.app.vault.root)}:${encodeURIComponent(this.file.path)}`);
      if (saved && this.def.views.some((view) => view.name === saved)) this.currentViewName = saved;
    }
    if (!this.def.views.some((v) => v.name === this.currentViewName)) {
      this.currentViewName = this.def.views[0].name;
    }
    this.runAndRender();
  }

  async acceptExternalText(text: string): Promise<void> {
    await this.applyText(text);
    this.suppressReconcileModify = true;
  }

  onOpen(): void {
    this.reloadClosed = false; this.definitionRevision++; this.reloadOwnerGeneration++;
    this.app.vault.on("modify", this.onVaultChange);
    this.app.vault.on("create", this.onVaultChange);
    this.app.vault.on("delete", this.onVaultChange);
    this.app.metadataCache.on("changed", this.onVaultChange);
    this.app.metadataCache.on("resolved", this.onMetadataResolved);
    this.pluginViewHost.notifyConnected();
  }

  onClose(): Promise<void> { return this.renderOwner?.close() ?? this.closeNative(); }

  onReveal(): void { this.backgroundVisibility?.reveal(); this.pluginViewHost.notifyConnected(); }

  private async closeNative(): Promise<void> {
    this.reloadClosed = true; this.definitionRevision++; this.reloadOwnerGeneration++;
    try { await Promise.all([this.persistQueue, ...this.sourcePersistsInFlight]); }
    catch (error) { this.reloadClosed = false; this.reloadOwnerGeneration++; throw error; }
    this.releaseBackgroundEdit?.(); this.releaseBackgroundEdit = undefined;
    this.app.vault.off("modify", this.onVaultChange);
    this.app.vault.off("create", this.onVaultChange);
    this.app.vault.off("delete", this.onVaultChange);
    this.app.metadataCache.off("changed", this.onVaultChange);
    this.app.metadataCache.off("resolved", this.onMetadataResolved);
    this.tableView.cancelNavigation();
    this.cardsView.destroy();
    this.pluginViewHost.destroy();
    this.sourceEdit = null;
    for (const cleanup of this.mobileCleanups.splice(0)) cleanup();
  }

  private scheduleRerender(): void {
    if (this.renderScheduled) return;
    this.renderScheduled = true;
    queueMicrotask(() => {
      this.renderScheduled = false;
      this.runAndRender();
    });
  }

  /** Show `message` instead of any layout — including a plugin-rendered one, which would otherwise stay on screen under the error. */
  private showError(message: string): void {
    this.errorEl.textContent = message;
    this.errorEl.style.display = "";
    this.tableView.containerEl.style.display = "none";
    this.cardsView.containerEl.style.display = "none";
    this.pluginViewHost.hide();
  }

  /**
   * Hide the error. Layout visibility is deliberately NOT set here — it is
   * `renderActiveView`'s job, and it runs immediately after. Deciding it in
   * both places meant this one showed the table for any non-cards type,
   * including a plugin-rendered view that renderActiveView then had to undo.
   */
  private clearError(): void {
    this.errorEl.style.display = "none";
  }

  private currentView(): BaseViewDefinition | null {
    return this.def?.views.find((v) => v.name === this.currentViewName) ?? null;
  }

  private knownPropertyKeys(): string[] {
    const files = this.app.vault.getMarkdownFiles();
    return enumerateFrontmatterKeys(files, (f) => this.app.metadataCache.getFileCache(f)?.frontmatter ?? null);
  }

  /**
   * Base-level formulas, parsed. A plugin view's entries evaluate lazily and
   * may reference `formula.*`, so they need the same parsed formula map
   * `runQuery` builds internally.
   */
  private parsedFormulas(): Record<string, Expr> {
    const out: Record<string, Expr> = {};
    for (const [name, text] of Object.entries(this.def?.formulas ?? {})) {
      const parsed = parseExpression(text);
      if ("expr" in parsed) out[name] = parsed.expr;
    }
    return out;
  }

  private allPropertyPaths(): string[] {
    if (!this.def) return FILE_NAMESPACE_FIELDS;
    return [
      ...FILE_NAMESPACE_FIELDS,
      ...this.knownPropertyKeys().map((k) => `note.${k}`),
      ...Object.keys(this.def.formulas).map((n) => `formula.${n}`),
    ];
  }

  private canRefreshProjection(): boolean {
    if (this.sourceEdit || this.tableView.editIdentity) { this.projectionRefreshPending = true; return false; }
    this.projectionRefreshPending = false;
    return true;
  }

  private runAndRender(): void {
    if (!this.canRefreshProjection()) return;
    if (!this.def || !this.file) return;
    const view = this.currentView();
    if (!view) return;

    const knownKeys = this.knownPropertyKeys();
    const columns = resolveColumns(view.order, knownKeys);
    this.lastColumns = columns;

    const queryColumns = view.type === "cards" && view.image && !columns.includes(view.image)
      ? [...columns, view.image]
      : columns;
    const viewForQuery: BaseViewDefinition = { ...view, order: queryColumns };
    const defForQuery: BaseDefinition = {
      ...this.def,
      views: this.def.views.map((v) => (v === view ? viewForQuery : v)),
    };

    const files = this.app.vault.getMarkdownFiles();
    const result = runQuery(defForQuery, this.currentViewName, files, this.app.vault, this.app.metadataCache, this.file, Date.now());
    if ("error" in result) {
      this.showError(result.error);
      return;
    }
    this.clearError();
    this.lastResult = result;

    this.toolbar.update({
      viewNames: this.def.views.map((v) => v.name),
      currentViewName: this.currentViewName,
      currentViewType: view.type,
      viewTypes: this.creatableViewTypes(),
      currentViewIsBuiltin: !this.pluginViewHost.registrationFor(view.type),
      resultCount: result.rows.length,
      rowHeight: this.rowHeights.get(this.currentViewName) ?? "medium",
    });

    this.renderActiveView(view, result, columns);
  }

  /**
   * Dispatch rendering by `view.type`, keeping only the active layout visible.
   *
   * Plugin-registered layouts are looked up first, then the built-ins. This
   * used to be a hardcoded `type === "cards" ? cards : table`, which — since
   * `BaseViewDefinition.type` is an open `string` — meant an unrecognised type
   * silently rendered as a table rather than reporting that nothing could
   * render it.
   */
  private renderActiveView(view: BaseViewDefinition, result: QueryResult, columns: string[]): void {
    if (!this.canRefreshProjection()) return;
    if (!this.def) return;

    const registration = this.pluginViewHost.registrationFor(view.type);
    if (registration) {
      this.tableView.containerEl.style.display = "none";
      this.cardsView.containerEl.style.display = "none";
      const rendered = this.pluginViewHost.render({
        def: this.def,
        view,
        result,
        columns,
        allPropertyPaths: this.allPropertyPaths(),
        formulas: this.parsedFormulas(),
        thisFile: this.file,
      });
      if (rendered) return;
      // The plugin owns this view type but its view failed to construct.
      // Falling through to the table would silently show a plausible-looking
      // wrong layout — the exact failure this dispatch replaced. Say so.
      this.showError(
        `The "${registration.name}" view could not be loaded. See the developer console for details.`
      );
      return;
    }
    this.pluginViewHost.hide();

    const isCards = view.type === "cards";
    this.tableView.containerEl.style.display = isCards ? "none" : "";
    this.cardsView.containerEl.style.display = isCards ? "" : "none";

    if (isCards) {
      this.cardsView.render(result, {
        columns,
        def: this.def,
        imageProperty: view.image,
        imageFit: view.imageFit ?? "cover",
        imageAspectRatio: view.imageAspectRatio ?? DEFAULT_CARD_ASPECT_RATIO,
        cardSize: view.cardSize ?? DEFAULT_CARD_SIZE,
        searchQuery: this.searchQuery,
      });
    } else {
      this.tableView.render(result, {
        columns,
        def: this.def,
        rowHeight: this.rowHeights.get(this.currentViewName) ?? "medium",
        searchQuery: this.searchQuery,
      });
    }
  }

  /**
   * Serializes concurrent `persist()` calls so two edits fired in quick
   * succession (e.g. a filter panel's property field committing, then its
   * value field committing a moment later) never race two overlapping
   * `vault.modify()` writes against each other — each queued write
   * re-reads `this.def` (already synchronously up to date by the time it
   * actually runs) rather than a stale snapshot from when it was queued.
   */
  private persistQueue: Promise<void> = Promise.resolve();

  private recoverNativeWrites(failures: readonly RenderFailure[]): void {
    this.retainedNativeFailures = failures;
    // Recovery is presentation only. A broken projection must not reclassify
    // bytes already acknowledged by the vault as another failed mutation.
    try {
      if (failures.some(failure => failure.key === "definition")) this.setSaveStatus("Base save failed", true, () => this.persist(true));
      else {
        const record = [...this.rowFailures.values()].find(row => this.rowTargetCurrent(row));
        if (record) this.setSaveStatus("Base save failed", true, () => this.retryFailedRow(record), { file: record.file, columnPath: record.columnPath });
        else if (!failures.length && !this.sourceEdit && !this.rowRefreshFailed) this.setSaveStatus("Base saved", false);
      }
    } catch { this.app.notify("Base save recovery could not refresh its controls."); }
  }

  private rowTargetCurrent(row: FailedBaseRow): boolean {
    return this.app.vault === row.vault && this.file === row.ownerFile && (this.file?.path ?? null) === row.ownerPath && row.file.path === row.filePath && this.app.vault.getFileByPath(row.filePath) === row.file;
  }

  private async retryFailedRow(row: FailedBaseRow): Promise<void> {
    if (!this.rowTargetCurrent(row)) return;
    await this.retryRowEdit(row.file, row.columnPath, row.rawText);
  }

  /** Persist the in-memory definition back to the `.base` file and re-render immediately from that same in-memory state (see `lastKnownText`'s doc comment for why the resulting "modify" event(s) must not trigger a second, object-identity-breaking reload). */
  private persist(retry = false): Promise<void> {
    this.definitionRevision++;
    if (this.renderOwner?.closed) return Promise.resolve();
    if (this.vaultSwitching || (this.renderOwner && !this.renderOwner.admissionAllowed)) {
      this.persistRequestedWhileSuspended = true;
      return Promise.resolve();
    }
    this.definitionWritesPending++;
    const previous = this.persistQueue;
    const write = async (token?: RenderToken) => { await previous.catch(() => {}); token?.check(); await this.doPersist(token); };
    const task = this.renderOwner ? retry ? this.renderOwner.retry(write, "definition") : this.renderOwner.run(write, "definition") : write();
    this.persistQueue = task.finally(() => { this.definitionWritesPending--; });
    void task.then(() => { if (this.renderOwner?.admissionAllowed && !this.renderOwner.hasUnacknowledgedWrites) this.setSaveStatus("Base saved", false); }, () => {});
    void task.catch(() => { if (this.renderOwner?.admissionAllowed) this.setSaveStatus("Base save failed", true, () => this.persist(true)); });
    // UI callbacks are fire-and-forget; retain rejection for pause/load callers.
    void this.persistQueue.catch(() => {});
    return this.persistQueue;
  }

  private async doPersist(token?: RenderToken): Promise<void> {
    if (!this.def || !this.file) return;
    const text = stringifyBaseFile(this.def);
    this.definitionRevision++;
    this.pendingKnownText = text;
    try {
      token?.check();
      if (this.inlinePersist) await this.inlinePersist(text);
      else await this.app.vault.modify(this.file, text);
      this.definitionRevision++;
      this.lastKnownText = text;
    } finally {
      if (this.pendingKnownText === text) { this.definitionRevision++; this.pendingKnownText = null; }
    }
    if (!token || token.current()) this.runAndRender();
  }

  workspaceWritePaths(): string[] {
    return [...new Set([...(this.definitionWritesPending || this.pendingKnownText !== null ? [this.file?.path ?? ""] : []), ...this.sourcePersistPaths.values()])].filter(Boolean);
  }

  assertWorkspaceLoadReady(): void {
    if (this.sourceConflictReadOnly) throw new Error("Resolve Base source conflict or recovery before loading a workspace.");
    if (this.sourceEdit || this.tableView.editIdentity) throw new Error("Finish or cancel the active Base cell draft before loading a workspace.");
    if (this.persistRequestedWhileSuspended) throw new Error("The Base changed during the workspace operation. Retry after its edits are saved.");
  }

  async settleWorkspaceLoad(): Promise<void> {
    this.assertWorkspaceLoadReady();
    await Promise.all([this.persistQueue, ...this.sourcePersistsInFlight]);
    this.assertWorkspaceLoadReady();
  }

  async prepareVaultSwitch(): Promise<void> {
    this.vaultSwitching = true;
    await this.persistQueue;
  }

  cancelVaultSwitch(): void {
    this.vaultSwitching = false;
    if (this.persistRequestedWhileSuspended) {
      this.persistRequestedWhileSuspended = false;
      void this.persist();
    }
  }

  private nativeRenderOptions() {
    return { writer: this, preflightClose: () => this.assertWorkspaceLoadReady(), prepareClose: () => this.settleWorkspaceLoad(), close: () => this.closeNative(), resume: () => { this.nativeLifecycleGeneration++; if (this.file && this.def) this.runAndRender(); }, recover: (failures: readonly RenderFailure[]) => this.recoverNativeWrites(failures) };
  }

  /** Exact native draft authority for its outer source-owner visibility interval. */
  private captureBackgroundEdit(): BackgroundEditCapture | null {
    const table = this.tableView, edit = this.sourceEdit, file = this.file, path = file?.path, vault = this.app.vault, root = vault.root;
    if (!edit || !file || this.vaultSwitching || this.sourceConflictReadOnly) return null;
    const source = edit.file, sourcePath = source.path, raw = edit.rawText, column = edit.columnPath;
    const container = this.containerEl, parent = container.parentElement;
    const generation = this.reloadOwnerGeneration, lifecycle = this.nativeLifecycleGeneration, revision = this.definitionRevision, owner = this.renderOwner;
    return table.captureBackgroundEdit(() => this.tableView === table && this.sourceEdit === edit && edit.file === source && source.path === sourcePath && edit.rawText === raw && edit.columnPath === column &&
      this.file === file && file.path === path && this.app.vault === vault && vault.root === root && this.containerEl === container && container.parentElement === parent &&
      this.renderOwner === owner && owner.admissionAllowed && !owner.hasUnacknowledgedWrites && !this.reloadClosed && !this.sourceConflictReadOnly &&
      this.reloadOwnerGeneration === generation && this.nativeLifecycleGeneration === lifecycle && this.definitionRevision === revision &&
      !this.retainedNativeFailures.length && !this.rowFailures.size && !this.sourcePersistsInFlight.size && !this.definitionWritesPending && !this.rowRefreshFailed);
  }

  /** Built-in App sync guards only; no public View/SDK focus contract. */
  captureSyncGuardFocus(active: () => boolean): BaseSyncFocusReceipt | null {
    const file = this.file, path = file?.path, vault = this.app.vault, root = vault.root;
    const table = this.tableView, container = this.containerEl, body = this.bodyEl;
    const edit = this.sourceEdit, owner = this.renderOwner, generation = this.reloadOwnerGeneration, lifecycle = this.nativeLifecycleGeneration, revision = this.definitionRevision;
    if (!file || !edit || this.vaultSwitching || document.body.inert || this.containerEl.closest("[inert]")) return null;
    const source = edit.file, sourcePath = source.path, column = edit.columnPath, raw = edit.rawText;
    const eligible = () => this.tableView === table && this.containerEl === container && this.bodyEl === body && this.file === file && file.path === path && this.app.vault === vault && vault.root === root && this.sourceEdit === edit && edit.file === source && source.path === sourcePath && edit.columnPath === column && edit.rawText === raw &&
      this.reloadOwnerGeneration === generation && this.nativeLifecycleGeneration === lifecycle && this.definitionRevision === revision && !this.reloadClosed && this.renderOwner === owner && owner.admissionAllowed && !owner.hasUnacknowledgedWrites &&
      !this.sourceConflictReadOnly && !this.retainedNativeFailures.length && !this.rowFailures.size && !this.sourcePersistsInFlight.size && !this.definitionWritesPending && !this.rowRefreshFailed;
    if (!eligible()) return null;
    const receipt = table.captureSyncGuardFocus(active, eligible);
    if (!receipt) return null;
    return { input: receipt.input, discard: () => receipt.discard(), restore: allow => receipt.restore(() => eligible() && !this.vaultSwitching && !document.body.inert && !receipt.input.closest("[inert]") && allow()) };
  }

  async pauseAutosave(): Promise<void> {
    this.vaultSwitching = true;
    this.containerEl.inert = true;
    this.containerEl.setAttribute("aria-busy", "true");
    await this.persistQueue;
  }

  resumeAutosave(): void {
    this.containerEl.inert = false;
    this.bodyEl.inert = this.sourceConflictReadOnly;
    this.containerEl.removeAttribute("aria-busy");
    if (!this.sourceConflictReadOnly) this.cancelVaultSwitch();
  }

  // --- View menu ------------------------------------------------------

  private switchView(name: string): void {
    this.currentViewName = name;
    if (document.body.classList.contains("is-mobile") && this.file) {
      localStorage.setItem(`geode:bases-view:${encodeURIComponent(this.app.vault.root)}:${encodeURIComponent(this.file.path)}`, name);
    }
    this.runAndRender();
  }

  /**
   * Every view type the toolbar may offer: the built-ins, then whatever
   * plugins have registered, each with the display name to show for it.
   *
   * Recomputed per render rather than cached, because a plugin can register or
   * unregister a Bases view at any point in its lifetime — a list captured at
   * construction would miss a plugin that loads after the `.base` file opens.
   */
  private creatableViewTypes(): BaseViewTypeOption[] {
    const types: BaseViewTypeOption[] = [...BUILTIN_BASES_VIEW_NAMES].map(([type, name]) => ({ type, name }));
    for (const [type, registration] of this.app.basesViews) {
      // `registerBasesViewIn` already rejects a built-in type, so this can only
      // fire if that guard is ever relaxed — but a duplicated menu entry is a
      // worse failure than a skipped one.
      if (BUILTIN_BASES_VIEW_TYPES.has(type)) continue;
      types.push({ type, name: registration.name });
    }
    return types;
  }

  addView(type: string = "table"): void {
    new PromptModal(this.app, {
      placeholder: "View name",
      onSubmit: (name) => {
        if (this.renderOwner && !this.renderOwner.admissionAllowed) return;
        if (!this.def || this.def.views.some((v) => v.name === name)) return;
        this.def.views.push({ type, name });
        this.currentViewName = name;
        void this.persist();
      },
    }).open();
  }

  /**
   * Change the current view's type (Table, Cards, or any registered plugin
   * layout), preserving its other settings — including the passthrough keys a
   * plugin view stores, so switching away and back does not lose them.
   */
  private setViewType(type: string): void {
    const view = this.currentView();
    if (!view || view.type === type) return;
    view.type = type;
    void this.persist();
  }

  private renameView(name: string): void {
    new PromptModal(this.app, {
      placeholder: "New view name",
      initialValue: name,
      onSubmit: (newName) => {
        if (this.renderOwner && !this.renderOwner.admissionAllowed) return;
        if (!this.def || newName === name || this.def.views.some((v) => v.name === newName)) return;
        const view = this.def.views.find((v) => v.name === name);
        if (!view) return;
        view.name = newName;
        if (this.currentViewName === name) this.currentViewName = newName;
        void this.persist();
      },
    }).open();
  }

  private deleteView(name: string): void {
    if (!this.def || this.def.views.length <= 1) return;
    const idx = this.def.views.findIndex((v) => v.name === name);
    if (idx === -1) return;
    this.def.views.splice(idx, 1);
    if (this.currentViewName === name) this.currentViewName = this.def.views[0].name;
    void this.persist();
  }

  private moveView(name: string, dir: -1 | 1): void {
    if (!this.def) return;
    const idx = this.def.views.findIndex((v) => v.name === name);
    const target = idx + dir;
    if (idx === -1 || target < 0 || target >= this.def.views.length) return;
    [this.def.views[idx], this.def.views[target]] = [this.def.views[target], this.def.views[idx]];
    void this.persist();
  }

  // --- Filter panel -----------------------------------------------------

  private openFilterPanel(anchorEl: HTMLElement): void {
    if (!this.def) return;
    const view = this.currentView();
    if (!view) return;
    const scopes: FilterEditorScope[] = [
      {
        label: "All views",
        node: this.def.filters,
        onChange: (node) => {
          this.def!.filters = node;
          void this.persist();
        },
      },
      {
        label: "This view",
        node: view.filters,
        onChange: (node) => {
          view.filters = node;
          void this.persist();
        },
      },
    ];
    openFilterEditor(anchorEl, scopes, this.allPropertyPaths());
  }

  // --- Sort/group panel ---------------------------------------------------

  private openSortPanel(anchorEl: HTMLElement): void {
    const view = this.currentView();
    if (!view) return;
    const initial: SortGroupValue = { sort: view.sort ?? [], groupBy: view.groupBy ?? null };
    openSortGroupMenu(anchorEl, initial, this.allPropertyPaths(), (next) => {
      view.sort = next.sort.length ? next.sort : undefined;
      view.groupBy = next.groupBy ?? undefined;
      void this.persist();
    });
  }

  // --- Properties panel ---------------------------------------------------

  private openPropertiesPanel(anchorEl: HTMLElement): void {
    const view = this.currentView();
    if (!view || !this.def) return;
    const visible = this.lastColumns;
    const hidden = this.allPropertyPaths().filter((p) => !visible.includes(p));
    openPropertiesMenu(anchorEl, this.app, {
      visibleColumns: visible,
      hiddenColumns: hidden,
      onReorder: (next) => {
        view.order = next;
        void this.persist();
      },
      onHide: (path) => {
        view.order = visible.filter((p) => p !== path);
        void this.persist();
      },
      onShow: (path) => {
        view.order = [...visible, path];
        void this.persist();
      },
      onNewFormula: (name, expression) => {
        this.def!.formulas[name] = expression;
        view.order = [...visible, `formula.${name}`];
        void this.persist();
      },
    });
  }

  // --- Search / row height / new file --------------------------------------

  private setSearchQuery(query: string): void {
    this.searchQuery = query;
    const view = this.currentView();
    if (this.lastResult && this.def && view) {
      this.renderActiveView(view, this.lastResult, this.lastColumns);
    }
  }

  private setRowHeight(height: RowHeight): void {
    this.rowHeights.set(this.currentViewName, height);
    this.runAndRender();
  }

  private createNewFileInFolder(): void {
    if (this.renderOwner && !this.renderOwner.admissionAllowed) return;
    if (!this.file) return;
    const parent = this.file.parent;
    const create = async (token?: RenderToken) => { token?.check(); await this.app.createNewNote(parent); };
    const task = this.renderOwner ? this.renderOwner.retry(create, "create-note") : create();
    void task.catch(() => this.app.notify("Could not create the Base note."));
  }

  // --- Cell editing ---------------------------------------------------------

  private editCell(file: TFile, columnPath: string, rawText: string, _retry = false): Promise<void> {
    if (this.vaultSwitching) return rejectPausedBaseEdit();
    if (this.sourceConflictReadOnly) return Promise.reject(new Error("Resolve Base source conflict before editing its rows."));
    const edit = this.sourceEdit;
    const key = JSON.stringify(["row", file.path, columnPath]);
    const previous = this.rowFailures.get(key);
    const record: FailedBaseRow = { file, filePath: file.path, ownerFile: this.file, ownerPath: this.file?.path ?? null, vault: this.app.vault, columnPath, rawText, sequence: ++this.rowSubmissionSequence };
    const write = async (token: RenderToken) => {
      token.check();
      if (!this.rowTargetCurrent(record)) throw new Error("The Base row target changed before its save.");
      const guardedToken: RenderToken = {
        current: () => token.current() && this.rowTargetCurrent(record) && !this.sourceConflictReadOnly,
        check: () => {
          token.check();
          if (!this.rowTargetCurrent(record) || this.sourceConflictReadOnly) throw new Error("The Base row target or conflict state changed before its save.");
        },
      };
      await this.commitCellEdit(file, columnPath, rawText, guardedToken, edit);
    };
    // Every user submission supersedes only failures captured for its exact key.
    const operation = this.renderOwner.retry(write, key).then(() => {
      if (this.rowFailures.get(key) === previous) this.rowFailures.delete(key);
      this.recoverNativeWrites(this.retainedNativeFailures);
    }, error => {
      const retained = this.rowFailures.get(key);
      if (!retained || retained.sequence < record.sequence) this.rowFailures.set(key, record);
      if (this.renderOwner.admissionAllowed) this.recoverNativeWrites(this.retainedNativeFailures);
      throw error;
    });
    this.sourcePersistsInFlight.add(operation);
    this.sourcePersistPaths.set(operation, file.path);
    operation.then(
      () => { this.sourcePersistsInFlight.delete(operation); this.sourcePersistPaths.delete(operation); },
      () => { this.sourcePersistsInFlight.delete(operation); this.sourcePersistPaths.delete(operation); },
    );
    return operation;
  }

  private async commitCellEdit(file: TFile, columnPath: string, rawText: string, token: RenderToken, edit = this.sourceEdit): Promise<void> {
    const key = frontmatterKeyForColumn(columnPath);
    if (!key) return;
    if (this.sourceEdit === edit) this.setSaveStatus("Saving Base…", false);
    await patchFrontmatter(this.app.vault, file, (fm) => {
      const value = parseEditedValue(rawText);
      if (value === undefined) delete fm[key];
      else fm[key] = value;
    }, undefined, () => token.check());
    if (this.sourceEdit !== edit) return;
    this.sourceEdit = null;
    this.rowRefreshFailed = false;
    try { this.setSaveStatus("Base saved", false); this.runAndRender(); }
    catch { this.rowRefreshFailed = true; try { this.setSaveStatus("Base saved, but its view refresh failed.", true); } catch { this.app.notify("Base saved, but its view refresh failed."); } }
  }

  private async retryRowEdit(file: TFile, columnPath: string, failedText: string): Promise<void> {
    const draft = this.sourceEdit;
    if (draft && (draft.file.path !== file.path || draft.columnPath !== columnPath)) {
      this.app.notify("Finish or cancel the current cell draft before retrying another row.");
      return;
    }
    const tableEdit = this.tableView.editIdentity;
    await this.editCell(file, columnPath, draft?.rawText ?? failedText, true);
    this.tableView.acknowledgeEdit(tableEdit);
  }

  private beginSourceEdit(file: TFile, columnPath: string, rawText: string): object {
    this.sourceEdit = { file, columnPath, rawText, originalText: this.app.vault.read(file) };
    return this.sourceEdit;
  }

  private endSourceEdit(identity: object | void): void {
    if (this.sourceEdit && this.sourceEdit !== identity) return;
    this.sourceEdit = null;
    if (this.projectionRefreshPending) {
      try { this.runAndRender(); }
      catch { this.setSaveStatus("Base view refresh failed.", true); }
    }
  }

  async getDirtySourceConflict(path: string, folder = false): Promise<{ file: TFile; text: string } | null> {
    const edit = this.sourceEdit;
    if (!edit || (edit.file.path !== path && !(folder && edit.file.path.startsWith(`${path}/`)))) return null;
    const key = frontmatterKeyForColumn(edit.columnPath);
    if (!key) return null;
    const original = await edit.originalText;
    return {
      file: edit.file,
      text: patchFrontmatterText(original, (fm) => {
        const value = parseEditedValue(edit.rawText);
        if (value === undefined) delete fm[key];
        else fm[key] = value;
      }),
    };
  }

  presentSourceConflict(conflictPath: string | null, recoveryOnly = false): void {
    this.sourceConflictReadOnly = true;
    this.tableView.setReadOnly(true);
    this.bodyEl.inert = true;
    this.containerEl.querySelector(".bases-conflict-state")?.remove();
    const state = document.createElement("div");
    state.className = "bases-conflict-state";
    state.setAttribute("role", "status");
    state.textContent = recoveryOnly ? "Local Base edit retained for recovery." : "Provider and local Base edits were both preserved.";
    const providerPath = this.sourceEdit?.file.path;
    if (providerPath) {
      const provider = document.createElement("button");
      provider.type = "button";
      provider.textContent = "Open provider version";
      provider.addEventListener("click", () => {
        const file = this.app.vault.getFileByPath(providerPath);
        if (file) void this.app.openFile(file, true);
      });
      state.appendChild(provider);
    }
    if (conflictPath) {
      const local = document.createElement("button");
      local.type = "button";
      local.textContent = "Open local conflict copy";
      local.addEventListener("click", () => {
        const file = this.app.vault.getFileByPath(conflictPath);
        if (file) void this.app.openFile(file, true);
      });
      state.appendChild(local);
    }
    this.containerEl.appendChild(state);
    this.containerEl.dataset.basesConflictPath = conflictPath ?? "recovery";
  }

  private setSaveStatus(message: string, failed: boolean, retry?: () => Promise<void>, row?: { file: TFile; columnPath: string }): void {
    this.saveStatusEl.replaceChildren();
    this.saveStatusEl.setAttribute("role", failed ? "alert" : "status");
    if (!message) return;
    const text = document.createElement("span");
    text.textContent = message;
    this.saveStatusEl.appendChild(text);
    if (retry) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = "Retry Base save";
      if (row) {
        button.dataset.baseRowRetry = JSON.stringify([row.file.path, row.columnPath]);
        // Preserve the failed editor until this explicit retry owns the save.
        button.addEventListener("pointerdown", event => event.preventDefault());
      }
      button.addEventListener("click", () => { void retry().catch(() => {}); });
      this.saveStatusEl.appendChild(button);
    }
  }

  // --- Copy / CSV export ----------------------------------------------------

  /**
   * The rows currently shown to the user for the active view: the query
   * result flattened across groups and filtered by the live search query, so
   * Copy/Export mirror exactly what's on screen.
   */
  private visibleRows(): QueryRow[] {
    if (!this.lastResult) return [];
    const flat = this.lastResult.groups
      ? this.lastResult.groups.flatMap((g) => g.rows)
      : this.lastResult.rows;
    if (!this.searchQuery) return flat;
    return flat.filter((row) =>
      matchesSearch(
        this.lastColumns.map((p) => {
          const v = row.properties[p];
          return v ? valueToDisplayString(v) : "";
        }),
        this.searchQuery
      )
    );
  }

  private async copyViewToClipboard(): Promise<void> {
    if (!this.def) return;
    const matrix = buildExportMatrix(this.visibleRows(), this.lastColumns, this.def);
    try {
      await navigator.clipboard.writeText(matrixToTsv(matrix));
    } catch {
      // Clipboard access denied/unavailable — silently no-op.
    }
  }

  private exportViewAsCsv(): void {
    if (!this.def || !this.file) return;
    const matrix = buildExportMatrix(this.visibleRows(), this.lastColumns, this.def);
    const csv = matrixToCsv(matrix);
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${this.file.basename}.csv`;
    a.style.display = "none";
    document.body.appendChild(a);
    a.click();
    a.remove();
    // Revoke on the next tick so the click's download has captured the URL.
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }
}

export { defaultBaseYaml };
