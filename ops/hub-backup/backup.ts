// Geode hub backup: weekly full + daily differential, incremental because the hub store is immutable/append-only.
//
//   node backup.ts [--config ~/hub-backup/config.json] [--full] [--dry-run-retention]
//
// Layout in the destination (an rclone path: a local directory for tests, or "hubcrypt:" for encrypted Drive):
//   hub-<UTC>-full.tar.gz / hub-<UTC>-diff.tar.gz   archive
//   hub-<UTC>-full.json   / hub-<UTC>-diff.json     manifest (sha256, base full, since time, file count)
// A differential holds every file added since its base full started, so restore = latest full + latest differential.
//
// Consistency with a live hub: index.log is copied FIRST (cut at its last newline), then the tree is walked. Records only
// count once index.log lists them, and every listed record/blob/chunk already exists, so a file that lands mid-backup is
// at worst an unlisted extra. Nothing under the store is ever modified; this script only reads it.
import { execFile, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { GIB, checkFreeSpace, getFreeBytes, sweepStaging } from "./lib.ts";

process.env.RCLONE_DRIVE_CHUNK_SIZE ??= "64M"; process.env.RCLONE_RETRIES ??= "5";
const run = promisify(execFile);
interface Config { store: string; dest: string; staging: string; keepFulls: number; keepDiffs: number; fullEveryDays: number; rclone: string; minFreeFactor: number; minFreeBytes: number; }
interface Manifest { name: string; mode: "full" | "diff"; createdAt: string; startedAtMs: number; sinceMs: number | null; base: string | null; files: number; bytes: number; sha256: string; indexLogBytes: number; descriptorId: string | null; }

const args = process.argv.slice(2);
const flag = (n: string) => args.includes(n), opt = (n: string) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
const cfgPath = resolve(opt("--config") ?? join(homedir(), "hub-backup/config.json"));
const base: Config = { store: join(homedir(), ".geode/sync-store/personal"), dest: "", staging: join(homedir(), "hub-backup/staging"), keepFulls: 4, keepDiffs: 7, fullEveryDays: 7, rclone: join(homedir(), ".local/bin/rclone"), minFreeFactor: 1.5, minFreeBytes: 16 * GIB };
const cfg: Config = { ...base, ...(existsSync(cfgPath) ? JSON.parse(readFileSync(cfgPath, "utf8")) : {}) };
const log = (m: string) => console.log(`${new Date().toISOString()} ${m}`);
const die = (m: string): never => { console.error(`${new Date().toISOString()} ERROR ${m}`); process.exit(1); };
if (!cfg.dest) die(`no "dest" in ${cfgPath}`);
const NAME_RE = /^hub-(\d{8}T\d{6}Z)-(full|diff)\.(tar\.gz|json)$/;
const stamp = (d = new Date()) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
const dest = (n: string) => cfg.dest.endsWith(":") || cfg.dest.endsWith("/") ? cfg.dest + n : cfg.dest + "/" + n;
const rc = async (...a: string[]) => (await run(cfg.rclone, a, { maxBuffer: 64 * 1024 * 1024 })).stdout;

// one run at a time
const lock = join(cfg.staging, "..", ".lock"); mkdirSync(cfg.staging, { recursive: true });
try { mkdirSync(lock); } catch {
  const pid = Number(readFileSync(join(lock, "pid"), "utf8").trim() || 0);
  let alive = false; try { process.kill(pid, 0); alive = pid > 0; } catch { /* stale */ }
  if (alive) die(`another backup is running (pid ${pid})`);
  rmSync(lock, { recursive: true, force: true }); mkdirSync(lock);
}
writeFileSync(join(lock, "pid"), String(process.pid));
// Whatever the exit path (die(), a thrown error, SIGTERM), never leave this run's work dir behind: a failed run used to strand
// its partial archive in staging, which then ate the disk the next run needed (2026-11-20: ENOSPC, 8.4 GB stranded for 2 weeks).
let workDir: string | null = null;
process.on("exit", () => { if (workDir) rmSync(workDir, { recursive: true, force: true }); rmSync(lock, { recursive: true, force: true }); });
for (const sig of ["SIGTERM", "SIGINT"] as const) process.on(sig, () => { console.error(`${new Date().toISOString()} ERROR received ${sig}, cleaning up`); process.exit(sig === "SIGTERM" ? 143 : 130); });
// We hold the lock, so anything hub-*-full|diff left in staging is debris from a crashed or killed earlier run (SIGKILL/OOM/power).
for (const r of sweepStaging(cfg.staging)) log(`swept leftover staging dir ${r.name} (${(r.bytes / 1e9).toFixed(2)} GB) from an earlier failed run`);

async function remoteList(): Promise<string[]> {
  const out = await rc("lsjson", "--files-only", cfg.dest);
  return (JSON.parse(out) as Array<{ Name: string }>).map(e => e.Name).filter(n => NAME_RE.test(n));
}
async function remoteManifest(base: string): Promise<Manifest> { return JSON.parse(await rc("cat", dest(base + ".json"))) as Manifest; }

function walk(store: string): string[] {
  const out: string[] = [];
  for (const e of readdirSync(store, { recursive: true, withFileTypes: true })) {
    if (!e.isFile()) continue;
    const rel = join(e.parentPath.slice(store.length).replace(/^\//, ""), e.name);
    if (e.name.startsWith(".tmp-") || rel === "index.log" || rel.startsWith(".lock")) continue;
    out.push(rel);
  }
  return out;
}
function sha256File(p: string): Promise<string> { return new Promise((ok, bad) => { const h = createHash("sha256"); createReadStream(p).on("data", d => h.update(d)).on("error", bad).on("end", () => ok(h.digest("hex"))); }); }
function tar(archive: string, listFile: string, stagedDir: string): Promise<void> {
  // nice'd by the caller (systemd Nice=); GNU tar: files from the store, then the staged index.log copy
  return new Promise((ok, bad) => {
    const p = spawn("tar", ["--use-compress-program=gzip -3", "-cf", archive, "-C", cfg.store, "--null", "-T", listFile, "-C", stagedDir, "index.log"], { stdio: ["ignore", "inherit", "inherit"] });
    p.on("error", bad).on("exit", c => c === 0 ? ok() : bad(new Error(`tar exited ${c}`)));
  });
}

async function main() {
  if (!existsSync(join(cfg.store, "index.log"))) die(`${cfg.store} does not look like a hub store`);
  const startedAtMs = Date.now(), listing = await remoteList();
  const fulls = listing.filter(n => n.endsWith("-full.json")).sort();
  let mode: "full" | "diff" = "full", baseName: string | null = null, sinceMs: number | null = null;
  const latest = fulls.length ? await remoteManifest(fulls[fulls.length - 1].replace(/\.json$/, "")) : null;
  if (!flag("--full") && latest) {
    if (startedAtMs - latest.startedAtMs < cfg.fullEveryDays * 86_400_000) { mode = "diff"; baseName = latest.name; sinceMs = latest.startedAtMs - 60 * 60_000; }
  }
  // Free-space guard: the archive is staged on this disk before upload, so refuse (loudly, exit 1 -> OnFailure alert) rather than fill it.
  const space = checkFreeSpace({ freeBytes: getFreeBytes(cfg.staging), previousFullBytes: latest?.bytes ?? null, factor: cfg.minFreeFactor, fallbackBytes: cfg.minFreeBytes });
  if (!space.ok) die(`REFUSING TO RUN ${mode} backup: ${space.message}`);
  log(`free-space check ok (${mode}): ${space.message}`);
  const name = `hub-${stamp(new Date(startedAtMs))}-${mode}`, work = join(cfg.staging, name); mkdirSync(work, { recursive: true }); workDir = work;
  log(`start ${name} (${mode}${baseName ? `, base ${baseName}, since ${new Date(sinceMs!).toISOString()}` : ""}) store=${cfg.store} dest=${cfg.dest}`);

  // 1) index.log first, cut at the last complete line
  const rawIdx = readFileSync(join(cfg.store, "index.log")), cut = rawIdx.lastIndexOf(10) + 1;
  writeFileSync(join(work, "index.log"), rawIdx.subarray(0, cut));
  // 2) then the file list
  let files = walk(cfg.store);
  if (mode === "diff") files = files.filter(f => { try { return statSync(join(cfg.store, f)).mtimeMs >= sinceMs!; } catch { return false; } });
  const keepDesc = existsSync(join(cfg.store, "descriptor.json")); if (keepDesc && !files.includes("descriptor.json") && mode === "diff") files.push("descriptor.json");
  const listFile = join(work, "files.list"); writeFileSync(listFile, files.join("\0") + (files.length ? "\0" : ""));
  const archive = join(work, name + ".tar.gz");
  await tar(archive, listFile, work);
  const bytes = statSync(archive).size, sha256 = await sha256File(archive);
  const descriptorId = (() => { try { return JSON.parse(readFileSync(join(cfg.store, "descriptor.json"), "utf8")).descriptorId ?? null; } catch { return null; } })();
  const manifest: Manifest = { name, mode, createdAt: new Date().toISOString(), startedAtMs, sinceMs, base: baseName, files: files.length + 1, bytes, sha256, indexLogBytes: cut, descriptorId };
  writeFileSync(join(work, name + ".json"), JSON.stringify(manifest, null, 1));
  log(`archive ${name}.tar.gz: ${files.length} files, ${(bytes / 1e9).toFixed(2)} GB, sha256 ${sha256.slice(0, 12)}…`);

  // 3) upload archive, then manifest (the manifest's presence marks a complete backup); verify sizes remotely
  await rc("copyto", "--checksum", "--stats-one-line", archive, dest(name + ".tar.gz"));
  const remote = JSON.parse(await rc("lsjson", "--files-only", "--include", name + ".tar.gz", cfg.dest)) as Array<{ Name: string; Size: number }>;
  if (remote.length !== 1 || remote[0].Size !== bytes) die(`upload check failed for ${name}.tar.gz (remote ${JSON.stringify(remote)}, local ${bytes})`);
  await rc("copyto", join(work, name + ".json"), dest(name + ".json"));
  log(`uploaded and size-checked ${name}`);
  rmSync(work, { recursive: true, force: true }); workDir = null;

  // 4) retention: keep newest keepFulls fulls; keep the newest keepDiffs diffs whose base full is still kept
  const after = await remoteList(), allFulls = after.filter(n => n.endsWith("-full.json")).map(n => n.replace(/\.json$/, "")).sort();
  const keepFull = new Set(allFulls.slice(-cfg.keepFulls));
  const diffs = after.filter(n => n.endsWith("-diff.json")).map(n => n.replace(/\.json$/, "")).sort();
  const diffBase = new Map<string, string | null>(); for (const d of diffs) diffBase.set(d, (await remoteManifest(d)).base);
  const keepDiff = new Set(diffs.filter(d => keepFull.has(diffBase.get(d) ?? "")).slice(-cfg.keepDiffs));
  const doomed = [...allFulls.filter(f => !keepFull.has(f)), ...diffs.filter(d => !keepDiff.has(d))];
  if (keepFull.size < 1) die("retention refused: would leave no full backup");
  for (const b of doomed) {
    for (const ext of [".tar.gz", ".json"]) {
      const n = b + ext; if (!NAME_RE.test(n)) continue;
      if (flag("--dry-run-retention")) log(`would delete ${n}`); else { await rc("deletefile", dest(n)); log(`deleted ${n}`); }
    }
  }
  log(`done: ${keepFull.size} fulls, ${keepDiff.size} diffs kept, ${doomed.length} pruned`);
}
main().catch(e => die(String(e?.stack ?? e)));
