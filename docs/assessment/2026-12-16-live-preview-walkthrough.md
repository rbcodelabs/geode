# Live Preview walkthrough — gaps vs. a production Obsidian replacement

Method: sample notes in `docs/samples/live-preview/` (kept out of `test-vault/`, whose note count e2e specs assert on) (01 typography/lists, 02 links/HTML,
03 code/math/mermaid/tables/callouts, 04 stress) rendered through the real `livePreview()`
extension in a headless Chromium harness (stubbed `app`, no Electron — the sandbox lacked GTK libs).
Not verified: frontmatter/properties UI, tables, mermaid, KaTeX CSS, image resolution, embeds,
stress-note performance, and anything needing the full app. Re-run these in a real Electron session.

## Fixed in this pass
- Hanging indent for wrapped list items (incl. nested, ordered, tasks).
- Clickable `<a href>`, bare URLs, `<autolink>`.
- Raw HTML: sanitized block widget, inline kbd/mark/sub/sup/etc., `<br>`, remote `<img>`, hidden comments.
- Real bullet glyphs (•/◦/▪ by depth).
- Task checkbox gap; per-line inline-code background inside fenced code blocks.

## Gaps found (priority order)
**P0 — visibly "not beautiful"**
1. ~~Raw HTML / bullets~~ fixed above (limits: `style` stripped, relative-path `<img>` in blocks dropped, `<details>` split by blank lines).
3. Fenced code: no syntax highlighting (`markdown()` gets no `codeLanguages`); the info string (`ts`) renders as a stray line; fences aren't styled as a block with a language label/copy button; code in a list item loses the list indent.
4. Bare/aliased links give no title or preview (needs a fetch+cache design decision).

**P1 — fidelity**
5. Custom task statuses (`[/]`, `[-]`) not rendered as checkboxes.
6. Nested blockquotes lose the nested bar; quote paragraph spacing is uneven.
7. Setext underlines (`====`, `----`) stay visible; footnote definitions show raw `[1]:`.
8. `#tags` are not styled/clickable; `\*` escapes show the backslash.
9. Loose-list continuation paragraphs aren't aligned to the item text.

**P2 — verify in the app**
10. Performance on `04 Stress.md` (400 sections); the per-line regex pass in `buildInline` is O(visible lines) per selection change.
11. Table, mermaid, math, callout, embed, image paths (could not exercise in harness).
