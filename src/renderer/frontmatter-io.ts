import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import { FRONTMATTER_BLOCK_OPTIONAL_BODY_RE } from "../wiki/constants";
import type { TFile } from "./types";
import type { DataWriteOptions } from "./vault";

/**
 * The rewrite-side frontmatter pattern, owned by the portable engine. Unlike
 * the read-side pattern it also matches an empty block, so rewriting replaces
 * it instead of prepending a second one.
 */
const FM_RE = FRONTMATTER_BLOCK_OPTIONAL_BODY_RE;

/**
 * Narrow slice of `Vault` (see `src/renderer/vault.ts`) — just enough to
 * read and rewrite one file's contents.
 */
export interface VaultWriter {
  read(file: TFile): Promise<string>;
  modify(file: TFile, data: string, options?: DataWriteOptions): Promise<void>;
}

function newlineStyle(text: string): "\n" | "\r\n" {
  return text.match(/\r?\n/)?.[0] === "\r\n" ? "\r\n" : "\n";
}

function isThenable(value: unknown): value is PromiseLike<unknown> {
  if ((typeof value !== "object" || value === null) && typeof value !== "function") return false;
  return typeof (value as { then?: unknown }).then === "function";
}

/**
 * Pure text transform: parse `text`'s frontmatter block (if any) into a
 * plain object, run `mutate` on it, and splice the re-stringified result
 * back in. Mirrors `writeFrontmatter()` in `markdown/live-preview.ts` (same
 * delimiter regex, same "no properties left -> remove the block and its
 * trailing newline" behavior) but works on plain text instead of a live
 * CodeMirror `EditorView`, so it doesn't need an open editor.
 */
export function patchFrontmatterText(text: string, mutate: (fm: Record<string, unknown>) => unknown): string {
  const match = text.match(FM_RE);

  let fm: Record<string, unknown> = {};
  if (match) {
    try {
      const parsed = parseYaml(match[1] ?? "");
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) fm = parsed as Record<string, unknown>;
    } catch {
      // Malformed existing frontmatter YAML: mutate() starts from an empty object.
    }
  }

  const mutationResult = mutate(fm);
  if (isThenable(mutationResult)) {
    // The public callback contract is synchronous. Consume a later rejection
    // so an accidentally async callback cannot also create an unhandled one.
    void Promise.resolve(mutationResult).catch(() => undefined);
    throw new TypeError("FileManager.processFrontMatter requires a synchronous callback; received a thenable");
  }

  const hasProps = Object.keys(fm).length > 0;
  const newline = newlineStyle(text);
  const yaml = hasProps ? stringifyYaml(fm).replace(/\n/g, newline) : "";
  const insert = hasProps ? `---${newline}${yaml}---` : "";

  if (match) {
    const trailingNewlineLen = match[2]?.length ?? 0;
    const blockEnd = match[0].length - trailingNewlineLen; // just after the closing "---", before its newline
    const to = hasProps ? blockEnd : Math.min(text.length, blockEnd + trailingNewlineLen);
    return insert + text.slice(to);
  }
  if (hasProps) {
    return `${insert}${newline}${text}`;
  }
  return text;
}

/** Pending frontmatter updates, per vault and then per file path. */
const lanes: WeakMap<VaultWriter, Map<string, Promise<void>>> = new WeakMap();

/**
 * Read a file, apply mutate to its frontmatter, and write the result back if
 * it changed.
 *
 * Updates to the same path of the same vault run one at a time, so that each
 * one reads what the previous one wrote. This does not lock out direct
 * Vault.modify calls, open editors, or other processes.
 *
 * beforeMutate guards the update: throwing from it cancels the write. It runs
 * both when the update reaches the front of the queue and after the read.
 */
export function patchFrontmatter(
  vault: VaultWriter,
  file: TFile,
  mutate: (fm: Record<string, unknown>) => unknown,
  options?: DataWriteOptions,
  beforeMutate?: () => void,
): Promise<void> {
  const lane: Map<string, Promise<void>> = lanes.get(vault) ?? new Map();
  lanes.set(vault, lane);
  const path = file.path;
  const run = async (): Promise<void> => {
    beforeMutate?.();
    const text = await vault.read(file);
    beforeMutate?.();
    const updated = patchFrontmatterText(text, mutate);
    if (updated !== text) await vault.modify(file, updated, options);
  };
  const previous = lane.get(path);
  // An idle path starts at once; a failed update never blocks the next one.
  const operation = previous ? previous.then(run) : run();
  const tail = operation.then(() => undefined, () => undefined);
  lane.set(path, tail);
  void tail.then(() => {
    if (lane.get(path) === tail) lane.delete(path);
  });
  return operation;
}
