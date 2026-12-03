// Failure alert for the hub backup job. Wired up as the OnFailure= of geode-hub-backup.service (see systemd/).
//
//   node alert.ts <failed-unit-name> [--no-journal] [--dir <hub-backup dir>]
//
// Sinks: stderr (lands in the journal as this alert unit's output), <dir>/last-failure.json (poll it from anything), and an
// optional webhook. Put the secret URL in ~/hub-backup/alert.env, never in the unit or the repo:
//   HUB_BACKUP_ALERT_WEBHOOK=https://ntfy.sh/your-topic     # or a Slack/Discord incoming-webhook URL
//   HUB_BACKUP_ALERT_FORMAT=text                            # text (default; ntfy-style) or json ({"text": ...} for Slack)
import { execFile } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { homedir, hostname } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";

export interface Alert { title: string; body: string; at: string; unit: string; host: string; }

export function buildAlert(o: { unit: string; host: string; at: string; journalTail?: string }): Alert {
  const title = `Hub backup FAILED on ${o.host}`;
  const tail = o.journalTail?.trim();
  const body = `${o.unit} failed at ${o.at}.${tail ? `\n\nLast log lines:\n${tail}` : "\n\n(no journal output available)"}\n\nCheck: journalctl --user -u ${o.unit} -n 50`;
  return { title, body, at: o.at, unit: o.unit, host: o.host };
}

export async function postWebhook(url: string, alert: Alert, format: "text" | "json"): Promise<void> {
  const res = format === "json"
    ? await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: `${alert.title}\n${alert.body}`, ...alert }), signal: AbortSignal.timeout(15_000) })
    : await fetch(url, { method: "POST", headers: { Title: alert.title, Priority: "high", Tags: "warning" }, body: alert.body, signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`webhook answered HTTP ${res.status}`);
}

async function main() {
  const argv = process.argv.slice(2);
  const unit = argv.find(a => !a.startsWith("--") && argv[argv.indexOf(a) - 1] !== "--dir") ?? "geode-hub-backup.service";
  const di = argv.indexOf("--dir"), dir = resolve(di >= 0 ? argv[di + 1] : process.env.HUB_BACKUP_DIR ?? join(homedir(), "hub-backup"));
  let journalTail: string | undefined;
  if (!argv.includes("--no-journal")) {
    try { journalTail = (await promisify(execFile)("journalctl", ["--user", "-u", unit, "-n", "25", "--no-pager", "-o", "cat"], { timeout: 10_000 })).stdout; } catch { /* best effort */ }
  }
  const alert = buildAlert({ unit, host: hostname(), at: new Date().toISOString(), journalTail });
  console.error(`ALERT ${alert.title}\n${alert.body}`);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "last-failure.json"), JSON.stringify(alert, null, 1));
  const url = process.env.HUB_BACKUP_ALERT_WEBHOOK;
  if (!url) { console.error("ALERT no HUB_BACKUP_ALERT_WEBHOOK configured: this alert is only in the journal and last-failure.json"); return; }
  await postWebhook(url, alert, process.env.HUB_BACKUP_ALERT_FORMAT === "json" ? "json" : "text");
  console.error("ALERT webhook delivered");
}
if (import.meta.main) main().catch(e => { console.error(`ALERT delivery FAILED: ${e?.message ?? e}`); process.exit(1); });
