import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { _electron as electron, expect, type ElectronApplication, type Page, type TestInfo } from "@playwright/test";

export const repoRoot = path.resolve(__dirname, "..", "..");

/** The installed/packaged Geode binary under test (set by the Windows workflow). */
export const packagedExe = process.env.GEODE_PACKAGED_EXE;

/**
 * Local development escape hatch: with GEODE_PACKAGED_DEV=1 the specs launch the
 * unpackaged dev build (`electron <repo>`) so they can be iterated on without a
 * Windows installer. CI never sets it; the real signal is the packaged run.
 */
export const devMode = process.env.GEODE_PACKAGED_DEV === "1";
export const canRun = Boolean(packagedExe) || devMode;
export const skipReason = "GEODE_PACKAGED_EXE not set (or GEODE_PACKAGED_DEV=1 for a dev-build run)";

export const isMac = process.platform === "darwin";
/** The platform's primary modifier: Ctrl on Windows/Linux, Cmd on macOS. */
export const mod = isMac ? "Meta" : "Control";

const screenshotDir = path.resolve(process.env.GEODE_SCREENSHOT_DIR ?? path.join(repoRoot, "packaged-screenshots"));

export interface Sandbox {
  userDataDir: string;
  vaultDir: string;
  root: string;
  cleanup(): void;
}

export interface Launched {
  app: ElectronApplication;
  window: Page;
  consoleErrors: string[];
  /** Everything the main process wrote to stdout/stderr or console. */
  mainLog: string[];
}

const allSandboxes: Sandbox[] = [];
const allLaunches: Array<{ sandbox: Sandbox; launched: Launched }> = [];

/** A throwaway user-data-dir plus vault. The vault path deliberately contains a space. */
export function makeSandbox(label: string, seed?: (vaultDir: string) => void, options: { longPath?: boolean } = {}): Sandbox {
  // On Windows os.tmpdir() is the 8.3 short form (C:\Users\RUNNER~1\...). `longPath` uses the canonical
  // long form instead, so a flow can be run both ways to see whether the short name matters.
  const tmp = options.longPath ? fs.realpathSync.native(os.tmpdir()) : os.tmpdir();
  const root = fs.mkdtempSync(path.join(tmp, `geode-pkg-${label}-`));
  const userDataDir = path.join(root, "user data");
  const vaultDir = path.join(root, "My Vault");
  fs.mkdirSync(userDataDir, { recursive: true });
  fs.mkdirSync(vaultDir, { recursive: true });
  seed?.(vaultDir);
  fs.writeFileSync(path.join(userDataDir, "geode.json"), JSON.stringify({ recentVaults: [vaultDir], lastVault: vaultDir }));
  const sandbox: Sandbox = {
    userDataDir,
    vaultDir,
    root,
    // Best effort and never throws: on Windows a just-killed app can still hold handles for a moment,
    // and a cleanup failure must not mask the test's own result (it did in the first Windows run).
    cleanup: () => {
      try {
        fs.rmSync(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 500 });
      } catch (error) {
        console.warn(`sandbox cleanup failed (ignored): ${String(error)}`);
      }
    },
  };
  allSandboxes.push(sandbox);
  return sandbox;
}

export async function launchGeode(
  sandbox: Sandbox,
  options: { env?: Record<string, string>; extraArgs?: string[] } = {}
): Promise<Launched> {
  const env = { ...process.env, GEODE_HEADLESS: "1", ...options.env } as Record<string, string>;
  // Test-side switches against hidden-window throttling: GEODE_HEADLESS creates the window with show:false, and
  // Chromium then throttles requestAnimationFrame (~1/s measured on Windows CI), so rAF-driven views such as
  // the graph layout never settle. These keep timers/frames running without showing or focusing a window.
  const antiThrottle = [
    "--disable-renderer-backgrounding",
    "--disable-background-timer-throttling",
    "--disable-backgrounding-occluded-windows",
    "--disable-features=CalculateNativeWinOcclusion",
  ];
  const common = [`--user-data-dir=${sandbox.userDataDir}`, ...antiThrottle, ...(options.extraArgs ?? [])];
  const app = packagedExe
    ? await electron.launch({ executablePath: packagedExe, args: common, env, timeout: 60_000 })
    : await electron.launch({ args: [repoRoot, ...common], cwd: repoRoot, env, timeout: 60_000 });
  const mainLog: string[] = [];
  app.on("console", (msg) => mainLog.push(`[main console.${msg.type()}] ${msg.text()}`));
  app.process().stderr?.on("data", (chunk: Buffer) => mainLog.push(`[main stderr] ${chunk.toString().trimEnd()}`));
  app.process().stdout?.on("data", (chunk: Buffer) => mainLog.push(`[main stdout] ${chunk.toString().trimEnd()}`));
  // Record crashes of the GPU/utility/renderer processes in the main process; read back by mainProcessDiagnostics().
  await app
    .evaluate(({ app: a }) => {
      const g = globalThis as unknown as { __goneEvents?: unknown[] };
      g.__goneEvents = [];
      a.on("child-process-gone", (_e, d) => g.__goneEvents!.push({ kind: "child-process-gone", ...d }));
      a.on("render-process-gone", (_e, _wc, d) => g.__goneEvents!.push({ kind: "render-process-gone", ...d }));
    })
    .catch((error) => mainLog.push(`[helpers] could not install process-gone recorder: ${String(error)}`));
  const window = await app.firstWindow();
  const consoleErrors: string[] = [];
  window.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });
  window.on("pageerror", (err) => consoleErrors.push(String(err)));
  const launched: Launched = { app, window, consoleErrors, mainLog };
  allLaunches.push({ sandbox, launched });
  await expect(window.locator(".workspace")).toBeVisible({ timeout: 45_000 });
  await window.waitForFunction(() => Boolean((window as unknown as { app?: { commands?: unknown } }).app?.commands));
  return launched;
}

/**
 * Main-process view of GPU and window health: GPU feature status and basic GPU info, any child/render process
 * that went away (type, reason, exit code, name), and each window's visible/minimized/focused flags.
 */
export async function mainProcessDiagnostics(launched: Launched): Promise<string> {
  try {
    const info = await withTimeout(
      launched.app.evaluate(async ({ app: a, BrowserWindow }) => {
        const out: Record<string, unknown> = {};
        try { out.gpuFeatureStatus = a.getGPUFeatureStatus(); } catch (e) { out.gpuFeatureStatus = `error: ${String(e)}`; }
        try { out.gpuInfoBasic = await a.getGPUInfo("basic"); } catch (e) { out.gpuInfoBasic = `error: ${String(e)}`; }
        out.processGone = (globalThis as unknown as { __goneEvents?: unknown[] }).__goneEvents ?? [];
        out.windows = BrowserWindow.getAllWindows().map((w) => ({ visible: w.isVisible(), minimized: w.isMinimized(), focused: w.isFocused(), bounds: w.getBounds() }));
        return out;
      }),
      10_000,
      "main process diagnostics"
    );
    return JSON.stringify(info);
  } catch (error) {
    return `unavailable: ${String(error)}`;
  }
}

/** Start collecting long tasks (main-thread blocking >50ms) in the renderer. Call as early as possible. */
export async function startLongTaskProbe(window: Page): Promise<void> {
  await window.evaluate(() => {
    const g = globalThis as unknown as { __longTasks?: number[] };
    g.__longTasks = [];
    try {
      new PerformanceObserver((list) => { for (const entry of list.getEntries()) g.__longTasks!.push(entry.duration); }).observe({ type: "longtask", buffered: true });
    } catch { /* longtask not supported */ }
  });
}

/** Renderer-side health: long-task count/total/max since startLongTaskProbe, visibility, focus. */
export async function rendererProbeReport(window: Page): Promise<string> {
  try {
    const r = await withTimeout(
      window.evaluate(() => {
        const tasks = (globalThis as unknown as { __longTasks?: number[] }).__longTasks ?? [];
        return {
          longTasks: { count: tasks.length, totalMs: Math.round(tasks.reduce((a, b) => a + b, 0)), maxMs: Math.round(Math.max(0, ...tasks)) },
          visibilityState: document.visibilityState,
          hasFocus: document.hasFocus(),
        };
      }),
      5000,
      "renderer probe"
    );
    return JSON.stringify(r);
  } catch (error) {
    return `unavailable: ${String(error)}`;
  }
}

/** Full-window screenshot into the artifact folder. Never fails a test and cannot hang one. */
export async function shot(window: Page, name: string): Promise<void> {
  try {
    fs.mkdirSync(screenshotDir, { recursive: true });
    await withTimeout(window.screenshot({ path: path.join(screenshotDir, `${name}.png`), timeout: 8000 }), 10_000, `screenshot ${name}`);
  } catch (error) {
    console.warn(`screenshot ${name} failed: ${String(error)}`);
  }
}

/** Run `fn` against the renderer's `app` object (Obsidian-style API). */
export function appEval<T, A = undefined>(window: Page, fn: (app: any, arg: A) => T | Promise<T>, arg?: A): Promise<T> {
  return window.evaluate(
    ([source, a]) => {
      // eslint-disable-next-line no-new-func
      const f = new Function("app", "arg", `return (${source})(app, arg);`);
      return f((window as unknown as { app: unknown }).app, a);
    },
    [fn.toString(), arg] as [string, A | undefined]
  ) as Promise<T>;
}

export async function closeQuietly(app: ElectronApplication): Promise<void> {
  await withTimeout(app.close(), 15_000, "app.close").catch(() => undefined);
}

/** Errors that mean Windows file locking got in the way. */
export const FILE_LOCK_ERROR = /\b(EBUSY|EPERM|EACCES)\b/;

function withTimeout<T>(work: Promise<T>, ms: number, label: string): Promise<T> {
  return Promise.race([
    work,
    new Promise<T>((_, reject) => setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms)),
  ]);
}

function listTree(dir: string, limit = 250): string[] {
  const out: string[] = [];
  const walk = (current: string) => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch (e) {
      out.push(`${current}: ${String(e)}`);
      return;
    }
    for (const entry of entries) {
      if (out.length >= limit) return;
      const full = path.join(current, entry.name);
      out.push(path.relative(dir, full) + (entry.isDirectory() ? "/" : ""));
      if (entry.isDirectory()) walk(full);
    }
  };
  walk(dir);
  return out;
}

function readHead(file: string, max = 4000): string {
  try {
    return fs.readFileSync(file, "utf8").slice(0, max);
  } catch (e) {
    return `(unreadable: ${String(e)})`;
  }
}

/**
 * Failure diagnostics, so one CI run is enough to explain a red test: renderer console errors, main-process
 * output, vault tree, app.json / workspace.json, visible modal/notice text, and a screenshot whose capture
 * cannot hang the run. Printed to the log and attached to the test.
 */
async function dumpDiagnostics(testInfo: TestInfo): Promise<void> {
  const lines: string[] = [`# diagnostics for: ${testInfo.title}`];
  let n = 0;
  for (const { sandbox, launched } of allLaunches) {
    n += 1;
    lines.push(``, `## launch ${n} (${sandbox.root})`);
    lines.push("renderer console/page errors:", ...(launched.consoleErrors.length ? launched.consoleErrors.map((e) => `  ${e}`) : ["  (none)"]));
    // The watcher's own diagnostics (backend, root, first raw events) are always included, never truncated away.
    const watcherLines = launched.mainLog.filter((l) => l.includes("[vault-watcher]"));
    lines.push("vault-watcher diagnostics:", ...(watcherLines.length ? watcherLines.map((l) => `  ${l}`) : ["  (none seen in main-process output)"]));
    lines.push(`main process health: ${await mainProcessDiagnostics(launched)}`);
    lines.push(`renderer health: ${await rendererProbeReport(launched.window)}`);
    lines.push("main process output (last 60):", ...launched.mainLog.slice(-60).map((l) => `  ${l}`));
    lines.push("vault tree:", ...listTree(sandbox.vaultDir).map((l) => `  ${l}`));
    for (const f of ["app.json", "workspace.json", "community.json"]) {
      lines.push(`.geode/${f}: ${readHead(path.join(sandbox.vaultDir, ".geode", f))}`);
    }
    lines.push(`geode.json: ${readHead(path.join(sandbox.userDataDir, "geode.json"))}`);
    try {
      const page = launched.window;
      const probe = await withTimeout(
        page.evaluate(() => ({
          visibility: document.visibilityState,
          title: document.title,
          modalStatus: document.querySelector(".community-status")?.textContent ?? null,
          notices: [...document.querySelectorAll(".notice")].map((e) => e.textContent),
          tabs: [...document.querySelectorAll(".workspace-split.mod-root .workspace-tab-header-inner-title")].map((e) => e.textContent),
          bodyClass: document.body.className,
        })),
        5000,
        "renderer probe"
      );
      lines.push(`renderer state: ${JSON.stringify(probe)}`);
      fs.mkdirSync(screenshotDir, { recursive: true });
      const file = path.join(screenshotDir, `FAIL-${testInfo.title.replace(/[^a-z0-9]+/gi, "-").slice(0, 40)}-${n}.png`);
      await withTimeout(page.screenshot({ path: file, timeout: 5000 }), 8000, "failure screenshot");
      lines.push(`screenshot: ${file}`);
    } catch (error) {
      lines.push(`renderer probe/screenshot unavailable: ${String(error)}`);
    }
  }
  const text = lines.join("\n");
  console.log(text);
  await testInfo.attach("diagnostics.txt", { body: text, contentType: "text/plain" }).catch(() => undefined);
}

/**
 * Register once per spec file. After every test: dump diagnostics if it failed, then close every app it
 * launched and delete its sandboxes. Cleanup is best effort so it can never replace the real failure.
 */
export function registerFlowHooks(hooks: Pick<typeof import("@playwright/test").test, "afterEach">): void {
  hooks.afterEach(async ({}, testInfo) => {
    try {
      if (testInfo.status !== testInfo.expectedStatus) await dumpDiagnostics(testInfo);
    } catch (error) {
      console.warn(`diagnostics failed: ${String(error)}`);
    }
    for (const { launched } of allLaunches) await closeQuietly(launched.app);
    for (const { launched } of allLaunches) {
      try {
        launched.app.process().kill("SIGKILL");
      } catch {
        /* already gone */
      }
    }
    for (const sandbox of allSandboxes) sandbox.cleanup();
    allLaunches.length = 0;
    allSandboxes.length = 0;
  });
}

/** Expand every ancestor folder of `folderPath` in the file explorer (collapsed folders render no children). */
export async function revealFolder(window: Page, folderPath: string): Promise<void> {
  let current = "";
  for (const part of folderPath.split("/")) {
    current = current ? `${current}/${part}` : part;
    const wrapper = window.locator(`.nav-folder:has(> .nav-folder-title[data-path="${current}"])`);
    await expect(wrapper).toBeVisible();
    if (!/\bis-open\b/.test((await wrapper.getAttribute("class")) ?? "")) {
      await window.locator(`.nav-folder-title[data-path="${current}"]`).click();
      await expect(wrapper).toHaveClass(/\bis-open\b/);
    }
  }
}
