import { describe, expect, it } from "vitest";
import { bootIdsDiffer, currentBootId, windowsBootId } from "../../src/sync-node/store-lock";

describe("windows boot id", () => {
  it("derives the same id for the same boot despite ms-level jitter", () => {
    const a = windowsBootId(1_000_000_000_000, 3600);
    const b = windowsBootId(1_000_000_000_037, 3600.02);
    expect(bootIdsDiffer(a, b)).toBe(false);
  });

  it("detects a reboot (boot time moved by more than the tolerance)", () => {
    const before = windowsBootId(1_000_000_000_000, 7200);
    const after = windowsBootId(1_000_000_000_000 + 3_600_000, 60);
    expect(bootIdsDiffer(before, after)).toBe(true);
  });

  it("ignores small clock adjustments (NTP step, sleep)", () => {
    const a = windowsBootId(1_000_000_000_000, 5000);
    const b = windowsBootId(1_000_000_000_000 + 90_000, 5000);
    expect(bootIdsDiffer(a, b)).toBe(false);
  });
});

describe("bootIdsDiffer", () => {
  it("never claims a different boot when either side is unknown", () => {
    expect(bootIdsDiffer("unknown", "abc")).toBe(false);
    expect(bootIdsDiffer("abc", "unknown")).toBe(false);
  });
  it("compares non-windows ids for equality", () => {
    expect(bootIdsDiffer("abc", "abc")).toBe(false);
    expect(bootIdsDiffer("abc", "def")).toBe(true);
  });
  it("treats a malformed windows id as not provably different", () => {
    expect(bootIdsDiffer("win:abc", "win:123")).toBe(false);
  });
});

describe("currentBootId", () => {
  it("is stable within a process and never empty", () => {
    expect(currentBootId()).toBe(currentBootId());
    expect(currentBootId().length).toBeGreaterThan(0);
  });
});
