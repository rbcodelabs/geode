// Pure helpers for backup.ts, kept import-safe (no argv parsing, no side effects) so they can be unit-tested.
import { lstatSync, readdirSync, rmSync, statfsSync } from "node:fs";
import { join } from "node:path";

export const GIB = 1024 ** 3;
/** Names backup.ts creates inside the staging dir (one per run). Anything else in staging is not ours and is never swept. */
export const STAGING_RE = /^hub-\d{8}T\d{6}Z-(full|diff)$/;

/** Bytes available to an unprivileged writer on the filesystem holding `path`. */
export function getFreeBytes(path: string): number {
  const s = statfsSync(path);
  return Number(s.bavail) * Number(s.bsize);
}

export interface FreeSpaceCheck { ok: boolean; freeBytes: number; neededBytes: number; message: string; }

/**
 * The archive is written to the staging disk before it is uploaded, so a run needs room for roughly one archive plus slack.
 * Needed = factor x the previous full archive's size (what the remote manifest recorded), or `fallbackBytes` when there is
 * no previous full to measure. Exactly `needed` free is enough.
 */
export function checkFreeSpace(o: { freeBytes: number; previousFullBytes: number | null; factor: number; fallbackBytes: number }): FreeSpaceCheck {
  const hasHistory = o.previousFullBytes != null && o.previousFullBytes > 0;
  const neededBytes = hasHistory ? Math.ceil(o.previousFullBytes! * o.factor) : o.fallbackBytes;
  const basis = hasHistory ? `${o.factor}x the previous full (${gib(o.previousFullBytes!)})` : "the no-history fallback (no previous full to measure)";
  const ok = o.freeBytes >= neededBytes;
  return { ok, freeBytes: o.freeBytes, neededBytes, message: `${gib(o.freeBytes)} free, ${ok ? "need" : "NEED"} ${gib(neededBytes)} = ${basis}${ok ? "" : "; free up space (or lower minFreeFactor / minFreeBytes in config.json) and re-run"}` };
}
const gib = (b: number) => `${(b / GIB).toFixed(2)} GiB`;

function treeBytes(p: string): number {
  const st = lstatSync(p);
  if (!st.isDirectory()) return st.size;
  let n = 0;
  for (const e of readdirSync(p)) n += treeBytes(join(p, e));
  return n;
}

/**
 * Delete leftover per-run work dirs (hub-<UTC>-full|diff) from `staging`. Call only while holding the run lock: a dir here
 * then belongs to a run that crashed or was killed. Entries that do not match the naming scheme are left alone.
 */
export function sweepStaging(staging: string): Array<{ name: string; bytes: number }> {
  const removed: Array<{ name: string; bytes: number }> = [];
  for (const e of readdirSync(staging, { withFileTypes: true })) {
    if (!e.isDirectory() || !STAGING_RE.test(e.name)) continue;
    const p = join(staging, e.name);
    let bytes = 0; try { bytes = treeBytes(p); } catch { /* size is informational only */ }
    rmSync(p, { recursive: true, force: true });
    removed.push({ name: e.name, bytes });
  }
  return removed;
}
