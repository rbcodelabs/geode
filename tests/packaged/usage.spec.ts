import * as fs from "node:fs";
import * as http from "node:http";
import * as path from "node:path";
import { expect, test } from "@playwright/test";
import {
  appEval,
  canRun,
  closeQuietly,
  FILE_LOCK_ERROR,
  launchGeode,
  makeSandbox,
  mod,
  repoRoot,
  shot,
  skipReason,
} from "./helpers";

/**
 * Real-usage coverage for the PACKAGED app (the installed Windows build in CI).
 * Every test is independent: its own user-data-dir, its own vault (whose path
 * contains a space on purpose) and its own app process, so one failure does not
 * hide the rest. Screenshots land in GEODE_SCREENSHOT_DIR and are uploaded by
 * the workflow.
 */
test.skip(!canRun, skipReason);
test.setTimeout(150_000);

const fixtureVault = path.join(repoRoot, "test-vault");

function copyFixtureVault(vaultDir: string): void {
  fs.cpSync(fixtureVault, vaultDir, {
    recursive: true,
    filter: (source) => !path.relative(fixtureVault, source).split(path.sep).includes(".geode"),
  });
}

const rowFor = (window: import("@playwright/test").Page, vaultPath: string) =>
  window.locator(`.nav-file-title[data-path="${vaultPath}"]`);

test("1. opens a vault and shows the file tree", async () => {
  const sb = makeSandbox("tree", copyFixtureVault);
  const { app, window } = await launchGeode(sb);
  try {
    await expect(rowFor(window, "Welcome.md")).toBeVisible();
    await expect(rowFor(window, "Daily Plan.md")).toBeVisible();
    // Folders render and expand to show their notes (path separators on Windows).
    await window.locator('.nav-folder-title[data-path="Projects"]').click();
    await expect(rowFor(window, "Projects/Roadmap.md")).toBeVisible();
    await rowFor(window, "Welcome.md").click();
    await expect(window.locator(".workspace-split.mod-root .workspace-tab-header-inner-title")).toHaveText("Welcome");
    await shot(window, "01-vault-open");
  } finally {
    await closeQuietly(app);
    sb.cleanup();
  }
});

test("2. creates a note with a wikilink, saves it to disk, and shows the backlink", async () => {
  const sb = makeSandbox("note", (v) => {
    fs.writeFileSync(path.join(v, "Target Note.md"), "# Target\n");
  });
  const { app, window } = await launchGeode(sb);
  try {
    // Real vault API creates the file in a subfolder whose name has a space.
    await appEval(window, async (a) => {
      await a.vault.createFolder("Sub Folder");
      await a.vault.create("Sub Folder/My Note.md", "");
    });
    await expect(rowFor(window, "Sub Folder/My Note.md")).toBeVisible();
    await rowFor(window, "Sub Folder/My Note.md").click();

    // Type through the real editor (keyboard events, auto-pairing, autosave).
    const editor = window.locator(".workspace-split.mod-root .cm-content").first();
    await editor.click();
    await window.keyboard.type("# Heading\n\nSee [[Target Note", { delay: 15 });
    await window.keyboard.type("]] for details.\nSecond line", { delay: 15 });
    await shot(window, "02-editor-with-content");

    const file = path.join(sb.vaultDir, "Sub Folder", "My Note.md");
    await expect.poll(() => fs.existsSync(file) && fs.readFileSync(file, "utf8"), { timeout: 15_000 }).toMatch(/\[\[Target Note\]\]/);
    const onDisk = fs.readFileSync(file, "utf8");
    expect(onDisk).toContain("# Heading");
    expect(onDisk).toContain("Second line");
    expect(onDisk, "wikilink was mangled by auto-pairing").not.toContain("]]]]");
    // LF sanity: the editor must not introduce CRLF on Windows.
    expect(onDisk.includes("\r"), "editor wrote CR characters").toBe(false);

    // A note authored externally with CRLF line endings still parses its link.
    fs.writeFileSync(path.join(sb.vaultDir, "Crlf Note.md"), "# Crlf\r\n\r\nLinks to [[Target Note]]\r\nend\r\n");
    await expect(rowFor(window, "Crlf Note.md")).toBeVisible({ timeout: 15_000 });
    await expect
      .poll(() => appEval(window, (a) => a.metadataCache.getFileCache(a.vault.getFileByPath("Crlf Note.md"))?.links?.length ?? 0), { timeout: 15_000 })
      .toBe(1);

    // Backlinks pane on the target lists both linking notes.
    await rowFor(window, "Target Note.md").click();
    await window.locator('.workspace-sidebar.mod-right [data-type="backlinks"]').click();
    await expect(
      window.locator(".workspace-sidebar.mod-right .sidebar-view.mod-active .pane-section-header", { hasText: /Linked mentions \(2\)/ })
    ).toBeVisible({ timeout: 15_000 });
    await shot(window, "02-backlinks");
  } finally {
    await closeQuietly(app);
    sb.cleanup();
  }
});

test("3. picks up an external change to a vault file (file watching)", async () => {
  const sb = makeSandbox("watch", (v) => {
    fs.writeFileSync(path.join(v, "Watched.md"), "original text\n");
  });
  const { app, window } = await launchGeode(sb);
  try {
    await rowFor(window, "Watched.md").click();
    const editor = window.locator(".workspace-split.mod-root .cm-content").first();
    await expect(editor).toContainText("original text");

    // Modify an open file from outside the app.
    fs.writeFileSync(path.join(sb.vaultDir, "Watched.md"), "changed on disk\n");
    await expect(editor).toContainText("changed on disk", { timeout: 20_000 });

    // New and removed files show up in the tree.
    fs.mkdirSync(path.join(sb.vaultDir, "External Dir"));
    fs.writeFileSync(path.join(sb.vaultDir, "External Dir", "From Outside.md"), "# hi\n");
    await expect(window.locator('.nav-folder-title[data-path="External Dir"]')).toBeVisible({ timeout: 20_000 });
    fs.rmSync(path.join(sb.vaultDir, "External Dir"), { recursive: true });
    await expect(window.locator('.nav-folder-title[data-path="External Dir"]')).toHaveCount(0, { timeout: 20_000 });
  } finally {
    await closeQuietly(app);
    sb.cleanup();
  }
});

test("4. renames and deletes notes (paths with spaces) without file-lock errors", async () => {
  const sb = makeSandbox("rename", (v) => {
    fs.writeFileSync(path.join(v, "Old Name.md"), "# Old\n\nBody\n");
    fs.writeFileSync(path.join(v, "Linker.md"), "points to [[Old Name]]\n");
    fs.writeFileSync(path.join(v, "To Delete.md"), "bye\n");
  });
  const { app, window, consoleErrors } = await launchGeode(sb);
  try {
    // Keep the note open in the editor while renaming: the worst case for locks.
    await rowFor(window, "Old Name.md").click();
    await expect(window.locator(".workspace-split.mod-root .cm-content").first()).toContainText("Body");

    await appEval(window, async (a) => {
      await a.vault.createFolder("New Folder");
      await a.fileManager.renameFile(a.vault.getFileByPath("Old Name.md"), "New Folder/New Name.md");
    });
    expect(fs.existsSync(path.join(sb.vaultDir, "Old Name.md"))).toBe(false);
    expect(fs.readFileSync(path.join(sb.vaultDir, "New Folder", "New Name.md"), "utf8")).toContain("Body");
    await expect(rowFor(window, "New Folder/New Name.md")).toBeVisible();
    // Inbound links are rewritten on rename.
    await expect.poll(() => fs.readFileSync(path.join(sb.vaultDir, "Linker.md"), "utf8"), { timeout: 15_000 }).toContain("New Name");

    // Delete (OS trash, as the delete command does).
    const deleteError = await appEval(window, async (a) => {
      try {
        await a.fileManager.trashFile(a.vault.getFileByPath("To Delete.md"));
        return null;
      } catch (e) {
        return String((e as Error)?.message ?? e);
      }
    });
    expect(deleteError, "trashFile failed").toBeNull();
    await expect.poll(() => fs.existsSync(path.join(sb.vaultDir, "To Delete.md"))).toBe(false);
    await expect(rowFor(window, "To Delete.md")).toHaveCount(0);

    // Rename the folder holding the still-open note, then remove it outright (no OS trash).
    await appEval(window, async (a) => {
      await a.fileManager.renameFile(a.vault.getFolderByPath("New Folder"), "Renamed Folder");
    });
    expect(fs.existsSync(path.join(sb.vaultDir, "New Folder"))).toBe(false);
    expect(fs.existsSync(path.join(sb.vaultDir, "Renamed Folder", "New Name.md"))).toBe(true);
    await appEval(window, (a) => a.vault.adapter.rmdir("Renamed Folder", true));
    await expect.poll(() => fs.existsSync(path.join(sb.vaultDir, "Renamed Folder"))).toBe(false);

    const lockErrors = consoleErrors.filter((m) => FILE_LOCK_ERROR.test(m));
    expect(lockErrors, `file-lock errors: ${lockErrors.join("\n")}`).toEqual([]);
  } finally {
    await closeQuietly(app);
    sb.cleanup();
  }
});

test("5. graph view opens and renders nodes", async () => {
  const sb = makeSandbox("graph", copyFixtureVault);
  // 2x device scale factor approximates a high-DPI display.
  const { app, window } = await launchGeode(sb, { extraArgs: ["--force-device-scale-factor=2"] });
  try {
    await rowFor(window, "Welcome.md").click();
    await window.keyboard.press(`${mod}+g`);
    const graph = window.locator(".workspace-sidebar.mod-right .graph-view");
    await expect(graph).toBeVisible();
    await expect(window.locator(".workspace-sidebar.mod-right .graph-view-canvas")).toBeVisible();
    await expect(graph).toHaveAttribute("data-graph-node-count", "5");
    await expect(graph).toHaveAttribute("data-graph-edge-count", "5");
    await expect
      .poll(async () => {
        const raw = await graph.getAttribute("data-graph-node-positions");
        return raw ? Object.keys(JSON.parse(raw)).length : 0;
      })
      .toBe(5);
    expect(await window.evaluate(() => globalThis.devicePixelRatio)).toBe(2);
    await window.waitForTimeout(1500); // let the force layout settle for the picture
    await shot(window, "05-graph-hidpi-2x");
  } finally {
    await closeQuietly(app);
    sb.cleanup();
  }
});

test("6. settings open, theme switches light/dark, and the choice persists across relaunch", async () => {
  const sb = makeSandbox("theme", copyFixtureVault);
  let { app, window } = await launchGeode(sb);
  try {
    await window.keyboard.press(`${mod}+,`);
    await expect(window.locator(".mod-settings")).toBeVisible();
    await window.locator(".vertical-tab-nav-item", { hasText: "Appearance" }).click();
    const scheme = window.getByLabel("Base color scheme");
    await shot(window, "06-settings");

    await scheme.selectOption("light");
    await expect(window.locator("body.theme-light")).toHaveCount(1);
    await shot(window, "06-theme-light");
    await scheme.selectOption("dark");
    await expect(window.locator("body.theme-dark")).toHaveCount(1);
    await shot(window, "06-theme-dark");
    const appJson = path.join(sb.vaultDir, ".geode", "app.json");
    await expect.poll(() => fs.existsSync(appJson) && JSON.parse(fs.readFileSync(appJson, "utf8")).theme).toBe("dark");
    await closeQuietly(app);

    // Relaunch: dark persists. Then switch to light, relaunch again: light persists.
    ({ app, window } = await launchGeode(sb));
    await expect(window.locator("body.theme-dark")).toHaveCount(1);
    await appEval(window, (a) => { a.settings.theme = "light"; a.applySettings(); });
    await expect(window.locator("body.theme-light")).toHaveCount(1);
    await expect.poll(() => JSON.parse(fs.readFileSync(appJson, "utf8")).theme).toBe("light");
    await closeQuietly(app);
    ({ app, window } = await launchGeode(sb));
    await expect(window.locator("body.theme-light")).toHaveCount(1);
  } finally {
    await closeQuietly(app);
    sb.cleanup();
  }
});

// A local fake GitHub (same seam the dev e2e suite uses) keeps this test off the
// public network: the plugin and theme come from a fixture, not the real catalog.
async function startFakeGithub(): Promise<{ url: string; close: () => Promise<void> }> {
  const pluginManifest = { id: "pkg-sample", name: "Packaged Sample Plugin", version: "1.0.0", minAppVersion: "0.1.0", author: "geode-tests" };
  const pluginMain = `const { Plugin } = require("obsidian");\nmodule.exports = class extends Plugin { onload() { window.__pkgSampleLoaded = true; } };\n`;
  const themeManifest = { name: "Sample Theme", version: "1.0.0", author: "geode-tests" };
  const themeCss = ":root { --sample-theme-marker: 1; }\n";
  const server = http.createServer((req, res) => {
    const url = req.url ?? "";
    const base = `http://127.0.0.1:${(server.address() as import("node:net").AddressInfo).port}`;
    const json = (body: unknown) => { res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
    if (url === "/repos/geode-tests/sample-plugin/releases") {
      return json([{ tag_name: "1.0.0", prerelease: false, published_at: "2026-06-01T00:00:00Z", assets: [
        { name: "manifest.json", browser_download_url: `${base}/dl/manifest.json` },
        { name: "main.js", browser_download_url: `${base}/dl/main.js` },
      ] }]);
    }
    if (url === "/dl/manifest.json") return json(pluginManifest);
    if (url === "/dl/main.js") { res.writeHead(200, { "content-type": "application/javascript" }); return void res.end(pluginMain); }
    if (url === "/repos/geode-tests/sample-theme/releases") return json([]);
    if (url === "/geode-tests/sample-theme/HEAD/manifest.json") return json(themeManifest);
    if (url === "/geode-tests/sample-theme/HEAD/theme.css") { res.writeHead(200, { "content-type": "text/css" }); return void res.end(themeCss); }
    res.writeHead(404); res.end("not found");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as import("node:net").AddressInfo).port;
  return { url: `http://127.0.0.1:${port}`, close: () => new Promise<void>((resolve) => server.close(() => resolve())) };
}

test("7. installs and enables a plugin and a theme (local fixture, not the live catalog)", async () => {
  const github = await startFakeGithub();
  const sb = makeSandbox("community");
  const { app, window } = await launchGeode(sb, { env: { GEODE_GITHUB_API_BASE: github.url, GEODE_GITHUB_RAW_BASE: github.url } });
  try {
    await appEval(window, (a) => a.commands.execute("community-add"));
    let modal = window.locator(".mod-community-install");
    await expect(modal).toBeVisible();
    await modal.locator(".community-repo-input").fill("geode-tests/sample-plugin");
    await modal.locator(".community-enable-checkbox").check();
    await modal.locator(".community-install-btn").click();
    await expect(modal).toBeHidden({ timeout: 30_000 });
    const pluginDir = path.join(sb.vaultDir, ".geode", "plugins", "pkg-sample");
    await expect.poll(() => fs.existsSync(path.join(pluginDir, "main.js"))).toBe(true);
    expect(fs.existsSync(path.join(pluginDir, "manifest.json"))).toBe(true);
    expect(await appEval(window, (a) => a.pluginManager.isEnabled("pkg-sample"))).toBe(true);
    await expect.poll(() => window.evaluate(() => (window as unknown as { __pkgSampleLoaded?: boolean }).__pkgSampleLoaded)).toBe(true);

    await appEval(window, (a) => a.commands.execute("community-add"));
    modal = window.locator(".mod-community-install");
    await expect(modal).toBeVisible();
    await modal.locator(".community-repo-input").fill("geode-tests/sample-theme");
    await modal.locator(".community-type-select").selectOption("theme");
    await modal.locator(".community-enable-checkbox").check();
    await modal.locator(".community-install-btn").click();
    await expect(modal).toBeHidden({ timeout: 30_000 });
    await expect.poll(() => fs.existsSync(path.join(sb.vaultDir, ".geode", "themes", "Sample Theme", "theme.css"))).toBe(true);
    expect(await appEval(window, (a) => a.themeManager.activeTheme)).toBe("Sample Theme");
    await expect(window.locator("style#geode-active-theme")).toHaveCount(1);
    await shot(window, "07-plugin-and-theme-installed");
  } finally {
    await closeQuietly(app);
    await github.close();
    sb.cleanup();
  }
});

test("8. relaunch restores the vault and open tabs", async () => {
  const sb = makeSandbox("restore", copyFixtureVault);
  let { app, window } = await launchGeode(sb);
  try {
    await rowFor(window, "Welcome.md").click();
    await rowFor(window, "Daily Plan.md").click();
    const titles = window.locator(".workspace-split.mod-root .workspace-tab-header-inner-title");
    await expect(titles).toHaveText(["Welcome", "Daily Plan"]);
    const workspaceJson = path.join(sb.vaultDir, ".geode", "workspace.json");
    await expect.poll(() => fs.existsSync(workspaceJson) && fs.readFileSync(workspaceJson, "utf8").includes("Daily Plan"), { timeout: 15_000 }).toBe(true);
    await window.waitForTimeout(1000);
    await closeQuietly(app);

    ({ app, window } = await launchGeode(sb));
    await expect(rowFor(window, "Welcome.md")).toBeVisible();
    await expect(window.locator(".workspace-split.mod-root .workspace-tab-header-inner-title")).toHaveText(["Welcome", "Daily Plan"]);
  } finally {
    await closeQuietly(app);
    sb.cleanup();
  }
});

test("9. Ctrl+O opens the quick switcher and Ctrl+P the command palette", async () => {
  const sb = makeSandbox("hotkeys", copyFixtureVault);
  const { app, window } = await launchGeode(sb);
  try {
    await window.locator(".workspace").click({ position: { x: 400, y: 300 } });
    await window.keyboard.press(`${mod}+o`);
    const prompt = window.locator(".modal .prompt-input");
    await expect(prompt).toBeVisible();
    await prompt.fill("Daily Plan");
    await expect(window.locator(".prompt-result-title", { hasText: "Daily Plan" })).toBeVisible();
    await window.keyboard.press("Enter");
    await expect(window.locator(".modal .prompt-input")).toHaveCount(0);
    await expect(window.locator(".workspace-split.mod-root .workspace-tab-header-inner-title")).toHaveText("Daily Plan");

    await window.keyboard.press(`${mod}+p`);
    await expect(prompt).toBeVisible();
    await prompt.fill("Graph view");
    await expect(window.getByText("Graph view: Open graph view")).toBeVisible();
    await window.keyboard.press("Escape");
    await expect(window.locator(".modal .prompt-input")).toHaveCount(0);
  } finally {
    await closeQuietly(app);
    sb.cleanup();
  }
});

test("10. quit and relaunch (clean and after a hard kill) leaves no stale lock", async () => {
  const sb = makeSandbox("lock", copyFixtureVault);
  const leftoverLocks = () => {
    const found: string[] = [];
    const walk = (dir: string, depth: number) => {
      if (depth > 3) return;
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (/^\.lock/.test(entry.name) || entry.name === "SingletonLock") found.push(path.join(dir, entry.name));
        if (entry.isDirectory()) walk(path.join(dir, entry.name), depth + 1);
      }
    };
    walk(sb.vaultDir, 0);
    return found;
  };
  let { app, window, consoleErrors } = await launchGeode(sb);
  try {
    await rowFor(window, "Welcome.md").click();
    await closeQuietly(app);
    expect(leftoverLocks()).toEqual([]);

    // Clean relaunch.
    ({ app, window, consoleErrors } = await launchGeode(sb));
    await expect(rowFor(window, "Welcome.md")).toBeVisible();
    await closeQuietly(app);

    // Hard kill (no shutdown hooks), then relaunch: any lock left behind must be recoverable.
    ({ app, window, consoleErrors } = await launchGeode(sb));
    await rowFor(window, "Welcome.md").click();
    const pid = app.process().pid;
    expect(pid).toBeTruthy();
    process.kill(pid!, "SIGKILL");
    await new Promise((r) => setTimeout(r, 1500));
    ({ app, window, consoleErrors } = await launchGeode(sb));
    await expect(rowFor(window, "Welcome.md")).toBeVisible();
    const lockErrors = consoleErrors.filter((m) => /lock/i.test(m));
    expect(lockErrors, `lock errors: ${lockErrors.join("\n")}`).toEqual([]);
    await closeQuietly(app);
    expect(leftoverLocks()).toEqual([]);
  } finally {
    await closeQuietly(app);
    sb.cleanup();
  }
});
