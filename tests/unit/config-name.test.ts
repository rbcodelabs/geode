import * as path from "node:path";
import { describe, expect, it } from "vitest";
import { configFileName, configFilePath } from "../../src/main/config-name";

const RECONCILE_KEY = `device-reconcile:${encodeURIComponent("C:\\Users\\RUNNER~1\\AppData\\Local\\Temp\\My Vault")}`;

describe("configFileName on macOS / Linux", () => {
  it.each(["darwin", "linux"] as const)("keeps the literal name on %s (no migration of existing vaults)", (platform) => {
    expect(configFileName(RECONCILE_KEY, platform)).toBe(`${RECONCILE_KEY}.json`);
    expect(configFileName("app", platform)).toBe("app.json");
    expect(configFileName("a:b*c?d", platform)).toBe("a:b*c?d.json");
  });
});

describe("configFileName on Windows", () => {
  const win = (name: string) => configFileName(name, "win32");

  it("leaves ordinary names unchanged", () => {
    expect(win("app")).toBe("app.json");
    expect(win("daily-notes")).toBe("daily-notes.json");
  });

  it("removes the colon from the reconcile key and keeps the result legal", () => {
    const mapped = win(RECONCILE_KEY);
    expect(mapped).not.toContain(":");
    expect(mapped.startsWith("device-reconcile%3A")).toBe(true);
    expect(mapped).not.toMatch(/[:*?"<>|]/);
  });

  it("encodes every Windows-illegal character", () => {
    for (const ch of [":", "*", "?", '"', "<", ">", "|"]) expect(win(`a${ch}b`)).toBe(`a%${ch.charCodeAt(0).toString(16).toUpperCase()}b.json`);
    expect(win("a\u0001b")).toBe("a%01b.json");
  });

  it("encodes trailing dots and spaces, which Windows would silently strip", () => {
    expect(win("note.")).toBe("note%2E.json");
    expect(win("note ")).toBe("note%20.json");
    expect(win("a. .")).toBe("a%2E%20%2E.json");
  });

  it("defuses reserved device names, with or without an extension", () => {
    for (const name of ["CON", "nul", "Aux", "COM1", "lpt9", "con.txt"]) {
      const mapped = win(name);
      expect(mapped.toLowerCase()).not.toMatch(/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/);
    }
    expect(win("CON")).toBe("%43ON.json");
    expect(win("console")).toBe("console.json"); // not reserved
  });

  it("is injective: distinct keys never share a file", () => {
    const keys = ["a:b", "a%3Ab", "a%253Ab", "a b", "a%20b", "a.", "a%2E", "CON", "%43ON", "x|y", "x%7Cy", "", "%", "%25"];
    const mapped = keys.map(win);
    expect(new Set(mapped).size).toBe(keys.length);
  });

  it("cannot be used to reach another file via an alternate data stream", () => {
    expect(win("policy.json:x")).not.toContain(":");
    expect(win("policy.json:x")).not.toBe("policy.json");
    expect(win("policy:")).not.toBe("policy.json");
  });

  it("keeps path separators meaningful so containment and policy guards still see the real target", () => {
    expect(win("sub/dir:x")).toBe("sub/dir%3Ax.json");
    expect(win("..\\..\\x")).toBe("..\\..\\x.json");
  });
});

describe("configFilePath", () => {
  it("joins under <vault>/.geode with the mapped name", () => {
    expect(configFilePath("/v", "a:b", "win32")).toBe(path.join("/v", ".geode", "a%3Ab.json"));
    expect(configFilePath("/v", "a:b", "linux")).toBe(path.join("/v", ".geode", "a:b.json"));
  });
});
