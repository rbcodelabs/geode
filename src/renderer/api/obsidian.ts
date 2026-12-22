import { PropertyTypes } from "../properties/property-types";
/**
 * Geode's Obsidian-compatible API surface. This is what a plugin gets from
 * `require('obsidian')` (and, as a superset, `require('geode')`). It
 * re-exports Geode's own primitives where they already match Obsidian's
 * shape, and adds shim implementations of the Obsidian symbols Geode
 * doesn't natively have (`ItemView`, `Modal`, `Setting`, `Menu`, `Notice`,
 * …). The goal is behavioural compatibility sufficient to *host real
 * Obsidian plugins* (Claude Threads is the reference target), not a
 * byte-for-byte reimplementation of Obsidian's private internals.
 */
import { Component } from "../component";
import { Plugin as GeodePlugin } from "../plugin";
import type { App } from "../app";
import { buildViewHeaderNavButtons, type WorkspaceLeaf, type View as GeodeView } from "../workspace";
import { installObsidianDomExtensions } from "./obsidian-dom";
import { addIcon, setIcon, getIconIds } from "./icons";
import { computeAnchoredMenuPosition, type MenuHorizontalAlign } from "../menu-position";
import type {
  MarkdownPostProcessor,
  MarkdownPostProcessorContext,
} from "../markdown/processor-registry";
import { Scope, EditorSuggest } from "./suggest";
import { Keymap } from "./keymap";
import type { BasesViewRegistration } from "./bases-view";
import { createDismissibleNotice } from "../notice";
import { createSecretStorage } from "../secret-storage";
import moment from "moment";
import { getHostServices } from "../host/registry";
import { GEODE_API_VERSION, isVersionAtLeast } from "../plugin-manifest";
import { resolveLanguageCode } from "./language";
import { renderMathHtml } from "../markdown/math";
import { ensureMathStyles } from "../markdown/math-style";

// Ensure the DOM helpers exist the moment the compat module is first
// evaluated (i.e. when a plugin requires 'obsidian'), even if the host
// forgot to install them at boot.
installObsidianDomExtensions();

// Obsidian bundles moment and puts it on window as well as re-exporting it
// from the 'obsidian' module, and some plugins reference `window.moment`
// directly at module scope (before onload() runs). Attach it here, at
// module-eval time, mirroring the DOM-extensions install-at-eval-time
// pattern above. Guard on `typeof window` since this module is also
// imported by Node-environment unit tests. `??=` avoids clobbering a
// host-provided moment (e.g. a real Obsidian-compatible environment that
// already set one).
if (typeof window !== "undefined") {
  (window as unknown as { moment?: unknown }).moment ??= moment;
}

// --- Re-exports of Geode primitives that already match Obsidian ------------
export { Component } from "../component";
export { Events } from "../events";
export { Vault } from "../vault";
export type { DataWriteOptions } from "../vault";
export { Workspace, WorkspaceLeaf, TabGroup } from "../workspace";
export { MetadataCache, parseMetadata } from "../metadata-cache";
export { FileManager } from "../file-manager";
export { MarkdownView } from "../views/markdown-view";
export { isTFile, isTFolder, normalizePath } from "../types";
// Frontmatter/tag helpers. Plugins call these module-level (not via app),
// often inside cache-building loops — obsidian-tasks calls
// `parseFrontMatterTags` per file while building its task cache, so an
// undefined export throws mid-scan. See ./frontmatter.
export { getAllTags, getFrontMatterInfo, parseFrontMatterAliases, parseFrontMatterTags, parseYaml, stringifyYaml } from "./frontmatter";
export type { FrontMatterInfo } from "./frontmatter";
export { App } from "../app";
export type { CachedMetadata, FileStats, ListedFiles } from "../types";
// Keymap + in-editor suggest primitives. `EditorSuggest` must be a real,
// subclassable export (plugins do `class X extends EditorSuggest` at
// module-eval time) and `Scope` backs app-level keymap dispatch.
export { Scope, EditorSuggest } from "./suggest";
export { AbstractInputSuggest } from "./input-suggest";
export { editorInfoField, editorLivePreviewField } from "../editor-info-fields";
export {
  arrayBufferToBase64,
  arrayBufferToHex,
  base64ToArrayBuffer,
  getLinkpath,
  hexToArrayBuffer,
  parseLinktext,
} from "./pure-utilities";
export type {
  KeymapEventHandler,
  KeymapEventListener,
  EditorSuggestContext,
  EditorSuggestTriggerInfo,
} from "./suggest";

// --- Bases API -------------------------------------------------------------
// The `Value` hierarchy has to be exported as real classes, not types: views
// branch on it with `value instanceof NullValue`, so a structurally-identical
// parallel type would silently never match. See ./bases-values.
export {
  Value,
  NotNullValue,
  PrimitiveValue,
  NullValue,
  StringValue,
  NumberValue,
  BooleanValue,
  DateValue,
  DurationValue,
  ListValue,
  ObjectValue,
  LinkValue,
  FileValue,
  ImageValue,
  RegExpValue,
  HTMLValue,
  RenderContext,
} from "./bases-values";
export { Keymap };
export type { PaneType, UserEvent, Modifier, KeymapContext } from "./keymap";
export { parsePropertyId } from "./bases-property-id";
export type { BasesProperty, BasesPropertyId, BasesPropertyType } from "./bases-property-id";
export { BasesView, QueryController } from "./bases-view";
export type {
  BasesViewFactory,
  BasesViewRegistration,
  // `BasesAllOptions` is the real name for a view's option descriptors. There
  // is no `ViewOption` in the Obsidian API despite plugins importing it; being
  // type-only it erases at build time, so those plugins still load.
  BasesAllOptions,
  BasesOptions,
  BasesOptionGroup,
  IconName,
} from "./bases-view";
export { BasesEntry, BasesEntryGroup, BasesQueryResult, BasesViewConfig } from "./bases-data";
export type { BasesSortConfig } from "./bases-data";

// ---------------------------------------------------------------------------
// Utility functions
// ---------------------------------------------------------------------------

/** Debounce, matching Obsidian's signature (returns a debounced fn with .cancel/.run). */
export function debounce<T extends (...args: any[]) => any>(fn: T, timeout = 0, resetTimer = false) {
  let handle: ReturnType<typeof setTimeout> | null = null;
  let lastArgs: any[] = [];
  const debounced = (...args: any[]) => {
    lastArgs = args;
    if (handle && resetTimer) {
      clearTimeout(handle);
      handle = null;
    }
    if (!handle) {
      handle = setTimeout(() => {
        handle = null;
        fn(...lastArgs);
      }, timeout);
    }
  };
  (debounced as any).cancel = () => {
    if (handle) clearTimeout(handle);
    handle = null;
  };
  (debounced as any).run = () => fn(...lastArgs);
  return debounced as T & { cancel(): void; run(): void };
}

// Icons resolve to real Lucide SVGs (Obsidian's icon set) — see api/icons.ts.
export { addIcon, setIcon, getIconIds };
/**
 * Obsidian's `loadMermaid()`: resolves to the Mermaid library, loading it on
 * first use. Geode serves the same lazily-injected instance its own internal
 * Mermaid plugin renders with, so a plugin calling this shares one copy rather
 * than bundling its own.
 */
export { loadMermaid } from "../internal-plugins/mermaid/load-mermaid";

/**
 * Obsidian's `renderMath(source, display)`: renders LaTeX to a detached
 * element the caller inserts wherever it likes. Backed by the same KaTeX
 * renderer as `$...$` in notes, so a plugin's formulas match the document's.
 * Invalid LaTeX yields an error-styled element rather than throwing.
 */
export function renderMath(source: string, display: boolean): HTMLElement {
  ensureMathStyles();
  const holder = document.createElement("div");
  holder.innerHTML = renderMathHtml(source, display);
  return holder.firstElementChild as HTMLElement;
}

/**
 * Obsidian's `finishRenderMath()`: resolves once queued MathJax typesetting
 * has flushed. KaTeX renders synchronously inside `renderMath`, so there is
 * never anything queued; it exists so plugins that await it keep working.
 */
export async function finishRenderMath(): Promise<void> {}
export { moment };
export type TooltipPlacement = "bottom" | "right" | "left" | "top";

export interface TooltipOptions {
  placement?: TooltipPlacement;
  /** Extra classes applied to the tooltip element. */
  classes?: string[];
  /** Gap in px between the tooltip and its anchor. */
  gap?: number;
  /** Delay in ms before the tooltip appears. */
  delay?: number;
}

/**
 * Geode renders tooltips through the native `aria-label` affordance rather
 * than a custom popover, so the options are recorded as data attributes for a
 * theme/stylesheet to act on rather than being interpreted here. That keeps
 * `setTooltip(el, text, opts)` from silently discarding its third argument.
 */
export function setTooltip(el: HTMLElement, tooltip: string, options?: TooltipOptions): void {
  el.setAttribute("aria-label", tooltip);
  if (!options) return;
  if (options.placement) el.setAttribute("data-tooltip-position", options.placement);
  if (options.classes?.length) el.setAttribute("data-tooltip-classes", options.classes.join(" "));
  if (options.gap !== undefined) el.setAttribute("data-tooltip-gap", String(options.gap));
  if (options.delay !== undefined) el.setAttribute("data-tooltip-delay", String(options.delay));
}

export { sanitizeHTMLToDom } from "./obsidian-dom";

export interface RequestUrlParam {
  /** Geode extension; cancelled calls reject late host responses. */
  signal?: AbortSignal;
  url: string;
  method?: string;
  headers?: Record<string, string>;
  body?: string | ArrayBuffer;
  contentType?: string;
  throw?: boolean;
}
export interface RequestUrlResponse {
  status: number;
  headers: Record<string, string>;
  arrayBuffer: ArrayBuffer;
  json: any;
  text: string;
}
/** Desktop requests execute through the host, outside renderer CSP. */
export async function requestUrl(param: RequestUrlParam | string): Promise<RequestUrlResponse> {
  const p: RequestUrlParam = typeof param === "string" ? { url: param } : param;
  const headers = { ...(p.headers ?? {}) };
  if (p.contentType) headers["Content-Type"] = p.contentType;
  const network = getHostServices().network;
  const result = network ? await network.request({ url: p.url, method: p.method, headers, body: p.body }, p.signal) : undefined;
  const res = result ? undefined : await fetch(p.url, { method: p.method ?? "GET", headers, body: p.body, signal: p.signal });
  const buf = result?.body ?? await res!.arrayBuffer();
  let text: string | undefined;
  const readText = () => text ??= new TextDecoder().decode(buf);
  const respHeaders: Record<string, string> = {};
  if (result) Object.assign(respHeaders, result.headers); else res!.headers.forEach((v, k) => (respHeaders[k] = v));
  const status = result?.status ?? res!.status;
  let json: any = null;
  let parsed = false;
  if (p.throw !== false && status >= 400) {
    throw new Error(`requestUrl failed: ${status}`);
  }
  return {
    status, headers: respHeaders, arrayBuffer: buf,
    get text() { return readText(); },
    get json() {
      if (!parsed) {
        parsed = true;
        try { json = JSON.parse(readText()); } catch { /* not json */ }
      }
      return json;
    },
  };
}

// ---------------------------------------------------------------------------
// Platform
// ---------------------------------------------------------------------------

const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
/**
 * Mobile is a property of the running shell, not the module: mobile.ts marks
 * `<body class="is-mobile">` before the app boots, so these resolve lazily and
 * stay false on desktop. Plugins branch on `Platform.isMobile` to avoid Node.
 */
const bodyIsMobile = () => typeof document !== "undefined" && document.body?.classList.contains("is-mobile") === true;
const hostRuntime = () => (typeof window !== "undefined" ? window.hostServices?.runtime : undefined);
export const Platform = {
  get isDesktop() { return !bodyIsMobile(); },
  get isMobile() { return bodyIsMobile(); },
  get isDesktopApp() { return !bodyIsMobile(); },
  get isMobileApp() { return bodyIsMobile(); },
  get isPhone() { return bodyIsMobile() && hostRuntime()?.formFactor !== "tablet"; },
  get isTablet() { return bodyIsMobile() && hostRuntime()?.formFactor === "tablet"; },
  isMacOS: /Mac/.test(ua),
  isWin: /Win/.test(ua),
  isLinux: /Linux/.test(ua),
  get isIosApp() { return bodyIsMobile() && hostRuntime()?.runtime === "ios"; },
  isAndroidApp: false,
  isSafari: /^((?!chrome|android).)*safari/i.test(ua),
  resourcePathPrefix: "app://local/",
};

// ---------------------------------------------------------------------------
// Notice — a transient toast
// ---------------------------------------------------------------------------

export class Notice {
  noticeEl: HTMLElement;
  private readonly notice: ReturnType<typeof createDismissibleNotice>;

  /**
   * `noticeEl` is deprecated upstream in favour of `messageEl`; both point at
   * the same element here. `containerEl` is the notice stack this toast lives
   * in — plugins position or restyle relative to it.
   */
  containerEl: HTMLElement;
  messageEl: HTMLElement;

  constructor(message: string | DocumentFragment, duration = 4000) {
    this.notice = createDismissibleNotice(message, duration);
    this.noticeEl = this.notice.noticeEl;
    this.messageEl = this.notice.noticeEl;
    this.containerEl = this.notice.noticeEl.parentElement ?? this.notice.noticeEl;
  }

  setMessage(message: string | DocumentFragment): this {
    this.notice.setMessage(message);
    return this;
  }

  hide(): void {
    this.notice.hide();
  }
}

// ---------------------------------------------------------------------------
// Modal
// ---------------------------------------------------------------------------

export class Modal {
  app: App;
  containerEl: HTMLElement;
  modalEl: HTMLElement;
  titleEl: HTMLElement;
  contentEl: HTMLElement;
  /** The scrim behind the modal. Also the click-outside target. */
  bgEl: HTMLElement;
  /** The `×` affordance in the corner. Exposed so subclasses can hide it. */
  closeEl: HTMLElement;
  /**
   * Modal-scoped keymap handlers, per Obsidian. Plugin constructors commonly
   * call `this.scope.register(...)` (e.g. SuggestModal/FuzzySuggestModal
   * subclasses binding Enter/Tab) before `onOpen()` ever runs, so this must
   * exist eagerly rather than being lazily created on first open. It becomes
   * the active Keymap scope for exactly the modal's open lifetime.
   */
  scope: Scope;
  private opened = false;
  private lifecycle = 0;

  constructor(app: App) {
    this.app = app;
    this.scope = new Scope(app.scope);
    this.scope.register([], "Escape", () => {
      this.close();
      return false;
    });
    this.containerEl = document.createElement("div");
    this.containerEl.className = "modal-container mod-dim";
    this.bgEl = document.createElement("div");
    this.bgEl.className = "modal-bg";
    this.modalEl = document.createElement("div");
    this.modalEl.className = "modal";
    this.closeEl = document.createElement("div");
    this.closeEl.className = "modal-close-button";
    this.closeEl.setAttribute("aria-label", "Close");
    this.closeEl.addEventListener("click", () => this.close());
    this.titleEl = document.createElement("div");
    this.titleEl.className = "modal-title";
    this.contentEl = document.createElement("div");
    this.contentEl.className = "modal-content";
    this.modalEl.append(this.closeEl, this.titleEl, this.contentEl);
    this.containerEl.append(this.bgEl, this.modalEl);
    this.bgEl.addEventListener("click", () => this.close());
  }

  open(): void {
    if (this.opened) return;
    const lifecycle = ++this.lifecycle;
    this.app.keymap.pushScope(this.scope);
    this.opened = true;
    try {
      document.body.appendChild(this.containerEl);
      const opening = this.onOpen();
      if (opening) {
        void opening.catch((error) => {
          if (this.opened && this.lifecycle === lifecycle) this.releaseLifecycle();
          console.error("Modal onOpen() rejected", error);
        });
      }
    } catch (error) {
      if (this.opened && this.lifecycle === lifecycle) this.releaseLifecycle();
      throw error;
    }
  }

  close(): void {
    if (!this.opened) return;
    this.releaseLifecycle();
    this.onClose();
    this.closeCallback?.();
  }

  private releaseLifecycle(): void {
    this.opened = false;
    this.app.keymap.popScope(this.scope);
    this.containerEl.remove();
  }

  private closeCallback?: () => unknown;

  /**
   * Register a callback fired after the modal closes. Distinct from
   * overriding `onClose()`: a caller that *opens* someone else's modal can
   * observe its dismissal without subclassing it.
   */
  setCloseCallback(callback: () => unknown): this {
    this.closeCallback = callback;
    return this;
  }

  setTitle(title: string): this {
    this.titleEl.textContent = title;
    return this;
  }

  setContent(content: string | DocumentFragment): this {
    this.contentEl.empty();
    if (typeof content === "string") this.contentEl.textContent = content;
    else this.contentEl.appendChild(content);
    return this;
  }

  onOpen(): void | Promise<void> {}
  onClose(): void {}
}

// ---------------------------------------------------------------------------
// SuggestModal / FuzzySuggestModal
// ---------------------------------------------------------------------------

export interface Instruction {
  command: string;
  purpose: string;
}

export type SearchMatches = [number, number][];

export interface SearchResult {
  score: number;
  matches: SearchMatches;
}

/** Simple subsequence fuzzy scorer with contiguous-run + word-start bonuses. */
function fuzzySearch(query: string, text: string): SearchResult | null {
  if (!query) return { score: 0, matches: [] };
  const lower = text.toLowerCase();
  let qi = 0;
  let score = 0;
  let lastMatch = -2;
  const matches: SearchMatches = [];
  let rangeStart = -1;
  for (let ti = 0; ti < lower.length && qi < query.length; ti++) {
    if (lower[ti] === query[qi]) {
      const contiguous = ti === lastMatch + 1;
      score += contiguous ? 8 : 1;
      if (ti === 0 || /[\s/\-_.]/.test(lower[ti - 1])) score += 6;
      if (rangeStart === -1) rangeStart = ti;
      else if (!contiguous) {
        matches.push([rangeStart, lastMatch + 1]);
        rangeStart = ti;
      }
      lastMatch = ti;
      qi++;
    }
  }
  if (qi !== query.length) return null;
  if (rangeStart !== -1) matches.push([rangeStart, lastMatch + 1]);
  return { score: score - text.length * 0.05, matches };
}

/** Returns a matcher bound to `query`, mirroring Obsidian's `prepareFuzzySearch`. */
export function prepareFuzzySearch(query: string): (text: string) => SearchResult | null {
  const q = query.toLowerCase();
  return (text: string) => fuzzySearch(q, text);
}

/** Wraps matched ranges from a `SearchResult` in `<span class="suggestion-highlight">`. */
export function renderMatches(el: HTMLElement, text: string, matches: SearchMatches | null): void {
  el.empty();
  if (!matches || !matches.length) {
    el.appendText(text);
    return;
  }
  let cursor = 0;
  for (const [start, end] of matches) {
    if (start > cursor) el.appendText(text.slice(cursor, start));
    const mark = el.createSpan({ cls: "suggestion-highlight" });
    mark.textContent = text.slice(start, end);
    cursor = end;
  }
  if (cursor < text.length) el.appendText(text.slice(cursor));
}

/**
 * A modal with a text input plus a live-filtered result list. Concrete
 * subclasses provide `getSuggestions`/`renderSuggestion`/`onChooseSuggestion`;
 * `FuzzySuggestModal` below is the common `getItems`/`getItemText` shortcut
 * plugins actually extend most of the time.
 */
export abstract class SuggestModal<T> extends Modal {
  limit = 100;
  emptyStateText = "No match found";
  inputEl: HTMLInputElement;
  resultContainerEl: HTMLElement;
  private suggestions: T[] = [];
  private selectedIndex = 0;
  private instructionsEl?: HTMLElement;

  constructor(app: App) {
    super(app);
    this.modalEl.classList.add("prompt");
    const inputContainer = document.createElement("div");
    inputContainer.className = "prompt-input-container";
    this.inputEl = document.createElement("input");
    this.inputEl.type = "text";
    this.inputEl.className = "prompt-input";
    inputContainer.appendChild(this.inputEl);
    this.resultContainerEl = document.createElement("div");
    this.resultContainerEl.className = "suggestion-container";
    this.contentEl.append(inputContainer, this.resultContainerEl);
    this.inputEl.addEventListener("input", () => void this.refreshSuggestions());
    this.inputEl.addEventListener("keydown", (e) => this.handleKeydown(e));
  }

  abstract getSuggestions(query: string): T[] | Promise<T[]>;
  abstract renderSuggestion(value: T, el: HTMLElement): void;
  abstract onChooseSuggestion(item: T, evt: MouseEvent | KeyboardEvent): void;

  /** Called when Enter is pressed with no suggestion selected. */
  onNoSuggestion(): void {}

  setPlaceholder(placeholder: string): void {
    this.inputEl.placeholder = placeholder;
  }

  setInstructions(instructions: Instruction[]): void {
    this.instructionsEl?.remove();
    const el = document.createElement("div");
    el.className = "prompt-instructions";
    for (const instruction of instructions) {
      const row = document.createElement("div");
      row.className = "prompt-instruction";
      const command = document.createElement("span");
      command.className = "prompt-instruction-command";
      command.textContent = instruction.command;
      const purpose = document.createElement("span");
      purpose.textContent = instruction.purpose;
      row.append(command, purpose);
      el.appendChild(row);
    }
    this.instructionsEl = el;
    this.modalEl.appendChild(el);
  }

  selectSuggestion(value: T, evt: MouseEvent | KeyboardEvent): void {
    this.close();
    this.onChooseSuggestion(value, evt);
  }

  onOpen(): void {
    this.inputEl.focus();
    void this.refreshSuggestions();
  }

  private async refreshSuggestions(): Promise<void> {
    const query = this.inputEl.value;
    const results = await this.getSuggestions(query);
    this.suggestions = results.slice(0, this.limit);
    this.selectedIndex = 0;
    this.renderResults();
  }

  private renderResults(): void {
    this.resultContainerEl.empty();
    if (!this.suggestions.length) {
      const empty = document.createElement("div");
      empty.className = "suggestion-empty";
      empty.textContent = this.emptyStateText;
      this.resultContainerEl.appendChild(empty);
      return;
    }
    this.suggestions.forEach((item, i) => {
      const el = document.createElement("div");
      el.className = "suggestion-item" + (i === this.selectedIndex ? " is-selected" : "");
      this.renderSuggestion(item, el);
      el.addEventListener("mousemove", (e) => {
        // Ignore synthetic moves (the list scrolling under a stationary
        // pointer after an arrow key); they would snap the selection back.
        if (e.movementX === 0 && e.movementY === 0) return;
        if (this.selectedIndex !== i) {
          this.selectedIndex = i;
          this.renderResults();
        }
      });
      el.addEventListener("click", (e) => this.selectSuggestion(item, e));
      this.resultContainerEl.appendChild(el);
      if (i === this.selectedIndex) el.scrollIntoView({ block: "nearest" });
    });
  }

  private handleKeydown(e: KeyboardEvent): void {
    if (e.defaultPrevented) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      this.moveSelection(1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      this.moveSelection(-1);
    } else if (e.key === "Enter") {
      e.preventDefault();
      const item = this.suggestions[this.selectedIndex];
      if (item !== undefined) this.selectSuggestion(item, e);
      else this.onNoSuggestion();
    }
  }

  private moveSelection(delta: number): void {
    if (!this.suggestions.length) return;
    this.selectedIndex = (this.selectedIndex + delta + this.suggestions.length) % this.suggestions.length;
    this.renderResults();
  }
}

export interface FuzzyMatch<T> {
  item: T;
  match: SearchResult;
}

/** The common case: fuzzy-filter a fixed item list by a single text projection. */
export abstract class FuzzySuggestModal<T> extends SuggestModal<FuzzyMatch<T>> {
  abstract getItems(): T[];
  abstract getItemText(item: T): string;
  abstract onChooseItem(item: T, evt: MouseEvent | KeyboardEvent): void;

  getSuggestions(query: string): FuzzyMatch<T>[] {
    const search = prepareFuzzySearch(query);
    const results: FuzzyMatch<T>[] = [];
    for (const item of this.getItems()) {
      const match = search(this.getItemText(item));
      if (match) results.push({ item, match });
    }
    results.sort((a, b) => b.match.score - a.match.score);
    return results;
  }

  renderSuggestion(fuzzyMatch: FuzzyMatch<T>, el: HTMLElement): void {
    renderMatches(el, this.getItemText(fuzzyMatch.item), fuzzyMatch.match.matches);
  }

  onChooseSuggestion(fuzzyMatch: FuzzyMatch<T>, evt: MouseEvent | KeyboardEvent): void {
    this.onChooseItem(fuzzyMatch.item, evt);
  }
}

// ---------------------------------------------------------------------------
// Setting / SettingComponents
// ---------------------------------------------------------------------------

export abstract class BaseComponent {
  disabled = false;

  then(cb: (component: this) => any): this {
    cb(this);
    return this;
  }

  setDisabled(disabled: boolean): this {
    this.disabled = disabled;
    return this;
  }
}

export abstract class ValueComponent<T> extends BaseComponent {
  protected changeCb?: (value: T) => any;

  abstract getValue(): T;
  abstract setValue(value: T): this;

  onChange(cb: (value: T) => any): this {
    this.changeCb = cb;
    return this;
  }
}

export class AbstractTextComponent<
  T extends HTMLInputElement | HTMLTextAreaElement,
> extends ValueComponent<string> {
  inputEl: T;

  constructor(inputEl: T) {
    super();
    this.inputEl = inputEl;
    this.inputEl.addEventListener("input", () => this.onChanged());
  }

  override setDisabled(disabled: boolean): this {
    super.setDisabled(disabled);
    this.inputEl.disabled = disabled;
    return this;
  }

  getValue(): string {
    return this.inputEl.value;
  }

  setValue(value: string): this {
    this.inputEl.value = value;
    return this;
  }

  setPlaceholder(placeholder: string): this {
    this.inputEl.placeholder = placeholder;
    return this;
  }

  onChanged(): void {
    this.changeCb?.(this.inputEl.value);
  }
}

export class ButtonComponent {
  buttonEl: HTMLButtonElement;
  constructor(container: HTMLElement) {
    this.buttonEl = document.createElement("button");
    container.appendChild(this.buttonEl);
  }
  setButtonText(text: string): this {
    this.buttonEl.textContent = text;
    return this;
  }
  setIcon(icon: string): this {
    setIcon(this.buttonEl, icon);
    return this;
  }
  setCta(): this {
    this.buttonEl.classList.add("mod-cta");
    return this;
  }
  setWarning(): this {
    this.buttonEl.classList.add("mod-warning");
    return this;
  }
  setTooltip(tooltip: string): this {
    setTooltip(this.buttonEl, tooltip);
    return this;
  }
  setDisabled(disabled: boolean): this {
    this.buttonEl.disabled = disabled;
    return this;
  }
  onClick(cb: (evt: MouseEvent) => any): this {
    this.buttonEl.addEventListener("click", cb);
    return this;
  }
}

export class TextComponent extends AbstractTextComponent<HTMLInputElement> {
  constructor(container: HTMLElement) {
    const inputEl = document.createElement("input");
    inputEl.type = "text";
    container.appendChild(inputEl);
    super(inputEl);
  }
}

export class TextAreaComponent extends AbstractTextComponent<HTMLTextAreaElement> {
  constructor(container: HTMLElement) {
    const inputEl = document.createElement("textarea");
    container.appendChild(inputEl);
    super(inputEl);
  }
}

export class SearchComponent extends AbstractTextComponent<HTMLInputElement> {
  clearButtonEl: HTMLElement;
  private readonly containerEl: HTMLElement;

  constructor(containerEl: HTMLElement) {
    const searchContainerEl = document.createElement("div");
    searchContainerEl.className = "search-input-container is-empty";
    const inputEl = document.createElement("input");
    inputEl.className = "search-input";
    inputEl.type = "search";
    const clearButtonEl = document.createElement("div");
    clearButtonEl.className = "search-input-clear-button";
    clearButtonEl.setAttribute("aria-label", "Clear search");
    searchContainerEl.append(inputEl, clearButtonEl);
    containerEl.appendChild(searchContainerEl);
    super(inputEl);
    this.containerEl = searchContainerEl;
    this.clearButtonEl = clearButtonEl;
    this.clearButtonEl.addEventListener("click", () => this.clear());
  }

  override setValue(value: string): this {
    super.setValue(value);
    this.updateClearButton();
    return this;
  }

  override setDisabled(disabled: boolean): this {
    super.setDisabled(disabled);
    this.updateClearButton();
    return this;
  }

  override onChanged(): void {
    this.updateClearButton();
    super.onChanged();
  }

  private clear(): void {
    if (this.disabled) return;
    this.inputEl.value = "";
    this.onChanged();
    this.inputEl.focus();
  }

  private updateClearButton(): void {
    this.containerEl.classList.toggle("is-empty", this.inputEl.value.length === 0);
    this.containerEl.classList.toggle("is-disabled", this.disabled);
  }
}

export class ToggleComponent extends ValueComponent<boolean> {
  toggleEl: HTMLElement;
  private value = false;
  constructor(container: HTMLElement) {
    super();
    this.toggleEl = document.createElement("div");
    this.toggleEl.className = "checkbox-container";
    this.toggleEl.setAttribute("role", "switch");
    this.toggleEl.setAttribute("tabindex", "0");
    this.toggleEl.setAttribute("aria-checked", "false");
    container.appendChild(this.toggleEl);
    this.toggleEl.addEventListener("click", () => this.setValue(!this.value, true));
    this.toggleEl.addEventListener("keydown", (event) => {
      if (event.key !== " " && event.key !== "Enter") return;
      event.preventDefault();
      this.setValue(!this.value, true);
    });
  }
  getValue(): boolean {
    return this.value;
  }
  setValue(value: boolean, fireChange = false): this {
    this.value = value;
    this.toggleEl.classList.toggle("is-enabled", value);
    this.toggleEl.setAttribute("aria-checked", String(value));
    if (fireChange) this.changeCb?.(value);
    return this;
  }
}

export class DropdownComponent extends ValueComponent<string> {
  selectEl: HTMLSelectElement;
  constructor(container: HTMLElement) {
    super();
    this.selectEl = document.createElement("select");
    this.selectEl.className = "dropdown";
    container.appendChild(this.selectEl);
    this.selectEl.addEventListener("change", () => this.changeCb?.(this.selectEl.value));
  }
  addOption(value: string, display: string): this {
    const opt = document.createElement("option");
    opt.value = value;
    opt.textContent = display;
    this.selectEl.appendChild(opt);
    return this;
  }
  addOptions(options: Record<string, string>): this {
    for (const [value, display] of Object.entries(options)) this.addOption(value, display);
    return this;
  }
  getValue(): string {
    return this.selectEl.value;
  }
  setValue(value: string): this {
    this.selectEl.value = value;
    return this;
  }
}

export class SliderComponent extends ValueComponent<number> {
  sliderEl: HTMLInputElement;
  private displayEl: HTMLElement;
  private displayFormat: (value: number) => string = String;

  constructor(container: HTMLElement) {
    super();
    this.sliderEl = document.createElement("input");
    this.sliderEl.type = "range";
    this.sliderEl.className = "slider";
    this.displayEl = document.createElement("span");
    this.displayEl.className = "slider-value";
    container.append(this.sliderEl, this.displayEl);
    this.sliderEl.addEventListener("input", () => {
      const value = this.normalize(Number(this.sliderEl.value));
      this.sliderEl.value = String(value);
      this.updateDisplay();
      this.changeCb?.(value);
    });
  }

  setLimits(min: number, max: number, step: number | "any"): this {
    this.sliderEl.min = String(min);
    this.sliderEl.max = String(max);
    this.sliderEl.step = String(step);
    this.setValue(this.getValue());
    return this;
  }

  getValue(): number { return Number(this.sliderEl.value); }

  setValue(value: number): this {
    this.sliderEl.value = String(this.normalize(value));
    this.updateDisplay();
    return this;
  }

  override setDisabled(disabled: boolean): this {
    super.setDisabled(disabled);
    this.sliderEl.disabled = disabled;
    return this;
  }

  setDisplayFormat(format: (value: number) => string): this {
    this.displayFormat = format;
    this.updateDisplay();
    return this;
  }

  getValuePretty(): string { return this.displayFormat(this.getValue()); }

  private normalize(value: number): number {
    const min = Number(this.sliderEl.min || 0);
    const max = Number(this.sliderEl.max || 100);
    const stepValue = this.sliderEl.step;
    let normalized = Math.min(max, Math.max(min, Number.isFinite(value) ? value : min));
    if (stepValue && stepValue !== "any") {
      const step = Number(stepValue);
      if (step > 0) normalized = min + Math.round((normalized - min) / step) * step;
    }
    const precision = stepValue.includes(".") ? stepValue.split(".")[1].length : 0;
    return Number(Math.min(max, Math.max(min, normalized)).toFixed(precision));
  }

  private updateDisplay(): void { this.displayEl.textContent = this.getValuePretty(); }
}

const SECRET_COMPONENT_PLACEHOLDER = "Select secret…";

/**
 * Which overload of `new SecretComponent(...)` a caller used. Obsidian's
 * signature is `(app, containerEl)`; Geode's first cut took only
 * `(container)`, so both are accepted and told apart by which argument looks
 * like a DOM node. `appendChild` rather than `instanceof HTMLElement` is the
 * probe so unit tests can drive this with a fake element, the way
 * `tests/unit/declarative-settings.test.ts` already drives `Setting`.
 */
function resolveSecretComponentArgs(
  first: App | HTMLElement,
  second?: HTMLElement,
): { app: App | null; containerEl: HTMLElement } {
  const isNode = (value: unknown): value is HTMLElement =>
    !!value && typeof (value as { appendChild?: unknown }).appendChild === "function";
  if (isNode(second)) return { app: first as App, containerEl: second };
  if (isNode(first)) return { app: null, containerEl: first };
  throw new TypeError("SecretComponent requires a container element");
}

/**
 * Obsidian's `SecretComponent`: a button that opens a picker listing the
 * secrets already in `app.secretStorage`, and reports the chosen secret's
 * **id** — never its value — through `onChange`. Callers resolve the value
 * themselves with `app.secretStorage.getSecret(id)`; obsidian-claude-threads'
 * "Link existing" button next to the OpenAI key field does exactly that.
 *
 * Two things were wrong before. The constructor took a single `container`, so
 * the real call `new SecretComponent(this.app, tmp)` bound the `App` to
 * `container` and threw `container.appendChild is not a function` synchronously
 * inside the caller's click handler — the button appeared to do nothing at all.
 * And it rendered a bare password `<input>`, which the caller's
 * `querySelector('button, input').click()` could focus but never open a picker
 * from. Both arities are supported: `(app, containerEl)` is Obsidian's, and a
 * bare `(containerEl)` keeps any caller written against the old Geode shape
 * working (with no `app`, the picker simply has nothing to list).
 */
export class SecretComponent extends ValueComponent<string> {
  /** The `App` whose `secretStorage` the picker lists; null for the legacy single-argument form. */
  app: App | null;
  buttonEl: HTMLButtonElement;
  private value = "";

  constructor(app: App | HTMLElement, containerEl?: HTMLElement) {
    super();
    const resolved = resolveSecretComponentArgs(app, containerEl);
    this.app = resolved.app;
    this.buttonEl = document.createElement("button");
    this.buttonEl.type = "button";
    this.buttonEl.className = "secret-component-select";
    this.buttonEl.textContent = SECRET_COMPONENT_PLACEHOLDER;
    resolved.containerEl.appendChild(this.buttonEl);
    this.buttonEl.addEventListener("click", () => this.openPicker());
  }

  getValue(): string {
    return this.value;
  }

  setValue(value: string): this {
    this.value = value;
    this.buttonEl.textContent = value || SECRET_COMPONENT_PLACEHOLDER;
    return this;
  }

  override setDisabled(disabled: boolean): this {
    super.setDisabled(disabled);
    this.buttonEl.disabled = disabled;
    return this;
  }

  /**
   * Open the secret picker. Anchored to the button's own rect rather than the
   * click's coordinates: the caller above dispatches a synthetic `.click()`
   * (whose `clientX`/`clientY` are 0) on a button inside a hidden container,
   * and `Menu.showAtPosition` clamps a zero rect into the viewport anyway.
   */
  private openPicker(): void {
    if (this.disabled) return;
    const menu = new Menu();
    const ids = this.listSecretIds();
    if (ids.length === 0) {
      menu.addItem((item) => item.setTitle("No secrets stored").setDisabled(true));
    } else {
      for (const id of ids) {
        menu.addItem((item) =>
          item.setTitle(id).onClick(() => {
            this.setValue(id);
            this.changeCb?.(id);
          }),
        );
      }
    }
    const rect = this.buttonEl.getBoundingClientRect?.();
    menu.showAtPosition({ x: rect?.left ?? 0, y: rect?.bottom ?? 0 });
  }

  private listSecretIds(): string[] {
    const storage = (this.app as { secretStorage?: { listSecrets?: () => string[] } } | null)
      ?.secretStorage;
    try {
      return storage?.listSecrets?.() ?? [];
    } catch (error) {
      console.error("SecretComponent: failed to list secrets", error);
      return [];
    }
  }
}

export class Setting {
  settingEl: HTMLElement;
  infoEl: HTMLElement;
  nameEl: HTMLElement;
  descEl: HTMLElement;
  controlEl: HTMLElement;
  components: unknown[] = [];

  constructor(container: HTMLElement) {
    this.settingEl = document.createElement("div");
    this.settingEl.className = "setting-item";
    this.infoEl = document.createElement("div");
    this.infoEl.className = "setting-item-info";
    this.nameEl = document.createElement("div");
    this.nameEl.className = "setting-item-name";
    this.descEl = document.createElement("div");
    this.descEl.className = "setting-item-description";
    this.controlEl = document.createElement("div");
    this.controlEl.className = "setting-item-control";
    this.infoEl.append(this.nameEl, this.descEl);
    this.settingEl.append(this.infoEl, this.controlEl);
    container.appendChild(this.settingEl);
  }

  setName(name: string | DocumentFragment): this {
    if (typeof name === "string") this.nameEl.textContent = name;
    else this.nameEl.appendChild(name);
    return this;
  }
  setDesc(desc: string | DocumentFragment): this {
    if (typeof desc === "string") this.descEl.textContent = desc;
    else this.descEl.appendChild(desc);
    return this;
  }
  setHeading(): this {
    this.settingEl.classList.add("setting-item-heading");
    return this;
  }
  setClass(cls: string): this {
    this.settingEl.classList.add(cls);
    return this;
  }
  setDisabled(disabled: boolean): this {
    this.settingEl.classList.toggle("is-disabled", disabled);
    return this;
  }
  setTooltip(tooltip: string, options?: TooltipOptions): this {
    setTooltip(this.settingEl, tooltip, options);
    return this;
  }
  addButton(cb: (c: ButtonComponent) => any): this {
    const c = new ButtonComponent(this.controlEl);
    this.components.push(c);
    cb(c);
    return this;
  }
  addExtraButton(cb: (c: ButtonComponent) => any): this {
    return this.addButton(cb);
  }
  addText(cb: (c: TextComponent) => any): this {
    const c = new TextComponent(this.controlEl);
    this.components.push(c);
    cb(c);
    return this;
  }
  addTextArea(cb: (c: TextAreaComponent) => any): this {
    const c = new TextAreaComponent(this.controlEl);
    this.components.push(c);
    cb(c);
    return this;
  }
  addToggle(cb: (c: ToggleComponent) => any): this {
    const c = new ToggleComponent(this.controlEl);
    this.components.push(c);
    cb(c);
    return this;
  }
  addDropdown(cb: (c: DropdownComponent) => any): this {
    const c = new DropdownComponent(this.controlEl);
    this.components.push(c);
    cb(c);
    return this;
  }
  addSlider(cb: (c: SliderComponent) => any): this {
    const c = new SliderComponent(this.controlEl);
    this.components.push(c);
    cb(c);
    return this;
  }
  addSearch(cb: (c: SearchComponent) => any): this {
    const c = new SearchComponent(this.controlEl);
    this.components.push(c);
    cb(c);
    return this;
  }
  then(cb: (setting: this) => any): this {
    cb(this);
    return this;
  }
}

/**
 * Obsidian's `SettingGroup` (API 1.11): a titled group of settings rendered
 * as one card. `addSetting` hands the callback a `Setting` mounted inside the
 * group's item list.
 */
export class SettingGroup {
  containerEl: HTMLElement;
  headerEl: HTMLElement;
  listEl: HTMLElement;

  constructor(containerEl: HTMLElement) {
    this.containerEl = document.createElement("div");
    this.containerEl.className = "setting-group";
    this.headerEl = document.createElement("div");
    this.headerEl.className = "setting-item setting-item-heading";
    this.headerEl.hidden = true;
    this.listEl = document.createElement("div");
    this.listEl.className = "setting-items";
    this.containerEl.append(this.headerEl, this.listEl);
    containerEl.appendChild(this.containerEl);
  }

  setHeading(heading: string | DocumentFragment): this {
    this.headerEl.replaceChildren();
    const name = document.createElement("div");
    name.className = "setting-item-name";
    if (typeof heading === "string") name.textContent = heading;
    else name.appendChild(heading);
    this.headerEl.appendChild(name);
    this.headerEl.hidden = false;
    return this;
  }

  addClass(cls: string): this {
    this.containerEl.classList.add(...cls.split(/\s+/).filter(Boolean));
    return this;
  }

  addSetting(cb: (setting: Setting) => void): this {
    cb(new Setting(this.listEl));
    return this;
  }
}

// ---------------------------------------------------------------------------
// PluginSettingTab
// ---------------------------------------------------------------------------

interface DeclarativeControlDefinition {
  type: string;
  key: string;
  options?: Record<string, string>;
}

interface DeclarativeSettingDefinition {
  type?: string;
  heading?: string;
  name?: string;
  desc?: string;
  items?: DeclarativeSettingDefinition[];
  control?: DeclarativeControlDefinition;
  render?: (setting: Setting) => void;
}

interface SettingsBackedPlugin {
  settings?: Record<string, unknown>;
  saveData?: (data: unknown) => Promise<void>;
}

export class PluginSettingTab {
  app: App;
  plugin: unknown;
  containerEl: HTMLElement;

  constructor(app: App, plugin: unknown) {
    this.app = app;
    this.plugin = plugin;
    this.containerEl = document.createElement("div");
    this.containerEl.className = "vertical-tab-content";
  }

  getSettingDefinitions?(): DeclarativeSettingDefinition[];

  display(): void {
    this.containerEl.empty();
    const definitions = this.getSettingDefinitions?.();
    if (!definitions) return;
    this.renderDefinitions(definitions, this.containerEl);
  }

  getControlValue(key: string): unknown {
    return (this.plugin as SettingsBackedPlugin).settings?.[key];
  }

  async setControlValue(key: string, value: unknown): Promise<void> {
    const plugin = this.plugin as SettingsBackedPlugin;
    plugin.settings ??= {};
    plugin.settings[key] = value;
    await plugin.saveData?.(plugin.settings);
  }

  update(): void { this.display(); }

  private renderDefinitions(definitions: DeclarativeSettingDefinition[], container: HTMLElement): void {
    for (const definition of definitions) {
      if (definition.type === "group") {
        const group = document.createElement("div");
        group.className = "setting-item-group";
        if (definition.heading) {
          const heading = document.createElement("h3");
          heading.className = "setting-item-group-heading";
          heading.textContent = definition.heading;
          group.appendChild(heading);
        }
        container.appendChild(group);
        this.renderDefinitions(definition.items ?? [], group);
        continue;
      }
      if (definition.type) {
        const message = `Unsupported declarative setting definition type "${definition.type}"`;
        console.error(message);
        new Setting(container).setClass("setting-item-error").setDesc(message);
        continue;
      }
      const setting = new Setting(container);
      if (definition.name) setting.setName(definition.name);
      if (definition.desc) setting.setDesc(definition.desc);
      if (definition.render) {
        definition.render(setting);
        continue;
      }
      const control = definition.control;
      if (!control) continue;
      if (control.type === "toggle") {
        setting.addToggle((component) => component
          .setValue(Boolean(this.getControlValue(control.key)))
          .onChange((value) => { void this.setControlValue(control.key, value); }));
      } else if (control.type === "dropdown") {
        setting.addDropdown((component) => component
          .addOptions(control.options ?? {})
          .setValue(String(this.getControlValue(control.key) ?? ""))
          .onChange((value) => { void this.setControlValue(control.key, value); }));
      } else {
        const message = `Unsupported declarative setting control type "${control.type}"`;
        console.error(message);
        setting.setClass("setting-item-error").setDesc(message);
      }
    }
  }
  hide(): void {
    this.containerEl.empty();
  }
}

// ---------------------------------------------------------------------------
// Menu
// ---------------------------------------------------------------------------

export class MenuItem {
  dom: HTMLElement;
  private clickCb?: (evt: MouseEvent | KeyboardEvent) => any;
  private leadingIconEl: HTMLElement | null = null;
  private checkedIconEl: HTMLElement | null = null;
  constructor(private menu: Menu) {
    this.dom = document.createElement("div");
    this.dom.className = "menu-item tappable";
    this.dom.setAttribute("role", "button");
    this.dom.tabIndex = -1;
    this.dom.addEventListener("click", (e) => {
      if (this.dom.classList.contains("is-disabled") || this.dom.classList.contains("is-label")) return;
      // Close (and restore the pre-menu focus target) before invoking the
      // action. Actions commonly open a modal or inline editor; restoring
      // focus after the callback would steal focus from that new surface.
      this.menu.hide();
      this.clickCb?.(e);
    });
  }
  setTitle(title: string | DocumentFragment): this {
    let titleEl = this.dom.querySelector(".menu-item-title") as HTMLElement | null;
    if (!titleEl) {
      titleEl = document.createElement("div");
      titleEl.className = "menu-item-title";
      this.dom.appendChild(titleEl);
    }
    titleEl.replaceChildren();
    if (typeof title === "string") {
      titleEl.textContent = title;
      this.dom.setAttribute("aria-label", title);
    }
    else titleEl.appendChild(title);
    return this;
  }
  setIcon(icon: string | null): this {
    this.leadingIconEl?.remove();
    this.leadingIconEl = null;
    if (!icon) return this;
    this.leadingIconEl = document.createElement("div");
    this.leadingIconEl.className = "menu-item-icon";
    setIcon(this.leadingIconEl, icon);
    this.dom.prepend(this.leadingIconEl);
    return this;
  }
  setChecked(checked: boolean | null): this {
    const enabled = checked === true;
    this.dom.classList.toggle("mod-checked", enabled);
    this.checkedIconEl?.remove();
    this.checkedIconEl = null;
    if (enabled) {
      this.checkedIconEl = document.createElement("div");
      this.checkedIconEl.className = "menu-item-icon mod-checked";
      setIcon(this.checkedIconEl, "check");
      this.dom.appendChild(this.checkedIconEl);
    }
    return this;
  }
  setDisabled(disabled: boolean): this {
    this.dom.classList.toggle("is-disabled", disabled);
    return this;
  }
  setIsLabel(isLabel: boolean): this {
    this.dom.classList.toggle("is-label", isLabel);
    return this;
  }
  setSection(section: string): this {
    this.dom.dataset.section = section;
    return this;
  }
  onClick(cb: (evt: MouseEvent | KeyboardEvent) => any): this {
    this.clickCb = cb;
    return this;
  }
}

export class Menu {
  private static activeMenu: Menu | null = null;
  dom: HTMLElement;
  items: MenuItem[] = [];
  private scrollEl: HTMLElement;
  private entries: Array<MenuItem | "separator"> = [];
  private hideCallbacks: Array<() => any> = [];
  private ownerDocument: Document | null = null;
  private previouslyFocused: HTMLElement | null = null;
  private dismissMouseDown?: (event: MouseEvent) => void;
  private keyDown?: (event: KeyboardEvent) => void;
  constructor() {
    this.dom = document.createElement("div");
    this.dom.className = "menu";
    this.dom.tabIndex = -1;
    const grabber = document.createElement("div");
    grabber.className = "menu-grabber";
    this.scrollEl = document.createElement("div");
    this.scrollEl.className = "menu-scroll";
    this.dom.append(grabber, this.scrollEl);
  }
  addItem(cb: (item: MenuItem) => any): this {
    const item = new MenuItem(this);
    this.items.push(item);
    this.entries.push(item);
    cb(item);
    return this;
  }
  addSeparator(): this {
    this.entries.push("separator");
    return this;
  }
  setNoIcon(): this {
    this.dom.classList.add("mod-no-icon");
    return this;
  }
  showAtMouseEvent(evt: MouseEvent): this {
    const targetDoc = (evt.target as Node | null)?.ownerDocument ?? evt.view?.document ?? document;
    return this.showAtPosition({ x: evt.clientX, y: evt.clientY }, targetDoc);
  }
  showAtPosition(pos: { x: number; y: number }, doc: Document = document): this {
    return this.show(doc, (rect, viewport) => {
      const margin = 8;
      let left = pos.x;
      let top = pos.y;
      if (left + rect.width + margin > viewport.width) left = pos.x - rect.width;
      if (top + rect.height + margin > viewport.height) top = pos.y - rect.height;
      left = Math.max(margin, Math.min(left, viewport.width - rect.width - margin));
      top = Math.max(margin, Math.min(top, viewport.height - rect.height - margin));
      return { left, top };
    });
  }
  showAtElement(
    anchor: HTMLElement,
    options: { horizontalAlign?: MenuHorizontalAlign; gap?: number } = {}
  ): this {
    const anchorRect = anchor.getBoundingClientRect();
    return this.show(anchor.ownerDocument, (menuRect, viewport) => computeAnchoredMenuPosition({
      anchor: anchorRect,
      menu: menuRect,
      viewport,
      margin: 8,
      gap: options.gap ?? 4,
      horizontalAlign: options.horizontalAlign ?? "start",
    }));
  }
  private show(
    doc: Document,
    position: (
      menu: { width: number; height: number },
      viewport: { width: number; height: number }
    ) => { left: number; top: number }
  ): this {
    if (Menu.activeMenu && Menu.activeMenu !== this) Menu.activeMenu.hide();
    this.hide();
    this.renderGroups(doc);
    this.ownerDocument = doc;
    this.previouslyFocused = doc.activeElement instanceof HTMLElement ? doc.activeElement : null;
    this.dom.style.position = "fixed";
    this.dom.style.left = "0px";
    this.dom.style.top = "0px";
    doc.body.appendChild(this.dom);
    Menu.activeMenu = this;
    const view = doc.defaultView;
    const viewportWidth = view?.innerWidth ?? doc.documentElement.clientWidth;
    const viewportHeight = view?.innerHeight ?? doc.documentElement.clientHeight;
    const rect = this.dom.getBoundingClientRect();
    const { left, top } = position(
      { width: rect.width, height: rect.height },
      { width: viewportWidth, height: viewportHeight }
    );
    this.dom.style.left = `${left}px`;
    this.dom.style.top = `${top}px`;
    this.dismissMouseDown = (e: MouseEvent) => {
      if (!this.dom.contains(e.target as Node)) this.hide();
    };
    this.keyDown = (event: KeyboardEvent) => this.handleKeyDown(event);
    doc.addEventListener("mousedown", this.dismissMouseDown, true);
    doc.addEventListener("keydown", this.keyDown, true);
    this.dom.focus({ preventScroll: true });
    return this;
  }
  hide(): this {
    if (!this.dom.isConnected) return this;
    const doc = this.ownerDocument;
    if (doc && this.dismissMouseDown) doc.removeEventListener("mousedown", this.dismissMouseDown, true);
    if (doc && this.keyDown) doc.removeEventListener("keydown", this.keyDown, true);
    this.dom.remove();
    if (Menu.activeMenu === this) Menu.activeMenu = null;
    this.ownerDocument = null;
    this.dismissMouseDown = undefined;
    this.keyDown = undefined;
    if (this.previouslyFocused?.isConnected) this.previouslyFocused.focus({ preventScroll: true });
    this.previouslyFocused = null;
    for (const callback of this.hideCallbacks) callback();
    return this;
  }
  close(): void {
    this.hide();
  }
  onHide(cb: () => any): void {
    this.hideCallbacks.push(cb);
  }

  private renderGroups(doc: Document): void {
    this.scrollEl.replaceChildren();
    let group: HTMLElement | null = null;
    let previousSection: string | undefined;
    const appendSeparator = () => {
      if (!this.scrollEl.lastElementChild || this.scrollEl.lastElementChild.classList.contains("menu-separator")) return;
      const separator = doc.createElement("div");
      separator.className = "menu-separator";
      this.scrollEl.appendChild(separator);
      group = null;
    };
    for (const entry of this.entries) {
      if (entry === "separator") {
        appendSeparator();
        previousSection = undefined;
        continue;
      }
      const section = entry.dom.dataset.section;
      if (group && section !== previousSection) appendSeparator();
      if (!group) {
        group = doc.createElement("div");
        group.className = "menu-group";
        this.scrollEl.appendChild(group);
      }
      group.appendChild(entry.dom);
      previousSection = section;
    }
    if (this.scrollEl.lastElementChild?.classList.contains("menu-separator")) {
      this.scrollEl.lastElementChild.remove();
    }
  }

  private selectableItems(): HTMLElement[] {
    return this.items
      .map((item) => item.dom)
      .filter((el) => !el.classList.contains("is-disabled") && !el.classList.contains("is-label"));
  }

  private handleKeyDown(event: KeyboardEvent): void {
    const selectable = this.selectableItems();
    if (!selectable.length) return;
    const selected = this.dom.querySelector<HTMLElement>(".menu-item.selected");
    let index = selected ? selectable.indexOf(selected) : -1;
    if (event.key === "ArrowDown") index = (index + 1) % selectable.length;
    else if (event.key === "ArrowUp") index = index <= 0 ? selectable.length - 1 : index - 1;
    else if (event.key === "Home") index = 0;
    else if (event.key === "End") index = selectable.length - 1;
    else if ((event.key === "Enter" || event.key === " ") && selected) {
      event.preventDefault();
      selected.click();
      return;
    } else if (event.key === "Escape") {
      event.preventDefault();
      this.hide();
      return;
    } else return;
    event.preventDefault();
    selected?.classList.remove("selected");
    selectable[index]?.classList.add("selected");
    selectable[index]?.scrollIntoView({ block: "nearest" });
  }
}

// ---------------------------------------------------------------------------
// View / ItemView
// ---------------------------------------------------------------------------

/**
 * Base View, matching Obsidian's `View`/`ItemView` closely enough that a
 * plugin's `ItemView` subclass renders inside a Geode `WorkspaceLeaf`. Geode
 * leaves already call `onOpen`/`onClose` and read `containerEl` (see
 * workspace.ts's `WorkspaceLeaf.setView`), so an Obsidian ItemView slots in
 * as a Geode `View` implementation. It extends `Component` for the
 * register-and-child-component lifecycle plugins rely on.
 */
export class View extends Component implements GeodeView {
  app: App;
  leaf: WorkspaceLeaf;
  containerEl: HTMLElement;
  icon = "document";
  navigation = false;
  scope: Scope | null = null;
  private ephemeralState: Record<string, unknown> = {};

  constructor(leaf: WorkspaceLeaf) {
    super();
    this.leaf = leaf;
    this.app = leaf.app;
    this.containerEl = document.createElement("div");
    this.containerEl.className = "workspace-leaf-content view-content-host";
  }

  // Geode View interface:
  get viewType(): string {
    return this.getViewType();
  }
  getDisplayText(): string {
    return "";
  }
  getIcon(): string {
    return this.icon;
  }
  async onOpen(): Promise<void> {}
  async onClose(): Promise<void> {}

  // Obsidian View interface:
  getViewType(): string {
    return "";
  }
  getState(): Record<string, unknown> {
    return {};
  }
  async setState(_state: unknown, _result?: unknown): Promise<void> {}
  getEphemeralState(): Record<string, unknown> {
    return this.ephemeralState;
  }
  setEphemeralState(state: unknown): void {
    this.ephemeralState = state && typeof state === "object" ? { ...(state as Record<string, unknown>) } : {};
  }
  onResize(): void {}
}

export abstract class ItemView extends View {
  contentEl: HTMLElement;
  private headerTitleEl: HTMLElement;
  /** `.view-actions` container built in the constructor; `addAction()` appends into this. */
  private headerActionsEl: HTMLElement;

  constructor(leaf: WorkspaceLeaf) {
    super(leaf);
    // Obsidian ItemView layout: containerEl > .view-header + .view-content.
    // Plugins render into contentEl. This base ItemView has no backing file,
    // so its header is title-only (no breadcrumb) — matching real Obsidian's
    // plugin views (Kanban Board, Skills Manager, …).
    const header = document.createElement("div");
    header.className = "view-header";

    const left = document.createElement("div");
    left.className = "view-header-left";
    // Back/forward nav belongs to the main pane only — real Obsidian never
    // renders it in a docked sidebar pane. `this.leaf` is set in `super()`
    // above, so the container kind is known here at construction time.
    if (!this.leaf.group?.isSidebar) left.append(buildViewHeaderNavButtons());

    const titleContainer = document.createElement("div");
    titleContainer.className = "view-header-title-container mod-at-start mod-fade mod-at-end";
    this.headerTitleEl = document.createElement("div");
    this.headerTitleEl.className = "view-header-title";
    titleContainer.append(this.headerTitleEl);

    this.headerActionsEl = document.createElement("div");
    this.headerActionsEl.className = "view-actions";

    header.append(left, titleContainer, this.headerActionsEl);
    this.contentEl = document.createElement("div");
    this.contentEl.className = "view-content";
    this.containerEl.append(header, this.contentEl);

    // `getDisplayText()` is commonly overridden using fields the subclass
    // sets in its own constructor body, which hasn't run yet at this point
    // (we're still inside `super()`). Defer the first read to a microtask,
    // after the subclass constructor completes, so it sees real state.
    Promise.resolve().then(() => this.refreshHeaderTitle());
  }

  /** Refresh the header's title text from `getDisplayText()`. Also called by `WorkspaceLeaf.updateHeader()`. */
  refreshHeaderTitle(): void {
    this.headerTitleEl.textContent = this.getDisplayText();
  }

  /**
   * Obsidian `ItemView.addAction()`: adds an icon button to the view
   * header's `.view-actions` area, matching the markup/classes Geode's own
   * built-in sidebar views use for their header icon buttons (see
   * `views/file-explorer.ts`'s "New note"/"New folder"/etc. buttons —
   * `button.clickable-icon` + `title` + `setIcon()`). Returns the created
   * element so callers can further customize it, per the documented signature.
   */
  addAction(icon: string, title: string, callback: (evt: MouseEvent) => any): HTMLElement {
    const action = document.createElement("button");
    action.className = "clickable-icon view-action";
    action.setAttribute("aria-label", title);
    action.title = title;
    setIcon(action, icon);
    action.addEventListener("click", (evt) => callback(evt));
    this.headerActionsEl.appendChild(action);
    return action;
  }

  abstract getViewType(): string;
  abstract getDisplayText(): string;
}

/**
 * Obsidian's `FileView` compat: real plugins use `instanceof FileView` to
 * test "is this view showing a file at all" (e.g. the vendored Calendar
 * fixture's `updateActiveFile`/`revealActiveNote`, checking the active
 * leaf's view before reading `.file`). Geode's own file-backed view
 * (`MarkdownView`) isn't a class in this hierarchy — it `implements View`
 * directly (see src/renderer/views/markdown-view.ts) rather than
 * subclassing the plugin-facing `View`/`ItemView` above — so, like
 * `TFile`/`TFolder`, this customises `instanceof` via `Symbol.hasInstance`
 * instead of relying on a real prototype chain: anything exposing a
 * `getFile()` method (Geode's own convention for "this view shows a file",
 * already used by `Workspace.getActiveFile()`) satisfies
 * `instanceof FileView`. No plugin in this repo's test fixtures subclasses
 * `FileView` itself, so a lightweight instanceof-only shim (vs. a fully
 * extendable base class with `file`/`onLoadFile`/`onUnloadFile`) is
 * sufficient.
 */
export class FileView {
  static [Symbol.hasInstance](obj: unknown): boolean {
    return !!obj && typeof (obj as { getFile?: unknown }).getFile === "function";
  }
}

// ---------------------------------------------------------------------------
// FileSystemAdapter
// ---------------------------------------------------------------------------

/**
 * `FileSystemAdapter` is defined in the leaf `../types` module (alongside the
 * `TFile`/`TFolder` runtime classes) so that `vault.ts` can construct real
 * instances for `vault.adapter` without importing this module — importing
 * `api/obsidian.ts` from `vault.ts` would form a cycle, since this module
 * already re-exports `Vault` from `vault.ts`. Re-exported here so plugins get
 * it from `require('obsidian').FileSystemAdapter`.
 */
export { DataAdapter, FileSystemAdapter } from "../types";

// ---------------------------------------------------------------------------
// TFile / TFolder classes (for `instanceof`)
// ---------------------------------------------------------------------------

export { TAbstractFileClass as TAbstractFile, TFileClass as TFile, TFolderClass as TFolder } from "../types";

/**
 * Obsidian's `requireApiVersion(version)`: true when the host API level is at
 * least `version`. Compares against `GEODE_API_VERSION` (the level Geode
 * actually emulates), never Geode's own app version. Plugins gate newer API
 * use on this, so overstating it would route them into unsupported code paths.
 */
export function requireApiVersion(version: string): boolean {
  return isVersionAtLeast(GEODE_API_VERSION, version);
}

/** Obsidian's `getLanguage()`: the UI language code (e.g. "en", "zh-TW"). */
export function getLanguage(): string {
  return resolveLanguageCode(typeof navigator !== "undefined" ? navigator.language : undefined);
}

// ---------------------------------------------------------------------------
// Plugin (Geode's, extended with the Obsidian Plugin methods)
// ---------------------------------------------------------------------------

/**
 * Add the app-level Obsidian APIs Geode's `App` doesn't natively have but
 * that hosted plugins expect on `this.app`: `secretStorage` (keychain-backed
 * secret get/set — see `../secret-storage`), and the
 * `plugins`/`internalPlugins` registries. Idempotent; runs when the first
 * Obsidian-compat plugin is constructed.
 */
export function installObsidianAppCompat(app: App): void {
  const a = app as any;
  // Obsidian's secretStorage.getSecret/setSecret are synchronous (plugins call
  // `storedKey.startsWith(...)` on the result without awaiting), so the
  // implementation mirrors the store in memory and persists behind the scenes.
  a.secretStorage ??= createSecretStorage();
  if (!a.plugins) {
    // `pluginManager` isn't assigned yet at the point this runs (it's the
    // first statement of `App.start()`, before a vault is even open), so
    // every field below reads it live through `a.pluginManager` rather than
    // capturing it now — an empty/absent pluginManager just means "no
    // plugins yet", not "throw" or "stay wrong forever".
    //
    // `enabledPlugins` is the one field that must survive a bare
    // `const { enabledPlugins } = app.plugins` (real plugins do this):
    // one Set instance, closed over here, whose contents are refreshed in
    // place on every read rather than replaced — so an old reference to it
    // is never a different object, and a fresh read is never stale.
    const enabledSet = new Set<string>();
    const syncEnabledSet = (): Set<string> => {
      const current = a.pluginManager?.enabledIds?.() ?? [];
      enabledSet.clear();
      for (const id of current) enabledSet.add(id);
      return enabledSet;
    };
    a.plugins = {
      get manifests(): Record<string, unknown> {
        const out: Record<string, unknown> = {};
        for (const m of a.pluginManager?.listManifests?.() ?? []) out[m.id] = m;
        return out;
      },
      get plugins(): Record<string, unknown> {
        const out: Record<string, unknown> = {};
        for (const id of a.pluginManager?.enabledIds?.() ?? []) {
          const instance = a.pluginManager.getPlugin(id);
          if (instance) out[id] = instance;
        }
        return out;
      },
      get enabledPlugins(): Set<string> {
        return syncEnabledSet();
      },
      getPlugin: (id: string) => a.pluginManager?.getPlugin?.(id) ?? a.getInternalPlugin?.(id) ?? null,
      enablePlugin: (id: string) => a.pluginManager?.enable?.(id),
      disablePlugin: (id: string) => a.pluginManager?.disable?.(id),
    };
  }
  if (!a.internalPlugins) {
    // "daily-notes" is the one internal plugin id real community plugins
    // actually query (e.g. Calendar, via the bundled
    // obsidian-daily-notes-interface library, reads
    // `getPluginById("daily-notes")?.instance?.options` for
    // folder/format/template, and separately checks
    // `internalPlugins.plugins["daily-notes"]?.enabled` — see
    // tests/fixtures/plugins/calendar/main.js). Both lookups are backed
    // live by App.dailyNoteSettings so hosted plugins and Geode's own
    // daily-notes feature (App.openDailyNote) agree on config. Every other
    // internal plugin id still resolves to null/disabled — Geode has no
    // compat shim for them.
    // Lightweight App doubles used by the plugin runtime tests predate the
    // service. Preserve their prior `dailyNoteSettings` contract while real
    // App instances use the service-owned, retained options object.
    const dailyNotesInstance = {
      options: (app as any).dailyNotes?.options ?? (app as any).dailyNoteSettings,
    };
    const dailyNotesDescriptor = {
      get enabled() { return (app as any).dailyNotes?.enabled ?? true; },
      instance: dailyNotesInstance,
    };
    const webviewerInstance = {
      options: (app as any).webViewer?.options ?? (app as any).settings?.webViewer,
    };
    const webviewerDescriptor = {
      get enabled() {
        return typeof (app as any).isWebViewerAvailable === "function"
          ? (app as any).isWebViewerAvailable()
          : ((app as any).webViewer?.enabled ?? true);
      },
      instance: webviewerInstance,
    };
    const internalPluginDescriptor = (id: string) =>
      id === "daily-notes" ? dailyNotesDescriptor : id === "webviewer" ? webviewerDescriptor : null;
    a.internalPlugins = {
      plugins: {
        get "daily-notes"() {
          return dailyNotesDescriptor;
        },
        get webviewer() {
          return webviewerDescriptor;
        },
      },
      getPluginById: internalPluginDescriptor,
      getEnabledPluginById: (id: string) => {
        const descriptor = internalPluginDescriptor(id);
        return descriptor?.enabled ? descriptor : null;
      },
    };
  }
  if (!a.scope) {
    // Root keymap scope. Plugins that build editor suggests register hotkey
    // handlers against `app.scope` at construction time (e.g. obsidian-tasks
    // does `app.scope.register([], "Tab", …)` inside its EditorSuggest
    // subclass constructor). Lightweight App doubles can reach this installer
    // without the concrete App fields, so retain the compatibility fallback.
    a.scope = new Scope();
  }
  a.keymap ??= new Keymap(a.scope);
  if (!a.metadataTypeManager) {
    // Lightweight App doubles share the same owner, without persistence I/O.
    const owner: PropertyTypes = a.propertyTypes ??= new PropertyTypes();
    a.metadataTypeManager = {
      getAllProperties: () => owner.getAllProperties(),
      getPropertyInfo: (name: string) => owner.getPropertyInfo(name),
      setType: (name: string, type: string) => owner.setType(name, type),
    };
  }
  if (!a.foldManager) {
    // Obsidian's fold-state manager (collapsed headings/list items per
    // file). Geode doesn't persist fold state, but real plugins call
    // `app.foldManager.save(file, info)`/`.load(file)` unguarded when
    // creating a note (e.g. obsidian-daily-notes-interface's
    // `createDailyNote`, bundled into the vendored Calendar fixture) — so
    // this must exist and never throw. `load` always reports "no saved
    // fold state" (null); `save` is a no-op.
    a.foldManager = {
      load: (_file: unknown) => null,
      save: (_file: unknown, _info: unknown) => {},
    };
  }
}

// Re-exported so plugins that intentionally avoid the Obsidian-compat
// wrapper (`require('geode').GeodePlugin` instead of `.Plugin`) can still
// build on Geode's native plugin base. Also the sharpest regression probe
// for the app.plugins install ordering: a plugin built on this class never
// runs `Plugin`'s constructor below, so it only sees a populated
// `app.plugins` if `installObsidianAppCompat` ran earlier, at `App.start()`.
export { GeodePlugin };
export abstract class Plugin extends GeodePlugin {
  constructor(app: App, manifest: import("../plugin-manifest").PluginManifest) {
    super(app, manifest);
    installObsidianAppCompat(app);
  }

  /** Add a clickable icon to the left ribbon. Returns the created element. */
  addRibbonIcon(icon: string, title: string, callback: (evt: MouseEvent) => any): HTMLElement {
    const el = document.createElement("button");
    el.type = "button";
    el.className = "side-dock-ribbon-action";
    setIcon(el, icon);
    setTooltip(el, title);
    el.addEventListener("click", callback);
    (this.app as any).addRibbonIcon?.(el);
    this.register(() => el.remove());
    return el;
  }

  /** Add an element to the status bar. Returns the created element. */
  addStatusBarItem(): HTMLElement {
    const el = document.createElement("div");
    el.className = "status-bar-item plugin-" + this.manifest.id;
    this.app.addStatusBarItem(el);
    this.register(() => el.remove());
    return el;
  }

  /** Register a settings tab. */
  addSettingTab(tab: PluginSettingTab): void {
    (this.app as any).registerSettingTab?.(this.manifest.id, tab);
    this.register(() => (this.app as any).unregisterSettingTab?.(this.manifest.id));
  }

  /**
   * Register an additional settings section that renders as its own entry in
   * the Settings sidebar, grouped under this plugin's name alongside Geode's
   * own sections. Use instead of (or together with) a single `addSettingTab`
   * when a plugin has too many settings for one pane. Returns the tab id, usable
   * with `app.setting.openTabById`. Geode extension — absent in Obsidian.
   */
  addSettingSection(section: { id: string; name: string; tab: PluginSettingTab }): string {
    const app = this.app as any;
    const tabId = app.registerSettingSection?.(this.manifest.id, section.id, section.name, section.tab) ?? "";
    this.register(() => app.unregisterSettingSection?.(this.manifest.id, section.id));
    return tabId;
  }

  /** Register an Obsidian-compatible protocol handler, dispatched from geode:// links. */
  registerObsidianProtocolHandler(action: string, handler: (params: any) => any): void {
    (this.app as any).registerProtocolHandler?.(action, handler);
    this.register(() => (this.app as any).unregisterProtocolHandler?.(action, handler));
  }

  /**
   * Register a reading-view post processor that runs over the whole rendered
   * document. Returns the `MarkdownPostProcessor` handle (with `sortOrder`);
   * auto-unregistered on `onunload()`.
   */
  registerMarkdownPostProcessor(
    processor: (el: HTMLElement, ctx: MarkdownPostProcessorContext) => void | Promise<any>,
    sortOrder = 0
  ): MarkdownPostProcessor {
    const handle: MarkdownPostProcessor | undefined = (this.app as any).registerMarkdownPostProcessor?.(
      processor,
      sortOrder
    );
    this.register(() => (this.app as any).unregisterMarkdownPostProcessor?.(handle ?? processor));
    return handle ?? (Object.assign(processor, { sortOrder }) as MarkdownPostProcessor);
  }

  /**
   * Register a reading-view processor for a fenced code-block language (e.g.
   * ```tasks). The handler receives the block's raw source, a fresh container
   * element (which replaces the rendered `<pre>`), and the render context.
   * Auto-unregistered on `onunload()`.
   */
  registerMarkdownCodeBlockProcessor(
    lang: string,
    handler: (
      source: string,
      el: HTMLElement,
      ctx: MarkdownPostProcessorContext
    ) => void | Promise<any>,
    _sortOrder = 0
  ): MarkdownPostProcessor {
    const handle: MarkdownPostProcessor | undefined = (
      this.app as any
    ).registerMarkdownCodeBlockProcessor?.(lang, handler);
    this.register(() => (this.app as any).unregisterMarkdownCodeBlockProcessor?.(lang, handler));
    return handle ?? (Object.assign((_el: HTMLElement) => {}, { sortOrder: 0 }) as MarkdownPostProcessor);
  }

  registerEditorExtension(_ext: unknown): void {}

  /**
   * Register a hover-link source. STORE-ONLY: Geode has no hover-preview
   * infrastructure yet, so this just stashes `id`/`info` on the app (removed
   * on `onunload()`) rather than wiring any rendering behavior — a
   * well-behaved stub, not a working hover preview.
   */
  registerHoverLinkSource(id: string, info: unknown): void {
    (this.app as any).hoverLinkSources?.set(id, info);
    this.register(() => (this.app as any).hoverLinkSources?.delete(id));
  }

  /**
   * Register a custom Bases view layout, rendered for any view in a `.base`
   * file whose `type:` matches `viewId`. Auto-unregistered on `onunload()`.
   *
   * Unlike the store-only registrations above, this one is genuinely wired:
   * `BaseView` looks the type up in `app.basesViews` and hands rendering over.
   *
   * @returns true if registered; false if another plugin already claimed the
   * type. Throws for a built-in type, matching `registerView`'s guard.
   */
  registerBasesView(viewId: string, registration: BasesViewRegistration): boolean {
    const registered = this.app.registerBasesView(viewId, registration);
    if (registered) this.register(() => this.app.unregisterBasesView(viewId, registration));
    return registered;
  }

  /**
   * Register an in-editor autocomplete suggest. STORE-ONLY: Geode does not
   * yet drive the suggest popover from the editor (that's follow-up work), so
   * this stashes the suggest on the app — making the registration inspectable
   * and cleaned up on `onunload()` — rather than silently dropping it. The
   * suggest still constructs (see `EditorSuggest`/`app.scope`), which is what
   * unblocks plugin *load*; its trigger callbacks just aren't invoked yet.
   */
  registerEditorSuggest(suggest: unknown): void {
    (this.app as any).editorSuggests?.add(suggest);
    this.register(() => (this.app as any).editorSuggests?.delete(suggest));
  }
  registerExtensions(exts: string[], viewType: string): void {
    this.app.registerFileExtensions(exts, viewType);
    this.register(() => this.app.unregisterFileExtensions(exts, viewType));
  }
}

// ---------------------------------------------------------------------------
// Markdown reading-view processor API surface
// ---------------------------------------------------------------------------

export { MarkdownRenderChild, MarkdownProcessorRegistry } from "../markdown/processor-registry";
export type {
  MarkdownPostProcessorContext,
  MarkdownPostProcessor,
  MarkdownSectionInformation,
  MarkdownCodeBlockProcessor,
} from "../markdown/processor-registry";
export type {
  WebViewerElementScreenshot,
  WebViewerElementSelection,
  WebViewerFeedbackDelivery,
  WebViewerFeedbackHandler,
  WebViewerFeedbackOwner,
  WebViewerFeedbackRegistration,
  WebViewerFeedbackRegistry,
  WebViewerFeedbackRejectReason,
  WebViewerFeedbackRequest,
  WebViewerFeedbackResult,
  WebViewerPageTarget,
  WebViewerRect,
  WebViewerScreenshotOmittedReason,
  WebViewerThreadList,
  WebViewerThreadOption,
  WebViewerViewportPreset,
} from "../../web-viewer/feedback-contract";

/**
 * Static Markdown-rendering helper mirroring Obsidian's `MarkdownRenderer`
 * class. Plugins (obsidian-tasks among them) call
 * `MarkdownRenderer.render(app, markdown, el, sourcePath, component)` to
 * render arbitrary markdown into a container; this delegates to the app's
 * shared reading-view renderer.
 *
 * NB: the internal instance renderer lives in `../markdown/render.ts` (also
 * named `MarkdownRenderer`); this class is the plugin-facing static facade and
 * is deliberately separate.
 */
export class MarkdownRenderer {
  /**
   * Render `markdown` into `el` as reading-view HTML. `component` owns any
   * child lifecycles a plugin attaches; Geode's renderer ties the surfaces it
   * mounts (bases, render children) to `el` and tears them down on re-render,
   * so the argument is accepted for API parity but not separately tracked.
   */
  static async render(
    app: App,
    markdown: string,
    el: HTMLElement,
    sourcePath: string,
    _component: Component
  ): Promise<void> {
    await app.markdownRenderer.render(markdown, el, sourcePath);
  }

  /**
   * Deprecated Obsidian alias for {@link MarkdownRenderer.render}. Geode
   * requires `app` as the first argument (there is no global app singleton to
   * fall back on, unlike Obsidian's legacy no-`app` signature).
   */
  static async renderMarkdown(
    app: App,
    markdown: string,
    el: HTMLElement,
    sourcePath: string,
    _component: Component
  ): Promise<void> {
    await app.markdownRenderer.render(markdown, el, sourcePath);
  }
}
