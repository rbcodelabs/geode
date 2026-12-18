import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { _electron as electron, expect, type ElectronApplication, type Page } from "@playwright/test";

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
  cleanup(): void;
}

/** A throwaway user-data-dir plus vault. The vault path deliberately contains a space. */
export function makeSandbox(label: string, seed?: (vaultDir: string) => void): Sandbox {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `geode-pkg-${label}-`));
  const userDataDir = path.join(root, "user data");
  const vaultDir = path.join(root, "My Vault");
  fs.mkdirSync(userDataDir, { recursive: true });
  fs.mkdirSync(vaultDir, { recursive: true });
  seed?.(vaultDir);
  fs.writeFileSync(path.join(userDataDir, "geode.json"), JSON.stringify({ recentVaults: [vaultDir], lastVault: vaultDir }));
  return {
    userDataDir,
    vaultDir,
    cleanup: () => fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }),
  };
}

export interface Launched {
  app: ElectronApplication;
  window: Page;
  consoleErrors: string[];
}

export async function launchGeode(
  sandbox: Sandbox,
  options: { env?: Record<string, string>; extraArgs?: string[] } = {}
): Promise<Launched> {
  const env = { ...process.env, GEODE_HEADLESS: "1", ...options.env } as Record<string, string>;
  const common = [`--user-data-dir=${sandbox.userDataDir}`, ...(options.extraArgs ?? [])];
  const app = packagedExe
    ? await electron.launch({ executablePath: packagedExe, args: common, env, timeout: 60_000 })
    : await electron.launch({ args: [repoRoot, ...common], cwd: repoRoot, env, timeout: 60_000 });
  const window = await app.firstWindow();
  const consoleErrors: string[] = [];
  window.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });
  window.on("pageerror", (err) => consoleErrors.push(String(err)));
  await expect(window.locator(".workspace")).toBeVisible({ timeout: 45_000 });
  await window.waitForFunction(() => Boolean((window as unknown as { app?: { commands?: unknown } }).app?.commands));
  return { app, window, consoleErrors };
}

/** Full-window screenshot into the artifact folder. Never fails a test. */
export async function shot(window: Page, name: string): Promise<void> {
  try {
    fs.mkdirSync(screenshotDir, { recursive: true });
    await window.screenshot({ path: path.join(screenshotDir, `${name}.png`) });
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
  await app.close().catch(() => undefined);
}

/** Errors that mean Windows file locking got in the way. */
export const FILE_LOCK_ERROR = /\b(EBUSY|EPERM|EACCES)\b/;
