# Links and HTML

## Wikilinks
- [[Welcome]] plain
- [[Welcome|aliased link]]
- [[Welcome#Heading]] with heading
- [[Does Not Exist]] unresolved
- [[01 Typography and Lists#Bullets that wrap|jump to section]]
- Block ref [[01 Typography and Lists#^abc]]

## Markdown links
- [Obsidian](https://obsidian.md)
- [With title](https://example.com "Example title")
- [Relative](<../Welcome.md>)
- [mailto](mailto:test@example.com)
- Autolink <https://example.com/autolink>
- Bare https://github.com/rbcodelabs/geode/pull/123 in a sentence, followed by more words to wrap the line a bit further along.
- Reference style [ref link][r1]

[r1]: https://example.com/ref

## Raw HTML links
- <a href="https://example.com/raw">Raw anchor with label</a> in a bullet that keeps going long enough to wrap onto another line to check hanging indent works with HTML too.
- <a href="https://news.ycombinator.com/item?id=1"></a> empty anchor
- <a href="https://example.com" target="_blank" rel="noopener"><b>Bold</b> label with attrs</a>

## Raw HTML blocks

<div style="padding:12px;border:1px solid #888;border-radius:8px">
  <strong>Inline HTML block</strong> with <em>emphasis</em> and a <a href="https://example.com/in-block">link in a block</a>.
</div>

<details>
<summary>Click to expand</summary>

Hidden **markdown** content inside details.

</details>

<kbd>Ctrl</kbd> + <kbd>K</kbd>, <mark>mark</mark>, <sub>sub</sub>, <sup>sup</sup>, <br> break<br>here.

<img src="../geode-logo.png" width="120" alt="raw img">

<!-- an html comment that should not show -->

## Images
![Logo](../geode-logo.png)
![[geode-logo.png|200]]
![Remote](https://placehold.co/300x100.png)

## Embeds
![[Welcome]]

## Tags and inline
#tag #nested/tag and a mid-sentence #hashtag. Math $E=mc^2$ inline.
