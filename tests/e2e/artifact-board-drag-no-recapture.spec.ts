import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { _electron as electron, expect, test } from "@playwright/test";

const repoRoot = path.resolve(__dirname, "..", "..");

function page(label: string, color: string): string {
  return `<!doctype html><title>${label}</title><body style="margin:0;background:${color}"><main style="font:80px sans-serif">${label}</main></body>`;
}

test("dragging a board node saves board.canvas without recapturing artboard thumbnails; a page edit still does", async () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "geode-board-flicker-e2e-"));
  const userDataDir = path.join(temp, "user-data");
  const vaultPath = path.join(temp, "vault");
  const dir = path.join(vaultPath, "Artifacts", "boarded");
  fs.mkdirSync(userDataDir);
  fs.mkdirSync(path.join(dir, "screens"), { recursive: true });
  fs.writeFileSync(path.join(dir, "artifact.json"), JSON.stringify({
    schemaVersion: 1, id: "boarded", title: "Flicker Board", entry: "index.html", runtime: "static", createdByThreadId: "t-flicker",
    viewport: { preset: "desktop", width: 800, height: 600 }, permissions: { network: "none", clipboard: false },
  }));
  fs.writeFileSync(path.join(dir, "index.html"), page("index", "#eef"));
  fs.writeFileSync(path.join(dir, "screens", "a.html"), page("screen-a", "#fee"));
  fs.writeFileSync(path.join(dir, "screens", "b.html"), page("screen-b", "#efe"));
  const boardFile = path.join(dir, "board.canvas");
  const node = (id: string, x: number, subpath: string) => ({
    id, type: "file", file: "Artifacts/boarded/artifact.json", subpath, x, y: 0, width: 800, height: 600,
  });
  fs.writeFileSync(boardFile, JSON.stringify({ nodes: [node("ab-a", 0, "#screens/a.html"), node("ab-b", 1000, "#screens/b.html")], edges: [] }));
  fs.writeFileSync(path.join(userDataDir, "geode.json"), JSON.stringify({ recentVaults: [vaultPath], lastVault: vaultPath }));

  const app = await electron.launch({ args: [repoRoot, `--user-data-dir=${userDataDir}`], cwd: repoRoot, env: { ...process.env, GEODE_HEADLESS: "1" } });
  const window = await app.firstWindow();
  const nodeX = (id: string) => (JSON.parse(fs.readFileSync(boardFile, "utf8")).nodes as Array<{ id: string; x: number }>).find((n) => n.id === id)!.x;
  try {
    await window.waitForFunction(() => (window as any).app?.workspace?.layoutReady);
    await window.waitForFunction(() => (window as any).app?.vault?.getAbstractFileByPath("Artifacts/boarded/board.canvas"));
    await window.evaluate(() => (window as any).app.workspace.getLeaf(true).setViewState({ type: "canvas", state: { file: "Artifacts/boarded/board.canvas" } }));

    const stageImgs = window.locator(".canvas-node-artifact .canvas-artboard-stage img.canvas-artboard-image");
    await expect(stageImgs).toHaveCount(2, { timeout: 30_000 });
    // Tag the original thumbnails so any replacement (recapture) is detectable.
    await window.evaluate(() => document.querySelectorAll(".canvas-node-artifact .canvas-artboard-stage img").forEach((img) => img.setAttribute("data-original-thumb", "1")));
    const originalCount = () => window.locator('.canvas-artboard-stage img[data-original-thumb="1"]').count();
    expect(await originalCount()).toBe(2);

    // Drag the first node by its header with a real mouse.
    const startX = nodeX("ab-a");
    const header = window.locator(".canvas-node-artifact .canvas-artboard-header").first();
    const box = (await header.boundingBox())!;
    const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await window.mouse.move(from.x, from.y);
    await window.mouse.down();
    await window.mouse.move(from.x + 60, from.y + 40, { steps: 8 });
    await window.mouse.move(from.x + 140, from.y + 90, { steps: 8 });
    await window.mouse.up();

    // The save must have happened (position persisted to disk), proving the watcher saw a board.canvas write.
    await expect.poll(() => nodeX("ab-a"), { timeout: 15_000 }).not.toBe(startX);
    // Allow revision polling plus recapture debounce to elapse; a bug would replace the thumbnails here.
    await window.waitForTimeout(5_000);
    expect(await originalCount()).toBe(2);
    await expect(stageImgs).toHaveCount(2);

    // Positive control: editing a real page file must still refresh that artboard's thumbnail.
    fs.writeFileSync(path.join(dir, "screens", "b.html"), page("screen-b-edited", "#ccf"));
    await expect.poll(() => originalCount(), { timeout: 30_000 }).toBeLessThan(2);
    await expect(stageImgs).toHaveCount(2);
  } finally {
    await app.close().catch(() => {});
    fs.rmSync(temp, { recursive: true, force: true });
  }
});
