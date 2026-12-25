import type { App, VaultMoveResult } from "./app";
import { patchFrontmatter } from "./frontmatter-io";
import { isTFile, type TAbstractFile, type TFile, type TFolder } from "./types";
import type { DataWriteOptions, Vault } from "./vault";

/**
 * Non-visual file operations exposed to hosted plugins. Preference-dependent
 * attachment placement remains intentionally outside this bounded
 * implementation.
 */
export class FileManager {
  constructor(private app: App) {}

  /** Obsidian-compatible: moves/renames a file or folder, updating links in other notes. */
  async renameFile(file: TAbstractFile, newPath: string): Promise<void> {
    await this.moveWithLinkUpdate(file.path, newPath);
  }

  /**
   * Move or rename a vault file or folder by vault-relative path with link
   * updating, returning what happened. Not part of Obsidian's API; exposed so
   * plugin tools can report which notes were rewritten.
   */
  async moveWithLinkUpdate(path: string, newPath: string): Promise<VaultMoveResult> {
    return this.app.moveVaultPath(path, newPath);
  }

  async trashFile(file: TAbstractFile): Promise<void> {
    await this.app.vault.trash(file as TFile | TFolder);
  }

  generateMarkdownLink(file: TFile, sourcePath: string, subpath = "", alias = ""): string {
    const linktext = this.app.metadataCache.fileToLinktext(file, sourcePath, true);
    return `[[${linktext}${subpath}${alias ? `|${alias}` : ""}]]`;
  }

  /**
   * Mutate the YAML frontmatter of a Markdown file without losing concurrent
   * frontmatter updates in this renderer runtime. patchFrontmatter queues them
   * per Vault and path (shared with Base cell saves), but it does not lock out
   * direct Vault.modify calls or external filesystem writers.
   */
  async processFrontMatter(
    file: TFile,
    fn: (frontmatter: any) => void,
    options?: DataWriteOptions,
  ): Promise<void> {
    this.validateFrontmatterFile(file);
    const path = file.path;
    await patchFrontmatter(this.app.vault, file, fn, options, () => {
      this.validateFrontmatterFile(file, path);
    });
  }

  private validateFrontmatterFile(file: TFile, expectedPath = file?.path): void {
    if (!isTFile(file)) {
      throw new Error("FileManager.processFrontMatter requires a Markdown TFile");
    }
    if (file.path !== expectedPath) {
      throw new Error(`Cannot process frontmatter because the file path changed from ${expectedPath}`);
    }
    const current = this.app.vault.getAbstractFileByPath(expectedPath);
    if (!current) {
      throw new Error(`Cannot process frontmatter because the file does not exist in the current vault: ${expectedPath}`);
    }
    if (current !== file) {
      throw new Error(`Cannot process frontmatter for a stale or foreign file object outside the current vault: ${expectedPath}`);
    }
    if (file.extension !== "md") {
      throw new Error(`FileManager.processFrontMatter only supports Markdown files: ${expectedPath}`);
    }
  }
}
