/**
 * Allowlist sanitizer for raw HTML blocks shown in Live Preview.
 *
 * Notes are untrusted input (synced, shared, clipped), so raw HTML is parsed
 * into an inert document and rebuilt node by node from an allowlist: unknown
 * elements are unwrapped (children kept), script-like elements are dropped
 * outright, and only a few safe attributes survive. Links are limited to
 * http(s)/mailto, images to http(s)/data:image. No inline event handlers, no
 * `style` attribute (it can fetch URLs and overlay the UI).
 */

const ALLOWED = new Set([
  "a", "abbr", "b", "bdi", "bdo", "blockquote", "br", "caption", "cite", "code", "col", "colgroup",
  "dd", "del", "details", "dfn", "div", "dl", "dt", "em", "figcaption", "figure", "h1", "h2", "h3",
  "h4", "h5", "h6", "hr", "i", "img", "ins", "kbd", "li", "mark", "ol", "p", "pre", "q", "s",
  "samp", "small", "span", "strike", "strong", "sub", "summary", "sup", "table", "tbody", "td",
  "tfoot", "th", "thead", "tr", "u", "ul", "var", "center",
]);
const DROP = new Set([
  "script", "style", "iframe", "object", "embed", "link", "meta", "base", "form", "input", "button",
  "textarea", "select", "svg", "math", "video", "audio", "template", "noscript", "frame", "frameset",
]);
const ATTRS = new Set(["title", "alt", "width", "height", "align", "colspan", "rowspan", "open", "dir", "lang"]);

export function safeUrl(raw: string, kind: "link" | "image"): string | null {
  const value = raw.trim();
  if (/^https?:\/\//i.test(value)) return value;
  if (kind === "link" && /^mailto:/i.test(value)) return value;
  if (kind === "image" && /^data:image\/(png|jpe?g|gif|webp|avif);/i.test(value)) return value;
  return null;
}

function clean(source: Node, into: Node, doc: Document): void {
  for (const child of Array.from(source.childNodes)) {
    if (child.nodeType === Node.TEXT_NODE) {
      into.appendChild(doc.createTextNode(child.textContent ?? ""));
      continue;
    }
    if (child.nodeType !== Node.ELEMENT_NODE) continue;
    const el = child as Element;
    const tag = el.tagName.toLowerCase();
    if (DROP.has(tag)) continue;
    if (!ALLOWED.has(tag)) {
      clean(el, into, doc);
      continue;
    }
    const out = doc.createElement(tag);
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      if (ATTRS.has(name)) out.setAttribute(name, attr.value);
      else if (tag === "a" && name === "href") {
        const href = safeUrl(attr.value, "link");
        if (href) out.setAttribute("data-href", href);
      } else if (tag === "img" && name === "src") {
        const src = safeUrl(attr.value, "image");
        if (src) out.setAttribute("src", src);
      }
    }
    if (tag === "img" && !out.getAttribute("src")) continue;
    clean(el, out, doc);
    into.appendChild(out);
  }
}

/** Parse `html` and return a detached, sanitized element tree. */
export function sanitizeHtml(html: string): HTMLElement {
  const parsed = new DOMParser().parseFromString(html, "text/html");
  const root = document.createElement("div");
  clean(parsed.body, root, document);
  return root;
}
