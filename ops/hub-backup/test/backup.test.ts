// End-to-end tests of backup.ts against a throwaway hub store, with the "remote" a local directory driven by stub-rclone.ts.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const BACKUP = join(here, "..", "backup.ts"), STUB = join(here, "stub-rclone.ts");
const gnuTar = spawnSync("tar", ["--version"], { encoding: "utf8" }).stdout?.includes("GNU tar") ?? false;
const opts = { skip: gnuTar ? false : "needs GNU tar (backup.ts uses --use-compress-program)" };

let root: string, store: string, staging: string, dest: string, rcloneWrapper: string;
const stagingEntries = () => readdirSync(staging).filter(n => n.startsWith("hub-"));
const destFiles = () => readdirSync(dest).sort();

function cfg(extra: Record<string, unknown> = {}) {
  const p = join(root, "config.json");
  writeFileSync(p, JSON.stringify({ store, dest, staging, rclone: rcloneWrapper, keepFulls: 4, keepDiffs: 7, fullEveryDays: 7, minFreeBytes: 1, ...extra }));
  return p;
}
function runBackup(extra: Record<string, unknown> = {}, env: Record<string, string> = {}) {
  return spawnSync("node", [BACKUP, "--config", cfg(extra)], { encoding: "utf8", env: { ...process.env, ...env }, timeout: 60_000 });
}

before(() => {
  root = mkdtempSync(join(tmpdir(), "hb-e2e-"));
  store = join(root, "store"); staging = join(root, "staging"); dest = join(root, "dest");
  for (const d of [store, join(store, "records"), join(store, "blobs"), dest]) mkdirSync(d, { recursive: true });
  writeFileSync(join(store, "index.log"), "r1\nr2\n");
  writeFileSync(join(store, "descriptor.json"), JSON.stringify({ descriptorId: "test-descriptor" }));
  writeFileSync(join(store, "records", "r1"), "record one"); writeFileSync(join(store, "blobs", "b1"), Buffer.alloc(8192, 7));
  rcloneWrapper = join(root, "rclone.sh");
  writeFileSync(rcloneWrapper, `#!/bin/sh\nexec node ${JSON.stringify(STUB)} "$@"\n`, { mode: 0o755 });
});
after(() => rmSync(root, { recursive: true, force: true }));

test("baseline: a first run uploads archive + manifest and leaves staging empty", opts, () => {
  const r = runBackup();
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const files = destFiles();
  assert.equal(files.length, 2, files.join());
  assert.ok(files.some(f => f.endsWith("-full.tar.gz")) && files.some(f => f.endsWith("-full.json")));
  assert.deepEqual(stagingEntries(), []);
});

test("guard: refuses loudly when free space is under 1.5x the previous full, before creating or uploading anything", opts, () => {
  const before = destFiles();
  const r = runBackup({ minFreeFactor: 1e12 });          // previous full is a few KB; 1e12x of it can never be free
  assert.notEqual(r.status, 0, "must exit non-zero so systemd OnFailure= fires");
  assert.match(r.stderr, /ERROR REFUSING TO RUN \w+ backup: .*NEED .* GiB = 1000000000000x the previous full/);
  assert.deepEqual(destFiles(), before, "nothing uploaded");
  assert.deepEqual(stagingEntries(), [], "no work dir created");
});

test("guard: with no previous full it uses minFreeBytes as the requirement", opts, () => {
  const fresh = mkdtempSync(join(tmpdir(), "hb-empty-dest-"));
  try {
    const r = runBackup({ dest: fresh, minFreeBytes: 1e18 });
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /REFUSING TO RUN full backup: .*no-history fallback/);
    assert.deepEqual(readdirSync(fresh), []);
  } finally { rmSync(fresh, { recursive: true, force: true }); }
});

test("cleanup: a run that fails after creating its work dir removes it", opts, () => {
  const fresh = mkdtempSync(join(tmpdir(), "hb-fail-dest-"));
  try {
    const r = runBackup({ dest: fresh }, { STUB_FAIL_COPYTO: "1" });
    assert.notEqual(r.status, 0);
    assert.deepEqual(stagingEntries(), [], "the partial archive must not be stranded in staging");
    assert.deepEqual(readdirSync(fresh), [], "and nothing reaches the destination");
    assert.ok(!existsSync(join(root, ".lock")), "lock released");
  } finally { rmSync(fresh, { recursive: true, force: true }); }
});

test("cleanup: SIGTERM mid-run (e.g. systemd stop/timeout) removes the work dir and releases the lock", opts, async () => {
  const fresh = mkdtempSync(join(tmpdir(), "hb-term-dest-"));
  try {
    const child = spawn("node", [BACKUP, "--config", cfg({ dest: fresh })], { env: { ...process.env, STUB_HANG_COPYTO: "1" }, stdio: "ignore" });
    const exited = new Promise<number | null>(res => child.on("exit", code => res(code)));
    const deadline = Date.now() + 30_000;
    // the stub hangs in copyto, so the archive exists by the time the run is "uploading"
    while (!stagingEntries().some(n => existsSync(join(staging, n, `${n}.tar.gz`))) && Date.now() < deadline) await new Promise(r => setTimeout(r, 50));
    assert.ok(stagingEntries().length === 1, "run should be mid-upload with a work dir");
    child.kill("SIGTERM");
    assert.equal(await exited, 143);
    assert.deepEqual(stagingEntries(), []);
    assert.ok(!existsSync(join(root, ".lock")), "lock released");
  } finally { rmSync(fresh, { recursive: true, force: true }); }
});

test("sweep: leftover hub-*-full|diff dirs from crashed runs are removed at the start; unrelated entries are kept", opts, () => {
  mkdirSync(join(staging, "hub-20261120T043922Z-full"), { recursive: true });
  writeFileSync(join(staging, "hub-20261120T043922Z-full", "hub-20261120T043922Z-full.tar.gz"), Buffer.alloc(1_000_000));
  mkdirSync(join(staging, "hub-20261121T043728Z-full")); writeFileSync(join(staging, "hub-20261121T043728Z-full", "index.log"), "");
  mkdirSync(join(staging, "keep-me")); writeFileSync(join(staging, "keep-me", "x"), "x");
  const r = runBackup();                                   // diff run against the baseline full
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.match(r.stdout, /swept leftover staging dir hub-20261120T043922Z-full \(0\.00 GB\)/);
  assert.match(r.stdout, /swept leftover staging dir hub-20261121T043728Z-full/);
  assert.deepEqual(stagingEntries(), []);
  assert.ok(existsSync(join(staging, "keep-me", "x")), "non-matching entries are never swept");
  assert.ok(destFiles().some(f => f.endsWith("-diff.tar.gz")), "and the run itself still completed");
});
