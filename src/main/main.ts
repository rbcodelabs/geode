import { app, BrowserWindow, crashReporter, dialog, ipcMain, Menu, nativeImage, net, powerMonitor, powerSaveBlocker, protocol, safeStorage, session, shell, utilityProcess } from "electron";
import * as path from "node:path";
import { createVaultFolder } from "./create-vault";
import * as fsp from "node:fs/promises";
import * as fs from "node:fs";
import { pathToFileURL } from "node:url";
import { installCommunity, resolveCommunity } from "./community";
import { bootstrapFreshVault } from "./default-vault-bootstrap";
import { copyStarterVault } from "./starter-vault";
import { exportVaultPack, sweepStaleStaging, VAULT_PACK_EXTENSION } from "./vault-pack";
import { isAbsoluteLocalPath, parseVaultPackLaunch, VaultPackService } from "./vault-pack-service";
import { importFromObsidianVault } from "./obsidian-import";
import type { ResolveOpts } from "./github-resolve";
import { loadEffectivePolicy, loadManagedPolicy, policyFilePath } from "./policy-loader";
import { assertNotPolicyFile } from "./policy-guard";
import { guardPluginInstall, repoFromSpec } from "./plugin-install-policy";
import { assertSyncChannelAllowed, createSyncPolicyFor } from "./sync-policy-gate";
import type { DataWriteOptions } from "../renderer/vault";
import { withPathLock, withVaultMutation } from "./path-lock";
import { SenderRequests } from "./network";
import { applyGuardedMutation } from "./sync-apply";
import { registerHubSyncIpc } from "./hub-sync-ipc";
import { registerIcloudContainerIpc } from "./icloud-container-ipc";
import { registerPairingIpc } from "./pairing-ipc";
import { SyncPrivateStorage } from "./sync-private-storage";
import { PrivateKeyStore } from "./private-key-store";
import { applyPortableMutation } from "./sync-config-apply";
import { isPortableAssetPath } from "../shared/portable-assets";
import type { GuardedMutation } from "../shared/sync-safety";
import { createHash, randomUUID } from "node:crypto";
import {
  originOf,
  shouldDeliverPostMessage,
  WebViewerPopupRegistry,
  POPUP_CLAIM_HANDLE_CHANNEL,
  POPUP_CLAIM_OPENER_CHANNEL,
  POPUP_CONTROL_CHANNEL,
  POPUP_POST_TO_OPENER_CHANNEL,
  POPUP_POST_TO_POPUP_CHANNEL,
  POPUP_RELAY_CHANNEL,
  type PopupControlRequest,
  type PopupRelayMessage,
} from "./webviewer-popups";
import type { HostHttpRequest } from "../shared/network";
import { writeVaultFile, writeVaultBinary } from "./vault-write";
import { listChromeProfiles, importChromeCookies } from "./chrome-cookies";
import { checkForUpdatesManually, initAutoUpdater } from "./auto-updater";
import { getProcessMetricsSnapshot } from "./process-metrics";
import { PowerSaveBlockerRegistry } from "./power-save-blocker";
import { MetadataCacheReaders } from "./metadata-cache-reader";
import {
  bootstrapMetadataDb,
  isHashCacheEntries,
  openMetadataDb,
  pruneHashCacheEntries,
  pruneMetadataEntries,
  queryMentionCandidates,
  readAllMetadataEntries,
  readHashCacheEntries,
  replaceAllMetadataEntries,
  upsertHashCacheEntries,
  upsertMetadataEntries,
} from "./metadata-cache-store";
import { parseLocalFileHref } from "../renderer/external-links";
import { isAllowedAppNavigation } from "./navigation-policy";
import { MetadataIndexerHost } from "./metadata-indexer-host";
import { isPersistedMetadataIndexSnapshot, resolveMetadataScanCapBytes, type MetadataFileStat } from "../indexer/metadata-indexer";
import type { DatabaseSync } from "node:sqlite";
import { CrashJournal, type CrashDiagnostic } from "./crash-journal";
import {
  BoundedBuffer,
  DiagnosticLog,
  buildRendererIncident,
  exportDiagnostics,
  listCrashDumps,
  probeFdPressure,
  pruneCrashDumps,
  sanitizeDiagnosticValue,
  type CrashDumpFile,
  type DiagnosticEntry,
  type FdPressureSnapshot,
} from "./crash-diagnostics";
import { buildApplicationMenuTemplate } from "./application-menu";
import { nodeHotkeyPlatform, resolveGuestHotkey } from "../shared/hotkey";
import { writeJsonAtomic } from "./config-file";
import { selectVaultWindowAction } from "./vault-window-selection";
import { handleWatchdogPowerEvent, isRendererHeartbeatStale } from "./renderer-watchdog";
import { listVaultFiles, type VaultFileEntry } from "./vault-files";
import { configFilePath } from "./config-name";
import { startVaultWatcher, type VaultWatcherHandle, type VaultWatchEventName } from "./vault-watcher";
import { ArtifactRuntime, serializeArtifactRegistrationError } from "./artifact-runtime";
import { ARTIFACT_SCHEME } from "../artifacts/security-policy";
import { DeepLinkDispatcher, shouldClaimObsidianProtocol } from "./deep-link";
import type { GuestWindowOpenRequest, PluginFileSet } from "./preload";
import { ExternalRootService, externalRootReply, submitExternalProjects, type ExternalRootServiceSession } from "./external-root-service";
import { JsonRootRegistryStore, RootRegistry } from "./root-registry";
import { listThemes, readThemeCss } from "./builtin-themes";
import type { ExternalProjectContribution, ExternalProjectContributionOptions } from "../shared/external-roots";
import type { ResourceRef, RootDirectoryRef } from "../shared/root-registry";
import { performPluginFetch, performRequestUrl } from "./request-url";
import { SecretStore } from "./secret-store";
import { resolveVaultPath as resolveInVault } from "./vault-path";
import { registerVaultRemoveIpc } from "./vault-remove-ipc";
import type { PrivilegedRequestUrlParam } from "../shared/request-url";
import type { PrivilegedFetchRequest } from "../shared/plugin-fetch";
import {
  admitSupportedPluginInstall,
  SUPPORTED_PLUGIN_CATALOG_URL,
  SupportedPluginCatalogService,
} from "./supported-plugin-catalog";
import { normalizeWebViewerEvent, WEBVIEWER_BRIDGE_CHANNEL, type WebViewerBridgeMessage } from "../shared/web-viewer-connectors";
import {
  attachClientHintNegotiatorListener,
  createClientHintNegotiator,
  createClientHintStage,
  guestClientHints,
  guestHighEntropyHints,
  normalizeGuestUserAgent,
} from "./guest-fingerprint";
import { attachGuestRequestPipeline, type HeaderStage } from "./guest-request-pipeline";
import {
  applyRuleHeader,
  createHeaderRule,
  HeaderRuleStore,
  HeaderRuleValidationError,
  matchRule,
  requiresStrongWarning,
  scrubMatchedSecretValue,
  type CreateHeaderRuleInput,
  type HeaderRule,
  type HeaderRuleAddResult,
  type HeaderRuleSummary,
  type MatchableRequest,
} from "./browser-header-rules";
import {
  fetchGithubHttp,
  GithubAuthError,
  GithubAuthService,
  GithubTokenStore,
  resolveGithubAppSettings,
  describeGithubAppSettings,
  applyGithubAppSettingsInput,
  settingsLockedMessage,
  type GithubAppSettings,
} from "./github-auth";

// Chromium gates SharedArrayBuffer behind cross-origin isolation by default.
// Obsidian enables it so plugins (and the libraries they bundle, e.g. the
// Claude Agent SDK) can use it; Geode does the same for plugin
// compatibility. Must be set before app 'ready'.
app.commandLine.appendSwitch("enable-features", "SharedArrayBuffer");

// Present every <webview> guest as the authentic stock Chromium it actually is
// rather than as an embedder: bot-detection systems reject the default UA's
// `Electron/<ver>` token outright, and united.com answers
// ERR_HTTP2_PROTOCOL_ERROR at the protocol level over it. Two embedder tokens
// come off, not one — Electron also injects `geode/<ver>` ahead of the Chrome
// token — and the product half is read from app.getName() so a rename cannot
// silently reintroduce the bug. See src/main/guest-fingerprint.ts for the
// evidence, the four affected guest surfaces, and the consistency rule.
//
// `app.userAgentFallback` is the lever because it is process-global, so a guest
// on a partition that does not exist yet still picks it up — which is what
// covers the Agent Browser's `persist:agent-browser`, created later by a
// plugin. (`session.fromPartition(p).setUserAgent(...)` was measured to
// silently do nothing.) Must run before any window or session is created.
app.userAgentFallback = normalizeGuestUserAgent(app.userAgentFallback, app.getName());

// Electron sends none of the three Sec-CH-UA client hints that real Chrome
// sends on every request, and the Chromium feature flags that would restore
// them (UserAgentClientHint,CriticalClientHint,AcceptCHFrame) were measured not
// to. Fill them in at the request layer instead, via `session-created` because
// it is the only hook that also sees partitions a plugin creates after startup.
// Values are derived from the running Chromium, never hardcoded, and `Sec-CH-UA`
// is built to match the guest's real `navigator.userAgentData.brands` exactly.
//
// Accept-Language is deliberately NOT touched here, and that is the same rule
// applied to a case where it points the other way: `setUserAgent`'s
// acceptLanguages argument does move the header to `en-US,en;q=0.9`, but
// `navigator.languages` stays `["en-US"]`. Today the header and the JS surface
// agree (both bare `en-US`) — unusual but coherent. "Fixing" only the header
// would make them contradict each other, which detectors score worse.
//
// Electron also implements no client-hint NEGOTIATION: real Chrome remembers the
// `Accept-CH` a response asked for and sends those high-entropy hints on later
// requests to that origin, and Geode sent none of them. The negotiated set is
// per-origin — never broadcast — and is derived the same way, from the running
// Chromium, this machine's architecture, and the OS product version.
//
// `process.getSystemVersion()` is the OS lever rather than `os.release()`: the
// former returns the product version ("26.4.1") that Chromium itself reports as
// `platformVersion`, while the latter returns the Darwin kernel version
// ("25.4.0"), which would contradict the JS surface.
//
// Both the fill and the negotiation are composed as HeaderStages onto ONE
// `onBeforeSendHeaders` listener via `guest-request-pipeline.ts`'s
// `attachGuestRequestPipeline`, because Electron silently replaces a
// session's existing listener when a second is registered directly. That
// module is the only legal place in Geode to call
// `session.webRequest`'s `onBeforeSendHeaders` event — a future concern that needs
// to touch outgoing request headers (e.g. secret-backed header rules for the
// agent browser) becomes another HeaderStage appended to `stages` below, not
// a second registration anywhere else.
const guestHints = guestClientHints(process.versions.chrome, process.platform);
const guestHighEntropy = guestHighEntropyHints({
  chromeVersion: process.versions.chrome,
  arch: process.arch,
  // Chromium reports an empty platformVersion on Linux; getSystemVersion() there is
  // the kernel version, which would contradict the JS surface.
  systemVersion: process.platform === "linux" ? "" : process.getSystemVersion(),
});
app.on("session-created", (created) => {
  // A fresh negotiator per session: separate partitions are separate
  // profiles, and real Chrome keeps client-hint preferences per profile.
  const negotiator = createClientHintNegotiator(guestHighEntropy);
  // `onHeadersReceived` is a different Electron event from
  // `onBeforeSendHeaders`; it doesn't go through the header pipeline, but the
  // same one-registration-per-session rule applies, so it is registered here,
  // once, alongside the pipeline.
  if (negotiator) attachClientHintNegotiatorListener(created, negotiator);

  const stages: HeaderStage[] = [];
  const clientHintStage = createClientHintStage(guestHints, negotiator);
  if (clientHintStage) stages.push(clientHintStage);

  // Header rules (design §5.2 step 5 / §5.4). Inert unless `created` is a
  // bound agent-browser session — see `boundHeaderRuleSessions` below — so
  // every other session pays only the one `has()` check per request.
  stages.push((ctx) => {
    if (!boundHeaderRuleSessions.has(created)) return false;
    const req: MatchableRequest = {
      url: ctx.details.url,
      resourceType: ctx.details.resourceType,
      initiatorUrl: ctx.details.frame?.url ?? null,
    };
    let changed = false;
    for (const rule of getHeaderRuleStore().list()) {
      if (!matchRule(rule, req)) continue;
      const value = getSecretStore().get(rule.secretId);
      if (value == null) continue; // A missing secret means the rule is inert.
      applyRuleHeader(rule, value, ctx.headers);
      changed = true;
    }
    return changed;
  });

  // Scrub stage (design §5.2 final paragraph / §5.3): defence in depth for a
  // request leg that did NOT match a rule, in case a prior leg's rule-added
  // header value got carried along (e.g. across a redirect) to a host the
  // rule never intended it for. Runs after the rule stage above so it never
  // scrubs the header the rule stage just legitimately set on this same leg.
  stages.push((ctx) => {
    if (!boundHeaderRuleSessions.has(created)) return false;
    const req: MatchableRequest = {
      url: ctx.details.url,
      resourceType: ctx.details.resourceType,
      initiatorUrl: ctx.details.frame?.url ?? null,
    };
    let changed = false;
    for (const rule of getHeaderRuleStore().list()) {
      if (matchRule(rule, req)) continue; // Matched legs are the rule stage's job, not the scrub's.
      const value = getSecretStore().get(rule.secretId);
      if (value == null) continue;
      if (scrubMatchedSecretValue(rule.header, ctx.headers, [value])) changed = true;
    }
    return changed;
  });

  attachGuestRequestPipeline(created, stages);
});

protocol.registerSchemesAsPrivileged([{
  scheme: ARTIFACT_SCHEME,
  privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: false },
}]);
crashReporter.start({ uploadToServer: false, companyName: "RBCodelabs", productName: "Geode" });

const isHeadless =
  process.env.GEODE_HEADLESS === "1" ||
  process.argv.includes("--headless");

// Headless on Linux means "no visible desktop" (Xvfb), where mapping a window
// is invisible to everyone; on macOS and Windows it must stay hidden.
const headlessNeedsMappedWindow = isHeadless && process.platform === "linux" && !!process.env.DISPLAY;

// Opt-in "screenshot mode": on non-macOS hosts (e.g. the Linux devbox used for
// headless E2E/QA capture), draw a fake macOS-style titlebar in the renderer
// instead of the native GTK one, so a single Playwright capture looks
// mac-like regardless of host OS. Never applies on real macOS, and never
// applies without the env var — purely additive/opt-in.
const screenshotMode = process.env.GEODE_SCREENSHOT_MODE === "1";
// "native" = real macOS traffic lights (unchanged); "drawn" = frameless
// window with a renderer-drawn fake titlebar (screenshot mode, non-darwin
// only); "none" = today's plain native OS titlebar on non-darwin. Neither
// platform nor the env var changes at runtime, so this is the same for every
// window created during this process's lifetime — module scope, computed once.
const macChromeMode: "native" | "drawn" | "none" =
  process.platform === "darwin" ? "native" : screenshotMode ? "drawn" : "none";

const deepLinks = new DeepLinkDispatcher();
deepLinks.acceptArgv(process.argv);
app.on("open-url", (event, url) => {
  event.preventDefault();
  deepLinks.accept(url);
});
/**
 * A `.vault` pack handed to this process (`--vault-pack <path>`, a double-clicked
 * file, or macOS `open-file`) that is waiting for the user's consent in the
 * next window to ask (`vault-pack-launch`). `--yes` skips this entirely.
 */
let pendingLaunchPack: string | null = null;
// `--yes` is honored for this FIRST launch argv only (never second-instance, never open-file).
const startupPackLaunch = parseVaultPackLaunch(process.argv, process.cwd(), { allowYes: true });
if (startupPackLaunch && !startupPackLaunch.yes) pendingLaunchPack = startupPackLaunch.packPath;
app.on("open-file", (event, filePath) => {
  if (!filePath.toLowerCase().endsWith(VAULT_PACK_EXTENSION)) return;
  event.preventDefault();
  if (!isAbsoluteLocalPath(filePath)) return;
  pendingLaunchPack = path.resolve(filePath);
  if (app.isReady()) createWindow();
});
const hasSingleInstanceLock = isHeadless || app.requestSingleInstanceLock();
if (!hasSingleInstanceLock) app.quit();
app.on("second-instance", (_event, argv, workingDirectory) => {
  deepLinks.acceptArgv(argv);
  // A pack handed to an already-running instance ALWAYS shows the consent screen, even with --yes.
  const packLaunch = parseVaultPackLaunch(argv, workingDirectory, { allowYes: false });
  if (packLaunch) {
    pendingLaunchPack = packLaunch.packPath;
    createWindow();
    return;
  }
  const win = BrowserWindow.getAllWindows()[0];
  if (win && !isHeadless) {
    if (win.isMinimized()) win.restore();
    win.focus();
  }
});

interface VaultSession {
  generation: number;
  externalRoots?: Promise<ExternalRootServiceSession>;
  externalRootsInvalidated?: boolean;
  root: string;
  watcher: VaultWatcherHandle | null;
  indexer: MetadataIndexerHost | null;
  indexerReady: Promise<unknown | null>;
  /**
   * Bootstrapped before utility launch; lazy opening is only a fallback
   * after startup failure. The renderer's warm-start read fires on every vault open, but a
   * WRITE from this connection only ever happens when the indexer utility
   * process is unavailable (WAL supports concurrent multi-process readers
   * safely; the two writers are kept mutually exclusive by construction).
   */
  metadataDb: DatabaseSync | null;
}

const sessions = new Map<number, VaultSession>();
const metadataReaders = new MetadataCacheReaders();
let vaultGeneration = 0;
const externalRootService = new ExternalRootService(() => RootRegistry.open({ store: new JsonRootRegistryStore(app.getPath("userData")) }));

function externalRootSession(sender: Electron.WebContents): Promise<ExternalRootServiceSession> {
  const win = BrowserWindow.fromWebContents(sender);
  const session = win && sessions.get(win.id);
  if (!win || win.webContents !== sender || !session || session.externalRootsInvalidated || process.platform !== "darwin") {
    throw new Error("External roots unavailable for this vault session");
  }
  return session.externalRoots ??= externalRootService.createSession({
    activeVaultPath: session.root,
    isSessionCurrent: () => !win.isDestroyed() && win.webContents === sender && sessions.get(win.id) === session && !session.externalRootsInvalidated,
    pickDirectory: async (purpose, details) => {
      const result = await dialog.showOpenDialog(win, {
        title: purpose === "attach" ? "Attach Project folder read-only" : "Reconnect Project folder",
        message: `${purpose === "attach" ? "Choose the folder for" : "Choose the new location of"} ${details.label}. Geode can browse and open its files read-only; agent execution permission is separate.`,
        buttonLabel: purpose === "attach" ? "Attach read-only" : "Reconnect read-only",
        properties: ["openDirectory"],
        ...(details.suggestedPath ? { defaultPath: details.suggestedPath } : {}),
      });
      return result.canceled ? null : result.filePaths[0] ?? null;
    },
    confirmDetach: async (label) => (await dialog.showMessageBox(win, {
      type: "question", title: "Detach from Geode?", message: `Detach ${label}?`,
      detail: "This removes only the local Project attachment. Files, the Threads Project, its working directory, and execution permission are unchanged.",
      buttons: ["Cancel", "Detach"], defaultId: 0, cancelId: 0, noLink: true,
    })).response === 1,
    confirmManagement: async ({ kind, label, selectedPath }) => (await dialog.showMessageBox(win, {
      type: "question", title: kind === "remove-root" ? "Remove folder grant?" : "Remove stale Project association?",
      message: kind === "remove-root" ? "Remove this unassigned folder grant?" : `Remove association for ${label}?`,
      detail: `${selectedPath}\n\nOnly Geode's local ${kind === "remove-root" ? "grant record" : "Project association"} will be removed. External files, Threads Projects, working directories, and execution permissions are unchanged.`,
      buttons: ["Cancel", "Remove"], defaultId: 0, cancelId: 0, noLink: true,
    })).response === 1,
  });
}

function invalidateExternalRoots(session: VaultSession | undefined): void {
  if (!session) return;
  session.externalRootsInvalidated = true;
  void session.externalRoots?.then(async (roots) => { await roots.dispose(); notifyExternalRoots(); }).catch(() => undefined);
}

function notifyExternalRoots(): void {
  for (const win of BrowserWindow.getAllWindows()) {
    const session = sessions.get(win.id);
    if (!win.isDestroyed() && !win.webContents.isDestroyed() && session && !session.externalRootsInvalidated) {
      win.webContents.send("external-roots-changed");
    }
  }
}
/** Explicit vault requested for a window that has not completed open-vault yet. */
const launchTargets = new Map<number, string>();
/**
 * Hotkey combos each window's renderer currently has bound, keyed by window
 * id. See `bridgeGuestHotkeys` for why main needs its own copy.
 */
const guestHotkeys = new Map<number, Set<string>>();
interface CrashState {
  suppressPlugins: boolean;
  activePlugins: string[];
  lastHeartbeat: number;
  recovering: boolean;
  breadcrumbs: BoundedBuffer<DiagnosticEntry>;
  consoleEntries: BoundedBuffer<DiagnosticEntry>;
  knownDumps: CrashDumpFile[];
  lastProcessMetrics: ReturnType<typeof getProcessMetricsSnapshot>;
}
const crashStates = new Map<number, CrashState>();
const powerSaveBlockers = new PowerSaveBlockerRegistry(powerSaveBlocker);
const powerSaveBlockerOwners = new Set<number>();
const artifactRuntime = new ArtifactRuntime();
let journal: CrashJournal | undefined;
let diagnosticLog: DiagnosticLog | undefined;
let supportedPluginCatalog: SupportedPluginCatalogService | undefined;

function supportedPluginCatalogService(): SupportedPluginCatalogService {
  const testUrl = isHeadless ? process.env.GEODE_TEST_SUPPORTED_PLUGIN_CATALOG_URL : undefined;
  return (supportedPluginCatalog ??= new SupportedPluginCatalogService({
    cachePath: path.join(app.getPath("userData"), "supported-plugins-v1-cache.json"),
    fetch: (input, init) => net.fetch(input, init),
    url: testUrl || SUPPORTED_PLUGIN_CATALOG_URL,
  }));
}

function crashJournal(): CrashJournal {
  return (journal ??= new CrashJournal(path.join(app.getPath("userData"), "crash-journal.json")));
}

function diagnostics(): DiagnosticLog {
  return (diagnosticLog ??= new DiagnosticLog(path.join(app.getPath("userData"), "diagnostic.log")));
}

function recordDiagnostic(state: CrashState | undefined, entry: DiagnosticEntry, consoleEntry = false): void {
  const safe: DiagnosticEntry = {
    ...entry,
    message: sanitizeDiagnosticValue(entry.message),
    metadata: entry.metadata && Object.fromEntries(Object.entries(entry.metadata).map(([key, value]) => [
      key,
      typeof value === "string" ? sanitizeDiagnosticValue(value) : value,
    ])),
  };
  (consoleEntry ? state?.consoleEntries : state?.breadcrumbs)?.push(safe);
  void diagnostics().append(safe).catch(() => {});
}

function appConfigPath(): string {
  return path.join(app.getPath("userData"), "geode.json");
}

interface GlobalConfig {
  recentVaults: string[];
  lastVault?: string;
  /** GitHub App overrides (see github-auth/config.ts): clientId, appSlug, allowedOwners, allowedRepos. */
  github?: unknown;
}

function loadConfig(): GlobalConfig {
  try {
    return JSON.parse(fs.readFileSync(appConfigPath(), "utf8"));
  } catch {
    return { recentVaults: [] };
  }
}

function saveConfig(cfg: GlobalConfig) {
  fs.writeFileSync(appConfigPath(), JSON.stringify(cfg, null, 2));
}

const vaultPacks = new VaultPackService({
  policy: () => loadManagedPolicy(),
  geodeVersion: app.getVersion(),
  resolveCommunity: (spec, opts) => resolveCommunity(spec, opts),
});

/**
 * Machine-level directory of organization vault packs (`*.vault`), beside the
 * ADR 0002 managed-policy file so IT deploys both to the same admin-owned
 * place. `GEODE_PACK_DIR` overrides it for tests, like `GEODE_POLICY_PATH`.
 */
function organizationPackDir(): string {
  return process.env.GEODE_PACK_DIR || path.join(path.dirname(policyFilePath()), "vault-packs");
}

/** Registers a window with the pack service and forgets its grants/tokens when it closes. */
const trackedPackSenders = new Set<number>();
function trackVaultPackSender(sender: Electron.WebContents): number {
  const id = sender.id;
  if (!trackedPackSenders.has(id)) {
    trackedPackSenders.add(id);
    sender.once("destroyed", () => {
      trackedPackSenders.delete(id);
      vaultPacks.closeSender(id);
    });
  }
  return id;
}

/** `--vault-pack <path> --yes`: create a vault from the pack in Documents with no prompt. Returns its path, or null on failure. */
async function launchPackUnattended(packPath: string): Promise<string | null> {
  try {
    const documentsDir = process.env.GEODE_DOCUMENTS_DIR || app.getPath("documents");
    // Unattended installs are the one path with no consent screen: leave a trail in the diagnostics log.
    console.warn(`[vault-pack] unattended apply (--yes) of ${packPath} into ${documentsDir}`);
    recordDiagnostic(undefined, { at: Date.now(), category: "vault-pack", level: "warning", message: `unattended-apply: ${packPath}` });
    return await vaultPacks.createUnattended(packPath, documentsDir);
  } catch (error) {
    console.error(`--vault-pack: could not create a vault from "${packPath}"`, error);
    return null;
  }
}

/**
 * App-wide keychain-backed secret storage behind `app.secretStorage`. Built
 * lazily because `app.getPath("userData")` is only meaningful once the app is
 * ready, and shared across windows — secrets are per-installation, not
 * per-vault.
 */
let secretStore: SecretStore | undefined;
function getSecretStore(): SecretStore {
  secretStore ??= new SecretStore(path.join(app.getPath("userData"), "secrets.json"), safeStorage);
  return secretStore;
}

/**
 * GitHub App sign-in (device flow). Tokens live in their own keychain-backed
 * file, separate from the plugin-visible `secrets.json`. Lazily built for the
 * same `app.getPath("userData")`-timing reason as `getSecretStore`.
 */
let githubAuth: GithubAuthService | undefined;
/** Vault whose `.geode/app.json` is layered over geode.json: the window that made the current call. */
let githubVaultRoot: string | undefined;

function readVaultAppConfig(root: string | undefined): unknown {
  if (!root) return undefined;
  try {
    return JSON.parse(fs.readFileSync(path.join(root, ".geode", "app.json"), "utf8"));
  } catch {
    return undefined;
  }
}

/**
 * Effective managed `github` policy for the window that made the current call,
 * read fresh each time (no cache, no watcher; docs/adr/0002, 0054).
 */
function githubPolicy() {
  return loadEffectivePolicy(githubVaultRoot ?? null).effective.github;
}

function currentGithubSettings(): GithubAppSettings {
  return resolveGithubAppSettings({ global: loadConfig().github, vault: readVaultAppConfig(githubVaultRoot), policy: githubPolicy() });
}

function getGithubAuth(sender?: Electron.WebContents): GithubAuthService {
  if (sender) {
    const win = BrowserWindow.fromWebContents(sender);
    githubVaultRoot = win ? sessions.get(win.id)?.root : undefined;
  }
  githubAuth ??= new GithubAuthService({
    http: fetchGithubHttp,
    store: new GithubTokenStore(new SecretStore(path.join(app.getPath("userData"), "github-auth.json"), safeStorage)),
    settings: currentGithubSettings,
  });
  return githubAuth;
}

/** Errors cross IPC as plain data so the renderer can render them without a stack trace. */
async function githubIpc<T>(run: () => Promise<T>): Promise<{ ok: true; value: T } | { ok: false; code: string; message: string; url?: string }> {
  try {
    return { ok: true, value: await run() };
  } catch (error) {
    return {
      ok: false,
      code: error instanceof GithubAuthError ? error.code : "unexpected",
      message: (error as Error).message,
      url: error instanceof GithubAuthError ? error.url : undefined,
    };
  }
}

/**
 * On-disk secret-backed request-header rules for the agent browser (P1). See
 * `browser-header-rules.ts`'s module doc for the full design. Lazily built
 * for the same `app.getPath("userData")`-timing reason as `getSecretStore`.
 */
let headerRuleStore: HeaderRuleStore | undefined;
function getHeaderRuleStore(): HeaderRuleStore {
  headerRuleStore ??= new HeaderRuleStore(path.join(app.getPath("userData"), "browser-header-rules.json"));
  return headerRuleStore;
}

/**
 * Sessions the header-rule pipeline stages (registered per-session in
 * `app.on("session-created")` above) are allowed to act on. The ONLY place
 * anything is added to this set is `did-attach-webview`'s
 * `isAgentBrowserGuest(guest)` check below — never a partition-string
 * comparison anywhere else — so a rule can only ever apply to the shared
 * `persist:agent-browser` session, matching design §5.4.
 */
const boundHeaderRuleSessions = new WeakSet<Electron.Session>();

/**
 * Validates the untyped IPC argument to `browser-header-rules-add` into a
 * `CreateHeaderRuleInput`, throwing a plain `Error` (which `ipcMain.handle`
 * turns into a rejected promise — the existing convention for malformed IPC
 * input here, see `secrets-set` above) for anything structurally wrong.
 * Deliberately stricter than `createHeaderRule`'s own validation: that
 * function trusts its input's *shape* and only rejects unsafe *values*
 * (bad host, forbidden header, etc.), so `createdBy` in particular must be
 * checked here first — an arbitrary string would silently take the
 * `!== "agent"` branch of `isHeaderAllowedForCreator` and be treated as a
 * fully trusted user rule.
 */
function parseCreateHeaderRuleInput(input: unknown): CreateHeaderRuleInput {
  if (typeof input !== "object" || input === null) {
    throw new Error("Header rule input must be an object");
  }
  const candidate = input as Record<string, unknown>;
  if (typeof candidate.host !== "string" || candidate.host.length === 0) {
    throw new Error("Header rule input: host is required");
  }
  if (typeof candidate.header !== "string" || candidate.header.length === 0) {
    throw new Error("Header rule input: header is required");
  }
  if (typeof candidate.secretId !== "string" || candidate.secretId.length === 0) {
    throw new Error("Header rule input: secretId is required");
  }
  if (candidate.createdBy !== "user" && candidate.createdBy !== "agent") {
    throw new Error('Header rule input: createdBy must be "user" or "agent"');
  }
  if (candidate.port !== undefined && typeof candidate.port !== "number") {
    throw new Error("Header rule input: port must be a number");
  }
  if (candidate.valuePrefix !== undefined && typeof candidate.valuePrefix !== "string") {
    throw new Error("Header rule input: valuePrefix must be a string");
  }
  if (candidate.requester !== undefined && typeof candidate.requester !== "string") {
    throw new Error("Header rule input: requester must be a string");
  }
  if (candidate.allowLoopbackHttp !== undefined && typeof candidate.allowLoopbackHttp !== "boolean") {
    throw new Error("Header rule input: allowLoopbackHttp must be a boolean");
  }
  if (candidate.ttlMs !== undefined && typeof candidate.ttlMs !== "number") {
    throw new Error("Header rule input: ttlMs must be a number");
  }
  if (candidate.expiresAt !== undefined && typeof candidate.expiresAt !== "string") {
    throw new Error("Header rule input: expiresAt must be a string");
  }
  return {
    host: candidate.host,
    port: candidate.port as number | undefined,
    header: candidate.header,
    secretId: candidate.secretId,
    valuePrefix: candidate.valuePrefix as string | undefined,
    createdBy: candidate.createdBy,
    requester: candidate.requester as string | undefined,
    allowLoopbackHttp: candidate.allowLoopbackHttp as boolean | undefined,
    ttlMs: candidate.ttlMs as number | undefined,
    expiresAt: candidate.expiresAt as string | undefined,
  };
}

/** Minutes from `now` until `iso`, floored at 0 so an already-past instant never prints negative. */
function minutesUntil(iso: string, now: Date): number {
  return Math.max(0, Math.round((new Date(iso).getTime() - now.getTime()) / 60_000));
}

/** The open vault root for a window, or throw if there isn't one. */
function requireVaultRoot(win: BrowserWindow): string {
  const session = sessions.get(win.id);
  if (!session) throw new Error("No vault open");
  return session.root;
}

/** Resolve a vault-relative path and refuse anything escaping the vault root. */
function resolveVaultPath(win: BrowserWindow, rel: string): string {
  return resolveInVault(requireVaultRoot(win), rel);
}

function toRel(root: string, abs: string): string {
  return path.relative(root, abs).split(path.sep).join("/");
}

/**
 * Read the per-vault metadata scan cap the renderer's Settings -> Advanced
 * tab persists to `<vault>/.geode/app.json` (`AppSettings.metadataScanCapBytes`,
 * via the generic `config-write` IPC handler below). Read directly off disk
 * here — rather than round-tripping through the renderer — because this
 * value must be threaded into the utility process's `initialize()` call
 * (see MetadataIndexerHost.initialize), which happens synchronously during
 * `open-vault`, before the renderer has necessarily loaded/merged its
 * settings for this vault. Missing file, unreadable file, or invalid JSON
 * all fail open to `resolveMetadataScanCapBytes`'s own default.
 */
async function readMetadataScanCapBytes(root: string): Promise<number> {
  try {
    const raw = JSON.parse(await fsp.readFile(path.join(root, ".geode", "app.json"), "utf8"));
    return resolveMetadataScanCapBytes((raw as { metadataScanCapBytes?: unknown } | null)?.metadataScanCapBytes);
  } catch {
    return resolveMetadataScanCapBytes(undefined);
  }
}

/**
 * Watch `root` and forward vault changes to the renderer and the metadata
 * indexer. See `./vault-watcher` for why this is not chokidar any more.
 *
 * `seed` is the `listVaultFiles()` result the caller already computed; the
 * watcher needs it to tell "this file is new" from "this file changed".
 */
function startWatcher(win: BrowserWindow, root: string, seed: VaultFileEntry[]): VaultWatcherHandle {
  const send = (event: VaultWatchEventName, relative: string) => {
    if (win.isDestroyed()) return;
    win.webContents.send("vault-event", { event, path: relative });
    // Folder events carry no content for the indexer to parse.
    if (event === "create" || event === "modify" || event === "delete") {
      sessions.get(win.id)?.indexer?.postVaultEvent(event, relative);
    }
  };
  return startVaultWatcher({ root, seed, emit: send });
}

function registerIpc() {
  const secretCapabilities = new Map<string, { senderId: number; owner: string }>();
  // Narrow internal desktop integration. No Vault/TFile or arbitrary-path API.
  ipcMain.handle("external-roots-contribute", (e, projects: ExternalProjectContribution[], options?: ExternalProjectContributionOptions) => externalRootReply(async () => {
    return submitExternalProjects(await externalRootSession(e.sender), projects, options, notifyExternalRoots);
  }));
  ipcMain.handle("external-roots-projects", (e) => externalRootReply(async () => (await externalRootSession(e.sender)).listProjects()));
  ipcMain.handle("external-roots-grants", (e) => externalRootReply(async () => (await externalRootSession(e.sender)).listGrants()));
  ipcMain.handle("external-roots-mount-roots", (e) => externalRootReply(async () => (await externalRootSession(e.sender)).listMountRoots()));
  for (const [channel, action] of [["remove-association", "removeStaleAssociation"], ["remove-orphan", "removeOrphanGrant"]] as const) {
    ipcMain.handle(`external-roots-${channel}`, (e, id: string) => externalRootReply(async () => {
      const removed = await (await externalRootSession(e.sender))[action](id);
      if (removed) notifyExternalRoots();
      return removed;
    }));
  }
  for (const action of ["attach", "reconnect", "detach"] as const) {
    ipcMain.handle(`external-roots-${action}`, (e, projectId: string) => externalRootReply(async () => {
      const result = await (await externalRootSession(e.sender))[action](projectId);
      if (result) notifyExternalRoots();
      return result;
    }));
  }
  ipcMain.handle("external-roots-list", (e, ref: RootDirectoryRef, options?: { cursor?: string }) => externalRootReply(async () => (await externalRootSession(e.sender)).listDirectory(ref, options)));
  ipcMain.handle("external-roots-read", (e, ref: ResourceRef) => externalRootReply(async () => (await externalRootSession(e.sender)).readText(ref)));
  ipcMain.handle("supported-plugin-catalog", async (e) => {
    guardPluginInstall(installPolicyRoot(e), "supported-plugin-catalog");
    return {
      currentGeodeVersion: app.getVersion(),
      ...await supportedPluginCatalogService().load(),
    };
  });
  ipcMain.handle("supported-plugin-install", async (e, pluginId: unknown, release: unknown) => {
    if (typeof pluginId !== "string" || (release !== "tested" && release !== "latest")) {
      throw new Error("Invalid supported-plugin install request");
    }
    const win = BrowserWindow.fromWebContents(e.sender)!;
    const session = sessions.get(win.id);
    if (!session) throw new Error("No vault open");
    // Mode check before the catalog fetch; the sources check needs the repo, so it follows admission.
    guardPluginInstall(session.root, "supported-plugin-catalog");
    const state = await supportedPluginCatalogService().load();
    if (state.status === "unavailable") throw new Error("Supported plugin catalog is unavailable");
    const request = admitSupportedPluginInstall(state.catalog, pluginId, release, app.getVersion());
    guardPluginInstall(session.root, "supported-plugin-install", repoFromSpec(request.repo));
    return installCommunity(session.root, request.repo, request.options);
  });
  ipcMain.handle("request-url", (_e, request: PrivilegedRequestUrlParam) =>
    performRequestUrl(request, (input, init) => net.fetch(input, init)),
  );
  ipcMain.handle("plugin-fetch", (_e, request: PrivilegedFetchRequest) =>
    performPluginFetch(request, (input, init) => net.fetch(input, init)),
  );
  ipcMain.handle("window-chrome-state", (e) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    return { platform: process.platform, isFullScreen: win?.isFullScreen() ?? false, macChrome: macChromeMode };
  });
  ipcMain.handle("window-background-color", (e, color: string) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    if (!win || typeof color !== "string") return;
    win.setBackgroundColor(color);
  });
  // Window controls for frameless windows (screenshot-mode's drawn titlebar
  // has no native close/minimize/zoom buttons to fall back on). Exposed
  // unconditionally rather than gated on screenshot mode: real users on
  // native chrome have no UI wired to invoke these, so they're inert.
  ipcMain.handle("window-close", (e) => {
    BrowserWindow.fromWebContents(e.sender)?.close();
  });
  ipcMain.handle("window-minimize", (e) => {
    BrowserWindow.fromWebContents(e.sender)?.minimize();
  });
  ipcMain.handle("window-toggle-maximize", (e) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    if (!win) return;
    if (win.isMaximized()) win.unmaximize();
    else win.maximize();
  });
  ipcMain.handle("power-save-blocker-acquire", (e) => {
    const ownerId = e.sender.id;
    if (!powerSaveBlockerOwners.has(ownerId)) {
      powerSaveBlockerOwners.add(ownerId);
      e.sender.once("destroyed", () => {
        powerSaveBlockers.releaseOwner(ownerId);
        powerSaveBlockerOwners.delete(ownerId);
      });
    }
    return powerSaveBlockers.acquire(ownerId);
  });

  ipcMain.handle("power-save-blocker-release", (e, token: unknown) => {
    if (typeof token !== "string") return false;
    return powerSaveBlockers.release(e.sender.id, token);
  });

  ipcMain.handle("choose-vault", async (e) => {
    const win = BrowserWindow.fromWebContents(e.sender)!;
    const result = await dialog.showOpenDialog(win, {
      title: "Open folder as vault",
      properties: ["openDirectory", "createDirectory"],
    });
    if (result.canceled || !result.filePaths.length) return null;
    return result.filePaths[0];
  });

  ipcMain.handle("open-vault", async (e, vaultPath: string) => {
    const win = BrowserWindow.fromWebContents(e.sender)!;
    const st = await fsp.stat(vaultPath).catch(() => null);
    if (!st?.isDirectory()) throw new Error(`Not a folder: ${vaultPath}`);
    const prev = sessions.get(win.id);
    if (prev) prev.generation = -1;
    metadataReaders.closeOwner(e.sender.id);
    invalidateExternalRoots(prev);
    if (prev?.watcher) await prev.watcher.close();
    if (prev?.indexer) await prev.indexer.shutdown();
    prev?.metadataDb?.close();
    if (prev) prev.metadataDb = null;
    const root = path.resolve(vaultPath);
    // Seed a brand-new (never-before-opened) vault with whatever a deploying
    // organization has dropped into resources/ ahead of their build. No-op
    // for every upstream build and for any vault that's been opened before
    // — see default-vault-bootstrap.ts.
    await bootstrapFreshVault(root);
    const files = await listVaultFiles(root);
    let indexer: MetadataIndexerHost | null = null;
    let indexerReady: Promise<unknown | null> = Promise.resolve(null);
    let metadataDb: DatabaseSync | null = null;
    try {
      const markdownFiles: MetadataFileStat[] = files
        .filter((file) => !file.isFolder && file.path.toLowerCase().endsWith(".md"))
        .map((file) => ({ path: file.path, mtimeMs: file.mtime, size: file.size }));
      const scanCapBytes = await readMetadataScanCapBytes(root);
      if (win.isDestroyed()) return;
      const prepared = bootstrapMetadataDb(root, () => {
        const indexerInspectPort = process.env.GEODE_INDEXER_INSPECT_PORT;
        const child = utilityProcess.fork(path.join(__dirname, "indexer-process.js"), [], {
          execArgv: indexerInspectPort ? [`--inspect=${indexerInspectPort}`] : [],
        });
        try {
          const host = new MetadataIndexerHost(child, (message) => {
            if (!win.isDestroyed()) win.webContents.send("metadata-indexer-message", message);
          });
          return { host, ready: host.initialize(root, markdownFiles, scanCapBytes) };
        } catch (error) { child.kill(); throw error; }
      });
      metadataDb = prepared.db;
      indexer = prepared.value.host;
      indexerReady = prepared.value.ready;
    } catch (error) {
      console.error("Metadata utility process unavailable; using renderer fallback", error);
    }
    let watcher: VaultWatcherHandle;
    try { watcher = startWatcher(win, root, files); }
    catch (error) {
      try { metadataDb?.close(); }
      finally { if (indexer) await indexer.shutdown(); }
      throw error;
    }
    sessions.set(win.id, { root, watcher, indexer, indexerReady, metadataDb, generation: ++vaultGeneration });
    // The watcher backend and the descriptor count it costs are the first
    // things worth knowing when a sandboxed child process later fails to
    // spawn (see probeFdPressure).
    const fdPressure = probeFdPressure();
    recordDiagnostic(crashStates.get(win.id), {
      at: Date.now(),
      category: "vault",
      message: "vault-watch-started",
      metadata: {
        backend: watcher.backend,
        entries: files.length,
        openFileDescriptors: fdPressure.openFileDescriptors,
        fdLimit: fdPressure.limit,
      },
    });
    const cfg = loadConfig();
    cfg.recentVaults = [root, ...cfg.recentVaults.filter((v) => v !== root)].slice(0, 10);
    cfg.lastVault = root;
    saveConfig(cfg);
    win.setTitle(`${path.basename(root)} — Geode`);
    return { root, name: path.basename(root), files };
  });

  ipcMain.handle("explore-sample-vault", async () => {
    // `app.getPath("documents")` follows the real OS Documents folder, unlike
    // `getPath("userData")` which `--user-data-dir` already redirects for
    // e2e — so this needs its own override, narrowly scoped to this one
    // handler, to keep e2e runs from writing into a developer's real
    // Documents folder. Never set in production.
    const documentsDir = process.env.GEODE_DOCUMENTS_DIR || app.getPath("documents");
    const dest = path.join(documentsDir, "Geode Starter Vault");
    const st = await fsp.stat(dest).catch(() => null);
    if (st) {
      if (!st.isDirectory()) throw new Error(`"${dest}" already exists and is not a folder`);
      return { path: dest, created: false };
    }
    await fsp.mkdir(documentsDir, { recursive: true });
    // The starter vault is a vault pack (ADR 0050): staged beside `dest` and
    // moved into place only on success, so a failure leaves nothing behind.
    await copyStarterVault(dest);
    return { path: dest, created: true };
  });

  ipcMain.handle("get-default-vault-location", (e) => {
    // Same GEODE_DOCUMENTS_DIR override as explore-sample-vault (e2e only).
    const location = process.env.GEODE_DOCUMENTS_DIR || app.getPath("documents");
    // Main chose this location, so it may receive a vault created from a pack (ADR 0050).
    vaultPacks.grantParent(trackVaultPackSender(e.sender), location);
    return { path: location, home: app.getPath("home") };
  });

  ipcMain.handle("choose-parent-folder", async (e, defaultPath: unknown) => {
    const win = BrowserWindow.fromWebContents(e.sender)!;
    const result = await dialog.showOpenDialog(win, {
      title: "Choose vault location",
      defaultPath: typeof defaultPath === "string" ? defaultPath : undefined,
      // No createDirectory: the app creates the named vault folder itself.
      properties: ["openDirectory"],
    });
    if (result.canceled || !result.filePaths.length) return null;
    vaultPacks.grantParent(trackVaultPackSender(e.sender), result.filePaths[0]);
    return result.filePaths[0];
  });

  ipcMain.handle("create-vault", async (_e, request: { parent?: unknown; name?: unknown } | null) =>
    createVaultFolder(request?.parent, request?.name));

  // Vault packs (ADR 0050). The renderer only ever holds opaque tokens and
  // summaries; `inspect` writes nothing and `create` applies the exact bytes
  // that were inspected, so there is no path to a silent install from here.
  ipcMain.handle("vault-pack:choose", async (e) => {
    const senderId = trackVaultPackSender(e.sender);
    // Native dialogs can't be driven by Playwright; headless e2e injects the choice.
    let chosen: string | null;
    if (isHeadless && process.env.GEODE_TEST_VAULT_PACK_PICK) {
      chosen = process.env.GEODE_TEST_VAULT_PACK_PICK;
    } else {
      const win = BrowserWindow.fromWebContents(e.sender)!;
      const result = await dialog.showOpenDialog(win, {
        title: "Choose a vault pack",
        filters: [{ name: "Geode vault pack", extensions: ["vault"] }],
        properties: ["openFile"],
      });
      chosen = result.canceled || !result.filePaths.length ? null : result.filePaths[0];
    }
    if (chosen) vaultPacks.grantPath(senderId, chosen);
    return chosen;
  });
  ipcMain.handle("vault-pack:inspect", (e, packPath: unknown) => vaultPacks.inspect(trackVaultPackSender(e.sender), packPath));
  ipcMain.handle("vault-pack:inspect-dropped", async (e, packPath: unknown) => {
    const senderId = trackVaultPackSender(e.sender);
    await vaultPacks.grantDropped(senderId, packPath);
    return vaultPacks.inspect(senderId, packPath);
  });
  ipcMain.handle("vault-pack:discard", (e, token: unknown) => vaultPacks.discard(trackVaultPackSender(e.sender), token));
  ipcMain.handle("vault-pack:create", (e, request: { token?: unknown; parent?: unknown; name?: unknown } | null) =>
    vaultPacks.create(trackVaultPackSender(e.sender), request?.token, request?.parent, request?.name));
  ipcMain.handle("vault-pack:launch", async (e) => {
    const senderId = trackVaultPackSender(e.sender);
    const packPath = pendingLaunchPack;
    pendingLaunchPack = null;
    if (!packPath) return null;
    vaultPacks.grantPath(senderId, packPath);
    return vaultPacks.inspect(senderId, packPath);
  });
  ipcMain.handle("vault-pack:organization", (e) => vaultPacks.listOrganizationPacks(trackVaultPackSender(e.sender), organizationPackDir()));
  ipcMain.handle("vault-pack:export", (e) => exportCurrentVaultAsPack(BrowserWindow.fromWebContents(e.sender)));

  ipcMain.handle("get-recent-vaults", () => {
    const cfg = loadConfig();
    return cfg.recentVaults.filter((v) => fs.existsSync(v));
  });

  // Forgets a vault in the recent list only; the folder on disk is never touched.
  ipcMain.handle("remove-recent-vault", (_e, vaultPath: unknown) => {
    if (typeof vaultPath !== "string" || !vaultPath) throw new Error("A vault path is required");
    const cfg = loadConfig();
    cfg.recentVaults = cfg.recentVaults.filter((v) => v !== vaultPath);
    if (cfg.lastVault === vaultPath) delete cfg.lastVault;
    saveConfig(cfg);
  });

  ipcMain.handle("get-launch-vault", (e) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    return win ? launchTargets.get(win.id) ?? null : null;
  });

  ipcMain.handle("open-vault-window", async (e, requestedPath: string) => {
    const current = BrowserWindow.fromWebContents(e.sender);
    if (!current) throw new Error("The current window is unavailable");
    const root = path.resolve(requestedPath);
    const stat = await fsp.stat(root).catch(() => null);
    if (!stat?.isDirectory()) throw new Error(`Not a folder: ${root}`);

    const knownWindows = BrowserWindow.getAllWindows().flatMap((win) => {
      const vaultPath = sessions.get(win.id)?.root ?? launchTargets.get(win.id);
      return vaultPath ? [{ windowId: win.id, vaultPath }] : [];
    });
    const action = selectVaultWindowAction(root, current.id, knownWindows);
    if (action.kind === "current") return { action: "current" as const };
    if (action.kind === "focus") {
      const target = BrowserWindow.getAllWindows().find((win) => win.id === action.windowId);
      if (target) {
        // In headless mode the window was deliberately created with
        // `show: false`; showing and focusing it here would defeat that and
        // pop a real, focus-stealing window mid-test-run. The action result is
        // unchanged, so the IPC contract (and its assertions) still hold —
        // only the native raise is suppressed.
        if (!isHeadless) {
          if (target.isMinimized()) target.restore();
          target.show();
          target.focus();
        }
        return { action: "focused" as const };
      }
    }
    createWindow(false, root);
    return { action: "created" as const };
  });

  // Enterprise-managed plugin policy — machine-level, not vault-scoped (see
  // policyFilePath()/loadManagedPolicy() above and docs/adr/0002). No
  // caching: re-read on every call so a new vault window opened in an
  // already-running process picks up a just-changed policy immediately.
  ipcMain.handle("get-plugin-policy", () => loadManagedPolicy());

  /** Vault root of the calling window, for evaluating the effective install policy (null: machine layer only). */
  const installPolicyRoot = (e: Electron.IpcMainInvokeEvent): string | null => {
    const win = BrowserWindow.fromWebContents(e.sender);
    return (win && sessions.get(win.id)?.root) ?? null;
  };

  // Machine + vault policy merged for this window's vault (docs/adr/0051).
  // Same read-fresh model; a window with no vault open gets the machine layer
  // alone.
  ipcMain.handle("get-effective-policy", (e) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    return loadEffectivePolicy((win && sessions.get(win.id)?.root) ?? null);
  });

  const httpRequests = new SenderRequests();
  const httpOwners = new Set<number>();
  ipcMain.handle("host-http-request", async (e, id: string, request: HostHttpRequest) => {
    if (!httpOwners.has(e.sender.id)) {
      httpOwners.add(e.sender.id);
      e.sender.once("destroyed", () => { httpRequests.cancelOwner(e.sender.id); httpOwners.delete(e.sender.id); });
    }
    return httpRequests.run(e.sender.id, id, request);
  });
  ipcMain.on("host-http-cancel", (e, id: string) => { httpRequests.cancel(e.sender.id, id); });

  const syncOwners = new Map<string, { senderId: number; token: string }>();
  const syncEditorWaiters = new Map<string, (reason: string | null) => void>();
  const requestEditor = (win: BrowserWindow, token: string, phase: "prepare" | "release", relative = ""): Promise<string | null> => new Promise(resolve => {
    if (win.isDestroyed()) { resolve("Vault window closed during sync"); return; }
    const key = `${win.webContents.id}:${token}:${phase}`;
    const timeout = setTimeout(() => { syncEditorWaiters.delete(key); resolve("Editor guard timed out"); }, 5000);
    syncEditorWaiters.set(key, reason => { clearTimeout(timeout); syncEditorWaiters.delete(key); resolve(reason); });
    win.webContents.send(`sync-editor-${phase}`, token, relative);
  });
  ipcMain.on("sync-editor-result", (e, token: string, phase: string, reason: unknown) => {
    syncEditorWaiters.get(`${e.sender.id}:${token}:${phase}`)?.(reason === null ? null : typeof reason === "string" ? reason : "Invalid editor guard response");
  });
  // Managed sync policy (docs/adr/0053): effective policy of the calling window's vault, read fresh per call.
  const syncPolicyFor = createSyncPolicyFor(e => { const win = BrowserWindow.fromWebContents(e.sender); return (win && sessions.get(win.id)?.root) ?? null; });
  registerHubSyncIpc(ipcMain, undefined, syncPolicyFor);
  registerIcloudContainerIpc(ipcMain, undefined, syncPolicyFor);
  const pairing = registerPairingIpc(ipcMain);
  app.on("before-quit", () => pairing.closeAll());
  ipcMain.handle("sync-owner-claim", async e => {
    assertSyncChannelAllowed(syncPolicyFor, e);
    const win = BrowserWindow.fromWebContents(e.sender)!; const session = sessions.get(win.id);
    if (!session) throw new Error("No vault open");
    const root = await fsp.realpath(session.root);
    if (sessions.get(win.id) !== session) throw new Error("Vault changed");
    const existing = syncOwners.get(root);
    if (existing) return existing.senderId === e.sender.id ? existing.token : null;
    const senderId = e.sender.id; const token = randomUUID(); syncOwners.set(root, { senderId, token });
    e.sender.once("destroyed", () => { if (syncOwners.get(root)?.token === token) syncOwners.delete(root); });
    return token;
  });
  ipcMain.handle("sync-owner-release", (e, token: string) => { for (const [root, owner] of syncOwners) if (owner.senderId === e.sender.id && owner.token === token) syncOwners.delete(root); });
  ipcMain.handle("sync-private-storage", async (e, token: string, binding: string, request: import("../shared/sync-safety").SyncStorageRequest) => {
    assertSyncChannelAllowed(syncPolicyFor, e);
    const win = BrowserWindow.fromWebContents(e.sender)!; const session = sessions.get(win.id);
    if (!session || typeof binding !== "string" || !/^[a-f0-9]{64}$/.test(binding)) throw new Error("Invalid sync storage binding");
    const root = await fsp.realpath(session.root); const owner = syncOwners.get(root);
    if (sessions.get(win.id) !== session || owner?.senderId !== e.sender.id || owner.token !== token) throw new Error("Sync ownership changed");
    const vaultPrivateRoot = path.join(app.getPath("userData"), "sync-private", createHash("sha256").update(root).digest("hex"));
    const storage = new SyncPrivateStorage(path.join(vaultPrivateRoot, binding));
    let result: unknown;
    switch (request.action) {
      case "stage": result = await storage.stage(request.key, request.data); break;
      case "read-stage": result = await storage.readStage(request.key); break;
      case "save-operation": result = await storage.saveOperation(request.key, request.value); break;
      case "load-operations": result = await storage.loadOperations(); break;
      case "release": result = await storage.release(request.key); break;
      case "release-bytes": result = await storage.releaseBytes(request.key); break;
      case "gc": if (!Array.isArray(request.retain) || request.retain.some(id => typeof id !== "string")) throw new Error("Invalid sync storage request"); result = await storage.gc(request.retain); break;
      case "sweep": if (!Array.isArray(request.keep) || request.keep.some(id => typeof id !== "string")) throw new Error("Invalid sync storage request"); result = await SyncPrivateStorage.sweepBindings(vaultPrivateRoot, request.keep, request.force === true); break;
      default: throw new Error("Invalid sync storage request");
    }
    if (sessions.get(win.id) !== session || syncOwners.get(root) !== owner) throw new Error("Sync ownership changed");
    return result;
  });
  ipcMain.handle("sync-local-apply", async (e, ownerToken: string, input: GuardedMutation) => {
    assertSyncChannelAllowed(syncPolicyFor, e);
    const win = BrowserWindow.fromWebContents(e.sender)!; const session = sessions.get(win.id);
    if (!session) throw new Error("No vault open");
    const root = await fsp.realpath(session.root);
    let preparedSessions: Map<number, typeof session> | undefined;
    let preparedWindows: number[] | undefined;
    const assertContext = () => {
      const owner = syncOwners.get(root);
      if (!owner || owner.senderId !== e.sender.id || owner.token !== ownerToken || sessions.get(win.id) !== session) throw new Error("Sync owner or vault changed");
      if (preparedSessions && (sessions.size !== preparedSessions.size || [...preparedSessions].some(([id, current]) => sessions.get(id) !== current))) throw new Error("Vault window changed during sync");
      if (preparedWindows && JSON.stringify(BrowserWindow.getAllWindows().map(peer => peer.id).sort()) !== JSON.stringify(preparedWindows)) throw new Error("Vault window opened or closed during sync");
    };
    return withPathLock([`sync-editor-guard:${root}`], async () => {
      assertContext(); const participants: BrowserWindow[] = [];
      // Conservatively restart even for an unrelated window change. No writer may
      // join a vault after the prepared participant set was frozen.
      preparedSessions = new Map(sessions);
      preparedWindows = BrowserWindow.getAllWindows().map(peer => peer.id).sort();
      for (const [id, candidate] of sessions) {
        if (await fsp.realpath(candidate.root) === root) { const peer = BrowserWindow.fromId(id); if (peer) participants.push(peer); }
      }
      const token = randomUUID(); let result; let failure: unknown;
      try {
        const reasons = await Promise.all(participants.map(peer => requestEditor(peer, token, "prepare", input.path)));
        const blocked = reasons.find(reason => reason !== null); if (blocked) throw new Error(blocked);
        assertContext();
        const apply = input.namespace === "portable-config" && !isPortableAssetPath(input.path) ? applyPortableMutation : applyGuardedMutation;
        result = await apply(root, path.join(app.getPath("userData"), "sync-recovery", createHash("sha256").update(root).digest("hex")), input, { trash: target => shell.trashItem(target), assertContext });
        if (input.namespace !== "portable-config") for (const peer of participants) if (!peer.isDestroyed()) peer.webContents.send("vault-event", { event: input.kind === "trash" ? "delete" : input.kind === "mkdir" ? "create-folder" : input.expectedHash === null ? "create" : "modify", path: input.path, mutationId: input.operationId });
      } catch (error) { failure = error; }
      finally {
        const releases = await Promise.all(participants.map(peer => requestEditor(peer, token, "release")));
        if (!failure && releases.some(reason => reason !== null)) failure = new Error("Editor refresh incomplete; sync can retry safely");
      }
      if (failure) throw failure; return result;
    });
  });

  ipcMain.handle("vault-refresh-scan", async (e) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    const session = win && sessions.get(win.id);
    if (!session) return { status: "unavailable", entries: [], failure: { operation: "scan", category: "missing-path", code: "VAULT_NOT_FOUND" } };
    try {
      const entries = await listVaultFiles(session.root, { strictSync: true, refreshOnly: true });
      if (sessions.get(win!.id) !== session) return { status: "cancelled", entries: [] };
      return { status: "complete", entries };
    } catch (error) {
      // Return an envelope: Electron does not preserve custom thrown Error fields.
      const failure = error instanceof Error && "failure" in error ? error.failure : { operation: "scan", category: "internal", code: "UNKNOWN" };
      return { status: "unavailable", entries: [], failure };
    }
  });

  ipcMain.handle("vault-sync-scan", async (e) => {
    assertSyncChannelAllowed(syncPolicyFor, e);
    const win = BrowserWindow.fromWebContents(e.sender)!;
    const session = sessions.get(win.id);
    if (!session) throw new Error("No vault open");
    const entries = await listVaultFiles(session.root, { strictSync: true });
    if (sessions.get(win.id) !== session) throw new Error("Vault changed during sync scan");
    return entries;
  });

  // Same strict scan, but iCloud placeholders come back as blocked paths (untouchable by the engine) instead of
  // failing the whole scan. Used by the desktop sync host; `vault-sync-scan` stays for older callers.
  ipcMain.handle("vault-sync-scan-blocked", async (e) => {
    assertSyncChannelAllowed(syncPolicyFor, e);
    const win = BrowserWindow.fromWebContents(e.sender)!;
    const session = sessions.get(win.id);
    if (!session) throw new Error("No vault open");
    const blocked: Array<{ path: string; reason: string }> = [];
    const entries = await listVaultFiles(session.root, { strictSync: true, onBlocked: issue => blocked.push(issue) });
    if (sessions.get(win.id) !== session) throw new Error("Vault changed during sync scan");
    return { entries, blocked };
  });

  ipcMain.handle("vault-list", async (e) => {
    const win = BrowserWindow.fromWebContents(e.sender)!;
    const session = sessions.get(win.id);
    if (!session) throw new Error("No vault open");
    return listVaultFiles(session.root);
  });

  ipcMain.handle("vault-read", async (e, rel: string) => {
    const win = BrowserWindow.fromWebContents(e.sender)!;
    return fsp.readFile(resolveVaultPath(win, rel), "utf8");
  });

  ipcMain.handle("plugin-file-read", async (e, rel: string, _rendererSentAt: number) => {
    const mainReceivedAt = Date.now();
    const win = BrowserWindow.fromWebContents(e.sender)!;
    const fsStartedAt = Date.now();
    try {
      const injectedDelayMs = Number(process.env.GEODE_TEST_PLUGIN_IO_DELAY_MS ?? 0);
      if (injectedDelayMs > 0) await new Promise((resolve) => setTimeout(resolve, injectedDelayMs));
      const content = await fsp.readFile(resolveVaultPath(win, rel), "utf8");
      const match = /^\.geode\/plugins\/([a-z0-9][a-z0-9-]*)\/main\.js$/.exec(rel.replace(/\\/g, "/"));
      let secretCapability: string | undefined;
      if (match) { secretCapability = randomUUID(); secretCapabilities.set(secretCapability, { senderId: e.sender.id, owner: match[1] }); }
      return { ok: true, content, secretCapability, mainReceivedAt, fsStartedAt, fsFinishedAt: Date.now() };
    } catch (error) {
      return {
        ok: false,
        errorCode: (error as NodeJS.ErrnoException).code ?? "READ_FAILED",
        mainReceivedAt,
        fsStartedAt,
        fsFinishedAt: Date.now(),
      };
    }
  });

  ipcMain.handle("plugin-files-replace", async (e, id: string, expectedManifest: string, replacement: PluginFileSet) => {
    if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) throw new Error("INVALID_PLUGIN_ID");
    const win = BrowserWindow.fromWebContents(e.sender)!;
    const session = sessions.get(win.id);
    if (!session) throw new Error("No vault open");
    guardPluginInstall(session.root, "plugin-files-replace");
    const pluginRoot = path.join(session.root, ".geode", "plugins", id);
    const readOptional = (file: string) => fsp.readFile(path.join(pluginRoot, file), "utf8").catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return null;
      throw error;
    });
    await withVaultMutation(session.root, [pluginRoot], async () => {
      await assertNotPolicyFile(session.root, pluginRoot, "remove");
      const manifest = await readOptional("manifest.json");
      if (manifest !== expectedManifest) {
        throw new Error("PLUGIN_FILES_CHANGED");
      }
      const parent = path.dirname(pluginRoot);
      const staging = await fsp.mkdtemp(path.join(parent, `.replace-${id}-`));
      const backup = `${staging}-backup-${randomUUID()}`;
      try {
        await fsp.cp(pluginRoot, staging, { recursive: true });
        await fsp.writeFile(path.join(staging, "manifest.json"), replacement.manifest, "utf8");
        await fsp.writeFile(path.join(staging, "main.js"), replacement.main, "utf8");
        if (replacement.styles === null) await fsp.rm(path.join(staging, "styles.css"), { force: true });
        else await fsp.writeFile(path.join(staging, "styles.css"), replacement.styles, "utf8");
        await fsp.rename(pluginRoot, backup);
        try {
          await fsp.rename(staging, pluginRoot);
        } catch (error) {
          await fsp.rename(backup, pluginRoot);
          throw error;
        }
        // The active directory has committed. Backup cleanup is best-effort;
        // surfacing it as a failed transaction would invite an unsafe retry
        // against an already-replaced manifest.
        await fsp.rm(backup, { recursive: true, force: true }).catch(() => {});
      } finally {
        await fsp.rm(staging, { recursive: true, force: true });
      }
    });
  });

  ipcMain.handle("vault-read-binary", async (e, rel: string) => {
    const win = BrowserWindow.fromWebContents(e.sender)!;
    const buf = await fsp.readFile(resolveVaultPath(win, rel));
    return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  });

  ipcMain.handle("vault-write", async (e, rel: string, data: string, options?: DataWriteOptions) => {
    const win = BrowserWindow.fromWebContents(e.sender)!;
    const abs = resolveVaultPath(win, rel);
    const root = sessions.get(win.id)!.root;
    return withVaultMutation(root, [abs], async () => {
      await assertNotPolicyFile(root, abs, "write");
      return writeVaultFile(abs, data, options);
    });
  });

  ipcMain.handle("vault-write-binary", async (e, rel: string, data: ArrayBuffer, options?: DataWriteOptions) => {
    const win = BrowserWindow.fromWebContents(e.sender)!;
    const abs = resolveVaultPath(win, rel);
    const root = sessions.get(win.id)!.root;
    return withVaultMutation(root, [abs], async () => {
      await assertNotPolicyFile(root, abs, "write");
      return writeVaultBinary(abs, data, options);
    });
  });

  const deviceStore = new PrivateKeyStore(path.join(app.getPath("userData"), "device-state"), "json");
  const secretStore = new PrivateKeyStore(path.join(app.getPath("userData"), "secrets"), "bin");
  const stateKey = (key: string) => {
    if (!key || key.includes("\0")) throw new Error("Invalid device-state key");
    return key;
  };
  const secretKey = (namespace: string, key: string) => {
    if (!namespace || !key || namespace.includes("\0") || key.includes("\0")) throw new Error("Invalid secret key");
    return `${namespace}\0${key}`;
  };
  const secretOwner = (senderId: number, capability: string) => {
    const claimed = secretCapabilities.get(capability);
    if (!claimed || claimed.senderId !== senderId) throw new Error("Invalid secret capability");
    return claimed.owner;
  };
  ipcMain.handle("device-state-read", async (_e, key: string) => JSON.parse((await deviceStore.read(stateKey(key)))?.toString("utf8") ?? "null"));
  ipcMain.handle("device-state-write", async (_e, key: string, value: unknown) => deviceStore.write(stateKey(key), Buffer.from(JSON.stringify(value))));
  ipcMain.handle("device-state-remove", async (_e, key: string) => deviceStore.remove(stateKey(key)));
  ipcMain.handle("secret-read", async (e, capability: string, key: string) => {
    if (!safeStorage.isEncryptionAvailable()) return null;
    const namespace = secretOwner(e.sender.id, capability);
    const encrypted = await secretStore.read(secretKey(namespace, key));
    return encrypted ? safeStorage.decryptString(encrypted) : null;
  });
  ipcMain.handle("secret-write", async (e, capability: string, key: string, value: string) => {
    if (!safeStorage.isEncryptionAvailable()) throw new Error("Secure secret storage is unavailable");
    const namespace = secretOwner(e.sender.id, capability);
    await secretStore.write(secretKey(namespace, key), safeStorage.encryptString(value));
  });
  ipcMain.handle("secret-remove", async (e, capability: string, key: string) => secretStore.remove(secretKey(secretOwner(e.sender.id, capability), key)));
  // Geode's own secrets (the HTTPS hub token). The namespace starts with "@", which no plugin id can (ids are [a-z0-9][a-z0-9-]*), so
  // a plugin capability can never address it; keys are restricted to a small grammar instead of being trusted.
  const APP_SECRET_NAMESPACE = "@geode";
  const appSecretKey = (key: unknown) => {
    if (typeof key !== "string" || !/^[A-Za-z0-9._:\/-]{1,300}$/.test(key)) throw new Error("Invalid app secret key");
    return secretKey(APP_SECRET_NAMESPACE, key);
  };
  ipcMain.handle("app-secret-read", async (_e, key: string) => {
    if (!safeStorage.isEncryptionAvailable()) return null;
    const encrypted = await secretStore.read(appSecretKey(key));
    return encrypted ? safeStorage.decryptString(encrypted) : null;
  });
  ipcMain.handle("app-secret-write", async (_e, key: string, value: string) => {
    if (!safeStorage.isEncryptionAvailable()) throw new Error("Secure secret storage is unavailable");
    if (typeof value !== "string" || !value || value.length > 8192) throw new Error("Invalid app secret value");
    await secretStore.write(appSecretKey(key), safeStorage.encryptString(value));
  });
  ipcMain.handle("app-secret-remove", async (_e, key: string) => secretStore.remove(appSecretKey(key)));

  ipcMain.handle("vault-mkdir", async (e, rel: string) => {
    const win = BrowserWindow.fromWebContents(e.sender)!;
    const root = sessions.get(win.id)!.root;
    const target = resolveVaultPath(win, rel);
    await withVaultMutation(root, [target], async () => {
      await assertNotPolicyFile(root, target, "mkdir");
      await fsp.mkdir(target, { recursive: true });
    });
  });

  // Obsidian's `adapter.list(normalizedPath)`: the direct children of a
  // folder, split into files/folders — not the recursive whole-vault walk
  // `vault-list` above does. Lets `fsp.readdir` throw ENOENT/ENOTDIR as-is
  // (rather than swallowing to an empty result, the way `vault-exists` does)
  // so callers can tell "empty folder" apart from "no such folder".
  ipcMain.handle("vault-list-dir", async (e, rel: string) => {
    const win = BrowserWindow.fromWebContents(e.sender)!;
    const root = requireVaultRoot(win);
    const target = resolveVaultPath(win, rel);
    const entries = await fsp.readdir(target, { withFileTypes: true });
    const files: string[] = [];
    const folders: string[] = [];
    for (const entry of entries) {
      const abs = toRel(root, path.join(target, entry.name));
      (entry.isDirectory() ? folders : files).push(abs);
    }
    return { files, folders };
  });

  ipcMain.handle("vault-delete", async (e, rel: string) => {
    const win = BrowserWindow.fromWebContents(e.sender)!;
    const abs = resolveVaultPath(win, rel);
    const root = sessions.get(win.id)!.root;
    return withVaultMutation(root, [abs], async () => {
      await assertNotPolicyFile(root, abs, "remove");
      // Move to OS trash rather than permanent deletion (Obsidian's default).
      await shell.trashItem(abs);
    });
  });

  // Obsidian's `adapter.rmdir(normalizedPath, recursive)`. Deliberately a
  // direct filesystem removal rather than a trip through the OS trash like
  // `vault-delete` above — see `./vault-remove` for why. The vault watcher
  // started in `startWatcher` is rooted at the vault, so the resulting
  // `delete`/`delete-folder` events (and the metadata-cache invalidation they
  // drive) arrive exactly as they do for any other removal; nothing extra to
  // fire here.
  registerVaultRemoveIpc(ipcMain, e => requireVaultRoot(BrowserWindow.fromWebContents(e.sender)!), assertNotPolicyFile);

  ipcMain.handle("vault-rename", async (e, rel: string, newRel: string) => {
    const win = BrowserWindow.fromWebContents(e.sender)!;
    const session = sessions.get(win.id)!;
    const from = resolveVaultPath(win, rel);
    const to = resolveVaultPath(win, newRel);
    return withVaultMutation(session.root, [from, to], async () => {
      if (sessions.get(win.id) !== session) throw new Error("Vault changed before rename");
      await assertNotPolicyFile(session.root, from, "rename-from");
      await assertNotPolicyFile(session.root, to, "rename-to");
      const folder = (await fsp.stat(from)).isDirectory();
      await fsp.mkdir(path.dirname(to), { recursive: true });
      await fsp.rename(from, to);
      for (const [id, candidate] of sessions) if (candidate.root === session.root) BrowserWindow.fromId(id)?.webContents.send("vault-event", { event: folder ? "create-folder" : "create", path: newRel, renamedFrom: rel });
    });
  });

  ipcMain.handle("vault-exists", async (e, rel: string) => {
    const win = BrowserWindow.fromWebContents(e.sender)!;
    try {
      await fsp.access(resolveVaultPath(win, rel));
      return true;
    } catch {
      return false;
    }
  });

  // Obsidian's "Show in system explorer" / "Reveal in Finder": highlight the
  // file or folder in the OS file manager. Desktop-only — no equivalent on
  // browser/mobile hosts, see HostServices.desktop in host/contracts.ts.
  ipcMain.handle("vault-reveal", async (e, rel: string) => {
    const win = BrowserWindow.fromWebContents(e.sender)!;
    shell.showItemInFolder(resolveVaultPath(win, rel));
  });

  ipcMain.handle("metadata-cache-begin", (e) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    const session = win && sessions.get(win.id);
    if (!session || session.generation < 0) throw Error("No active metadata vault session");
    session.metadataDb ??= openMetadataDb(session.root);
    return metadataReaders.begin(e.sender.id, session.root, session.generation);
  });
  ipcMain.handle("metadata-cache-page", (e, token: string, sequence: number) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    const session = win && sessions.get(win.id);
    if (!session || session.generation < 0) throw Error("No active metadata vault session");
    return metadataReaders.page(e.sender.id, session.generation, token, sequence);
  });
  ipcMain.handle("metadata-cache-cancel", (e, token: string) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    const session = win && sessions.get(win.id);
    if (session) metadataReaders.cancel(e.sender.id, session.generation, token);
  });
  ipcMain.handle("metadata-cache-read", async (e) => {
    const win = BrowserWindow.fromWebContents(e.sender)!;
    const session = sessions.get(win.id);
    if (!session) return null;
    try {
      session.metadataDb ??= openMetadataDb(session.root);
      return readAllMetadataEntries(session.metadataDb, { includeMentionKeys: false });
    } catch (error) {
      console.error("Failed to read metadata cache", error);
      return null;
    }
  });

  ipcMain.handle("metadata-cache-query-mentions", async (e, keys: unknown) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    const session = win && sessions.get(win.id);
    if (!session || session.generation < 0) return [];
    if (!Array.isArray(keys) || !keys.every((k) => typeof k === "string")) {
      throw new Error("Invalid mention query keys");
    }
    try {
      session.metadataDb ??= openMetadataDb(session.root);
      return queryMentionCandidates(session.metadataDb, keys);
    } catch (error) {
      console.error("Failed to query metadata mention candidates", error);
      return [];
    }
  });

  ipcMain.handle("metadata-cache-write", async (e, data: unknown) => {
    const win = BrowserWindow.fromWebContents(e.sender)!;
    const session = sessions.get(win.id);
    if (!session || !isPersistedMetadataIndexSnapshot(data)) return;
    try {
      session.metadataDb ??= openMetadataDb(session.root);
      replaceAllMetadataEntries(session.metadataDb, data);
    } catch (error) {
      console.error("Failed to write metadata cache", error);
    }
  });

  // Chunked counterpart to metadata-cache-write, used by the renderer's
  // fallback persist path (see MetadataCache.persistCache): each call carries
  // one bounded batch of entries rather than the whole vault, so this handler
  // — and the structured-clone IPC payload that reaches it — never has to
  // hold a full-vault-sized snapshot at once. Call metadata-cache-prune once
  // after the last batch to drop rows for since-deleted files.
  ipcMain.handle("metadata-cache-upsert", async (e, data: unknown) => {
    const win = BrowserWindow.fromWebContents(e.sender)!;
    const session = sessions.get(win.id);
    if (!session || !isPersistedMetadataIndexSnapshot(data)) return;
    try {
      session.metadataDb ??= openMetadataDb(session.root);
      upsertMetadataEntries(session.metadataDb, data.entries);
    } catch (error) {
      console.error("Failed to upsert metadata cache batch", error);
    }
  });

  ipcMain.handle("metadata-cache-prune", async (e, paths: unknown) => {
    const win = BrowserWindow.fromWebContents(e.sender)!;
    const session = sessions.get(win.id);
    if (!session || !Array.isArray(paths) || !paths.every((p) => typeof p === "string")) return;
    try {
      session.metadataDb ??= openMetadataDb(session.root);
      pruneMetadataEntries(session.metadataDb, paths);
    } catch (error) {
      console.error("Failed to prune metadata cache", error);
    }
  });

  // Local file-hash cache for the append-only sync engine's per-cycle reuse
  // check (see sync-service.ts's `snapshot` closure): a `(path, size, mtime)`
  // -> sha256 table sharing the same per-vault sqlite handle/session as the
  // metadata cache above, so a vault re-hash is skipped whenever a file's
  // stat hasn't changed since the last sync cycle.
  ipcMain.handle("hash-cache-read", async (e) => {
    const win = BrowserWindow.fromWebContents(e.sender)!;
    const session = sessions.get(win.id);
    if (!session) return null;
    try {
      session.metadataDb ??= openMetadataDb(session.root);
      return readHashCacheEntries(session.metadataDb);
    } catch (error) {
      console.error("Failed to read hash cache", error);
      return null;
    }
  });

  ipcMain.handle("hash-cache-upsert", async (e, data: unknown) => {
    const win = BrowserWindow.fromWebContents(e.sender)!;
    const session = sessions.get(win.id);
    if (!session || !isHashCacheEntries(data)) return;
    try {
      session.metadataDb ??= openMetadataDb(session.root);
      upsertHashCacheEntries(session.metadataDb, data);
    } catch (error) {
      console.error("Failed to upsert hash cache batch", error);
    }
  });

  ipcMain.handle("hash-cache-prune", async (e, paths: unknown) => {
    const win = BrowserWindow.fromWebContents(e.sender)!;
    const session = sessions.get(win.id);
    if (!session || !Array.isArray(paths) || !paths.every((p) => typeof p === "string")) return;
    try {
      session.metadataDb ??= openMetadataDb(session.root);
      pruneHashCacheEntries(session.metadataDb, paths);
    } catch (error) {
      console.error("Failed to prune hash cache", error);
    }
  });

  // Fire-and-forget: the renderer fell back to indexing the vault itself
  // because the background utility process was unavailable. This path used
  // to be completely silent (see the OOM postmortem this exists for) — now
  // it's visible in diagnostic.log even when no crash-recovery state exists
  // for the window yet.
  ipcMain.handle("metadata-fallback-entered", (e, info: unknown) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    const state = win ? crashStates.get(win.id) : undefined;
    const { reason, fileCount } = (info ?? {}) as { reason?: unknown; fileCount?: unknown };
    recordDiagnostic(state, {
      at: Date.now(),
      category: "metadata-index",
      level: "warn",
      message: "renderer-fallback-entered",
      metadata: {
        reason: sanitizeDiagnosticValue(String(reason ?? "unknown"), { maxLength: 200 }),
        fileCount: typeof fileCount === "number" ? fileCount : -1,
      },
    });
  });

  ipcMain.handle("metadata-indexer-start", async (e) => {
    const win = BrowserWindow.fromWebContents(e.sender)!;
    return sessions.get(win.id)?.indexerReady ?? null;
  });

  // Per-vault config stored in <vault>/.geode/<name>.json
  ipcMain.handle("config-read", async (e, name: string) => {
    const win = BrowserWindow.fromWebContents(e.sender)!;
    const session = sessions.get(win.id);
    if (!session) return null;
    try {
      return JSON.parse(
        await fsp.readFile(configFilePath(session.root, name), "utf8")
      );
    } catch {
      return null;
    }
  });

  ipcMain.handle("config-write", async (e, name: string, data: unknown) => {
    const win = BrowserWindow.fromWebContents(e.sender)!;
    const session = sessions.get(win.id);
    if (!session) return;
    const dir = path.join(session.root, ".geode");
    await withVaultMutation(session.root, [dir], async () => {
      // `name` is caller-controlled: `policy`, `../.geode/policy` and
      // `Policy.` all land on the host-owned policy file.
      const file = configFilePath(session.root, name);
      await assertNotPolicyFile(session.root, file, "write");
      await fsp.mkdir(dir, { recursive: true });
      await writeJsonAtomic(file, data);
    });
  });

  ipcMain.handle("get-vault-root", (e) => {
    const win = BrowserWindow.fromWebContents(e.sender)!;
    return sessions.get(win.id)?.root ?? null;
  });

  // Secret storage (`app.secretStorage`). Obsidian's API is SYNCHRONOUS —
  // `getSecret(id): string | null` — and hosted plugins use it that way:
  // obsidian-claude-threads calls `.startsWith('sk-')` straight on the result
  // and builds a subprocess env map out of several reads with no await
  // anywhere. So the renderer keeps an in-memory mirror, hydrated once through
  // this single blocking `sendSync`, and serves reads from it while writing
  // back through the async handlers below. The hydrate payload also carries
  // any plaintext entries the renderer is migrating out of the pre-keychain
  // localStorage store; they are only dropped there once this reports
  // `available`.
  ipcMain.on("secrets-read-all", (e, legacy: unknown) => {
    const migrating = legacy && typeof legacy === "object" ? (legacy as Record<string, string>) : {};
    try {
      e.returnValue = getSecretStore().hydrate(migrating);
    } catch (error) {
      console.error("Secret storage: failed to hydrate", error);
      e.returnValue = { available: false, secrets: {} };
    }
  });

  ipcMain.handle("secrets-get", (_e, id: unknown) =>
    typeof id === "string" ? getSecretStore().get(id) : null);

  ipcMain.handle("secrets-list", () => getSecretStore().list());

  ipcMain.handle("secrets-set", async (_e, id: unknown, value: unknown) => {
    if (typeof id !== "string" || typeof value !== "string") {
      throw new Error("Secret storage: id and value must be strings");
    }
    const store = getSecretStore();
    store.set(id, value);
    await store.flush();
  });

  ipcMain.handle("secrets-delete", async (_e, id: unknown) => {
    if (typeof id !== "string") return;
    const store = getSecretStore();
    store.delete(id);
    await store.flush();
  });

  ipcMain.handle("secrets-encryption-available", () => getSecretStore().isEncryptionAvailable());

  // Secret-backed request-header rules for the agent browser (P1, see
  // browser-header-rules.ts). Never returns a secret value — only whether
  // one is currently present for a rule's `secretId`.
  ipcMain.handle("browser-header-rules-list", (): HeaderRuleSummary[] =>
    getHeaderRuleStore().list().map((rule) => ({
      id: rule.id,
      host: rule.host,
      header: rule.header,
      secretId: rule.secretId,
      secretPresent: getSecretStore().get(rule.secretId) != null,
      createdBy: rule.createdBy,
      expiresAt: rule.expiresAt,
    })));

  ipcMain.handle("browser-header-rules-add", async (e, input: unknown): Promise<HeaderRuleAddResult> => {
    const parsed = parseCreateHeaderRuleInput(input);
    const store = getHeaderRuleStore();
    const now = new Date();

    let candidate: HeaderRule;
    try {
      candidate = createHeaderRule(parsed, now);
    } catch (error) {
      if (error instanceof HeaderRuleValidationError) {
        return { success: false, status: "invalid", message: error.message };
      }
      throw error;
    }

    // Identical-unexpired-rule refresh, no re-prompt (design §5.6). `list()`
    // already drops expired rules on load, so anything it returns here is by
    // definition unexpired. Compared on the same fields `createHeaderRule`
    // itself normalizes (lowercased host/header, port defaulted to 443).
    const normalizedPort = parsed.port ?? 443;
    const existing = store.list().find((rule) =>
      rule.host === candidate.host &&
      (rule.port ?? 443) === normalizedPort &&
      rule.header === candidate.header &&
      rule.secretId === candidate.secretId &&
      rule.valuePrefix === candidate.valuePrefix &&
      !!rule.allowLoopbackHttp === !!candidate.allowLoopbackHttp);

    if (existing) {
      store.remove(existing.id, now);
      const refreshed: HeaderRule = { ...existing, expiresAt: candidate.expiresAt, approvedAt: candidate.approvedAt };
      store.add(refreshed, now);
      await store.flush();
      return { success: true, ruleId: refreshed.id, host: refreshed.host, header: refreshed.header, expiresAt: refreshed.expiresAt };
    }

    // Always shown before persisting — no trusted-caller bypass, ever (design
    // §5.6), mirroring the `confirmDetach`/`confirmManagement` native-dialog
    // style at `externalRootSession` above.
    const win = BrowserWindow.fromWebContents(e.sender)!;
    const expiryLabel = candidate.expiresAt
      ? `agent browser only, expires in ${minutesUntil(candidate.expiresAt, now)} min`
      : "permanent";
    const requesterLine = candidate.requester ? ` Requested by thread '${candidate.requester}'.` : "";
    const dialogOptions: Electron.MessageBoxOptions = {
      type: "question",
      title: "Send secret as a request header?",
      message: `Send secret "${candidate.secretId}" as header "${candidate.header}" to ${candidate.host} (${expiryLabel}).${requesterLine}`,
      buttons: ["Cancel", "Send to this host"],
      defaultId: 0,
      cancelId: 0,
      noLink: true,
    };
    if (requiresStrongWarning(candidate.header)) {
      dialogOptions.detail =
        `Warning: the "${candidate.header}" header can carry a full login session or credential to this host, not just a bypass token.`;
    }
    const result = await dialog.showMessageBox(win, dialogOptions);
    if (result.response !== 1) return { success: false, status: "declined" };

    store.add(candidate, now);
    await store.flush();
    return { success: true, ruleId: candidate.id, host: candidate.host, header: candidate.header, expiresAt: candidate.expiresAt };
  });

  // No dialog: removal only reduces egress (design §5.6).
  ipcMain.handle("browser-header-rules-remove", (_e, id: unknown) =>
    typeof id === "string" ? getHeaderRuleStore().remove(id) : false);

  // GitHub App auth (see github-auth/). Opening the verification URL is a
  // browser launch, not a window, but is still skipped under GEODE_HEADLESS.
  ipcMain.handle("github-auth-status", (e) => getGithubAuth(e.sender).getStatus());
  ipcMain.handle("github-auth-get-settings", (e) => {
    getGithubAuth(e.sender); // refresh githubVaultRoot for this window
    return describeGithubAppSettings({ global: loadConfig().github, vault: readVaultAppConfig(githubVaultRoot), policy: githubPolicy() });
  });
  ipcMain.handle("github-auth-set-settings", (e, input: unknown) => {
    getGithubAuth(e.sender);
    // Managed `github.settingsLocked`: enforced here in main, not just by a disabled form.
    if (githubPolicy().settingsLocked) {
      return { ok: false as const, errors: {}, blockedByPolicy: true as const, message: settingsLockedMessage() };
    }
    const cfg = loadConfig();
    const update = input && typeof input === "object" && (input as { reset?: unknown }).reset === true
      ? { ok: true as const, github: undefined }
      : applyGithubAppSettingsInput(cfg.github, input);
    if (!update.ok) return update;
    const { github: _old, ...rest } = cfg;
    saveConfig(update.github ? { ...rest, github: update.github } : rest);
    return { ok: true as const, settings: describeGithubAppSettings({ global: update.github, vault: readVaultAppConfig(githubVaultRoot), policy: githubPolicy() }) };
  });
  ipcMain.handle("github-auth-app-info", (e, opts: unknown) => githubIpc(() => getGithubAuth(e.sender).getAppReport((opts as { fresh?: unknown } | undefined)?.fresh === true)));
  ipcMain.handle("github-auth-start", (e, opts: unknown) => githubIpc(async () => {
    const confirmExtraPermissions = (opts as { confirmExtraPermissions?: unknown } | null)?.confirmExtraPermissions === true;
    const device = await getGithubAuth(e.sender).startSignIn({ confirmExtraPermissions });
    if (!isHeadless) void shell.openExternal(device.verificationUri);
    return { userCode: device.userCode, verificationUri: device.verificationUri };
  }));
  ipcMain.handle("github-auth-list-access", (e) => githubIpc(() => getGithubAuth(e.sender).listAccess()));
  ipcMain.handle("github-auth-check-repo", (e, repo: unknown) => githubIpc(() => {
    if (typeof repo !== "string" || !/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error("Expected owner/name");
    return getGithubAuth(e.sender).checkRepo(repo);
  }));
  ipcMain.handle("github-auth-get-token", (e, repo: unknown) => githubIpc(() => {
    if (repo !== undefined && (typeof repo !== "string" || !/^[\w.-]+\/[\w.-]+$/.test(repo))) throw new Error("Expected owner/name");
    return getGithubAuth(e.sender).getAccessToken(repo);
  }));
  ipcMain.handle("github-auth-disconnect", (e) => githubIpc(() => getGithubAuth(e.sender).disconnect()));
  ipcMain.handle("github-auth-open-url", (_e, url: unknown) => {
    if (typeof url === "string" && /^https:\/\/github\.com\//.test(url) && !isHeadless) void shell.openExternal(url);
  });

  // Plugin discovery: list subfolders of <vault>/.geode/plugins/ that look
  // like a plugin (contain a manifest.json). Reading/writing manifest.json,
  // main.js, and data.json themselves goes through the generic vault-read/
  // vault-write/vault-exists handlers above, which are not restricted to
  // indexed (non-dotfile) vault paths.
  ipcMain.handle("plugins-list-ids", async (e) => {
    const win = BrowserWindow.fromWebContents(e.sender)!;
    const session = sessions.get(win.id);
    if (!session) return [];
    const pluginsDir = path.join(session.root, ".geode", "plugins");
    let entries;
    try {
      entries = await fsp.readdir(pluginsDir, { withFileTypes: true });
    } catch {
      return [];
    }
    const directories = entries.filter((entry) => entry.isDirectory());
    const inspected = await Promise.all(directories.map(async (entry) => ({
      id: entry.name,
      hasManifest: await fsp.access(path.join(pluginsDir, entry.name, "manifest.json"))
        .then(() => true)
        .catch(() => false),
    })));
    return inspected.filter((entry) => entry.hasManifest).map((entry) => entry.id);
  });

  // App-owned built-ins plus vault-owned community themes. Local themes with
  // the same name override their built-in counterpart when read.
  ipcMain.handle("themes-list", async (e) => {
    const win = BrowserWindow.fromWebContents(e.sender)!;
    const session = sessions.get(win.id);
    if (!session) return [];
    return listThemes(session.root);
  });

  ipcMain.handle("theme-read-css", async (e, id: unknown) => {
    const win = BrowserWindow.fromWebContents(e.sender)!;
    const session = sessions.get(win.id);
    if (!session) throw new Error("No vault is open");
    return readThemeCss(session.root, id);
  });

  ipcMain.handle("open-external", (_e, url: string) => {
    // Web links and mailto: addresses only — never file:/javascript:/etc.
    if (/^(https?:\/\/|mailto:)/i.test(url)) shell.openExternal(url);
  });

  ipcMain.handle("open-local-file", async (e, href: string) => {
    const target = parseLocalFileHref(href);
    if (!target || !path.isAbsolute(target.path)) return { kind: "rejected" } as const;

    const win = BrowserWindow.fromWebContents(e.sender);
    const session = win ? sessions.get(win.id) : null;
    if (!session) return { kind: "rejected" } as const;

    const stat = await fsp.stat(target.path).catch(() => null);
    if (!stat?.isFile()) return { kind: "rejected" } as const;

    // Resolve symlinks before deciding whether a path is vault-contained.
    // A symlink inside the vault that points outside must use the OS handler.
    const [realRoot, realTarget] = await Promise.all([
      fsp.realpath(session.root).catch(() => null),
      fsp.realpath(target.path).catch(() => null),
    ]);
    if (!realRoot || !realTarget) return { kind: "rejected" } as const;
    const realRel = path.relative(realRoot, realTarget);
    if (realRel !== "" && !realRel.startsWith(`..${path.sep}`) && realRel !== ".." && !path.isAbsolute(realRel)) {
      const rel = toRel(session.root, path.resolve(target.path));
      if (!rel.startsWith("../") && rel !== "..") {
        return { kind: "vault", path: rel, line: target.line, column: target.column } as const;
      }
    }

    // Not in the vault, but it may still be inside a Project folder the user
    // attached read-only. Those are openable in Geode's external read-only
    // viewer (ADR-0015), so handing them to the OS would ignore a grant the
    // user explicitly made. Resolution is on the realpath, so a symlink cannot
    // widen the grant, and it is scoped to roots this window exposes.
    const external = await externalRootSession(e.sender)
      .then((roots) => roots.resolveOpenableFile(realTarget))
      .catch(() => null);
    if (external) {
      return {
        kind: "external-resource",
        ref: external.ref,
        rootLabel: external.label,
      } as const;
    }

    const error = await shell.openPath(realTarget);
    return error ? ({ kind: "rejected" } as const) : ({ kind: "external" } as const);
  });

  // Community install-from-GitHub (see src/main/community.ts). Resolve returns
  // install metadata for the modal preview; install downloads + writes files.
  // Both re-resolve from the caller's owner/repo spec — the renderer never
  // supplies file URLs or paths.
  ipcMain.handle("community-resolve", async (e, spec: string, opts: ResolveOpts) => {
    guardPluginInstall(installPolicyRoot(e), "community-resolve", spec);
    // The open vault (if any) lets a plugin locked under a semver range (ADR 0050) resolve inside that range.
    const win = BrowserWindow.fromWebContents(e.sender);
    const session = win ? sessions.get(win.id) : undefined;
    return resolveCommunity(spec, opts ?? {}, session?.root);
  });

  ipcMain.handle("community-install", async (e, spec: string, opts: ResolveOpts) => {
    const win = BrowserWindow.fromWebContents(e.sender)!;
    const session = sessions.get(win.id);
    if (!session) throw new Error("No vault open");
    guardPluginInstall(session.root, "community-install", spec);
    return installCommunity(session.root, spec, opts ?? {});
  });

  // Import community plugins & themes from an existing Obsidian `.obsidian/`
  // folder in the same vault into `.geode/` (see src/main/obsidian-import.ts).
  // Copies files only; the renderer persists the enabled list + applies the
  // theme from the returned result.
  ipcMain.handle("community-import-obsidian", async (e) => {
    const win = BrowserWindow.fromWebContents(e.sender)!;
    const session = sessions.get(win.id);
    if (!session) throw new Error("No vault open");
    guardPluginInstall(session.root, "community-import-obsidian");
    return importFromObsidianVault(session.root);
  });

  // Web Viewer's "Import cookies from Chrome" (src/main/chrome-cookies.ts).
  // Done in the main process: it needs filesystem + Keychain (child_process)
  // access, and keeps the decrypted cookie values out of the renderer beyond
  // what's actually injected into the persist:webviewer session.
  ipcMain.handle("chrome-list-profiles", () => listChromeProfiles());
  ipcMain.handle("chrome-import-cookies", (_e, profileDir: string) => importChromeCookies(profileDir));

  // Per-process CPU/memory telemetry for the Settings -> Performance tab
  // (src/renderer/settings/performance-tab.ts). Polled from the renderer on
  // a timer, so no caching here -- always return a fresh snapshot.
  ipcMain.handle("get-process-metrics", () => getProcessMetricsSnapshot());

  // Descriptor exhaustion is invisible until something needs a *new*
  // descriptor at an awkward moment — spawning a sandboxed <webview>
  // renderer, which then aborts with a bare "exit code 6". The Web Viewer's
  // crash handler asks for this so it can say what actually went wrong.
  ipcMain.handle("get-fd-pressure", (e): FdPressureSnapshot => {
    const snapshot = probeFdPressure();
    if (snapshot.underPressure) {
      const win = BrowserWindow.fromWebContents(e.sender);
      recordDiagnostic(win ? crashStates.get(win.id) : undefined, {
        at: Date.now(),
        category: "resources",
        level: "warning",
        message: "file-descriptor-pressure",
        metadata: {
          openFileDescriptors: snapshot.openFileDescriptors,
          limit: snapshot.limit,
          exhausted: snapshot.exhausted,
        },
      });
    }
    return snapshot;
  });
  ipcMain.handle("crash-recovery-state", (e) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    const state = win ? crashStates.get(win.id) : undefined;
    return { suppressPlugins: state?.suppressPlugins ?? false, entries: crashJournal().read() };
  });
  ipcMain.handle("crash-diagnostic", async (e, entry: CrashDiagnostic) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    recordDiagnostic(win ? crashStates.get(win.id) : undefined, {
      at: Date.now(), category: "renderer-diagnostic", message: entry.type,
    });
    return crashJournal().append(entry);
  });
  ipcMain.handle("crash-active-plugins", (e, pluginIds: string[]) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    const state = win ? crashStates.get(win.id) : undefined;
    if (state) {
      state.activePlugins = [...pluginIds];
      recordDiagnostic(state, {
        at: Date.now(), category: "plugins", message: "active-plugins-updated",
        metadata: { pluginIds: pluginIds.map((id) => sanitizeDiagnosticValue(id, { maxLength: 100 })).join(",") },
      });
    }
  });
  ipcMain.handle("crash-recovery-leave", (e) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    const state = win ? crashStates.get(win.id) : undefined;
    if (state) state.suppressPlugins = false;
  });
  ipcMain.handle("artifact-register", async (e, root: string, options?: { devServerUrl?: unknown; entry?: unknown }) => {
    try {
      // Options are untrusted renderer input; the runtime validates devServerUrl and entry.
      const devServerUrl = options && typeof options === "object" ? options.devServerUrl : undefined;
      const entry = options && typeof options === "object" ? options.entry : undefined;
      return { ok: true, registration: await artifactRuntime.register(e.sender, root, { devServerUrl, entry }) } as const;
    } catch (error) {
      return serializeArtifactRegistrationError(error);
    }
  });
  ipcMain.handle("artifact-unregister", (e, registrationId: string) =>
    artifactRuntime.unregister(e.sender, registrationId));
  ipcMain.handle("artifact-state", (e, registrationId: string) =>
    artifactRuntime.getState(e.sender, registrationId));
  ipcMain.handle("artifact-capture", (e, root: string, options?: { url?: unknown; entry?: unknown; width?: unknown; height?: unknown }) =>
    artifactRuntime.capture(e.sender, root, {
      url: options && typeof options === "object" ? options.url : undefined,
      entry: options && typeof options === "object" ? options.entry : undefined,
      width: options && typeof options === "object" ? options.width : undefined,
      height: options && typeof options === "object" ? options.height : undefined,
    }));
  ipcMain.handle("artifact-thumbnail", (_e, root: string, options?: { entry?: unknown; width?: unknown; height?: unknown }) =>
    artifactRuntime.captureThumbnail(root, {
      entry: options && typeof options === "object" ? options.entry : undefined,
      width: options && typeof options === "object" ? options.width : undefined,
      height: options && typeof options === "object" ? options.height : undefined,
    }));
  ipcMain.handle("hotkeys-publish", (e, combos: unknown) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    if (!win) return;
    const list = Array.isArray(combos) ? combos.filter((c): c is string => typeof c === "string") : [];
    guestHotkeys.set(win.id, new Set(list));
  });
  ipcMain.on("renderer-heartbeat", (e) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    const state = win ? crashStates.get(win.id) : undefined;
    if (state) state.lastHeartbeat = Date.now();
  });
  // Auto-updater manual "check now" trigger (src/main/auto-updater.ts). Not
  // vault-scoped — updates apply to the whole app, not a session.
  ipcMain.handle("updater-check", () => checkForUpdatesManually());
}

/**
 * Route hotkeys pressed inside a `<webview>` guest back to the host renderer.
 *
 * Geode's hotkey system is one capture-phase keydown listener on the host
 * document (src/renderer/commands.ts). A guest runs in its own process, so its
 * keystrokes never reach that listener, nothing calls preventDefault(), and
 * the key bubbles back unhandled, at which point macOS hands it to the
 * application menu. That is how Cmd+W closed the whole window from a web tab while
 * every other Geode hotkey did nothing at all.
 *
 * `before-input-event` fires in the browser process *before* the guest sees
 * the key, and Electron only consults the main menu for events that bubble
 * back unhandled from a renderer (see PlatformHandleKeyboardEvent in
 * electron_api_web_contents_mac.mm). preventDefault() here therefore
 * suppresses both the guest page event and the menu accelerator.
 *
 * Only combos the renderer has actually bound are intercepted, so ordinary
 * page and OS shortcuts (Cmd+A, Cmd+C, and all plain typing) pass through.
 */
function bridgeGuestHotkeys(win: BrowserWindow, guest: Electron.WebContents): void {
  guest.on("before-input-event", (event, input) => {
    const combo = resolveGuestHotkey(input, guestHotkeys.get(win.id) ?? EMPTY_HOTKEYS, nodeHotkeyPlatform(process.platform));
    if (!combo) return;
    event.preventDefault();
    // The guest's id travels with the combo so the renderer can act on the
    // pane the key was actually pressed in, not on whatever the host still
    // considers active. See preload's onGuestHotkey.
    if (!win.isDestroyed()) win.webContents.send("guest-hotkey", combo, guest.id);
  });
}

const EMPTY_HOTKEYS: ReadonlySet<string> = new Set();

/**
 * The Web Viewer's own `<webview>` partition (src/renderer/views/web-view.ts).
 * Exclusively the real Web Viewer tab — canvas link-preview guests
 * (src/renderer/views/canvas-view.ts) intentionally use a different
 * partition so they never receive the bridge preload below. Kept as one
 * constant so the `will-attach-webview` gate and the `did-attach-webview`
 * guard in `trackWebViewerBridgeGuest` cannot drift apart.
 */
const WEBVIEWER_PARTITION = "persist:webviewer";

/**
 * Exact-instance session check, not a string compare on a partition the guest
 * could influence: Electron hands back the same `Session` object for every
 * guest sharing a persistent partition, and that partition is exclusively the
 * real Web Viewer tab (see WEBVIEWER_PARTITION). Artifact guests and canvas
 * link-preview guests fail this and are left entirely alone.
 */
function isWebViewerGuest(guest: Electron.WebContents): boolean {
  return guest.session === session.fromPartition(WEBVIEWER_PARTITION);
}

/**
 * Registers `artifact-inspector-preload.js` as a session-level frame preload on
 * `persist:webviewer` alongside `webviewer-bridge-preload.js` (ADR 0056). Runs
 * in an isolated preload world with zero `contextBridge` globals and stays
 * inert while `mode === "off"`. Never registered on `persist:canvas-preview` or
 * `persist:agent-browser`.
 */
function registerWebViewerInspectorPreload(): void {
  const inspectorPreloadPath = path.join(__dirname, "artifact-inspector-preload.js");
  if (!fs.existsSync(inspectorPreloadPath)) {
    console.warn(`[web-viewer] inspector preload file is missing (${inspectorPreloadPath}); element picker is unavailable`);
    return;
  }
  try {
    session.fromPartition(WEBVIEWER_PARTITION).registerPreloadScript({
      type: "frame",
      filePath: inspectorPreloadPath,
    });
  } catch (error) {
    console.warn("[web-viewer] inspector preload registration failed; element picker is unavailable", error);
  }
}

/**
 * The Claude Threads plugin's "Agent Browser" partition (a separate repo,
 * `rbcodelabs/agent-threads`, out of scope here). Independent literal, same
 * pattern as WEBVIEWER_PARTITION above relative to web-view.ts: Geode cannot
 * import the plugin's own `AGENT_BROWSER_PARTITION` constant across repos, so
 * this string is kept in sync with it by convention/comment, not by import.
 * See docs/adr/0022-agent-browser-popup-bridge.md.
 */
const AGENT_BROWSER_PARTITION = "persist:agent-browser";

/**
 * Exact-instance session check, mirroring `isWebViewerGuest` above. Agent
 * Browser guests are hosted off-screen, outside Geode's tab system entirely
 * (see `agentBrowserHost.ts` in the plugin), but they still attach as
 * ordinary `<webview>` guests to this same `BrowserWindow`, so the same
 * partition-identity check applies.
 */
function isAgentBrowserGuest(guest: Electron.WebContents): boolean {
  return guest.session === session.fromPartition(AGENT_BROWSER_PARTITION);
}

/**
 * Every live Web Viewer guest, by WebContents id. The popup relay resolves its
 * delivery target through this map rather than `webContents.fromId`, so a
 * handle id that somehow named a WebContents outside the Web Viewer — an
 * artifact guest, a canvas preview, the host window itself — could not be
 * reached from inside a page even if the ownership check above it were wrong.
 */
const webViewerGuests = new Map<number, Electron.WebContents>();

/**
 * The Agent Browser equivalent of `webViewerGuests`, kept as a fully separate
 * map rather than a second partition folded into the same one. See
 * `agentBrowserPopups` below for why the separation must be structural, not
 * just conventional.
 */
const agentBrowserGuests = new Map<number, Electron.WebContents>();

/**
 * Pairing state for the popup/opener shim. One registry for the whole app:
 * WebContents ids are process-global, and the registry scopes pairing to a
 * single BrowserWindow itself rather than relying on per-window instances.
 */
const webViewerPopups = new WebViewerPopupRegistry({ newHandleId: randomUUID });

/**
 * A second, fully independent `WebViewerPopupRegistry` instance for Agent
 * Browser guests — deliberately not a shared registry with `webViewerPopups`.
 * Both guest kinds attach `<webview>`s inside the *same* `BrowserWindow` (one
 * off-screen container in the same renderer document as the Web Viewer's own
 * tabs), so `windowId` alone gives zero separation between them. A shared
 * registry would let a Web Viewer popup request and an Agent Browser guest's
 * navigation to the same URL in the same window pair with each other across
 * the two security domains — handing an attacker-navigable, agent-driven page
 * a live `window.opener` onto the user's Web Viewer tab, or vice versa. Two
 * independent instances make that structurally impossible rather than
 * heuristically unlikely. See docs/adr/0022-agent-browser-popup-bridge.md §3.
 */
const agentBrowserPopups = new WebViewerPopupRegistry({ newHandleId: randomUUID });

/**
 * Relay a popup/opener `postMessage` after checking it authoritatively here.
 *
 * Neither origin comes from the sender: the sender's is read off
 * `event.senderFrame`, and the receiver's off the receiving guest's current
 * main frame — so a page cannot lie about who it is, and cannot learn where
 * the other side has navigated by probing targetOrigin (a mismatch is dropped
 * silently, exactly as a browser drops it).
 *
 * `guests` is passed in rather than hardcoded so the same logic serves both
 * `webViewerGuests` and `agentBrowserGuests` — the send-target lookup must
 * stay scoped to the caller's own guest map, never able to resolve into the
 * other partition's guests.
 */
function deliverPopupMessage(input: {
  guests: Map<number, Electron.WebContents>;
  senderFrameUrl: string | undefined;
  receiverGuestId: number;
  handleId: string;
  from: "opener" | "popup";
  message: unknown;
  targetOrigin: unknown;
}): void {
  if (typeof input.targetOrigin !== "string") return;
  const receiver = input.guests.get(input.receiverGuestId);
  if (!receiver || receiver.isDestroyed()) return;
  const senderOrigin = originOf(input.senderFrameUrl ?? "");
  const receiverOrigin = originOf(receiver.mainFrame?.url ?? "");
  if (!senderOrigin || !receiverOrigin) return;
  if (!shouldDeliverPostMessage(input.targetOrigin, senderOrigin, receiverOrigin)) return;
  receiver.send(POPUP_RELAY_CHANNEL, {
    kind: "message",
    from: input.from,
    handleId: input.handleId,
    data: input.message,
    origin: senderOrigin,
  } satisfies PopupRelayMessage);
}

function notifyPopupGuest(
  guests: Map<number, Electron.WebContents>,
  guestId: number,
  message: PopupRelayMessage,
): void {
  const target = guests.get(guestId);
  if (!target || target.isDestroyed()) return;
  target.send(POPUP_RELAY_CHANNEL, message);
}

/**
 * Everything `trackWebViewerPopupGuest`/`trackAgentBrowserPopupGuest` need to
 * stay scoped to their own guest kind: which guest map and registry to use,
 * and which IPC channel names to send the close/focus control messages on.
 * The channel names differ per guest kind on purpose — `guest-window-close`/
 * `guest-window-focus` are consumed by `app.ts`'s Web-Viewer-tab-owning logic,
 * which has no notion of an Agent Browser guest and must not receive them.
 */
interface PopupGuestWiring {
  guests: Map<number, Electron.WebContents>;
  popups: WebViewerPopupRegistry;
  closeChannel: string;
  focusChannel: string;
}

/**
 * Wire one guest into a popup/opener shim registry (see
 * src/main/webviewer-popups.ts for why the shim exists and what it does not
 * try to be). Shared by `trackWebViewerPopupGuest` and
 * `trackAgentBrowserPopupGuest` — the two callers differ only in which guest
 * map/registry/channel names they pass, per `PopupGuestWiring` above; the
 * wiring logic itself is identical and kept in one place so a fix here cannot
 * land for one guest kind and drift from the other.
 *
 * As with `trackWebViewerBridgeGuest` below, every handler is registered on
 * `guest.ipc` rather than globally, because only the WebContents-scoped
 * IpcMain reliably exposes the per-message sender frame. Two of the channels
 * are deliberately synchronous: `window.open()` must return a handle on the
 * same turn it is called, and `window.opener` must exist before the page's
 * first inline script runs. Both of those depend on the opening guest staying
 * alive while the popup's tab is created — which is only true because
 * `TabGroup.revealActiveLeaf` keeps background tabs mounted (Web Viewer) or,
 * for Agent Browser guests, because `agentBrowserHost.ts` never detaches them
 * in the first place (see docs/adr/0022-agent-browser-popup-bridge.md §5).
 */
function trackPopupGuest(win: BrowserWindow, guest: Electron.WebContents, wiring: PopupGuestWiring): void {
  const { guests, popups, closeChannel, focusChannel } = wiring;
  const guestId = guest.id;
  guests.set(guestId, guest);
  popups.noteGuestAttached(guestId);

  guest.ipc.on(POPUP_CLAIM_HANDLE_CHANNEL, (event) => {
    event.returnValue = popups.claimHandle(event.sender.id);
  });
  // Pairing is decided here, not when the page asks for it. A popup's first
  // navigation starts at the URL that was *requested*; by the time a document
  // commits, a 302 may have moved it somewhere the opener never named — which
  // is exactly what `window.open('/auth/start')` does when `/auth/start`
  // redirects to an identity provider. Listening for the navigation start
  // catches the requested URL before any redirect can rewrite it.
  //
  // Registered from `did-attach-webview`, which runs while the guest is still
  // on its `about:blank` bootstrap, so the real navigation cannot be missed.
  guest.on("did-start-navigation", (details) => {
    // Subframes get no preload and so no shim; a same-document navigation is
    // not a load at all and must not spend the guest's one pairing chance.
    if (!details.isMainFrame || details.isSameDocument) return;
    popups.noteGuestNavigationStart(guestId, win.id, details.url);
  });
  guest.ipc.on(POPUP_CLAIM_OPENER_CHANNEL, (event) => {
    // No arguments, by design, and now not even a URL lookup: the page asks
    // only "am I paired?", and the answer is keyed by the guest id main read
    // off `event.sender`.
    event.returnValue = popups.claimOpener(event.sender.id);
  });
  guest.ipc.on(POPUP_POST_TO_OPENER_CHANNEL, (event, payload: { message?: unknown; targetOrigin?: unknown }) => {
    const pair = popups.pairForPopup(event.sender.id);
    if (!pair) return;
    deliverPopupMessage({
      guests,
      senderFrameUrl: event.senderFrame?.url,
      receiverGuestId: pair.openerGuestId,
      handleId: pair.handleId,
      from: "popup",
      message: payload?.message,
      targetOrigin: payload?.targetOrigin,
    });
  });
  guest.ipc.on(POPUP_POST_TO_POPUP_CHANNEL, (event, payload: { handleId?: unknown; message?: unknown; targetOrigin?: unknown }) => {
    // The handle id travels through the page, so ownership is re-checked
    // against the sending guest before it can address anything.
    const pair = popups.pairForOpenerHandle(event.sender.id, payload?.handleId);
    if (!pair) return;
    deliverPopupMessage({
      guests,
      senderFrameUrl: event.senderFrame?.url,
      receiverGuestId: pair.popupGuestId,
      handleId: pair.handleId,
      from: "opener",
      message: payload?.message,
      targetOrigin: payload?.targetOrigin,
    });
  });
  guest.ipc.on(POPUP_CONTROL_CHANNEL, (event, request: PopupControlRequest) => {
    const action = request?.action;
    if (action !== "close" && action !== "focus") return;
    // Pairing never crosses BrowserWindows, so the target guest is always in
    // `win` and this window's renderer is always the one that owns its tab.
    const send = (channel: string, targetGuestId: number) => {
      if (!win.isDestroyed()) win.webContents.send(channel, targetGuestId);
    };
    if (request.target === "popup") {
      const pair = popups.pairForOpenerHandle(event.sender.id, request.handleId);
      if (!pair) return;
      send(action === "close" ? closeChannel : focusChannel, pair.popupGuestId);
      return;
    }
    if (request.target === "opener") {
      const pair = popups.pairForPopup(event.sender.id);
      // A popup may raise its opener but never close it — Chromium refuses
      // close() on a window the script did not open, and the opener tab was
      // opened by the user. The shim already declines to send this, so
      // reaching it means the page called the internal bridge directly.
      if (!pair || action !== "focus") return;
      send(focusChannel, pair.openerGuestId);
    }
  });
  guest.once("destroyed", () => {
    guests.delete(guestId);
    const outcome = popups.noteGuestDestroyed(guestId);
    for (const target of outcome.popupClosed) {
      notifyPopupGuest(guests, target.guestId, { kind: "popup-closed", handleId: target.handleId });
    }
    for (const target of outcome.openerGone) {
      notifyPopupGuest(guests, target.guestId, { kind: "opener-gone", handleId: target.handleId });
    }
  });
}

/** `trackPopupGuest` wired to the Web Viewer's registry, guest map, and IPC channel names. */
function trackWebViewerPopupGuest(win: BrowserWindow, guest: Electron.WebContents): void {
  if (!isWebViewerGuest(guest)) return;
  trackPopupGuest(win, guest, {
    guests: webViewerGuests,
    popups: webViewerPopups,
    closeChannel: "guest-window-close",
    focusChannel: "guest-window-focus",
  });
}

/**
 * `trackPopupGuest` wired to the Agent Browser's own registry, guest map, and
 * IPC channel names — see `agentBrowserPopups` above for why this must be a
 * fully independent registry rather than sharing `webViewerPopups`.
 */
function trackAgentBrowserPopupGuest(win: BrowserWindow, guest: Electron.WebContents): void {
  if (!isAgentBrowserGuest(guest)) return;
  trackPopupGuest(win, guest, {
    guests: agentBrowserGuests,
    popups: agentBrowserPopups,
    closeChannel: "agent-browser-window-close",
    focusChannel: "agent-browser-window-focus",
  });
}

/**
 * Bridge `window.__geode.postEvent(type, payload)` calls made inside a Web
 * Viewer `<webview>` guest (see webviewer-bridge-preload.ts) onto the host
 * renderer, after authoritatively checking the sender frame's origin here in
 * main.
 *
 * `guest.ipc` (a WebContents-scoped IpcMain) is used instead of a global
 * `ipcMain.on` listener or the DOM `ipc-message`/`sendToHost` events:
 * neither of those reliably exposes the per-message sender frame needed to
 * check origin authoritatively — a compromised or navigated guest could
 * otherwise spoof which page a message came from.
 *
 * `did-attach-webview` fires for every `<webview>` guest (artifact guests,
 * canvas link-preview guests, real Web Viewer tabs) — `will-attach-webview`
 * does not hand back a guest identifier to gate on ahead of time, since the
 * guest doesn't exist yet at that point. Comparing `guest.session` identity
 * against `session.fromPartition(WEBVIEWER_PARTITION)` is an exact
 * equivalent: Electron returns the same `Session` instance for every guest
 * sharing a persistent partition string, and that partition is exclusively
 * the real Web Viewer (see WEBVIEWER_PARTITION above). Guests attached under
 * any other partition are left alone entirely — no listener is registered.
 */
function trackWebViewerBridgeGuest(win: BrowserWindow, guest: Electron.WebContents): void {
  if (!isWebViewerGuest(guest)) return;
  guest.ipc.on(WEBVIEWER_BRIDGE_CHANNEL, (event, message: WebViewerBridgeMessage) => {
    const frameUrl = event.senderFrame?.url;
    if (!frameUrl) return;
    const normalized = normalizeWebViewerEvent(frameUrl, message);
    if (!normalized) return;
    if (!win.isDestroyed()) win.webContents.send("web-viewer-bridge-event", normalized);
  });
}

function createWindow(suppressPlugins = false, launchTarget?: string) {
  const indexPath = path.join(__dirname, "..", "src", "renderer", "index.html");
  const indexUrl = pathToFileURL(indexPath).href;
  const win = new BrowserWindow({
    // On Linux/X11 an unmapped window gets no compositor frames, so
    // requestAnimationFrame never fires and screenshots, scroll-into-view
    // stability checks and rAF-driven views (Canvas, graph) hang. Headless
    // Linux runs (Xvfb) therefore map the window, without taking focus.
    show: !isHeadless || headlessNeedsMappedWindow,
    width: 1280,
    height: 840,
    minWidth: 640,
    minHeight: 440,
    title: "Geode",
    icon: path.join(__dirname, "..", "resources", "icon.png"),
    titleBarStyle: process.platform === "darwin" ? "hiddenInset" : "default",
    // `titleBarStyle` is macOS-only; on non-darwin, `frame: false` is what
    // actually removes the native titlebar/controls so the renderer's drawn
    // chrome (see window-chrome.ts / app.ts) is what the user sees instead.
    frame: macChromeMode !== "drawn",
    backgroundColor: "#1e1e1e",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      backgroundThrottling: false,
      // Obsidian's own desktop model: the renderer runs with full Node
      // integration so plugins can `require('fs')`/`require('child_process')`
      // /`require('electron')` directly. Claude Threads (and plugins like
      // it) spawn subprocesses and touch the filesystem, which cannot be
      // faithfully bridged over a contextBridge (streams/EventEmitters/
      // ChildProcess don't survive the proxy). This is a deliberate trust
      // decision: Geode, like Obsidian, treats locally-installed plugins as
      // trusted code. See src/renderer/plugin-manager.ts for how the plugin
      // require() shim delegates unknown specifiers to this real Node require.
      contextIsolation: false,
      nodeIntegration: true,
      // Keep spellcheck etc. defaults; sandbox must stay off for nodeIntegration.
      sandbox: false,
      // Enables the <webview> tag, used by the Web Viewer's WebView view
      // (src/renderer/views/web-view.ts) to host in-app browser tabs. Its
      // partition="persist:webviewer" gives it an isolated, persistent
      // session separate from the app's own cookie jar.
      webviewTag: true,
    },
  });
  const ownerWebContentsId = win.webContents.id;
  const windowChromeState = () => ({
    platform: process.platform,
    isFullScreen: win.isFullScreen(),
    macChrome: macChromeMode,
  });
  const sendWindowChromeState = () => {
    if (!win.isDestroyed()) win.webContents.send("window-chrome-state", windowChromeState());
  };
  win.on("enter-full-screen", sendWindowChromeState);
  win.on("leave-full-screen", sendWindowChromeState);
  if (launchTarget) launchTargets.set(win.id, path.resolve(launchTarget));
  const state: CrashState = {
    suppressPlugins,
    activePlugins: [],
    lastHeartbeat: Date.now(),
    recovering: suppressPlugins,
    breadcrumbs: new BoundedBuffer(100),
    consoleEntries: new BoundedBuffer(100),
    knownDumps: [],
    lastProcessMetrics: [],
  };
  crashStates.set(win.id, state);
  void listCrashDumps(app.getPath("crashDumps")).then((dumps) => { state.knownDumps = dumps; }).catch(() => {});
  recordDiagnostic(state, { at: Date.now(), category: "lifecycle", message: "window-created", metadata: { suppressPlugins } });
  // Xvfb has no window manager, so nothing ever gives a mapped window input focus.
  // Hover cards, focus-dependent menus and modals behave as in an inactive window.
  if (headlessNeedsMappedWindow) win.once("ready-to-show", () => win.focus());
  win.loadFile(indexPath);

  win.webContents.on("will-attach-webview", (event, webPreferences, params) => {
    if (params.partition?.startsWith("geode-artifact-") &&
        !artifactRuntime.secureWebviewAttachment(win.webContents, webPreferences, params)) {
      event.preventDefault();
    }
    if (params.partition === WEBVIEWER_PARTITION) {
      // Main decides, never trusts the guest — same posture as
      // artifactRuntime.secureWebviewAttachment above. Set unconditionally,
      // overwriting anything already present, so the webviewer-bridge-preload
      // (which exposes window.__geode.postEvent) runs in an isolated,
      // sandboxed guest rather than one that could reach Node or the host's
      // unisolated context. This partition is exclusively the real Web
      // Viewer tab (src/renderer/views/web-view.ts) — canvas link-preview
      // guests use their own "persist:canvas-preview" partition precisely so
      // they never get this bridge; see canvas-view.ts's renderWebNode.
      webPreferences.nodeIntegration = false;
      webPreferences.contextIsolation = true;
      webPreferences.sandbox = true;
      webPreferences.preload = path.join(__dirname, "webviewer-bridge-preload.js");
    } else if (params.partition === AGENT_BROWSER_PARTITION) {
      // The Claude Threads plugin's "Agent Browser" guests (a separate repo —
      // see AGENT_BROWSER_PARTITION above). Same security floor as the Web
      // Viewer branch above, forced the same way and for the same reason:
      // main decides, never trusts the guest. `agentBrowserHost.ts` sets
      // `GUEST_WEBPREFERENCES` on the tag directly and does not set every
      // field this bridge needs — most notably `sandbox`/`contextIsolation`
      // are the plugin's own responsibility to request, but this handler is
      // the actual enforcement point per docs/adr/0022-agent-browser-popup-
      // bridge.md §4 (Gap G3), not merely a backstop for it.
      //
      // Deliberately NOT touched here: `backgroundThrottling`. The plugin
      // sets `backgroundThrottling=no` on its tag for a real, load-bearing
      // reason (an occlusion-throttled off-screen guest looks exactly like a
      // hung page to it), and this branch only forces the same
      // security-relevant subset the Web Viewer branch above forces — no
      // more. Also deliberately out of scope: `allowpopups`, a tag attribute
      // this handler cannot set (`params` is read-only here; only
      // `webPreferences` is mutated) — until the plugin's own `<webview>` tag
      // sets it, `window.open()` inside an Agent Browser guest stays blocked
      // before `setWindowOpenHandler` below ever runs. That is a documented,
      // expected gap on the other repo's side, not a bug here.
      webPreferences.nodeIntegration = false;
      webPreferences.nodeIntegrationInSubFrames = false;
      webPreferences.contextIsolation = true;
      webPreferences.sandbox = true;
      webPreferences.webSecurity = true;
      webPreferences.allowRunningInsecureContent = false;
      webPreferences.preload = path.join(__dirname, "agent-browser-bridge-preload.js");
    }
  });
  win.webContents.on("did-attach-webview", (_event, guest) => {
    artifactRuntime.trackGuest(win.webContents, guest);
    // Every guest, not just artifact guests: the Web Viewer and canvas
    // web-preview cards are <webview>s too and have the same dead-hotkey bug.
    bridgeGuestHotkeys(win, guest);
    trackWebViewerBridgeGuest(win, guest);
    trackWebViewerPopupGuest(win, guest);
    trackAgentBrowserPopupGuest(win, guest);
    // Binds this guest's session so the header-rule pipeline stages (see
    // `boundHeaderRuleSessions` above) stop being no-ops for it. `WeakSet.add`
    // is already idempotent, so re-attachment (guest recycling, a new thread's
    // guest on the same shared partition) is safe to call unconditionally.
    if (isAgentBrowserGuest(guest)) boundHeaderRuleSessions.add(guest.session);
    guest.setWindowOpenHandler(({ url, disposition }) => {
      // Next.js artifact guests may not open popups or Web Viewer tabs at all.
      if (artifactRuntime.isNextjsGuest(guest)) return { action: "deny" };
      let protocol = "";
      try { protocol = new URL(url).protocol; } catch { /* deny malformed targets */ }
      if ((protocol === "http:" || protocol === "https:") && !win.isDestroyed()) {
        // Recorded before the renderer is told to open a tab, and before this
        // handler returns: Chromium's CreateNewWindow is a synchronous call
        // into the browser process, so the guest's shimmed `window.open` runs
        // its claim on the same turn its native call returns and must find
        // this entry already queued.
        //
        // Web Viewer and Agent Browser guests each pair against their own
        // registry and get their own event name — see docs/adr/0022-agent-
        // browser-popup-bridge.md §2–3 for why these must stay independent.
        // An artifact or canvas-preview guest matches neither branch and
        // keeps the plain deny-and-reparent behavior this handler always had:
        // unconditional `guest-window-open`, unchanged.
        if (isWebViewerGuest(guest)) {
          webViewerPopups.requestPopup({ openerGuestId: guest.id, windowId: win.id, url });
          const request: GuestWindowOpenRequest = { url, guestId: guest.id, disposition };
          win.webContents.send("guest-window-open", request);
        } else if (isAgentBrowserGuest(guest)) {
          agentBrowserPopups.requestPopup({ openerGuestId: guest.id, windowId: win.id, url });
          const request: GuestWindowOpenRequest = { url, guestId: guest.id, disposition };
          win.webContents.send("agent-browser-window-open", request);
        } else {
          const request: GuestWindowOpenRequest = { url, guestId: guest.id, disposition };
          win.webContents.send("guest-window-open", request);
        }
      }
      return { action: "deny" };
    });
  });
  const recoverRenderer = async (diagnostic: CrashDiagnostic) => {
    const state = crashStates.get(win.id);
    if (!state) return;
    await crashJournal().append(diagnostic).catch(() => {});
    state.suppressPlugins = true;
    if (state.recovering || win.isDestroyed()) return;
    state.recovering = true;
    setTimeout(() => {
      // A crashed WebContents is not reliably reusable on every Electron/macOS
      // combination. Replace the window and carry recovery state forward.
      // Creating first avoids window-all-closed quitting the app on Windows/Linux.
      createWindow(true, sessions.get(win.id)?.root ?? launchTargets.get(win.id));
      if (!win.isDestroyed()) win.destroy();
    }, 250);
  };

  win.webContents.on("render-process-gone", (_event, details) => {
    const state = crashStates.get(win.id);
    if (!state || details.reason === "clean-exit") return;
    void (async () => {
      // Crashpad may finish the dump immediately after this event. A short wait
      // improves correlation without delaying or blocking renderer recovery.
      await new Promise((resolve) => setTimeout(resolve, 100));
      const dumps = await listCrashDumps(app.getPath("crashDumps")).catch(() => []);
      const newDumps = dumps.filter((dump) => !state.knownDumps.some((known) => known.name === dump.name));
      let processMetrics = state.lastProcessMetrics;
      try { processMetrics = getProcessMetricsSnapshot(); } catch { /* retain the last pre-crash snapshot */ }
      // Recorded before the incident is built so it lands in the breadcrumbs
      // the incident carries: a renderer that dies on launch under fd
      // pressure looks identical to a normal crash without it.
      const fdPressure = probeFdPressure();
      recordDiagnostic(state, {
        at: Date.now(),
        category: "resources",
        level: fdPressure.underPressure ? "warning" : "info",
        message: "fd-pressure-at-renderer-crash",
        metadata: {
          openFileDescriptors: fdPressure.openFileDescriptors,
          limit: fdPressure.limit,
          underPressure: fdPressure.underPressure,
          exhausted: fdPressure.exhausted,
        },
      });
      await recoverRenderer(buildRendererIncident({
        incidentId: randomUUID(),
        at: Date.now(),
        reason: details.reason,
        exitCode: details.exitCode,
        activePlugins: [...state.activePlugins],
        suppressPlugins: state.suppressPlugins,
        recovering: state.recovering,
        breadcrumbs: state.breadcrumbs.values(),
        consoleEntries: state.consoleEntries.values(),
        processMetrics,
        appVersion: app.getVersion(),
        electronVersion: process.versions.electron,
        platform: process.platform,
        arch: process.arch,
        uptimeSeconds: Math.round(process.uptime()),
        windowUrl: sanitizeDiagnosticValue(win.webContents.getURL()),
        dumpFiles: newDumps,
      }));
      void pruneCrashDumps(app.getPath("crashDumps"), 10).catch(() => {});
    })();
  });

  win.webContents.on("console-message", (details) => {
    recordDiagnostic(state, {
      at: Date.now(),
      category: "renderer-console",
      level: details.level,
      message: details.message,
      metadata: { lineNumber: details.lineNumber, sourceId: details.sourceId },
    }, true);
  });
  win.webContents.on("did-finish-load", () => {
    recordDiagnostic(state, { at: Date.now(), category: "lifecycle", message: "did-finish-load" });
    deepLinks.attach((link) => {
      if (!win.isDestroyed()) win.webContents.send("geode-deep-link", link);
    });
  });

  // Do not arm until the renderer has loaded once; this avoids treating normal
  // startup/build latency as a hang. One automatic recovery only prevents loops.
  const watchdogTimeoutMs = Number(process.env.GEODE_TEST_WATCHDOG_TIMEOUT_MS ?? 20_000);
  const watchdogIntervalMs = Number(process.env.GEODE_TEST_WATCHDOG_INTERVAL_MS ?? 5_000);
  const watchdog = setInterval(() => {
    const state = crashStates.get(win.id);
    if (state) {
      try { state.lastProcessMetrics = getProcessMetricsSnapshot(); } catch { /* diagnostics are best effort */ }
    }
    if (!state || state.recovering || !isRendererHeartbeatStale(state.lastHeartbeat, Date.now(), watchdogTimeoutMs)) return;
    void recoverRenderer({ type: "renderer-hang", at: Date.now(), activePlugins: [...state.activePlugins] });
  }, watchdogIntervalMs);

  // External-link navigation hard guard (defense in depth behind the
  // renderer-side interceptor in src/renderer/app.ts). The main window must
  // only ever display the app's own index.html; any attempt to navigate it
  // away — e.g. a plugin-rendered <a href="https://…"> that slips past the
  // renderer interceptor — is cancelled, and web URLs are handed to the OS
  // browser instead. This is attached to the MAIN window's webContents only:
  // the in-app Web Viewer runs in a separate <webview> with its own
  // webContents (partition="persist:webviewer", see
  // src/renderer/views/web-view.ts), so in-app browsing follows links
  // normally and is unaffected by this guard.
  win.webContents.on("will-navigate", (e, url) => {
    recordDiagnostic(state, { at: Date.now(), category: "navigation", message: "will-navigate", metadata: { url } });
    if (isAllowedAppNavigation(url, indexUrl)) return;
    e.preventDefault();
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });

  win.webContents.on("did-start-navigation", (_event, _url, inPlace, mainFrame) => {
    if (mainFrame && !inPlace) metadataReaders.closeOwner(ownerWebContentsId);
  });
  win.webContents.once("destroyed", () => metadataReaders.closeOwner(ownerWebContentsId));
  win.on("closed", () => {
    metadataReaders.closeOwner(ownerWebContentsId);
    clearInterval(watchdog);
    void artifactRuntime.unregisterOwner(ownerWebContentsId);
    const session = sessions.get(win.id);
    session?.watcher?.close();
    invalidateExternalRoots(session);
    if (session?.indexer) void session.indexer.shutdown();
    session?.metadataDb?.close();
    sessions.delete(win.id);
    launchTargets.delete(win.id);
    crashStates.delete(win.id);
    guestHotkeys.delete(win.id);
  });
  return win;
}

/** "Save vault as pack…": exports the window's open vault to a `.vault` file. */
async function exportCurrentVaultAsPack(win: BrowserWindow | null | undefined): Promise<{ path: string; fileCount: number; pluginCount: number } | null> {
  const root = win ? sessions.get(win.id)?.root : undefined;
  if (!win || !root) {
    await dialog.showMessageBox({ type: "info", message: "Open a vault first", detail: "Save vault as pack exports the vault that is open in this window." });
    return null;
  }
  let target: string | undefined;
  if (isHeadless && process.env.GEODE_TEST_VAULT_PACK_SAVE) {
    target = process.env.GEODE_TEST_VAULT_PACK_SAVE;
  } else {
    const result = await dialog.showSaveDialog(win, {
      title: "Save vault as pack",
      defaultPath: `${path.basename(root)}${VAULT_PACK_EXTENSION}`,
      filters: [{ name: "Geode vault pack", extensions: ["vault"] }],
    });
    if (result.canceled || !result.filePath) return null;
    target = result.filePath;
  }
  if (!target.toLowerCase().endsWith(VAULT_PACK_EXTENSION)) target += VAULT_PACK_EXTENSION;
  try {
    const summary = await exportVaultPack(root, target, { name: path.basename(root) }, { policy: loadManagedPolicy(), geodeVersion: app.getVersion() });
    if (!isHeadless) shell.showItemInFolder(target);
    return { path: target, fileCount: summary.fileCount, pluginCount: summary.plugins.length };
  } catch (error) {
    await dialog.showMessageBox(win, { type: "error", message: "Could not save the vault pack", detail: error instanceof Error ? error.message : String(error) });
    return null;
  }
}

function installApplicationMenu(): void {
  const template = buildApplicationMenuTemplate(process.platform, async () => {
      try {
        const result = await dialog.showOpenDialog({
          title: "Choose a folder for Geode diagnostics",
          properties: ["openDirectory", "createDirectory"],
        });
        if (result.canceled || !result.filePaths[0]) return;
        const exported = await exportDiagnostics({
          destinationRoot: result.filePaths[0],
          userDataDir: app.getPath("userData"),
          crashDumpsDir: app.getPath("crashDumps"),
          manifest: {
            generatedAt: new Date().toISOString(),
            appVersion: app.getVersion(),
            electronVersion: process.versions.electron,
            platform: process.platform,
            arch: process.arch,
            privacy: "Geode copies only allowlisted diagnostic artifacts and does not intentionally read vault files, config, environment variables, prompts, IPC payloads, or plugin source. Console output and minidumps may contain sensitive fragments; inspect before sharing.",
          },
        });
        shell.showItemInFolder(exported.directory);
      } catch (error) {
        recordDiagnostic(undefined, { at: Date.now(), category: "diagnostics", level: "error", message: `export-failed: ${error}` });
      }
  },
  (window) => {
    // Resolved at click time, never captured: the menu is application-global,
    // several windows can be open, and crash recovery replaces a window
    // outright, so a captured reference could target a dead one. Electron
    // types the argument as BaseWindow; only a BrowserWindow has webContents.
    const target = window instanceof BrowserWindow ? window : BrowserWindow.getFocusedWindow();
    target?.webContents.reload();
  },
  async () => { await checkForUpdatesManually(); },
  (window) => { void exportCurrentVaultAsPack(window instanceof BrowserWindow ? window : BrowserWindow.getFocusedWindow()); });
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

app.whenReady().then(() => {
  if (!isHeadless) {
    app.setAsDefaultProtocolClient("geode");
    // Hosted Obsidian plugins hand the OS `obsidian://` links for their own
    // `registerObsidianProtocolHandler` actions, so Geode has to be a
    // registered handler for that scheme too or the link never reaches this
    // process. Claiming it is gated (see `shouldClaimObsidianProtocol`) so a
    // real Obsidian install on the same machine is never silently hijacked.
    const claimObsidian = process.env.GEODE_CLAIM_OBSIDIAN_PROTOCOL === "1";
    if (shouldClaimObsidianProtocol(app.getApplicationNameForProtocol("obsidian://"), claimObsidian)) {
      app.setAsDefaultProtocolClient("obsidian");
    }
  }
  if (isHeadless && process.platform === "linux" && safeStorage.getSelectedStorageBackend() === "basic_text") {
    // Automated runs on a Linux box have no desktop keyring (no libsecret/kwallet),
    // so safeStorage reports encryption as unavailable and every secret-backed
    // flow fails for reasons unrelated to what is under test. Opt in to
    // Chromium's plain-text backend for those runs only; a real session, headless
    // or not on a machine with a keyring, still uses the real backend.
    safeStorage.setUsePlainTextEncryption(true);
  }
  if (isHeadless && process.platform === "darwin") {
    // `dock.hide()` removes the Dock tile but leaves the app a "regular"
    // NSApplication — still in the menu bar, still able to become the active
    // app and pull focus off whatever the user is doing. 'accessory' hides it
    // from both the Dock and the menu bar while keeping it programmatically
    // activatable, which is exactly what a test launch wants. ('prohibited'
    // is the stronger option but forbids creating windows at all, so it would
    // break the suite.)
    app.setActivationPolicy("accessory");
    app.dock?.hide();
  } else if (process.platform === "darwin" && app.dock) {
    // macOS ignores the per-window `icon` option, so set the dock icon
    // explicitly. This makes the Geode icon show during unpackaged dev runs;
    // packaged builds use resources/icon.icns via electron-builder.
    const dockIcon = nativeImage.createFromPath(path.join(__dirname, "..", "resources", "icon.png"));
    if (!dockIcon.isEmpty()) app.dock.setIcon(dockIcon);
  }
  registerIpc();
  registerWebViewerInspectorPreload();
  // A crash mid-apply can leave a `.geode-pack-*` staging folder in the folder new vaults go to.
  void sweepStaleStaging(process.env.GEODE_DOCUMENTS_DIR || app.getPath("documents"));
  powerMonitor.on("suspend", () => {
    handleWatchdogPowerEvent(crashStates, "suspend", Date.now(), recordDiagnostic);
  });
  powerMonitor.on("resume", () => {
    handleWatchdogPowerEvent(crashStates, "resume", Date.now(), recordDiagnostic);
  });
  installApplicationMenu();
  if (startupPackLaunch?.yes) {
    void launchPackUnattended(startupPackLaunch.packPath).then((created) => createWindow(false, created ?? undefined));
  } else {
    createWindow();
  }
  initAutoUpdater();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
