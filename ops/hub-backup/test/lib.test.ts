import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { GIB, checkFreeSpace, getFreeBytes, sweepStaging } from "../lib.ts";

test("guard: needs 1.5x the previous full; exactly that much is enough", () => {
  const prev = 14 * GIB, need = Math.ceil(prev * 1.5);
  assert.equal(checkFreeSpace({ freeBytes: need, previousFullBytes: prev, factor: 1.5, fallbackBytes: 1 }).ok, true);
  const short = checkFreeSpace({ freeBytes: need - 1, previousFullBytes: prev, factor: 1.5, fallbackBytes: 1 });
  assert.equal(short.ok, false);
  assert.equal(short.neededBytes, need);
  assert.match(short.message, /NEED 21\.00 GiB/);
  assert.match(short.message, /1\.5x the previous full \(14\.00 GiB\)/);
});

test("guard: with no previous full it uses the fallback, not zero", () => {
  assert.equal(checkFreeSpace({ freeBytes: 15 * GIB, previousFullBytes: null, factor: 1.5, fallbackBytes: 16 * GIB }).ok, false);
  assert.equal(checkFreeSpace({ freeBytes: 16 * GIB, previousFullBytes: null, factor: 1.5, fallbackBytes: 16 * GIB }).ok, true);
  // a manifest that somehow says 0 bytes must not make the guard vacuous
  assert.equal(checkFreeSpace({ freeBytes: 1, previousFullBytes: 0, factor: 1.5, fallbackBytes: 16 * GIB }).ok, false);
});

test("getFreeBytes reports a positive number for a real directory", () => {
  assert.ok(getFreeBytes(tmpdir()) > 0);
});

test("sweepStaging removes only hub-<UTC>-full|diff dirs and reports their size", () => {
  const st = mkdtempSync(join(tmpdir(), "hb-sweep-"));
  try {
    mkdirSync(join(st, "hub-20261120T043922Z-full")); writeFileSync(join(st, "hub-20261120T043922Z-full", "a.tar.gz"), Buffer.alloc(4096));
    mkdirSync(join(st, "hub-20261121T043728Z-diff")); writeFileSync(join(st, "hub-20261121T043728Z-diff", "index.log"), "");
    mkdirSync(join(st, "keep-me")); writeFileSync(join(st, "keep-me", "x"), "x");
    mkdirSync(join(st, "hub-notatimestamp-full")); writeFileSync(join(st, "hub-20261122T000000Z-full.json"), "{}");
    const removed = sweepStaging(st);
    assert.deepEqual(removed.map(r => r.name).sort(), ["hub-20261120T043922Z-full", "hub-20261121T043728Z-diff"]);
    assert.equal(removed.find(r => r.name === "hub-20261120T043922Z-full")!.bytes, 4096);
    for (const kept of ["keep-me", "hub-notatimestamp-full", "hub-20261122T000000Z-full.json"]) assert.ok(existsSync(join(st, kept)), `${kept} must survive`);
  } finally { rmSync(st, { recursive: true, force: true }); }
});
