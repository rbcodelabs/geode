// Visual-check harness entry: mounts the real livePreview() + the app's real
// Markdown language/highlight config in a bare page. Bundled by check.mjs.
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { livePreview } from "../../src/renderer/markdown/live-preview";
import { markdownLanguageSupport } from "../../src/renderer/markdown/editor-language";

const app: any = new Proxy({}, {
  get: (_t, k) =>
    k === "vault" ? { getAbstractFileByPath: () => null, adapter: {}, on() {} }
    : k === "workspace" ? { getLeavesOfType: () => [], getActiveFile: () => null, on() {}, off() {}, trigger() {} }
    : k === "metadataCache" ? { getFirstLinkpathDest: () => null, on() {}, getFileCache: () => null }
    : () => null,
});

(window as any).mount = (text: string, cursorAtEnd = true) => {
  document.body.innerHTML = '<div class="workspace"><div class="markdown-source-view" id="host" style="width:760px;margin:0 auto"></div></div>';
  new EditorView({
    parent: document.getElementById("host")!,
    state: EditorState.create({
      doc: text,
      selection: { anchor: cursorAtEnd ? text.length : 0 },
      extensions: [markdownLanguageSupport(), EditorView.lineWrapping, livePreview(app, () => "x.md")],
    }),
  });
};
