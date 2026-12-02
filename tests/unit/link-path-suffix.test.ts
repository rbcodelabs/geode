import { describe, expect, it } from "vitest";
import { selectLinkCandidates } from "../../src/wiki/link-candidates";
import { resolveFirstLinkpathDest } from "../../src/wiki/link-resolution";

function provider(paths: string[]) {
  const set = new Set(paths);
  const byBasename = new Map<string, string[]>();
  for (const path of [...paths].sort()) {
    const name = path.slice(path.lastIndexOf("/") + 1);
    for (const key of [name.replace(/\.md$/, "").toLowerCase(), name.toLowerCase()]) {
      byBasename.set(key, [...(byBasename.get(key) ?? []), path]);
    }
  }
  return { getFileByPath: (p: string) => (set.has(p) ? { path: p } : null), byBasename, byAlias: new Map<string, string[]>() };
}

describe("path-suffix wikilink resolution (desktop-compatibility)", () => {
  const files = ["a/sub/note.md", "b/other/note.md", "note.md", "x/deep/a/sub/note.md", "Source.md"];
  const p = provider(files);
  it("resolves [[sub/note]] to the file whose path ends with it", () => {
    expect(resolveFirstLinkpathDest("sub/note", "Source.md", p)).toEqual({ path: "a/sub/note.md" });
  });
  it("reports the suffix stage", () => {
    expect(selectLinkCandidates("sub/note", "Source.md", p, "desktop-compatibility"))
      .toEqual({ candidates: ["a/sub/note.md"], stage: "suffix" });
  });
  it("is case-insensitive and accepts an explicit extension", () => {
    expect(resolveFirstLinkpathDest("SUB/Note.md", "Source.md", p)).toEqual({ path: "a/sub/note.md" });
  });
  it("prefers the shortest path among multiple suffix matches", () => {
    expect(resolveFirstLinkpathDest("a/sub/note", "Source.md", p)).toEqual({ path: "a/sub/note.md" });
  });
  it("requires segment alignment and leaves unmatched targets unresolved", () => {
    expect(resolveFirstLinkpathDest("ub/note", "Source.md", p)).toBeNull();
    expect(resolveFirstLinkpathDest("sub/missing", "Source.md", p)).toBeNull();
  });
  it("still prefers exact and source-relative matches over a suffix match", () => {
    expect(resolveFirstLinkpathDest("a/sub/note", "Source.md", provider([...files, "a/sub/note.md"]))).toEqual({ path: "a/sub/note.md" });
    const rel = provider(["m/sub/note.md", "m/Source.md", "z/sub/note.md"]);
    expect(resolveFirstLinkpathDest("sub/note", "m/Source.md", rel)).toEqual({ path: "m/sub/note.md" });
  });
  it("is not applied under the agent-strict policy", () => {
    expect(selectLinkCandidates("sub/note", "Source.md", p, "agent-strict").candidates).toEqual([]);
  });
});
