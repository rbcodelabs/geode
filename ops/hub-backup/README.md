# Geode hub backup (`ops/hub-backup`)

Weekly full + daily differential backup of the Geode hub store (`~/.geode/sync-store/personal`) to encrypted Google Drive
(`hubcrypt:` rclone remote). Runs on `claude-box` as a systemd **user** timer. Design notes are at the top of `backup.ts`.

| File | Purpose |
|---|---|
| `backup.ts` | the job: archive, upload, size-check, retention |
| `lib.ts` | free-space guard and staging sweep (pure, unit-tested) |
| `alert.ts` | `OnFailure=` handler: journal, `last-failure.json`, optional webhook |
| `restore.ts`, `verify-store.ts` | restore / verify tools (unchanged) |
| `config.example.json` | `~/hub-backup/config.json` |
| `systemd/` | `geode-hub-backup.{service,timer}` and `geode-hub-backup-alert.service` |

## Safety rails (added after the 2026-11-20 incident)

On 2026-11-20 the root disk filled while the weekly full was being tarred (`gzip: No space left on device`). The run left its
8.4 GB partial archive in staging, every daily run then retried a full and failed too (nothing newer than 11-12 was backed up
until 11-26), and nobody was told.

1. **Free-space guard.** Before creating anything, the run needs `minFreeFactor` (default 1.5) x the previous full archive's
   size free on the staging disk, or `minFreeBytes` (default 16 GiB) if there is no previous full. Otherwise it logs
   `ERROR REFUSING TO RUN ...` with the numbers and exits 1. It applies to full and differential runs alike (a differential is
   small, but a nearly full disk is exactly when an alert is wanted); lower `minFreeFactor` in `config.json` to relax it.
2. **Cleanup.** The run's work dir is removed on every exit path: `die()`, a thrown error, SIGTERM/SIGINT (systemd stop or
   `TimeoutStartSec`). At the start of each run, while holding the lock, leftover `hub-<UTC>-full|diff` dirs in staging (from
   SIGKILL/OOM/power loss) are swept. Other entries in staging are never touched.
3. **Alert.** `geode-hub-backup.service` has `OnFailure=geode-hub-backup-alert.service`, which runs `alert.ts`: it logs
   `ALERT ...` to the journal, writes `~/hub-backup/last-failure.json`, and POSTs to a webhook if one is configured in
   `~/hub-backup/alert.env` (not in git; it is a secret URL):

   ```
   HUB_BACKUP_ALERT_WEBHOOK=https://ntfy.sh/your-topic
   HUB_BACKUP_ALERT_FORMAT=text      # or json (Slack-style {"text": ...})
   ```

   Without a webhook the alert is journal + file only, so configure one to be actually told.

## Deploy (the PR does not change the live job; do this after merging)

`backup.ts` now imports `./lib.ts`, so copy **all three** files together:

```sh
cp ops/hub-backup/{backup,lib,alert}.ts ~/hub-backup/
cp ops/hub-backup/systemd/*.service ~/.config/systemd/user/
systemctl --user daemon-reload
node ~/hub-backup/backup.ts --dry-run-retention   # optional smoke test; takes the same lock as the timer
```

## Tests

No dependencies; Node 24 (runs `.ts` natively) and GNU tar (Linux) are needed:

```sh
node --test ops/hub-backup/test/*.test.ts
```

`backup.test.ts` runs the real `backup.ts` against a throwaway store with a local-directory rclone stand-in
(`test/stub-rclone.ts`): baseline upload, guard refusal (with and without history), cleanup after a failed upload and after
SIGTERM, and the startup sweep.
