import * as path from "node:path";

/**
 * Maps a per-vault config key (`config-read` / `config-write` IPC) to the file name under `<vault>/.geode/`.
 *
 * Callers keep the same key everywhere (e.g. `device-reconcile:<encoded vault root>`). Only the on-disk name
 * differs by platform:
 *
 * - macOS / Linux: `<name>.json`, byte for byte as before. Existing vaults hold files literally named
 *   `device-reconcile:...json`; they keep working with no migration.
 * - Windows: `:` is the NTFS alternate-data-stream separator and `* ? " < > |` are illegal, so the name is
 *   percent-encoded. The mapping is injective because `%` itself is always escaped, so two different keys can
 *   never land on one file, and a key like `policy.json:x` can never address a stream of another file.
 *
 * Path separators (`/`, `\`) are deliberately left alone: they keep their existing meaning, and the caller's
 * policy-file and vault-containment guards run on the mapped path.
 */
const WINDOWS_ILLEGAL = /[%:*?"<>|\u0000-\u001f]/g;
// Reserved with or without an extension: `NUL`, `nul.txt` and `NUL.json` are all the NUL device.
const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;

function encodeChar(ch: string): string {
  return `%${ch.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0")}`;
}

function encodeWindowsSegment(segment: string, isLast: boolean): string {
  if (segment === "." || segment === "..") return segment;
  let out = segment.replace(WINDOWS_ILLEGAL, encodeChar);
  // Windows strips trailing dots and spaces from a path component, which would alias distinct keys.
  out = out.replace(/[. ]+$/, (run) => [...run].map(encodeChar).join(""));
  // The last segment gets ".json" appended, and `CON.json` is still the reserved device `CON`.
  const candidate = isLast ? `${out}.json` : out;
  if (WINDOWS_RESERVED.test(candidate)) out = encodeChar(out[0]) + out.slice(1);
  return out;
}

/** File name (relative to `.geode/`, including `.json`) for a config key. */
export function configFileName(name: string, platform: NodeJS.Platform = process.platform): string {
  if (platform !== "win32") return `${name}.json`;
  const segments = name.split(/([\\/])/); // keep separators as their own entries
  const lastIndex = segments.length - 1;
  const mapped = segments.map((segment, index) => (segment === "/" || segment === "\\" ? segment : encodeWindowsSegment(segment, index === lastIndex)));
  return `${mapped.join("")}.json`;
}

/** Absolute path of a config file for a vault root. */
export function configFilePath(vaultRoot: string, name: string, platform: NodeJS.Platform = process.platform): string {
  return path.join(vaultRoot, ".geode", configFileName(name, platform));
}
