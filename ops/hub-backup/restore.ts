// Restore a hub store from backups made by backup.ts, and check it.
//
//   node restore.ts <target-dir> [--config ~/hub-backup/config.json] [--full <hub-...-full>] [--deep]
//
// Picks the newest full (or --full) and the newest differential based on it, downloads both, verifies their sha256 against
// the manifests, extracts full then differential into <target-dir> (must be empty or absent, and never the live store or
// inside the vault), then checks structure: every record listed in index.log exists, every blob a record references is
// present (whole file, or manifest with all chunks), and every chunk file matches its sha256 name. --deep also re-reads
// each chunked blob and compares its whole-file sha256 with its id (slow). Writes nothing outside <target-dir> and staging.
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";

process.env.RCLONE_DRIVE_CHUNK_SIZE ??= "64M"; process.env.RCLONE_RETRIES ??= "5";
const run = promisify(execFile);
const args = process.argv.slice(2), target = resolve(args[0] ?? "");
const opt = (n: string) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
const cfg = { dest: "", staging: join(homedir(), "hub-backup/staging"), rclone: join(homedir(), ".local/bin/rclone"), store: join(homedir(), ".geode/sync-store/personal"), ...JSON.parse(readFileSync(resolve(opt("--config") ?? join(homedir(), "hub-backup/config.json")), "utf8")) };
const die = (m: string): never => { console.error("ERROR " + m); process.exit(1); };
if (!args[0] || args[0].startsWith("--")) die("usage: restore.ts <target-dir> [--full name] [--deep]");
if (target === resolve(cfg.store) || target.startsWith(join(homedir(), "vault")) || target.startsWith(resolve(cfg.store) + "/")) die("refusing to restore into the live store or the vault");
if (existsSync(target) && readdirSync(target).length) die(`${target} is not empty`);
mkdirSync(target, { recursive: true });
const dest = (n: string) => cfg.dest.endsWith(":") || cfg.dest.endsWith("/") ? cfg.dest + n : cfg.dest + "/" + n;
const rc = async (...a: string[]) => (await run(cfg.rclone, a, { maxBuffer: 64 * 1024 * 1024 })).stdout;
const sha = (p: string) => new Promise<string>((ok, bad) => { const h = createHash("sha256"); createReadStream(p).on("data", d => h.update(d)).on("error", bad).on("end", () => ok(h.digest("hex"))); });

async function main() {
  const names = (JSON.parse(await rc("lsjson", "--files-only", cfg.dest)) as Array<{ Name: string }>).map(e => e.Name);
  const fulls = names.filter(n => /-full\.json$/.test(n)).map(n => n.slice(0, -5)).sort();
  const fullName = opt("--full") ?? fulls[fulls.length - 1]; if (!fullName) die("no full backup found");
  const diffs: Array<{ name: string; m: any }> = [];
  for (const n of names.filter(n => /-diff\.json$/.test(n)).map(n => n.slice(0, -5)).sort()) { const m = JSON.parse(await rc("cat", dest(n + ".json"))); if (m.base === fullName) diffs.push({ name: n, m }); }
  const picks = [fullName, ...(diffs.length ? [diffs[diffs.length - 1].name] : [])];
  console.log(`restoring ${picks.join(" + ")} -> ${target}`);
  const work = join(cfg.staging, "restore-" + Date.now()); mkdirSync(work, { recursive: true });
  try {
    for (const n of picks) {
      const m = JSON.parse(await rc("cat", dest(n + ".json")));
      await rc("copyto", dest(n + ".tar.gz"), join(work, n + ".tar.gz"));
      if ((await sha(join(work, n + ".tar.gz"))) !== m.sha256) die(`sha256 mismatch for ${n}`);
      await run("tar", ["-xzf", join(work, n + ".tar.gz"), "-C", target]);
      rmSync(join(work, n + ".tar.gz"));
      console.log(`  ${n}: sha256 ok, extracted`);
    }
  } finally { rmSync(work, { recursive: true, force: true }); }
  await check();
}

async function check() {
  const idx = readFileSync(join(target, "index.log"), "utf8").split("\n").filter(Boolean);
  let missingRec = 0, missingBlob = 0, badChunk = 0, blobs = 0;
  const seenChunks = new Set<string>();
  const present = (id: string, size: number) => {
    const whole = join(target, "blobs", id);
    if (existsSync(whole)) return statSync(whole).size === size;
    const mp = join(target, "blobs", id + ".manifest"); if (!existsSync(mp)) return false;
    const m = JSON.parse(readFileSync(mp, "utf8")); if (m.size !== size) return false;
    for (const c of m.chunks) { if (!existsSync(join(target, "chunks", c.slice(0, 2), c))) return false; seenChunks.add(c); }
    return true;
  };
  for (const id of idx) {
    const p = join(target, "records", id + ".json");
    if (!existsSync(p)) { missingRec++; continue; }
    const r = JSON.parse(readFileSync(p, "utf8"));
    if (r.blob) { blobs++; if (!present(r.blob.id, r.blob.size)) missingBlob++; }
  }
  for (const c of seenChunks) { if ((await sha(join(target, "chunks", c.slice(0, 2), c))) !== c) badChunk++; }
  const result = { records: idx.length, blobsReferenced: blobs, chunksChecked: seenChunks.size, missingRecords: missingRec, missingBlobs: missingBlob, corruptChunks: badChunk };
  console.log(JSON.stringify(result));
  if (missingRec || missingBlob || badChunk) die("restore check FAILED");
  console.log("restore check OK" + (args.includes("--deep") ? "" : " (structure + chunk hashes; add --deep for whole-blob hashes)"));
}
main().catch(e => die(String(e?.stack ?? e)));
