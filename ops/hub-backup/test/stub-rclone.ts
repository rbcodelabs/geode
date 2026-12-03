// Minimal rclone stand-in for tests: the "remote" is a plain local directory (backup.ts builds <dest>/<name> paths).
// Supports exactly what backup.ts calls: lsjson, copyto, cat, deletefile.
//   STUB_FAIL_COPYTO=1  -> copyto exits 1 (simulates a failed upload)
//   STUB_HANG_COPYTO=1  -> copyto blocks (simulates a long upload, for the SIGTERM test)
import { copyFileSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";

const [cmd, ...rest] = process.argv.slice(2);
let include: string | undefined; const pos: string[] = [];
for (let i = 0; i < rest.length; i++) {
  if (rest[i] === "--include") include = rest[++i]; else if (!rest[i].startsWith("--")) pos.push(rest[i]);
}
if (cmd === "lsjson") {
  const dir = pos[0];
  const out = readdirSync(dir).filter(n => statSync(join(dir, n)).isFile() && (!include || n === include)).sort().map(n => ({ Name: n, Path: n, Size: statSync(join(dir, n)).size, IsDir: false }));
  console.log(JSON.stringify(out));
} else if (cmd === "copyto") {
  if (process.env.STUB_FAIL_COPYTO) { console.error("stub-rclone: simulated upload failure"); process.exit(1); }
  if (process.env.STUB_HANG_COPYTO) setInterval(() => {}, 1000); else copyFileSync(pos[0], pos[1]);
} else if (cmd === "cat") process.stdout.write(readFileSync(pos[0]));
else if (cmd === "deletefile") rmSync(pos[0]);
else { console.error(`stub-rclone: unsupported command ${cmd}`); process.exit(2); }
