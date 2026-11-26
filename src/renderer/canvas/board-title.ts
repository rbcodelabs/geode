interface BoardFile { path: string; name: string }
interface BoardVault {
  getFileByPath(path: string): unknown | null;
  read(file: never): Promise<string>;
}

/**
 * Tab title for a Design Canvas board: a `board.canvas` sitting next to an `artifact.json` is shown as
 * "<artifact title> (board)" (falling back to the folder name). Ordinary canvases return null so callers
 * keep the file basename.
 */
export async function resolveBoardTitle(file: BoardFile, vault: BoardVault): Promise<string | null> {
  if (file.name !== "board.canvas") return null;
  const slash = file.path.lastIndexOf("/");
  const folder = slash >= 0 ? file.path.slice(0, slash) : "";
  const sibling = vault.getFileByPath?.(folder ? `${folder}/artifact.json` : "artifact.json");
  if (!sibling) return null;
  const folderName = folder.split("/").pop() ?? "";
  let title = "";
  try {
    const manifest: unknown = JSON.parse(await vault.read(sibling as never));
    const raw = manifest && typeof manifest === "object" ? (manifest as { title?: unknown }).title : undefined;
    if (typeof raw === "string") title = raw.trim();
  } catch {
    // Unreadable or malformed manifest: fall back to the folder name.
  }
  const name = title || folderName;
  return name ? `${name} (board)` : null;
}
