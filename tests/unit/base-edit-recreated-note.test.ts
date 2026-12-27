import { afterEach, describe, expect, it, vi } from "vitest";
import { Vault } from "../../src/renderer/vault";
import { createElectronHost } from "../../src/renderer/host/electron-host";
import { patchFrontmatter } from "../../src/renderer/frontmatter-io";
import { BaseView } from "../../src/renderer/views/base-view";
import { RenderOwnership } from "../../src/renderer/workspaces/render-ownership";

const ORIGINAL = "---\npriority: 2\n---\nOriginal note\n";
const RECREATED = "---\npriority: 5\n---\nA different note\n";
const tick = () => new Promise(resolve => setImmediate(resolve));

/** A real Vault over an in-memory disk, plus a BaseView reduced to its row-edit path. */
async function fixture() {
  const disk = new Map([["A.md", ORIGINAL]]);
  const geode = {
    openVault: vi.fn(async (root: string) => ({ root, name: "TestVault", files: [{ path: "A.md", isFolder: false, mtime: 1, size: ORIGINAL.length }] })),
    read: vi.fn(async (path: string) => disk.get(path)!),
    write: vi.fn(async (path: string, data: string) => { disk.set(path, data); return { mtime: Date.now(), size: data.length }; }),
    trash: vi.fn(async (path: string) => { disk.delete(path); }),
    onVaultEvent: vi.fn(() => () => {}),
  };
  (globalThis as any).window = { geode, hostServices: createElectronHost(geode as any) };
  const vault = new Vault(createElectronHost(geode as any));
  await vault.open("/fake/vault");

  const view = Object.create(BaseView.prototype) as any;
  const owner = new RenderOwnership().create(view, { recover: () => {} });
  Object.assign(view, { file: { path: "Tasks.base" }, renderOwner: owner, rowFailures: new Map(), retainedNativeFailures: [], rowSubmissionSequence: 0, sourceEdit: null, vaultSwitching: false, sourcePersistsInFlight: new Set(), sourcePersistPaths: new Map(), tableView: { editIdentity: null, acknowledgeEdit: vi.fn() }, setSaveStatus: vi.fn(), runAndRender: vi.fn(), app: { notify: vi.fn(), vault } });

  /** Holds the next read until released. */
  function holdNextRead() {
    let release = () => {};
    const gate = new Promise(resolve => { release = () => resolve(undefined); });
    geode.read.mockImplementationOnce(async (path: string) => { await gate; return disk.get(path)!; });
    return release;
  }
  async function deleteAndRecreate() {
    await vault.trash(vault.getFileByPath("A.md")!);
    await vault.create("A.md", RECREATED);
  }
  const edit = () => view.editCell(vault.getFileByPath("A.md")!, "note.priority", "9").then(() => "saved", () => "refused");
  return { vault, disk, edit, holdNextRead, deleteAndRecreate };
}

describe("a Base cell edit and a note deleted then recreated at the same path (TASK-89)", () => {
  afterEach(() => { delete (globalThis as any).window; });

  it("does not write a queued edit into the recreated note", async () => {
    const { vault, disk, edit, holdNextRead, deleteAndRecreate } = await fixture();
    // Another writer holds the queue for this note without changing anything.
    const release = holdNextRead();
    const holder = patchFrontmatter(vault, vault.getFileByPath("A.md")!, () => {});
    const saving = edit();
    await tick();

    await deleteAndRecreate();
    release();
    await holder.catch(() => {});

    expect.soft(await saving).toBe("refused");
    expect(disk.get("A.md")).toBe(RECREATED);
  });

  it("does not write an edit into a note recreated during its own read", async () => {
    const { disk, edit, holdNextRead, deleteAndRecreate } = await fixture();
    const release = holdNextRead();
    const saving = edit();
    await tick();

    await deleteAndRecreate();
    release();

    expect.soft(await saving).toBe("refused");
    expect(disk.get("A.md")).toBe(RECREATED);
  });
});
