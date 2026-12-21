import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { _electron as electron, expect, test } from "@playwright/test";

const repoRoot = path.resolve(__dirname, "..", "..");

test("opens a .pdf from the vault in the bundled PDF viewer", async () => {
  test.setTimeout(90_000);
  const vaultDir = fs.mkdtempSync(path.join(os.tmpdir(), "geode-pdf-vault-"));
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "geode-pdf-ud-"));
  fs.copyFileSync(path.join(repoRoot, "tests/fixtures/sample.pdf"), path.join(vaultDir, "sample.pdf"));
  fs.writeFileSync(path.join(vaultDir, "note.md"), "# Note\n");
  fs.writeFileSync(path.join(userDataDir, "geode.json"), JSON.stringify({ recentVaults: [vaultDir], lastVault: vaultDir }));
  const app = await electron.launch({ args: [repoRoot, `--user-data-dir=${userDataDir}`], cwd: repoRoot, env: { ...process.env, GEODE_HEADLESS: "1" } });
  try {
    const window = await app.firstWindow();
    await window.locator(".nav-file-title").first().waitFor({ state: "visible" });
    await window.waitForFunction(() => !!(window as any).app);
    await window.evaluate(async () => {
      const a = (window as any).app;
      await a.openFile(a.vault.getFileByPath("sample.pdf"), false);
    });
    const pages = window.locator(".pdf-view .pdf-page");
    await expect(pages).toHaveCount(2);
    await expect(window.locator(".pdf-view canvas").first()).toBeVisible({ timeout: 30_000 });
    await expect(window.locator(".pdf-view .pdf-text-layer").first()).toContainText("Hello Geode PDF", { timeout: 30_000 });
    await expect(window.locator(".pdf-page-count")).toHaveText("/ 2");
    // Zoom in changes page width.
    const before = (await pages.first().boundingBox())!.width;
    await window.getByRole("button", { name: "Zoom in" }).click();
    await expect.poll(async () => (await pages.first().boundingBox())!.width).toBeGreaterThan(before);
  } finally {
    await app.close();
    fs.rmSync(vaultDir, { recursive: true, force: true });
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }
});
