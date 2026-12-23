import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { css } from "@codemirror/lang-css";
import { html } from "@codemirror/lang-html";
import { javascript } from "@codemirror/lang-javascript";
import { HighlightStyle, LanguageDescription, syntaxHighlighting } from "@codemirror/language";
import type { Extension } from "@codemirror/state";
import { tags, classHighlighter } from "@lezer/highlight";
import type { MarkdownExtension } from "@lezer/markdown";

/**
 * Languages highlighted inside fenced code blocks. Only grammars that are
 * already part of the bundle (no per-language lazy chunks in the single-file
 * renderer build); other fences render as plain monospace.
 */
const codeLanguages = [
  LanguageDescription.of({ name: "JavaScript", alias: ["js", "jsx", "mjs", "cjs", "json", "json5"], support: javascript({ jsx: true }) }),
  LanguageDescription.of({ name: "TypeScript", alias: ["ts", "tsx", "typescript"], support: javascript({ jsx: true, typescript: true }) }),
  LanguageDescription.of({ name: "CSS", alias: ["css"], support: css() }),
  LanguageDescription.of({ name: "HTML", alias: ["html", "xml", "svg"], support: html() }),
];

const mdHighlight = HighlightStyle.define([
  { tag: tags.heading1, class: "cm-header-1" },
  { tag: tags.heading2, class: "cm-header-2" },
  { tag: tags.heading3, class: "cm-header-3" },
  { tag: tags.heading4, class: "cm-header-4" },
  { tag: tags.heading5, class: "cm-header-5" },
  { tag: tags.heading6, class: "cm-header-6" },
  { tag: tags.strong, class: "cm-strong" },
  { tag: tags.emphasis, class: "cm-em" },
  { tag: tags.strikethrough, class: "cm-strikethrough" },
  { tag: tags.link, class: "cm-link" },
  { tag: tags.url, class: "cm-url" },
  { tag: tags.monospace, class: "cm-inline-code" },
  { tag: tags.quote, class: "cm-quote" },
  { tag: tags.list, class: "cm-list" },
  { tag: tags.meta, class: "cm-meta" },
  { tag: tags.comment, class: "cm-comment" },
]);


/**
 * The editor's Markdown language + highlighting. Shared by MarkdownView and the
 * visual check harness (scripts/visual) so both always render with the same
 * class mapping.
 */
export function markdownLanguageSupport(extensions: MarkdownExtension[] = []): Extension {
  return [
    markdown({ base: markdownLanguage, extensions, codeLanguages }),
    syntaxHighlighting(mdHighlight),
    syntaxHighlighting(classHighlighter),
  ];
}
