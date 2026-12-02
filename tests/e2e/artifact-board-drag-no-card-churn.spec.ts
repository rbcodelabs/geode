import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { _electron as electron, expect, test } from "@playwright/test";

const repoRoot = path.resolve(__dirname, "..", "..");

function page(label: string, color: string): string {
  return `<!doctype html><title>${label}</title><body style="margin:0;background:${color}"><main style="font:80px sans-serif">${label}</main></body>`;
}

// Dragging a card must not touch the DOM of the cards that are not moving, nor
// recreate the edges layer: that churn is what made the other cards flicker.
test("dragging a board node does not mutate non-moved cards or recreate the edges svg", async () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "geode-board-churn-e2e-"));
  const userDataDir = path.join(temp, "user-data");
  const vaultPath = path.join(temp, "vault");
  const dir = path.join(vaultPath, "Artifacts", "boarded");
  fs.mkdirSync(userDataDir);
  fs.mkdirSync(path.join(dir, "screens"), { recursive: true });
  fs.writeFileSync(path.join(dir, "artifact.json"), JSON.stringify({
    schemaVersion: 1, id: "boarded", title: "Churn Board", entry: "index.html", runtime: "static", createdByThreadId: "t-churn",
    viewport: { preset: "desktop", width: 800, height: 600 }, permissions: { network: "none", clipboard: false },
  }));
  fs.writeFileSync(path.join(dir, "index.html"), page("index", "#eef"));
  for (const [name, color] of [["a", "#fee"], ["b", "#efe"], ["c", "#ffe"], ["d", "#eff"]]) fs.writeFileSync(path.join(dir, "screens", `${name}.html`), page(`screen-${name}`, color));
  const boardFile = path.join(dir, "board.canvas");
  const node = (id: string, x: number, name: string) => ({
    id, type: "file", file: "Artifacts/boarded/artifact.json", subpath: `#screens/${name}.html`, x, y: 0, width: 800, height: 600,
  });
  fs.writeFileSync(boardFile, JSON.stringify({
    nodes: [node("ab-a", 0, "a"), node("ab-b", 1000, "b"), node("ab-c", 2000, "c"), node("ab-d", 3000, "d")],
    edges: [
      { id: "edge-bc", fromNode: "ab-b", toNode: "ab-c" },
      { id: "edge-ad", fromNode: "ab-a", toNode: "ab-d" },
    ],
  }));
  fs.writeFileSync(path.join(userDataDir, "geode.json"), JSON.stringify({ recentVaults: [vaultPath], lastVault: vaultPath }));

  const app = await electron.launch({ args: [repoRoot, `--user-data-dir=${userDataDir}`], cwd: repoRoot, env: { ...process.env, GEODE_HEADLESS: "1" } });
  const window = await app.firstWindow();
  const nodeX = (id: string) => (JSON.parse(fs.readFileSync(boardFile, "utf8")).nodes as Array<{ id: string; x: number }>).find((n) => n.id === id)!.x;
  try {
    await window.waitForFunction(() => (window as any).app?.workspace?.layoutReady);
    await window.waitForFunction(() => (window as any).app?.vault?.getAbstractFileByPath("Artifacts/boarded/board.canvas"));
    await window.evaluate(() => (window as any).app.workspace.getLeaf(true).setViewState({ type: "canvas", state: { file: "Artifacts/boarded/board.canvas" } }));
    await expect(window.locator(".canvas-node-artifact .canvas-artboard-stage img.canvas-artboard-image")).toHaveCount(4, { timeout: 30_000 });
    await expect(window.locator(".canvas-edges path.canvas-edge")).toHaveCount(2);
    // Let initial renders and thumbnail loads settle before observing.
    await window.waitForTimeout(1_000);

    const pathD = (id: string) => window.evaluate((edgeId) => document.querySelector(`.canvas-edges path.canvas-edge[data-edge-id="${edgeId}"]`)?.getAttribute("d") ?? null, id);
    const startedBc = await pathD("edge-bc");
    const startedAd = await pathD("edge-ad");
    expect(startedBc).not.toBeNull();
    expect(startedAd).not.toBeNull();
    const startX = nodeX("ab-a");

    await window.evaluate(() => {
      const viewport = document.querySelector(".canvas-viewport")!;
      const svg = viewport.querySelector(".canvas-edges")!;
      (svg as any).__identityTag = "original-edges-svg";
      const w = window as any;
      w.__churn = { edgesSvgRemoved: 0, edgesSvgAdded: 0, nonMoved: [] as string[], movedTouched: 0 };
      const isEdgesSvg = (n: Node) => n instanceof Element && n.classList.contains("canvas-edges");
      w.__churnObserver = new MutationObserver((records) => {
        for (const record of records) {
          if (record.type === "childList") {
            for (const n of Array.from(record.removedNodes)) if (isEdgesSvg(n)) w.__churn.edgesSvgRemoved++;
            for (const n of Array.from(record.addedNodes)) if (isEdgesSvg(n)) w.__churn.edgesSvgAdded++;
          }
          const target = record.target instanceof Element ? record.target : record.target.parentElement;
          const wrapper = target?.closest(".canvas-node") as HTMLElement | null;
          if (!wrapper) continue;
          if (wrapper.dataset.nodeId === "ab-a") w.__churn.movedTouched++;
          else w.__churn.nonMoved.push(`${wrapper.dataset.nodeId}:${record.type}:${record.attributeName ?? ""}:${(target as Element).className}`);
        }
      });
      w.__churnObserver.observe(viewport, { childList: true, attributes: true, characterData: true, subtree: true });
    });

    const header = window.locator(".canvas-node-artifact .canvas-artboard-header").first();
    const box = (await header.boundingBox())!;
    const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await window.mouse.move(from.x, from.y);
    await window.mouse.down();
    await window.mouse.move(from.x + 60, from.y + 40, { steps: 15 });
    await window.mouse.move(from.x + 140, from.y + 90, { steps: 15 });
    await window.mouse.up();

    // The moved node updates and is saved.
    await expect.poll(() => nodeX("ab-a"), { timeout: 15_000 }).not.toBe(startX);

    const result = await window.evaluate(() => {
      const w = window as any;
      w.__churnObserver.takeRecords();
      w.__churnObserver.disconnect();
      const svg = document.querySelector(".canvas-viewport .canvas-edges") as any;
      return { ...w.__churn, sameSvg: svg?.__identityTag === "original-edges-svg", svgConnected: !!svg?.isConnected };
    });

    // Positive controls: the attached edge followed the moved node; the untouched pair did not change.
    expect(await pathD("edge-ad")).not.toBe(startedAd);
    expect(await pathD("edge-bc")).toBe(startedBc);
    expect(result.movedTouched).toBeGreaterThan(0);
    // The fix: the edges layer persists and non-moved cards are untouched.
    expect.soft(result.sameSvg).toBe(true);
    expect.soft(result.svgConnected).toBe(true);
    expect.soft(result.edgesSvgRemoved).toBe(0);
    expect.soft(result.edgesSvgAdded).toBe(0);
    expect.soft(result.nonMoved).toEqual([]);
  } finally {
    await app.close().catch(() => {});
    fs.rmSync(temp, { recursive: true, force: true });
  }
});
