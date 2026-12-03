import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer, type IncomingMessage } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { buildAlert } from "../alert.ts";

const here = dirname(fileURLToPath(import.meta.url)), ALERT = join(here, "..", "alert.ts");

test("buildAlert names the host and unit and includes the log tail", () => {
  const a = buildAlert({ unit: "geode-hub-backup.service", host: "claude-box", at: "2026-12-03T04:30:00.000Z", journalTail: "ERROR REFUSING TO RUN full backup\n" });
  assert.equal(a.title, "Hub backup FAILED on claude-box");
  assert.match(a.body, /geode-hub-backup\.service failed at 2026-12-03T04:30:00\.000Z/);
  assert.match(a.body, /REFUSING TO RUN/);
  assert.match(buildAlert({ unit: "u", host: "h", at: "t" }).body, /no journal output available/);
});

async function withWebhook(handler: (req: IncomingMessage, body: string) => number, fn: (url: string) => Promise<void>) {
  const server = createServer((req, res) => { let b = ""; req.on("data", c => b += c); req.on("end", () => { res.statusCode = handler(req, b); res.end(); }); });
  await new Promise<void>(r => server.listen(0, "127.0.0.1", r));
  try { await fn(`http://127.0.0.1:${(server.address() as { port: number }).port}/topic`); } finally { server.close(); }
}
const runAlert = (dir: string, env: Record<string, string>) =>
  new Promise<{ status: number | null; stderr: string }>(res => {
    const r = spawnSync("node", [ALERT, "geode-hub-backup.service", "--no-journal", "--dir", dir], { encoding: "utf8", env: { ...process.env, HUB_BACKUP_ALERT_WEBHOOK: "", ...env } });
    res({ status: r.status, stderr: r.stderr });
  });

test("alert with no webhook still records last-failure.json and says so loudly", async () => {
  const dir = mkdtempSync(join(tmpdir(), "hb-alert-"));
  try {
    const r = await runAlert(dir, {});
    assert.equal(r.status, 0);
    assert.match(r.stderr, /ALERT Hub backup FAILED/);
    assert.match(r.stderr, /no HUB_BACKUP_ALERT_WEBHOOK configured/);
    assert.equal(JSON.parse(readFileSync(join(dir, "last-failure.json"), "utf8")).unit, "geode-hub-backup.service");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("alert POSTs to the webhook as ntfy-style text, or as JSON when asked", async () => {
  const dir = mkdtempSync(join(tmpdir(), "hb-alert-"));
  try {
    const seen: Array<{ method?: string; title?: string; type?: string; body: string }> = [];
    await withWebhook((req, body) => { seen.push({ method: req.method, title: req.headers.title as string, type: req.headers["content-type"], body }); return 200; }, async url => {
      // spawnSync would block the event loop that serves the webhook, so run the child asynchronously
      const run = (env: Record<string, string>) => new Promise<number | null>(res => {
        import("node:child_process").then(({ spawn }) => spawn("node", [ALERT, "geode-hub-backup.service", "--no-journal", "--dir", dir], { env: { ...process.env, HUB_BACKUP_ALERT_WEBHOOK: url, ...env }, stdio: "ignore" }).on("exit", res));
      });
      assert.equal(await run({}), 0);
      assert.equal(await run({ HUB_BACKUP_ALERT_FORMAT: "json" }), 0);
    });
    assert.equal(seen.length, 2);
    assert.equal(seen[0].method, "POST"); assert.match(seen[0].title ?? "", /Hub backup FAILED/); assert.match(seen[0].body, /geode-hub-backup\.service failed at/);
    assert.match(seen[1].type ?? "", /application\/json/); assert.match(JSON.parse(seen[1].body).text, /Hub backup FAILED/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("alert exits non-zero when the webhook refuses, but still wrote last-failure.json first", async () => {
  const dir = mkdtempSync(join(tmpdir(), "hb-alert-"));
  try {
    let status: number | null = 0, stderr = "";
    await withWebhook(() => 500, async url => {
      const { spawn } = await import("node:child_process");
      await new Promise<void>(res => { const c = spawn("node", [ALERT, "geode-hub-backup.service", "--no-journal", "--dir", dir], { env: { ...process.env, HUB_BACKUP_ALERT_WEBHOOK: url } }); c.stderr.on("data", d => stderr += d); c.on("exit", s => { status = s; res(); }); });
    });
    assert.equal(status, 1); assert.match(stderr, /ALERT delivery FAILED: webhook answered HTTP 500/);
    assert.ok(existsSync(join(dir, "last-failure.json")));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("the service unit is wired to the alert unit", () => {
  const svc = readFileSync(join(here, "..", "systemd", "geode-hub-backup.service"), "utf8");
  assert.match(svc, /^OnFailure=geode-hub-backup-alert\.service$/m);
  const alertUnit = readFileSync(join(here, "..", "systemd", "geode-hub-backup-alert.service"), "utf8");
  assert.match(alertUnit, /ExecStart=\/usr\/bin\/node %h\/hub-backup\/alert\.ts geode-hub-backup\.service/);
  assert.match(alertUnit, /EnvironmentFile=-%h\/hub-backup\/alert\.env/);
});
