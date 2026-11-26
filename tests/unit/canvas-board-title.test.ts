import { describe, expect, it } from "vitest";
import { resolveBoardTitle } from "../../src/renderer/canvas/board-title";

function setup(files: Record<string, string>) {
  const vault = {
    getFileByPath: (p: string) => (p in files ? { path: p } : null),
    read: async (f: { path: string }) => files[f.path],
  };
  const file = (p: string) => ({ path: p, name: p.split("/").pop()!, basename: p.split("/").pop()!.replace(/\.canvas$/, "") });
  return { vault, file };
}

describe("resolveBoardTitle", () => {
  it("uses the artifact.json title for a board.canvas next to it", async () => {
    const { vault, file } = setup({ "Artifacts/x/artifact.json": JSON.stringify({ title: "Checkout Flow" }) });
    expect(await resolveBoardTitle(file("Artifacts/x/board.canvas"), vault)).toBe("Checkout Flow (board)");
  });
  it("falls back to the folder name for a blank title or malformed manifest", async () => {
    const blank = setup({ "Artifacts/x/artifact.json": JSON.stringify({ title: "  " }) });
    expect(await resolveBoardTitle(blank.file("Artifacts/x/board.canvas"), blank.vault)).toBe("x (board)");
    const bad = setup({ "Artifacts/y/artifact.json": "{nope" });
    expect(await resolveBoardTitle(bad.file("Artifacts/y/board.canvas"), bad.vault)).toBe("y (board)");
  });
  it("leaves ordinary canvases and board.canvas without a sibling manifest alone", async () => {
    const { vault, file } = setup({ "Artifacts/x/artifact.json": JSON.stringify({ title: "T" }) });
    expect(await resolveBoardTitle(file("Artifacts/x/other.canvas"), vault)).toBeNull();
    expect(await resolveBoardTitle(file("Notes/board.canvas"), vault)).toBeNull();
  });
});
