// Live Preview visual check: renders fixtures in headless Chromium (no Electron
// needed), asserts layout GEOMETRY (not just "looks ok"), and writes screenshots
// to $OUT (default /tmp/geode-visual) for human review in light and dark.
//
//   node scripts/visual/check.mjs          # CHROME=/path/to/chrome if playwright's isn't installed
//
// Frontmatter, tables, mermaid, math CSS and vault-resolved images need the real
// app and are NOT covered here.
import { build } from "esbuild";
import { chromium } from "@playwright/test";
import fs from "node:fs";

const out = process.env.OUT ?? "/tmp/geode-visual";
fs.mkdirSync(out, { recursive: true });
await build({
  entryPoints: ["scripts/visual/entry.ts"], bundle: true, outfile: `${out}/bundle.js`,
  platform: "browser", format: "iife", logLevel: "error",
});
const html = (theme) => `<!doctype html><html><head><link rel="stylesheet" href="file://${process.cwd()}/styles/app.css"></head><body class="theme-${theme}"><script src="file://${out}/bundle.js"></script></body></html>`;

const LONG = "word ".repeat(60).trim();
const FIXTURE = `# Heading 1

Paragraph text that starts at the text column.

## Heading 2

- Short bullet
- Long bullet ${LONG}
  - Nested long ${LONG}
1. Ordered long ${LONG}
- [ ] Task long ${LONG}

\`\`\`ts
const x = 1;
\`\`\`

> quote
`;

const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined });
const failures = [];
const expect = (ok, msg) => { if (!ok) failures.push(msg); console.log(`${ok ? "PASS" : "FAIL"}  ${msg}`); };

for (const theme of ["light", "dark"]) {
  const page = await browser.newPage({ viewport: { width: 900, height: 1400 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  fs.writeFileSync(`${out}/index.html`, html(theme));
  await page.goto(`file://${out}/index.html`);
  await page.evaluate((t) => window.mount(t), FIXTURE);
  await page.waitForTimeout(500);

  const m = await page.evaluate(() => {
    const left = (el) => { const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) { if (n.textContent.trim()) { const r = document.createRange(); r.selectNodeContents(n); return r.getClientRects()[0].left; } } return null; };
    const lines = [...document.querySelectorAll(".cm-line")];
    const find = (re) => lines.find((l) => re.test(l.textContent));
    // first text left and, for wrapped lines, every visual line's left edge
    const wrapLefts = (el) => { const out = new Set(); const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) { if (!n.textContent.trim()) continue; const r = document.createRange(); r.selectNodeContents(n); for (const q of r.getClientRects()) out.add(Math.round(q.left)); } return [...out]; };
    const bullet = document.querySelector(".cm-live-bullet");
    const task = document.querySelector(".cm-live-list-line input[type=checkbox], .cm-live-list-line .cm-task-checkbox");
    const cb = find(/Task long/);
    return {
      h1: left(find(/^Heading 1/)), p: left(find(/^Paragraph/)), h2: left(find(/^Heading 2/)),
      bulletGlyph: bullet?.getBoundingClientRect().left ?? null,
      ordered: left(find(/Ordered long/)),
      checkbox: cb?.querySelector("input")?.getBoundingClientRect().left ?? null,
      longBulletLefts: wrapLefts(find(/Long bullet/)),
      nestedLefts: wrapLefts(find(/Nested long/)),
      orderedLefts: wrapLefts(find(/Ordered long/)),
      taskLefts: wrapLefts(cb),
      codeBox: find(/const x/)?.getBoundingClientRect().left ?? null,
      quoteBox: find(/quote/)?.getBoundingClientRect().left ?? null,
      codeGap: (() => {
        const ls = [...document.querySelectorAll(".cm-live-codeblock")];
        if (ls.length < 3) return null;
        const textLine = ls.find((l) => /const x/.test(l.textContent));
        return { top: textLine.getBoundingClientRect().top - ls[0].getBoundingClientRect().top, bottom: ls[ls.length - 1].getBoundingClientRect().bottom - textLine.getBoundingClientRect().bottom };
      })(),
    };
  });
  const near = (a, b, tol = 1.5) => a != null && b != null && Math.abs(a - b) <= tol;
  const t = `[${theme}]`;
  expect(near(m.h1, m.p) && near(m.h2, m.p), `${t} headings and paragraphs share a left edge (${m.h1?.toFixed(1)}/${m.h2?.toFixed(1)}/${m.p?.toFixed(1)})`);
  const col = (a) => a[a.length - 1];
  expect(near(col(m.longBulletLefts), col(m.orderedLefts)) && near(col(m.longBulletLefts), col(m.taskLefts)), `${t} bullet, ordered and task text share one column (${col(m.longBulletLefts)}/${col(m.orderedLefts)}/${col(m.taskLefts)})`);
  expect(Math.abs(col(m.nestedLefts) - col(m.longBulletLefts) - 24) <= 4, `${t} nested list steps in ~1.5em (${col(m.nestedLefts) - col(m.longBulletLefts)}px)`);
  expect(near(m.codeBox, m.p) && near(m.quoteBox, m.p), `${t} code box and quote bar sit on the text column (${m.codeBox}/${m.quoteBox} vs ${m.p?.toFixed(1)})`);
  expect(m.codeGap && m.codeGap.top <= 20 && m.codeGap.bottom <= 20, `${t} code block padding is tight (top ${m.codeGap?.top.toFixed(1)}px, bottom ${m.codeGap?.bottom.toFixed(1)}px)`);
  expect(near(m.bulletGlyph, m.p, 4), `${t} top-level bullet glyph sits on the text column (${m.bulletGlyph?.toFixed(1)} vs ${m.p?.toFixed(1)})`);
  expect(near(m.ordered, m.p) || (m.orderedLefts.length && near(Math.min(...m.orderedLefts), m.p)), `${t} ordered marker sits on the text column (${Math.min(...m.orderedLefts)} vs ${m.p?.toFixed(1)})`);
  for (const [name, lefts] of [["bullet", m.longBulletLefts], ["nested bullet", m.nestedLefts], ["ordered", m.orderedLefts]]) {
    // lefts holds the marker column + the text column; wrapped lines must all land on the text column
    const textCol = lefts[lefts.length - 1];
    const cont = lefts.filter((l) => l > Math.min(...lefts) + 3);
    expect(cont.length >= 1 && cont.every((l) => Math.abs(l - textCol) <= 1.5), `${t} wrapped ${name} lines hang on one text column (${lefts.join(",")})`);
  }
  expect(m.taskLefts.slice(1).every((l) => Math.abs(l - m.taskLefts[m.taskLefts.length - 1]) <= 1.5), `${t} wrapped task lines hang on one text column (${m.taskLefts.join(",")})`);
  // Copy button: present, copies the block body, and doesn't flip the block into raw editing.
  await page.evaluate(() => { window.__copied = null; Object.defineProperty(navigator, "clipboard", { value: { writeText: (t) => { window.__copied = t; return Promise.resolve(); } }, configurable: true }); });
  const btn = page.locator(".cm-codeblock-copy");
  expect((await btn.count()) === 1, `${t} code block shows one copy button`);
  const box = await btn.boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForTimeout(150);
  const copied = await page.evaluate(() => window.__copied);
  expect(copied === "const x = 1;", `${t} copy button copies the code body (${JSON.stringify(copied)})`);
  expect((await page.locator(".cm-codeblock-copy").count()) === 1 && (await page.locator(".cm-codeblock-copy").textContent()) === "Copied", `${t} block stays rendered and button confirms`);
  expect(errors.length === 0, `${t} no page errors ${errors.join(";")}`);
  await page.screenshot({ path: `${out}/fixture-${theme}.png`, fullPage: true });
  await page.close();
}
await browser.close();
console.log(`\nscreenshots: ${out}/fixture-{light,dark}.png`);
if (failures.length) { console.error(`\n${failures.length} check(s) failed`); process.exit(1); }
