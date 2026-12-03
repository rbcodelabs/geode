// READ-ONLY: reads every blob (whole-file or chunked) through the hub's real FsStoreSession.readBlob, which re-hashes against the id.
//   node verify-store.ts <geode-repo-checkout> <store>
import { mkdtempSync, readdirSync, rmSync, statSync, readFileSync } from "node:fs"; import { tmpdir } from "node:os"; import { join } from "node:path"; import { pathToFileURL } from "node:url"; import { createRequire } from "node:module";
const [repo, store] = process.argv.slice(2); const { buildSync } = createRequire(join(repo, "package.json"))("esbuild");
const out = mkdtempSync(join(tmpdir(), "vs-")); buildSync({ entryPoints: [join(repo, "src/sync-node/fs-store.ts")], outfile: join(out, "m.mjs"), bundle: true, platform: "node", format: "esm", target: "node22", logLevel: "silent" });
const m = await import(pathToFileURL(join(out, "m.mjs")).href); const sig = new AbortController().signal;
const p = new m.FsStoreProvider(store); const [d] = await p.discover(sig); const s = await p.open({ binding: d, deviceId: "verify" }, sig);
let ok = 0, bad = 0, bytes = 0;
for (const n of readdirSync(join(store, "blobs"))) {
  if (n.startsWith(".tmp-") || (process.env.ONLY_MANIFESTS && !n.endsWith(".manifest"))) continue; const id = n.replace(/\.manifest$/, "");
  const size = n.endsWith(".manifest") ? JSON.parse(readFileSync(join(store, "blobs", n), "utf8")).size : statSync(join(store, "blobs", n)).size;
  try { await s.readBlob({ id, sha256: id, size }, sig); ok++; bytes += size; } catch (e) { bad++; console.error("BAD", id, (e as Error).message); }
}
console.log(JSON.stringify({ verified: ok, bad, bytes })); rmSync(out, { recursive: true, force: true }); process.exit(bad ? 1 : 0);
