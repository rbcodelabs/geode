import { PropertyTypes } from "./properties/property-types";
import { renderVaultPackPlugin } from "./vault-pack-consent";
import type { BaseSyncFocusReceipt } from "./views/bases/paused-edit";
import { SourceNavigationEffectFailure, type SourceNavigationRequest } from "./markdown/source-owned-navigation";
import { ScopeCancelled } from "./workspaces/render-ownership";
import { Vault } from "./vault";
import { PostApplyRefresh } from "./sync/post-apply-refresh";
import { watchSyncStatus } from "./sync/status-refresh";
import { version as appVersion } from "../../package.json";
import { vaultRefreshFailure, vaultRefreshPresentation, type VaultRefreshFailure } from "../shared/vault-refresh";
import { MetadataCache, parseMetadata } from "./metadata-cache";
import {
  DEFAULT_METADATA_SCAN_CAP_BYTES,
  MAX_METADATA_SCAN_CAP_BYTES,
  MIN_METADATA_SCAN_CAP_BYTES,
  resolveMetadataScanCapBytes,
} from "../indexer/metadata-indexer";
import { Workspace, TabGroup, View, type PersistedWorkspace, type ReloadableView, type WorkspaceLeaf } from "./workspace";
import { CommandRegistry } from "./commands";
import { displayHotkey, eventToBinding, bindingIdentity, type Hotkey } from "../shared/hotkey";
import { PluginManager } from "./plugin-manager";
import { ThemeManager } from "./theme-manager";
import { CommunityManager, type UpdateSummary } from "./community/community-manager";
import { formatObsidianImportNotice } from "./community/import-notice";
import { InstallFromGithubModal } from "./community/install-modal";
import { appendManagedNote, disableManaged, readInstallControlState } from "./community/install-policy-ui";
import { renderSupportedPluginCatalog } from "./community/supported-catalog-view";
import { renderMobileSupportedPluginCatalog } from "./community/mobile-supported-catalog-view";
import { loadMobileSupportedCatalog } from "./community/mobile-supported-plugins";
import { GEODE_APP_VERSION } from "./app-version";
import {
  appendLoadErrorDiagnostic,
  createTrackedItemEnableControl,
  renderInstalledPluginRow,
  selectUntrackedManifests,
  type CommunityListViewDeps,
} from "./community/community-list-view";
import { MarkdownRenderer } from "./markdown/render";
import { AudioRecorderPlugin } from "./internal-plugins/audio-recorder/audio-recorder-plugin";
import { FormatConverterPlugin } from "./internal-plugins/format-converter/format-converter-plugin";
import { SlashCommandsPlugin } from "./internal-plugins/slash-commands/slash-commands-plugin";
import { SlidesPlugin } from "./internal-plugins/slides/slides-plugin";
import { IcloudSyncPlugin } from "./internal-plugins/icloud-sync/icloud-sync-plugin";
import { CompassSyncPlugin } from "./internal-plugins/compass-sync/compass-sync-plugin";
import { MermaidPlugin } from "./internal-plugins/mermaid/mermaid-plugin";
import { PdfPlugin } from "./internal-plugins/pdf/pdf-plugin";
import { OnboardingPlugin } from "./internal-plugins/onboarding/onboarding-plugin";
import {
  LaunchRegistry,
  LaunchRunner,
  createLaunchApi,
  summarizeLaunchFailures,
  type LaunchApi,
  type LaunchPhase,
} from "./launch/launch-sequence";
import { LaunchOverlay } from "./launch/launch-overlay";
import {
  MarkdownProcessorRegistry,
  type MarkdownCodeBlockProcessor,
  type MarkdownPostProcessor,
} from "./markdown/processor-registry";
import { hasExternalChange, MarkdownView } from "./views/markdown-view";
import { BaseView, defaultBaseYaml } from "./views/base-view";
import { CanvasView } from "./views/canvas-view";
import { ImageView } from "./views/image-view";
import { serializeCanvas } from "./canvas/canvas-data";
import { FileExplorerView } from "./views/file-explorer";
import { ExternalSourceView, validateExternalSourceViewState } from "./views/external-source-view";
import type { ResourceRef } from "../shared/root-registry";
import { BacklinksView, OutlineView, TagPaneView } from "./views/sidebar-views";
import { FilePropertiesView } from "./views/file-properties-view";
import { OutgoingLinksView } from "./views/outgoing-links-view";
import { ExcludedFiles } from "./excluded-files";
import { renderFilesAndLinksTab } from "./settings/files-and-links-tab";
import { FootnotesPlugin } from "./internal-plugins/footnotes-plugin";
import { CommentsView } from "./views/comments-view";
import { SearchView } from "./views/search-view";
import { GraphView } from "./views/graph-view";
import { WebView, isUrlShaped, resolveWebInput } from "./views/web-view";
import { ArtifactView } from "./views/artifact-view";
import { collectArtifactFolders, findArtifactBoard, isArtifactFolder, resolveArtifactBoardForFile } from "./artifacts/artifact-folders";
import { Modal, PromptModal, SuggestList, SuggestModal, fuzzyMatch, type FuzzyMatch } from "./modals/modals";
import { ConflictCompareModal } from "./modals/conflict-compare-modal";
import { ErrorDetailsModal } from "./modals/error-details-modal";
import { SyncConflictBannerController } from "./sync/conflict-banner";
import { SYNC_CONFLICT_COMPARE_LABEL, SYNC_CONFLICT_COMPARE_ROW_LIMIT, planConflictRow } from "./sync/conflict-presentation";
import type { HistoryConflictComparison, HistoryPathIssue } from "./sync/history-controller";
import { ChromeCookieImportModal } from "./modals/chrome-cookie-modal";
import { renderPerformanceTab } from "./settings/performance-tab";
import { renderExternalRootsTab } from "./settings/external-roots-tab";
import { renderGithubTab } from "./settings/github-tab";
import { FileSystemAdapter, IMAGE_EXTENSIONS, TFile, TFolder, isTFile, pathName, pathParent, type HeadingCache } from "./types";
import { RenderContext } from "./api/bases-values";
import { registerBasesViewIn, unregisterBasesViewIn, type BasesViewRegistration } from "./api/bases-view";
import {
  addBookmark,
  collectLinkBookmarks,
  createEmptyRoot,
  findBookmark,
  findBookmarkByPath,
  normalizeBookmarksRoot,
  removeBookmark,
  type Bookmark,
  type BookmarkLink,
  type BookmarksRoot,
} from "./bookmarks";
import { renamePathForBasename } from "./rename";
import { assertValidMove, collectMoves, planLinkRewrites } from "./link-move";
import { metadataReferences } from "../wiki/metadata";
import { buildConflictPath, formatConflictTimestamp, type ReconcileChange } from "./reconciliation";
import {
  ActionRegistry,
  DOCUMENT_MENU_SPEC,
  FOLDER_MENU_SPEC,
  TAB_MENU_SPEC,
  WEB_TAB_MENU_SPEC,
  composeMenu,
  createActionCommand,
  tabCloseTargets,
} from "./actions";
import { anchorSnapshot, parseLocalFileHref, shouldInterceptAnchor } from "./external-links";
import { initTooltips } from "./tooltip";
import {
  DailyNotesService,
  matchDailyNoteFile,
  dailyNotePath,
  type DailyNoteSettings,
} from "./daily-notes";
import type { Command } from "./commands";
import moment from "moment";
import { UniqueNotesService, uniqueNotePath } from "./unique-notes";
import { NoteComposerService, type TextAfterExtraction } from "./note-composer";
import { NoteComposerPlugin } from "./internal-plugins/note-composer/note-composer-plugin";
import { TemplatesService, renderTemplate, templateFiles, templatePath, templateNoteName, type TemplatesConfig } from "./templates";
import { Menu, type PluginSettingTab, installObsidianAppCompat } from "./api/obsidian";
import { createDismissibleNotice } from "./notice";
import { Scope } from "./api/suggest";
import { Keymap } from "./api/keymap";
import { setIcon } from "./api/icons";
import { ArtifactFeedbackService, createReadOnlyFeedbackView } from "./artifacts/feedback-registry";
import type { ArtifactFeedbackRegistry } from "../artifacts/feedback-contract";
import { WebViewerFeedbackService, createReadOnlyWebViewerFeedbackView } from "./web-viewer/feedback-registry";
import type { WebViewerFeedbackRegistry } from "../web-viewer/feedback-contract";
import { collectQuickSwitcherItems, type QuickSwitcherPluginItem, type QuickSwitcherProvider } from "./quick-switcher-providers";
import { FileManager } from "./file-manager";
import { measureOperation } from "./perf-instrumentation";
import { applyWindowChromeState } from "./window-chrome";
import { getHostServices } from "./host/registry";
import type { HostServices } from "./host/contracts";
import { vaultNameMessage, vaultNameProblem } from "../shared/vault-name";
import type { VaultPackOffer } from "../shared/vault-pack-types";

/** Readable text from an Electron IPC rejection ("Error invoking remote method 'x': VaultPackError: message"). */
function ipcErrorMessage(error: unknown, fallback: string): string {
  if (!(error instanceof Error)) return fallback;
  return error.message
    .replace(/^Error invoking remote method '[^']*': /, "")
    .replace(/^(?:[A-Za-z]*Error: )+/, "") || fallback;
}
import { VaultAccessError } from "./host/contracts";
import { vaultAccessPresentation } from "./host/mobile-vault-access";
import { VaultHub, type VaultHubMode, type VaultHubPackSource } from "./vault-hub";
import { orderVaultPaths, vaultNameFromPath } from "./vault-hub-model";
import { WebViewerService, WebViewerUpdateError, DEFAULT_WEB_VIEWER_OPTIONS, type WebViewerOptions } from "./web-viewer";
import { SyncService } from "./sync/sync-service";
import { describeSyncPolicy, syncProviderBlockReason, type SyncPolicyView } from "../shared/sync-policy";
import type { EffectivePolicyResult } from "./policy-layering";
import { HUB_PROVIDER_ID, HubSyncProvider, describeHubTarget } from "./sync/hub-provider";
import { renderPairingCard } from "./pairing/desktop-card";
import { describeApplied, renderPhonePairingPanel } from "./pairing/phone-panel";
import { buildPairingBundle } from "./pairing/apply";
import { createCameraScanner } from "./pairing/scanner";
import { createPairingFetch } from "./pairing/native-fetch";
import { formatSyncFeedback, renderSyncFeedback } from "./sync/feedback";
import { describeSyncProgress } from "./sync/progress";
import type { SyncPreview, SyncStatus, SyncStatusProgress } from "./sync/types";
import { describeSyncCard, type SyncCardInput, type SyncCardPrimary } from "./sync/status-card";
import { stripCommentMetadata } from "./comments/model";
import { CommentService, type CommentMessage, type CommentThread } from "./comments/service";
import { applyThemeWithFade, normalizeThemeSetting, osPrefersDark, resolveTheme, watchOsAppearance, type ThemeSetting } from "./color-scheme";

/**
 * How a clicked local-file link was resolved. "rejected" means nothing was
 * opened, so a caller with its own fallback may still act on the path.
 */
export interface VaultMoveResult {
  /** The requested move (one entry; a folder move is one entry for the folder). */
  moved: { from: string; to: string }[];
  /** Vault paths (after the move) of notes whose content was rewritten. */
  updatedNotes: string[];
}

export type LocalFileLinkOutcome = "vault" | "external-resource" | "external" | "rejected";

/** Web Viewer settings (Settings → Web Viewer). Matches Obsidian's Web Viewer core plugin surface, plus Geode's Chrome cookie import. */
interface AppSettings {
  /** Base color scheme; "auto" follows the OS (Obsidian's "system"). */
  theme: ThemeSetting;
  readableLineLength: boolean;
  baseFontSize: number;
  foldHeading: boolean;
  foldIndent: boolean;
  showLineNumber: boolean;
  showRibbon: boolean;
  showStatusBar: boolean;
  /** Selected built-in or vault theme name ("" = default Geode palette). */
  cssTheme: string;
  webViewer: WebViewerOptions;
  /** Audio recorder core plugin; off by default, as in Obsidian. */
  audioRecorderEnabled: boolean;
  /** Format converter core plugin; off by default, as in Obsidian. */
  formatConverterEnabled: boolean;
  /** Slash commands core plugin (enabled by default, as in Obsidian). */
  slashCommandsEnabled: boolean;
  /** Slides core plugin; off by default, as in Obsidian. */
  slidesEnabled: boolean;
  /** iCloud sync core plugin (ADR 0030); off by default. Only offered where the host reaches Geode's iCloud container. */
  icloudSyncEnabled: boolean;
  /** Compass sync core plugin (`compass.docs`); off by default. Needs a Compass URL, workspace and token. */
  compassSyncEnabled: boolean;
  /** Footnotes core plugin; optional sidebar, off by default. */
  footnotesEnabled: boolean;
  /**
   * Cap (in bytes of a note's body, after frontmatter is stripped) beyond
   * which `parseMetadata` skips heading/tag/link/list-item indexing for that
   * note — see `resolveMetadataScanCapBytes`'s doc comment for the OOM this
   * protects against and why it defaults to `DEFAULT_METADATA_SCAN_CAP_BYTES`.
   * Surfaced in Settings -> Advanced in KB; always a resolved (clamped)
   * value, never raw/unvalidated user input.
   */
  metadataScanCapBytes: number;
}

/** One row of the New Tab universal picker. */
export type PickerItem =
  | { kind: "file"; file: TFile }
  | { kind: "bookmark"; bookmark: BookmarkLink }
  | { kind: "open-url"; url: string }
  | { kind: "new-note"; title: string }
  | { kind: "search-web"; query: string }
  | { kind: "plugin"; item: QuickSwitcherPluginItem };

/** Most plugin-provided rows a single query may add to the quick switcher. */
/** Minimum shortfall between the layout and visual viewports that we treat as the software keyboard. */
const KEYBOARD_MIN_COVER_PX = 100;

const MAX_PLUGIN_ROWS = 20;
/** Whole-budget cap for the launch-time community update check; network trouble must not hang launch. */
const COMMUNITY_UPDATE_LAUNCH_TIMEOUT_MS = 15_000;

/**
 * Builds the New Tab picker's result list for one query: vault files and saved
 * website bookmarks ranked together by `fuzzyMatch` (the same scorer the
 * Quick Switcher uses), with a pinned
 * "Open `<url>`" item first when `query` is URL/domain-shaped
 * (`isUrlShaped`), and — whenever `query` is non-empty — "New note" and
 * "Search the web" always appended last, regardless of whether files also
 * matched. This never silently guesses one fallback action; both are always
 * offered, selectable like any other result.
 *
 * `pluginItems` (quick switcher only) are rows contributed by plugins via
 * `Plugin.registerQuickSwitcherProvider`; they are placed after the ranked
 * matches and before "New note", and only for a non-empty query.
 *
 * Ranked matches are capped below `SuggestList`'s own 80-item cap by however
 * many fixed items (0-3, plus any plugin rows) are present, so a very large match count can never
 * push "New note" / "Search the web" out of the rendered list.
 */
export function buildPickerItems(
  query: string,
  files: TFile[],
  bookmarks: BookmarkLink[],
  searchEngine: string,
  pluginItems: QuickSwitcherPluginItem[] = [],
): PickerItem[] {
  const items: PickerItem[] = [];
  const pluginRows = query.length > 0 ? pluginItems.slice(0, MAX_PLUGIN_ROWS) : [];
  const urlShaped = isUrlShaped(query);
  const nonEmpty = query.length > 0;
  if (urlShaped) items.push({ kind: "open-url", url: resolveWebInput(query, searchEngine) });

  const reserved = (urlShaped ? 1 : 0) + (nonEmpty ? 2 : 0) + pluginRows.length;
  const scored: FuzzyMatch<PickerItem>[] = [];
  for (const file of files) {
    const score = fuzzyMatch(query, file.path);
    if (score !== null) scored.push({ item: { kind: "file", file }, score });
  }
  for (const bookmark of bookmarks) {
    const title = bookmark.title?.trim() ?? "";
    const titleScore = title ? fuzzyMatch(query, title) : null;
    const urlScore = fuzzyMatch(query, bookmark.url);
    const score = Math.max(titleScore ?? Number.NEGATIVE_INFINITY, urlScore ?? Number.NEGATIVE_INFINITY);
    if (Number.isFinite(score)) scored.push({ item: { kind: "bookmark", bookmark }, score });
  }
  scored.sort((a, b) => b.score - a.score);
  for (const { item } of scored.slice(0, Math.max(0, 80 - reserved))) {
    items.push(item);
  }

  // Plugin rows sit after file/bookmark matches and before the fixed actions.
  for (const item of pluginRows) items.push({ kind: "plugin", item });

  if (nonEmpty) {
    items.push({ kind: "new-note", title: query });
    items.push({ kind: "search-web", query });
  }
  return items;
}

/**
 * Mounted inline at the top of the New Tab screen (`EmptyView`), not in a
 * floating dialog — hence `SuggestList` (no `Modal` chrome) rather than
 * `SuggestModal`.
 *
 * `getItemText` deliberately ignores `item` and always returns the raw
 * query. `buildPickerItems` already does its own filtering/ordering (pinned
 * "Open <url>" first, ranked file matches, "New note"/"Search the web"
 * always last), but `SuggestList.updateResults` re-applies
 * `fuzzyMatch(query, getItemText(item))` over whatever `getItems()` returns
 * and re-sorts by score. Making every item self-match the query with an
 * identical score turns that re-sort into a no-op (JS array sort is stable),
 * so `buildPickerItems`' order survives untouched without changing
 * `SuggestList`'s scoring logic at all.
 *
 * Unlike the three `SuggestModal` subclasses, this list is mounted directly
 * in the New Tab tab's own DOM, not inside a floating dialog — so, unlike
 * theirs, its markup is on the page (and, since a blank query trivially
 * matches every file, already populated) any time a New Tab is open, which
 * is the common idle state. Unmodified `SuggestModal` dialogs' tests rely on
 * bare `.prompt-input` / `.prompt-result` / `.prompt-empty` selectors to mean
 * "whichever modal is currently open", so this class gives every one of its
 * own rendered elements a distinct `new-tab-picker-*` class instead of
 * reusing those bare names, to avoid a silent multi-match once both are on
 * screen together.
 */
class NewTabPickerList extends SuggestList<PickerItem> {
  constructor(private geodeApp: App) {
    super();
    this.inputEl.className = "new-tab-picker-input";
    this.resultsEl.className = "new-tab-picker-results";
    this.resultClassName = "new-tab-picker-result";
    this.emptyClassName = "new-tab-picker-empty";
    this.inputEl.placeholder = "Find a note, or type a URL or search…";
  }

  getItems(): PickerItem[] {
    return buildPickerItems(
      this.inputEl.value,
      this.geodeApp.vault.getMarkdownFiles(),
      collectLinkBookmarks(this.geodeApp.bookmarksRoot),
      this.geodeApp.settings.webViewer.searchEngine,
    );
  }

  getItemText(): string {
    return this.inputEl.value;
  }

  renderItem(item: PickerItem, el: HTMLElement): void {
    switch (item.kind) {
      case "file":
        el.innerHTML = `<div class="new-tab-picker-result-title">${item.file.basename}</div><div class="new-tab-picker-result-path">${item.file.parent || ""}</div>`;
        break;
      case "bookmark": {
        const title = item.bookmark.title?.trim() || item.bookmark.url;
        const titleEl = document.createElement("div");
        titleEl.className = "new-tab-picker-result-title";
        titleEl.textContent = title;
        el.appendChild(titleEl);
        if (title !== item.bookmark.url) {
          const urlEl = document.createElement("div");
          urlEl.className = "new-tab-picker-result-path";
          urlEl.textContent = item.bookmark.url;
          el.appendChild(urlEl);
        }
        break;
      }
      case "open-url":
        el.textContent = `Open ${item.url}`;
        break;
      case "new-note":
        el.textContent = `New note "${item.title}"`;
        break;
      case "search-web":
        el.textContent = `Search the web for "${item.query}"`;
        break;
      case "plugin":
        el.textContent = item.item.title;
        break;
    }
  }

  onChooseItem(item: PickerItem, evt: KeyboardEvent | MouseEvent): void {
    switch (item.kind) {
      case "plugin":
        item.item.onChoose(evt);
        break;
      case "file":
        this.geodeApp.openFile(item.file, evt.metaKey || evt.ctrlKey);
        break;
      case "bookmark":
        void this.geodeApp.openBookmark(item.bookmark, evt.metaKey || evt.ctrlKey);
        break;
      case "open-url":
        this.geodeApp.openWebViewer(item.url);
        break;
      case "new-note":
        this.geodeApp.createNewNote(undefined, item.title);
        break;
      case "search-web":
        this.geodeApp.openWebViewer(resolveWebInput(item.query, this.geodeApp.settings.webViewer.searchEngine));
        break;
    }
  }
}

class EmptyView implements View {
  readonly viewType = "empty";
  containerEl: HTMLElement;

  constructor(app: App) {
    this.containerEl = document.createElement("div");
    this.containerEl.className = "empty-state";
    this.render(app);
  }

  refresh(app: App): void { this.render(app); }

  private render(app: App): void {
    this.containerEl.innerHTML = `<svg class="empty-state-gem" viewBox="306 254.5 412 515" aria-hidden="true" focusable="false">
        <defs>
          <linearGradient id="empty-state-gem-gradient" x1="306" y1="254.5" x2="718" y2="769.5" gradientUnits="userSpaceOnUse">
            <stop offset="0" stop-color="#DBEA9D" />
            <stop offset="1" stop-color="#789348" />
          </linearGradient>
        </defs>
        <path d="M512,254.5 L718,409 L640.75,769.5 L383.25,769.5 L306,409 Z" fill="url(#empty-state-gem-gradient)" />
        <path d="M512,254.5 L718,409 L640.75,769.5 L512,512 Z" fill="#294835" fill-opacity="0.24" />
        <path d="M512,254.5 L512,512 L383.25,769.5 L306,409 Z" fill="#294835" fill-opacity="0.08" />
      </svg><div class="empty-state-title">No file is open</div>`;

    const picker = new NewTabPickerList(app);
    picker.containerEl.className = "new-tab-picker";
    this.containerEl.appendChild(picker.containerEl);
    picker.focus();

    const actions: { label: string; hint?: string; fn: () => void }[] = [
      { label: "Create new note", hint: "(Cmd/Ctrl+N)", fn: () => app.createNewNote() },
      { label: "Open quick switcher", hint: "(Cmd/Ctrl+O)", fn: () => app.openQuickSwitcher() },
      { label: "Open command palette", hint: "(Cmd/Ctrl+P)", fn: () => app.openCommandPalette() },
    ];
    if (app.isWebViewerAvailable()) {
      actions.push({ label: "Open browser", fn: () => { void app.openWebViewer(); } });
    }
    // display: contents on desktop, a single rounded list card on phones.
    const list = document.createElement("div");
    list.className = "empty-state-actions";
    this.containerEl.appendChild(list);
    for (const a of actions) {
      const btn = document.createElement("button");
      btn.className = "empty-state-action";
      btn.append(a.label);
      if (a.hint) {
        // Hidden on phones (no hardware keyboard) via .empty-state-action-hint.
        const hint = document.createElement("span");
        hint.className = "empty-state-action-hint";
        hint.textContent = ` ${a.hint}`;
        btn.appendChild(hint);
      }
      btn.addEventListener("click", a.fn);
      list.appendChild(btn);
    }
  }

  getDisplayText(): string {
    return "New tab";
  }

  getIcon(): string {
    return "file";
  }

  onOpen(): void {}
  onClose(): void {}
}

/** Item spec accepted by `App.showMenu` / `App.buildMenu`. `ComposedMenuItem` (built-in menus) is a superset of this. */
export type ContextMenuItemSpec = {
  title: string | DocumentFragment;
  action?: () => void;
  submenu?: Array<{
    title: string | DocumentFragment;
    action: () => void;
    icon?: string | null;
    checked?: boolean;
    disabled?: boolean;
    section?: string;
    warning?: boolean;
  }>;
  icon?: string | null;
  checked?: boolean;
  disabled?: boolean;
  section?: string;
  warning?: boolean;
};

export interface AppActionContext {
  file?: TFile | null;
  resource?: TFile | TFolder | null;
  leaf?: WorkspaceLeaf | null;
  view?: MarkdownView | null;
  /** Present on a Web Viewer tab. Gates the page-scoped actions (bookmark). */
  webView?: WebView | null;
  /** Present on any view that can reload itself in place (Web Viewer, Artifact). */
  reloadable?: ReloadableView | null;
  /** Present on an Artifact tab. Gates the element-picker toggle. */
  artifact?: ArtifactView | null;
}

/**
 * Global quick switcher (Cmd/Ctrl+O). Shares its row model and ordering with
 * the New Tab picker (`buildPickerItems`): ranked files/bookmarks, then plugin
 * rows, then "New note" / "Search the web" (plus a pinned "Open <url>" for
 * URL-shaped input). As in `NewTabPickerList`, `getItemText` returns the raw
 * query so `SuggestList`'s re-fuzzy-match and re-sort leave that order intact.
 */
class QuickSwitcherModal extends SuggestModal<PickerItem> {
  constructor(private geodeApp: App) {
    super(geodeApp);
    this.inputEl.placeholder = "Find a file or bookmark, or type a URL or search…";
    this.emptyStateText = "No files or bookmarks yet.";
  }

  getItems(): PickerItem[] {
    const query = this.inputEl.value;
    // Not getMarkdownFiles(): the quick switcher should match any existing
    // vault file (.base, .canvas, images, ...), not just Markdown notes.
    return buildPickerItems(
      query,
      this.geodeApp.vault.getFiles(),
      collectLinkBookmarks(this.geodeApp.bookmarksRoot),
      this.geodeApp.settings.webViewer.searchEngine,
      this.geodeApp.collectQuickSwitcherItems(query),
    );
  }

  getItemText(): string {
    return this.inputEl.value;
  }

  renderItem(item: PickerItem, el: HTMLElement): void {
    const title = document.createElement("div");
    title.className = "prompt-result-title";
    const path = document.createElement("div");
    path.className = "prompt-result-path";
    switch (item.kind) {
      case "file":
        title.textContent = item.file.basename;
        path.textContent = item.file.parent || "";
        break;
      case "bookmark": {
        const displayTitle = item.bookmark.title?.trim() || item.bookmark.url;
        title.textContent = displayTitle;
        path.textContent = displayTitle === item.bookmark.url ? "" : item.bookmark.url;
        break;
      }
      case "open-url":
        title.textContent = `Open ${item.url}`;
        break;
      case "new-note":
        title.textContent = `New note "${item.title}"`;
        break;
      case "search-web":
        title.textContent = `Search the web for "${item.query}"`;
        break;
      case "plugin":
        title.textContent = item.item.title;
        path.textContent = item.item.subtitle ?? "";
        if (item.item.icon) {
          const icon = document.createElement("span");
          icon.className = "prompt-result-icon";
          setIcon(icon, item.item.icon);
          el.append(icon);
        }
        break;
    }
    el.append(title, path);
  }

  onChooseItem(item: PickerItem, evt: KeyboardEvent | MouseEvent): void {
    const newTab = evt.metaKey || evt.ctrlKey;
    switch (item.kind) {
      case "file":
        this.geodeApp.openFile(item.file, newTab);
        break;
      case "bookmark":
        void this.geodeApp.openBookmark(item.bookmark, newTab);
        break;
      case "open-url":
        this.geodeApp.openWebViewer(item.url);
        break;
      case "new-note":
        this.geodeApp.createNewNote(undefined, item.title);
        break;
      case "search-web":
        this.geodeApp.openWebViewer(resolveWebInput(item.query, this.geodeApp.settings.webViewer.searchEngine));
        break;
      case "plugin":
        try {
          item.item.onChoose(evt);
        } catch (error) {
          console.error("Quick switcher plugin row failed", error);
        }
        break;
    }
  }

  // A non-empty query always yields "New note"/"Search the web" rows, so
  // Enter only reaches here when the query is empty (nothing to create).
  onNoMatch(query: string): void {
    if (!query.trim()) return;
    this.close();
    this.geodeApp.createNewNote(undefined, query.trim());
  }
}

class CommandPaletteModal extends SuggestModal<Command> {
  constructor(private geodeApp: App) {
    super(geodeApp);
    this.inputEl.placeholder = "Type a command…";
  }

  getItems(): Command[] {
    return this.geodeApp.commands.list();
  }

  getItemText(cmd: Command): string {
    return cmd.name;
  }

  renderItem(cmd: Command, el: HTMLElement): void {
    const label = this.geodeApp.commands.bindingsFor(cmd.id).map(binding => displayHotkey(binding)).join(", ");
    const title = document.createElement("div");
    title.className = "prompt-result-title";
    title.textContent = cmd.name;
    el.append(title);
    if (label) {
      const hotkey = document.createElement("span");
      hotkey.className = "prompt-result-hotkey";
      hotkey.textContent = label;
      el.append(hotkey);
    }
  }

  onChooseItem(cmd: Command): void {
    this.geodeApp.commands.execute(cmd.id);
  }
}

/**
 * Surfaces whose theme follows the OS rather than a vault: the legacy picker panels and the
 * first-run Vault Hub. A hub opened over a workspace (Manage vaults) is not one: the vault's own
 * theme is already applied and must not be overridden by the OS appearance.
 */
const PICKER_THEME_OWNER_SELECTOR = ".vault-picker:not(.vault-hub), .vault-hub.is-first-run";

class VaultSwitchBusyError extends Error {
  readonly code = "VAULT_SWITCH_BUSY";

  constructor(target: string | null) {
    super(`A vault switch to ${target ?? "another vault"} is already in progress`);
    this.name = "VaultSwitchBusyError";
  }
}

/** Ids of the built-in settings tabs, as opposed to a plugin id keyed into `App.settingTabs`. */
type BuiltinTabId = "files-and-links" | "appearance" | "editor" | "hotkeys" | "daily-notes" | "unique-notes" | "templates" | "community-plugins" | "sync" | "advanced" | "performance" | "project-folders" | "github";
const BUILTIN_TAB_IDS: BuiltinTabId[] = ["files-and-links", "appearance", "editor", "hotkeys", "daily-notes", "unique-notes", "templates", "community-plugins", "sync", "advanced", "performance", "project-folders", "github"];
/** Rows shown per blocked/excluded reason group before collapsing the rest behind "Show N more". */
const SYNC_ISSUE_GROUP_VISIBLE_LIMIT = 10;

interface SettingsNavItem { id: string; label: string }
/** `title` is null for the untitled built-in list at the top of the sidebar. */
interface SettingsNavGroup { title: string | null; items: SettingsNavItem[] }

class SettingsModal extends Modal {
  private navEl!: HTMLElement;
  private contentContainerEl!: HTMLElement;
  private activeTabId: string = "appearance";
  private unsubscribeSettingTabs: (() => void) | null = null;
  private unsubscribeHotkeys: (() => void) | null = null;
  private stopHotkeyRecorder: (() => void) | null = null;
  /** Cleanup for the Performance tab's live-metrics polling interval (set while that tab is active). */
  private stopPerformanceTab: (() => void) | null = null;
  /** Bumped by every Sync tab render so stale async row upgrades stand down. */
  private syncTabGeneration = 0;
  /**
   * Cleanup for the Sync tab's live progress subscription and its stall ticker.
   * Held on the modal rather than in the render closure because a re-render and
   * a modal close are both ways out, and a status subscription that outlives its
   * detached container would repaint elements nobody can see.
   */
  private stopSyncProgress: (() => void) | null = null;
  private stopPairingUi: (() => void) | null = null;
  /** Flushes the hub-location form's pending save; set while the Sync tab shows the hub provider. */
  private hubConfigSettle?: () => Promise<void>;
  private stopExternalRootsTab: (() => void) | null = null;
  private stopGithubTab: (() => void) | null = null;
  /** Phone-only section selector (a button that opens `sectionSheetEl`); hidden by CSS wherever the sidebar fits. */
  private sectionSelectorEl!: HTMLButtonElement;
  private sectionSelectorLabelEl!: HTMLElement;
  /** Bottom sheet listing every section; lives beside `modalEl` in the modal container so it can anchor to the screen bottom. */
  private sectionSheetLayerEl: HTMLElement | null = null;
  private sectionSheetListEl: HTMLElement | null = null;
  private sectionSheetOpen = false;
  private removeSectionSheetKeys: (() => void) | null = null;
  /** The nav as last rendered; both the sidebar and the phone sheet draw from it so they cannot disagree. */
  private navGroups: SettingsNavGroup[] = [];
  private phoneWidthQuery: MediaQueryList | null = null;
  private readonly onPhoneWidthChange = (event: MediaQueryListEvent) => { if (!event.matches) this.closeSectionSheet(false); };

  constructor(private geodeApp: App) {
    super(geodeApp);
    this.modalEl.classList.add("mod-settings");
    this.modalEl.setAttribute("role", "dialog");
    this.modalEl.setAttribute("aria-modal", "true");
    this.modalEl.setAttribute("aria-label", "Settings");
    this.modalEl.tabIndex = -1;
    const closeButton = document.createElement("button");
    closeButton.type = "button";
    closeButton.className = "settings-close-button";
    closeButton.setAttribute("aria-label", "Close Settings");
    closeButton.textContent = "Done";
    closeButton.addEventListener("click", () => this.close());
    this.modalEl.prepend(closeButton);
  }

  onOpen(): void {
    this.contentEl.empty();
    this.navEl = document.createElement("div");
    this.navEl.className = "vertical-tab-header";
    this.navEl.setAttribute("role", "tablist");
    this.navEl.setAttribute("aria-label", "Settings categories");
    this.contentContainerEl = document.createElement("div");
    this.contentContainerEl.className = "vertical-tab-content-container";
    this.sectionSelectorEl = document.createElement("button");
    this.sectionSelectorEl.type = "button";
    this.sectionSelectorEl.className = "settings-section-selector";
    this.sectionSelectorEl.setAttribute("aria-haspopup", "dialog");
    this.sectionSelectorEl.setAttribute("aria-expanded", "false");
    this.sectionSelectorLabelEl = document.createElement("span");
    this.sectionSelectorLabelEl.className = "settings-section-selector-label";
    const selectorChevron = document.createElement("span");
    selectorChevron.className = "settings-section-selector-chevron";
    selectorChevron.setAttribute("aria-hidden", "true");
    setIcon(selectorChevron, "chevron-down");
    this.sectionSelectorEl.append(this.sectionSelectorLabelEl, selectorChevron);
    this.sectionSelectorEl.addEventListener("click", () => (this.sectionSheetOpen ? this.closeSectionSheet(true) : this.openSectionSheet()));
    this.contentEl.append(this.sectionSelectorEl, this.navEl, this.contentContainerEl);
    this.phoneWidthQuery = window.matchMedia("(max-width: 700px)");
    this.phoneWidthQuery.addEventListener("change", this.onPhoneWidthChange);

    // A plugin being enabled/disabled while the modal is open must update the
    // nav immediately, and bounce back to Appearance if the currently active
    // tab just disappeared.
    this.unsubscribeSettingTabs = this.geodeApp.onSettingTabsChanged(() => {
      this.renderNav();
      if (
        !(BUILTIN_TAB_IDS as string[]).includes(this.activeTabId) &&
        !this.geodeApp.settingTabs.has(this.activeTabId)
      ) {
        this.activateTab("appearance");
      }
    });

    // Real Obsidian always opens Settings on Appearance; last-active tab is
    // not persisted across opens.
    this.activateTab("appearance");
  }

  /** Switch the content pane (and nav highlight) to the tab with this id. Drives nav clicks, openTabById, and the initial onOpen(). */
  activateTab(id: string): void {
    if (!(BUILTIN_TAB_IDS as string[]).includes(this.activeTabId)) {
      const prevTab = this.geodeApp.settingTabs.get(this.activeTabId);
      if (prevTab) {
        try {
          prevTab.hide();
        } catch (err) {
          console.error(err);
        }
      }
    }
    // Leaving the Performance tab must stop its ~2s metrics-polling
    // interval — otherwise it keeps polling in the background for as long
    // as the modal stays open on a different tab.
    if (this.activeTabId === "performance" && this.stopPerformanceTab) {
      this.stopPerformanceTab();
      this.stopPerformanceTab = null;
    }
    // Same reason as Performance above, and it cannot be left to the render
    // guard: this empties contentContainerEl but the container itself stays
    // connected, so a Sync-tab subscription would survive the switch and keep
    // painting detached nodes on a 1s ticker for the life of the modal.
    this.stopSyncProgress?.();
    this.stopSyncProgress = null;
    this.stopPairingUi?.();
    this.stopPairingUi = null;
    this.unsubscribeHotkeys?.();
    this.stopExternalRootsTab?.();
    this.stopExternalRootsTab = null;
    this.stopGithubTab?.();
    this.stopGithubTab = null;
    this.unsubscribeHotkeys = null;
    this.stopHotkeyRecorder?.();
    this.stopHotkeyRecorder = null;

    this.activeTabId = id;
    this.renderNav();
    this.contentContainerEl.empty();

    if (id === "appearance") {
      this.renderAppearanceTab(this.contentContainerEl);
    } else if (id === "files-and-links") {
      renderFilesAndLinksTab(this.contentContainerEl, this.geodeApp.excludedFiles);
    } else if (id === "editor") {
      this.renderEditorTab(this.contentContainerEl);
    } else if (id === "hotkeys") {
      this.renderHotkeysTab(this.contentContainerEl);
    } else if (id === "daily-notes") {
      this.renderDailyNotesTab(this.contentContainerEl);
    } else if (id === "unique-notes") {
      this.renderUniqueNotesTab(this.contentContainerEl);
    } else if (id === "templates") {
      this.renderTemplatesTab(this.contentContainerEl);
    } else if (id === "core-plugins") {
      this.renderCorePluginsTab(this.contentContainerEl);
    } else if (id === "community-plugins") {
      this.renderCommunityTab(this.contentContainerEl);
    } else if (id === "sync") {
      this.renderSyncTab(this.contentContainerEl);
    } else if (id === "advanced") {
      this.renderAdvancedTab(this.contentContainerEl);
    } else if (id === "project-folders") {
      const roots = this.geodeApp.host.externalRoots;
      if (!roots?.listGrants || !roots.removeStaleAssociation || !roots.removeOrphanGrant) { this.activateTab("appearance"); return; }
      this.stopExternalRootsTab = renderExternalRootsTab(this.contentContainerEl, roots);
    } else if (id === "github") {
      const githubAuth = window.geode.githubAuth;
      if (!githubAuth) { this.activateTab("appearance"); return; }
      this.stopGithubTab = renderGithubTab(this.contentContainerEl, githubAuth);
    } else if (id === "performance") {
      if (!this.geodeApp.host.capabilities.processDiagnostics) {
        this.activateTab("appearance");
        return;
      }
      this.stopPerformanceTab = renderPerformanceTab(this.contentContainerEl);
    } else {
      const tab = this.geodeApp.settingTabs.get(id);
      if (!tab) {
        // The requested plugin tab no longer exists (e.g. race with a
        // disable) — fall back rather than render an empty pane.
        this.activateTab("appearance");
        return;
      }
      this.contentContainerEl.appendChild(tab.containerEl);
      try {
        tab.display();
      } catch (err) {
        console.error(err);
        const errEl = document.createElement("div");
        errEl.className = "setting-tab-error";
        errEl.textContent = "This plugin's settings failed to load";
        this.contentContainerEl.appendChild(errEl);
      }
    }
  }

  /** The sections the nav offers, in display order. The first group is the untitled built-in list; the rest are titled plugin groups. */
  private collectNavGroups(): SettingsNavGroup[] {
    const groups: SettingsNavGroup[] = [];
    const builtin: SettingsNavItem[] = [
      { id: "appearance", label: "Appearance" },
      { id: "editor", label: "Editor" },
      { id: "hotkeys", label: "Hotkeys" },
      { id: "files-and-links", label: "Files and links" },
      { id: "daily-notes", label: "Daily Notes" },
      { id: "unique-notes", label: "Unique note creator" },
      { id: "templates", label: "Templates" },
      { id: "core-plugins", label: "Core plugins" },
      { id: "community-plugins", label: "Community plugins & themes" },
      { id: "sync", label: "Sync" },
      { id: "advanced", label: "Advanced" },
    ];
    if (this.geodeApp.host.externalRoots?.listGrants) builtin.push({ id: "project-folders", label: "Project folders" });
    if (window.geode.githubAuth) builtin.push({ id: "github", label: "GitHub" });
    if (this.geodeApp.host.capabilities.processDiagnostics) builtin.push({ id: "performance", label: "Performance" });
    groups.push({ title: null, items: builtin });

    const manifestName = (pluginId: string) => this.geodeApp.pluginManager?.getManifest(pluginId)?.name ?? pluginId;
    const meta = this.geodeApp.settingTabMeta;
    // Plugins that registered extra sections get their own sidebar group
    // (primary tab first as "General", then sections in registration order);
    // the rest stay in the shared "Plugin options" group.
    const sectionsByPlugin = new Map<string, { id: string; label: string }[]>();
    for (const [id, m] of meta) {
      if (!this.geodeApp.settingTabs.has(id)) continue;
      const list = sectionsByPlugin.get(m.pluginId) ?? [];
      list.push({ id, label: m.label });
      sectionsByPlugin.set(m.pluginId, list);
    }

    const pluginTabs = [...this.geodeApp.settingTabs.keys()]
      .filter((id) => !meta.has(id) && !sectionsByPlugin.has(id))
      .map((id) => ({ id, name: manifestName(id) }))
      .sort((a, b) => a.name.localeCompare(b.name));
    if (pluginTabs.length) groups.push({ title: "Plugin options", items: pluginTabs.map(({ id, name }) => ({ id, label: name })) });

    const sectioned = [...sectionsByPlugin.keys()]
      .map((pluginId) => ({ pluginId, name: manifestName(pluginId) }))
      .sort((a, b) => a.name.localeCompare(b.name));
    for (const { pluginId, name } of sectioned) {
      const items: SettingsNavItem[] = [];
      if (this.geodeApp.settingTabs.has(pluginId)) items.push({ id: pluginId, label: "General" });
      for (const { id, label } of sectionsByPlugin.get(pluginId)!) items.push({ id, label });
      groups.push({ title: name, items });
    }
    return groups;
  }

  /** Rebuild the left nav column: built-in tabs, then an alphabetized "Plugin options" group. */
  private renderNav(): void {
    // Rebuilding the list resets its scroll; keep the user's place across tab switches.
    const scrollTop = this.navEl.scrollTop;
    this.navEl.empty();
    this.navGroups = this.collectNavGroups();

    const addNavItem = ({ id, label }: SettingsNavItem, container: HTMLElement) => {
      const item = document.createElement("button");
      item.type = "button";
      item.className = "vertical-tab-nav-item";
      item.textContent = label;
      item.setAttribute("role", "tab");
      item.setAttribute("aria-selected", String(id === this.activeTabId));
      item.classList.toggle("is-active", id === this.activeTabId);
      item.addEventListener("click", () => this.activateTab(id));
      container.appendChild(item);
    };

    for (const { title, items } of this.navGroups) {
      let container: HTMLElement = this.navEl;
      if (title !== null) {
        container = document.createElement("div");
        container.className = "vertical-tab-header-group";
        const titleEl = document.createElement("div");
        titleEl.className = "vertical-tab-header-group-title";
        titleEl.textContent = title;
        container.appendChild(titleEl);
        this.navEl.appendChild(container);
      }
      for (const item of items) addNavItem(item, container);
    }
    this.navEl.scrollTop = scrollTop;
    this.syncSectionSelector();
  }

  /** Keep the phone selector's label (and an open sheet's rows) in step with the nav. */
  private syncSectionSelector(): void {
    const active = this.navGroups.flatMap((group) => group.items).find((item) => item.id === this.activeTabId);
    this.sectionSelectorLabelEl.textContent = active?.label ?? "";
    this.sectionSelectorEl.setAttribute("aria-label", `Settings section: ${active?.label ?? ""}`);
    if (this.sectionSheetOpen) this.renderSectionSheetRows();
  }

  private renderSectionSheetRows(): void {
    const list = this.sectionSheetListEl;
    if (!list) return;
    list.empty();
    this.navGroups.forEach((group, index) => {
      const groupEl = document.createElement("div");
      groupEl.className = "settings-section-group";
      groupEl.setAttribute("role", "group");
      const titleEl = document.createElement("div");
      titleEl.className = "settings-section-group-title";
      titleEl.id = `settings-section-group-${index}`;
      titleEl.textContent = group.title ?? "Options";
      groupEl.setAttribute("aria-labelledby", titleEl.id);
      groupEl.appendChild(titleEl);
      for (const { id, label } of group.items) {
        const row = document.createElement("button");
        row.type = "button";
        row.className = "settings-section-row";
        const text = document.createElement("span");
        text.className = "settings-section-row-label";
        text.textContent = label;
        row.appendChild(text);
        if (id === this.activeTabId) {
          row.setAttribute("aria-current", "true");
          row.classList.add("is-current");
          const check = document.createElement("span");
          check.className = "settings-section-row-check";
          check.setAttribute("aria-hidden", "true");
          setIcon(check, "check");
          row.appendChild(check);
        }
        row.addEventListener("click", () => {
          this.closeSectionSheet(true);
          if (id !== this.activeTabId) this.activateTab(id);
        });
        groupEl.appendChild(row);
      }
      list.appendChild(groupEl);
    });
  }

  private openSectionSheet(): void {
    if (this.sectionSheetOpen) return;
    const layer = document.createElement("div");
    layer.className = "settings-section-sheet-layer";
    const backdrop = document.createElement("div");
    backdrop.className = "settings-section-backdrop";
    backdrop.addEventListener("click", () => this.closeSectionSheet(true));
    const sheet = document.createElement("div");
    sheet.className = "settings-section-sheet";
    sheet.setAttribute("role", "dialog");
    sheet.setAttribute("aria-modal", "true");
    sheet.setAttribute("aria-label", "Settings sections");
    sheet.tabIndex = -1;
    const handle = document.createElement("div");
    handle.className = "settings-section-sheet-handle";
    handle.setAttribute("aria-hidden", "true");
    const header = document.createElement("div");
    header.className = "settings-section-sheet-header";
    const title = document.createElement("div");
    title.className = "settings-section-sheet-title";
    title.textContent = "Sections";
    const done = document.createElement("button");
    done.type = "button";
    done.className = "settings-section-sheet-done";
    done.textContent = "Done";
    done.addEventListener("click", () => this.closeSectionSheet(true));
    header.append(title, done);
    const body = document.createElement("div");
    body.className = "settings-section-sheet-body";
    sheet.append(handle, header, body);
    layer.append(backdrop, sheet);
    this.containerEl.appendChild(layer);
    this.sectionSheetLayerEl = layer;
    this.sectionSheetListEl = body;
    this.sectionSheetOpen = true;
    this.renderSectionSheetRows();
    this.sectionSelectorEl.setAttribute("aria-expanded", "true");
    // Everything behind the sheet is inert, so focus and assistive tech stay inside it.
    this.modalEl.inert = true;
    (body.querySelector<HTMLElement>(".settings-section-row.is-current") ?? sheet).focus({ preventScroll: true });
    body.querySelector(".settings-section-row.is-current")?.scrollIntoView({ block: "center" });

    // Escape and Tab are handled in the capture phase on window, ahead of the app keymap, so Escape closes just the sheet.
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        this.closeSectionSheet(true);
      } else if (event.key === "Tab") {
        const focusable = [...sheet.querySelectorAll<HTMLElement>("button")];
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        const active = document.activeElement;
        if (!sheet.contains(active)) { event.preventDefault(); first?.focus(); }
        else if (event.shiftKey && active === first) { event.preventDefault(); last?.focus(); }
        else if (!event.shiftKey && active === last) { event.preventDefault(); first?.focus(); }
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    this.removeSectionSheetKeys = () => window.removeEventListener("keydown", onKeyDown, true);
  }

  /** Dismiss the sheet. `restoreFocus` returns focus to the selector row (skipped when the whole modal is going away). */
  private closeSectionSheet(restoreFocus: boolean): void {
    if (!this.sectionSheetOpen) return;
    this.sectionSheetOpen = false;
    this.removeSectionSheetKeys?.();
    this.removeSectionSheetKeys = null;
    this.sectionSheetLayerEl?.remove();
    this.sectionSheetLayerEl = null;
    this.sectionSheetListEl = null;
    this.modalEl.inert = false;
    this.sectionSelectorEl.setAttribute("aria-expanded", "false");
    if (restoreFocus) this.sectionSelectorEl.focus({ preventScroll: true });
  }

  private renderAppearanceTab(container: HTMLElement): void {
    const s = this.geodeApp.settings;
    container.innerHTML = `<h2>Appearance</h2>`;
    const { control: schemeControl } = this.addRow(container, "Base color scheme");
    const schemeSelect = document.createElement("select");
    schemeSelect.className = "dropdown";
    schemeSelect.setAttribute("aria-label", "Base color scheme");
    for (const [value, text] of [["dark", "Dark"], ["light", "Light"], ["auto", "Auto (follow system)"]]) {
      const opt = document.createElement("option");
      opt.value = value;
      opt.textContent = text;
      schemeSelect.appendChild(opt);
    }
    schemeSelect.value = s.theme;
    schemeSelect.addEventListener("change", () => {
      s.theme = normalizeThemeSetting(schemeSelect.value, s.theme);
      this.geodeApp.applySettings();
      this.geodeApp.saveSettings();
    });
    schemeControl.appendChild(schemeSelect);
    this.addToggle(container, "Readable line length", s.readableLineLength, (v) => {
      s.readableLineLength = v;
      this.geodeApp.applySettings();
    });
    this.addToggle(container, "Show ribbon", s.showRibbon, (v) => {
      s.showRibbon = v;
      this.geodeApp.applySettings();
      this.geodeApp.saveSettings();
    });
    this.addToggle(container, "Show status bar", s.showStatusBar, (v) => {
      s.showStatusBar = v;
      this.geodeApp.applySettings();
      this.geodeApp.saveSettings();
    });
    // Theme picker: Default + app-owned built-ins + vault-owned themes.
    this.addDropdown(
      container,
      "Theme",
      () => this.geodeApp.themeManager.list(),
      s.cssTheme,
      async (value) => {
        s.cssTheme = value;
        await this.geodeApp.themeManager.apply(value);
        this.geodeApp.saveSettings();
      }
    );
  }

  private renderEditorTab(container: HTMLElement): void {
    container.innerHTML = "<h2>Editor</h2>";
    for (const [key, label] of [["foldHeading", "Fold heading"], ["foldIndent", "Fold indent"]] as const) {
      this.addToggle(container, label, this.geodeApp.settings[key], value => {
        void this.geodeApp.vault.setConfig(key, value).then(() => {
          // Persistence errors restore settings; reflect the resulting value.
          const input = container.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`);
          if (input) input.checked = this.geodeApp.settings[key];
        });
      });
    }
  }

  private renderHotkeysTab(container: HTMLElement): void {
    container.innerHTML = `<h2>Hotkeys</h2>`;
    const guidance = document.createElement("p");
    guidance.className = "hotkey-guidance";
    guidance.textContent = "Use a physical hardware keyboard to record shortcuts. Touch-only devices can still remove and reset assignments.";
    const controls = document.createElement("div");
    controls.className = "hotkey-controls";
    const search = document.createElement("input");
    search.type = "search";
    search.placeholder = "Search commands…";
    search.setAttribute("aria-label", "Search hotkeys");
    const assignedLabel = document.createElement("label");
    const assigned = document.createElement("input");
    assigned.type = "checkbox";
    assignedLabel.append(assigned, " Assigned only");
    controls.append(search, assignedLabel);
    const list = document.createElement("div");
    list.className = "hotkey-list";
    container.append(guidance, controls, list);

    const render = () => {
      list.empty();
      const query = search.value.trim().toLowerCase();
      const commands = this.geodeApp.commands.listCommands().sort((a, b) => a.name.localeCompare(b.name));
      for (const command of commands) {
        const bindings = this.geodeApp.commands.bindingsFor(command.id);
        if (assigned.checked && !bindings.length) continue;
        if (query && !`${command.name} ${command.id}`.toLowerCase().includes(query)) continue;
        const row = document.createElement("div");
        row.className = "hotkey-command";
        row.dataset.commandId = command.id;
        row.setAttribute("role", "group");
        row.setAttribute("aria-label", command.name);
        const info = document.createElement("div");
        info.className = "hotkey-command-info";
        const name = document.createElement("div"); name.className = "hotkey-command-name"; name.textContent = command.name;
        const id = document.createElement("div"); id.className = "hotkey-command-id"; id.textContent = command.id;
        info.append(name, id);
        const bindingList = document.createElement("div"); bindingList.className = "hotkey-bindings";
        for (const binding of bindings) {
          const pill = document.createElement("span"); pill.className = "hotkey-pill"; pill.textContent = displayHotkey(binding);
          const owners = this.geodeApp.commands.snapshot().ownersByBinding[bindingIdentity(binding)] ?? [];
          if (owners.length > 1) {
            const conflictingNames = owners
              .filter(owner => owner !== command.id)
              .map(owner => this.geodeApp.commands.findCommand(owner)?.name ?? owner);
            const conflictDescription = `${displayHotkey(binding)} conflicts with ${conflictingNames.join(", ")}`;
            pill.classList.add("is-conflicted");
            pill.title = conflictDescription;
            const indicator = document.createElement("span");
            indicator.className = "hotkey-conflict-indicator";
            indicator.textContent = "Conflict";
            indicator.setAttribute("aria-label", conflictDescription);
            pill.append(indicator);
          }
          const remove = document.createElement("button"); remove.type = "button"; remove.textContent = "×"; remove.setAttribute("aria-label", `Remove ${displayHotkey(binding)} from ${command.name}`);
          remove.addEventListener("click", () => void this.geodeApp.commands.removeBinding(command.id, binding));
          pill.append(remove); bindingList.append(pill);
        }
        const add = document.createElement("button"); add.type = "button"; add.className = "hotkey-add"; add.textContent = "+"; add.setAttribute("aria-label", `Add hotkey for ${command.name}`);
        add.addEventListener("click", () => this.captureHotkey(command.id, command.name, add, row));
        bindingList.append(add);
        if (this.geodeApp.commands.hasOverride(command.id)) {
          const reset = document.createElement("button"); reset.type = "button"; reset.className = "hotkey-reset"; reset.textContent = "Reset";
          reset.setAttribute("aria-label", `Reset hotkeys for ${command.name}`);
          reset.addEventListener("click", () => void this.geodeApp.commands.resetBindings(command.id)); bindingList.append(reset);
        }
        row.append(info, bindingList); list.append(row);
      }
    };
    search.addEventListener("input", render); assigned.addEventListener("change", render);
    this.unsubscribeHotkeys = this.geodeApp.commands.onChange(render);
    render();
  }

  private renderTemplatesTab(container: HTMLElement): void {
    const templates = this.geodeApp.templates;
    container.innerHTML = `<h2>Templates</h2>`;
    const update = async (patch: Partial<TemplatesConfig>, sync?: () => void) => {
      try { await templates.update(patch); }
      catch (err) {
        console.error(err);
        this.geodeApp.notify("Could not save Templates settings. Your previous settings are still active.");
        if (!sync && this.activeTabId === "templates") this.activateTab("templates");
      }
      sync?.();
    };
    this.addToggle(container, "Enable Templates", templates.enabled, enabled => void update({ enabled }));
    for (const [key, label] of [["folder", "Template folder location"], ["dateFormat", "Date format"], ["timeFormat", "Time format"]] as const) {
      const input = this.addTextInput(container, label, templates.options[key], value => {
        void update({ [key]: value }, () => { input.value = templates.options[key]; });
      });
    }
  }

  private renderDailyNotesTab(container: HTMLElement): void {
    const dailyNotes = this.geodeApp.dailyNotes;
    container.innerHTML = `<h2>Daily Notes</h2>`;
    this.addToggle(
      container,
      "Enable Daily Notes",
      dailyNotes.enabled,
      (enabled) => void this.updateDailyNotes({ enabled })
    );
    let folderInput!: HTMLInputElement;
    folderInput = this.addTextInput(
      container,
      "New file location",
      dailyNotes.options.folder,
      (folder) => void this.updateDailyNotes(
        { folder },
        () => { folderInput.value = dailyNotes.options.folder; }
      )
    );
    let formatInput!: HTMLInputElement;
    formatInput = this.addTextInput(
      container,
      "Date format",
      dailyNotes.options.format,
      (format) => void this.updateDailyNotes(
        { format },
        () => { formatInput.value = dailyNotes.options.format; }
      )
    );
    let templateInput!: HTMLInputElement;
    templateInput = this.addTextInput(
      container,
      "Template file location",
      dailyNotes.options.template,
      (template) => void this.updateDailyNotes(
        { template },
        () => { templateInput.value = dailyNotes.options.template; }
      )
    );
  }

  private async updateDailyNotes(
    patch: Partial<{ enabled: boolean; folder: string; format: string; template: string }>,
    synchronizeControl?: () => void
  ): Promise<void> {
    try {
      await this.geodeApp.dailyNotes.update(patch);
      synchronizeControl?.();
    } catch (err) {
      console.error(err);
      this.geodeApp.notify("Could not save Daily Notes settings. Your previous settings are still active.");
      if (synchronizeControl) synchronizeControl();
      else if (this.activeTabId === "daily-notes") this.activateTab("daily-notes");
    }
  }

  private renderUniqueNotesTab(container: HTMLElement): void {
    const unique = this.geodeApp.uniqueNotes;
    container.innerHTML = `<h2>Unique note creator</h2>`;
    const update = async (patch: Partial<{ enabled: boolean; folder: string; format: string; template: string }>, sync?: () => void) => {
      try { await unique.update(patch); this.geodeApp.syncUniqueNoteRibbon(); sync?.(); }
      catch (err) {
        console.error(err);
        this.geodeApp.notify("Could not save Unique note creator settings. Your previous settings are still active.");
        if (sync) sync(); else if (this.activeTabId === "unique-notes") this.activateTab("unique-notes");
      }
    };
    this.addToggle(container, "Enable Unique note creator", unique.enabled, enabled => void update({ enabled }));
    for (const [key, label] of [["folder", "New file location"], ["format", "Date format"], ["template", "Template file location"]] as const) {
      const input = this.addTextInput(container, label, unique.options[key], value => {
        void update({ [key]: value }, () => { input.value = unique.options[key]; });
      });
    }
  }

  private renderNoteComposerSettings(container: HTMLElement): void {
    const composer = this.geodeApp.noteComposer;
    container.insertAdjacentHTML("beforeend", `<h3>Note composer</h3>`);
    const save = async (patch: Parameters<typeof composer.update>[0]) => {
      try { await composer.update(patch); this.geodeApp.syncNoteComposerPlugin(); }
      catch (err) {
        console.error(err);
        this.geodeApp.notify("Could not save Note composer settings. Your previous settings are still active.");
        this.activateTab(this.activeTabId);
      }
    };
    this.addToggle(container, "Enable Note composer", composer.enabled, (enabled) => void save({ enabled }));
    this.addToggle(container, "Ask before merging", composer.options.askBeforeMerging, (askBeforeMerging) => void save({ askBeforeMerging }));
    const { control } = this.addRow(container, "Text after extraction");
    const select = document.createElement("select");
    select.className = "dropdown";
    select.setAttribute("aria-label", "Text after extraction");
    for (const [value, label] of [["link", "Link to new file"], ["embed", "Embed new file"], ["none", "None"]] as const) {
      select.add(new Option(label, value));
    }
    select.value = composer.options.textAfterExtraction;
    select.addEventListener("change", () => void save({ textAfterExtraction: select.value as TextAfterExtraction }));
    control.appendChild(select);
    const template = this.addTextInput(container, "Template file location", composer.options.template, (value) => {
      void save({ template: value }).then(() => { template.value = composer.options.template; });
    });
  }

  private renderCorePluginsTab(container: HTMLElement): void {
    const webViewer = this.geodeApp.webViewer;
    container.innerHTML = `<h2>Core plugins</h2><h3>Slash commands</h3>`;
    this.addToggle(container, "Enable Slash commands", this.geodeApp.settings.slashCommandsEnabled, (enabled) => {
      this.geodeApp.settings.slashCommandsEnabled = enabled;
      this.geodeApp.syncSlashCommandsPlugin();
      this.geodeApp.saveSettings();
    });
    container.insertAdjacentHTML("beforeend", `<h3>Slides</h3>`);
    this.addToggle(container, "Enable Slides", this.geodeApp.settings.slidesEnabled, (enabled) => {
      this.geodeApp.settings.slidesEnabled = enabled;
      this.geodeApp.syncSlidesPlugin();
      this.geodeApp.saveSettings();
    });
    container.insertAdjacentHTML("beforeend", `<h3>Footnotes</h3>`);
    this.addToggle(container, "Enable Footnotes", this.geodeApp.settings.footnotesEnabled, (enabled) => {
      this.geodeApp.settings.footnotesEnabled = enabled;
      void this.geodeApp.syncFootnotesPlugin().then(() => this.geodeApp.host.config.write("app", this.geodeApp.settings)).catch(() => this.geodeApp.notify("Could not update Footnotes"));
    });
    this.renderNoteComposerSettings(container);
    container.insertAdjacentHTML("beforeend", `<h3>Audio recorder</h3>`);
    this.addToggle(container, "Enable Audio recorder", this.geodeApp.settings.audioRecorderEnabled, (enabled) => {
      this.geodeApp.settings.audioRecorderEnabled = enabled;
      this.geodeApp.syncAudioRecorderPlugin();
      this.geodeApp.saveSettings();
    });
    container.insertAdjacentHTML("beforeend", `<h3>Format converter</h3>`);
    this.addToggle(container, "Enable Format converter", this.geodeApp.settings.formatConverterEnabled, (enabled) => {
      this.geodeApp.settings.formatConverterEnabled = enabled;
      this.geodeApp.syncFormatConverterPlugin();
      this.geodeApp.saveSettings();
    });
    container.insertAdjacentHTML("beforeend", `<h3>Web Viewer</h3>`);
    this.addToggle(container, "Enable Web Viewer", webViewer.enabled, (enabled) => {
      void this.updateWebViewer({ enabled });
    });
    let searchInput!: HTMLInputElement;
    searchInput = this.addTextInput(container, "Search engine", webViewer.options.searchEngine, (searchEngine) => {
      void this.updateWebViewer({ searchEngine }, () => { searchInput.value = webViewer.options.searchEngine; });
    });
    let homeInput!: HTMLInputElement;
    homeInput = this.addTextInput(container, "Home URL", webViewer.options.homeUrl, (homeUrl) => {
      void this.updateWebViewer({ homeUrl }, () => { homeInput.value = webViewer.options.homeUrl; });
    });
    this.addToggle(container, "Open external links in Geode", webViewer.options.openLinksInApp, (openLinksInApp) => {
      void this.updateWebViewer({ openLinksInApp });
    });
    const { control: cookieControl } = this.addRow(
      container,
      "Import cookies from Chrome",
      "One-time import so viewer tabs open already logged in."
    );
    const cookieBtn = document.createElement("button");
    cookieBtn.textContent = "Import cookies from Chrome…";
    cookieBtn.disabled = !this.geodeApp.host.capabilities.chromeCookieImport || !webViewer.enabled;
    cookieBtn.title = cookieBtn.disabled ? "Chrome cookie import requires Web Viewer on desktop" : "";
    cookieBtn.addEventListener("click", () => new ChromeCookieImportModal(this.geodeApp).open());
    cookieControl.appendChild(cookieBtn);
    this.renderIcloudSyncSettings(container);
    this.renderCompassSyncSettings(container);
  }

  /** Re-render Core plugins without losing the user's place: the tab is rebuilt from scratch, which resets scroll to the top. */
  private reloadCoreTabKeepingScroll(): void {
    let scroller: HTMLElement | null = this.contentContainerEl;
    while (scroller && scroller.scrollHeight <= scroller.clientHeight) scroller = scroller.parentElement;
    const top = scroller?.scrollTop ?? 0;
    this.activateTab("core-plugins");
    if (scroller) scroller.scrollTop = top;
    // Sections that fill in asynchronously (iCloud) are shorter at this instant, so the browser clamps the offset;
    // they call `restorePendingCoreScroll` once they have their final height.
    this.pendingCoreScroll = scroller ? { el: scroller, top } : null;
  }
  private pendingCoreScroll: { el: HTMLElement; top: number } | null = null;
  private restorePendingCoreScroll(): void {
    const pending = this.pendingCoreScroll;
    this.pendingCoreScroll = null;
    if (pending?.el.isConnected) pending.el.scrollTop = pending.top;
  }

  /**
   * iCloud sync core plugin (ADR 0030): enable toggle, container availability, and the remote folder choice.
   * Shown only where the host can reach Geode's iCloud container; elsewhere the plugin cannot run, so there is
   * nothing to configure.
   */
  private renderIcloudSyncSettings(container: HTMLElement): void {
    if (!this.geodeApp.host.capabilities.icloudContainer) return;
    const section = document.createElement("div");
    section.className = "icloud-sync-settings";
    container.appendChild(section);
    section.innerHTML = `<h3>iCloud sync</h3>`;
    this.addToggle(section, "Enable iCloud sync", this.geodeApp.settings.icloudSyncEnabled, (enabled) => {
      this.geodeApp.settings.icloudSyncEnabled = enabled;
      this.geodeApp.syncIcloudSyncPlugin();
      this.geodeApp.saveSettings();
      this.reloadCoreTabKeepingScroll();
    });
    // Managed sync policy (docs/adr/0053): the toggle stays visible but disabled, with a note. The main process refuses
    // the iCloud container channel regardless; the stored setting is left as it is, so lifting the policy resumes.
    void this.geodeApp.getSyncPolicy().then(policy => {
      const reason = syncProviderBlockReason(policy, "icloud");
      if (!reason || !section.isConnected) return;
      const toggle = section.querySelector<HTMLInputElement>('input[aria-label="Enable iCloud sync"]');
      if (toggle) toggle.disabled = true;
      const note = document.createElement("p"); note.className = "setting-item-description"; note.setAttribute("data-sync-policy-note", "");
      note.textContent = "Managed by your administrator: iCloud sync is not permitted by policy.";
      section.querySelector("h3")?.after(note);
    });
    const plugin = this.geodeApp.icloudSyncPlugin;
    if (!this.geodeApp.settings.icloudSyncEnabled || !plugin) return;

    const status = document.createElement("p");
    status.className = "setting-item-description icloud-sync-status";
    status.textContent = "Checking Geode's iCloud container…";
    section.appendChild(status);
    const controls = document.createElement("div");
    section.appendChild(controls);

    const notice = (message: string) => this.geodeApp.notify(message);
    const render = async (): Promise<void> => {
      let remote;
      try {
        remote = await plugin.describeRemote();
      } catch (error) {
        status.textContent = `Could not read the iCloud container: ${error instanceof Error ? error.message : String(error)}`;
        return;
      }
      if (!section.isConnected) return;
      controls.replaceChildren();
      if (remote.state === "unavailable") {
        status.textContent = `iCloud container unavailable: ${remote.message}`;
        return;
      }
      const describe = { missing: "will be created on first sync", marked: "existing Geode folder", empty: "empty", unmarked: "NOT a Geode folder" } as const;
      status.textContent = `Remote: iCloud container / ${remote.name} (${describe[remote.folder]})`;

      let typed = remote.name;
      const apply = async (value: string): Promise<void> => {
        const result = await plugin.applyFolder(value);
        if (!result.ok) {
          notice(result.message);
          return;
        }
        notice(result.changed ? `Remote folder set to "${result.name}" (name was adjusted to be safe).` : `Remote folder set to "${result.name}".`);
        this.reloadCoreTabKeepingScroll();
      };

      const { control: nameControl } = this.addRow(controls, "Remote folder name", "Folder in Geode's iCloud container that holds this vault's synced copy. Defaults to the vault's folder name. Use the same name on every device. Disconnect sync before changing it.");
      const input = document.createElement("input");
      input.type = "text";
      input.className = "web-view-address";
      input.style.width = "20rem";
      input.setAttribute("aria-label", "Remote folder name");
      input.spellcheck = false;
      input.value = remote.name;
      input.addEventListener("input", () => { typed = input.value; });
      nameControl.appendChild(input);
      const applyBtn = document.createElement("button");
      applyBtn.textContent = "Apply";
      applyBtn.addEventListener("click", () => void apply(typed));
      nameControl.appendChild(applyBtn);

      const { control: pickControl } = this.addRow(controls, "Use an existing remote folder", "Folders in the container that already contain a Geode sync marker, e.g. created by another device.");
      const select = document.createElement("select");
      select.className = "dropdown";
      select.setAttribute("aria-label", "Existing remote folder");
      select.add(new Option(remote.existing.length ? "Select a folder…" : "No existing folders found", ""));
      for (const name of remote.existing) select.add(new Option(name, name));
      select.value = remote.existing.includes(remote.name) ? remote.name : "";
      select.addEventListener("change", () => { if (select.value) void apply(select.value); });
      pickControl.appendChild(select);
    };
    void render().finally(() => this.restorePendingCoreScroll());
  }

  /**
   * Compass sync core plugin: enable toggle and connection settings. Every field saves as it is edited; the token and the
   * extra header's value go to secure storage and are never shown again. Pick "Compass" under Settings > Sync afterwards.
   */
  private renderCompassSyncSettings(container: HTMLElement): void {
    const section = document.createElement("div");
    section.className = "compass-sync-settings";
    container.appendChild(section);
    section.innerHTML = `<h3>Compass sync</h3>`;
    this.addToggle(section, "Enable Compass sync", this.geodeApp.settings.compassSyncEnabled, (enabled) => {
      this.geodeApp.settings.compassSyncEnabled = enabled;
      this.geodeApp.syncCompassSyncPlugin();
      this.geodeApp.saveSettings();
      this.reloadCoreTabKeepingScroll();
    });
    const plugin = this.geodeApp.compassSyncPlugin;
    if (!this.geodeApp.settings.compassSyncEnabled || !plugin) return;

    const { control } = this.addRow(section, "Connection", "Syncs this vault's Markdown notes with the docs of a Compass workspace. Then choose Compass under Settings > Sync. Non-Markdown files are not synced.");
    control.parentElement?.classList.add("sync-stacked-setting");
    const field = (label: string, input: HTMLInputElement | HTMLSelectElement, help?: string) => {
      const wrap = document.createElement("label"); wrap.className = "sync-field";
      const text = document.createElement("span"); text.className = "sync-field-label"; text.textContent = label;
      wrap.append(text, input);
      if (help) { const note = document.createElement("span"); note.className = "sync-field-help"; note.textContent = help; wrap.append(note); }
      return wrap;
    };
    const text = (label: string, type: string, placeholder: string) => {
      const input = document.createElement("input"); input.type = type; input.placeholder = placeholder; input.autocomplete = "off"; input.spellcheck = false; input.setAttribute("aria-label", label);
      return input;
    };
    const url = text("Compass URL", "url", "https://compass.example.com");
    const workspace = text("Compass workspace id", "text", "workspace id");
    const token = text("Compass token", "password", "Access token");
    const headerName = text("Extra header name", "text", "x-vercel-protection-bypass");
    const headerValue = text("Extra header value", "password", "Header value");
    const trash = document.createElement("select"); trash.setAttribute("aria-label", "Compass deletions");
    trash.append(new Option("Move to \"Geode Trash\" folder (recoverable)", "move"), new Option("Delete permanently", "delete"));
    const secureNote = document.createElement("div"); secureNote.className = "sync-field-help";
    if (!plugin.canStoreSecrets) { token.disabled = true; headerValue.disabled = true; secureNote.textContent = "Secure storage is unavailable on this device, so Compass cannot be used here. Tokens are never kept in the vault or in app settings."; }
    const test = document.createElement("button"); test.type = "button"; test.textContent = "Test connection";
    const result = document.createElement("div"); result.className = "sync-setup-result"; result.setAttribute("aria-live", "polite");
    control.append(
      field("Compass URL", url, "Base URL of the Compass deployment."), field("Workspace id", workspace),
      field("Token", token, "Kept in secure storage on this device only."), secureNote,
      field("Extra header name", headerName, "Optional, e.g. x-vercel-protection-bypass for a preview deployment."), field("Extra header value", headerValue),
      field("When a note is deleted locally", trash), test, result,
    );

    let debounce: ReturnType<typeof setTimeout> | undefined, chain: Promise<void> = Promise.resolve(), tokenDirty = false, headerDirty = false;
    const save = () => {
      const pendingToken = tokenDirty ? token.value : undefined, pendingHeader = headerDirty ? headerValue.value : undefined;
      tokenDirty = headerDirty = false;
      const config = { baseUrl: url.value, workspaceId: workspace.value, extraHeaderName: headerName.value, trashMode: trash.value === "delete" ? "delete" as const : "move" as const, useDelta: false };
      chain = chain.then(async () => {
        await plugin.setConfig(config);
        if (pendingToken !== undefined) { await plugin.setToken(pendingToken); token.value = ""; token.placeholder = pendingToken ? "Token saved on this device" : "Access token"; }
        if (pendingHeader !== undefined) { await plugin.setExtraHeaderValue(pendingHeader); headerValue.value = ""; headerValue.placeholder = pendingHeader ? "Header value saved on this device" : "Header value"; }
      }).then(() => { result.textContent = "Compass settings saved."; }, error => { result.textContent = error instanceof Error ? error.message : String(error); });
      return chain;
    };
    const queue = () => { clearTimeout(debounce); debounce = setTimeout(() => void save(), 300); };
    for (const el of [url, workspace, headerName]) el.addEventListener("input", queue);
    trash.addEventListener("change", queue);
    token.addEventListener("input", () => { tokenDirty = true; });
    token.addEventListener("change", () => { tokenDirty = true; queue(); });
    headerValue.addEventListener("input", () => { headerDirty = true; });
    headerValue.addEventListener("change", () => { headerDirty = true; queue(); });
    void plugin.getConfig().then(async config => {
      if (!control.isConnected) return;
      url.value = config.baseUrl; workspace.value = config.workspaceId; headerName.value = config.extraHeaderName; trash.value = config.trashMode;
      if (await plugin.hasToken()) token.placeholder = "Token saved on this device";
      if (await plugin.hasExtraHeaderValue()) headerValue.placeholder = "Header value saved on this device";
    }).catch(error => { result.textContent = error instanceof Error ? error.message : String(error); });
    test.addEventListener("click", () => {
      result.textContent = "Connecting...";
      clearTimeout(debounce);
      void save().then(() => plugin.testConnection()).then(message => { result.textContent = message; }).catch(error => { result.textContent = error instanceof Error ? error.message : String(error); });
    });
  }

  private async updateWebViewer(
    patch: Partial<{ enabled: boolean; searchEngine: string; homeUrl: string; openLinksInApp: boolean }>,
    synchronizeControl?: () => void,
  ): Promise<void> {
    try {
      await this.geodeApp.webViewer.update(patch);
      synchronizeControl?.();
    } catch (err) {
      console.error(err);
      const message = err instanceof WebViewerUpdateError && err.persistenceCompensationFailed
        ? "Could not finish changing Web Viewer. In-memory settings were restored, but saved state may differ; restart Geode before retrying."
        : err instanceof WebViewerUpdateError && err.lifecycleCompensationFailed
          ? "Could not finish changing Web Viewer. Settings were restored, but the active viewer lifecycle may differ; restart Geode before retrying."
          : "Could not save Web Viewer settings. Your previous settings are still active.";
      this.geodeApp.notify(message);
      if (synchronizeControl) synchronizeControl();
      else if (this.activeTabId === "core-plugins") this.activateTab("core-plugins");
    }
  }

  private captureHotkey(commandId: string, commandName: string, button: HTMLButtonElement, row: HTMLElement): void {
    this.stopHotkeyRecorder?.();
    button.textContent = "Press keys…";
    button.setAttribute("aria-label", `Recording hotkey for ${commandName}. Press Escape to cancel.`);
    const status = document.createElement("span");
    status.className = "hotkey-recording-status";
    status.setAttribute("role", "status");
    status.textContent = `Recording hotkey for ${commandName}. Press Escape to cancel.`;
    row.append(status);
    let active = true;
    const stop = (announcement?: string) => {
      if (!active) return;
      active = false;
      window.removeEventListener("keydown", listener, true);
      button.textContent = "+";
      button.setAttribute("aria-label", `Add hotkey for ${commandName}`);
      if (announcement) {
        status.textContent = announcement;
        window.setTimeout(() => status.remove(), 1500);
      } else {
        status.remove();
      }
      if (this.stopHotkeyRecorder === stop) this.stopHotkeyRecorder = null;
    };
    const listener = async (event: KeyboardEvent) => {
      event.preventDefault(); event.stopPropagation();
      if (event.code === "Escape") { stop("Hotkey recording canceled."); return; }
      const binding = eventToBinding(event);
      if (!binding) return;
      stop();
      if (["Mod+KeyQ", "Mod+KeyW", "Mod+KeyT"].includes(bindingIdentity(binding))) {
        this.geodeApp.notify("This shortcut may be reserved by the operating system or host.");
      }
      const result = await this.geodeApp.commands.assignBinding(commandId, binding);
      if (result.status !== "conflict") return;
      const existing = row.querySelector(".hotkey-conflict-choice"); existing?.remove();
      const choice = document.createElement("div"); choice.className = "hotkey-conflict-choice";
      choice.setAttribute("role", "alert");
      const names = result.owners.map(owner => this.geodeApp.commands.findCommand(owner)?.name ?? owner);
      choice.append(` ${displayHotkey(binding)} is assigned to ${names.join(", ")}. `);
      if (["Mod+KeyQ", "Mod+KeyW", "Mod+KeyT"].includes(bindingIdentity(binding))) {
        const warning = document.createElement("span"); warning.className = "hotkey-reserved-warning"; warning.textContent = " This shortcut may be reserved by the operating system or host."; choice.append(warning);
      }
      const cancel = document.createElement("button"); cancel.type = "button"; cancel.textContent = "Cancel"; cancel.addEventListener("click", () => choice.remove());
      const reassign = document.createElement("button"); reassign.type = "button"; reassign.textContent = `Reassign to ${commandName}`;
      reassign.addEventListener("click", async () => { await this.geodeApp.commands.assignBinding(commandId, binding, { reassign: true }); choice.remove(); });
      choice.append(cancel, reassign); row.append(choice);
    };
    this.stopHotkeyRecorder = stop;
    window.addEventListener("keydown", listener, true);
  }

  private renderCommunityTab(container: HTMLElement): void {
    const communityHeading = document.createElement("h2");
    communityHeading.textContent = "Community plugins & themes";
    container.appendChild(communityHeading);
    // Advisory UI for the pluginInstall policy; the main-process handlers enforce it (docs/adr/0052).
    const installPolicy = readInstallControlState();
    const policyNoteEl = document.createElement("div");
    policyNoteEl.className = "managed-policy-note-host";
    container.appendChild(policyNoteEl);
    void installPolicy.then((st) => { if (st.note) appendManagedNote(policyNoteEl, st.note); });
    if (!this.geodeApp.host.capabilities.nodePlugins) {
      const unavailable = document.createElement("p");
      unavailable.className = "community-mobile-unavailable";
      unavailable.textContent = "Installed vault plugins can run when admitted as mobile compatible. GitHub installation and native request/secret services arrive in Slice 3A2.";
      container.appendChild(unavailable);
    }
    const { control } = this.addRow(container, "Install from GitHub");
    const addBtn = document.createElement("button");
    addBtn.textContent = "Add…";
    addBtn.disabled = !this.geodeApp.host.capabilities.nodePlugins;
    addBtn.title = addBtn.disabled ? "Community installation is available on desktop only" : "";
    control.appendChild(addBtn);
    void installPolicy.then((st) => { if (!st.github && st.note) disableManaged(addBtn, st.note); });
    const listEl = document.createElement("div");
    listEl.className = "community-list";
    container.appendChild(listEl);
    addBtn.addEventListener("click", () => {
      new InstallFromGithubModal(this.geodeApp, this.geodeApp.communityManager, () =>
        this.renderCommunityList(listEl)
      ).open();
    });

    if (this.geodeApp.host.capabilities.nodePlugins) {
      const catalogEl = document.createElement("section");
      catalogEl.className = "supported-plugin-catalog";
      container.appendChild(catalogEl);
      void installPolicy.then((st) => {
        if (!st.catalog) {
          // Shown, not removed, so the administrator's reason is visible. Nothing is fetched.
          const blocked = document.createElement("div");
          blocked.className = "supported-catalog-state managed-policy-note";
          blocked.textContent = st.note ?? "Managed by your administrator: the supported-plugin catalog is unavailable.";
          catalogEl.appendChild(blocked);
          return;
        }
        return renderSupportedPluginCatalog(catalogEl, {
          load: () => window.geode.getSupportedPluginCatalog!(),
          install: (plugin, release) => this.geodeApp.communityManager.installSupported(plugin.id, release),
          enable: (pluginId) => this.geodeApp.pluginManager.enable(pluginId),
          getLoadError: (pluginId) => this.geodeApp.pluginManager.getLoadError(pluginId),
          onInstalled: () => { void this.renderCommunityList(listEl); },
        });
      });
    }

    const mobileTransport = this.geodeApp.host.supportedPluginTransport;
    if (!this.geodeApp.host.capabilities.nodePlugins && this.geodeApp.pluginManager.isMobileRuntime() && mobileTransport) {
      const catalogEl = document.createElement("section");
      catalogEl.className = "supported-plugin-catalog";
      container.appendChild(catalogEl);
      void renderMobileSupportedPluginCatalog(catalogEl, {
        load: () => loadMobileSupportedCatalog({
          transport: mobileTransport,
          deviceState: this.geodeApp.host.deviceState,
          currentGeodeVersion: GEODE_APP_VERSION,
        }),
        install: (catalog, pluginId) => this.geodeApp.communityManager.installMobileSupported(catalog, pluginId),
        getInstalledVersion: (pluginId) => this.geodeApp.pluginManager.getManifest(pluginId)?.version,
        onInstalled: () => { void this.renderCommunityList(listEl); },
      });
    }

    // One-shot importer for users pointing Geode at a vault that already has an
    // Obsidian `.obsidian/` folder of community plugins/themes.
    const { control: importControl } = this.addRow(
      container,
      "Import from Obsidian",
      "Copy community plugins & themes from this vault's .obsidian/ folder into Geode."
    );
    const importBtn = document.createElement("button");
    importBtn.textContent = "Import from .obsidian/…";
    importBtn.disabled = !this.geodeApp.host.capabilities.nodePlugins;
    importBtn.title = importBtn.disabled ? "Community installation is available on desktop only" : "";
    importBtn.addEventListener("click", async () => {
      importBtn.disabled = true;
      try {
        await this.geodeApp.importFromObsidianVault();
        await this.renderCommunityList(listEl);
      } finally {
        importBtn.disabled = false;
      }
    });
    importControl.appendChild(importBtn);
    void installPolicy.then((st) => { if (!st.importObsidian && st.note) disableManaged(importBtn, st.note); });

    void this.renderCommunityList(listEl);
  }

  /** Render the list of tracked community items with per-item controls. */
  private async renderCommunityList(listEl: HTMLElement): Promise<void> {
    listEl.innerHTML = "";
    const cfg = await this.geodeApp.communityManager.load();
    const quarantined = this.geodeApp.pluginManager.listQuarantined();
    for (const [pluginId, diagnostic] of Object.entries(quarantined)) {
      const row = document.createElement("div");
      row.className = "community-item plugin-quarantine-item";
      row.dataset.pluginId = pluginId;
      const info = document.createElement("div");
      info.className = "community-item-info";
      const title = document.createElement("div");
      title.className = "community-item-title";
      title.textContent = `${this.geodeApp.pluginManager.getManifest(pluginId)?.name ?? pluginId} — quarantined`;
      const detail = document.createElement("div");
      detail.className = "community-item-sub";
      detail.textContent = `${diagnostic.boundary}: ${diagnostic.message}`;
      info.append(title, detail);
      const restore = document.createElement("button");
      restore.textContent = "Restore plugin";
      restore.addEventListener("click", async () => {
        restore.disabled = true;
        try {
          await this.geodeApp.pluginManager.restoreQuarantined(pluginId);
          this.geodeApp.notify(`Restored ${this.geodeApp.pluginManager.getManifest(pluginId)?.name ?? pluginId}`);
        } catch (error) {
          this.geodeApp.notify(`Could not restore ${pluginId}: ${(error as Error).message}`);
        }
        await this.renderCommunityList(listEl);
      });
      const disable = document.createElement("button");
      disable.textContent = "Disable plugin";
      disable.addEventListener("click", async () => {
        disable.disabled = true;
        await this.geodeApp.pluginManager.disableQuarantined(pluginId);
        await this.renderCommunityList(listEl);
      });
      row.append(info, restore, disable);
      listEl.appendChild(row);
    }
    if (this.geodeApp.pluginManager.isMobileRuntime()) {
      for (const manifest of this.geodeApp.pluginManager.listManifests()) {
        listEl.appendChild(this.renderMobilePluginRow(manifest, listEl));
      }
    }
    // community.json records *provenance*, not inventory. Plugins that reached
    // .geode/plugins/ another way — "Import from Obsidian"
    // (src/main/obsidian-import.ts) or the default-vault bootstrap — have no
    // entry there, so keying this list off it alone left them invisible, and
    // therefore impossible to disable. Render a row for every installed
    // manifest too, merging provenance in where it exists. Mobile is excluded:
    // renderMobilePluginRow above already covers every manifest there.
    const deps = this.communityListViewDeps(listEl);
    const untrackedManifests = deps.isMobileRuntime()
      ? []
      : selectUntrackedManifests(
          this.geodeApp.pluginManager.listManifests(),
          cfg.items,
          deps.quarantinedIds(),
        );

    if (!cfg.items.length && !untrackedManifests.length && !Object.keys(quarantined).length) {
      if (this.geodeApp.pluginManager.isMobileRuntime() && this.geodeApp.pluginManager.listManifests().length) return;
      const empty = document.createElement("div");
      empty.className = "community-empty";
      empty.textContent = "No community plugins or themes installed yet.";
      listEl.appendChild(empty);
      return;
    }
    for (const item of cfg.items) {
      listEl.appendChild(this.renderCommunityRow(item, listEl));
    }
    for (const manifest of untrackedManifests) {
      listEl.appendChild(renderInstalledPluginRow(manifest, deps));
    }
  }

  /**
   * Bind the community-list row builders to this app + this list element.
   * Kept as a narrow seam (see community-list-view.ts) so the enable control's
   * policy / quarantine / theme exclusions are unit-testable without an App.
   */
  private communityListViewDeps(listEl: HTMLElement): CommunityListViewDeps {
    const manager = this.geodeApp.pluginManager;
    return {
      isMobileRuntime: () => manager.isMobileRuntime(),
      isBlocked: (id) => manager.isBlocked(id),
      isEnabled: (id) => manager.isEnabled(id),
      getManifest: (id) => manager.getManifest(id),
      getLoadError: (id) => manager.getLoadError(id),
      quarantinedIds: () => new Set(Object.keys(manager.listQuarantined())),
      enable: (id) => manager.enable(id),
      disable: (id) => manager.disable(id),
      notify: (message) => this.geodeApp.notify(message),
      refresh: () => this.renderCommunityList(listEl),
    };
  }

  private renderMobilePluginRow(
    manifest: import("./plugin-manifest").PluginManifest,
    listEl: HTMLElement,
  ): HTMLElement {
    const manager = this.geodeApp.pluginManager;
    const admission = manager.getMobileAdmission(manifest.id)!;
    const row = document.createElement("div");
    row.className = "community-item mobile-plugin-item";
    row.dataset.pluginId = manifest.id;
    const info = document.createElement("div");
    info.className = "community-item-info";
    const title = document.createElement("div");
    title.className = "community-item-title";
    title.textContent = manifest.name;
    const badge = document.createElement("span");
    badge.className = `community-item-badge mobile-plugin-${admission.compatibility}`;
    badge.textContent = admission.label;
    title.appendChild(badge);
    const reason = document.createElement("div");
    reason.className = "community-item-sub";
    reason.textContent = admission.reason;
    info.append(title, reason);
    const controls = document.createElement("div");
    controls.className = "community-item-controls";
    if (admission.compatibility === "unknown" && !admission.allowed) {
      const optIn = document.createElement("button");
      optIn.textContent = "Allow on mobile";
      optIn.addEventListener("click", async () => {
        optIn.disabled = true;
        await manager.setMobileOptIn(manifest.id, true);
        await this.renderCommunityList(listEl);
      });
      controls.appendChild(optIn);
    } else if (admission.allowed) {
      const toggle = document.createElement("button");
      toggle.textContent = manager.isEnabled(manifest.id) ? "Disable" : "Enable";
      toggle.addEventListener("click", async () => {
        toggle.disabled = true;
        try {
          if (manager.isEnabled(manifest.id)) await manager.disable(manifest.id);
          else await manager.enable(manifest.id);
        } catch (error) {
          this.geodeApp.notify((error as Error).message);
        }
        await this.renderCommunityList(listEl);
      });
      controls.appendChild(toggle);
    }
    const loadError = manager.getLoadError(manifest.id);
    if (loadError) {
      const diagnostic = document.createElement("div");
      diagnostic.className = "community-plugin-diagnostic";
      diagnostic.setAttribute("role", "alert");
      diagnostic.textContent = loadError;
      info.appendChild(diagnostic);
    }
    row.append(info, controls);
    return row;
  }

  private renderCommunityRow(
    item: import("./community/store").CommunityItem,
    listEl: HTMLElement
  ): HTMLElement {
    const cm = this.geodeApp.communityManager;
    const refresh = () => this.renderCommunityList(listEl);
    const pinned = Boolean(item.pinnedVersion);
    // Only meaningful for type "plugin" (themes aren't gated by plugin
    // policy), but isBlocked() is a safe no-op id lookup either way.
    const blocked = this.geodeApp.pluginManager.isBlocked(item.id);

    const row = document.createElement("div");
    row.className = "community-item";
    row.dataset.repo = item.repo;
    // Only plugins carry a plugin id; a theme id is not one.
    if (item.type === "plugin") row.dataset.pluginId = item.id;

    const info = document.createElement("div");
    info.className = "community-item-info";
    info.innerHTML =
      `<div class="community-item-title">${item.id}` +
      `<span class="community-item-badge">${item.type}</span>` +
      (pinned ? `<span class="community-item-badge is-pinned">pinned</span>` : "") +
      (blocked
        ? `<span class="community-item-badge is-blocked" title="Disabled by administrator policy">blocked by admin</span>`
        : "") +
      `</div>` +
      `<div class="community-item-sub">${item.repo} · v${item.installedVersion}</div>`;
    row.appendChild(info);

    const controls = document.createElement("div");
    controls.className = "community-item-controls";

    const listDeps = this.communityListViewDeps(listEl);
    // Returns null for themes (applied from the theme picker, never enabled)
    // and for plugins another row already owns — see community-list-view.ts.
    const enableToggle = createTrackedItemEnableControl(item, listDeps);
    if (enableToggle) controls.appendChild(enableToggle);
    if (item.type === "plugin") appendLoadErrorDiagnostic(info, item.id, listDeps);

    const autoLabel = document.createElement("label");
    autoLabel.className = "community-item-toggle";
    const auto = document.createElement("input");
    auto.type = "checkbox";
    auto.checked = item.autoUpdate;
    auto.disabled = pinned;
    auto.addEventListener("change", async () => {
      await cm.setAutoUpdate(item.repo, auto.checked);
      await refresh();
    });
    autoLabel.appendChild(auto);
    autoLabel.appendChild(document.createTextNode(" auto-update"));
    controls.appendChild(autoLabel);

    const pinLabel = document.createElement("label");
    pinLabel.className = "community-item-toggle";
    const pin = document.createElement("input");
    pin.type = "checkbox";
    pin.checked = pinned;
    pin.addEventListener("change", async () => {
      await cm.setPinned(item.repo, pin.checked);
      await refresh();
    });
    pinLabel.appendChild(pin);
    pinLabel.appendChild(document.createTextNode(" pin"));
    controls.appendChild(pinLabel);

    const updateBtn = document.createElement("button");
    updateBtn.textContent = "Update now";
    updateBtn.disabled = pinned;
    updateBtn.addEventListener("click", async () => {
      updateBtn.disabled = true;
      const sum = await cm.checkForUpdates({ repos: [item.repo] });
      if (sum.updated.length) this.geodeApp.notify(`Updated ${sum.updated.join(", ")}`);
      else if (sum.failed.length) this.geodeApp.notify(`Update failed: ${sum.failed[0].error}`);
      else this.geodeApp.notify(`${item.id} is up to date`);
      await refresh();
    });
    controls.appendChild(updateBtn);

    const stopBtn = document.createElement("button");
    stopBtn.textContent = "Stop updating";
    stopBtn.title = "Keep the files but stop tracking updates";
    stopBtn.addEventListener("click", async () => {
      await cm.stopUpdating(item.repo);
      this.geodeApp.notify(`Stopped tracking ${item.id}`);
      await refresh();
    });
    controls.appendChild(stopBtn);

    const uninstallBtn = document.createElement("button");
    uninstallBtn.textContent = "Uninstall";
    uninstallBtn.addEventListener("click", async () => {
      await cm.uninstall(item.repo);
      this.geodeApp.notify(`Uninstalled ${item.id}`);
      await refresh();
    });
    controls.appendChild(uninstallBtn);

    row.appendChild(controls);
    return row;
  }

  private addToggle(container: HTMLElement, label: string, value: boolean, onChange: (v: boolean) => void) {
    const { control } = this.addRow(container, label);
    const input = document.createElement("input");
    input.type = "checkbox";
    input.setAttribute("aria-label", label);
    input.checked = value;
    input.addEventListener("change", () => onChange(input.checked));
    control.appendChild(input);
  }

  private addDropdown(
    container: HTMLElement,
    label: string,
    options: () => Promise<string[]>,
    selected: string,
    onChange: (value: string) => void
  ) {
    const { control } = this.addRow(container, label);
    const select = document.createElement("select");
    select.className = "dropdown";
    select.setAttribute("aria-label", label);
    const def = document.createElement("option");
    def.value = "";
    def.textContent = "Default";
    select.appendChild(def);
    select.value = selected;
    select.addEventListener("change", () => onChange(select.value));
    control.appendChild(select);
    // Populate installed themes asynchronously.
    options().then((names) => {
      for (const name of names) {
        const opt = document.createElement("option");
        opt.value = name;
        opt.textContent = name;
        select.appendChild(opt);
      }
      select.value = selected; // re-apply once options exist
    });
  }

  private addRow(container: HTMLElement, label: string, description?: string): { control: HTMLElement; info: HTMLElement; description: HTMLElement | null } {
    const row = document.createElement("div");
    row.className = "setting-item";
    const info = document.createElement("div");
    info.className = "setting-item-info";
    const name = document.createElement("div");
    name.className = "setting-item-name";
    name.textContent = label;
    info.appendChild(name);
    let desc: HTMLElement | null = null;
    if (description) {
      desc = document.createElement("div");
      desc.className = "setting-item-description";
      desc.textContent = description;
      info.appendChild(desc);
    }
    const control = document.createElement("div");
    control.className = "setting-item-control";
    row.appendChild(info);
    row.appendChild(control);
    container.appendChild(row);
    return { control, info, description: desc };
  }

  private addTextInput(container: HTMLElement, label: string, value: string, onChange: (v: string) => void): HTMLInputElement {
    const { control } = this.addRow(container, label);
    const input = document.createElement("input");
    input.type = "text";
    input.setAttribute("aria-label", label);
    input.className = "web-view-address";
    input.value = value;
    input.spellcheck = false;
    input.addEventListener("change", () => onChange(input.value.trim()));
    control.appendChild(input);
    return input;
  }

  /**
   * A validated, clamped integer input: out-of-range or non-numeric entry is
   * snapped back to the nearest valid value (visibly, in the field) before
   * `onChange` fires, so the caller never has to re-validate.
   */
  private addNumberInput(
    container: HTMLElement,
    label: string,
    description: string,
    value: number,
    min: number,
    max: number,
    onChange: (v: number) => void
  ) {
    const { control } = this.addRow(container, label, description);
    const input = document.createElement("input");
    input.type = "number";
    input.setAttribute("aria-label", label);
    input.className = "setting-number-input";
    input.min = String(min);
    input.max = String(max);
    input.step = "1";
    input.value = String(value);
    input.addEventListener("change", () => {
      const parsed = Number(input.value);
      const clamped = Number.isFinite(parsed) ? Math.min(max, Math.max(min, Math.round(parsed))) : value;
      input.value = String(clamped);
      onChange(clamped);
    });
    control.appendChild(input);
  }

  private renderAdvancedTab(container: HTMLElement): void {
    const s = this.geodeApp.settings;
    container.innerHTML = `<h2>Advanced</h2>`;
    // Stored/threaded in bytes (see AppSettings.metadataScanCapBytes and
    // resolveMetadataScanCapBytes); shown here in KB (1 KB = 1000 bytes) as a
    // friendlier unit for a "how big is too big" judgment call.
    const bytesPerKb = 1000;
    this.addNumberInput(
      container,
      "Metadata scan size limit (KB)",
      "Notes larger than this, after frontmatter, skip in-app heading, tag, link, and list-item " +
        "indexing to protect against high memory use in vaults with very large notes (e.g. long " +
        "pasted transcripts or logs). Frontmatter and frontmatter-derived tags are never affected. " +
        "Applies to notes (re)indexed after this change — already-open vaults pick it up fully the " +
        "next time this vault is opened.",
      Math.round(s.metadataScanCapBytes / bytesPerKb),
      Math.ceil(MIN_METADATA_SCAN_CAP_BYTES / bytesPerKb),
      Math.floor(MAX_METADATA_SCAN_CAP_BYTES / bytesPerKb),
      (kb) => {
        s.metadataScanCapBytes = resolveMetadataScanCapBytes(kb * bytesPerKb);
        this.geodeApp.metadataCache.setScanCapBytes(s.metadataScanCapBytes);
        this.geodeApp.saveSettings();
      }
    );
  }

  /**
   * The Sync tab's live activity surface. Builds its elements once and mutates
   * them in place on every tick: re-rendering the tab at 4 updates/sec would
   * throw away scroll position, button focus and any half-finished interaction,
   * and at 17,251 operations it would be unusable.
   */
  private renderSyncProgress(container: HTMLElement, generation: number, onBusyChange?: (busy: boolean) => void, onStatus?: (status: SyncStatus) => void): { begin: () => void } {
    const activity = document.createElement("div");
    activity.className = "sync-progress";
    activity.setAttribute("role", "status");
    activity.hidden = true;
    // The only part of this subtree exposed to assistive technology. Everything
    // below is aria-hidden, so a screen reader hears a coarse phase/decile line
    // when it changes rather than four counter updates a second.
    const announce = document.createElement("div");
    announce.className = "sync-progress-announcement";
    const visual = document.createElement("div");
    visual.className = "sync-progress-visual";
    visual.setAttribute("aria-hidden", "true");
    const phase = document.createElement("div"); phase.className = "sync-progress-phase";
    const counts = document.createElement("div"); counts.className = "sync-progress-counts";
    const bar = document.createElement("progress"); bar.className = "sync-progress-bar"; bar.max = 100;
    const path = document.createElement("div"); path.className = "sync-progress-path";
    const elapsed = document.createElement("div"); elapsed.className = "sync-progress-elapsed";
    const stall = document.createElement("div"); stall.className = "sync-progress-stall"; stall.hidden = true;
    visual.append(phase, counts, bar, path, elapsed, stall);
    activity.append(announce, visual);
    container.appendChild(activity);

    let ticker: number | undefined;
    let announced = "";
    let stop: (() => void) | null = null;
    const stopTicker = () => { if (ticker !== undefined) window.clearInterval(ticker); ticker = undefined; };
    const teardown = () => { stop?.(); stop = null; stopTicker(); };
    const live = () => generation === this.syncTabGeneration && container.isConnected;

    const paint = (progress: SyncStatusProgress | undefined) => {
      onBusyChange?.(Boolean(progress));
      if (!progress) {
        activity.hidden = true; stall.hidden = true; activity.classList.remove("is-stalled");
        announced = ""; announce.textContent = ""; container.removeAttribute("aria-busy");
        stopTicker();
        return;
      }
      const view = describeSyncProgress(progress, Date.now());
      activity.hidden = false;
      container.setAttribute("aria-busy", "true");
      activity.classList.toggle("is-stalled", view.stalled);
      phase.textContent = view.phaseLabel;
      counts.textContent = view.counts;
      // No percentage yet means an indeterminate bar, not a misleading 0%.
      if (view.percent === null) bar.removeAttribute("value"); else bar.value = view.percent;
      path.textContent = view.path;
      path.hidden = !view.path;
      elapsed.textContent = `Elapsed ${view.elapsed}`;
      stall.textContent = view.stallMessage;
      stall.hidden = !view.stalled;
      if (view.announcement !== announced) { announced = view.announcement; announce.textContent = view.announcement; }
      // A stalled sync emits no events at all, so the duration on screen has to
      // advance on our own clock or it would freeze at the moment work stopped —
      // the exact illusion this feature exists to break.
      if (ticker === undefined) ticker = window.setInterval(() => {
        if (!live()) { teardown(); return; }
        paint(this.geodeApp.sync.getStatus().progress);
      }, 1000);
    };

    stop = this.geodeApp.sync.on("status", status => {
      if (!live()) { teardown(); return; }
      onStatus?.(status);
      paint(status.progress);
    });
    this.stopSyncProgress = teardown;
    paint(this.geodeApp.sync.getStatus().progress);
    return {
      begin: () => {
        if (this.geodeApp.sync.getStatus().progress) return;
        activity.hidden = false;
        container.setAttribute("aria-busy", "true");
        activity.classList.remove("is-stalled");
        phase.textContent = "Starting…";
        counts.textContent = "";
        bar.removeAttribute("value");
        path.hidden = true;
        elapsed.textContent = "";
        stall.hidden = true;
        announced = "Sync started.";
        announce.textContent = announced;
      },
    };
  }

  /**
   * Renders blocked/excluded sync issues grouped by reason (e.g. "invalid-resource-name (23)")
   * instead of one row per file with the same reason repeated as description text — the flat
   * form is unreadable once a rename policy or naming rule rejects dozens of files at once.
   * Each group shows the first SYNC_ISSUE_GROUP_VISIBLE_LIMIT paths and collapses the rest
   * behind a "Show N more" toggle rather than rendering everything up front.
   */
  private renderSyncIssueGroups(container: HTMLElement, label: string, items: HistoryPathIssue[]): void {
    if (!items.length) return;
    const byReason = new Map<string, string[]>();
    for (const item of items) { const paths = byReason.get(item.reason) ?? []; paths.push(item.path); byReason.set(item.reason, paths); }
    for (const [reason, paths] of byReason) {
      const heading = document.createElement("h3"); heading.className = "setting-item-group-heading"; heading.textContent = `${label}: ${reason} (${paths.length})`;
      const group = document.createElement("div"); group.className = "setting-item-group";
      container.append(heading, group);
      const visible = paths.slice(0, SYNC_ISSUE_GROUP_VISIBLE_LIMIT), hidden = paths.slice(SYNC_ISSUE_GROUP_VISIBLE_LIMIT);
      for (const path of visible) this.addRow(group, path);
      if (hidden.length) {
        const toggleRow = document.createElement("div"); toggleRow.className = "setting-item-control";
        const toggle = document.createElement("button"); toggle.type = "button"; toggle.textContent = `Show ${hidden.length} more`;
        toggle.addEventListener("click", () => { toggleRow.remove(); for (const path of hidden) this.addRow(group, path); });
        toggleRow.appendChild(toggle); group.appendChild(toggleRow);
      }
    }
  }

  /** Location (folder, ssh host or HTTPS URL + token) and create-if-missing for the built-in hub provider (docs/design/app-hub-sync-provider.md). */
  private renderHubConfigRows(container: HTMLElement, trackBusy: (el: HTMLButtonElement | HTMLInputElement) => void): void {
    const provider = this.geodeApp.hubSyncProvider; if (!provider) return;
    const row = this.addRow(container, "Hub location", "Step 1 of 2. The hub is where the shared copy of your vault lives: a folder, an SSH host, or an HTTPS hub started with `geode-wiki sync serve --http`. Everything you type here saves automatically.");
    row.control.parentElement?.classList.add("sync-stacked-setting");
    const field = (label: string, input: HTMLElement, help?: string) => {
      const wrap = document.createElement("label"); wrap.className = "sync-field";
      const text = document.createElement("span"); text.className = "sync-field-label"; text.textContent = label;
      wrap.append(text, input);
      if (help) { const note = document.createElement("span"); note.className = "sync-field-help"; note.textContent = help; wrap.append(note); }
      return wrap;
    };
    const kind = document.createElement("select"); kind.setAttribute("aria-label", "Hub type");
    const kindLabels = { fs: "Folder", ssh: "SSH host", http: "HTTPS hub" } as const;
    for (const supported of provider.supportedKinds) kind.append(new Option(kindLabels[supported], supported));
    const host = document.createElement("input"); host.type = "text"; host.setAttribute("aria-label", "Hub ssh host"); host.placeholder = "ssh host or ~/.ssh/config alias";
    const path = document.createElement("input"); path.type = "text"; path.setAttribute("aria-label", "Hub store path"); path.placeholder = "/path/to/hub";
    const url = document.createElement("input"); url.type = "url"; url.setAttribute("aria-label", "Hub URL"); url.placeholder = "https://my-box.tailnet-name.ts.net"; url.autocomplete = "off"; url.spellcheck = false;
    const token = document.createElement("input"); token.type = "password"; token.setAttribute("aria-label", "Hub token"); token.placeholder = "Hub token"; token.autocomplete = "off"; token.spellcheck = false;
    const hostField = field("SSH host", host, "Runs non-interactively using your ~/.ssh/config, so a host alias works."), typeField = field("Where is the hub?", kind), pathField = field("Folder path", path, "A local, network or cloud-synced folder. The same store `geode-wiki sync` uses."), urlField = field("Hub URL", url), tokenField = field("Token", token, "Kept in secure storage on this device only, never in the vault.");
    const pathLabel = pathField.querySelector<HTMLElement>(".sync-field-label")!;
    const secureNote = document.createElement("div"); secureNote.className = "sync-field-help"; secureNote.setAttribute("data-hub-secure-storage", "");
    if (!provider.canStoreToken) { token.disabled = true; secureNote.textContent = "Secure storage is unavailable on this device, so an HTTPS hub cannot be used here. The token is never kept in the vault or in app settings."; }
    const createLabel = document.createElement("label"); const create = document.createElement("input"); create.type = "checkbox"; create.setAttribute("aria-label", "Create the hub if it is missing");
    createLabel.append(create, " Create the hub if it is missing");
    const save = document.createElement("button"); save.type = "button"; save.textContent = "Save hub settings";
    const test = document.createElement("button"); test.type = "button"; test.textContent = "Test connection";
    const buttons = document.createElement("div"); buttons.className = "sync-setup-buttons"; buttons.append(test, save);
    const result = document.createElement("div"); result.className = "sync-setup-result"; result.setAttribute("data-hub-result", ""); result.setAttribute("aria-live", "polite");
    const syncVisibility = () => { const ssh = kind.value === "ssh", http = kind.value === "http"; hostField.hidden = !ssh; pathField.hidden = http; urlField.hidden = tokenField.hidden = secureNote.hidden = !http; pathLabel.textContent = ssh ? "Path on the host" : "Folder path"; };
    kind.addEventListener("change", syncVisibility); syncVisibility();
    trackBusy(host); trackBusy(path); trackBusy(url); trackBusy(create); trackBusy(save); trackBusy(test);
    if (provider.canStoreToken) trackBusy(token);
    const read = () => kind.value === "http"
      ? { schema: 1 as const, target: { kind: "http" as const, url: url.value }, create: create.checked }
      : kind.value === "ssh"
      ? { schema: 1 as const, target: { kind: "ssh" as const, host: host.value, path: path.value }, create: create.checked }
      : { schema: 1 as const, target: { kind: "fs" as const, path: path.value }, create: create.checked };
    // Every edit is saved (debounced); actions that depend on the settings first call settle(), so a ticked box or a
    // typed path is never ignored because the Save button was not pressed.
    let debounce: ReturnType<typeof setTimeout> | undefined, chain: Promise<void> = Promise.resolve(), saveError: Error | null = null, dirty = false, tokenDirty = false;
    const saveNow = () => {
      dirty = false; const snapshot = read();
      const pendingToken = tokenDirty ? token.value : ""; tokenDirty = false;
      chain = chain.then(async () => {
        await provider.setConfig(snapshot);
        if (snapshot.target.kind === "http" && pendingToken) {
          await provider.setToken(snapshot.target.url, pendingToken);
          if (document.activeElement !== token) { token.value = ""; token.placeholder = "Token saved on this device"; }
        }
      }).then(() => { saveError = null; result.textContent = "Hub settings saved."; }, error => { saveError = error instanceof Error ? error : new Error(String(error)); result.textContent = saveError.message; });
    };
    const queue = () => { dirty = true; clearTimeout(debounce); debounce = setTimeout(saveNow, 300); };
    this.hubConfigSettle = async () => {
      clearTimeout(debounce); if (dirty) saveNow();
      await chain; if (saveError) throw saveError;
    };
    for (const el of [host, path, url]) el.addEventListener("input", queue);
    for (const el of [kind, create]) el.addEventListener("change", queue);
    // The token is saved when the field is left (not per keystroke) and never shown again once saved.
    token.addEventListener("input", () => { tokenDirty = true; });
    token.addEventListener("change", () => { tokenDirty = true; queue(); });
    void provider.getConfig().then(config => {
      if (!config || !row.control.isConnected || dirty) return;
      kind.value = config.target.kind; if (config.target.kind === "ssh") host.value = config.target.host;
      if (config.target.kind === "http") { url.value = config.target.url; void provider.hasToken(config.target.url).then(saved => { if (saved && !tokenDirty) token.placeholder = "Token saved on this device"; }); } else path.value = config.target.path;
      create.checked = config.create; syncVisibility();
      result.textContent = `Hub: ${describeHubTarget(config.target)}`;
    }).catch(error => { result.textContent = error instanceof Error ? error.message : String(error); });
    save.addEventListener("click", () => { void this.hubConfigSettle!().then(() => { result.textContent = "Hub settings saved."; }).catch(() => {}); });
    test.addEventListener("click", () => {
      result.textContent = "Connecting...";
      void this.hubConfigSettle!().then(() => provider.probe(new AbortController().signal)).then(({ vaults, detail }) => {
        result.textContent = (vaults.length ? `Connected. Hub vault: ${vaults.map(vault => `"${vault.name}"`).join(", ")}. To use it on this device, choose "Join" under Shared vault setup.` : "Connected. The hub holds no vault yet.") + " " + detail;
      }).catch(error => { result.textContent = error instanceof Error ? error.message : String(error); });
    });
    createLabel.className = "sync-field-check"; row.control.append(typeField, hostField, pathField, urlField, tokenField, secureNote, createLabel, buttons, result);
    // Managed hub allowlist (docs/adr/0053): folder and ssh hubs cannot be matched against an allowlist, so they are shown
    // disabled with a note rather than hidden. Typed URLs are checked when the hub is used (Test connection, Join, Create).
    void this.geodeApp.getSyncPolicy().then(policy => {
      const view = describeSyncPolicy(policy);
      if (view.disabled || !view.hubAllowlist || !row.control.isConnected) return;
      for (const option of Array.from(kind.options)) if (option.value !== "http") { option.disabled = true; option.textContent = `${option.textContent} (managed by your administrator)`; }
      const note = document.createElement("div"); note.className = "sync-field-help"; note.setAttribute("data-sync-policy-hubs", "");
      note.textContent = `Managed by your administrator: only these HTTPS hubs may be used: ${view.hubAllowlist.join(", ") || "none"}.`;
      typeField.append(note);
    });
  }

  /**
   * ADR 0050 mobile pairing. Desktop (an HTTPS hub is the active provider): "Pair mobile device" shows a code. Phone: "Set up from
   * desktop" scans or pastes one. Both live in the Connection section and are torn down with the tab.
   */
  private renderPairingRows(container: HTMLElement, isHub: boolean, activeProviderId: string | undefined, redraw: (summary?: string) => void): void {
    const provider = this.geodeApp.hubSyncProvider; if (!provider) return;
    const host = this.geodeApp.host, disposers: Array<() => void> = [];
    const appSecrets = host.secrets.app;
    const secrets = { available: Boolean(appSecrets) && (host.secrets.appAvailable ?? host.secrets.available), get: (key: string) => appSecrets ? appSecrets.get(key) : Promise.resolve(null), remove: (key: string) => appSecrets ? appSecrets.remove(key) : Promise.resolve() };
    const pairing = window.geode.pairing;
    if (pairing && isHub) {
      const sync = this.geodeApp.sync;
      disposers.push(renderPairingCard(container, { api: pairing, build: () => buildPairingBundle({
        hub: provider, secrets, config: host.config,
        vault: () => { const id = sync.getBoundVaultId(), name = sync.getBoundVaultName(); return id && name ? { id, name } : null; },
      }) }));
    }
    if (document.body.classList.contains("is-mobile")) {
      disposers.push(renderPhonePairingPanel(container, {
        scanner: createCameraScanner(),
        flow: {
          ports: { hub: provider, secrets, config: host.config, ...(host.syncSafety ? { syncSafety: host.syncSafety } : {}), reloadSettings: () => this.geodeApp.reloadPortableSettingsForPairing() },
          redeemOptions: { fetch: createPairingFetch() },
          precheck: () => activeProviderId && activeProviderId !== HUB_PROVIDER_ID ? "Another sync provider is connected on this device. Disconnect it before setting up from a code." : null,
        },
        onApplied: async ({ report, bundle }) => {
          // Selecting the provider only chooses it. Joining the vault and the first sync still need the user's explicit preview/approval (ADR 0015).
          if (!this.geodeApp.sync.getActiveProvider()) await this.geodeApp.sync.activate(HUB_PROVIDER_ID).catch(error => this.geodeApp.notify(error instanceof Error ? error.message : String(error)));
          redraw(`${describeApplied(report)}${bundle.vault ? ` Next, join the shared vault "${bundle.vault.name}" below and review the first sync plan.` : ""}`);
        },
      }));
    }
    this.stopPairingUi = () => { for (const dispose of disposers.splice(0)) dispose(); };
  }

  /** Explicit first-sync confirmation with the plan counts, and the safety-rail refusal with its one-shot override. */
  private renderHubPlanRows(container: HTMLElement, perform: (action: () => Promise<unknown>, kind?: "preview" | "run") => void, trackBusy: (el: HTMLButtonElement | HTMLInputElement) => void): void {
    const sync = this.geodeApp.sync, details = sync.getHistoryDetails();
    if (details?.requiresApproval && sync.getStatus().state !== "paused") {
      const plan = this.addRow(container, "First sync plan", `${details.uploads} upload(s) to the hub, ${details.downloads} download(s) from it, ${details.deletions} deletion(s), ${details.conflicts.length} conflict(s). Nothing changes until you confirm.`);
      plan.control.parentElement?.setAttribute("data-hub-plan", ""); plan.control.parentElement?.classList.add("sync-wrapped-setting");
      const confirm = document.createElement("button"); confirm.type = "button"; confirm.textContent = "Confirm first sync";
      confirm.addEventListener("click", () => perform(() => sync.run({ approvePreview: true }), "run")); plan.control.appendChild(confirm); trackBusy(confirm);
      // In a short window the plan row can sit below the fold; the one primary action must be reachable.
      requestAnimationFrame(() => plan.control.parentElement?.scrollIntoView?.({ block: "nearest" }));
    }
    const refusal = sync.getRailRefusal();
    if (!refusal) return;
    const row = this.addRow(container, "Safety rail", refusal.message);
    row.control.parentElement?.setAttribute("data-sync-rail", refusal.status); row.control.parentElement?.classList.add("sync-wrapped-setting");
    const lift = document.createElement("button"); lift.type = "button";
    if (refusal.status === "delete-limit-exceeded") {
      const count = Number(refusal.detail.deletions);
      lift.textContent = `Allow ${count} deletions once`;
      lift.addEventListener("click", () => { sync.allowRailOverrideOnce({ deleteLimit: count }); perform(() => details?.requiresApproval ? sync.run({ approvePreview: true }) : sync.run(), "run"); });
    } else {
      lift.textContent = "Sync despite the short scan (once)";
      // An approved device runs on the overridden scan; one still awaiting its first confirmation only previews (the confirm row follows).
      lift.addEventListener("click", () => { sync.allowRailOverrideOnce({ shrunkScan: true }); if (details?.requiresApproval || sync.getStatus().state === "preview") perform(() => sync.preview()); else perform(() => sync.run(), "run"); });
    }
    row.control.appendChild(lift); trackBusy(lift);
  }

  /**
   * Shared vault setup as two clearly separate choices instead of one row of unrelated controls:
   * start a new vault (first device) or join one that exists (every other device). Once a vault is
   * bound the choices fold away, because switching vaults is rare and the controls are just noise.
   */
  private renderSharedVaultSetup(container: HTMLElement, ctx: { perform: (action: () => Promise<unknown>, kind?: "preview" | "run") => void; trackBusy: (el: HTMLButtonElement | HTMLInputElement) => void; applyBusyState: () => void; boundVaultName?: string; isHub: boolean }): void {
    const sync = this.geodeApp.sync;
    const bound = Boolean(ctx.boundVaultName);
    const lead = bound
      ? `This device syncs with "${ctx.boundVaultName}". You rarely need to change this.`
      : `${ctx.isHub ? "Step 2 of 2. " : ""}Choose how this device gets its vault: start a new shared vault on your first device, or join one that already exists.`;
    const row = this.addRow(container, "Shared vault setup", lead);
    row.control.parentElement?.classList.add("sync-stacked-setting");
    const options = document.createElement("div"); options.className = "sync-option-grid";
    const option = (title: string, help: string) => {
      const card = document.createElement("div"); card.className = "sync-option"; card.setAttribute("role", "group"); card.setAttribute("aria-label", title);
      const heading = document.createElement("div"); heading.className = "sync-option-title"; heading.textContent = title;
      const note = document.createElement("div"); note.className = "sync-option-help"; note.textContent = help;
      card.append(heading, note); options.appendChild(card); return card;
    };
    // Choice 1: create. The name field belongs to this action only.
    const create = option("Start a new shared vault", "Use this on your first device. This vault becomes the shared copy that your other devices join.");
    const nameLabel = document.createElement("label"); nameLabel.className = "sync-field";
    const nameText = document.createElement("span"); nameText.className = "sync-field-label"; nameText.textContent = "Name for the shared vault";
    const name = document.createElement("input"); name.type = "text"; name.setAttribute("aria-label", "Shared vault name"); name.placeholder = "e.g. Personal notes";
    nameLabel.append(nameText, name);
    const createButton = document.createElement("button"); createButton.type = "button"; createButton.textContent = "Create shared vault"; createButton.classList.add("mod-cta");
    createButton.addEventListener("click", () => ctx.perform(async () => { await this.hubConfigSettle?.(); return sync.createVault(name.value); }));
    create.append(nameLabel, createButton);
    // Choice 2: join. Discovery is an explicit step, and each result carries its own Join button.
    const join = option("Join an existing shared vault", "Use this on your other devices to download a vault that is already on the hub.");
    const discover = document.createElement("button"); discover.type = "button"; discover.textContent = "Find shared vaults";
    const choices = document.createElement("div"); choices.className = "sync-vault-choices"; choices.setAttribute("aria-live", "polite");
    join.append(discover, choices);
    ctx.trackBusy(name); ctx.trackBusy(createButton); ctx.trackBusy(discover);
    discover.addEventListener("click", () => {
      discover.disabled = true;
      void (this.hubConfigSettle?.() ?? Promise.resolve()).then(() => sync.discoverVaults()).then(vaults => {
        choices.replaceChildren();
        if (!vaults.length) { choices.textContent = "No shared vaults found on this hub yet. Start one from your first device."; return; }
        for (const vault of vaults) {
          const line = document.createElement("div"); line.className = "sync-vault-choice";
          const label = document.createElement("span"); label.textContent = vault.name;
          const button = document.createElement("button"); button.type = "button"; button.textContent = `Join ${vault.name}`; button.title = vault.vaultId;
          button.addEventListener("click", () => ctx.perform(() => sync.joinVault(vault)));
          line.append(label, button); choices.appendChild(line); ctx.trackBusy(button);
        }
      // A hard `false` here would re-enable discovery even while a background sync
      // started mid-discovery — restore the shared busy state instead of a literal value.
      }).catch(error => { choices.textContent = error instanceof Error ? error.message : "Discovery unavailable"; }).finally(() => ctx.applyBusyState());
    });
    const fine = document.createElement("div"); fine.className = "sync-field-help"; fine.textContent = "Experimental immutable history. Files over 100 MiB are blocked; secrets and plugin data are excluded.";
    if (!bound) { row.control.append(options, fine); return; }
    const toggle = document.createElement("button"); toggle.type = "button"; toggle.setAttribute("data-keep-enabled", ""); toggle.textContent = "Change shared vault";
    const wrap = document.createElement("div"); wrap.className = "sync-option-wrap"; wrap.append(options, fine);
    const paint = (open: boolean) => { toggle.setAttribute("aria-expanded", String(open)); wrap.hidden = !open; };
    paint(this.syncSectionOpen.get("vault-change") ?? false);
    toggle.addEventListener("click", () => { const next = toggle.getAttribute("aria-expanded") !== "true"; this.syncSectionOpen.set("vault-change", next); paint(next); });
    row.control.append(toggle, wrap);
  }

  private syncSectionOpen = new Map<string, boolean>();
  /** A collapsible Sync-tab section. The user's own toggle wins over the auto-open default and survives re-renders. */
  private createSyncSection(parent: HTMLElement, id: string, title: string, autoOpen: boolean) {
    const section = document.createElement("div"); section.className = "sync-section"; section.dataset.syncSection = id;
    const toggle = document.createElement("button"); toggle.type = "button"; toggle.className = "sync-section-toggle"; toggle.setAttribute("data-keep-enabled", "");
    const chevron = document.createElement("span"); chevron.className = "sync-section-chevron"; chevron.setAttribute("aria-hidden", "true"); chevron.textContent = "▸";
    const name = document.createElement("span"); name.className = "sync-section-title"; name.textContent = title;
    const badge = document.createElement("span"); badge.className = "sync-section-badge"; badge.hidden = true;
    const summary = document.createElement("span"); summary.className = "sync-section-summary";
    toggle.append(chevron, name, badge, summary);
    const body = document.createElement("div"); body.className = "sync-section-body"; body.id = `sync-section-${id}`;
    toggle.setAttribute("aria-controls", body.id);
    const paint = (open: boolean) => { toggle.setAttribute("aria-expanded", String(open)); body.hidden = !open; section.classList.toggle("is-open", open); };
    paint(this.syncSectionOpen.get(id) ?? autoOpen);
    toggle.addEventListener("click", () => { const next = toggle.getAttribute("aria-expanded") !== "true"; this.syncSectionOpen.set(id, next); paint(next); });
    section.append(toggle, body); parent.appendChild(section);
    return {
      section, body, summary,
      setOpen: (open: boolean) => { this.syncSectionOpen.set(id, open); paint(open); },
      openIfUnset: () => { if (!this.syncSectionOpen.has(id)) paint(true); },
      setBadge: (value: string | number | null, tone: "ok" | "warn" | "bad") => { badge.hidden = value === null || value === ""; badge.textContent = value === null ? "" : String(value); badge.dataset.tone = tone; },
    };
  }

  /**
   * Shows what managed policy leaves of Sync (docs/adr/0053): a "managed by your administrator" note, providers the policy
   * excludes disabled in the picker, and (when sync is off) the whole pane inert. Controls stay visible rather than
   * vanishing. Advisory UI; the main process is what refuses.
   */
  private async applySyncPolicyToTab(container: HTMLElement, select: HTMLSelectElement, generation: number): Promise<void> {
    const policy = await this.geodeApp.getSyncPolicy();
    if (generation !== this.syncTabGeneration || !container.isConnected) return;
    const view = describeSyncPolicy(policy);
    const notes: string[] = [];
    if (view.disabled) notes.push("Sync is turned off. Your sync settings and history are kept, and sync resumes if it is turned back on.");
    else {
      if (view.providers) {
        for (const option of Array.from(select.options)) if (option.value && syncProviderBlockReason(policy, option.value)) { option.disabled = true; option.textContent = `${option.textContent} (managed by your administrator)`; }
        notes.push(`Sync providers are limited to: ${view.providers.join(", ") || "none"}.`);
      }
      if (view.hubAllowlist) notes.push(`Sync hubs are limited to: ${view.hubAllowlist.join(", ") || "none"}.`);
    }
    if (!notes.length) return;
    const note = document.createElement("div");
    note.className = "sync-policy-note setting-item-description";
    note.setAttribute("data-sync-policy-note", ""); note.setAttribute("role", "note");
    note.textContent = `Managed by your administrator. ${notes.join(" ")}`;
    container.querySelector("h2")?.after(note);
    if (view.disabled) {
      select.disabled = true;
      for (const child of Array.from(container.children)) if (child !== note && child.tagName !== "H2") (child as HTMLElement).inert = true;
    }
  }

  private renderSyncTab(container: HTMLElement, summary = ""): void {
    const generation = ++this.syncTabGeneration;
    // innerHTML detaches the previous render's nodes but leaves `container`
    // connected, so isConnected cannot detect a re-render. The previous
    // subscription is retired explicitly here instead.
    this.stopSyncProgress?.();
    this.stopSyncProgress = null;
    this.stopPairingUi?.();
    this.stopPairingUi = null;
    container.innerHTML = `<h2>Sync</h2>`;
    const sync = this.geodeApp.sync;
    const providers = sync.listProviders();
    const active = sync.getActiveProvider();
    const status = sync.getStatus();
    const isHub = active?.id === HUB_PROVIDER_ID;
    this.hubConfigSettle = undefined;
    const initialDetails = sync.getHistoryDetails();
    const boundVaultName = sync.isAppendOnly() ? sync.getBoundVaultName() : undefined;
    const cardInput = (s: SyncStatus): SyncCardInput => {
      const details = sync.getHistoryDetails();
      return { state: s.state, conflicts: s.conflicts || details?.conflicts.length || 0, message: s.message, connected: Boolean(sync.getActiveProvider()), isHub, bound: !sync.isAppendOnly() || Boolean(sync.getBoundVaultName()), requiresApproval: Boolean(details?.requiresApproval), blocked: details?.blocked.length ?? 0, lastSyncedAt: sync.getLastSyncedAt(), now: Date.now() };
    };
    const cardView = describeSyncCard(cardInput(status));

    // Status card: the one thing the tab leads with. Headline, last sync, pending counts, live progress and the single next action.
    const card = document.createElement("div"); card.className = "sync-status-card";
    const head = document.createElement("div"); head.className = "sync-status-head";
    const dot = document.createElement("div"); dot.className = "sync-status-dot"; dot.setAttribute("aria-hidden", "true");
    const textWrap = document.createElement("div"); textWrap.className = "sync-status-text";
    // Not a heading on purpose: the tab's own "Sync" heading must stay the only one matching that name.
    const headline = document.createElement("div"); headline.className = "sync-status-headline";
    const sub = document.createElement("div"); sub.className = "sync-status-sub";
    textWrap.append(headline, sub);
    const actions = document.createElement("div"); actions.className = "sync-card-actions";
    head.append(dot, textWrap, actions);
    const countsEl = document.createElement("div"); countsEl.className = "sync-status-counts";
    card.append(head, countsEl);
    const paintCounts = () => {
      const details = sync.getHistoryDetails(); const live = sync.getStatus();
      const chips: Array<[number, string, string?]> = [];
      if (details) chips.push([details.uploads, "to upload"], [details.downloads, "to download"], [details.deletions, "to delete"]);
      const conflictCount = live.conflicts || details?.conflicts.length || 0;
      chips.push([conflictCount, conflictCount === 1 ? "conflict" : "conflicts", "hot"]);
      countsEl.replaceChildren(...chips.filter(([count]) => count > 0).map(([count, label, tone]) => {
        const chip = document.createElement("span"); chip.className = "sync-status-count" + (tone ? " mod-" + tone : "");
        const number = document.createElement("b"); number.textContent = String(count); chip.append(number, " " + label); return chip;
      }));
      countsEl.hidden = !countsEl.childElementCount;
    };
    const paintCard = (s: SyncStatus) => { const view = describeSyncCard(cardInput(s)); card.dataset.tone = view.tone; headline.textContent = view.headline; sub.textContent = view.sub; paintCounts(); };
    paintCard(status);
    container.appendChild(card);
    // The first-sync plan and any safety-rail refusal sit directly under the card so they are never buried in a section.
    const planHost = document.createElement("div"); planHost.className = "sync-plan-host"; container.appendChild(planHost);

    const connectionAuto = !active || (sync.isAppendOnly() && (!boundVaultName || status.state === "preview" || status.state === "error" || status.state === "conflict"));
    const connection = this.createSyncSection(container, "connection", "Connection", connectionAuto);
    const scopeSection = this.createSyncSection(container, "scope", "What syncs", false);
    const blockedCount = initialDetails?.blocked.length ?? 0, excludedCount = initialDetails?.excluded.length ?? 0, appendConflictCount = initialDetails?.conflicts.length ?? 0;
    const issues = this.createSyncSection(container, "issues", "Conflicts & issues", Boolean(status.conflicts || blockedCount || appendConflictCount));
    let plainConflictCount = 0;
    const paintIssuesHeader = () => {
      const conflictTotal = (status.conflicts || appendConflictCount) + (appendConflictCount ? 0 : plainConflictCount > status.conflicts ? plainConflictCount - status.conflicts : 0);
      const parts = [conflictTotal ? `${conflictTotal} conflict${conflictTotal === 1 ? "" : "s"}` : "", blockedCount ? `${blockedCount} blocked` : "", excludedCount ? `${excludedCount} excluded` : ""].filter(Boolean);
      issues.summary.textContent = parts.length ? parts.join(" · ") : "Nothing needs attention";
      issues.setBadge(conflictTotal + blockedCount || null, conflictTotal ? "warn" : "bad");
    };
    paintIssuesHeader();
    connection.summary.textContent = active ? (boundVaultName ? `${active.name} · ${boundVaultName}` : active.name) : "Not connected";
    connection.setBadge(active ? "Connected" : null, "ok");

    const { control } = this.addRow(connection.body, "Sync provider", active ? `Connected to ${active.name}` : "Select a plugin-provided full-vault transport.");
    const select = document.createElement("select");
    select.setAttribute("aria-label", "Sync provider");
    select.append(new Option("Not connected", ""), ...providers.map(provider => new Option(provider.name, provider.id)));
    select.value = active?.id ?? "";
    select.addEventListener("change", () => {
      const chosen = select.value;
      // Early, advisory refusal with the policy's own message; the main process enforces regardless (docs/adr/0053).
      void (async () => { const blocked = chosen ? syncProviderBlockReason(await this.geodeApp.getSyncPolicy(), chosen) : null; if (blocked) throw new Error(blocked); })()
        .then(() => chosen ? sync.activate(chosen) : sync.disconnect()).then(() => this.renderSyncTab(container)).catch(error => this.geodeApp.notify(error instanceof Error ? error.message : String(error)));
    });
    control.appendChild(select);
    void this.applySyncPolicyToTab(container, select, generation);
    // The provider row above names the transport (e.g. "Google Drive (managed vault)"); the
    // bound shared vault has its own name, only meaningful on the append-only/history path.
    if (boundVaultName) this.addRow(connection.body, "Vault", `Bound to shared vault "${boundVaultName}"`);
    if (summary) renderSyncFeedback(card, summary);
    // Two independent things disable these controls: a background sync tick the user
    // didn't trigger from this panel (backgroundBusy) and an in-flight perform() click
    // (performBusy). Either can end while the other is still true, so a control is only
    // re-enabled once both are false — the two mechanisms must never fight each other.
    const busyControls: Array<{ el: HTMLButtonElement | HTMLInputElement; defaultDisabled: boolean }> = [];
    let backgroundBusy = false, performBusy = false;
    const applyBusyState = () => { const busy = backgroundBusy || performBusy; for (const { el, defaultDisabled } of busyControls) el.disabled = busy || defaultDisabled; };
    // Every control that calls perform() registers here at creation time, including ones
    // built well after this render pass (discovered "Join" buttons, conflict rows that only
    // exist once listConflicts() resolves) — applying immediately means a background sync
    // already in flight lands on a late-created button too, not just the ones present when
    // this function started.
    const trackBusy = (el: HTMLButtonElement | HTMLInputElement, defaultDisabled = false) => { busyControls.push({ el, defaultDisabled }); applyBusyState(); };
    const showProgress = this.renderSyncProgress(card, generation, busy => { backgroundBusy = busy; applyBusyState(); }, paintCard);
    // The panel draws once; without this a finished run left "disconnected" (the launch default) on screen until the tab was
    // reopened. Redraw (debounced, never while a field is being edited) when the visible status changes, and stop with the
    // progress subscription whenever the tab is left, redrawn or the modal closes.
    {
      const stopProgress = this.stopSyncProgress as (() => void) | null;
      const stopStatus = watchSyncStatus(status, {
        subscribe: listener => this.geodeApp.sync.on("status", listener),
        isLive: () => container.isConnected && generation === this.syncTabGeneration,
        isEditing: () => { const active = document.activeElement; return !!active && container.contains(active) && /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName); },
        redraw: () => this.renderSyncTab(container, summary),
      });
      this.stopSyncProgress = () => { stopProgress?.(); stopStatus(); };
    }
    const perform = (action: () => Promise<unknown>, kind: 'preview' | 'run' = 'preview') => {
      performBusy = true;
      container.querySelectorAll<HTMLButtonElement | HTMLInputElement | HTMLSelectElement>("button:not([data-keep-enabled]),input,select").forEach(control => { control.disabled = true; });
      // Disabled buttons alone say nothing about whether work is happening. Paint
      // the activity surface on click, before the first tick can possibly arrive,
      // so the panel is never blank while an action is in flight.
      showProgress.begin();
      void action().then(result => {
        if (result && typeof result === "object" && "uploads" in result && "downloads" in result && "deletes" in result && "conflicts" in result && "skipped" in result) {
          summary = formatSyncFeedback(kind, result as SyncPreview, this.geodeApp.sync.isAppendOnly(), this.geodeApp.sync.getHistoryDetails());
        } else summary = "Sync settings updated.";
      }).catch(error => { summary = error instanceof Error ? error.message : String(error); this.geodeApp.notify(summary); })
        .finally(() => { performBusy = false; if (container.isConnected) this.renderSyncTab(container, summary); });
    };
    const addActionButton = (label: string, action: () => Promise<unknown>, kind: 'preview' | 'run' = 'preview') => { const button = document.createElement("button"); button.type = "button"; button.textContent = label; button.disabled = !active; button.addEventListener("click", () => perform(action, kind)); actions.appendChild(button); trackBusy(button, !active); return button; };
    const hubPlan = isHub ? this.geodeApp.sync.getHistoryDetails() : undefined;
    const navButton = (label: string, onClick: () => void) => { const button = document.createElement("button"); button.type = "button"; button.textContent = label; button.setAttribute("data-keep-enabled", ""); button.addEventListener("click", onClick); actions.appendChild(button); return button; };
    const primary: SyncCardPrimary = cardView.primary;
    // Hub: a bound vault waiting on its first preview needs Preview, never a bare approval.
    const wantsPreview = isHub && status.state === "preview" && !hubPlan?.requiresApproval;
    let emphasised: HTMLButtonElement | undefined;
    if (primary === "setup") emphasised = navButton("Set up sync", () => { connection.setOpen(true); (isHub && boundVaultName === undefined ? connection.body.querySelector<HTMLElement>("input,select") : select)?.focus(); connection.section.scrollIntoView({ block: "nearest" }); });
    else if (primary === "resolve") emphasised = navButton("Resolve conflicts", () => { issues.setOpen(true); issues.section.scrollIntoView({ block: "nearest" }); issues.body.querySelector<HTMLElement>("button")?.focus(); });
    else if (primary === "review") emphasised = navButton("Review plan", () => { const plan = planHost.querySelector<HTMLElement>("[data-hub-plan]"); plan?.scrollIntoView({ block: "nearest" }); plan?.querySelector<HTMLElement>("button")?.focus(); });
    const firstAction = (...labels: string[]) => labels.map(label => [...actions.querySelectorAll("button")].find(button => button.textContent === label)).find(Boolean) as HTMLButtonElement | undefined;
    addActionButton("Preview", () => this.geodeApp.sync.preview());
    // The hub provider never offers a bare "Approve": the first run is confirmed from the plan counts shown below.
    if (!isHub) addActionButton("Approve & sync", () => this.geodeApp.sync.run({ approvePreview: true }), 'run');
    else if (!hubPlan?.requiresApproval && status.state !== "paused" && status.state !== "preview") addActionButton("Sync now", () => this.geodeApp.sync.run(), 'run');
    addActionButton(status.state === "paused" ? "Resume" : "Pause", () => status.state === "paused" ? this.geodeApp.sync.resume() : this.geodeApp.sync.pause());
    if (!emphasised) emphasised = primary === "resume" ? firstAction("Resume") : primary === "approve" ? firstAction("Approve & sync") : primary === "sync" || primary === "retry" ? firstAction("Sync now", "Approve & sync") : undefined;
    if (!emphasised && wantsPreview) emphasised = firstAction("Preview");
    emphasised?.classList.add("mod-cta");
    if (isHub) this.renderHubPlanRows(planHost, perform, trackBusy);
    // Blocked/excluded files are structured detail on getHistoryDetails(), which is the only
    // place any provider reports per-file rejection reasons today — the plain/conditional
    // sync path (coordinator.ts) has no equivalent list, only an aggregate skipped count.
    // Rendered unconditionally (not gated on isAppendOnly()) so leftover detail from a sync
    // that just errored out is never silently dropped from view.
    const details = this.geodeApp.sync.getHistoryDetails();
    this.renderSyncIssueGroups(issues.body, "Blocked", details?.blocked ?? []);
    this.renderSyncIssueGroups(issues.body, "Excluded", details?.excluded ?? []);
    if (isHub) this.renderHubConfigRows(connection.body, trackBusy);
    this.renderPairingRows(connection.body, isHub, active?.id, summary => this.renderSyncTab(container, summary));
    if (this.geodeApp.sync.isAppendOnly()) {
      this.renderSharedVaultSetup(connection.body, { perform, trackBusy, applyBusyState, boundVaultName, isHub });
      if (status.state === "error") {
        const recovery = this.addRow(connection.body, "Pending recovery", "Stopping retries preserves frozen bytes and preimages. This does not undo remote records that may already be published; review the new preview before continuing.");
        recovery.control.parentElement?.classList.add("sync-wrapped-setting");
        const stop = document.createElement("button"); stop.type = "button"; stop.textContent = "Stop pending retries & preview"; stop.addEventListener("click", () => perform(() => this.geodeApp.sync.abandonPending())); recovery.control.appendChild(stop); trackBusy(stop);
      }
      // Rows render with the original keep-local / accept-version workflow, then
      // upgrade to a single Compare & resolve action once the (read-only)
      // comparison reports the conflict comparable. Comparisons take the sync
      // controller's single-owner slot, so they are described one at a time.
      // Every conflict gets a row: a conflict is actionable, so omitting one
      // would hide work the user must complete. Only the async comparison
      // upgrade below is bounded, and rows past that bound say so rather than
      // silently keeping the older workflow.
      const appendOnlyConflicts = details?.conflicts ?? [];
      const conflictRows = appendOnlyConflicts.map(conflict => {
        const row = this.addRow(issues.body, conflict.path, planConflictRow(conflict, null).description);
        row.control.parentElement?.classList.add("sync-wrapped-setting");
        const keep = document.createElement("button"); keep.type = "button"; keep.textContent = "Keep local"; keep.addEventListener("click", () => perform(() => this.geodeApp.sync.resolveHistoryConflict({ entityId: conflict.entityId, heads: conflict.heads, choice: { kind: "current" } }))); row.control.appendChild(keep); trackBusy(keep);
        for (const recordId of conflict.heads) { const accept = document.createElement("button"); accept.type = "button"; accept.textContent = `Accept version ${recordId.slice(0, 8)}`; accept.title = recordId; accept.addEventListener("click", () => perform(() => this.geodeApp.sync.resolveHistoryConflict({ entityId: conflict.entityId, heads: conflict.heads, choice: { kind: "version", recordId } }))); row.control.appendChild(accept); trackBusy(accept); }
        return { conflict, row };
      });
      if (conflictRows.length) void (async () => {
        const live = () => container.isConnected && generation === this.syncTabGeneration;
        for (const { row } of conflictRows.slice(SYNC_CONFLICT_COMPARE_ROW_LIMIT)) {
          if (row.info) {
            const note = document.createElement("div"); note.className = "setting-item-description sync-conflict-fallback";
            note.textContent = `Side-by-side comparison is not offered beyond the first ${SYNC_CONFLICT_COMPARE_ROW_LIMIT} conflicts. Resolve some of those first, or use the buttons here.`;
            row.info.appendChild(note);
          }
        }
        for (const { conflict, row } of conflictRows.slice(0, SYNC_CONFLICT_COMPARE_ROW_LIMIT)) {
          if (!live()) return;
          let comparison: HistoryConflictComparison | null = null;
          try { comparison = await this.geodeApp.sync.describeHistoryConflict(conflict.entityId); }
          catch { comparison = null; }
          if (!live()) return;
          const plan = planConflictRow(conflict, comparison);
          if (row.description) row.description.textContent = plan.description;
          if (plan.mode === "compare") {
            const compare = document.createElement("button"); compare.type = "button"; compare.className = "mod-cta"; compare.textContent = SYNC_CONFLICT_COMPARE_LABEL;
            compare.addEventListener("click", () => this.geodeApp.openConflictComparison({ entityId: conflict.entityId, path: conflict.path }, () => { if (container.isConnected) this.renderSyncTab(container); }));
            row.control.replaceChildren(compare);
          } else if (plan.fallback && row.info) {
            const note = document.createElement("div"); note.className = "setting-item-description sync-conflict-fallback"; note.textContent = plan.fallback; row.info.appendChild(note);
          }
        }
      })();
    }
    // Belt-and-suspenders: trackBusy() already applies busy state to every control the
    // moment it registers, but a final pass here is cheap and guards against any control
    // above that was pushed before backgroundBusy's first callback landed.
    applyBusyState();
    const conflictContainer = document.createElement("div"); issues.body.appendChild(conflictContainer);
    void this.geodeApp.sync.listConflicts().then(conflicts => {
      if (!conflictContainer.isConnected || this.geodeApp.sync.isAppendOnly()) return;
      plainConflictCount = conflicts.length; paintIssuesHeader();
      if (conflicts.length) issues.openIfUnset();
      for (const conflict of conflicts) {
        const row = this.addRow(conflictContainer, conflict.path, conflict.conflictPath ? `Remote copy: ${conflict.conflictPath}. Keep local sends your current version; Accept remote restores the remote version. Copies are retained for recovery.` : "Deleted remotely. Keep local uploads this file again; Accept remote moves the local file to trash.");
        row.control.parentElement?.setAttribute("data-sync-conflict", conflict.id);
        for (const [label, resolution] of [["Keep local", "keep-local"], ["Accept remote", "accept-remote"]] as const) {
          const button = document.createElement("button"); button.type = "button"; button.textContent = label;
          button.addEventListener("click", () => perform(() => this.geodeApp.sync.resolveConflict(conflict.id, resolution))); row.control.appendChild(button); trackBusy(button, !active);
        }
      }
    }).catch(error => this.geodeApp.notify(String(error)));
    void this.geodeApp.sync.getScope().then(scope => {
      const groups: Array<[string, Array<[keyof typeof scope, string]>]> = [
        ["Files", [["markdown", "Notes and Canvas/Base files"], ["images", "Images"], ["audio", "Audio"], ["video", "Video"], ["pdfs", "PDFs"], ["other", "Other file types"]]],
        ["App settings", [["mainSettings", "Main settings"], ["appearance", "Appearance"], ["themesAndSnippets", "Themes and snippets"], ["hotkeys", "Hotkeys"], ["corePlugins", "Core plugin settings"]]],
        ["Plugins", [["communityPlugins", "Installed community plugins"], ["communityPluginData", "Community plugin data"]]],
      ];
      const boxes: HTMLInputElement[] = [];
      const scopeNote = document.createElement("div"); scopeNote.className = "sync-field-help sync-scope-note"; scopeNote.textContent = "These choices apply to this device only.";
      scopeSection.body.appendChild(scopeNote);
      const paintScopeSummary = () => { scopeSection.summary.textContent = `${boxes.filter(box => box.checked).length} of ${boxes.length} syncing`; };
      for (const [groupName, items] of groups) {
        const heading = document.createElement("div"); heading.className = "sync-scope-group"; heading.textContent = groupName; scopeSection.body.appendChild(heading);
        for (const [key, label] of items) {
          const { control: scopeControl, info: scopeInfo } = this.addRow(scopeSection.body, label);
          scopeControl.parentElement?.classList.add("sync-scope-row");
          const checkbox = document.createElement("input"); checkbox.type = "checkbox"; checkbox.checked = Boolean(scope[key]); checkbox.setAttribute("aria-label", label);
          if (this.geodeApp.sync.isAppendOnly() && (key === "communityPlugins" || key === "communityPluginData")) { checkbox.disabled = true; checkbox.checked = false; }
          checkbox.addEventListener("change", () => { paintScopeSummary(); void this.geodeApp.sync.updateScope({ [key]: checkbox.checked }).catch(error => this.geodeApp.notify(String(error))); });
          scopeInfo.addEventListener("click", () => { if (!checkbox.disabled) { checkbox.checked = !checkbox.checked; checkbox.dispatchEvent(new Event("change")); } });
          scopeControl.appendChild(checkbox); boxes.push(checkbox);
        }
      }
      paintScopeSummary();
      const { control: excludedControl } = this.addRow(scopeSection.body, "Excluded folders", "Comma-separated vault-relative folders. Changing scope does not delete already-uploaded remote files.");
      const excluded = document.createElement("input"); excluded.type = "text"; excluded.value = scope.excludedFolders.join(", "); excluded.setAttribute("aria-label", "Excluded folders"); excluded.placeholder = "e.g. Attachments, Archive/Old";
      excluded.addEventListener("change", () => { void this.geodeApp.sync.updateScope({ excludedFolders: excluded.value.split(",").map(value => value.trim()).filter(Boolean) }).catch(error => this.geodeApp.notify(String(error))); });
      excludedControl.appendChild(excluded);
    }).catch(error => this.geodeApp.notify(error instanceof Error ? error.message : String(error)));
  }

  onClose(): void {
    if (!(BUILTIN_TAB_IDS as string[]).includes(this.activeTabId)) {
      const activeTab = this.geodeApp.settingTabs.get(this.activeTabId);
      if (activeTab) {
        try {
          activeTab.hide();
        } catch (err) {
          console.error(err);
        }
      }
    }
    // The modal can close while Performance is the active tab (not just via
    // activateTab switching away from it) — stop its polling interval here
    // too, or it leaks and keeps polling in the background.
    if (this.stopPerformanceTab) {
      this.stopPerformanceTab();
      this.stopPerformanceTab = null;
    }
    // The Sync tab can be the active tab when the modal closes, and its status
    // subscription plus 1 s stall ticker would otherwise keep running against a
    // container nobody can see.
    this.stopSyncProgress?.();
    this.stopSyncProgress = null;
    this.unsubscribeSettingTabs?.();
    this.stopExternalRootsTab?.();
    this.stopExternalRootsTab = null;
    this.stopGithubTab?.();
    this.stopGithubTab = null;
    this.unsubscribeSettingTabs = null;
    this.unsubscribeHotkeys?.();
    this.unsubscribeHotkeys = null;
    this.stopHotkeyRecorder?.();
    this.stopHotkeyRecorder = null;
    this.closeSectionSheet(false);
    this.phoneWidthQuery?.removeEventListener("change", this.onPhoneWidthChange);
    this.phoneWidthQuery = null;
    this.geodeApp.activeSettingsModal = null;
    this.geodeApp.saveSettings();
  }
}

class StatusBar {
  containerEl: HTMLElement;
  private wordCountEl: HTMLElement;
  private backlinksEl: HTMLElement;

  constructor(private app: App, parentEl: HTMLElement) {
    this.containerEl = document.createElement("div");
    this.containerEl.className = "status-bar";
    this.backlinksEl = document.createElement("span");
    this.backlinksEl.className = "status-bar-item mod-core";
    this.wordCountEl = document.createElement("span");
    this.wordCountEl.className = "status-bar-item mod-core";
    this.containerEl.appendChild(this.backlinksEl);
    this.containerEl.appendChild(this.wordCountEl);
    parentEl.appendChild(this.containerEl);
    app.workspace.on("file-open", () => this.update());
    app.workspace.on("active-leaf-change", () => this.update());
    // Swapping a leaf's view in place (opening an HTML file over the active
    // markdown tab) goes through WorkspaceLeaf.setView, which emits neither
    // active-leaf-change nor file-open — layout-change is its only signal.
    app.workspace.on("layout-change", () => this.update());
    app.metadataCache.on("resolved", () => this.update());
  }

  update() {
    const view = this.app.getActiveMarkdownView();
    if (!view?.file) {
      this.wordCountEl.textContent = "";
      this.backlinksEl.textContent = "";
      return;
    }
    const text = stripCommentMetadata(view.getText()).replace(/^---\r?\n[\s\S]*?\r?\n---/, "");
    const words = (text.match(/\S+/g) ?? []).length;
    this.wordCountEl.textContent = `${words} words · ${text.length} characters`;
    const backlinks = this.app.metadataCache.getBacklinks(view.file);
    const n = backlinks.reduce((sum, b) => sum + b.count, 0);
    this.backlinksEl.textContent = n ? `${n} backlink${n === 1 ? "" : "s"}` : "";
  }
}

export class App {
  private protocolHandlers = new Map<string, (params: Record<string, string>) => unknown>();
  private pendingProtocolLinks = new Map<string, Record<string, string>[]>();
  /** Screenshot mode's fake macOS titlebar overlay, created once — see `ensureDrawnMacTitlebar`. */
  private drawnTitlebarEl: HTMLElement | null = null;
  readonly host: HostServices;
  excludedFiles!: ExcludedFiles;
  readonly dailyNotes: DailyNotesService;
  readonly templates: TemplatesService;
  readonly uniqueNotes: UniqueNotesService;
  /** Note composer core plugin settings (enabled by default, as in Obsidian) and its live plugin instance. */
  readonly noteComposer: NoteComposerService;
  private noteComposerPlugin?: NoteComposerPlugin;
  private uniqueNoteRibbonEl: HTMLElement | null = null;
  readonly webViewer: WebViewerService;
  readonly sync: SyncService;
  /** Built-in "Folder, SSH or HTTPS hub" sync provider; present where the host has guarded sync (`syncSafety`), re-created per opened vault. */
  hubSyncProvider?: HubSyncProvider;
  private hubSyncUnregister?: () => Promise<void>;
  /**
   * Effective managed `sync` policy for this vault, read fresh (docs/adr/0053). Null = no policy / unreadable (fail open).
   * Renderer use is advisory (UI notes, early refusals); the main process is what enforces.
   */
  async getSyncPolicy(): Promise<SyncPolicyView | null> {
    try {
      const result = (await this.host.plugins.getEffectivePolicy?.()) as EffectivePolicyResult | null | undefined;
      return result?.effective?.sync ?? null;
    } catch { return null; }
  }
  readonly comments: CommentService;
  vault: Vault;
  metadataCache: MetadataCache;
  fileManager = new FileManager(this);
  commands: CommandRegistry;
  /** Root plugin keyboard scope and its identity-based activation stack. */
  readonly scope = new Scope();
  readonly keymap = new Keymap(this.scope);
  /** Internal Geode actions. Kept separate from the public Obsidian-compatible CommandRegistry. */
  actions = new ActionRegistry<AppActionContext>();
  markdownRenderer = new MarkdownRenderer(this);
  /** Reading-view code-block + post processors registered by plugins (see `Plugin.registerMarkdownCodeBlockProcessor`). */
  markdownProcessors = new MarkdownProcessorRegistry();
  /**
   * Hover-link sources registered by plugins (`Plugin.registerHoverLinkSource`).
   * STORE-ONLY: Geode has no hover-preview infrastructure yet, so this is kept
   * purely so the registration is a well-behaved, inspectable no-op rather than
   * silently dropped. Nothing reads it to drive rendering.
   */
  hoverLinkSources = new Map<string, unknown>();
  /**
   * In-editor autocomplete suggests registered by plugins
   * (`Plugin.registerEditorSuggest`). STORE-ONLY, like `hoverLinkSources`:
   * Geode doesn't yet drive the suggest popover from the editor, so this
   * keeps the registration inspectable/cleaned-up rather than silently
   * dropping it. Nothing reads it to drive behavior yet.
   */
  editorSuggests = new Set<unknown>();
  /**
   * Shared context handed to `Value.renderTo` when a Bases view renders a
   * cell (`app.renderContext` in the Obsidian API). Carries hover-preview
   * state there; here it is inert for the same reason `hoverLinkSources` is
   * store-only — Geode has no hover-preview infrastructure yet.
   */
  renderContext = new RenderContext();
  /**
   * Bases view layouts registered by plugins (`Plugin.registerBasesView`),
   * keyed by view type — the `type:` of a view inside a `.base` file.
   *
   * Unlike `hoverLinkSources`/`editorSuggests` above, this one is *read*:
   * `BaseView.renderActiveView` looks the current view's type up here and
   * hands rendering to the registered layout.
   */
  basesViews = new Map<string, BasesViewRegistration>();
  /** Quick switcher row providers registered by plugins; see `registerQuickSwitcherProvider`. */
  quickSwitcherProviders = new Set<QuickSwitcherProvider>();
  /**
   * Plugin-facing and read-only (has, onDidChange, contractVersions) view of artifact element feedback (ADR 0006).
   * Registration goes through `Plugin.registerArtifactFeedbackHandler`.
   */
  readonly artifactFeedback: ArtifactFeedbackRegistry;
  /** Internal: the full service (register, submit, describeHandler). Plugins are typed against `artifactFeedback` only. */
  readonly artifactFeedbackService: ArtifactFeedbackService;
  /**
   * Plugin-facing and read-only (`has`, `onDidChange`, `contractVersions`) view of Web Viewer element feedback (ADR 0056).
   * Registration goes through `Plugin.registerWebViewerFeedbackHandler`.
   */
  readonly webViewerFeedback: WebViewerFeedbackRegistry;
  /** Internal: the full service (`register`, `listThreads`, `submit`, `describeHandler`). */
  readonly webViewerFeedbackService: WebViewerFeedbackService;
  workspace!: Workspace;
  statusBar!: StatusBar;
  private ribbonActionsEl!: HTMLElement;
  /** Plugins live under this vault's `.geode/plugins/`; recreated per vault open. */
  pluginManager!: PluginManager;
  /**
   * Mermaid diagram rendering, shipped as an internal plugin so it goes
   * through the same public `registerMarkdownCodeBlockProcessor` API a
   * community plugin would. Created per vault open (see openVaultMeasured).
   */
  private mermaidPlugin?: MermaidPlugin;
  /** PDF viewer, shipped as an internal plugin (see internal-plugins/pdf). */
  private pdfPlugin?: PdfPlugin;
  /** File extension -> view type, populated by `Plugin.registerExtensions`. */
  private readonly fileViewTypes = new Map<string, string>();
  /**
   * Onboarding checklist + completeness score, an internal plugin. Loaded
   * before PluginManager.initialize() so vault plugins can register steps via
   * `app.onboarding.registerStep` or `app.plugins.getPlugin("onboarding")`.
   * Undefined until a vault is open and after it closes.
   */
  onboarding?: OnboardingPlugin;
  /**
   * Launch sequence: plugins register steps that run (with a launch screen)
   * after plugins load, via `app.launch.registerStep`. See
   * docs/design/launch-sequence.md. Recreated per vault open; undefined
   * before a vault is open.
   */
  launch?: LaunchApi;
  private launchRegistry?: LaunchRegistry;
  private launchRunner?: LaunchRunner;
  private launchOverlay?: LaunchOverlay;
  private vaultHub?: VaultHub;
  private vaultHubLoading = false;
  private launchUnsubscribePlugins?: () => void;

  /** Internal plugins resolvable through `app.plugins.getPlugin(id)` (Obsidian-style lookup). */
  getInternalPlugin(id: string): unknown {
    if (id === "launch") return this.launch;
    return id === "onboarding" ? this.onboarding : undefined;
  }
  private audioRecorderPlugin?: AudioRecorderPlugin;
  private formatConverterPlugin?: FormatConverterPlugin;
  /** Live Slash commands plugin, or undefined while the core plugin is off. */
  slashCommandsPlugin?: SlashCommandsPlugin;
  /** Live Slides plugin, or undefined while the core plugin is off. */
  slidesPlugin?: SlidesPlugin;
  /** Live iCloud sync plugin, or undefined while the core plugin is off or the host has no iCloud container. */
  icloudSyncPlugin?: IcloudSyncPlugin;
  /** Live Compass sync plugin, or undefined while the core plugin is off. */
  compassSyncPlugin?: CompassSyncPlugin;
  themeManager = new ThemeManager(this);
  communityManager = new CommunityManager(this);
  settings: AppSettings = {
    theme: "auto",
    readableLineLength: true,
    baseFontSize: 16,
    foldHeading: true,
    foldIndent: true,
    showLineNumber: false,
    showRibbon: true,
    showStatusBar: true,
    cssTheme: "",
    webViewer: { ...DEFAULT_WEB_VIEWER_OPTIONS },
    audioRecorderEnabled: false,
    formatConverterEnabled: false,
    slashCommandsEnabled: true,
    slidesEnabled: false,
    icloudSyncEnabled: false,
    compassSyncEnabled: false,
    footnotesEnabled: false,
    metadataScanCapBytes: DEFAULT_METADATA_SCAN_CAP_BYTES,
  };
  /** Live plugin-facing options alias retained for compatibility with existing callers. */
  get dailyNoteSettings(): DailyNoteSettings { return this.dailyNotes.options; }
  /** In-memory Bookmarks core plugin model (defaults until a vault is opened), backed by ".geode/bookmarks.json". */
  bookmarksRoot: BookmarksRoot = createEmptyRoot();
  /** True while restoring a saved layout, to suppress re-saving the in-progress state. */
  private restoringLayout = false;
  private saveLayoutTimer: ReturnType<typeof setTimeout> | null = null;
  private hostDisposers = new Set<() => void>();
  private syncRefreshRecoveries = new Set<() => void>();
  private successfulReconciles = 0;
  private vaultSwitchInFlight: Promise<void> | null = null;
  private vaultSwitchTarget: string | null = null;
  private reconcileInFlight: Promise<void> | null = null;
  private reconcileGeneration = 0;
  /** The one refresh queued behind the running scan; see reconcileVault. */
  private reconcileFollowUp: Promise<void> | null = null;
  private suppressReconcileModify = new Set<string>();
  private externalModifyInFlight = new Map<string, Promise<void>>();
  private webViewerLifecycleEnabled = false;
  private commentsView?: CommentsView;
  private footnotesPlugin?: FootnotesPlugin;
  private footnotesLifecycle: Promise<void> = Promise.resolve();
  private syncConflictBanners: SyncConflictBannerController | null = null;
  private openConflictModal: ConflictCompareModal | null = null;
  private refreshDetailsModal: ErrorDetailsModal | null = null;

  readonly propertyTypes = new PropertyTypes();

  constructor(host: HostServices = getHostServices()) {
    this.host = host;
    // Tolerant of minimal test hosts without a capabilities table; real hosts always declare `artifacts`.
    this.artifactFeedbackService = new ArtifactFeedbackService({ enabled: host.capabilities?.artifacts !== false });
    this.artifactFeedback = createReadOnlyFeedbackView(this.artifactFeedbackService);
    this.webViewerFeedbackService = new WebViewerFeedbackService({
      enabled: host.capabilities?.embeddedWebContent !== false,
    });
    this.webViewerFeedback = createReadOnlyWebViewerFeedbackView(this.webViewerFeedbackService);
    this.propertyTypes.onError(() => this.notify("Could not save property types. Check the assignment and try again."));
    this.dailyNotes = new DailyNotesService(host.config);
    this.templates = new TemplatesService(host.config);
    this.uniqueNotes = new UniqueNotesService(host.config);
    this.noteComposer = new NoteComposerService(host.config);
    this.webViewer = new WebViewerService(host.config, () => this.applyWebViewerLifecycle());
    this.sync = new SyncService(host, () => this.vault.root, () => this.reloadPortableSettings());
    this.settings.webViewer = this.webViewer.options;
    this.commands = new CommandRegistry(host.config, () => {
      const source = this.guestHotkeySource;
      const leaf = source !== null ? this.leafOwningGuest(source) : this.workspace?.activeLeaf;
      const view = leaf?.view;
      if (!(view instanceof MarkdownView) || view.mode === "reading" || !view.editor) return null;
      return { editor: view.editor, context: view };
    });
    this.vault = new Vault(host, {
      get: (key) => this.getVaultConfig(key),
      set: (key, value) => this.setVaultConfig(key, value),
    });
    this.metadataCache = new MetadataCache(this.vault);
    this.comments = new CommentService(this.vault, (file) => {
      if (!this.workspace) return null;
      let found: MarkdownView | null = null;
      this.workspace.iterateLeaves((leaf) => {
        if (!found && leaf.view instanceof MarkdownView && leaf.view.file?.path === file.path) found = leaf.view;
      });
      return found;
    });
  }

  isDarkMode(): boolean {
    return document.body.classList.contains("theme-dark");
  }

  isWebViewerAvailable(): boolean {
    return this.webViewer.enabled && this.host.capabilities.embeddedWebContent;
  }

  private async applyWebViewerLifecycle(): Promise<void> {
    if (!this.workspace) return;
    const available = this.isWebViewerAvailable();
    if (available !== this.webViewerLifecycleEnabled) {
      this.webViewerLifecycleEnabled = available;
      if (available) {
        this.workspace.registerViewFactory("webviewer", (leaf) => new WebView(this, leaf));
        await this.workspace.hydrateDeferredLeaves("webviewer");
      } else {
        await this.workspace.unregisterViewFactory("webviewer");
      }
    }
    this.workspace.iterateLeaves((leaf) => {
      if (leaf.view instanceof EmptyView) leaf.view.refresh(this);
    });
  }

  private localStorageKey(key: string): string {
    return `geode:vault:${encodeURIComponent(this.vault.root)}:${encodeURIComponent(key)}`;
  }

  loadLocalStorage(key: string): any | null {
    const stored = localStorage.getItem(this.localStorageKey(key));
    if (stored === null) return null;
    try {
      return JSON.parse(stored);
    } catch {
      return null;
    }
  }

  saveLocalStorage(key: string, data: unknown | null): void {
    const storageKey = this.localStorageKey(key);
    if (data === null) {
      localStorage.removeItem(storageKey);
      return;
    }
    const serialized = JSON.stringify(data);
    if (serialized === undefined) throw new TypeError("App local storage data must be JSON-serializable");
    localStorage.setItem(storageKey, serialized);
  }

  /**
   * Register a Bases view layout. Mirrors `Workspace.registerViewFactory`,
   * including its refusal to let a plugin claim a built-in type — a plugin
   * that captured `"table"` would leave no way to get the table view back.
   *
   * @returns true if registered; false if the type was already taken.
   * @throws if `viewType` is a built-in.
   */
  registerBasesView(viewType: string, registration: BasesViewRegistration): boolean {
    return registerBasesViewIn(this.basesViews, viewType, registration);
  }

  /** Remove a Bases view layout, if `registration` is still the one registered. */
  unregisterBasesView(viewType: string, registration: BasesViewRegistration): void {
    unregisterBasesViewIn(this.basesViews, viewType, registration);
  }

  /**
   * Register a provider of extra quick switcher rows (`Plugin.registerQuickSwitcherProvider`).
   * @returns a function that unregisters the provider.
   */
  registerQuickSwitcherProvider(provider: QuickSwitcherProvider): () => void {
    this.quickSwitcherProviders.add(provider);
    return () => { this.quickSwitcherProviders.delete(provider); };
  }

  /** Rows from every registered provider for `query`; a throwing or malformed provider is skipped. */
  collectQuickSwitcherItems(query: string): QuickSwitcherPluginItem[] {
    return collectQuickSwitcherItems(this.quickSwitcherProviders, query);
  }

  registerProtocolHandler(action: string, handler: (params: Record<string, string>) => unknown): void {
    this.protocolHandlers.set(action, handler);
    for (const params of this.pendingProtocolLinks.get(action) ?? []) void handler(params);
    this.pendingProtocolLinks.delete(action);
  }

  unregisterProtocolHandler(action: string, handler: (params: Record<string, string>) => unknown): void {
    if (this.protocolHandlers.get(action) === handler) this.protocolHandlers.delete(action);
  }

  private dispatchProtocolLink(action: string, params: Record<string, string>): void {
    const handler = this.protocolHandlers.get(action);
    if (handler) void handler(params);
    else this.pendingProtocolLinks.set(action, [...(this.pendingProtocolLinks.get(action) ?? []), params]);
  }

  // --- Plugin settings tabs -----------------------------------------------

  /** Registered plugin settings tabs, keyed by plugin id (`Plugin.addSettingTab`). */
  settingTabs = new Map<string, PluginSettingTab>();
  /**
   * Nav metadata for entries in `settingTabs` that belong to a plugin but are
   * not its primary tab (`Plugin.addSettingSection`). Keyed by the same tab id.
   */
  settingTabMeta = new Map<string, { pluginId: string; label: string }>();
  private settingTabListeners = new Set<() => void>();

  registerSettingTab(id: string, tab: PluginSettingTab): void {
    this.settingTabs.set(id, tab);
    this.settingTabListeners.forEach((fn) => fn());
  }

  unregisterSettingTab(id: string): void {
    this.settingTabs.delete(id);
    this.settingTabListeners.forEach((fn) => fn());
  }

  /** Register an extra settings section for a plugin; it renders as its own sidebar entry under the plugin's group. Returns the tab id (usable with `setting.openTabById`). */
  registerSettingSection(pluginId: string, sectionId: string, label: string, tab: PluginSettingTab): string {
    const id = `${pluginId}:${sectionId}`;
    this.settingTabMeta.set(id, { pluginId, label });
    this.registerSettingTab(id, tab);
    return id;
  }

  unregisterSettingSection(pluginId: string, sectionId: string): void {
    const id = `${pluginId}:${sectionId}`;
    this.settingTabMeta.delete(id);
    this.unregisterSettingTab(id);
  }

  /** Subscribe to setting-tab registry changes; returns an unsubscribe function. */
  onSettingTabsChanged(fn: () => void): () => void {
    this.settingTabListeners.add(fn);
    return () => this.settingTabListeners.delete(fn);
  }

  // --- Markdown reading-view processors -----------------------------------
  // Thin delegations to `markdownProcessors`, called by the Obsidian-compat
  // `Plugin` (see api/obsidian.ts). Registration returns a handle and cleanup
  // is arranged plugin-side via `Component.register`, mirroring `registerView`.

  /**
   * Register a reading-view code-block processor for a fenced language.
   * Returns a `MarkdownPostProcessor` handle for API parity with Obsidian
   * (whose `.sortOrder` is settable); the handle itself is not what drives
   * dispatch — code blocks dispatch by language via `markdownProcessors`.
   */
  /** Route files with these extensions to `viewType` (Obsidian `registerExtensions`). First registration wins. */
  registerFileExtensions(exts: string[], viewType: string): void {
    for (const ext of exts) {
      const key = ext.toLowerCase().replace(/^\./, "");
      if (!this.fileViewTypes.has(key)) this.fileViewTypes.set(key, viewType);
    }
  }

  unregisterFileExtensions(exts: string[], viewType: string): void {
    for (const ext of exts) {
      const key = ext.toLowerCase().replace(/^\./, "");
      if (this.fileViewTypes.get(key) === viewType) this.fileViewTypes.delete(key);
    }
  }

  registerMarkdownCodeBlockProcessor(
    lang: string,
    handler: MarkdownCodeBlockProcessor
  ): MarkdownPostProcessor {
    this.markdownProcessors.registerCodeBlock(lang, handler);
    return Object.assign((_el: HTMLElement) => {}, { sortOrder: 0 }) as MarkdownPostProcessor;
  }

  unregisterMarkdownCodeBlockProcessor(lang: string, handler: MarkdownCodeBlockProcessor): void {
    this.markdownProcessors.unregisterCodeBlock(lang, handler);
  }

  /** Register a whole-document reading-view post processor. Returns the handle for later unregistration. */
  registerMarkdownPostProcessor(
    processor: MarkdownPostProcessor,
    sortOrder = 0
  ): MarkdownPostProcessor {
    return this.markdownProcessors.registerPostProcessor(processor, sortOrder);
  }

  unregisterMarkdownPostProcessor(processor: MarkdownPostProcessor): void {
    this.markdownProcessors.unregisterPostProcessor(processor);
  }

  setting = {
    open: () => this.openSettingsModal(),
    openTabById: (id: string) => this.openSettingsModal(id),
    close: () => this.activeSettingsModal?.close(),
  };

  /**
   * The singleton Settings modal instance, reused across opens. Not
   * `private` — `SettingsModal.onClose()` clears it back to `null` when the
   * modal closes.
   */
  activeSettingsModal: SettingsModal | null = null;

  private openSettingsModal(tabId?: string): void {
    if (!this.activeSettingsModal) this.activeSettingsModal = new SettingsModal(this);
    this.activeSettingsModal.open();
    if (tabId) this.activeSettingsModal.activateTab(tabId);
  }

  /** Opens the Vault Hub over the workspace (ribbon "Manage vaults" and the "Open another vault" command). */
  private async openManageVaults(): Promise<void> {
    if (this.vaultHub?.isOpen || this.vaultHubLoading) return;
    this.vaultHubLoading = true;
    try {
      const currentPath = this.vault.root;
      const recents = await this.host.vaultRegistry.getRecentVaults();
      this.vaultHub = this.mountVaultHub({ mode: "switcher", paths: orderVaultPaths(currentPath, recents), currentPath, rootEl: null });
    } finally {
      this.vaultHubLoading = false;
    }
  }

  /**
   * Builds and opens the Vault Hub, wiring it to the host. The hub owns presentation; vault
   * opening, switching and creation stay here so launch logic is unchanged.
   */
  private mountVaultHub(args: { mode: VaultHubMode; paths: string[]; currentPath: string | null; rootEl: HTMLElement | null }): VaultHub {
    const { mode, paths, currentPath, rootEl } = args;
    const registry = this.host.vaultRegistry;
    const runtime = this.host.runtime.runtime;
    const ios = runtime === "ios";
    const createSupport = runtime === "electron" ? registry.createVaultSupport : undefined;
    const removeRecentVault = registry.removeRecentVault?.bind(registry);
    const packSupport = runtime === "electron" ? registry.vaultPackSupport : undefined;
    const hub: VaultHub = new VaultHub({
      mode,
      brandChipHtml: this.brandChipHtml(),
      currentPath,
      entries: paths.map((vaultPath) => ({
        path: vaultPath,
        name: ios ? "Loading…" : vaultNameFromPath(vaultPath),
        detail: ios ? "Loading…" : vaultPath,
      })),
      describe: ios || mode === "first-run"
        ? async (vaultPath) => {
          const descriptor = await registry.describeVault(vaultPath);
          return { name: descriptor.name, detail: ios ? (descriptor.kind === "managed" ? "On this device" : "Files folder") : vaultPath };
        }
        : undefined,
      ios,
      externalVaultFolder: this.host.capabilities.externalVaultFolder,
      canOpenInNewWindow: this.host.capabilities.multipleWindows && !!this.host.desktop,
      openVault: async (vaultPath) => {
        if (mode === "first-run") {
          await this.openVault(vaultPath, rootEl!);
          return "dismiss";
        }
        if (vaultPath === this.vault.root) return "dismiss";
        if (!this.host.capabilities.multipleWindows || !this.host.desktop) {
          // Reloads the page on success, so the morphed card stays up until then.
          await this.switchVaultInWindow(vaultPath);
          return "wait";
        }
        await this.host.desktop.openVaultWindow(vaultPath);
        return "dismiss";
      },
      chooseFolder: () => registry.chooseVault(),
      chooseExternalFolder: () => registry.chooseExternalVault(),
      reconnect: (vaultId) => registry.reconnectVault(vaultId),
      removeFromList: removeRecentVault,
      showCreateVault: createSupport
        ? (host, opener, onCreated) => this.showCreateVaultModal(host, createSupport, opener, onCreated)
        : undefined,
      exploreSample: mode === "first-run" && runtime === "electron"
        ? async () => {
          const result = await registry.exploreSampleVault();
          if (!result) return null;
          return {
            path: result.path,
            onOpened: async () => {
              if (!result.created) return;
              const startHere = this.vault.getFileByPath("Start here.md");
              if (startHere) await this.openFile(startHere, false);
            },
          };
        }
        : undefined,
      vaultPack: packSupport && createSupport
        ? {
          show: (host, opener, source, onCreated) => this.showCreateFromPack(host, opener, source, packSupport, createSupport, onCreated),
          listOrganization: () => packSupport.listOrganizationPacks(),
        }
        : undefined,
      captureKeys: () => {
        // A parentless scope never reaches the root scope, so Keymap.handleKeydown gates command hotkeys.
        const scope = new Scope();
        this.keymap.pushScope(scope);
        return () => this.keymap.popScope(scope);
      },
      onClosed: () => { if (this.vaultHub === hub) this.vaultHub = undefined; },
    });
    hub.open();
    return hub;
  }

  switchVaultInWindow(vaultId: string): Promise<void> {
    if (this.vaultSwitchInFlight) {
      if (this.vaultSwitchTarget === vaultId) return this.vaultSwitchInFlight;
      return Promise.reject(new VaultSwitchBusyError(this.vaultSwitchTarget));
    }
    if (vaultId === this.vault.root) return Promise.resolve();
    this.vaultSwitchTarget = vaultId;
    const operation = this.performVaultSwitch(vaultId);
    const tracked = operation.finally(() => {
      if (this.vaultSwitchInFlight === tracked) {
        this.vaultSwitchInFlight = null;
        this.vaultSwitchTarget = null;
      }
    });
    this.vaultSwitchInFlight = tracked;
    return tracked;
  }

  private async performVaultSwitch(vaultId: string): Promise<void> {
    const oldVaultId = this.vault.root;
    const activeReconcile = this.reconcileInFlight;
    if (activeReconcile) await activeReconcile;
    await this.host.vaultRegistry.checkVault(vaultId);
    await this.workspace.prepareVaultSwitch();
    try {
      await this.disposeVaultSession();
    } catch (error) {
      this.workspace.cancelVaultSwitch();
      throw error;
    }
    try {
      await this.host.vaultRegistry.openVault(vaultId);
    } catch (error) {
      await this.host.vaultRegistry.openVault(oldVaultId);
      location.reload();
      throw error;
    }
    location.reload();
  }

  /** Mount the exact action element created by Plugin.addRibbonIcon(). */
  addRibbonIcon(el: HTMLElement): void {
    this.ribbonActionsEl.appendChild(el);
  }

  /** Mount the exact element created by Plugin.addStatusBarItem(). */
  addStatusBarItem(el: HTMLElement): void {
    this.statusBar.containerEl.appendChild(el);
  }

  async start() {
    return measureOperation("startup-total", async () => {
      // Run first, before any vault is open or `pluginManager` exists, so
      // `app.plugins`/`app.internalPlugins`/`app.secretStorage`/etc. are
      // populated app-wide from the first tick — not just for plugins that
      // happen to construct `obsidian.Plugin` (whose constructor also calls
      // this, guarded, as a redundant safety net for `plugin-manager.test.ts`'s
      // fake apps). A plugin built on the bare `GeodePlugin` base, or any
      // code reading `app.plugins` at module-eval time, would otherwise see
      // an undefined/empty registry if this only ran from that constructor.
      installObsidianAppCompat(this);
      const updateWindowChrome = (state: Awaited<ReturnType<HostServices["runtime"]["getWindowChromeState"]>>) => {
        applyWindowChromeState(document.body.classList, state);
        if (state.macChrome === "drawn") this.ensureDrawnMacTitlebar();
      };
      this.hostDisposers.add(this.host.runtime.onWindowChromeState(updateWindowChrome));
      updateWindowChrome(await this.host.runtime.getWindowChromeState());
      this.hostDisposers.add(this.host.runtime.onDeepLink(({ action, params }) => this.dispatchProtocolLink(action, params)));
      this.installExternalLinkInterceptor();
      initTooltips();
      const rootEl = document.getElementById("app")!;
      const [launchTarget, recents] = await measureOperation("startup-recent-vaults", () => Promise.all([
        this.host.vaultRegistry.getLaunchVault(),
        this.host.vaultRegistry.getRecentVaults(),
      ]));
      // A pack handed to this process (`--vault-pack`, double-clicked .vault) needs the user's consent first, so it takes
      // the hub even when recent vaults exist.
      const packSupport = this.host.runtime.runtime === "electron" ? this.host.vaultRegistry.vaultPackSupport : undefined;
      let launchPackError: unknown = null;
      const launchPack = packSupport && !launchTarget
        ? await packSupport.getLaunchPack().catch((error) => { launchPackError = error; return null; })
        : null;
      const packCreate = this.host.vaultRegistry.createVaultSupport;
      if (launchPack && packSupport && packCreate) {
        this.applyPickerTheme();
        this.showVaultPicker(rootEl, recents);
        this.syncOsAppearanceWatcher();
        const hub = this.vaultHub;
        if (hub) this.showVaultPackConsent(hub.rootElement, packSupport, packCreate, launchPack, hub.rootElement, (created) => hub.adoptCreated(created));
      } else if (launchPackError) {
        // A pack handed to us at launch that failed validation: say why instead of opening a vault as if nothing happened.
        this.applyPickerTheme();
        this.showVaultPicker(rootEl, recents, new Error(ipcErrorMessage(launchPackError, "Unable to read that vault pack")));
        this.syncOsAppearanceWatcher();
      } else if (launchTarget || recents.length) {
        await this.openVault(launchTarget ?? recents[0], rootEl);
      } else {
        // No vault yet, so no per-vault theme to apply: follow the OS appearance
        // (the picker used to always be dark: settings.theme defaults to "dark").
        this.applyPickerTheme();
        this.showVaultPicker(rootEl, []);
        // Follow live OS appearance changes (shared watcher; stops applying to
        // the picker once a vault replaces it and its own saved theme wins).
        this.syncOsAppearanceWatcher();
      }
    });
  }

  private osAppearanceStop: (() => void) | null = null;

  private applyPickerTheme(): void {
    const dark = osPrefersDark();
    document.body.classList.toggle("theme-dark", dark);
    document.body.classList.toggle("theme-light", !dark);
  }

  /**
   * Keep exactly one OS-appearance listener registered while something needs it
   * (the vault picker, or an open vault whose base color scheme is Auto), and
   * none otherwise. Idempotent, so it is safe to call from applySettings().
   */
  private syncOsAppearanceWatcher(): void {
    const needed = this.settings.theme === "auto" || !!document.querySelector?.(PICKER_THEME_OWNER_SELECTOR);
    if (needed && !this.osAppearanceStop) {
      this.osAppearanceStop = watchOsAppearance(() => {
        applyThemeWithFade(() => {
          if (document.querySelector(PICKER_THEME_OWNER_SELECTOR)) this.applyPickerTheme();
          else if (this.settings.theme === "auto") this.applySettings();
        });
      });
    } else if (!needed && this.osAppearanceStop) {
      this.osAppearanceStop();
      this.osAppearanceStop = null;
    }
  }

  /**
   * Screenshot mode launches the window frameless on non-macOS (see main.ts's
   * `macChromeMode`/`frame: macChromeMode !== "drawn"`), so there are no
   * native window controls at all. Draw three fake macOS-style traffic-light
   * dots into the top-left gutter that `is-macos` CSS already reserves for
   * real traffic lights (see the `is-macos`/`is-mac-chrome-drawn` rules in
   * styles/app.css), and wire them to the real window-control IPC
   * (main.ts's `window-close`/`window-minimize`/`window-toggle-maximize`
   * handlers) so the frameless window stays closable, minimizable, and
   * movable. Appended to `document.body` (not `#app`) so it survives vault
   * switches. Idempotent: only ever creates the overlay once.
   */
  private ensureDrawnMacTitlebar(): void {
    if (this.drawnTitlebarEl) return;
    const desktop = this.host.desktop;
    const bar = document.createElement("div");
    bar.className = "mac-chrome-drawn-titlebar";
    const addDot = (modifier: string, label: string, onClick: () => void) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = `mac-chrome-drawn-dot ${modifier}`;
      button.setAttribute("aria-label", label);
      button.addEventListener("click", onClick);
      bar.appendChild(button);
    };
    addDot("mod-close", "Close window", () => { void desktop?.closeWindow(); });
    addDot("mod-minimize", "Minimize window", () => { void desktop?.minimizeWindow(); });
    addDot("mod-maximize", "Maximize window", () => { void desktop?.toggleMaximizeWindow(); });
    document.body.appendChild(bar);
    this.drawnTitlebarEl = bar;
  }

  /**
   * First-run / no-vault screen: the Vault Hub with no current vault. When a hub is already
   * morphing into a vault that then failed to open, put it back to the cards with the reason.
   */
  private showVaultPicker(rootEl: HTMLElement, recents: string[], error?: unknown) {
    this.workspace?.dispose();
    rootEl.innerHTML = "";
    const existing = this.vaultHub;
    if (existing?.isOpen && existing.mode === "first-run") {
      existing.reset(error);
      return;
    }
    const hub = this.mountVaultHub({ mode: "first-run", paths: recents, currentPath: null, rootEl });
    this.vaultHub = hub;
    if (error !== undefined) hub.showError(error);
  }

  private brandChipHtml(): string {
    const id = `geode-gem-${Math.random().toString(36).slice(2, 8)}`;
    return `<span class="vault-picker-chip" aria-hidden="true"><svg width="26" height="32" viewBox="0 0 412 515" xmlns="http://www.w3.org/2000/svg" focusable="false"><defs><linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="412" y2="515"><stop offset="0" stop-color="#DBEA9D"/><stop offset="1" stop-color="#789348"/></linearGradient></defs><path d="M206,0 L412,154.5 L334.75,515 L77.25,515 L0,154.5 Z" fill="url(#${id})"/><path d="M206,0 L412,154.5 L334.75,515 L206,257.5 Z" fill="#294835" opacity=".24"/><path d="M206,0 L206,257.5 L77.25,515 L0,154.5 Z" fill="#294835" opacity=".08"/></svg></span>`;
  }

  private showCreateVaultModal(
    picker: HTMLElement,
    support: NonNullable<HostServices["vaultRegistry"]["createVaultSupport"]>,
    opener: HTMLElement,
    onCreated: (vaultPath: string) => Promise<void>,
  ): void {
    if (picker.querySelector(".vault-create-overlay")) return;
    const overlay = document.createElement("div");
    overlay.className = "vault-create-overlay";
    const dialog = document.createElement("div");
    dialog.className = "vault-create-modal";
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-modal", "true");
    dialog.setAttribute("aria-labelledby", "vault-create-title");
    dialog.innerHTML = `
      <div class="vault-create-accent"></div>
      <h2 id="vault-create-title" class="vault-create-title">Create new vault</h2>
      <div class="vault-create-field">
        <label class="vault-create-label" for="vault-create-name">Vault name</label>
        <input id="vault-create-name" class="vault-create-input" type="text" spellcheck="false" autocomplete="off" value="My vault">
      </div>
      <div class="vault-create-field">
        <label class="vault-create-label" for="vault-create-location">Location</label>
        <div class="vault-create-row">
          <input id="vault-create-location" class="vault-create-input vault-create-path" type="text" readonly>
          <button type="button" class="vault-create-browse">Browse\u2026</button>
        </div>
      </div>
      <div class="vault-create-preview"></div>
      <div class="vault-create-error" role="alert"></div>
      <div class="vault-create-actions">
        <button type="button" class="vault-create-cancel">Cancel</button>
        <button type="button" class="mod-cta vault-picker-create vault-create-submit">Create</button>
      </div>`;
    overlay.appendChild(dialog);
    picker.appendChild(overlay);

    const nameInput = dialog.querySelector<HTMLInputElement>("#vault-create-name")!;
    const locationInput = dialog.querySelector<HTMLInputElement>("#vault-create-location")!;
    const browseBtn = dialog.querySelector<HTMLButtonElement>(".vault-create-browse")!;
    const cancelBtn = dialog.querySelector<HTMLButtonElement>(".vault-create-cancel")!;
    const submitBtn = dialog.querySelector<HTMLButtonElement>(".vault-create-submit")!;
    const preview = dialog.querySelector<HTMLElement>(".vault-create-preview")!;
    const errorEl = dialog.querySelector<HTMLElement>(".vault-create-error")!;
    let parent = "";
    let home = "";
    let busy = false;
    let serverError = "";
    const shorten = (p: string) => (home && (p === home || p.startsWith(home + "/")) ? "~" + p.slice(home.length) : p);

    const refresh = () => {
      const problem = vaultNameProblem(nameInput.value);
      const shownParent = shorten(parent);
      preview.textContent = parent && !problem ? `Will create: ${shownParent.replace(/\/$/, "")}/${nameInput.value.trim()}` : "";
      const message = problem ? vaultNameMessage(problem) : serverError;
      errorEl.textContent = message;
      errorEl.hidden = !message;
      nameInput.setAttribute("aria-invalid", problem || serverError ? "true" : "false");
      submitBtn.disabled = busy || !!problem || !parent;
    };
    const close = () => {
      overlay.remove();
      opener.focus();
    };
    const submit = async () => {
      if (submitBtn.disabled) return;
      busy = true;
      serverError = "";
      refresh();
      try {
        const created = await support.createVault({ parent, name: nameInput.value.trim() });
        overlay.remove();
        await onCreated(created);
      } catch (error) {
        busy = false;
        serverError = ipcErrorMessage(error, "Unable to create the vault");
        refresh();
        nameInput.focus();
      }
    };

    nameInput.addEventListener("input", () => { serverError = ""; refresh(); });
    browseBtn.addEventListener("click", async () => {
      try {
        const chosen = await support.chooseParentFolder(parent || undefined);
        if (chosen) { parent = chosen; serverError = ""; locationInput.value = shorten(parent); locationInput.title = parent; refresh(); }
      } catch (error) {
        serverError = error instanceof Error ? error.message : "Unable to choose a folder";
        refresh();
      }
    });
    cancelBtn.addEventListener("click", close);
    submitBtn.addEventListener("click", () => { void submit(); });
    overlay.addEventListener("mousedown", (event) => { if (event.target === overlay) close(); });
    overlay.addEventListener("keydown", (event) => {
      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); close(); return; }
      if (event.key === "Enter" && event.target === nameInput) { event.preventDefault(); void submit(); return; }
      if (event.key === "Tab") {
        const focusables = [nameInput, browseBtn, cancelBtn, submitBtn].filter((el) => !el.disabled);
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement;
        if (event.shiftKey && (active === first || !dialog.contains(active))) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && (active === last || !dialog.contains(active))) { event.preventDefault(); first.focus(); }
      }
    });

    refresh();
    nameInput.focus();
    nameInput.select();
    void support.getDefaultLocation().then((location) => {
      if (!overlay.isConnected) return;
      parent = location.path;
      home = location.home;
      locationInput.value = shorten(parent);
      locationInput.title = parent;
      refresh();
    }, (error) => {
      serverError = error instanceof Error ? error.message : "Unable to find a default location";
      refresh();
    });
  }

  /**
   * Hub entry point for packs: resolve the pack (native picker, a path main listed, or a dropped file),
   * inspect it (nothing is written) and show the consent screen. Errors surface as readable text.
   */
  private async showCreateFromPack(
    host: HTMLElement,
    opener: HTMLElement,
    source: VaultHubPackSource,
    packSupport: NonNullable<HostServices["vaultRegistry"]["vaultPackSupport"]>,
    createSupport: NonNullable<HostServices["vaultRegistry"]["createVaultSupport"]>,
    onCreated: (vaultPath: string) => Promise<void>,
  ): Promise<void> {
    try {
      let offer: VaultPackOffer;
      if (source.kind === "pick") {
        const packPath = await packSupport.choose();
        if (!packPath) return;
        offer = await packSupport.inspect(packPath);
      } else if (source.kind === "path") {
        offer = await packSupport.inspect(source.path);
      } else {
        offer = await packSupport.inspectDropped(packSupport.pathForFile(source.file));
      }
      this.showVaultPackConsent(host, packSupport, createSupport, offer, opener, onCreated);
    } catch (error) {
      throw new Error(ipcErrorMessage(error, "Unable to read that vault pack"));
    }
  }

  /**
   * ADR 0050 consent screen. Everything shown comes from the validated pack
   * (untrusted text, so it is only ever assigned via textContent). Cancel
   * discards the inspected pack; nothing has been written to disk until Create.
   */
  private showVaultPackConsent(
    picker: HTMLElement,
    packSupport: NonNullable<HostServices["vaultRegistry"]["vaultPackSupport"]>,
    createSupport: NonNullable<HostServices["vaultRegistry"]["createVaultSupport"]>,
    offer: VaultPackOffer,
    opener: HTMLElement,
    onCreated: (vaultPath: string) => Promise<void>,
  ): void {
    picker.querySelector(".vault-pack-overlay")?.remove();
    const { summary } = offer;
    const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] => {
      const node = document.createElement(tag);
      if (className) node.className = className;
      if (text !== undefined) node.textContent = text;
      return node;
    };
    const overlay = el("div", "vault-create-overlay vault-pack-overlay");
    const dialog = el("div", "vault-create-modal vault-pack-modal");
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-modal", "true");
    dialog.setAttribute("aria-labelledby", "vault-pack-title");
    const title = el("h2", "vault-create-title", "Create vault from pack");
    title.id = "vault-pack-title";
    dialog.append(el("div", "vault-create-accent"), title);

    const meta = el("div", "vault-pack-meta");
    meta.append(el("div", "vault-pack-name", summary.name), el("div", "vault-pack-version", `Version ${summary.version}`));
    if (summary.description) meta.append(el("div", "vault-pack-description", summary.description));
    meta.append(el("div", "vault-pack-count", `${summary.fileCount} ${summary.fileCount === 1 ? "file" : "files"} will be added`));
    dialog.append(meta);

    if (summary.plugins.length) {
      const warning = el("div", "vault-pack-warning", "Plugins run with full access to your computer, like any app you install. Only continue if you trust the source of this pack.");
      warning.setAttribute("role", "note");
      const pluginList = el("ul", "vault-pack-plugins");
      for (const plugin of summary.plugins) {
        const item = renderVaultPackPlugin((tag, className, text) => el(tag, className, text), plugin);
        pluginList.append(item);
      }
      dialog.append(el("div", "vault-create-label", `Plugins (${summary.plugins.length})`), pluginList, warning);
    }

    const nameField = el("div", "vault-create-field");
    const nameLabel = el("label", "vault-create-label", "Vault name");
    const nameInput = el("input", "vault-create-input");
    nameInput.id = "vault-pack-name-input";
    nameLabel.htmlFor = nameInput.id;
    nameInput.type = "text";
    nameInput.spellcheck = false;
    nameInput.autocomplete = "off";
    nameInput.value = summary.name.replace(/[/\\:\0]/g, "-").trim().slice(0, 100) || "My vault";
    nameField.append(nameLabel, nameInput);
    const locationField = el("div", "vault-create-field");
    const locationLabel = el("label", "vault-create-label", "Location");
    const row = el("div", "vault-create-row");
    const locationInput = el("input", "vault-create-input vault-create-path");
    locationInput.id = "vault-pack-location";
    locationLabel.htmlFor = locationInput.id;
    locationInput.type = "text";
    locationInput.readOnly = true;
    const browseBtn = el("button", undefined, "Browse\u2026");
    browseBtn.type = "button";
    browseBtn.className = "vault-create-browse";
    row.append(locationInput, browseBtn);
    locationField.append(locationLabel, row);
    const errorEl = el("div", "vault-create-error");
    errorEl.setAttribute("role", "alert");
    errorEl.hidden = true;
    const actions = el("div", "vault-create-actions");
    const cancelBtn = el("button", "vault-create-cancel", "Cancel");
    cancelBtn.type = "button";
    const submitBtn = el("button", "mod-cta vault-picker-create vault-create-submit", "Create vault");
    submitBtn.type = "button";
    actions.append(cancelBtn, submitBtn);
    dialog.append(nameField, locationField, errorEl, actions);
    overlay.append(dialog);
    picker.append(overlay);

    let parent = "";
    let busy = false;
    let serverError = "";
    const refresh = () => {
      const problem = vaultNameProblem(nameInput.value);
      const message = problem ? vaultNameMessage(problem) : serverError;
      errorEl.textContent = message;
      errorEl.hidden = !message;
      nameInput.setAttribute("aria-invalid", message ? "true" : "false");
      submitBtn.disabled = busy || !!problem || !parent;
    };
    const decline = () => {
      void packSupport.discard(offer.token).catch(() => {});
      overlay.remove();
      if (opener.isConnected) opener.focus();
    };
    const submit = async () => {
      if (submitBtn.disabled) return;
      busy = true;
      serverError = "";
      refresh();
      try {
        const created = await packSupport.create({ token: offer.token, parent, name: nameInput.value.trim() });
        // Keep the (busy) dialog up while the hub opens the new vault; the hub fades away with it.
        await onCreated(created);
        overlay.remove();
      } catch (error) {
        busy = false;
        serverError = ipcErrorMessage(error, "Unable to create the vault");
        refresh();
      }
    };
    nameInput.addEventListener("input", () => { serverError = ""; refresh(); });
    browseBtn.addEventListener("click", async () => {
      try {
        const chosen = await createSupport.chooseParentFolder(parent || undefined);
        if (chosen) { parent = chosen; serverError = ""; locationInput.value = parent; locationInput.title = parent; refresh(); }
      } catch (error) {
        serverError = error instanceof Error ? error.message : "Unable to choose a folder";
        refresh();
      }
    });
    cancelBtn.addEventListener("click", decline);
    submitBtn.addEventListener("click", () => { void submit(); });
    overlay.addEventListener("mousedown", (event) => { if (event.target === overlay) decline(); });
    overlay.addEventListener("keydown", (event) => {
      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); decline(); return; }
      if (event.key === "Enter" && event.target === nameInput) { event.preventDefault(); void submit(); }
    });
    refresh();
    cancelBtn.focus();
    void createSupport.getDefaultLocation().then((location) => {
      if (!overlay.isConnected) return;
      parent = location.path;
      locationInput.value = parent;
      locationInput.title = parent;
      refresh();
    }, (error) => {
      serverError = error instanceof Error ? error.message : "Unable to find a default location";
      refresh();
    });
  }

  private async openVault(path: string, rootEl: HTMLElement) {
    return measureOperation("startup-open-vault", () => this.openVaultMeasured(path, rootEl));
  }

  private async openVaultMeasured(path: string, rootEl: HTMLElement) {
    await this.sync.cancel();
    try {
      await this.vault.open(path);
    } catch (err) {
      console.error(err);
      if (err instanceof VaultAccessError) {
        this.showVaultAccessError(rootEl, err);
        return;
      }
      const recents = await this.host.vaultRegistry.getRecentVaults();
      this.showVaultPicker(rootEl, recents, err);
      return;
    }
    await this.propertyTypes.load(this.host.config).catch(() => this.notify("Could not load property types. Type changes are unavailable."));
    const saved = (await this.host.config.read("app")) as Partial<AppSettings> | null;
    await this.commands.loadHotkeys();
    if (saved) {
      this.settings = {
        ...this.settings,
        ...saved,
        theme: normalizeThemeSetting(saved.theme, this.settings.theme),
        readableLineLength: typeof saved.readableLineLength === "boolean" ? saved.readableLineLength : this.settings.readableLineLength,
        baseFontSize: typeof saved.baseFontSize === "number" && Number.isFinite(saved.baseFontSize) && saved.baseFontSize > 0
          ? saved.baseFontSize
          : this.settings.baseFontSize,
        foldIndent: typeof saved.foldIndent === "boolean" ? saved.foldIndent : this.settings.foldIndent,
        foldHeading: typeof saved.foldHeading === "boolean" ? saved.foldHeading : this.settings.foldHeading,
        showLineNumber: typeof saved.showLineNumber === "boolean" ? saved.showLineNumber : this.settings.showLineNumber,
        webViewer: this.webViewer.options,
        audioRecorderEnabled: saved.audioRecorderEnabled === true,
        formatConverterEnabled: saved.formatConverterEnabled === true,
        slashCommandsEnabled: saved.slashCommandsEnabled !== false,
        slidesEnabled: saved.slidesEnabled === true,
        icloudSyncEnabled: saved.icloudSyncEnabled === true,
        compassSyncEnabled: saved.compassSyncEnabled === true,
        footnotesEnabled: saved.footnotesEnabled === true,
        // Always re-resolved (never trusted verbatim) — a hand-edited or
        // stale config could carry 0/negative/non-numeric/huge values, and
        // this is the one place raw disk content becomes a validated setting.
        metadataScanCapBytes: resolveMetadataScanCapBytes(saved.metadataScanCapBytes),
      };
    }
    // This vault's resolved cap must be in place before metadataCache.initialize()
    // runs below (see setScanCapBytes's doc comment) — set it immediately after
    // the settings merge rather than deferring to when the Advanced tab renders.
    this.metadataCache.setScanCapBytes(this.settings.metadataScanCapBytes);

    // Loaded before pluginManager.initialize() so the internalPlugins compat
    // shim (installObsidianAppCompat in api/obsidian.ts) has settings ready
    // before any hosted plugin (e.g. Calendar) can query "daily-notes".
    await this.dailyNotes.load();
    await this.templates.load();
    await this.uniqueNotes.load();
    await this.noteComposer.load();
    this.syncUniqueNoteRibbon();
    await this.webViewer.load(saved?.webViewer);

    // Same shape as daily-notes above: read the persisted Bookmarks tree
    // before registerCommands()/pluginManager.initialize() so both see the
    // real in-memory model rather than the empty-root default.
    const savedBookmarks = await this.host.config.read("bookmarks");
    this.bookmarksRoot = normalizeBookmarksRoot(savedBookmarks);

    rootEl.innerHTML = "";
    const shell = document.createElement("div");
    shell.className = "app-shell";
    rootEl.appendChild(shell);

    const main = document.createElement("div");
    main.className = "app-main";
    shell.appendChild(main);

    const ribbon = document.createElement("div");
    ribbon.className = "workspace-ribbon mod-left";
    ribbon.setAttribute("aria-label", "Ribbon");
    this.ribbonActionsEl = document.createElement("div");
    this.ribbonActionsEl.className = "workspace-ribbon-actions";
    const createCanvasButton = document.createElement("button");
    createCanvasButton.type = "button";
    createCanvasButton.className = "side-dock-ribbon-action";
    createCanvasButton.title = "Create new canvas";
    createCanvasButton.setAttribute("aria-label", "Create new canvas");
    setIcon(createCanvasButton, "layout-dashboard");
    createCanvasButton.addEventListener("click", () => {
      const activeFile = this.workspace.getActiveFile();
      void this.createNewCanvas(activeFile?.parent ?? "");
    });
    this.ribbonActionsEl.appendChild(createCanvasButton);
    const uniqueNoteButton = document.createElement("button");
    uniqueNoteButton.type = "button";
    uniqueNoteButton.className = "side-dock-ribbon-action";
    uniqueNoteButton.title = "Create new unique note";
    uniqueNoteButton.setAttribute("aria-label", "Create new unique note");
    setIcon(uniqueNoteButton, "file-stack");
    uniqueNoteButton.addEventListener("click", () => void this.createUniqueNote());
    this.ribbonActionsEl.appendChild(uniqueNoteButton);
    this.uniqueNoteRibbonEl = uniqueNoteButton;
    this.syncUniqueNoteRibbon();
    const ribbonBottom = document.createElement("div");
    ribbonBottom.className = "workspace-ribbon-bottom";
    const settingsButton = document.createElement("button");
    settingsButton.type = "button";
    settingsButton.className = "side-dock-ribbon-action";
    settingsButton.title = "Open settings";
    settingsButton.setAttribute("aria-label", "Open settings");
    setIcon(settingsButton, "settings");
    settingsButton.addEventListener("click", () => this.setting.open());
    const manageVaultsButton = document.createElement("button");
    manageVaultsButton.type = "button";
    manageVaultsButton.className = "side-dock-ribbon-action";
    manageVaultsButton.title = "Manage vaults";
    manageVaultsButton.setAttribute("aria-label", "Manage vaults");
    setIcon(manageVaultsButton, "vault");
    manageVaultsButton.addEventListener("click", () => void this.openManageVaults());
    ribbonBottom.append(manageVaultsButton, settingsButton);
    ribbon.append(this.ribbonActionsEl, ribbonBottom);
    main.appendChild(ribbon);

    this.workspace = new Workspace(this, main);
    const syncWorkspace = this.workspace;
    const syncGuards = new Set<string>(); let previousInert = false; let syncDisposed = false;
    const staleViews = new Map<HTMLElement, { original: boolean; count: number }>();
    // Focus-only eligibility expires independently of host waiter/guard timing.
    const focusLifetimeMs = 4000;
    let focusEpoch: { receipt: BaseSyncFocusReceipt; leaf: WorkspaceLeaf; view: BaseView; expires: number; cleanup(): void } | undefined;
    const discardFocus = () => { const epoch = focusEpoch; focusEpoch = undefined; epoch?.receipt.discard(); epoch?.cleanup(); };
    const captureFocus = () => {
      discardFocus();
      const leaf = syncWorkspace.activeLeaf, view = leaf?.view;
      if (!leaf || !(view instanceof BaseView)) return;
      const receipt: BaseSyncFocusReceipt | null = view.captureSyncGuardFocus(() => focusEpoch?.receipt === receipt && syncGuards.size > 0 && document.body.inert && view.containerEl.inert && !syncDisposed);
      if (!receipt) return;
      const superseded = () => discardFocus();
      const focus = (event: FocusEvent) => { if (event.target !== receipt.input && event.target !== document.body) discardFocus(); };
      const intent = (event: Event) => { if (event.target !== receipt.input || (event as KeyboardEvent).key === "Tab") discardFocus(); };
      const hidden = () => { if (document.hidden) discardFocus(); };
      const changed = () => { if (this.workspace !== syncWorkspace || syncWorkspace.activeLeaf !== leaf || leaf.view !== view) discardFocus(); };
      const leafRef = syncWorkspace.on("active-leaf-change", changed);
      const layoutRef = syncWorkspace.on("layout-change", changed);
      document.addEventListener("focusin", focus, true);
      document.addEventListener("pointerdown", intent, true);
      document.addEventListener("keydown", intent, true);
      document.addEventListener("visibilitychange", hidden, true);
      window.addEventListener("blur", superseded);
      const timer = setTimeout(discardFocus, focusLifetimeMs);
      focusEpoch = { receipt, leaf, view, expires: performance.now() + focusLifetimeMs, cleanup: () => {
        clearTimeout(timer);
        document.removeEventListener("focusin", focus, true);
        document.removeEventListener("pointerdown", intent, true);
        document.removeEventListener("keydown", intent, true);
        document.removeEventListener("visibilitychange", hidden, true);
        window.removeEventListener("blur", superseded);
        if (leafRef) syncWorkspace.offref(leafRef);
        if (layoutRef) syncWorkspace.offref(layoutRef);
      } };
    };
    const finishGuard = (token: string) => {
      if (!syncGuards.delete(token)) return;
      this.comments.releaseMutationHold(token); syncWorkspace.releaseAutosaveHold(token);
      if (syncGuards.size) return;
      if (this.workspace !== syncWorkspace) { discardFocus(); return; }
      document.body.inert = previousInert;
      const epoch = focusEpoch;
      if (!epoch) return;
      const eligible = () => focusEpoch === epoch && !syncDisposed && !syncGuards.size && !staleViews.size && this.workspace === syncWorkspace && syncWorkspace.activeLeaf === epoch.leaf && epoch.leaf.view === epoch.view && performance.now() < epoch.expires;
      if (!eligible()) { discardFocus(); return; }
      void epoch.receipt.restore(eligible).finally(() => { if (focusEpoch === epoch) discardFocus(); }).catch(() => {});
    };
    const stopPrepare = this.host.syncSafety?.onPrepare(async (token, relative) => {
      if (syncDisposed || this.workspace !== syncWorkspace) return "Vault window changed";
      if (!syncGuards.size) { previousInert = document.body.inert; captureFocus(); }
      syncGuards.add(token); document.body.inert = true;
      await this.comments.holdMutations(token);
      if (!syncGuards.has(token) || syncDisposed || this.workspace !== syncWorkspace) return "Editor guard was released";
      if (!await syncWorkspace.holdAutosave(token) || syncDisposed || this.workspace !== syncWorkspace) return "Editor guard was released";
      let reason: string | null = null;
      for (const leaf of this.workspace.getLeavesOfType("markdown")) {
        const view = leaf.view;
        if (view instanceof MarkdownView && view.file && (view.file.path === relative || view.file.path.startsWith(relative + "/")) && view.hasUnacknowledgedChanges()) reason = "Unsaved editor changes block incoming sync";
      }
      for (const leaf of this.workspace.getLeavesOfType("canvas")) {
        const view = leaf.view;
        if (view instanceof CanvasView && view.file && (view.file.path === relative || view.file.path.startsWith(relative + "/")) && view.hasUnacknowledgedChanges()) reason = "Unsaved Canvas changes block incoming sync";
      }
      for (const leaf of this.workspace.getLeavesOfType("base")) if (leaf.view instanceof BaseView && await leaf.view.getDirtySourceConflict(relative, true)) reason = "Unsaved Base changes block incoming sync";
      return reason;
    });
    // Stale writers stay read-only until a refresh has REALLY completed: the views are made inert, and the inert state is only
    // lifted by `recover`, which performReconcile runs after a successful refresh (or the user's Retry). Both a failed and a
    // merely slow refresh take this path; only a failed one fails the sync.
    const holdStale = (token: string) => {
      discardFocus();
      const elements: HTMLElement[] = [];
      syncWorkspace.iterateLeaves(leaf => { if (leaf.view) {
        const element = leaf.view.containerEl, held = staleViews.get(element) ?? { original: element.inert, count: 0 };
        held.count++; staleViews.set(element, held); elements.push(element); element.inert = true;
      } });
      const recover = () => {
        this.syncRefreshRecoveries.delete(recover); this.hostDisposers.delete(recover);
        for (const element of elements) { const held = staleViews.get(element); if (held && --held.count === 0) { element.inert = held.original; staleViews.delete(element); } }
        finishGuard(token);
      };
      this.syncRefreshRecoveries.add(recover);
      this.hostDisposers.add(recover);
      document.body.inert = previousInert;
    };
    const postApply = new PostApplyRefresh({
      hasFile: path => this.vault.getFileByPath(path) !== null, hasFolder: path => this.vault.getFolderByPath(path) !== null,
      refreshChanges: changes => this.performReconcile(this.reconcileGeneration, changes),
      refreshAll: () => this.reconcileVault("manual"),
      fullInFlight: () => this.reconcileInFlight, successCount: () => this.successfulReconciles,
      reloadPortableSettings: () => this.reloadPortableSettings(),
      holdStale, finishGuard,
      assertLive: () => { if (syncDisposed || this.workspace !== syncWorkspace) throw new Error("Vault window changed"); },
    });
    const stopRelease = this.host.syncSafety?.onRelease(async (token, outcome) => { if (syncGuards.has(token)) await postApply.release(token, outcome); });
    this.hostDisposers.add(() => { syncDisposed = true; discardFocus(); stopPrepare?.(); stopRelease?.(); for (const token of [...syncGuards]) finishGuard(token); });
    this.statusBar = new StatusBar(this, shell);
    const mobileNavigation = this.createMobileNavigation();
    mobileNavigation.inert = true;
    mobileNavigation.setAttribute("aria-busy", "true");
    shell.appendChild(mobileNavigation);
    this.trackMobileVisualViewport();

    // Sidebar views
    this.workspace.leftSidebar.addView(new FileExplorerView(this));
    this.workspace.leftSidebar.addView(new SearchView(this));
    this.excludedFiles = new ExcludedFiles(this.host.deviceState, this.vault.root);
    this.workspace.rightSidebar.addView(new BacklinksView(this));
    this.workspace.rightSidebar.addView(new OutgoingLinksView(this));
    this.workspace.rightSidebar.addView(new FilePropertiesView(this));
    this.workspace.rightSidebar.addView(new OutlineView(this));
    this.workspace.rightSidebar.addView(new TagPaneView(this));
    this.commentsView = new CommentsView(this);
    this.workspace.rightSidebar.addView(this.commentsView);

    // Bookmarks is a real plugin-facing ItemView (unlike the other built-ins
    // above, which draw their own .sidebar-view-header) so it needs a
    // WorkspaceLeaf before it can be constructed. leftSidebar.addView(view)
    // builds that leaf itself internally *after* the view already exists,
    // so it can't be used here; leftSidebar.addLeaf() + leaf.setView(view)
    // gets the leaf first, matching what ItemView's constructor needs.
    //
    // Imported dynamically (not at the top of this file) to break an
    // init-time module cycle: api/obsidian.ts re-exports `App` from this
    // module, so importing the plugin shim eagerly evaluates app.ts; a static
    // `import { BookmarksView }` here would pull views/bookmarks-view.ts —
    // whose `class BookmarksView extends ItemView` needs ItemView — back into
    // that eval before api/obsidian.ts has defined ItemView (leaving it
    // `undefined`). Deferring the import to boot lets ItemView exist first.
    const { BookmarksView } = await import("./views/bookmarks-view");
    // Bypassing `addView` also bypasses the built-in registration it performs,
    // so do it explicitly — otherwise a persisted "bookmarks" leaf would be
    // restored as a deferred placeholder *next to* the real one.
    this.workspace.registerBuiltinViewType("bookmarks");
    const bookmarksLeaf = this.workspace.leftSidebar.addLeaf();
    await bookmarksLeaf.setView(new BookmarksView(bookmarksLeaf));

    // Obsidian Web Viewer compat: viewType "webviewer" + { url } state, so
    // any hosted plugin targeting that view type (e.g. Threads'
    // obsidian_open_url) opens a tab here too. Must be registered before
    // restoreWorkspaceLayout() below, which resolves saved leaves by type.
    await this.applyWebViewerLifecycle();
    // Register on all platforms: unavailable external identities restore honestly
    // instead of being interpreted as vault file paths.
    this.workspace.registerViewFactory("geode-external-source", (leaf) => new ExternalSourceView(this, leaf));
    if (this.host.capabilities.artifacts) {
      this.workspace.registerViewFactory("geode-artifact", (leaf) => new ArtifactView(this, leaf));
    }

    // Graph and Bases tabs are normally constructed directly (`openGraphView`,
    // `openFile` for `.base`), but restore resolves every saved leaf through
    // the factory map — without these two, an open Graph or Bases tab was
    // silently dropped on relaunch. `BaseView.getState()/setState()` carry the
    // `.base` file path across the restart; `GraphView` is stateless.
    this.workspace.registerViewFactory("graph", () => new GraphView(this));
    this.workspace.registerViewFactory("base", () => new BaseView(this));
    // Obsidian parity: `setViewState({ type: "canvas", state: { file } })` (and
    // a plugin's `host.openView`) must open a board. `CanvasView.setState`
    // loads the file; `openFile` keeps constructing the view directly.
    this.workspace.registerViewFactory("canvas", () => new CanvasView(this));

    // Internal plugins: features Geode ships that go through the *public*
    // plugin API rather than being hardcoded into the renderer. Mermaid is
    // the first, registering a ```mermaid code-block processor exactly as a
    // community plugin would. Geode has no core-plugin registry yet, so this
    // is a direct instantiation; a registry would slot in here.
    // Reopening a vault re-runs this method, so drop the previous instance's
    // registrations rather than leaking them.
    this.mermaidPlugin?.unload();
    this.mermaidPlugin = new MermaidPlugin(this);
    this.mermaidPlugin.load();
    this.pdfPlugin?.unload();
    this.pdfPlugin = new PdfPlugin(this);
    this.pdfPlugin.load();

    // Onboarding checklist (see internal-plugins/onboarding). Awaited so that
    // persisted state is loaded and `app.onboarding` is live before any vault
    // plugin's onload() runs in PluginManager.initialize() below.
    this.onboarding?.unload();
    this.onboarding = new OnboardingPlugin(this);
    this.onboarding.load();
    await this.onboarding.ready;

    this.syncAudioRecorderPlugin();
    this.syncFormatConverterPlugin();
    this.syncSlashCommandsPlugin();
    this.syncSlidesPlugin();
    this.syncIcloudSyncPlugin();
    this.syncCompassSyncPlugin();
    await this.syncFootnotesPlugin();
    this.syncNoteComposerPlugin();
    // Built-in sync provider for the hub the headless `geode-wiki sync` uses (directory or ssh). Registered per
    // opened vault, like a plugin-provided one: its saved binding restores here and syncing resumes on its own.
    await this.hubSyncUnregister?.(); this.hubSyncUnregister = undefined; this.hubSyncProvider = undefined;
    // Folder and ssh hubs need the desktop main process (`host.hubSync`); the HTTPS hub only needs a WebSocket and secure storage, so
    // it is what a phone can use once its host provides `syncSafety` (guarded apply) and `secrets.app` (Keychain).
    if (this.host.syncSafety && (this.host.hubSync || typeof WebSocket === "function")) {
      const appSecrets = this.host.secrets.app;
      const secrets = appSecrets ? { available: this.host.secrets.appAvailable ?? this.host.secrets.available, get: (key: string) => appSecrets.get(key), set: (key: string, value: string) => appSecrets.set(key, value), remove: (key: string) => appSecrets.remove(key) } : undefined;
      const provider = new HubSyncProvider(this.host.hubSync, this.host.deviceState, () => this.vault.root, { ...(secrets ? { secrets } : {}), policy: () => this.getSyncPolicy() });
      this.hubSyncProvider = provider; this.hubSyncUnregister = this.sync.register("geode", provider);
    }
    this.registerActions();
    this.registerCommands();
    this.hostDisposers.add(this.commands.attach(document, (event) => this.keymap.handleKeydown(event)));
    this.attachGuestHotkeyBridge();
    this.applySettings();
    // Apply the selected built-in or vault-owned theme.
    this.themeManager.apply(this.settings.cssTheme);

    this.pluginManager = new PluginManager(this);
    this.setupLaunchSequence(path);
    this.onboarding.attachPluginManager(this.pluginManager);
    // Queued until flushLayoutReady() (after layout restore), so a restored
    // checklist pane is seen and not duplicated. No-op under GEODE_HEADLESS.
    // Desktop only: on mobile/browser the sidebar is a drawer and opening the
    // checklist (which persists state) at launch would be intrusive; users can
    // still run "Onboarding: Open checklist".
    const onboardingForLaunch = this.onboarding;
    if (this.host.runtime.runtime === "electron") {
      this.workspace.onLayoutReady(() => void onboardingForLaunch.autoOpenIfOutstanding());
    }
    // Built-in steps (plugin updates) run BEFORE any plugin is loaded, so an
    // update is a plain on-disk install: nothing live to kill or hot-reload.
    await this.runLaunchPhase("before-plugins");
    try {
      await measureOperation("startup-plugins", () => this.pluginManager.initialize());
      // Plugins registered their steps in onload(); the launch screen stays up until they finish.
      await this.runLaunchPhase("after-plugins");
    } finally {
      this.finishLaunchSequence();
    }
    if (this.pluginManager.isRecoveryMode()) this.showCrashRecoveryBanner(shell);

    // Restore the saved workspace layout (tabs + docked plugin panes) now
    // that plugin view factories are registered; fall back to an empty tab.
    await measureOperation("startup-layout-restore", () => this.restoreWorkspaceLayout());

    // Any leaf still holding a placeholder must be hydrated BEFORE
    // flushLayoutReady() below. The standard plugin idiom is
    // `if (getLeavesOfType(VIEW).length) return;` — a DeferredView satisfies
    // that check, so a plugin whose onLayoutReady runs while its pane is still
    // deferred would skip opening its view and leave a dead placeholder for
    // the whole session. registerViewFactory also hydrates fire-and-forget,
    // but only this awaited pass guarantees the ordering.
    await measureOperation("startup-deferred-hydrate", () =>
      this.workspace.hydrateDeferredLeaves()
    );

    // Subscribe to layout changes BEFORE firing onLayoutReady, so that the
    // initial layout — including panes a plugin opens in its onLayoutReady
    // callback — is captured by the debounced save (restore itself is guarded
    // by restoringLayout, so nothing saves mid-restore).
    const scheduleSave = () => this.scheduleSaveLayout();
    this.workspace.on("layout-change", scheduleSave);
    this.workspace.on("active-leaf-change", scheduleSave);
    this.workspace.on("file-open", scheduleSave);

    // Advisory sync-conflict banners are reconciled across every open pane from
    // sync state, so a conflicted note is flagged in each pane showing it —
    // including reading mode — and nowhere else.
    const conflictBanners = new SyncConflictBannerController({
      views: () => {
        const views: MarkdownView[] = [];
        this.workspace.iterateLeaves((leaf) => {
          if (leaf.view instanceof MarkdownView) views.push(leaf.view);
        });
        return views;
      },
      conflicts: () => (this.sync.isAppendOnly() ? this.sync.getHistoryDetails()?.conflicts ?? [] : []),
      compare: (info) => this.openConflictComparison(info),
    });
    this.syncConflictBanners = conflictBanners;
    const refreshConflictBanners = () => {
      conflictBanners.refresh();
      // A comparison whose conflict has left sync state — resolved elsewhere,
      // provider unloaded, sync disconnected — has nothing left to read, so it
      // is dismissed rather than left showing a stale side-by-side.
      const open = this.openConflictModal;
      if (!open || open.isClosed) return;
      const live = this.sync.isAppendOnly() ? this.sync.getHistoryDetails()?.conflicts ?? [] : [];
      if (live.some((conflict) => conflict.entityId === open.entityId)) return;
      open.cancel();
      if (this.openConflictModal === open) this.openConflictModal = null;
    };
    this.workspace.on("layout-change", refreshConflictBanners);
    this.workspace.on("file-open", refreshConflictBanners);
    const stopSyncStatus = this.sync.on("status", refreshConflictBanners);
    this.hostDisposers.add(() => {
      stopSyncStatus();
      this.openConflictModal?.cancel();
      this.openConflictModal = null;
      conflictBanners.dispose();
      if (this.syncConflictBanners === conflictBanners) this.syncConflictBanners = null;
    });
    refreshConflictBanners();

    // Hydrate metadata from the persisted warm cache before layout-ready, but
    // never wait for the utility process's full vault reconciliation. On slow
    // or endpoint-protected filesystems that can take minutes. The utility's
    // authoritative result is merged incrementally after startup and emits a
    // later `resolved` event. Warm starts retain Obsidian-style metadata
    // availability for plugin onLayoutReady callbacks; cold starts are
    // progressively populated instead of holding the entire workspace hostage.
    await measureOperation("startup-metadata-warm", () => this.metadataCache.initialize());

    // Now that the layout is in place and warm metadata is available, fire plugins'
    // onLayoutReady callbacks — a plugin that opens its own view will find and
    // reuse the restored pane (via getLeavesOfType) instead of creating a
    // duplicate.
    measureOperation("startup-layout-ready", () => this.workspace.flushLayoutReady());

    // Persist the initial layout (restored + any onLayoutReady-opened panes).
    this.scheduleSaveLayout();

    // The shell renders before asynchronous layout/plugin startup finishes.
    // Keep primary mobile actions out of the hit-test/accessibility tree until
    // their target leaves exist, then place non-editing focus in the web view
    // so the first physical tap is an activation rather than a focus-only tap.
    mobileNavigation.inert = false;
    mobileNavigation.removeAttribute("aria-busy");
    if (document.body.classList.contains("is-mobile")) {
      mobileNavigation.querySelector<HTMLButtonElement>('[aria-label="Files"]')?.focus({ preventScroll: true });
    }

    // Auto-updates of tracked community items now happen in the launch
    // sequence (before plugins load); nothing hot-reloads a plugin mid-session.

    // Re-render open views when files change externally.
    //
    // This must compare against `view.getLastKnownText()` (last text this
    // view knows to be on disk), NOT `view.getText()` (live, in-progress
    // editor content). `MarkdownView.flush()` autosaves 1s after the last
    // keystroke and can be echoed by up to two "modify" events (a
    // synchronous one from `Vault.modify()` and a delayed one from the
    // main-process chokidar watcher — see `src/main/main.ts`). If the user
    // is still typing when that echo arrives, `getText()` legitimately
    // differs from what was just saved, which this handler used to
    // misdiagnose as an external change and respond to with a full
    // `setFile()` → editor teardown/rebuild — the visible "document
    // disappears then re-renders" flicker, which also dropped any
    // keystrokes typed after the autosave snapshot. Comparing disk content
    // against the last-known-saved text instead is immune to duplicate/
    // delayed echoes and only fires `setFile()` for genuine external edits.
    // Mirrors `BaseView.reloadIfChangedExternally()` (`base-view.ts`) —
    // don't "simplify" this back to comparing live editor text.
    this.vault.on("modify", (file: TFile) => {
      if (this.suppressReconcileModify.delete(file.path)) return;
      void this.handleExternalModify(file);
    });
    this.hostDisposers.add(this.host.runtime.onForeground(() => void this.reconcileVault("foreground")));
    await this.restoreConflictRecovery();
    if (this.vault.needsInitialReconcile()) await this.reconcileVault("foreground");
  }

  private async restoreConflictRecovery(): Promise<void> {
    const vault = this.vault;
    const prefix = `geode:conflict-recovery:${encodeURIComponent(this.vault.root)}:`;
    for (const key of Object.keys(localStorage).filter((candidate) => candidate.startsWith(prefix))) {
      try {
        const record = localStorage.getItem(key);
        const recovery = JSON.parse(record ?? "null") as { vaultId?: string; path?: string; text?: string } | null;
        if (!record || recovery?.vaultId !== vault.root || !recovery.path || typeof recovery.text !== "string") continue;
        let leaf = this.workspace.findLeafForFile(recovery.path);
        if (!leaf) {
          const file = this.vault.getFileByPath(recovery.path);
          if (!file) continue;
          await this.openFile(file, false);
          leaf = this.workspace.findLeafForFile(recovery.path);
        }
        const view = leaf?.view;
        if (!(view instanceof MarkdownView)) continue;
        let externalText: string | null = null;
        try { externalText = await this.host.vaultFiles.read(recovery.path); } catch { /* provider deletion remains explicit */ }
        if (this.vault !== vault || leaf?.view !== view || view.file?.path !== recovery.path) continue;
        await view.restoreConflictRecovery(recovery.text, externalText);
        if (view.file) view.confirmDeviceRecovery(vault, view.file, recovery.path, recovery.text, key, record);
      } catch (error) {
        if (!(error instanceof SyntaxError) && !(error instanceof ScopeCancelled)) this.notify("Could not restore the local recovery presentation. Keep its stored record for retry.");
      }
    }
  }

  async reconcileVault(_reason: "foreground" | "manual"): Promise<void> {
    if (this.vaultSwitchInFlight) {
      await this.vaultSwitchInFlight;
      return;
    }
    if (this.reconcileInFlight) {
      // The running scan may have listed the vault before the change this request is about, so folding the request into it
      // would report a refresh that never saw that change. Queue exactly one more scan behind it; further requests share it.
      if (!this.reconcileFollowUp) {
        const generation = this.reconcileGeneration;
        this.reconcileFollowUp = this.reconcileInFlight.catch(() => undefined).then(() => {
          this.reconcileFollowUp = null;
          // The vault session was disposed or replaced while this waited: its refresh is no longer wanted.
          if (generation !== this.reconcileGeneration) return;
          return this.reconcileVault(_reason);
        });
      }
      return this.reconcileFollowUp;
    }
    const generation = this.reconcileGeneration;
    const operation = this.performReconcile(generation);
    const tracked = operation.finally(() => {
      if (this.reconcileInFlight === tracked) this.reconcileInFlight = null;
    });
    this.reconcileInFlight = tracked;
    return tracked;
  }

  private async performReconcile(generation: number, scoped?: ReconcileChange[]): Promise<void> {
    let didPause = false;
    let holdViewsForRetry = false;
    let manifestCommitted = false;
    let operation: VaultRefreshFailure["operation"] = "pause-autosave";
    let affectedPath: string | undefined;
    const preparedConflictPresentations: Array<() => void> = [];
    try {
      await this.workspace.pauseAutosave();
      didPause = true;
      operation = "scan";
      const result: Awaited<ReturnType<Vault["reconcile"]>> = scoped ? { status: "complete", changes: scoped } : await this.vault.reconcile();
      if (result.status !== "complete") {
        if (generation === this.reconcileGeneration) this.showReconcileState(result.status, result.failure ?? vaultRefreshFailure(result.errorCode));
        return;
      }
      if ((!scoped && !result.manifest) || generation !== this.reconcileGeneration) return;
      const publish: Array<() => void> = [];
      const refreshEditors: Array<() => void | Promise<void>> = [];
      for (let index = 0; index < result.changes.length; index += 1) {
        const change = result.changes[index];
        affectedPath = change.path;
        operation = "prepare-recovery";
        if (change.event === "modify") {
          const file = this.vault.getFileByPath(change.path);
          const view = file ? this.workspace.findLeafForFile(file.path)?.view : null;
          let baseSource: { view: BaseView; file: TFile; text: string } | null = null;
          for (const leaf of this.workspace.getLeavesOfType("base")) {
            if (!(leaf.view instanceof BaseView)) continue;
            const source = await leaf.view.getDirtySourceConflict(change.path);
            if (source) {
              baseSource = { view: leaf.view, ...source };
              break;
            }
          }
          const textBackedView = view instanceof MarkdownView || view instanceof BaseView || view instanceof CanvasView;
          operation = "read-file";
          const externalText = textBackedView || baseSource ? await this.host.vaultFiles.read(change.path) : undefined;
          operation = "prepare-recovery";
          if (baseSource && externalText !== undefined) {
            const conflictPath = buildConflictPath(
              change.path,
              formatConflictTimestamp(new Date()),
              (path) => this.vault.getAbstractFileByPath(path) !== null,
            );
            try {
              await this.vault.create(conflictPath, baseSource.text);
              const present = () => baseSource!.view.presentSourceConflict(conflictPath);
              preparedConflictPresentations.push(present);
              refreshEditors.push(present);
            } catch (writeError) {
              baseSource.view.presentSourceConflict(null, true);
              const recoveryKey = `geode:conflict-recovery:${encodeURIComponent(this.vault.root)}:${encodeURIComponent(baseSource.file.path)}`;
              try {
                localStorage.setItem(recoveryKey, JSON.stringify({ vaultId: this.vault.root, path: baseSource.file.path, text: baseSource.text }));
              } catch {
                // The live read-only edit remains the last recovery tier.
              }
              throw writeError;
            }
          }
          if (file && (view instanceof MarkdownView || view instanceof CanvasView) && view.file && externalText !== undefined &&
            hasExternalChange(externalText, view.getLastKnownText())) {
            if (view.hasUnacknowledgedChanges()) {
              const present = await this.prepareConflict(view, file, externalText, file.path);
              preparedConflictPresentations.push(present);
              refreshEditors.push(present);
            } else {
              refreshEditors.push(() => view.acceptExternalText(externalText));
            }
          } else if (view instanceof BaseView && externalText !== undefined) {
            try {
              operation = "refresh-editors";
              await view.acceptExternalText(externalText);
            } catch (error) {
              holdViewsForRetry = true;
              throw error;
            }
          }
          publish.push(() => {
            this.suppressReconcileModify.add(change.path);
            this.vault.applyReconcileChange(change, externalText);
          });
        } else if (change.event === "delete" || change.event === "delete-folder") {
          const prepared = await this.prepareExternalDelete(change.path, change.event === "delete-folder");
          preparedConflictPresentations.push(...prepared.conflicts);
          refreshEditors.push(...prepared.conflicts);
          refreshEditors.push(async () => { for (const leaf of prepared.cleanLeaves) await leaf.detach(); });
          publish.push(() => {
            this.vault.applyReconcileChange(change);
          });
        } else {
          publish.push(() => this.vault.applyReconcileChange(change));
        }
        if (index > 0 && index % 100 === 0) await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
      }
      if (generation !== this.reconcileGeneration) return;
      affectedPath = undefined;
      operation = "refresh-editors";
      try {
        for (const refresh of refreshEditors) { await refresh(); if (generation !== this.reconcileGeneration) return; }
      } catch (error) { holdViewsForRetry = true; throw error; }
      operation = "save-manifest";
      if (scoped) this.vault.acknowledgePaths(scoped.map(change => change.path));
      else await this.vault.commitReconcileManifest(result.manifest!);
      manifestCommitted = true;
      operation = "finish-refresh";
      this.clearReconcileState();
      for (const apply of publish) {
        try { apply(); } catch { /* Durable decisions must not be rolled back by view rendering. */ }
      }
      this.successfulReconciles++;
      for (const recover of [...this.syncRefreshRecoveries]) recover();
    } catch (error) {
      for (const present of preparedConflictPresentations) {
        try { present(); } catch { /* Preserve the remaining local editor state below. */ }
      }
      if (generation === this.reconcileGeneration) this.showReconcileState("unavailable", vaultRefreshFailure(error, operation, affectedPath), holdViewsForRetry, manifestCommitted);
    } finally {
      if (didPause && !holdViewsForRetry) this.workspace.resumeAutosave();
    }
  }

  private handleExternalModify(file: TFile, suppliedText?: string): Promise<void> {
    const existing = this.externalModifyInFlight.get(file.path);
    if (existing) return existing;
    const operation = this.processExternalModify(file, suppliedText).finally(() => {
      if (this.externalModifyInFlight.get(file.path) === operation) this.externalModifyInFlight.delete(file.path);
    });
    this.externalModifyInFlight.set(file.path, operation);
    return operation;
  }

  private async processExternalModify(file: TFile, suppliedText?: string): Promise<void> {
    const vault = this.vault;
    const leaf = this.workspace.findLeafForFile(file.path);
    const view = leaf?.view;
    if (!(view instanceof MarkdownView) || !view.file) return;
    let text = suppliedText;
    if (text === undefined) {
      while (true) {
        await view.waitForPendingSave();
        if (view.file?.path !== file.path) return;
        if (view.hasPendingSave()) continue;
        const known = view.getLastKnownText();
        text = await this.host.vaultFiles.read(file.path);
        if (view.file?.path !== file.path) return;
        // A later own save can overtake an earlier notification's read. Compare
        // only a read taken against the same saved snapshot, not stale bytes.
        if (!view.hasPendingSave() && known === view.getLastKnownText()) break;
      }
    }
    if (this.vault !== vault || leaf?.view !== view || view.file?.path !== file.path) return;
    if (!hasExternalChange(text, view.getLastKnownText())) return;
    if (!view.hasUnacknowledgedChanges()) {
      await view.acceptExternalText(text);
      return;
    }
    await this.preserveConflict(view, file, text, file.path);
  }

  /**
   * Opens the read-only comparison for one sync conflict. Both entry points —
   * the in-note banner and the Sync settings tab — go through here, so there is
   * a single dialog instance and a single resolution path.
   */
  openConflictComparison(info: { entityId: string; path: string }, onResolved?: () => void): void {
    this.openConflictModal?.cancel();
    const modal = new ConflictCompareModal(this, {
      entityId: info.entityId,
      path: info.path,
      sync: this.sync,
      settleLocalEdits: (path) => this.settleSyncConflictEdits(path),
      onResolved: () => {
        this.syncConflictBanners?.refresh();
        onResolved?.();
      },
    });
    this.openConflictModal = modal;
    modal.open();
  }

  /**
   * Lets ordinary autosave settle for a conflicted path, and refuses when open
   * panes still disagree. Resolution must never silently choose between dirty
   * buffers, so two panes holding unsaved edits is reported rather than guessed.
   */
  private async settleSyncConflictEdits(path: string): Promise<string | null> {
    const views: MarkdownView[] = [];
    this.workspace?.iterateLeaves((leaf) => {
      if (leaf.view instanceof MarkdownView && leaf.view.file?.path === path) views.push(leaf.view);
    });
    if (views.filter((view) => view.hasUnacknowledgedChanges()).length > 1) {
      return "More than one open pane has unsaved edits for this note. Save or close all but one before resolving.";
    }
    // A pane held read-only by external-edit recovery must not be flushed:
    // there `lastSavedText` is the provider text while the buffer holds the
    // local edit, and flush() has no read-only guard of its own, so settling
    // autosave here would write the local text over the provider file and
    // silently defeat the recovery safeguard.
    if (views.some((view) => view.isConflictReadOnly())) {
      return "This note is in external-edit recovery in an open pane. Resolve that banner first, then compare sync versions.";
    }
    for (const view of views) {
      await view.flush();
      await view.waitForPendingSave();
    }
    if (views.some((view) => view.hasPendingSave() || view.hasUnacknowledgedChanges())) {
      return "This note still has unsaved edits. Save or refresh it in every open pane before resolving.";
    }
    return null;
  }

  private async preserveConflict(
    view: MarkdownView,
    file: TFile,
    externalText: string | null,
    candidatePath: string,
  ): Promise<void> {
    const present = await this.prepareConflict(view, file, externalText, candidatePath);
    present();
  }

  private async prepareConflict(
    view: MarkdownView | CanvasView,
    file: TFile,
    externalText: string | null,
    candidatePath: string,
  ): Promise<() => void> {
    const vault = this.vault; const sourcePath = file.path;
    const localText = view.getText();
    const assertCurrent = () => { if (this.vault !== vault || view.file !== file || file.path !== sourcePath) throw new ScopeCancelled(); };
    const conflictPath = buildConflictPath(candidatePath, formatConflictTimestamp(new Date()), path => vault.getAbstractFileByPath(path) !== null);
    try {
      const copy = await vault.create(conflictPath, localText);
      return () => {
        assertCurrent(); view.presentConflict(externalText, conflictPath, false);
        if (view instanceof MarkdownView) view.confirmRecoveryCopy(vault, file, sourcePath, localText, copy);
      };
    } catch (writeError) {
      assertCurrent();
      const recoveryKey = `geode:conflict-recovery:${encodeURIComponent(vault.root)}:${encodeURIComponent(sourcePath)}`;
      view.presentConflict(externalText, null, true, "memory");
      try {
        const record = JSON.stringify({ vaultId: vault.root, path: sourcePath, text: localText });
        localStorage.setItem(recoveryKey, record);
        if (localStorage.getItem(recoveryKey) !== record) throw new Error("Device recovery could not be confirmed.");
        assertCurrent(); view.presentConflict(externalText, null, true, "device");
        if (view instanceof MarkdownView) view.confirmDeviceRecovery(vault, file, sourcePath, localText, recoveryKey, record);
      } catch (storageError) {
        throw new AggregateError([writeError, storageError], "Conflict copy and device recovery both failed");
      }
      throw writeError;
    }
  }

  private async prepareExternalDelete(path: string, folder: boolean): Promise<{
    cleanLeaves: WorkspaceLeaf[];
    conflicts: Array<() => void>;
  }> {
    const cleanLeaves: WorkspaceLeaf[] = [];
    const work: Array<Promise<() => void>> = [];
    this.workspace.iterateLeaves((leaf) => {
      const view = leaf.view;
      if (view instanceof BaseView) {
        if (view.file && (view.file.path === path || (folder && view.file.path.startsWith(`${path}/`)))) {
          cleanLeaves.push(leaf);
        }
        work.push((async () => {
          const source = await view.getDirtySourceConflict(path, folder);
          if (!source) return () => {};
          const candidatePath = folder ? source.file.name : source.file.path;
          const conflictPath = buildConflictPath(
            candidatePath,
            formatConflictTimestamp(new Date()),
            (candidate) => this.vault.getAbstractFileByPath(candidate) !== null,
          );
          try {
            await this.vault.create(conflictPath, source.text);
            return () => view.presentSourceConflict(conflictPath);
          } catch (writeError) {
            view.presentSourceConflict(null, true);
            const recoveryKey = `geode:conflict-recovery:${encodeURIComponent(this.vault.root)}:${encodeURIComponent(source.file.path)}`;
            try {
              localStorage.setItem(recoveryKey, JSON.stringify({ vaultId: this.vault.root, path: source.file.path, text: source.text }));
            } catch {
              // The live read-only Base edit remains the last recovery tier.
            }
            throw writeError;
          }
        })());
        return;
      }
      if (!(view instanceof MarkdownView || view instanceof CanvasView) || !view.file) return;
      if (view.file.path !== path && !(folder && view.file.path.startsWith(`${path}/`))) return;
      if (!view.hasUnacknowledgedChanges()) {
        cleanLeaves.push(leaf);
        return;
      }
      const candidate = folder ? view.file.name : view.file.path;
      work.push(this.prepareConflict(view, view.file, null, candidate));
    });
    return { cleanLeaves, conflicts: await Promise.all(work) };
  }

  private showReconcileState(status: string, failure: VaultRefreshFailure = vaultRefreshFailure(undefined), savesPaused = false, manifestCommitted = false): void {
    this.refreshDetailsModal?.close();
    let state = document.querySelector<HTMLElement>(".vault-reconcile-state");
    if (!state) {
      state = document.createElement("div");
      state.className = "vault-reconcile-state";
      state.setAttribute("role", "status");
      document.querySelector(".app-shell")?.prepend(state);
    }
    state.empty();
    const presentation = vaultRefreshPresentation(status, failure, { version: appVersion, savesPaused, manifestCommitted });
    const icon = document.createElement("span");
    icon.className = "vault-reconcile-icon";
    icon.textContent = "!";
    icon.setAttribute("aria-hidden", "true");
    const message = document.createElement("span");
    message.className = "vault-reconcile-message";
    message.textContent = presentation.banner;
    const retry = document.createElement("button");
    retry.type = "button";
    retry.textContent = "Retry";
    retry.addEventListener("click", () => void this.reconcileVault("manual"));
    const details = document.createElement("button");
    details.type = "button";
    details.textContent = "Details…";
    details.addEventListener("click", () => {
      if (this.refreshDetailsModal) return;
      this.refreshDetailsModal = new ErrorDetailsModal(this, { title: "Vault refresh couldn’t finish", ...presentation }, () => { this.refreshDetailsModal = null; });
      this.refreshDetailsModal.open();
    });
    const actions = document.createElement("div"); actions.className = "vault-reconcile-actions";
    actions.append(retry, details);
    state.append(icon, message, actions);
  }

  private clearReconcileState(): void {
    this.refreshDetailsModal?.close();
    document.querySelector(".vault-reconcile-state")?.remove();
  }

  private showVaultAccessError(rootEl: HTMLElement, error: VaultAccessError): void {
    this.workspace?.dispose();
    rootEl.innerHTML = "";
    // A hub that was opening this vault takes the reconnect prompt itself, so the user stays on one screen.
    if (this.vaultHub?.isOpen && this.vaultHub.mode === "first-run") {
      this.vaultHub.reset(error);
      return;
    }
    const state = vaultAccessPresentation(error);
    const panel = document.createElement("div");
    panel.className = "vault-picker vault-access-error";
    const heading = document.createElement("h1");
    heading.textContent = state.title;
    const message = document.createElement("p");
    message.textContent = state.message;
    const reconnect = document.createElement("button");
    reconnect.className = "mod-cta";
    reconnect.textContent = state.action;
    reconnect.addEventListener("click", async () => {
      reconnect.disabled = true;
      try {
        if (await this.host.vaultRegistry.reconnectVault(state.vaultId)) {
          await this.openVault(state.vaultId, rootEl);
        }
      } catch (reconnectError) {
        this.showInlineVaultError(panel, reconnectError);
      } finally {
        reconnect.disabled = false;
      }
    });
    panel.append(heading, message, reconnect);
    rootEl.appendChild(panel);
  }

  private showInlineVaultError(container: HTMLElement, error: unknown): void {
    let message = container.querySelector<HTMLElement>(".vault-picker-error");
    if (!message) {
      message = document.createElement("div");
      message.className = "vault-picker-error";
      message.setAttribute("role", "alert");
      container.appendChild(message);
    }
    message.textContent = ipcErrorMessage(error, "Unable to access that vault");
  }

  private showCrashRecoveryBanner(shell: HTMLElement): void {
    const banner = document.createElement("div");
    banner.className = "crash-recovery-banner";
    const message = document.createElement("span");
    message.textContent = "Geode recovered from a renderer failure. Community plugins are temporarily suppressed; your vault data was not changed.";
    const retry = document.createElement("button");
    retry.textContent = "Restart with plugins";
    retry.addEventListener("click", async () => {
      retry.disabled = true;
      await this.pluginManager.leaveRecoveryMode();
      location.reload();
    });
    banner.append(message, retry);
    shell.prepend(banner);
  }

  /**
   * `commands.attach(document)` only sees keystrokes in the host document. A
   * `<webview>` tab (Web Viewer, Artifact, canvas web card) runs in its own
   * process, so main intercepts its keys and sends the matching combo back
   * here. Main's interceptor is synchronous and cannot query this registry
   * mid-keystroke, so the bound combos are published to it up front and
   * republished whenever a plugin adds or removes a command.
   */
  private attachGuestHotkeyBridge() {
    let pending = 0;
    const publish = () => {
      // registerCommands() alone fires ~40 times; coalesce into one IPC call.
      window.clearTimeout(pending);
      pending = window.setTimeout(() => {
        if (this.host.capabilities.embeddedWebContent) {
          void this.host.desktop?.publishHotkeys(this.commands.hotkeys());
        }
      }, 0);
    };
    this.hostDisposers.add(this.commands.onChange(publish));
    publish();
    const stopGuestHotkeys = this.host.desktop?.onGuestHotkey((combo, guestId) => {
      // Transient, and only readable for the duration of this dispatch:
      // createActionCommand resolves its context synchronously, before any
      // await, so activeActionContext() below always sees the right source.
      this.guestHotkeySource = typeof guestId === "number" ? guestId : null;
      try {
        this.commands.dispatchHotkey(combo);
      } finally {
        this.guestHotkeySource = null;
      }
    });
    if (stopGuestHotkeys) this.hostDisposers.add(stopGuestHotkeys);
    const stopGuestWindowOpen = this.host.desktop?.onGuestWindowOpen((request) => {
      void this.openGuestWindowInTab(request).catch((error) => {
        console.error("Failed to open guest window in a Web Viewer tab", error);
      });
    });
    if (stopGuestWindowOpen) this.hostDisposers.add(stopGuestWindowOpen);
    // `handle.close()` and `handle.focus()` on the popup/opener shim (see
    // src/main/webviewer-popups.ts). Main has already proved the calling guest
    // owns the pairing it is acting on, so the only work left here is finding
    // the tab that hosts the named guest. `leafOwningGuest` resolves through
    // the DOM, which reaches background tabs too now that they stay mounted.
    const stopGuestWindowClose = this.host.desktop?.onGuestWindowClose((guestId) => {
      const leaf = this.leafOwningGuest(guestId);
      if (leaf) void leaf.detach().catch(() => { /* already detached */ });
    });
    if (stopGuestWindowClose) this.hostDisposers.add(stopGuestWindowClose);
    const stopGuestWindowFocus = this.host.desktop?.onGuestWindowFocus((guestId) => {
      const leaf = this.leafOwningGuest(guestId);
      if (leaf) this.workspace.revealLeaf(leaf);
    });
    if (stopGuestWindowFocus) this.hostDisposers.add(stopGuestWindowFocus);
    // The only place `web-viewer:event` fires: the event path is
    // leaf-independent (zero, one, or many Web Viewer leaves may be open at
    // once), so it is handled once here at the App level rather than inside
    // web-view.ts. Core Geode stays decoupled from any specific connector —
    // this only ever sees the generic NormalizedWebViewerEvent shape.
    const stopWebViewerBridge = this.host.desktop?.onWebViewerBridgeEvent((ev) => {
      this.workspace.trigger("web-viewer:event", ev);
    });
    if (stopWebViewerBridge) this.hostDisposers.add(stopWebViewerBridge);
  }

  private async openGuestWindowInTab(request: {
    url: string;
    guestId: number;
    disposition: "default" | "foreground-tab" | "background-tab" | "new-window" | "other";
  }): Promise<void> {
    const sourceLeaf = this.leafOwningGuest(request.guestId);
    if (!sourceLeaf || !(sourceLeaf.view instanceof WebView) || !(sourceLeaf.group instanceof TabGroup)) return;
    const group = sourceLeaf.group;
    if (!group.leaves.includes(sourceLeaf)) return;
    const opensInBackground = request.disposition === "background-tab";
    const previouslyActive = group.active;
    const leaf = group.createLeaf();
    if (opensInBackground && previouslyActive && group.leaves.includes(previouslyActive)) {
      group.setActiveLeaf(previouslyActive);
    }
    try {
      await leaf.setViewState({
        type: "webviewer",
        active: !opensInBackground,
        state: { url: request.url },
      });
    } catch (error) {
      if (group.leaves.includes(leaf)) await leaf.detach();
      throw error;
    }
  }

  async dispose(): Promise<void> {
    this.clearReconcileState();
    this.reconcileGeneration += 1;
    await this.sync.cancel();
    for (const dispose of this.hostDisposers) dispose();
    this.hostDisposers.clear();
    const activeReconcile = this.reconcileInFlight;
    if (activeReconcile) await activeReconcile;
    if (this.saveLayoutTimer) clearTimeout(this.saveLayoutTimer);
    this.saveLayoutTimer = null;
    this.teardownLaunchSequence();
    await this.propertyTypes.close();
    await this.footnotesLifecycle.catch(() => undefined);
    await this.footnotesPlugin?.stop(); this.footnotesPlugin = undefined;
    await this.vault.close();
    this.metadataCache.dispose();
    this.workspace?.dispose();
  }

  private async disposeVaultSession(): Promise<void> {
    this.clearReconcileState();
    this.reconcileGeneration += 1;
    for (const dispose of this.hostDisposers) dispose();
    this.hostDisposers.clear();
    const activeReconcile = this.reconcileInFlight;
    if (activeReconcile) await activeReconcile;
    if (this.saveLayoutTimer) clearTimeout(this.saveLayoutTimer);
    this.saveLayoutTimer = null;
    this.teardownLaunchSequence();
    this.activeSettingsModal?.close();
    await this.footnotesLifecycle.catch(() => undefined);
    await this.footnotesPlugin?.stop(); this.footnotesPlugin = undefined;
    await this.workspace?.closeAllLeaves();
    await this.pluginManager?.dispose();
    this.mermaidPlugin?.unload();
    this.pdfPlugin?.unload();
    this.pdfPlugin = undefined;
    this.onboarding?.unload();
    this.onboarding = undefined;
    this.audioRecorderPlugin?.unload();
    this.audioRecorderPlugin = undefined;
    this.formatConverterPlugin?.unload();
    this.formatConverterPlugin = undefined;
    this.slashCommandsPlugin?.unload();
    this.slashCommandsPlugin = undefined;
    this.slidesPlugin?.unload();
    this.slidesPlugin = undefined;
    this.icloudSyncPlugin?.unload();
    this.icloudSyncPlugin = undefined;
    this.compassSyncPlugin?.unload();
    this.compassSyncPlugin = undefined;
    this.noteComposerPlugin?.unload();
    this.noteComposerPlugin = undefined;
    this.workspace?.dispose();
    this.metadataCache.dispose();
    await this.propertyTypes.close();
    await this.vault.close();
  }

  /**
   * The `<webview>` guest a hotkey currently being dispatched came from, or
   * null for a host-document keystroke. See leafOwningGuest.
   */
  private guestHotkeySource: number | null = null;

  /**
   * The leaf whose subtree contains the guest with this WebContents id.
   *
   * Clicks inside a `<webview>` are consumed by the guest and never produce a
   * host DOM mouse event, so the host's active leaf does not follow focus
   * into one. In a split layout with a web tab active in one group and a
   * canvas web card clicked in another, Cmd+R would otherwise reload a page
   * in a pane the user is not looking at. Resolving through the DOM covers
   * every guest host uniformly: web tabs, artifact tabs, canvas web cards and
   * any plugin view that mounts a webview.
   */
  private leafOwningGuest(guestId: number): WorkspaceLeaf | null {
    const guestEl = [...document.querySelectorAll("webview")].find((el) => {
      // getWebContentsId() throws until the guest process is attached.
      try {
        return (el as unknown as { getWebContentsId(): number }).getWebContentsId() === guestId;
      } catch {
        return false;
      }
    });
    if (!guestEl) return null;
    let owner: WorkspaceLeaf | null = null;
    this.workspace.iterateAllLeaves((leaf) => {
      if (!owner && leaf.contentEl.contains(guestEl)) owner = leaf;
    });
    return owner;
  }

  /**
   * The view-scoped half of an action context.
   *
   * Resolved with `instanceof` against Geode's own view classes, never with a
   * structural `typeof view.reload === "function"` check: that would bind
   * Cmd+R to any plugin view that happens to expose a `reload` method, which
   * is untrusted third-party code.
   *
   * No `isDeferred` branch is needed. The "webviewer" and "geode-artifact"
   * factories are registered in openVaultMeasured before restoreWorkspaceLayout
   * runs, so a restored background web tab already holds a real WebView rather
   * than a DeferredView placeholder. That would stop being true if Web Viewer
   * ever moved behind a core-plugin registry.
   */
  private viewActionContext(view: View | null | undefined): Pick<AppActionContext, "view" | "webView" | "reloadable" | "artifact"> {
    const reloadable: ReloadableView | null =
      view instanceof WebView || view instanceof ArtifactView ? view : null;
    return {
      view: view instanceof MarkdownView ? view : null,
      webView: view instanceof WebView ? view : null,
      reloadable,
      artifact: view instanceof ArtifactView ? view : null,
    };
  }

  private activeActionContext(): AppActionContext {
    // A guest-sourced hotkey acts on the pane it was pressed in. Falling back
    // to the active leaf when the guest cannot be placed keeps the previous
    // behavior rather than turning an unlocatable guest into a dead key.
    const source = this.guestHotkeySource;
    const leaf = (source !== null ? this.leafOwningGuest(source) : null) ?? this.workspace.getActiveLeaf();
    const file = leaf?.view?.getFile?.() ?? null;
    return {
      leaf,
      file,
      resource: file,
      ...this.viewActionContext(leaf?.view),
    };
  }

  private async observeMarkdownAction(operation: Promise<unknown>): Promise<void> {
    try { await operation; }
    catch (error) { if (!(error instanceof ScopeCancelled)) this.notify(error instanceof Error ? error.message : "Could not change this note's presentation."); }
  }

  private registerActions(): void {
    this.actions = new ActionRegistry<AppActionContext>();
    const file = (context: AppActionContext) => context.file ?? (isTFile(context.resource) ? context.resource : null);
    this.actions.register({
      id: "file.open-new-tab",
      label: "Open in new tab",
      isAvailable: (context) => !!file(context),
      run: (context) => this.openFile(file(context)!, true),
    });
    this.actions.register({
      id: "resource.bookmark",
      label: (context) => {
        const resource = context.resource ?? context.file;
        return resource && findBookmarkByPath(this.bookmarksRoot, resource.path) ? "Un-bookmark" : "Bookmark";
      },
      icon: "bookmark",
      isAvailable: (context) => !!(context.resource ?? context.file),
      run: async (context) => {
        const resource = context.resource ?? context.file;
        if (!resource) return;
        if (isTFile(resource)) await this.toggleBookmarkFile(resource);
        else await this.toggleBookmarkFolder(resource);
      },
    });
    this.actions.register({
      id: "resource.rename",
      label: "Rename…",
      isAvailable: (context) => !!(context.resource ?? context.file),
      run: (context) => this.promptRenameResource((context.resource ?? context.file)!),
    });
    this.actions.register({
      id: "resource.reveal",
      label: () => (this.host.runtime.platform === "darwin" ? "Reveal in Finder" : "Show in system explorer"),
      icon: "folder-open",
      isAvailable: (context) => !!this.host.desktop && !!(context.resource ?? context.file),
      run: (context) => this.host.desktop!.revealInFileManager((context.resource ?? context.file)!.path),
    });
    this.actions.register({
      id: "resource.delete",
      label: "Delete",
      icon: "trash-2",
      warning: true,
      isAvailable: (context) => !!(context.resource ?? context.file),
      run: (context) => this.deleteResource((context.resource ?? context.file)!),
    });
    for (const [id, label, run] of [
      ["folder.new-note", "New note", (folder: TFolder) => this.createNewNote(folder.path)],
      ["folder.new-canvas", "New canvas", (folder: TFolder) => this.createNewCanvas(folder.path)],
      ["folder.new-base", "New base", (folder: TFolder) => this.createNewBase(folder.path)],
      ["folder.new-folder", "New folder", (folder: TFolder) => this.promptNewFolder(folder)],
    ] as const) {
      this.actions.register({
        id,
        label,
        isAvailable: (context) => context.resource?.kind === "folder",
        run: (context) => run(context.resource as TFolder),
      });
    }
    this.actions.register({
      id: "tab.pin",
      label: (context) => context.leaf?.pinned ? "Unpin" : "Pin",
      icon: "pin",
      isAvailable: (context) => !!context.leaf,
      run: (context) => context.leaf!.togglePinned(),
    });
    this.actions.register({
      id: "tab.close",
      label: "Close",
      isAvailable: (context) => !!context.leaf,
      run: (context) => context.leaf!.detach(),
    });
    this.actions.register({
      id: "tab.collection-new",
      label: "Add tab to new collection",
      isAvailable: (context) => !!context.leaf && context.leaf.group instanceof TabGroup && !context.leaf.group.sidebar,
      run: (context) => { (context.leaf!.group as TabGroup).createCollection(context.leaf!); },
    });
    this.actions.register({
      id: "tab.collection-remove",
      label: "Remove tab from collection",
      isAvailable: (context) => !!context.leaf && context.leaf.group instanceof TabGroup && !!context.leaf.collectionId,
      run: (context) => { (context.leaf!.group as TabGroup).removeLeafFromCollection(context.leaf!); },
    });
    this.actions.register({
      id: "tab.collection-rename",
      label: "Rename tab's collection",
      isAvailable: (context) => !!context.leaf && context.leaf.group instanceof TabGroup && !!context.leaf.collectionId,
      run: (context) => {
        const group = context.leaf!.group as TabGroup;
        const collection = group.collectionForLeaf(context.leaf!);
        if (collection) group.beginCollectionRename(collection);
      },
    });
    this.actions.register({
      id: "tab.collection-toggle",
      label: "Toggle tab's collection collapsed",
      isAvailable: (context) => !!context.leaf && context.leaf.group instanceof TabGroup && !!context.leaf.collectionId,
      run: (context) => (context.leaf!.group as TabGroup).toggleCollection(context.leaf!.collectionId!),
    });
    this.actions.register({
      id: "tab.collection-move",
      label: (context) => context.leaf?.collectionId ? "Move tab to collection…" : "Add tab to collection…",
      isAvailable: (context) => !!context.leaf && context.leaf.group instanceof TabGroup && (context.leaf.group as TabGroup).collections.length > 0,
      run: (context) => this.showCollectionPicker(context.leaf!),
    });
    for (const [id, label, direction] of [
      ["tab.collection-left", "Move collection left", -1],
      ["tab.collection-right", "Move collection right", 1],
    ] as const) {
      this.actions.register({
        id,
        label,
        isAvailable: (context) => !!context.leaf && context.leaf.group instanceof TabGroup && !!context.leaf.collectionId,
        run: (context) => { (context.leaf!.group as TabGroup).moveCollection(context.leaf!.collectionId!, direction); },
      });
    }
    for (const [id, label, direction] of [
      ["tab.move-left", "Move tab left", -1],
      ["tab.move-right", "Move tab right", 1],
    ] as const) {
      this.actions.register({
        id,
        label,
        isAvailable: (context) => {
          if (!context.leaf || !(context.leaf.group instanceof TabGroup)) return false;
          const index = context.leaf.group.leaves.indexOf(context.leaf);
          return direction < 0 ? index > 0 : index >= 0 && index < context.leaf.group.leaves.length - 1;
        },
        run: (context) => { (context.leaf!.group as TabGroup).moveLeafStep(context.leaf!, direction); },
      });
    }
    for (const [id, label, mode] of [
      ["tab.close-others", "Close others", "others"],
      ["tab.close-right", "Close tabs to the right", "right"],
    ] as const) {
      this.actions.register({
        id,
        label,
        isAvailable: (context) => {
          const leaf = context.leaf;
          return !!leaf && leaf.group instanceof TabGroup && tabCloseTargets(leaf.group.leaves, leaf, mode).length > 0;
        },
        run: async (context) => {
          const leaf = context.leaf;
          if (!leaf || !(leaf.group instanceof TabGroup)) return;
          await leaf.group.closeLeaves(tabCloseTargets([...leaf.group.leaves], leaf, mode));
        },
      });
    }
    this.actions.register({
      id: "pane.focus",
      label: (context) => context.leaf?.group instanceof TabGroup && this.workspace.isFocusedPane(context.leaf.group) ? "Exit focus" : "Focus this pane",
      icon: "maximize-2",
      isAvailable: (context) => !!context.leaf && context.leaf.group instanceof TabGroup && !context.leaf.group.sidebar,
      run: (context) => this.workspace.toggleFocusPane(context.leaf!.group as TabGroup),
    });
    this.actions.register({
      id: "view.toggle-reading",
      label: "Toggle reading view",
      isAvailable: (context) => !!context.view,
      run: (context) => this.observeMarkdownAction(context.view!.toggleMode()),
    });
    this.actions.register({
      id: "view.toggle-source",
      label: "Toggle Live Preview/Source mode",
      isAvailable: (context) => !!context.view,
      run: (context) => this.observeMarkdownAction(context.view!.toggleSource()),
    });
    this.actions.register({
      id: "web.reload",
      // Total by construction: resolve() evaluates the label in every context,
      // including markdown tabs that carry no reloadable view at all.
      label: (context) => context.reloadable?.reloadLabel ?? "Reload",
      icon: "rotate-cw",
      isAvailable: (context) => !!context.reloadable,
      run: (context) => context.reloadable!.reload(),
    });
    // Page navigation inside an artifact tab. Offered only while there is somewhere to go, so on every other tab (an
    // editor, a Web Viewer) the commands are unavailable and their hotkeys fall through (Mod+[ stays the editor's outdent).
    this.actions.register({
      id: "artifact.back",
      label: "Artifact: Go back",
      icon: "arrow-left",
      isAvailable: (context) => context.artifact?.canGoBack() === true,
      run: (context) => context.artifact!.goBack(),
    });
    this.actions.register({
      id: "artifact.forward",
      label: "Artifact: Go forward",
      icon: "arrow-right",
      isAvailable: (context) => context.artifact?.canGoForward() === true,
      run: (context) => context.artifact!.goForward(),
    });
    this.actions.register({
      id: "artifact.home",
      label: "Artifact: Back to artifact home",
      icon: "house",
      isAvailable: (context) => context.artifact?.canGoHome() === true,
      run: (context) => context.artifact!.goHome(),
    });
    this.actions.register({
      id: "artifact.toggle-pick",
      label: "Toggle element picker",
      icon: "mouse-pointer-click",
      // Offered only while the Pick button is: a static artifact or healthy Web Viewer page with an attached handler.
      isAvailable: (context) =>
        context.artifact?.canTogglePick() === true || context.webView?.canTogglePick() === true,
      run: (context) => {
        if (context.artifact?.canTogglePick() === true) {
          context.artifact.togglePick("keyboard");
        } else if (context.webView?.canTogglePick() === true) {
          context.webView.togglePick("keyboard");
        }
      },
    });
    this.actions.register({
      id: "artifact.toggle-comments",
      label: "Toggle design comments",
      icon: "message-square",
      // Offered only while the Comments toggle is: a static artifact whose routed handler is v2 (Phase 2b-i).
      isAvailable: (context) => context.artifact?.canToggleComments() === true,
      run: (context) => { void context.artifact!.toggleComments(); },
    });
    this.actions.register({
      id: "web.bookmark-page",
      label: "Bookmark this page",
      icon: "bookmark",
      isAvailable: (context) => !!context.webView,
      run: (context) => {
        const view = context.webView!;
        void this.addLinkBookmark(view.getState().url, view.pageTitle);
      },
    });
  }

  private registerCommands() {
    const c = (id: string, name: string, hotkey: string | undefined, callback: () => void) =>
      this.commands.add({ id, name, hotkey, callback });

    for (const [id, name, action] of [
      ["editor:fold-all", "Fold all headings and lists", "all"],
      ["editor:unfold-all", "Unfold all headings and lists", "none"],
      ["editor:fold-more", "Fold more", "more"],
      ["editor:fold-less", "Fold less", "less"],
    ] as const) {
      this.commands.add({ id, name, checkCallback: checking => {
        const view = this.getActiveMarkdownView();
        if (!view?.editor || view.mode === "reading") return false;
        if (!checking) view.fold(action);
        return true;
      } });
    }
    c("command-palette", "Open command palette", "Mod+P", () => this.openCommandPalette());
    c("file-properties:open", "Show file properties", undefined, () => {
      const view = this.workspace.getLeavesOfType("file-properties")[0]?.view;
      if (view) this.workspace.rightSidebar.show(view);
    });
    c("outgoing-links:open", "Show outgoing links", undefined, () => {
      const view = this.workspace.getLeavesOfType("outgoing-links")[0]?.view;
      if (view) this.workspace.rightSidebar.show(view);
    });
    c("quick-switcher", "Quick switcher: Open", "Mod+O", () => this.openQuickSwitcher());
    c("new-note", "Create new note", "Mod+N", () => this.createNewNote());
    for (const [id, name, needsEditor, run] of [
      ["templates:insert-template", "Templates: Insert template", true, () => this.insertTemplate()],
      ["templates:create-note", "Templates: Create new note from template", false, () => this.createNoteFromTemplate()],
      ["templates:insert-date", "Templates: Insert current date", true, () => this.insertTemplateDateTime("date")],
      ["templates:insert-time", "Templates: Insert current time", true, () => this.insertTemplateDateTime("time")],
    ] as const) {
      this.commands.add({ id, name, checkCallback: checking => {
        const view = this.getActiveMarkdownView();
        if (!this.templates.enabled || (needsEditor && (!view?.editor || view.mode === "reading"))) return false;
        if (!checking) run();
        return true;
      } });
    }
    this.commands.add(createActionCommand(this.actions, "view.toggle-reading", "Toggle reading view", () => this.activeActionContext(), "Mod+E", "toggle-reading"));
    this.commands.add(createActionCommand(this.actions, "view.toggle-source", "Toggle Live Preview/Source mode", () => this.activeActionContext(), undefined, "toggle-source"));
    c("new-tab", "New tab", "Mod+T", () => this.openEmptyTab(this.workspace.activeGroup));
    this.commands.add(createActionCommand(this.actions, "tab.close", "Close current tab", () => this.activeActionContext(), "Mod+W", "close-tab"));
    this.commands.add(createActionCommand(this.actions, "tab.close-others", "Close other tabs", () => this.activeActionContext()));
    this.commands.add(createActionCommand(this.actions, "tab.close-right", "Close tabs to the right", () => this.activeActionContext()));
    this.commands.add(createActionCommand(this.actions, "tab.pin", "Pin or unpin current tab", () => this.activeActionContext()));
    if (!document.body.classList.contains("is-mobile")) {
      this.commands.add(createActionCommand(this.actions, "tab.collection-new", "Tabs: Add active tab to new collection", () => this.activeActionContext()));
      this.commands.add(createActionCommand(this.actions, "tab.collection-remove", "Tabs: Remove active tab from collection", () => this.activeActionContext()));
      this.commands.add(createActionCommand(this.actions, "tab.collection-rename", "Tabs: Rename active tab's collection", () => this.activeActionContext()));
      this.commands.add(createActionCommand(this.actions, "tab.collection-toggle", "Tabs: Toggle active tab's collection collapsed", () => this.activeActionContext()));
      this.commands.add(createActionCommand(this.actions, "tab.collection-move", "Tabs: Move active tab to collection...", () => this.activeActionContext()));
      this.commands.add(createActionCommand(this.actions, "tab.move-left", "Tabs: Move tab left", () => this.activeActionContext()));
      this.commands.add(createActionCommand(this.actions, "tab.move-right", "Tabs: Move tab right", () => this.activeActionContext()));
      this.commands.add(createActionCommand(this.actions, "tab.collection-left", "Tabs: Move collection left", () => this.activeActionContext()));
      this.commands.add(createActionCommand(this.actions, "tab.collection-right", "Tabs: Move collection right", () => this.activeActionContext()));
    }
    this.commands.add(createActionCommand(this.actions, "resource.rename", "Rename current file", () => this.activeActionContext()));
    this.commands.add(createActionCommand(this.actions, "resource.delete", "Delete current file", () => this.activeActionContext()));
    this.commands.add(createActionCommand(this.actions, "resource.bookmark", "Bookmark or un-bookmark current file", () => this.activeActionContext()));
    this.commands.add(createActionCommand(this.actions, "file.open-new-tab", "Open current file in new tab", () => this.activeActionContext()));
    // Mod+R. Publishing this combo also makes main.ts's guest bridge swallow
    // Cmd+R inside every <webview> guest, including canvas web-preview cards
    // that have no reload path: there it becomes a silent no-op, which is
    // strictly better than the whole-app reload it used to trigger.
    this.commands.add(createActionCommand(this.actions, "web.reload", "Reload page", () => this.activeActionContext(), "Mod+R"));
    // Mod+[ / Mod+] are the usual back / forward keys. Unlike Mod+R they are only consumed while an artifact tab can
    // actually move, so they never shadow the editor's indent keys on a note.
    this.commands.add(createActionCommand(this.actions, "artifact.back", "Artifact: Go back", () => this.activeActionContext(), "Mod+["));
    this.commands.add(createActionCommand(this.actions, "artifact.forward", "Artifact: Go forward", () => this.activeActionContext(), "Mod+]"));
    this.commands.add(createActionCommand(this.actions, "artifact.home", "Artifact: Back to artifact home", () => this.activeActionContext()));
    // No default hotkey (ADR 0006 D8): users can assign one in Settings > Hotkeys.
    this.commands.add(createActionCommand(this.actions, "artifact.toggle-pick", "Toggle element picker", () => this.activeActionContext()));
    this.commands.add(createActionCommand(this.actions, "artifact.toggle-comments", "Toggle design comments", () => this.activeActionContext()));
    c("split-right", "Split right", undefined, () => {
      const group = this.workspace.addGroup(this.workspace.activeGroup);
      this.openEmptyTab(group);
    });
    c("search", "Search in all files", "Mod+Shift+F", () => this.openSearch(""));
    c("toggle-left-sidebar", "Toggle left sidebar", "Mod+Shift+L", () =>
      this.workspace.exitFocusPane() || this.workspace.leftSidebar.toggle()
    );
    c("toggle-right-sidebar", "Toggle right sidebar", "Mod+Shift+R", () =>
      this.workspace.exitFocusPane() || this.workspace.rightSidebar.toggle()
    );
    c("workspace:toggle-focus-pane", "Toggle focus on active pane", "Mod+Shift+Enter", () =>
      this.workspace.toggleFocusPane()
    );
    c("add-comment", "Comments: Add comment to selection", "Mod+Shift+M", () => {
      const view = this.getActiveMarkdownView();
      if (view) this.promptCommentForSelection(view);
    });
    c("open-settings", "Open settings", "Mod+,", () => this.setting.open());
    c("open-another-vault", "Open another vault", undefined, () => void this.openManageVaults());
    c("refresh-vault", "Refresh external vault", undefined, () => void this.reconcileVault("manual"));
    if (this.host.capabilities.nodePlugins) {
      c("community-add", "Community: Install plugin or theme from GitHub", undefined, () =>
        new InstallFromGithubModal(this, this.communityManager).open()
      );
      c("community-check-updates", "Community: Check for updates", undefined, () =>
        void this.checkCommunityUpdates(true)
      );
      c(
        "community-import-obsidian",
        "Community: Import plugins & themes from an Obsidian vault",
        undefined,
        () => void this.importFromObsidianVault()
      );
    }
    c("toggle-theme", "Toggle dark/light theme", undefined, () => {
      // With Auto active this is a deliberate override: switch to the explicit
      // opposite of the currently resolved scheme.
      this.settings.theme = resolveTheme(this.settings.theme, osPrefersDark()) === "dark" ? "light" : "dark";
      this.applySettings();
      this.saveSettings();
    });
    this.commands.add({
      id: "unique-note",
      name: "Create new unique note",
      checkCallback: (checking) => {
        if (!this.uniqueNotes.enabled) return false;
        if (!checking) void this.createUniqueNote();
        return true;
      },
    });
    this.commands.add({
      id: "daily-note",
      name: "Open today's daily note",
      hotkey: "Mod+D",
      checkCallback: (checking) => {
        if (!this.dailyNotes.enabled) return false;
        if (!checking) void this.openDailyNote();
        return true;
      },
    });
    c("open-graph", "Graph view: Open graph view", "Mod+G", () => this.openGraphView());
    c("random-note", "Open random note", undefined, () => {
      const files = this.vault.getMarkdownFiles();
      if (files.length) this.openFile(files[Math.floor(Math.random() * files.length)], false);
    });
    this.commands.add({
      id: "open-web-viewer",
      name: "Open web viewer",
      checkCallback: (checking) => {
        if (!this.isWebViewerAvailable()) return false;
        if (!checking) void this.openWebViewer();
        return true;
      },
    });
    this.commands.add({
      id: "search-web",
      name: "Search the web",
      checkCallback: (checking) => {
        if (!this.isWebViewerAvailable()) return false;
        if (!checking) this.searchWeb();
        return true;
      },
    });
    this.commands.add({
      id: "open-artifact",
      name: "Open artifact…",
      checkCallback: (checking) => {
        if (!this.host.capabilities.artifacts) return false;
        if (!checking) this.chooseArtifact();
        return true;
      },
    });
    c("pin-tab", "Toggle pin on current tab", undefined, () => {
      const leaf = this.workspace.getActiveLeaf();
      leaf?.togglePinned();
    });
    c("bases-create", "Bases: Create new base", undefined, () => {
      const activeFile = this.workspace.getActiveFile();
      void this.createNewBase(activeFile?.parent ?? "");
    });
    c("canvas-create", "Canvas: Create new canvas", undefined, () => {
      const activeFile = this.workspace.getActiveFile();
      void this.createNewCanvas(activeFile?.parent ?? "");
    });
    c("bases-insert", "Bases: Insert new base", undefined, () => this.insertNewBase());
    c("bases-add-view", "Bases: Add view", undefined, () => this.getActiveBaseView()?.addView());
    c("bookmarks-open", "Bookmarks: Show bookmarks", undefined, () => {
      // Reveal the docked Bookmarks leaf the same way openSearch reveals the
      // Search pane: find the leaf by view type, then revealLeaf (expands the
      // sidebar if collapsed and activates the pane).
      const leaf = this.workspace.getLeavesOfType("bookmarks")[0];
      if (leaf) this.workspace.revealLeaf(leaf);
    });
    c("bookmarks-current-file", "Bookmarks: Bookmark current file", undefined, () => {
      const file = this.workspace.getActiveFile();
      if (!file) {
        this.notify("No active file to bookmark");
        return;
      }
      void this.toggleBookmarkFile(file);
    });
    c("bookmark-heading", "Bookmark heading under cursor", undefined, () => {
      const view = this.getActiveMarkdownView();
      if (!view) {
        this.notify("Open a note to bookmark a heading");
        return;
      }
      view.bookmarkHeadingUnderCursor();
    });
    c("bookmark-block", "Bookmark block under cursor", undefined, () => {
      const view = this.getActiveMarkdownView();
      if (!view) {
        this.notify("Open a note to bookmark a block");
        return;
      }
      void view.bookmarkBlockUnderCursor();
    });
    // Deliberately a plain callback delegating to the action, not a
    // createActionCommand adapter. This command is unconditional today: it is
    // always in the palette and notifies when no web page is open. An adapter
    // would hide it from the palette and make
    // executeCommandById("bookmark-webpage") silently return false, which is a
    // visible change to the plugin and host-tooling surface.
    c("bookmark-webpage", "Bookmark current web page", undefined, () => {
      const context = this.activeActionContext();
      if (!context.webView) {
        this.notify("No web page is open");
        return;
      }
      void this.actions.execute("web.bookmark-page", context);
    });
  }

  // --- File opening -------------------------------------------------------

  async openExternalResource(ref: ResourceRef, rootLabel: string, newTab = false): Promise<void> {
    const state = validateExternalSourceViewState({ version: 1, ref, rootLabel });
    if (!state) { this.notify("External source unavailable: invalid resource identity"); return; }
    if (!newTab) {
      const existing = this.workspace.getLeavesOfType("geode-external-source").find(leaf => {
        const saved = validateExternalSourceViewState(leaf.view?.getState?.());
        return saved?.ref.rootId === state.ref.rootId && saved.ref.relativePath === state.ref.relativePath;
      });
      if (existing) { this.workspace.revealLeaf(existing); return; }
    }
    const leaf = this.workspace.getLeaf(newTab);
    await leaf.runDocumentNavigation(() => leaf.setViewState({ type: "geode-external-source", state, active: true }));
  }

  /**
   * `sourceLeaf` is the pane the request came from, when the caller knows it —
   * a link clicked inside a specific document. It is forwarded to
   * `Workspace.getLeaf`, which targets that pane instead of the global active
   * one; see the comment there for why the active pane cannot be trusted
   * during a Live Preview link `mousedown`. Omitting it keeps the previous
   * behavior, so callers that mean "the active pane" (command palette, quick
   * switcher, File Explorer) are unchanged.
   */
  async openFile(file: TFile, newTab: boolean, sourceLeaf?: WorkspaceLeaf | null): Promise<void> {
    // An artifact's own files (artifact.json, index.html) open its design board when it has one.
    const board = this.artifactBoardFor(file);
    if (board) {
      await this.openFile(board, newTab, sourceLeaf);
      return;
    }
    if (file.extension === "canvas") {
      const existing = this.workspace.findLeafForFile(file.path);
      if (existing && !newTab) {
        existing.group.setActiveLeaf(existing);
        return;
      }
      const leaf = this.workspace.getLeaf(newTab, undefined, sourceLeaf);
      await this.openFileInLeaf(leaf, file);
      return;
    }
    if (file.extension === "html" || file.extension === "htm") {
      if (!this.webViewer.enabled) {
        this.notify("Enable Web Viewer in Settings → Core plugins to open HTML files");
        return;
      }
      if (!this.isWebViewerAvailable()) {
        this.notify("Web Viewer is not available on this device");
        return;
      }
      if (!(this.vault.adapter instanceof FileSystemAdapter)) {
        this.notify("Local HTML preview is available on desktop only");
        return;
      }
      const leaf = this.workspace.getLeaf(newTab, undefined, sourceLeaf);
      await leaf.setViewState({
        type: "webviewer",
        active: true,
        state: { url: this.vault.adapter.getResourcePath(file.path) },
      });
      return;
    }
    if (file.extension === "base" || file.extension === "md" || IMAGE_EXTENSIONS.has(file.extension)) {
      const existing = this.workspace.findLeafForFile(file.path);
      if (existing && !newTab) {
        existing.group.setActiveLeaf(existing);
        return;
      }
      const leaf = this.workspace.getLeaf(newTab, undefined, sourceLeaf);
      await this.openFileInLeaf(leaf, file);
      return;
    }
    const viewType = this.fileViewTypes.get(file.extension.toLowerCase());
    if (viewType && this.workspace.getViewFactory(viewType)) {
      const existing = this.workspace.findLeafForFile(file.path);
      if (existing && !newTab) {
        existing.group.setActiveLeaf(existing);
        return;
      }
      const leaf = this.workspace.getLeaf(newTab, undefined, sourceLeaf);
      await leaf.runDocumentNavigation(() => leaf.setViewState({ type: viewType, state: { file: file.path }, active: true }));
      return;
    }
    this.notify(`Cannot open .${file.extension} files yet`);
  }

  /** Open a vault file in a specific leaf; every load is serialized by that leaf. */
  async openFileInLeaf(
    leaf: WorkspaceLeaf,
    file: TFile,
    recordHistory = true,
    alreadySerialized = false
  ): Promise<void> {
    const open = async () => this.mountDocumentInLeaf(leaf, file, recordHistory);
    if (alreadySerialized) return open();
    return leaf.runDocumentNavigation(open);
  }

  private async initializeDocumentView<T extends View & { setFile(file: TFile): Promise<void> }>(view: T, file: TFile, leaf: WorkspaceLeaf): Promise<void> {
    try { await view.setFile(file); await leaf.setView(view); }
    catch (error) {
      try { if (leaf.view !== view) { if (view instanceof CanvasView) await view.closeImplicitly(); else await view.onClose(); } }
      catch (closeError) { throw new AggregateError([error, closeError], "Could not initialize or close the new document view."); }
      throw error;
    }
  }

  private async mountDocumentInLeaf(leaf: WorkspaceLeaf, file: TFile, recordHistory: boolean): Promise<void> {
    const previousNavigation = recordHistory ? leaf.captureDocumentNavigation() : null;
    if (file.extension === "canvas") {
      if (leaf.view instanceof CanvasView) {
        await leaf.view.setFile(file, true);
        leaf.group.renderTabs();
        this.workspace.trigger("file-open", file);
      } else {
        await this.initializeDocumentView(new CanvasView(this), file, leaf);
      }
    } else if (file.extension === "base") {
      if (leaf.view instanceof BaseView) {
        await leaf.view.setFile(file, true);
        leaf.group.renderTabs();
        this.workspace.trigger("file-open", file);
      } else {
        await this.initializeDocumentView(new BaseView(this), file, leaf);
      }
    } else if (file.extension === "md") {
      if (leaf.view instanceof MarkdownView) {
        await leaf.view.setFile(file);
        leaf.group.renderTabs();
        this.workspace.trigger("file-open", file);
      } else {
        await this.initializeDocumentView(new MarkdownView(this), file, leaf);
      }
    } else if (IMAGE_EXTENSIONS.has(file.extension)) {
      if (leaf.view instanceof ImageView) {
        await leaf.view.setFile(file);
        leaf.group.renderTabs();
        this.workspace.trigger("file-open", file);
      } else {
        const view = new ImageView(this);
        await view.setFile(file);
        await leaf.setView(view);
      }
    } else {
      // Preserve Obsidian's plugin-facing `leaf.openFile()` fallback for file
      // types Geode does not have a dedicated built-in view for yet.
      if (leaf.view instanceof MarkdownView) {
        await leaf.view.setFile(file);
        leaf.group.renderTabs();
        this.workspace.trigger("file-open", file);
      } else {
        await this.initializeDocumentView(new MarkdownView(this), file, leaf);
      }
    }
    if (recordHistory) {
      if (previousNavigation) leaf.recordCapturedDocumentNavigation(previousNavigation);
      leaf.recordDocumentNavigation(file.path);
    }
  }

  /** Create a new `.base` file (Obsidian's "Bases: Create new base" command / file-explorer "New base" menu item) and open it. */
  async createNewBase(folder?: string, name?: string): Promise<void> {
    const path = name
      ? this.vault.availablePath(folder ?? "", name, "base")
      : this.vault.availablePath(folder ?? "", "Untitled", "base");
    const file = await this.vault.create(path, defaultBaseYaml());
    await this.openFile(file, false);
  }

  /** Create a valid empty JSON Canvas in the requested folder and open it. */
  async createNewCanvas(folder?: string, name?: string): Promise<void> {
    const path = this.vault.availablePath(folder ?? "", name ?? "Untitled", "canvas");
    const file = await this.vault.create(path, serializeCanvas({ nodes: [], edges: [] }));
    await this.openFile(file, false);
  }

  /**
   * "Bases: Insert new base" — embeds a base as a ```base fenced code block
   * in the active markdown note, at the cursor. Reading view renders that
   * block as a live, interactive base (see MarkdownRenderer.mountBases).
   */
  insertNewBase(): void {
    const view = this.getActiveMarkdownView();
    if (!view?.editor) return;
    const block = "```base\n" + defaultBaseYaml() + "```\n";
    const { from, to } = view.editor.state.selection.main;
    view.editor.dispatch({ changes: { from, to, insert: block } });
  }

  getActiveBaseView(): BaseView | null {
    const view = this.workspace.getActiveLeaf()?.view;
    return view instanceof BaseView ? view : null;
  }

  /**
   * Open the (singleton) global graph view docked in the right sidebar,
   * reusing an already-open graph tab if there is one.
   *
   * Deliberately does NOT use `workspace.getLeaf(false)` (which reuses the
   * active main-pane leaf, replacing whatever note was open there with no
   * way back — see Compass feedback 397035c4-3ebd-4422-8148-193721f68df1).
   * `openWebViewer` below opens a *new* main-pane tab instead for the same
   * reason. Docking in the sidebar (like Backlinks/Outline/Tag pane/
   * Comments) never touches the main pane at all, so there's nothing to
   * strand.
   */
  async openGraphView(): Promise<void> {
    const existing = this.workspace.findLeafByViewType("graph");
    if (existing) {
      existing.group.setActiveLeaf(existing);
      this.presentGraphInMobileDrawer(existing);
      return;
    }
    const leaf = this.workspace.rightSidebar.addLeaf();
    await leaf.setView(new GraphView(this));
    this.workspace.rightSidebar.setActiveLeaf(leaf);
    this.presentGraphInMobileDrawer(leaf);
  }

  /**
   * The right sidebar is an off-canvas drawer on phones and narrow tablets, so
   * docking Graph there is invisible unless the drawer is opened too.
   */
  private presentGraphInMobileDrawer(leaf: WorkspaceLeaf): void {
    if (!this.workspace.usesDrawer("right")) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : document.body;
    this.workspace.presentMobileSidebarLeaf("right", leaf, opener);
  }

  /** "Open web viewer" (Obsidian compat command `open-web-viewer`): opens a new Web Viewer tab at the given URL, or the configured home URL. */
  async openWebViewer(url?: string): Promise<void> {
    if (!this.isWebViewerAvailable()) {
      await this.host.navigation.openExternal(url ?? this.settings.webViewer.homeUrl);
      return;
    }
    const leaf = this.workspace.getLeaf(true);
    await leaf.setViewState({
      type: "webviewer",
      active: true,
      state: { url: url ?? this.settings.webViewer.homeUrl },
    });
  }

  /**
   * Open a validated design artifact in an isolated guest session. `opts.url` is
   * the producer-owned dev server for `nextjs` artifacts; main re-validates it.
   */
  async openArtifact(
    root: string,
    opts: { url?: string; entry?: string; viewport?: { preset: "desktop" | "tablet" | "mobile" | "custom" | "fill"; width: number; height: number } } = {},
  ): Promise<void> {
    if (!this.host.capabilities.artifacts) {
      this.notify("Artifacts are available on desktop only");
      return;
    }
    const normalizedEntry = typeof opts.entry === "string" ? opts.entry.replace(/^#/, "").trim() || undefined : undefined;
    // Focus the tab that already shows this artifact (+ entry) instead of stacking duplicates.
    for (const existing of this.workspace.getLeavesOfType("geode-artifact")) {
      if (existing.view instanceof ArtifactView) {
        const existingState = existing.view.getState();
        if (existingState.root === root && (existingState.entry ?? undefined) === normalizedEntry) {
          // Same root, new dev server (restart on another port): re-register in place.
          if (opts.url && existingState.url !== opts.url) {
            await existing.view.setState({ ...existingState, url: opts.url });
          }
          this.workspace.setActiveLeaf(existing);
          return;
        }
      }
    }
    const leaf = this.workspace.getLeaf(true);
    const state = opts.url
      ? { root, url: opts.url, runtime: "nextjs" as const, ...(opts.viewport ? { viewport: opts.viewport } : {}) }
      : { root, ...(normalizedEntry ? { entry: normalizedEntry } : {}), ...(opts.viewport ? { viewport: opts.viewport } : {}) };
    await leaf.setViewState({ type: "geode-artifact", active: true, state });
  }

  /** True when this platform can run artifacts and `folder` holds an `artifact.json`. */
  isArtifactFolder(folder: TFolder): boolean {
    return this.host.capabilities.artifacts && isArtifactFolder(folder);
  }

  /** The `board.canvas` to open instead of `file` (an artifact's artifact.json / index.html), or null. */
  artifactBoardFor(file: TFile): TFile | null {
    // Cheap filename gate first: every ordinary file open passes through here.
    if (file.name !== "artifact.json" && file.name !== "index.html") return null;
    if (!this.host.capabilities.artifacts) return null;
    const parent = file.parent ? this.vault.getFolderByPath(file.parent) : this.vault.getRoot();
    return resolveArtifactBoardForFile(file, parent);
  }

  /** True when `folder` is an artifact that carries a `board.canvas`. */
  artifactFolderHasBoard(folder: TFolder): boolean {
    return this.host.capabilities.artifacts && findArtifactBoard(folder) !== null;
  }

  /**
   * Open an artifact that lives inside the vault (a folder containing `artifact.json`).
   * An artifact with a `board.canvas` opens that board; `plain` forces the single-page artifact view.
   */
  async openArtifactFolder(folder: TFolder, opts: { plain?: boolean } = {}): Promise<void> {
    const board = opts.plain || !this.host.capabilities.artifacts ? null : findArtifactBoard(folder);
    if (board) {
      await this.openFile(board, false);
      return;
    }
    if (!(this.vault.adapter instanceof FileSystemAdapter)) {
      this.notify("Artifacts can only be opened from a local vault");
      return;
    }
    await this.openArtifact(this.vault.adapter.getFullPath(folder.path));
  }

  /** "Open artifact…" command: pick from the artifact folders in this vault. */
  chooseArtifact(): void {
    const folders = collectArtifactFolders(this.vault.getRoot());
    if (!folders.length) {
      this.notify("No artifacts found in this vault. An artifact is a folder containing artifact.json.");
      return;
    }
    const open = (folder: TFolder): void => { void this.openArtifactFolder(folder); };
    const picker = new (class extends SuggestModal<TFolder> {
      getItems(): TFolder[] { return folders; }
      getItemText(folder: TFolder): string { return folder.path; }
      onChooseItem(folder: TFolder): void { open(folder); }
    })(this);
    picker.inputEl.placeholder = "Open an artifact…";
    picker.open();
  }

  /** "Search the web" (Obsidian compat command `search-web`): prompts for a query, opens the results in a Web Viewer tab. */
  searchWeb(): void {
    new PromptModal(this, {
      placeholder: "Search the web…",
      onSubmit: (query) => {
        void this.openWebViewer(`${this.settings.webViewer.searchEngine}${encodeURIComponent(query)}`);
      },
    }).open();
  }

  /**
   * Global safety net for external-link clicks. Plugin content (e.g. Claude
   * Threads) renders ordinary `<a href="https://…">` anchors that no other
   * handler catches, so without this a click would navigate the entire
   * renderer window away from the app. This delegated listener intercepts
   * such clicks and routes them through `openExternalLink` (Web Viewer or OS
   * browser) instead.
   *
   * Anchors already handled elsewhere — Live Preview external/wiki links and
   * rendered-Markdown internal-link/tag anchors (which call `preventDefault`
   * before the event bubbles to `document`) — are skipped: the
   * `defaultPrevented` bail-out defers to those handlers, and
   * `shouldInterceptAnchor` additionally skips them by class / `data-href`.
   * The main-process `will-navigate` guard (src/main/main.ts) is the last
   * line of defense if anything ever slips past this.
   */
  private installExternalLinkInterceptor(): void {
    document.addEventListener("click", (e) => {
      if (e.defaultPrevented || e.button !== 0) return;
      // Events crossing a plugin's shadow-root boundary are retargeted to the
      // shadow host at `document`. Inspect the composed path first so anchors
      // rendered inside an open shadow root receive the same handling as
      // ordinary plugin DOM.
      const anchor = e.composedPath().find(
        (node): node is HTMLAnchorElement =>
          node instanceof HTMLAnchorElement && node.matches("a[href]")
      ) ?? null;
      if (!anchor || !shouldInterceptAnchor(anchorSnapshot(anchor))) return;
      e.preventDefault();
      e.stopPropagation();
      const rawHref = anchor.getAttribute("href")!;
      const localHref = parseLocalFileHref(rawHref) ? rawHref :
        (parseLocalFileHref(anchor.href) ? anchor.href : null);
      if (localHref) {
        void this.openLocalFileLink(localHref);
        return;
      }
      const href = anchor.href || rawHref;
      // Cmd/Ctrl-click forces the OS browser, matching the Live Preview
      // convention (markdown/live-preview.ts).
      if (e.metaKey || e.ctrlKey) void this.host.navigation.openExternal(href);
      else this.openExternalLink(href);
    });
  }

  /**
   * Route a clicked local-file link (`file://…` or an absolute path) the way
   * the host classified it. Public because plugin-rendered UI that opens a
   * file by absolute path — Agent Threads' edited-file chips, for one — must
   * reach the same decision as an ordinary anchor click instead of shelling
   * out to the OS and bypassing attached Project roots.
   */
  async openLocalFileLink(href: string): Promise<LocalFileLinkOutcome> {
    const result = await this.host.navigation.openLocalFile(href);
    if (result.kind === "external-resource") {
      await this.openExternalResource(result.ref, result.rootLabel);
      return "external-resource";
    }
    // "external" means the host already handed it to the OS default app.
    if (result.kind !== "vault") return result.kind;
    const file = this.vault.getAbstractFileByPath(result.path);
    if (!isTFile(file)) return "rejected";
    const intended = file.extension === "md" ? await this.openMarkdownForReveal(file) : null;
    if (file.extension !== "md") await this.openFile(file, false);
    if (intended?.editor && result.line !== undefined) {
      const line = intended.editor.state.doc.line(Math.max(1, Math.min(result.line, intended.editor.state.doc.lines)));
      const columnOffset = Math.max(0, Math.min((result.column ?? 1) - 1, line.length));
      await intended.scrollToOffsetAsync(line.from + columnOffset);
    }
    return "vault";
  }

  /** Route an external link click through the Web Viewer or the OS browser, per the "open links in app" setting. */
  openExternalLink(url: string): void {
    // Only web URLs can render in the in-app Web Viewer; anything else (e.g.
    // mailto:) always goes to the OS regardless of the setting.
    if (this.isWebViewerAvailable() && this.settings.webViewer.openLinksInApp && /^https?:\/\//i.test(url)) {
      void this.openWebViewer(url);
    } else {
      void this.host.navigation.openExternal(url);
    }
  }

  /**
   * Resolve an Obsidian subpath — `#Heading` or `#^blockid`, leading `#`
   * optional — to a character offset in `file`, or null when it does not
   * resolve.
   *
   * The single place an anchor becomes a scroll target. `openLink` (ordinary
   * in-app link clicks) and `WorkspaceLeaf.openFile`'s `eState.subpath` (the
   * plugin API) both route through here, so they cannot drift apart.
   */
  async resolveSubpathOffset(file: TFile, subpath: string): Promise<number | null> {
    const target = (subpath.startsWith("#") ? subpath.slice(1) : subpath).trim();
    if (!target) return null;
    if (target.startsWith("^")) {
      const blockId = target.slice(1);
      if (!blockId) return null;
      // Block IDs are a trailing `^id` marker on the line they anchor, and
      // are not in the metadata cache — scan for them the way `openBookmark`
      // resolves a bookmarked block.
      try {
        const content = await this.vault.cachedRead(file);
        let offset = 0;
        for (const line of content.split("\n")) {
          if (line.trimEnd().endsWith(`^${blockId}`)) return offset;
          offset += line.length + 1;
        }
      } catch {
        /* unreadable file: treat the anchor as unresolved */
      }
      return null;
    }
    const match = (headings: HeadingCache[]) =>
      headings.find((h) => h.heading.toLowerCase() === target.toLowerCase());
    const cached = match(this.metadataCache.getHeadings(file));
    if (cached) return cached.position.start.offset;
    // Cache miss. That is usually a genuinely absent heading, but it is also
    // what a *cold* cache looks like: the vault index is built asynchronously
    // during startup, so a plugin that opens `Note#Heading` early (restoring a
    // context panel, handling a deep link) can get here before `file` has been
    // indexed and would otherwise land silently at the top of the document —
    // the exact bug this method exists to fix, just conditioned on timing.
    // Re-derive from the file with the same parser the cache itself uses, so
    // resolution never depends on index progress. The block branch above is
    // already immune for the same reason: it reads the file directly.
    if (this.metadataCache.getHeadings(file).length > 0) return null;
    try {
      const content = await this.vault.cachedRead(file);
      const parsed = match(parseMetadata(content, this.settings.metadataScanCapBytes).headings);
      return parsed ? parsed.position.start.offset : null;
    } catch {
      return null;
    }
  }

  /** Private native-origin route. The source queue owns the intent, never its child render scope. */
  async navigateFromSource(request: SourceNavigationRequest, sourceLeaf: WorkspaceLeaf, validate: () => void): Promise<void> {
    const vault = this.vault, root = vault.root;
    const current = () => {
      if (this.vault !== vault || vault.root !== root) throw new ScopeCancelled();
      validate();
    };
    return sourceLeaf.runDocumentNavigation(async () => {
      let effectsStarted = false;
      try {
        current();
        let file: TFile | null;
        let subpath = "";
        if (request.kind === "file") file = request.file;
        else {
          file = this.metadataCache.getFirstLinkpathDest(request.linktext, request.sourcePath);
          const hash = request.linktext.indexOf("#");
          if (hash !== -1) subpath = request.linktext.slice(hash);
          if (!file) {
            const name = request.linktext.split("#")[0].trim();
            if (!name) return;
            current();
            effectsStarted = true;
            file = await vault.create(vault.availablePath("", name, "md"), "");
            current();
          }
        }
        if (vault.getFileByPath(file.path) !== file) throw new ScopeCancelled();
        const offset = subpath ? await this.resolveSubpathOffset(file, subpath) : null;
        current();
        if (vault.getFileByPath(file.path) !== file) throw new ScopeCancelled();
        const supported = file.extension === "canvas" || file.extension === "base" || file.extension === "md" || IMAGE_EXTENSIONS.has(file.extension);
        if (!supported) {
          // HTML and unsupported types retain their existing behavior after source validation.
          effectsStarted = true;
          await this.openFile(file, request.newTab, sourceLeaf);
          return;
        }
        const existing = !request.newTab ? this.workspace.findLeafForFile(file.path) : null;
        effectsStarted = true;
        const destination = existing ?? this.workspace.getLeaf(request.newTab, undefined, sourceLeaf);
        if (existing) existing.group.setActiveLeaf(existing);
        else await this.openFileInLeaf(destination, file, true, destination === sourceLeaf);
        // Source replacement is now intentional; subsequent checks belong to the destination.
        if (this.vault !== vault || vault.root !== root || destination.view?.getFile?.() !== file) throw new ScopeCancelled();
        const destinationView = destination.view;
        if (!existing && this.workspace.getActiveLeaf() !== destination) destination.group.setActiveLeaf(destination);
        if (this.vault !== vault || destination.view !== destinationView || destination.view?.getFile?.() !== file) throw new ScopeCancelled();
        if (offset !== null && destination.view instanceof MarkdownView) {
          const view = destination.view;
          await view.scrollToOffsetAsync(offset);
          if (this.vault !== vault || destination.view !== view || view.file !== file) throw new ScopeCancelled();
        }
      } catch (error) {
        if (effectsStarted && !(error instanceof SourceNavigationEffectFailure)) throw new SourceNavigationEffectFailure(error);
        throw error;
      }
    });
  }
  /**
   * `sourceLeaf` is the pane holding the document the link was clicked in.
   * Every in-app link handler that knows its own leaf passes it, so the
   * destination no longer depends on whether the click has already promoted
   * that pane to active — see `Workspace.getLeaf`.
   *
   * The `#anchor` follow-up deliberately still routes through
   * `revealOffsetInActiveMarkdownView`: by that point the file is open in
   * `sourceLeaf`, so its own `openFile` takes the `findLeafForFile`
   * short-circuit, which activates that leaf before the scroll.
   */
  async openLink(
    linktext: string,
    sourcePath: string,
    newTab: boolean,
    sourceLeaf?: WorkspaceLeaf | null
  ): Promise<void> {
    const dest = this.metadataCache.getFirstLinkpathDest(linktext, sourcePath);
    if (dest) {
      await this.openFile(dest, newTab, sourceLeaf);
      const hash = linktext.indexOf("#");
      if (hash !== -1) {
        const offset = await this.resolveSubpathOffset(dest, linktext.slice(hash));
        if (offset !== null) this.revealOffsetInActiveMarkdownView(dest, offset);
      }
    } else {
      // Unresolved link: create the note (Obsidian behavior)
      const name = linktext.split("#")[0].trim();
      if (!name) return;
      const file = await this.vault.create(this.vault.availablePath("", name, "md"), "");
      await this.openFile(file, newTab, sourceLeaf);
    }
  }

  private async readTemplate(path: string): Promise<string> {
    const resolved = templatePath(path);
    const file = this.vault.getAbstractFileByPath(resolved);
    if (!isTFile(file)) throw new Error(`Template not found: ${resolved}`);
    try { return await this.vault.read(file); }
    catch { throw new Error(`Could not read template: ${resolved}`); }
  }

  private chooseTemplate(onChoose: (file: TFile) => void): void {
    const files = templateFiles(this.vault.getMarkdownFiles(), this.templates.options.folder);
    if (!files.length) {
      this.notify(`No templates found in ${this.templates.options.folder || "the vault root"}. Add a Markdown template or update Settings → Templates.`);
      return;
    }
    const picker = new (class extends SuggestModal<TFile> {
      getItems(): TFile[] { return files; }
      getItemText(file: TFile): string { return file.path; }
      onChooseItem(file: TFile): void { onChoose(file); }
    })(this);
    picker.inputEl.placeholder = "Choose a template…";
    picker.open();
  }

  insertTemplate(): void {
    const view = this.getActiveMarkdownView();
    if (!this.templates.enabled || !view?.editor || !view.file || view.mode === "reading") return;
    const editor = view.editor;
    const file = view.file;
    const doc = editor.state.doc;
    const { from, to } = editor.state.selection.main;
    this.chooseTemplate(template => {
      void (async () => {
        try {
          const content = renderTemplate(await this.readTemplate(template.path), file.basename, moment(), this.templates.options);
          // A modal can outlive a tab switch, external edit, or editor rebuild.
          if (view.editor !== editor || view.file !== file || editor.state.doc !== doc) {
            this.notify("The target note changed. Choose Insert template again.");
            return;
          }
          editor.dispatch({ changes: { from, to, insert: content }, selection: { anchor: from + content.length } });
          editor.focus();
        } catch (err) {
          this.notify(`Could not insert template: ${err instanceof Error ? err.message : String(err)}`);
        }
      })();
    });
  }

  createNoteFromTemplate(): void {
    if (!this.templates.enabled) return;
    this.chooseTemplate(template => {
      new PromptModal(this, {
        placeholder: "New note name",
        initialValue: template.basename,
        onSubmit: name => {
          void (async () => {
            try {
              const basename = templateNoteName(name);
              const source = await this.readTemplate(template.path);
              const path = this.vault.availablePath("", basename, "md");
              const content = renderTemplate(source, pathName(path).replace(/\.md$/, ""), moment(), this.templates.options);
              const file = await this.vault.create(path, content);
              await this.openFile(file, false);
            } catch (err) {
              this.notify(`Could not create note from template: ${err instanceof Error ? err.message : String(err)}`);
            }
          })();
        },
      }).open();
    });
  }

  private insertTemplateDateTime(kind: "date" | "time"): void {
    const view = this.getActiveMarkdownView();
    if (!this.templates.enabled || !view?.editor || view.mode === "reading") return;
    const { from, to } = view.editor.state.selection.main;
    const insert = moment().format(kind === "date" ? this.templates.options.dateFormat : this.templates.options.timeFormat);
    view.editor.dispatch({ changes: { from, to, insert }, selection: { anchor: from + insert.length } });
    view.editor.focus();
  }

  async createNewNote(folder?: string, name?: string): Promise<void> {
    const path = name
      ? this.vault.availablePath(folder ?? "", name, "md")
      : this.vault.availablePath(folder ?? "", "Untitled", "md");
    const file = await this.vault.create(path, "");
    await this.openFile(file, false);
    if (!name) this.getActiveMarkdownView()?.beginTitleRename();
  }

  /**
   * Open today's daily note, creating it (under the configured folder/format)
   * if it doesn't exist yet. Shares `resolveDailyNoteSettings`/
   * `matchDailyNoteFile` with the "daily-notes" internalPlugins compat shim
   * (api/obsidian.ts) so Geode's own feature and hosted plugins (e.g.
   * Calendar, via obsidian-daily-notes-interface) agree on what "today's
   * note" means.
   */
  async openDailyNote(): Promise<void> {
    const settings = this.dailyNoteSettings;
    const today = moment();
    const key = today.format(settings.format);
    const index = matchDailyNoteFile(this.vault.getMarkdownFiles(), settings);
    let file = index.get(key) ?? null;
    if (!file) {
      const path = dailyNotePath(today, settings);
      try {
        const content = settings.template
          ? renderTemplate(await this.readTemplate(settings.template), pathName(path).replace(/\.md$/, ""), today, this.templates.options)
          : `# ${key}\n\n`;
        file = await this.vault.create(path, content);
      } catch (err) {
        this.notify(`Could not create daily note: ${err instanceof Error ? err.message : String(err)}`);
        return;
      }
    }
    await this.openFile(file, false);
  }

  /** Show the Unique note creator ribbon icon only while the core plugin is enabled. */
  syncUniqueNoteRibbon(): void {
    if (this.uniqueNoteRibbonEl) this.uniqueNoteRibbonEl.hidden = !this.uniqueNotes.enabled;
  }

  /**
   * Create a note named by the current time in the configured format/folder
   * (next free timestamp on collision), seeded from the optional template,
   * and open it. Shares the Daily notes date-format and Templates rendering.
   */
  async createUniqueNote(): Promise<void> {
    if (!this.uniqueNotes.enabled) return;
    const settings = this.uniqueNotes.options;
    try {
      const { path, name, time } = uniqueNotePath(moment(), settings, p => !!this.vault.getAbstractFileByPath(p));
      const content = settings.template
        ? renderTemplate(await this.readTemplate(settings.template), name, time, this.templates.options)
        : "";
      const file = await this.vault.create(path, content);
      await this.openFile(file, false);
    } catch (err) {
      this.notify(`Could not create unique note: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // --- Bookmarks -----------------------------------------------------------

  /**
   * Apply a pure mutation from `bookmarks.ts` to the in-memory model,
   * persist it to ".geode/bookmarks.json", and notify any open
   * `BookmarksView` (and other listeners, e.g. File Explorer's context menu
   * label) to refresh. Every Bookmarks mutation — from the Bookmarks pane
   * itself or from File Explorer's "Bookmark" menu item — goes through this
   * single path so persistence and change notification never get missed.
   */
  async mutateBookmarks(fn: (root: BookmarksRoot) => BookmarksRoot): Promise<void> {
    this.bookmarksRoot = fn(this.bookmarksRoot);
    await this.host.config.write("bookmarks", this.bookmarksRoot);
    this.workspace.trigger("bookmarks-changed");
  }

  /** Toggle a file bookmark on/off (Obsidian's "Bookmark"/"Un-bookmark" File Explorer menu item). */
  async toggleBookmarkFile(file: TFile): Promise<void> {
    const existing = findBookmarkByPath(this.bookmarksRoot, file.path);
    if (existing) {
      await this.mutateBookmarks((root) => removeBookmark(root, existing.id));
      this.notify(`Un-bookmarked "${file.name}"`);
    } else {
      await this.mutateBookmarks((root) =>
        addBookmark(root, { type: "file", id: crypto.randomUUID(), path: file.path })
      );
      this.notify(`Bookmarked "${file.name}"`);
    }
  }

  /** Toggle a folder bookmark on/off (Obsidian's "Bookmark"/"Un-bookmark" File Explorer folder menu item). */
  async toggleBookmarkFolder(folder: { path: string; name: string }): Promise<void> {
    const existing = findBookmarkByPath(this.bookmarksRoot, folder.path);
    if (existing) {
      await this.mutateBookmarks((root) => removeBookmark(root, existing.id));
      this.notify(`Un-bookmarked "${folder.name}"`);
    } else {
      await this.mutateBookmarks((root) =>
        addBookmark(root, { type: "folder", id: crypto.randomUUID(), path: folder.path })
      );
      this.notify(`Bookmarked "${folder.name}"`);
    }
  }

  /**
   * Bookmark a Search query (spec: Search pane three-dot menu). De-dupes on an
   * exact query match so bookmarking the same search twice is a no-op notice.
   */
  async addSearchBookmark(query: string): Promise<void> {
    const q = query.trim();
    if (!q) {
      this.notify("Enter a search query before bookmarking it");
      return;
    }
    if (findBookmark(this.bookmarksRoot, (b) => b.type === "search" && b.query === q)) {
      this.notify("That search is already bookmarked");
      return;
    }
    await this.mutateBookmarks((root) =>
      addBookmark(root, { type: "search", id: crypto.randomUUID(), query: q })
    );
    this.notify(`Bookmarked search "${q}"`);
  }

  /** Bookmark a heading in a file (spec: right-click heading / "Bookmark heading under cursor"). De-dupes on path+heading. */
  async addHeadingBookmark(file: TFile, heading: { heading: string; level: number }): Promise<void> {
    if (
      findBookmark(
        this.bookmarksRoot,
        (b) => b.type === "heading" && b.path === file.path && b.heading === heading.heading
      )
    ) {
      this.notify("That heading is already bookmarked");
      return;
    }
    await this.mutateBookmarks((root) =>
      addBookmark(root, {
        type: "heading",
        id: crypto.randomUUID(),
        path: file.path,
        heading: heading.heading,
        level: heading.level,
      })
    );
    this.notify(`Bookmarked heading "${heading.heading}"`);
  }

  /** Bookmark a block by its `^blockId` (spec: "Bookmark block under cursor"). De-dupes on path+blockId. */
  async addBlockBookmark(file: TFile, blockId: string): Promise<void> {
    if (
      findBookmark(
        this.bookmarksRoot,
        (b) => b.type === "block" && b.path === file.path && b.blockId === blockId
      )
    ) {
      this.notify("That block is already bookmarked");
      return;
    }
    await this.mutateBookmarks((root) =>
      addBookmark(root, { type: "block", id: crypto.randomUUID(), path: file.path, blockId })
    );
    this.notify(`Bookmarked block ^${blockId}`);
  }

  /** Bookmark a web URL (spec: Web Viewer three-dot menu). De-dupes on the exact URL. */
  async addLinkBookmark(url: string, title?: string): Promise<void> {
    const u = url.trim();
    if (!u) {
      this.notify("No URL to bookmark");
      return;
    }
    if (findBookmark(this.bookmarksRoot, (b) => b.type === "link" && b.url === u)) {
      this.notify("That page is already bookmarked");
      return;
    }
    await this.mutateBookmarks((root) =>
      addBookmark(root, {
        type: "link",
        id: crypto.randomUUID(),
        url: u,
        ...(title ? { title } : {}),
      })
    );
    this.notify(`Bookmarked "${title || u}"`);
  }

  /** Bookmark the global Graph view (spec: Graph tab right-click). De-dupes so at most one graph bookmark exists. */
  async addGraphBookmark(): Promise<void> {
    if (findBookmark(this.bookmarksRoot, (b) => b.type === "graph")) {
      this.notify("The graph is already bookmarked");
      return;
    }
    await this.mutateBookmarks((root) => addBookmark(root, { type: "graph", id: crypto.randomUUID() }));
    this.notify("Bookmarked graph");
  }

  /**
   * Bulk-bookmark every leaf in a tab group (spec: tab-group dropdown →
   * "Bookmark [N] tabs"). File leaves become file bookmarks, Web Viewer leaves
   * become link bookmarks; anything else (empty tabs, settings, etc.) is
   * skipped. All adds are batched through a single `mutateBookmarks` so the
   * pane refreshes and persists once. Already-bookmarked paths/URLs are not
   * duplicated.
   */
  async bookmarkLeaves(leaves: WorkspaceLeaf[]): Promise<void> {
    const toAdd: Bookmark[] = [];
    const seenPaths = new Set<string>();
    const seenUrls = new Set<string>();
    for (const leaf of leaves) {
      const view = leaf.view;
      const file = view?.getFile?.() ?? null;
      if (file) {
        if (seenPaths.has(file.path) || findBookmarkByPath(this.bookmarksRoot, file.path)) continue;
        seenPaths.add(file.path);
        toAdd.push({ type: "file", id: crypto.randomUUID(), path: file.path });
        continue;
      }
      if (view?.viewType === "webviewer") {
        const url = (view.getState?.() as { url?: string } | undefined)?.url;
        if (!url || seenUrls.has(url)) continue;
        if (findBookmark(this.bookmarksRoot, (b) => b.type === "link" && b.url === url)) continue;
        seenUrls.add(url);
        toAdd.push({ type: "link", id: crypto.randomUUID(), url });
      }
    }
    if (!toAdd.length) {
      this.notify("No bookmarkable tabs to add");
      return;
    }
    await this.mutateBookmarks((root) => toAdd.reduce((acc, bm) => addBookmark(acc, bm), root));
    this.notify(`Bookmarked ${toAdd.length} tab${toAdd.length === 1 ? "" : "s"}`);
  }

  /**
   * Open the target of a bookmark (spec: "Selecting a bookmark opens the
   * item"). Dispatches per bookmark type — file/heading/block open the note and
   * (for heading/block) scroll to the right spot; search reveals the Search
   * pane and re-runs the query; link opens the Web Viewer; graph opens the
   * global Graph view; folder reveals the File Explorer pane (Geode has no
   * reveal-to-a-specific-folder affordance yet, so this is a pane reveal + a
   * Notice — flagged for a later pass).
   */
  async openBookmark(bm: Bookmark, newTab = false): Promise<void> {
    switch (bm.type) {
      case "file": {
        const file = this.vault.getFileByPath(bm.path);
        if (file) await this.openFile(file, newTab);
        else this.notify(`"${bm.path}" no longer exists in the vault`);
        return;
      }
      case "folder": {
        const folder = this.vault.getAbstractFileByPath(bm.path);
        const leaf = this.workspace.getLeavesOfType("file-explorer")[0];
        if (leaf) this.workspace.revealLeaf(leaf);
        this.notify(folder ? `Folder: ${bm.path}` : `"${bm.path}" no longer exists in the vault`);
        return;
      }
      case "search":
        this.openSearch(bm.query);
        return;
      case "heading": {
        const file = this.vault.getFileByPath(bm.path);
        if (!file) {
          this.notify(`"${bm.path}" no longer exists in the vault`);
          return;
        }
        const headings = this.metadataCache.getFileCache(file)?.headings ?? [];
        const match =
          headings.find((h) => h.heading === bm.heading && h.level === bm.level) ??
          headings.find((h) => h.heading === bm.heading);
        this.revealOffsetInActiveMarkdownView(file, match?.position.start.offset ?? 0);
        return;
      }
      case "block": {
        const file = this.vault.getFileByPath(bm.path);
        if (!file) {
          this.notify(`"${bm.path}" no longer exists in the vault`);
          return;
        }
        let offset = 0;
        try {
          const content = await this.vault.cachedRead(file);
          let acc = 0;
          for (const line of content.split("\n")) {
            if (line.trimEnd().endsWith(`^${bm.blockId}`)) {
              offset = acc;
              break;
            }
            acc += line.length + 1;
          }
        } catch {
          /* fall back to offset 0 */
        }
        this.revealOffsetInActiveMarkdownView(file, offset);
        return;
      }
      case "link":
        await this.openWebViewer(bm.url);
        return;
      case "graph":
        await this.openGraphView();
        return;
      default:
        // Unreachable for the known union, but a corrupt or newer-versioned
        // config could carry an unknown type — notify and ignore rather than
        // fall through silently.
        this.notify(`Can't open bookmark of unknown type "${(bm as { type?: string }).type}"`);
        return;
    }
  }

  /**
   * Bookmark a batch of vault paths (spec: File Explorer multi-select →
   * "Bookmark all"). Each path becomes a file or folder bookmark depending on
   * what it resolves to; already-bookmarked and missing paths are skipped. All
   * adds go through a single `mutateBookmarks` so the pane refreshes once.
   */
  async bookmarkPaths(paths: string[]): Promise<void> {
    const toAdd: Bookmark[] = [];
    for (const path of paths) {
      if (findBookmarkByPath(this.bookmarksRoot, path)) continue;
      const abstractFile = this.vault.getAbstractFileByPath(path);
      if (!abstractFile) continue;
      const type = isTFile(abstractFile) ? "file" : "folder";
      toAdd.push({ type, id: crypto.randomUUID(), path });
    }
    if (!toAdd.length) {
      this.notify("All selected items are already bookmarked");
      return;
    }
    await this.mutateBookmarks((root) => toAdd.reduce((acc, bm) => addBookmark(acc, bm), root));
    this.notify(`Bookmarked ${toAdd.length} item${toAdd.length === 1 ? "" : "s"}`);
  }

  openEmptyTab(group: TabGroup) {
    const leaf = group.createLeaf();
    leaf.setView(new EmptyView(this));
  }

  /** Restore the saved per-vault workspace layout, or open an empty tab if there's none. */
  private async restoreWorkspaceLayout(): Promise<void> {
    this.restoringLayout = true;
    let restored = false;
    try {
      const saved = (await this.host.config.read("workspace")) as PersistedWorkspace | null;
      if (saved && (saved.version === 1 || saved.version === 2 || saved.version === 3)) {
        restored = await this.workspace.deserialize(saved);
      }
    } catch (err) {
      console.error("Failed to restore workspace layout", err);
    } finally {
      this.restoringLayout = false;
    }
    if (!restored) this.openEmptyTab(this.workspace.activeGroup);
  }

  /** Debounced persist of the current layout to `.geode/workspace.json`. */
  private scheduleSaveLayout(): void {
    if (this.restoringLayout) return;
    // Belt and braces on top of deferred restore. In crash-recovery mode
    // `PluginManager.initialize()` returns before enabling any plugin, so zero
    // plugin view factories exist for the whole session. Deferral already makes
    // the save lossless, but a recovery launch is precisely the moment a
    // regression here would be unrecoverable — the user's real layout would be
    // overwritten before they ever clicked "Restart with plugins". Not saving
    // at all is strictly safer than saving a layout assembled without plugins.
    //
    // Tradeoff, accepted: layout tweaks made during a recovery session (moving
    // a tab, resizing a sidebar) are not persisted. Recovery sessions are short
    // and end in a reload.
    if (this.pluginManager?.isRecoveryMode()) return;
    if (this.saveLayoutTimer) clearTimeout(this.saveLayoutTimer);
    this.saveLayoutTimer = setTimeout(() => {
      this.saveLayoutTimer = null;
      this.host.config.write("workspace", this.workspace.serialize()).catch((err) => {
        console.error("Failed to save workspace layout", err);
      });
    }, 400);
  }

  openQuickSwitcher() {
    new QuickSwitcherModal(this).open();
  }

  private createMobileNavigation(): HTMLElement {
    const navigation = document.createElement("nav");
    navigation.className = "mobile-navigation";
    navigation.setAttribute("aria-label", "Mobile navigation");
    const addAction = (label: string, icon: string, action: (button: HTMLButtonElement) => void) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "mobile-navigation-action";
      button.setAttribute("aria-label", label);
      setIcon(button, icon);
      const text = document.createElement("span");
      text.textContent = label;
      button.appendChild(text);
      button.addEventListener("touchend", (event) => {
        // WKWebView can consume the first compatibility click while moving
        // focus into web content after launch. A completed touch is already
        // the user's activation; preventing its synthetic click keeps the
        // action exactly-once while keyboard/mouse activation stays intact.
        event.preventDefault();
        action(button);
      }, { passive: false });
      button.addEventListener("click", () => action(button));
      navigation.appendChild(button);
    };

    addAction("Files", "files", (button) => {
      const leaf = this.workspace.getLeavesOfType("file-explorer")[0];
      if (leaf) this.workspace.presentMobileSidebarLeaf("left", leaf, button);
    });
    addAction("Search", "search", (button) => {
      const leaf = this.workspace.getLeavesOfType("search")[0];
      const view = leaf?.view as SearchView | null;
      if (!leaf || !view) return;
      view.setQuery("");
      this.workspace.presentMobileSidebarLeaf("left", leaf, button);
      requestAnimationFrame(() =>
        this.workspace.leftSidebar.containerEl.querySelector<HTMLInputElement>(".search-input")?.focus()
      );
    });
    addAction("New note", "file-plus-2", () => void this.createNewNote());
    addAction("Details", "panel-right", (button) => this.workspace.presentCurrentMobileSidebar("right", button));
    addAction("More", "ellipsis", (button) => {
      this.showMenu(new MouseEvent("click"), [
        { title: "Quick switcher", icon: "arrow-left-right", action: () => this.openQuickSwitcher() },
        { title: "Commands", icon: "terminal", action: () => this.openCommandPalette() },
        { title: "Settings", icon: "settings", action: () => this.setting.open() },
      ], { anchor: button, horizontalAlign: "end", menuClass: "mod-mobile-more" });
    });
    return navigation;
  }

  /**
   * iOS WKWebView does not resize the layout viewport for the software keyboard. It scrolls the page to
   * reveal the focused field and reports the visible region through the visual viewport. Publish that
   * region so the shell can pin itself to it (fixed, offset by `offsetTop`, sized to `height`) instead
   * of riding the document scroll, which used to leave a blank band above the header.
   */
  private trackMobileVisualViewport(): void {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const root = document.documentElement;
    const update = () => {
      // The layout viewport keeps its full height under the keyboard, so a visual viewport much shorter
      // than it (without pinch zoom, which also shrinks it) means the keyboard is covering the bottom.
      // Outside that state the shell sizes itself with plain CSS (100dvh), which tracks ordinary window
      // resizes and rotation without waiting on a script round trip.
      const covered = window.innerHeight - viewport.height - viewport.offsetTop;
      const keyboardOpen = document.body.classList.contains("is-mobile")
        && viewport.scale <= 1.01 && covered > KEYBOARD_MIN_COVER_PX;
      document.body.classList.toggle("is-keyboard-open", keyboardOpen);
      if (keyboardOpen) {
        root.style.setProperty("--geode-visual-viewport-top", `${Math.max(0, viewport.offsetTop)}px`);
        root.style.setProperty("--geode-visual-viewport-height", `${Math.max(0, viewport.height)}px`);
      } else {
        root.style.removeProperty("--geode-visual-viewport-top");
        root.style.removeProperty("--geode-visual-viewport-height");
      }
    };
    viewport.addEventListener("resize", update, { passive: true });
    viewport.addEventListener("scroll", update, { passive: true });
    update();
  }

  openCommandPalette() {
    new CommandPaletteModal(this).open();
  }

  openSearch(query: string) {
    const leaf = this.workspace.getLeavesOfType("search")[0];
    const view = leaf?.view as SearchView | null;
    if (!leaf || !view) return;
    this.workspace.revealLeaf(leaf);
    view.setQuery(query);
  }

  /** Construct a fresh MarkdownView bound to this app (used by WorkspaceLeaf.openFile for hosted plugins). */
  createMarkdownView(): MarkdownView {
    return new MarkdownView(this);
  }

  /** Construct a fresh file-backed JSON Canvas view (used during workspace restore). */
  createCanvasView(): CanvasView {
    return new CanvasView(this);
  }

  /** Construct a fresh file-backed image view (used during workspace restore). */
  createImageView(): ImageView {
    return new ImageView(this);
  }

  /** Construct the "No file is open" placeholder view (used when restoring/cleaning up empty leaves). */
  createEmptyView(): View {
    return new EmptyView(this);
  }

  getActiveMarkdownView(): MarkdownView | null {
    const view = this.workspace.getActiveLeaf()?.view;
    return view instanceof MarkdownView ? view : null;
  }

  promptCommentForSelection(view: MarkdownView): void {
    const file = view.file;
    const range = view.getSelectedRange();
    if (!file || !range) {
      // Report why, not just that it failed. A selection that overlaps a
      // heading marker or bullet is auto-narrowed, so anything still rejected
      // here has a specific cause worth naming.
      this.notify(view.describeCommentRangeRejection() ?? "Select text in a note to add a comment");
      return;
    }
    new PromptModal(this, {
      placeholder: "Add a comment…",
      onSubmit: (body) => void this.comments.create(file, range, body, { type: "user", name: "You" })
        .then(async (thread) => { if (view.file !== file) return; await view.revealCommentAsync(thread.id); this.showComments(); })
        .catch((error) => this.notify(error instanceof Error ? error.message : "Could not add comment")),
    }).open();
  }

  promptReplyComment(thread: CommentThread): void {
    new PromptModal(this, {
      placeholder: "Reply…",
      onSubmit: (body) => void this.comments.reply(thread.file, thread.id, body, { type: "user", name: "You" })
        .catch((error) => this.notify(error instanceof Error ? error.message : "Could not reply")),
    }).open();
  }

  promptEditComment(thread: CommentThread, message: CommentMessage): void {
    new PromptModal(this, {
      placeholder: "Edit comment…",
      initialValue: message.body,
      onSubmit: (body) => void this.comments.editMessage(thread.file, thread.id, message.id, body)
        .catch((error) => this.notify(error instanceof Error ? error.message : "Could not edit comment")),
    }).open();
  }

  revealComment(thread: CommentThread): void {
    void this.openMarkdownForReveal(thread.file).then(async view => {
      if (!view) return;
      await view.revealCommentAsync(thread.id); this.selectComment(thread.id);
    }).catch(error => { if (!(error instanceof ScopeCancelled)) this.notify(error instanceof Error ? error.message : "Could not reveal this comment."); });
  }

  selectComment(threadId: string): void {
    this.showComments();
    this.commentsView?.selectThread(threadId);
  }

  reattachComment(thread: CommentThread): void {
    const view = this.getActiveMarkdownView();
    const range = view?.file?.path === thread.file.path ? view.getSelectedRange() : null;
    if (!range) { this.notify("Select replacement text in the note first"); return; }
    void this.comments.reattach(thread.file, thread.id, range)
      .catch((error) => this.notify(error instanceof Error ? error.message : "Could not reattach comment"));
  }

  reportCommentMutation(operation: Promise<unknown>): void {
    void operation.catch((error) => this.notify(error instanceof Error ? error.message : "Could not update comment"));
  }

  private showComments(): void {
    if (!this.commentsView) return;
    this.workspace.rightSidebar.show(this.commentsView);
  }

  private async openMarkdownForReveal(file: TFile): Promise<MarkdownView | null> {
    const vault = this.vault; const path = file.path;
    const existing = this.workspace.findLeafForFile(path);
    const leaf = existing ?? this.workspace.getLeaf(false);
    if (existing) existing.group.setActiveLeaf(existing);
    else await this.openFileInLeaf(leaf, file);
    const view = leaf.view;
    if (this.vault !== vault || file.path !== path || !(view instanceof MarkdownView) || view.file?.path !== path) return null;
    return view;
  }

  revealOffsetInActiveMarkdownView(file: TFile, offset: number): void {
    void this.openMarkdownForReveal(file).then(view => view?.scrollToOffsetAsync(offset)).catch(error => {
      if (!(error instanceof ScopeCancelled)) this.notify(error instanceof Error ? error.message : "Could not reveal this note position.");
    });
  }

  /**
   * Rename a file and rewrite links in every note that references it. Thin
   * wrapper over `moveVaultPath`, the single link-updating move path.
   */
  async renameFileWithLinkUpdate(file: TFile, newPath: string): Promise<void> {
    this.workspace.iterateLeaves(leaf => {
      const view = leaf.view;
      if (view instanceof MarkdownView && view.file?.path === file.path && view.isConflictReadOnly()) throw new Error("Resolve this note's local recovery before renaming it.");
    });
    await this.moveVaultPath(file.path, newPath);
  }

  /**
   * Move or rename a vault file OR folder and keep links valid: the one code
   * path behind the file explorer drag, the rename UIs, `FileManager` and
   * plugin tools. Everything is validated (paths, source exists, target free
   * in the index AND on disk, no read-only-conflict notes affected) and every
   * rewrite is computed before the first write. Returns the requested move and
   * the vault paths (post-move) of notes whose content changed.
   */
  async moveVaultPath(from: string, to: string): Promise<VaultMoveResult> {
    assertValidMove(from, to);
    const item = this.vault.getAbstractFileByPath(from);
    if (!item) throw new Error(`Cannot move: "${from}" does not exist in the vault`);
    // A case-only rename (low.md -> Low.md) hits itself on a case-insensitive
    // filesystem: the disk match is the source, not a collision. Only an
    // indexed entry at `to` can be a different file there.
    const caseOnly = to !== from && to.toLowerCase() === from.toLowerCase();
    const occupied = caseOnly ? this.vault.getAbstractFileByPath(to) : this.vault.getAbstractFileByPath(to) || await this.vault.adapter.exists(to);
    if (occupied) throw new Error(`Cannot move "${from}": "${to}" already exists`);
    const missingParents: string[] = [];
    for (let parent = pathParent(to); parent; parent = pathParent(parent)) {
      const existing = this.vault.getAbstractFileByPath(parent);
      if (existing && existing.kind === "file") throw new Error(`Cannot move to "${to}": "${parent}" is a file`);
      if (!existing) missingParents.unshift(parent);
    }

    const allFiles = this.vault.getFiles().map(file => file.path);
    const moves = collectMoves(allFiles, from, to, item.kind === "folder");
    const nameKeys = new Set<string>();
    for (const oldPath of moves.keys()) {
      const name = pathName(oldPath).toLowerCase();
      nameKeys.add(name);
      nameKeys.add(name.replace(/\.md$/, ""));
    }
    const sourceFiles = this.vault.getMarkdownFiles().filter(note => moves.has(note.path) || this.mentionsAnyName(note.path, nameKeys));
    const sources: { path: string; text: string }[] = [];
    for (const note of sourceFiles) sources.push({ path: note.path, text: await this.vault.read(note) });
    const rewrites = planLinkRewrites({ files: allFiles, moves, sources });

    const affected = new Set<string>([...moves.keys(), ...rewrites.keys()]);
    const leavesToRefresh: { view: MarkdownView; group: { renderTabs(): void }; oldPath: string }[] = [];
    this.workspace.iterateLeaves(leaf => {
      const view = leaf.view;
      if (!(view instanceof MarkdownView) || !view.file || !affected.has(view.file.path)) return;
      if (view.isConflictReadOnly()) throw new Error("Resolve affected notes' local recovery before renaming this file.");
      if (moves.has(view.file.path)) leavesToRefresh.push({ view, group: leaf.group, oldPath: view.file.path });
    });

    for (const parent of missingParents) await this.vault.createFolder(parent);
    await this.vault.rename(item as TFile | TFolder, to);
    const updatedNotes: string[] = [];
    for (const [oldPath, text] of rewrites) {
      const newPath = moves.get(oldPath) ?? oldPath;
      const note = this.vault.getFileByPath(newPath);
      if (!note) throw new Error(`Moved "${from}" but could not update links in "${newPath}"`);
      await this.vault.modify(note, text);
      updatedNotes.push(newPath);
    }
    for (const { view, group, oldPath } of leavesToRefresh) {
      const moved = this.vault.getFileByPath(moves.get(oldPath)!);
      if (!moved) continue;
      try { await view.setFile(moved); }
      catch (error) { this.notify(`The file was renamed, but its pane could not refresh: ${error instanceof Error ? error.message : "presentation unavailable"}`); }
      group.renderTabs();
    }
    return { moved: [{ from, to }], updatedNotes: updatedNotes.sort() };
  }

  /** True when a cached link in `path` targets a file whose (lowercased) name is in `nameKeys`; uncached notes count as possible. */
  private mentionsAnyName(path: string, nameKeys: ReadonlySet<string>): boolean {
    const meta = this.metadataCache.getCache(path);
    if (!meta) return true;
    for (const ref of metadataReferences(meta)) {
      const last = ref.link.split("#")[0].split("^")[0].split("/").pop()!.trim().toLowerCase();
      if (nameKeys.has(last) || nameKeys.has(last.replace(/\.md$/, ""))) return true;
    }
    return false;
  }

  /** One validated rename path shared by inline title, menus, explorer, and commands. */
  async renameFile(file: TFile, basename: string): Promise<boolean> {
    const result = renamePathForBasename(file.path, basename);
    if (!result.ok) {
      this.notify(result.error);
      return false;
    }
    if (result.path === file.path) return true;
    if (this.vault.getAbstractFileByPath(result.path)) {
      this.notify(`A file named "${basename.trim()}" already exists`);
      return false;
    }
    try {
      await this.renameFileWithLinkUpdate(file, result.path);
      return true;
    } catch (error) {
      console.error("Failed to rename file", error);
      this.notify(`Could not rename "${file.name}"`);
      return false;
    }
  }

  promptRenameResource(resource: TFile | TFolder): void {
    new PromptModal(this, {
      placeholder: "New name",
      initialValue: isTFile(resource) ? resource.basename : resource.name,
      onSubmit: async (name) => {
        if (isTFile(resource)) {
          await this.renameFile(resource, name);
          return;
        }
        const trimmed = name.trim();
        if (!trimmed || /[\\/:#|^\[\]]/.test(trimmed)) {
          this.notify("Invalid folder name");
          return;
        }
        const newPath = `${resource.parent ? resource.parent + "/" : ""}${trimmed}`;
        if (this.vault.getAbstractFileByPath(newPath)) {
          this.notify(`A folder named "${trimmed}" already exists`);
          return;
        }
        try {
          await this.moveVaultPath(resource.path, newPath);
        } catch (error) {
          console.error("Failed to rename folder", error);
          this.notify(`Could not rename "${resource.name}"`);
        }
      },
    }).open();
  }

  promptNewFolder(parent: TFolder): void {
    new PromptModal(this, {
      placeholder: "Folder name",
      onSubmit: async (name) => {
        const trimmed = name.trim();
        if (!trimmed || /[\\/:#|^\[\]]/.test(trimmed)) {
          this.notify("Invalid folder name");
          return;
        }
        const path = `${parent.path}/${trimmed}`;
        if (this.vault.getAbstractFileByPath(path)) {
          this.notify(`A folder named "${trimmed}" already exists`);
          return;
        }
        try {
          await this.vault.createFolder(path);
        } catch (error) {
          console.error("Failed to create folder", error);
          this.notify(`Could not create folder "${trimmed}"`);
        }
      },
    }).open();
  }

  async deleteResource(resource: TFile | TFolder): Promise<void> {
    const message = isTFile(resource)
      ? `Delete "${resource.name}"? It will be moved to the system trash.`
      : `Delete folder "${resource.name}" and all its contents?`;
    if (confirm(message)) await this.vault.trash(resource);
  }

  showDocumentMenu(e: MouseEvent, leaf: WorkspaceLeaf, options: { anchor?: HTMLElement } = {}): void {
    const file = leaf.view?.getFile?.() ?? null;
    if (!file) return;
    const items = composeMenu(this.actions, {
      leaf,
      file,
      resource: file,
      view: leaf.view instanceof MarkdownView ? leaf.view : null,
    }, DOCUMENT_MENU_SPEC);
    // Same build-then-fire-then-show pattern as `file-explorer.ts`'s
    // file/folder menus — see `buildMenu`'s doc comment. Source id mirrors
    // Obsidian's view-header "more options" (⋮) button; `leaf` is passed as
    // the optional 4th arg since (unlike the file explorer) one is available
    // here.
    const menu = this.buildMenu(items);
    this.workspace.trigger("file-menu", menu, file, "more-options", leaf);
    if (options.anchor) {
      menu.showAtElement(options.anchor);
    } else {
      menu.showAtMouseEvent(e);
    }
  }

  resourceMenuItems(resource: TFile | TFolder) {
    return composeMenu(this.actions, {
      file: isTFile(resource) ? resource : null,
      resource,
    }, DOCUMENT_MENU_SPEC);
  }

  folderMenuItems(folder: TFolder) {
    return composeMenu(this.actions, { resource: folder }, FOLDER_MENU_SPEC);
  }

  /** Page actions for a live Web Viewer toolbar's "More options" menu; deferred placeholders intentionally provide none. */
  webPageMenuItems(view: WebView) {
    return composeMenu(this.actions, { webView: view, reloadable: view, leaf: null }, WEB_TAB_MENU_SPEC);
  }

  // --- UI helpers ---------------------------------------------------------

  notify(message: string, timeout = 4000) {
    createDismissibleNotice(message, timeout);
  }

  /**
   * Build (but do not show) a Menu populated with `items`. Factored out of
   * `showMenu` so callers that need plugins to add items via a workspace
   * event (`file-menu`, `editor-menu`) can populate the built-ins, fire the
   * event synchronously so plugin `menu.addItem(...)` calls land in the same
   * `entries` list, and only then show the merged menu. Menu items added
   * without an explicit `.setSection(...)` (as plugins typically do) get no
   * `data-section`, which differs from built-ins' `"default"` section — the
   * Menu's group renderer already inserts a separator whenever the section
   * changes between adjacent entries, so plugin items automatically land
   * after a separator following the built-ins with no extra bookkeeping here.
   */
  buildMenu(items: ContextMenuItemSpec[], menuClass?: string): Menu {
    const menu = new Menu();
    // Keep the pre-v0.8 selectors during the core-menu migration. The shared
    // Obsidian-compatible DOM remains canonical (`.menu` / `.menu-item`).
    menu.dom.classList.add("context-menu");
    if (menuClass) menu.dom.classList.add(menuClass);
    for (const item of items) {
      menu.addItem((menuItem) => {
        menuItem.dom.classList.add("context-menu-item");
        menuItem
          .setTitle(item.title)
          .setIcon(item.icon ?? null)
          .setChecked(item.checked ?? false)
          .setDisabled(item.disabled ?? false)
          .setSection(item.section ?? "default")
          .onClick(item.submenu
            ? () => this.showMenu(new MouseEvent("click"), item.submenu!, { anchor: menuItem.dom })
            : (item.action ?? (() => {})));
        menuItem.dom.classList.toggle("has-submenu", !!item.submenu);
        if (item.submenu) menuItem.dom.setAttribute("aria-haspopup", "menu");
        menuItem.dom.classList.toggle("is-warning", item.warning ?? false);
      });
    }
    return menu;
  }

  showMenu(
    e: MouseEvent,
    items: ContextMenuItemSpec[],
    options: { anchor?: HTMLElement; horizontalAlign?: "start" | "end"; menuClass?: string } = {}
  ): Menu {
    const menu = this.buildMenu(items, options.menuClass);
    if (options.anchor) {
      menu.showAtElement(options.anchor, { horizontalAlign: options.horizontalAlign });
    } else {
      menu.showAtMouseEvent(e);
    }
    return menu;
  }

  /** Open the Obsidian-compatible context menu for a main-area tab. */
  showTabContextMenu(e: MouseEvent, leaf: WorkspaceLeaf): void {
    e.preventDefault();
    e.stopPropagation();
    const file = leaf.view?.getFile?.() ?? null;
    const items = composeMenu(this.actions, {
      leaf,
      file,
      resource: file,
      ...this.viewActionContext(leaf.view),
    }, TAB_MENU_SPEC);
    // Same build-then-fire-then-show pattern as `showDocumentMenu` and
    // `file-explorer.ts`'s file/folder menus — see `buildMenu`'s doc comment.
    // Source id mirrors Obsidian's tab-header context menu; `leaf` is passed
    // as the optional 4th arg since one is available here (the file explorer
    // has none). Unlike `showDocumentMenu`, this must still show the
    // built-in tab menu for a file-less tab (e.g. a Web Viewer or Graph tab),
    // so it does not early-return on a null file — it just skips firing the
    // event, since Obsidian's `file-menu` always receives a real `TFile`.
    const menu = this.buildMenu(items);
    if (file) this.workspace.trigger("file-menu", menu, file, "tab-header", leaf);
    menu.showAtMouseEvent(e);
  }

  private showCollectionPicker(leaf: WorkspaceLeaf): void {
    if (!(leaf.group instanceof TabGroup)) return;
    const group = leaf.group;
    const items = group.collections.map((collection, index) => ({
      title: `${collection.name} (${collection.color}, ${index + 1})`,
      checked: leaf.collectionId === collection.id,
      action: () => group.addLeafToCollection(leaf, collection.id),
    }));
    if (!items.length) return;
    this.showMenu(new MouseEvent("click", { clientX: 0, clientY: 0 }), items, { anchor: leaf.tabEl });
  }

  applySettings(emitCssChange = true) {
    const resolvedTheme = resolveTheme(this.settings.theme, osPrefersDark());
    document.body.classList.toggle("theme-dark", resolvedTheme === "dark");
    document.body.classList.toggle("theme-light", resolvedTheme === "light");
    this.syncOsAppearanceWatcher();
    document.body.classList.toggle("is-readable-line-length", this.settings.readableLineLength);
    document.body.classList.toggle("show-ribbon", this.settings.showRibbon);
    document.body.classList.toggle("show-status-bar", this.settings.showStatusBar);
    document.body.style?.setProperty("--font-text-size", `${this.settings.baseFontSize}px`);
    // Real Obsidian hides .view-header entirely unless <body> has this class
    // (`body:not(.show-view-header):not(.is-phone) .view-header { display: none }`).
    // Geode always shows it — there's no settings toggle for this yet.
    document.body.classList.add("show-view-header");
    this.syncWindowBackgroundColor();
    // Obsidian's own event name. Anything whose appearance was baked from
    // theme CSS variables at build time — today, rendered Mermaid diagrams —
    // re-derives it here instead of keeping the colors it was born with.
    // Optional-chained defensively: `workspace` is only assigned once a vault
    // is opened, and applySettings() is reachable from the settings tab.
    for (const leaf of this.workspace?.getLeavesOfType?.("markdown") ?? []) {
      if (leaf.view instanceof MarkdownView) leaf.view.applyEditorSettings();
    }
    if (emitCssChange) this.workspace?.trigger("css-change");
  }

  private getVaultConfig(key: string): unknown {
    switch (key) {
      case "baseFontSize": return this.settings.baseFontSize;
      case "foldHeading": return this.settings.foldHeading;
      case "foldIndent": return this.settings.foldIndent;
      case "showLineNumber": return this.settings.showLineNumber;
      case "readableLineLength": return this.settings.readableLineLength;
      case "theme":
        if (this.settings.theme === "auto") return "system";
        return this.settings.theme === "dark" ? "obsidian" : "moonstone";
      default: return undefined;
    }
  }

  private async setVaultConfig(key: string, value: unknown): Promise<void> {
    const previousSettings = { ...this.settings };
    let changed = false;
    switch (key) {
      case "baseFontSize":
        if (typeof value === "number" && Number.isFinite(value) && value > 0 && value !== this.settings.baseFontSize) {
          this.settings.baseFontSize = value;
          changed = true;
        }
        break;
      case "foldHeading":
      case "foldIndent":
      case "showLineNumber":
      case "readableLineLength":
        if (typeof value === "boolean" && value !== this.settings[key]) {
          this.settings[key] = value;
          changed = true;
        }
        break;
      case "theme": {
        const mapped: ThemeSetting | null =
          value === "obsidian" ? "dark" : value === "moonstone" ? "light" : value === "system" ? "auto" : null;
        if (mapped && mapped !== this.settings.theme) {
          this.settings.theme = mapped;
          changed = true;
        }
        break;
      }
      default:
        if (typeof process !== "undefined" && process.env.NODE_ENV !== "production") {
          console.warn(`Ignored unsupported vault config key "${key}"`);
        }
    }
    if (!changed) return;
    this.applySettings(false);
    try {
      await this.host.config.write("app", this.settings);
    } catch (error) {
      this.settings = previousSettings;
      this.applySettings(false);
      console.error(`Failed to persist app setting "${key}"`, error);
      throw error;
    }
    this.vault.trigger("config-changed");
    this.workspace?.trigger("css-change");
  }

  setTheme(theme: string): Promise<void> {
    return this.setVaultConfig("theme", theme).catch(() => {});
  }

  /** Pairing applied portable categories through the guarded path; pick them up exactly as a sync apply does. */
  reloadPortableSettingsForPairing(): Promise<void> { return this.reloadPortableSettings(); }

  private async reloadPortableSettings(): Promise<void> {
    const root = this.vault.root; const saved = await this.host.config.read("app");
    if (this.vault.root !== root) throw new Error("Vault changed during settings refresh");
    if (saved && typeof saved === "object") {
      const previousTheme = this.settings.theme;
      Object.assign(this.settings, saved);
      this.settings.theme = normalizeThemeSetting((saved as { theme?: unknown }).theme, previousTheme);
    }
    this.applySettings(false); await this.commands.loadHotkeys(); await this.dailyNotes.load();
    if (this.vault.root !== root) throw new Error("Vault changed during settings refresh");
    await this.themeManager.apply(this.settings.cssTheme);
    this.vault.trigger("config-changed"); this.workspace.trigger("css-change");
  }

  updateFontSize(): Promise<void> {
    return this.setVaultConfig("baseFontSize", this.settings.baseFontSize).catch(() => {});
  }

  /** Keep macOS's rounded native window corners aligned with theme-owned chrome. */
  syncWindowBackgroundColor(): void {
    const color = getComputedStyle(document.querySelector(".app-main") ?? document.body)
      .backgroundColor;
    if (this.host.capabilities.multipleWindows) {
      void this.host.desktop?.setWindowBackgroundColor(color);
    }
  }

  /** Load or unload the Note composer core plugin to match `noteComposer.enabled`. */
  syncNoteComposerPlugin(): void {
    this.noteComposerPlugin?.unload();
    this.noteComposerPlugin = undefined;
    if (!this.noteComposer.enabled) return;
    this.noteComposerPlugin = new NoteComposerPlugin(this);
    this.noteComposerPlugin.load();
  }

  /** Load or unload the Slash commands core plugin to match `settings.slashCommandsEnabled`. */
  syncSlashCommandsPlugin(): void {
    this.slashCommandsPlugin?.unload();
    this.slashCommandsPlugin = undefined;
    if (!this.settings.slashCommandsEnabled) return;
    this.slashCommandsPlugin = new SlashCommandsPlugin(this);
    this.slashCommandsPlugin.load();
  }

  /** Core-plugin lifecycle is serialized so fast disable/re-enable cannot race pane creation. */
  syncFootnotesPlugin(): Promise<void> {
    const enabled = this.settings.footnotesEnabled, workspace = this.workspace;
    const operation = this.footnotesLifecycle.catch(() => undefined).then(async () => {
      if (workspace !== this.workspace) return;
      if (enabled && this.footnotesPlugin) return;
      if (this.footnotesPlugin) { await this.footnotesPlugin.stop(); this.footnotesPlugin = undefined; }
      if (enabled) { this.footnotesPlugin = new FootnotesPlugin(this); this.footnotesPlugin.load(); }
    });
    this.footnotesLifecycle = operation;
    return operation;
  }

  /** Load or unload the Slides core plugin to match `settings.slidesEnabled`. */
  syncSlidesPlugin(): void {
    this.slidesPlugin?.unload();
    this.slidesPlugin = undefined;
    if (!this.settings.slidesEnabled) return;
    this.slidesPlugin = new SlidesPlugin(this);
    this.slidesPlugin.load();
  }

  /**
   * Load or unload the iCloud sync core plugin to match `settings.icloudSyncEnabled`. Unlike Slides it also needs the
   * host to reach Geode's iCloud container; without it no provider is registered, whatever the saved setting says.
   */
  syncIcloudSyncPlugin(): void {
    this.icloudSyncPlugin?.unload();
    this.icloudSyncPlugin = undefined;
    const bridge = this.host.icloudContainer;
    if (!this.settings.icloudSyncEnabled || !this.host.capabilities.icloudContainer || !bridge) return;
    this.icloudSyncPlugin = new IcloudSyncPlugin(this, bridge);
    this.icloudSyncPlugin.load();
  }

  /**
   * Load or unload the Compass sync core plugin to match `settings.compassSyncEnabled`. The token lives in the app's secure
   * storage (`secrets.app`), the same place as the HTTPS hub token; without it the plugin still loads but cannot take a token.
   */
  syncCompassSyncPlugin(): void {
    this.compassSyncPlugin?.unload();
    this.compassSyncPlugin = undefined;
    if (!this.settings.compassSyncEnabled) return;
    const appSecrets = this.host.secrets.app;
    const secrets = appSecrets ? { available: this.host.secrets.appAvailable ?? this.host.secrets.available, get: (key: string) => appSecrets.get(key), set: (key: string, value: string) => appSecrets.set(key, value), remove: (key: string) => appSecrets.remove(key) } : undefined;
    this.compassSyncPlugin = new CompassSyncPlugin(this, secrets ? { secrets } : {});
    this.compassSyncPlugin.load();
  }

  /** Load or unload the Audio recorder core plugin to match `settings.audioRecorderEnabled`. */
  syncAudioRecorderPlugin(): void {
    this.audioRecorderPlugin?.unload();
    this.audioRecorderPlugin = undefined;
    if (!this.settings.audioRecorderEnabled) return;
    this.audioRecorderPlugin = new AudioRecorderPlugin(this);
    this.audioRecorderPlugin.load();
  }

  /** Load or unload the Format converter core plugin to match `settings.formatConverterEnabled`. */
  syncFormatConverterPlugin(): void {
    this.formatConverterPlugin?.unload();
    this.formatConverterPlugin = undefined;
    if (!this.settings.formatConverterEnabled) return;
    this.formatConverterPlugin = new FormatConverterPlugin(this);
    this.formatConverterPlugin.load();
  }

  saveSettings() {
    void this.host.config.write("app", this.settings);
  }

  /** Select a built-in or vault theme by name (or "" for the default palette), apply it, and persist. */
  async applyCommunityTheme(name: string): Promise<void> {
    this.settings.cssTheme = name;
    await this.themeManager.apply(name);
    this.saveSettings();
  }

  /**
   * Run a community update check and surface the result as notices. `force`
   * (the command) checks every non-pinned item; otherwise (on-launch) only
   * opt-in items past the cadence.
   */
  async checkCommunityUpdates(
    force: boolean,
    opts: { reload?: boolean; signal?: AbortSignal; onProgress?: (text: string) => void } = {}
  ): Promise<UpdateSummary | null> {
    try {
      const sum = await this.communityManager.checkForUpdates({ force, ...opts });
      if (sum.updated.length) {
        this.notify(`Updated ${sum.updated.length} community item(s): ${sum.updated.join(", ")}`);
      } else if (force) {
        this.notify(sum.checked ? `Community: all ${sum.checked} up to date` : "No community items to check");
      }
      for (const f of sum.failed) console.error(`Community update check failed for ${f.repo}: ${f.error}`);
      if (force && sum.failed.length) {
        this.notify(`${sum.failed.length} community update check(s) failed — see console`);
      }
      return sum;
    } catch (err) {
      console.error("Community update check failed", err);
      return null;
    }
  }

  private isHeadlessHost(): boolean {
    return (globalThis as { window?: { geode?: { isHeadless?: boolean } } }).window?.geode?.isHeadless === true;
  }

  /** Fresh registry/runner/overlay per vault open, with the built-in steps registered. */
  private setupLaunchSequence(vaultPath: string): void {
    this.teardownLaunchSequence();
    const registry = new LaunchRegistry();
    const runner = new LaunchRunner(registry);
    this.launchRegistry = registry;
    this.launchRunner = runner;
    this.launch = createLaunchApi(registry);

    registry.registerStep({
      id: "core:community-updates",
      title: "Checking plugin updates",
      description: "Installing updates before plugins start",
      phase: "before-plugins",
      order: 100,
      optional: true,
      timeoutMs: COMMUNITY_UPDATE_LAUNCH_TIMEOUT_MS,
      run: async (ctx) => {
        // e2e/headless must not depend on the network.
        if (this.isHeadlessHost()) return "skipped";
        const sum = await this.checkCommunityUpdates(false, {
          reload: false,
          signal: ctx.signal,
          onProgress: (text) => ctx.setProgress(text),
        });
        if (!sum) throw new Error("update check failed");
        if (sum.failed.length && !sum.updated.length) {
          throw new Error(`${sum.failed.length} update check(s) failed`);
        }
        if (!sum.checked) return "skipped";
      },
    });

    // A plugin that forgot to dispose its steps still loses them when it is disabled.
    this.launchUnsubscribePlugins = this.pluginManager.onChange(() => {
      for (const owner of new Set(registry.list().map((s) => s.ownerId))) {
        if (owner !== "core" && !this.pluginManager.isEnabled(owner)) runner.unregisterOwner(owner);
      }
    });

    const name = vaultPath.split(/[\\/]/).filter(Boolean).pop();
    // A hub that is morphing into this vault shows the progress in the chosen card; otherwise use the overlay.
    if (this.vaultHub?.mode === "first-run" && this.vaultHub.bindLaunch(runner)) return;
    this.launchOverlay = new LaunchOverlay(runner, {
      brandChipHtml: this.brandChipHtml(),
      vaultName: name,
    });
    this.launchOverlay.start();
  }

  private async runLaunchPhase(phase: LaunchPhase): Promise<void> {
    await this.launchRunner?.runPhase(phase);
  }

  /** Dismiss the launch screen; failures never block the vault, they only produce a notice. */
  private finishLaunchSequence(): void {
    const runner = this.launchRunner;
    if (!runner) return;
    runner.finish();
    this.launchOverlay?.dismiss();
    if (this.vaultHub?.mode === "first-run") this.vaultHub.completeLaunch();
    const summary = summarizeLaunchFailures(runner.getSnapshot());
    if (summary) this.notify(summary);
  }

  private teardownLaunchSequence(): void {
    this.launchUnsubscribePlugins?.();
    this.launchUnsubscribePlugins = undefined;
    this.launchOverlay?.dismiss();
    this.launchOverlay = undefined;
    this.launchRegistry?.clear();
    this.launchRegistry = undefined;
    this.launchRunner = undefined;
    this.launch = undefined;
  }

  /**
   * Import community plugins & themes from an existing Obsidian `.obsidian/`
   * folder in the current vault into `.geode/`, then enable/apply what Obsidian
   * had active. Surfaces the outcome as a notice — including "nothing to
   * import" so the user isn't left wondering whether it ran.
   */
  async importFromObsidianVault(): Promise<void> {
    try {
      const sum = await this.communityManager.importFromObsidian();
      for (const item of sum.skipped) {
        console.warn(`Obsidian import: skipped ${item.kind} "${item.name}" — ${item.reason}`);
      }
      this.notify(formatObsidianImportNotice(sum));
    } catch (err) {
      console.error("Obsidian import failed", err);
      this.notify(`Obsidian import failed: ${(err as Error).message}`);
    }
  }
}

if (typeof window !== "undefined" && typeof document !== "undefined") {
  const app = new App();
  // Assigned before `start()` is kicked off (rather than after) so a plugin
  // whose main.js does module-eval-time work that reads `window.app` (or a
  // Node-timer callback that resolves before `start()`'s first `await`)
  // never observes `window.app === undefined`.
  (window as any).app = app;
  void app.start();
}
