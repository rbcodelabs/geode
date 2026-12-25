import * as fs from "node:fs";
import * as http from "node:http";
import * as path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import {
  appEval,
  canRun,
  closeQuietly,
  FILE_LOCK_ERROR,
  launchGeode,
  makeSandbox,
  mod,
  registerFlowHooks,
  repoRoot,
  mainProcessDiagnostics,
  rendererProbeReport,
  revealFolder,
  shot,
  startLongTaskProbe,
  skipReason,
} from "./helpers";

/**
 * Real-usage coverage for the PACKAGED app (the installed Windows build in CI).
 * Every test is independent: its own user-data-dir, its own vault (whose path
 * contains a space on purpose) and its own app process, so one failure does not
 * hide the rest. Screenshots land in GEODE_SCREENSHOT_DIR and are uploaded by
 * the workflow. On failure, registerFlowHooks dumps console/main-process output,
 * the vault tree, app.json/workspace.json and a screenshot (see helpers.ts).
 */
test.skip(!canRun, skipReason);
test.setTimeout(150_000);
registerFlowHooks(test);

const fixtureVault = path.join(repoRoot, "test-vault");

function copyFixtureVault(vaultDir: string): void {
  fs.cpSync(fixtureVault, vaultDir, {
    recursive: true,
    filter: (source) => !path.relative(fixtureVault, source).split(path.sep).includes(".geode"),
  });
}

const rowFor = (window: Page, vaultPath: string) => window.locator(`.nav-file-title[data-path="${vaultPath}"]`);
const rootTabTitles = (window: Page) => window.locator(".workspace-split.mod-root .workspace-tab-header-inner-title");

/** Open a note in a NEW tab (a plain explorer click replaces the current tab, as in Obsidian). */
const openInNewTab = (window: Page, vaultPath: string) =>
  appEval(window, (a, p) => a.openFile(a.vault.getFileByPath(p), true), vaultPath);

test("1. opens a vault and shows the file tree", async () => {
  const sb = makeSandbox("tree", copyFixtureVault);
  const { window } = await launchGeode(sb);
  await expect(rowFor(window, "Welcome.md")).toBeVisible();
  await expect(rowFor(window, "Daily Plan.md")).toBeVisible();
  // Folders render and expand to show their notes (path separators on Windows).
  await revealFolder(window, "Projects");
  await expect(rowFor(window, "Projects/Roadmap.md")).toBeVisible();
  await rowFor(window, "Welcome.md").click();
  await expect(rootTabTitles(window)).toHaveText("Welcome");
  await shot(window, "01-vault-open");
});

async function noteWithWikilink(label: string, longPath: boolean): Promise<void> {
  const sb = makeSandbox(label, (v) => {
    fs.writeFileSync(path.join(v, "Target Note.md"), "# Target\n");
  }, { longPath });
  const { window } = await launchGeode(sb);
  // Real vault API creates the file in a subfolder whose name has a space.
  await appEval(window, async (a) => {
    await a.vault.createFolder("Sub Folder");
    await a.vault.create("Sub Folder/My Note.md", "");
  });
  // Collapsed folders render no children: expand it like a user would.
  await revealFolder(window, "Sub Folder");
  await expect(rowFor(window, "Sub Folder/My Note.md")).toBeVisible();
  await rowFor(window, "Sub Folder/My Note.md").click();

  // Type through the real editor (keyboard events, auto-pairing, autosave).
  const editor = window.locator(".workspace-split.mod-root .cm-content").first();
  await editor.click();
  await window.keyboard.type("# Heading\n\nSee [[Target Note", { delay: 15 });
  await window.keyboard.type("]] for details.\nSecond line", { delay: 15 });
  await shot(window, `02-editor-with-content${longPath ? "-long" : ""}`);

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
  await shot(window, `02-backlinks${longPath ? "-long" : ""}`);
}

test("2. creates a note with a wikilink, saves it to disk, and shows the backlink", async () => {
  await noteWithWikilink("noteWithWikilink", false);
});

test("2-long. same as 2 with the vault under the long (non-8.3) path", async () => {
  await noteWithWikilink("noteWithWikilink-long", true);
});

// Flow 3 is split in three so a failure says WHERE file watching breaks: (a) the OS watcher reaching the
// tree, (b) the change reaching the vault model, (c) an open editor reloading it.
async function externalTreeChanges(label: string, longPath: boolean): Promise<void> {
  const sb = makeSandbox(label, undefined, { longPath });
  const { window } = await launchGeode(sb);
  fs.mkdirSync(path.join(sb.vaultDir, "External Dir"));
  fs.writeFileSync(path.join(sb.vaultDir, "External Dir", "From Outside.md"), "# hi\n");
  fs.writeFileSync(path.join(sb.vaultDir, "Top Level.md"), "top\n");
  await expect(window.locator('.nav-folder-title[data-path="External Dir"]')).toBeVisible({ timeout: 20_000 });
  await expect(rowFor(window, "Top Level.md")).toBeVisible({ timeout: 20_000 });
  fs.rmSync(path.join(sb.vaultDir, "External Dir"), { recursive: true });
  fs.rmSync(path.join(sb.vaultDir, "Top Level.md"));
  await expect(window.locator('.nav-folder-title[data-path="External Dir"]')).toHaveCount(0, { timeout: 20_000 });
  await expect(rowFor(window, "Top Level.md")).toHaveCount(0, { timeout: 20_000 });
}

test("3a. external create/delete of files and folders reaches the file tree (watcher)", async () => {
  await externalTreeChanges("externalTreeChanges", false);
});

test("3a-long. same as 3a with the vault under the long (non-8.3) path", async () => {
  await externalTreeChanges("externalTreeChanges-long", true);
});

/**
 * Shared body of 3b. Also runs a CONTROL experiment: a plain Node `fs.watch(recursive)` started from the test
 * process on the same directory. If the app sees nothing but the control does, the app drops events; if the
 * control sees nothing too, Windows delivers none here (or the path form is the problem).
 */
async function externalModifyReachesVaultModel(label: string, longPath: boolean): Promise<void> {
  const sb = makeSandbox(label, (v) => fs.writeFileSync(path.join(v, "Watched.md"), "original text\n"), { longPath });
  const { window } = await launchGeode(sb);
  const controlEvents: string[] = [];
  let control: fs.FSWatcher | undefined;
  try {
    control = fs.watch(sb.vaultDir, { recursive: true }, (eventType, filename) => controlEvents.push(`${eventType}:${String(filename)}`));
    control.on("error", (error) => controlEvents.push(`error:${String(error)}`));
  } catch (error) {
    controlEvents.push(`control fs.watch threw: ${String(error)}`);
  }
  const rootInfo = `vaultDir=${sb.vaultDir} realpath.native=${fs.realpathSync.native(sb.vaultDir)} 8.3-short=${sb.vaultDir.includes("~")}`;
  console.log(`3b [${label}] ${rootInfo}`);
  try {
    await appEval(window, (a) => {
      (window as unknown as { __mods: string[] }).__mods = [];
      a.vault.on("modify", (f: { path: string }) => (window as unknown as { __mods: string[] }).__mods.push(f.path));
    });
    fs.writeFileSync(path.join(sb.vaultDir, "Watched.md"), "changed on disk\n");
    try {
      await expect
        .poll(() => window.evaluate(() => (window as unknown as { __mods: string[] }).__mods), { timeout: 20_000 })
        .toContain("Watched.md");
    } catch (error) {
      await new Promise((r) => setTimeout(r, 2000));
      const report = `CONTROL fs.watch (test process, same dir) saw ${controlEvents.length} events: ${JSON.stringify(controlEvents.slice(0, 20))}\n${rootInfo}`;
      console.log(report);
      await test.info().attach("control-watch.txt", { body: report, contentType: "text/plain" });
      throw new Error(`app received no vault 'modify' event. ${report}\n${String(error)}`);
    }
    expect(await appEval(window, (a) => a.vault.read(a.vault.getFileByPath("Watched.md")))).toBe("changed on disk\n");
  } finally {
    control?.close();
  }
}

test("3b. an external edit to an existing note fires the vault 'modify' event with the new content", async () => {
  await externalModifyReachesVaultModel("watch-modify", false);
});

// Same flow with the canonical long path (realpath.native), to show whether the 8.3 short name
// (C:\Users\RUNNER~1\...) is a factor in the watcher or the config/IPC path handling.
test("3b-long. same as 3b with the vault under the long (non-8.3) path", async () => {
  await externalModifyReachesVaultModel("watch-modify-long", true);
});

async function externalEditInOpenEditor(label: string, longPath: boolean): Promise<void> {
  const sb = makeSandbox(label, (v) => fs.writeFileSync(path.join(v, "Watched.md"), "original text\n"), { longPath });
  const { window } = await launchGeode(sb);
  await rowFor(window, "Watched.md").click();
  const editor = window.locator(".workspace-split.mod-root .cm-content").first();
  await expect(editor).toContainText("original text");
  fs.writeFileSync(path.join(sb.vaultDir, "Watched.md"), "changed on disk\n");
  await expect(editor).toContainText("changed on disk", { timeout: 20_000 });
}

test("3c. an external edit to a note that is open in the editor is picked up", async () => {
  await externalEditInOpenEditor("externalEditInOpenEditor", false);
});

test("3c-long. same as 3c with the vault under the long (non-8.3) path", async () => {
  await externalEditInOpenEditor("externalEditInOpenEditor-long", true);
});

test("4. renames and deletes notes (paths with spaces) without file-lock errors", async () => {
  const sb = makeSandbox("rename", (v) => {
    fs.writeFileSync(path.join(v, "Old Name.md"), "# Old\n\nBody\n");
    fs.writeFileSync(path.join(v, "Linker.md"), "points to [[Old Name]]\n");
    fs.writeFileSync(path.join(v, "To Delete.md"), "bye\n");
  });
  const { window, consoleErrors } = await launchGeode(sb);
  // Keep the note open in the editor while renaming: the worst case for locks.
  await rowFor(window, "Old Name.md").click();
  await expect(window.locator(".workspace-split.mod-root .cm-content").first()).toContainText("Body");

  await appEval(window, async (a) => {
    await a.vault.createFolder("New Folder");
    await a.fileManager.renameFile(a.vault.getFileByPath("Old Name.md"), "New Folder/New Name.md");
  });
  expect(fs.existsSync(path.join(sb.vaultDir, "Old Name.md"))).toBe(false);
  expect(fs.readFileSync(path.join(sb.vaultDir, "New Folder", "New Name.md"), "utf8")).toContain("Body");
  await revealFolder(window, "New Folder");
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
});

/** Shared by 5 and 5-nogpu. Same strict assertion; `extraArgs` is the only difference. */
async function graphRendersNodes(label: string, extraArgs: string[]): Promise<void> {
  const sb = makeSandbox(label, copyFixtureVault);
  const launched = await launchGeode(sb, { extraArgs });
  const { window } = launched;
  await startLongTaskProbe(window);
  await rowFor(window, "Welcome.md").click();
  await window.keyboard.press(`${mod}+g`);
  const graph = window.locator(".workspace-sidebar.mod-right .graph-view");
  await expect(graph).toBeVisible();
  await expect(window.locator(".workspace-sidebar.mod-right .graph-view-canvas")).toBeVisible();
  await expect(graph).toHaveAttribute("data-graph-node-count", "5");
  await expect(graph).toHaveAttribute("data-graph-edge-count", "5");

  // Node positions are published only once the force layout settles (or after 600 ticks), and the layout
  // advances one tick per requestAnimationFrame. Measure the frame rate, then report main-thread blocking
  // (long tasks), GPU status and window state so a slow layout can be attributed to the GPU/compositor
  // (compare with 5-nogpu) or to the main thread being busy.
  const fps = await window.evaluate(
    () => new Promise<number>((resolve) => {
      let frames = 0;
      const start = performance.now();
      // If rAF never fires, report what we counted instead of hanging the test.
      setTimeout(() => resolve(frames), 1500);
      const tick = () => {
        frames += 1;
        if (performance.now() - start >= 1000) resolve(frames);
        else requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    })
  );
  const report = async (when: string) => {
    const text = `graph test [${label}] ${when}: rAF=${fps}/s renderer=${await rendererProbeReport(window)} main=${await mainProcessDiagnostics(launched)}`;
    console.log(text);
    await test.info().attach(`graph-health-${when}.txt`, { body: text, contentType: "text/plain" });
  };
  test.info().annotations.push({ type: "raf-fps", description: String(fps) });
  await report("after-rAF-measurement");
  try {
    await expect
      .poll(
        async () => {
          const raw = await graph.getAttribute("data-graph-node-positions");
          return raw ? Object.keys(JSON.parse(raw)).length : 0;
        },
        { timeout: 45_000, message: `node positions never published (rAF ${fps}/s)` }
      )
      .toBe(5);
  } catch (error) {
    await report("at-failure");
    throw error;
  }
  await report("settled");
  await shot(window, `05-graph-${label}`);
}

test("5. graph view opens and renders nodes", async () => {
  await graphRendersNodes("graph", []);
});

// Same assertion with the GPU disabled: separates a GPU/compositor problem from the layout blocking the main thread.
test("5-nogpu. graph view opens and renders nodes (--disable-gpu)", async () => {
  await graphRendersNodes("graph-nogpu", ["--disable-gpu"]);
});

test("5b. graph view renders at 2x device scale factor (high-DPI approximation)", async () => {
  const sb = makeSandbox("graph-hidpi", copyFixtureVault);
  const { window } = await launchGeode(sb, { extraArgs: ["--force-device-scale-factor=2"] });
  await rowFor(window, "Welcome.md").click();
  await window.keyboard.press(`${mod}+g`);
  const graph = window.locator(".workspace-sidebar.mod-right .graph-view");
  await expect(graph).toBeVisible();
  await expect(graph).toHaveAttribute("data-graph-node-count", "5");
  expect(await window.evaluate(() => globalThis.devicePixelRatio)).toBe(2);
  await window.waitForTimeout(1500);
  await shot(window, "05-graph-hidpi-2x");
});

test("6. settings open, theme switches light/dark, and the choice persists across relaunch", async () => {
  const sb = makeSandbox("theme", copyFixtureVault);
  let { app, window } = await launchGeode(sb);
  const appJson = path.join(sb.vaultDir, ".geode", "app.json");
  const savedTheme = () => (fs.existsSync(appJson) ? JSON.parse(fs.readFileSync(appJson, "utf8")).theme : undefined);
  const openAppearance = async () => {
    await window.keyboard.press(`${mod}+,`);
    await expect(window.locator(".mod-settings")).toBeVisible();
    await window.locator(".vertical-tab-nav-item", { hasText: "Appearance" }).click();
    return window.getByLabel("Base color scheme");
  };

  let scheme = await openAppearance();
  await shot(window, "06-settings");
  await scheme.selectOption("light");
  await expect(window.locator("body.theme-light")).toHaveCount(1);
  await shot(window, "06-theme-light");
  await scheme.selectOption("dark");
  await expect(window.locator("body.theme-dark")).toHaveCount(1);
  await shot(window, "06-theme-dark");
  // The settings UI persists through saveSettings(); programmatic `settings.theme = ...` alone does not.
  await expect.poll(savedTheme).toBe("dark");
  await closeQuietly(app);

  // Relaunch: dark persists. Then switch to light through the UI, relaunch again: light persists.
  ({ app, window } = await launchGeode(sb));
  await expect(window.locator("body.theme-dark")).toHaveCount(1);
  scheme = await openAppearance();
  await expect(scheme).toHaveValue("dark");
  await scheme.selectOption("light");
  await expect(window.locator("body.theme-light")).toHaveCount(1);
  await expect.poll(savedTheme).toBe("light");
  await closeQuietly(app);
  ({ app, window } = await launchGeode(sb));
  await expect(window.locator("body.theme-light")).toHaveCount(1);
});

// Fixture manifests carry every field parseManifest requires (id, name, version, minAppVersion, description, author).
// A local fake GitHub (same seam the dev e2e suite uses) keeps this test off the
// public network: the plugin and theme come from a fixture, not the real catalog.
async function startFakeGithub(): Promise<{ url: string; close: () => Promise<void> }> {
  const pluginManifest = { id: "pkg-sample", name: "Packaged Sample Plugin", version: "1.0.0", minAppVersion: "0.1.0", description: "Fixture plugin for the packaged-app install flow.", author: "geode-tests" };
  const pluginMain = `const { Plugin } = require("obsidian");\nmodule.exports = class extends Plugin { onload() { window.__pkgSampleLoaded = true; } };\n`;
  const themeManifest = { name: "Sample Theme", version: "1.0.0", description: "Fixture theme for the packaged-app install flow.", author: "geode-tests" };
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

/** Wait for the install modal to close; if it does not, the failure message carries the modal's own status text. */
async function expectModalClosed(window: Page): Promise<void> {
  const modal = window.locator(".mod-community-install");
  await expect
    .poll(async () => ((await modal.isVisible()) ? `STILL OPEN, status: ${(await modal.locator(".community-status").textContent()) ?? ""}` : "closed"), { timeout: 30_000 })
    .toBe("closed");
}

test("7. installs and enables a plugin and a theme (local fixture, not the live catalog)", async () => {
  const github = await startFakeGithub();
  try {
    const sb = makeSandbox("community");
    const { window } = await launchGeode(sb, { env: { GEODE_GITHUB_API_BASE: github.url, GEODE_GITHUB_RAW_BASE: github.url } });
    await appEval(window, (a) => a.commands.execute("community-add"));
    let modal = window.locator(".mod-community-install");
    await expect(modal).toBeVisible();
    await modal.locator(".community-repo-input").fill("geode-tests/sample-plugin");
    await modal.locator(".community-enable-checkbox").check();
    await modal.locator(".community-install-btn").click();
    await expectModalClosed(window);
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
    await expectModalClosed(window);
    await expect.poll(() => fs.existsSync(path.join(sb.vaultDir, ".geode", "themes", "Sample Theme", "theme.css"))).toBe(true);
    expect(await appEval(window, (a) => a.themeManager.activeTheme)).toBe("Sample Theme");
    await expect(window.locator("style#geode-active-theme")).toHaveCount(1);
    await shot(window, "07-plugin-and-theme-installed");
  } finally {
    await github.close();
  }
});

test("8. relaunch restores the vault and open tabs", async () => {
  const sb = makeSandbox("restore", copyFixtureVault);
  let { app, window } = await launchGeode(sb);
  // A plain explorer click replaces the current tab (Obsidian behaviour); open the second note in a new tab.
  await rowFor(window, "Welcome.md").click(); // fills the initial empty tab
  await openInNewTab(window, "Daily Plan.md");
  await expect(rootTabTitles(window)).toHaveText(["Welcome", "Daily Plan"]);
  const workspaceJson = path.join(sb.vaultDir, ".geode", "workspace.json");
  await expect
    .poll(() => fs.existsSync(workspaceJson) && /Welcome/.test(fs.readFileSync(workspaceJson, "utf8")) && /Daily Plan/.test(fs.readFileSync(workspaceJson, "utf8")), { timeout: 15_000 })
    .toBe(true);
  await window.waitForTimeout(1000);
  await closeQuietly(app);

  ({ app, window } = await launchGeode(sb));
  await expect(rowFor(window, "Welcome.md")).toBeVisible();
  await expect(rootTabTitles(window)).toHaveText(["Welcome", "Daily Plan"]);
});

test("9. Ctrl+O opens the quick switcher and Ctrl+P the command palette", async () => {
  const sb = makeSandbox("hotkeys", copyFixtureVault);
  const { window } = await launchGeode(sb);
  await window.locator(".workspace").click({ position: { x: 400, y: 300 } });
  await window.keyboard.press(`${mod}+o`);
  const prompt = window.locator(".modal .prompt-input");
  await expect(prompt).toBeVisible();
  await prompt.fill("Daily Plan");
  // The switcher also offers "New note" / "Search the web" rows; match the file row exactly.
  await expect(window.locator(".prompt-result-title").filter({ hasText: /^Daily Plan$/ })).toBeVisible();
  await window.keyboard.press("Enter");
  await expect(window.locator(".modal .prompt-input")).toHaveCount(0);
  await expect(rootTabTitles(window)).toHaveText("Daily Plan");

  await window.keyboard.press(`${mod}+p`);
  await expect(prompt).toBeVisible();
  await prompt.fill("Graph view");
  await expect(window.getByText("Graph view: Open graph view")).toBeVisible();
  await window.keyboard.press("Escape");
  await expect(window.locator(".modal .prompt-input")).toHaveCount(0);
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
  let { app, window } = await launchGeode(sb);
  await rowFor(window, "Welcome.md").click();
  await closeQuietly(app);
  expect(leftoverLocks()).toEqual([]);

  // Clean relaunch.
  ({ app, window } = await launchGeode(sb));
  await expect(rowFor(window, "Welcome.md")).toBeVisible();
  await closeQuietly(app);

  // Hard kill (no shutdown hooks), then relaunch: any lock left behind must be recoverable.
  let launched = await launchGeode(sb);
  await rowFor(launched.window, "Welcome.md").click();
  const pid = launched.app.process().pid;
  expect(pid).toBeTruthy();
  process.kill(pid!, "SIGKILL");
  await new Promise((r) => setTimeout(r, 1500));
  launched = await launchGeode(sb);
  await expect(rowFor(launched.window, "Welcome.md")).toBeVisible();
  const lockErrors = launched.consoleErrors.filter((m) => /lock/i.test(m));
  expect(lockErrors, `lock errors: ${lockErrors.join("\n")}`).toEqual([]);
  await closeQuietly(launched.app);
  expect(leftoverLocks()).toEqual([]);
});
