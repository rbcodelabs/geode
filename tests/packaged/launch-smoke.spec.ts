import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { _electron as electron, expect, test } from "@playwright/test";

/**
 * Launch smoke for a PACKAGED Geode (e.g. the NSIS-installed Windows build).
 * Not part of the default e2e suite: it needs GEODE_PACKAGED_EXE, so it lives
 * outside tests/e2e and runs through playwright.packaged.config.ts.
 *
 * Proves: the installed binary starts, the main window renders the workspace,
 * the process stays up (no crash loop, renderer still responsive), and it
 * exits cleanly when asked.
 */
const exe = process.env.GEODE_PACKAGED_EXE;
const stayUpMs = Number(process.env.GEODE_SMOKE_STAY_UP_MS ?? 15_000);

test("packaged app launches, stays up, and exits cleanly", async () => {
  test.skip(!exe, "GEODE_PACKAGED_EXE not set");
  test.setTimeout(stayUpMs + 90_000);

  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "geode-pkg-ud-"));
  const vaultDir = fs.mkdtempSync(path.join(os.tmpdir(), "geode-pkg-vault-"));
  fs.mkdirSync(path.join(vaultDir, ".geode"));
  fs.writeFileSync(path.join(vaultDir, "Note.md"), "# Smoke\n");
  fs.writeFileSync(path.join(userDataDir, "geode.json"), JSON.stringify({ recentVaults: [vaultDir], lastVault: vaultDir }));

  const app = await electron.launch({
    executablePath: exe,
    args: [`--user-data-dir=${userDataDir}`],
    env: { ...process.env, GEODE_HEADLESS: "1" },
    timeout: 60_000,
  });
  const proc = app.process();
  let exitCode: number | null | undefined;
  proc.once("exit", (code) => { exitCode = code; });
  try {
    const packaged = await app.evaluate(({ app: a }) => a.isPackaged);
    expect(packaged).toBe(true);

    const window = await app.firstWindow();
    await expect(window.locator(".workspace")).toBeVisible({ timeout: 45_000 });

    const crashes: string[] = [];
    window.on("crash", () => crashes.push("renderer crashed"));
    await window.waitForTimeout(stayUpMs);
    expect(exitCode, "app process exited during the stay-up window").toBeUndefined();
    expect(crashes).toEqual([]);
    expect(await window.evaluate(() => document.querySelectorAll(".workspace").length)).toBeGreaterThan(0);
    expect(app.windows().length).toBeGreaterThan(0);
  } finally {
    await app.close().catch(() => undefined);
    fs.rmSync(userDataDir, { recursive: true, force: true });
    fs.rmSync(vaultDir, { recursive: true, force: true });
  }
  expect(proc.killed || proc.exitCode !== null || exitCode !== undefined).toBe(true);
});
