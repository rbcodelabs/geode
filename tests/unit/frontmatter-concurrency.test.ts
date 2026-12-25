import { describe, expect, it } from "vitest";
import { patchFrontmatter, type VaultWriter } from "../../src/renderer/frontmatter-io";
import { FileManager } from "../../src/renderer/file-manager";
import type { App } from "../../src/renderer/app";
import type { TFile } from "../../src/renderer/types";

const file = (path: string) => ({ path }) as TFile;
const note = "---\npriority: 2\nscore: 3\n---\nBody\n";
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

// Reads and writes take a turn of the event loop, like the real vault.
function memoryVault(initial: Record<string, string>) {
  const files = new Map(Object.entries(initial));
  const vault: VaultWriter = {
    async read(f) { await tick(); return files.get(f.path)!; },
    async modify(f, data) { await tick(); files.set(f.path, data); },
  };
  return { vault, files };
}

describe("patchFrontmatter concurrency", () => {
  it("keeps both of two overlapping updates to different keys of one note", async () => {
    const { vault, files } = memoryVault({ "a.md": note });
    const target = file("a.md");
    await Promise.all([
      patchFrontmatter(vault, target, (fm) => { fm.priority = 9; }),
      patchFrontmatter(vault, target, (fm) => { fm.score = 11; }),
    ]);
    expect(files.get("a.md")).toBe("---\npriority: 9\nscore: 11\n---\nBody\n");
  });

  it("runs the next update after a failed one and reports the failure only to its caller", async () => {
    const { vault, files } = memoryVault({ "a.md": note });
    const target = file("a.md");
    const failed = patchFrontmatter(vault, target, () => { throw new Error("boom"); });
    const next = patchFrontmatter(vault, target, (fm) => { fm.score = 11; });
    await expect(failed).rejects.toThrow("boom");
    await next;
    expect(files.get("a.md")).toContain("score: 11");
  });

  it("does not write a queued update whose guard fails by the time it runs", async () => {
    const { vault, files } = memoryVault({ "a.md": note });
    const target = file("a.md");
    let open = true;
    const first = patchFrontmatter(vault, target, (fm) => { fm.priority = 9; });
    const queued = patchFrontmatter(vault, target, (fm) => { fm.score = 11; }, undefined, () => {
      if (!open) throw new Error("view closed");
    });
    const rejected = expect(queued).rejects.toThrow("view closed");
    open = false;
    await first;
    await rejected;
    expect(files.get("a.md")).toBe("---\npriority: 9\nscore: 3\n---\nBody\n");
  });

  it("does not make one note wait for another", async () => {
    const { vault, files } = memoryVault({ "b.md": note });
    const never = new Promise((_resolve: (text: string) => void) => {});
    const stalled: VaultWriter = {
      read: (f) => (f.path === "a.md" ? never : vault.read(f)),
      modify: (f, data) => vault.modify(f, data),
    };
    void patchFrontmatter(stalled, file("a.md"), (fm) => { fm.score = 1; });
    await patchFrontmatter(stalled, file("b.md"), (fm) => { fm.score = 11; });
    expect(files.get("b.md")).toContain("score: 11");
  });

  it("keeps both updates when a plugin and a Base cell save overlap", async () => {
    const { vault, files } = memoryVault({ "a.md": note });
    const target = { path: "a.md", kind: "file", extension: "md" } as unknown as TFile;
    Object.assign(vault, { getAbstractFileByPath: () => target });
    const manager = new FileManager({ vault } as unknown as App);
    await Promise.all([
      manager.processFrontMatter(target, (fm) => { fm.priority = 9; }),
      patchFrontmatter(vault, target, (fm) => { fm.score = 11; }),
    ]);
    expect(files.get("a.md")).toBe("---\npriority: 9\nscore: 11\n---\nBody\n");
  });
});
