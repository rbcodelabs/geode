---
title: Typography and Lists
tags: [showcase, live-preview]
aliases: [Typography]
status: draft
---

# Heading 1 — Typography and Lists

A paragraph with **bold**, *italic*, ***bold italic***, ~~strikethrough~~, ==highlight==, `inline code`, and a footnote.[^1] Also H~2~O and x^2^ for sub/superscript, an escaped \*asterisk\*, and an emoji 🎉 plus CJK 日本語のテキスト.

## Heading 2
### Heading 3
#### Heading 4
##### Heading 5
###### Heading 6

Setext Heading
==============

Another Setext
--------------

---

## Bullets that wrap

- Short bullet
- This is a deliberately long bullet whose text must wrap onto several visual lines in the editor so that we can verify the wrapped continuation lines hang under the first character of the text rather than sliding back underneath the bullet marker itself. It should look like a proper document.
  - A nested bullet that is also long enough to wrap across multiple lines, because nested hanging indents are where most editors get the arithmetic wrong, especially with tabs and mixed indentation.
    - Third level, again long enough to wrap: lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt ut labore et dolore magna aliqua.
- * Different marker style
+ Plus marker that is also long and wraps wraps wraps wraps wraps wraps wraps wraps wraps wraps wraps wraps wraps wraps wraps wraps wraps.

## Ordered lists

1. First item
2. Second item that is long enough to wrap onto another line, to check that the hanging indent accounts for the wider "2. " marker and still lines up with the text above and below.
   1. Nested ordered
   2. Another nested
10. Tenth item with a two-digit marker, still long enough to wrap around the edge of the editor pane and demonstrate alignment.

## Tasks

- [ ] Open task
- [x] Completed task
- [ ] A long open task with enough words to wrap onto a second line so we can see whether the continuation lines up with the task text or with the checkbox, which matters for readability.
  - [x] Nested done
  - [ ] Nested open
- [/] Custom status (in progress)
- [-] Cancelled

## Loose list with paragraphs

- Item one has a paragraph.

  And a second paragraph inside the same item that should be indented to match.

- Item two has a code block:

  ```js
  console.log("inside a list");
  ```

## Blockquotes

> A simple quote that goes on for a while so that it wraps onto a second line and we can look at the left border treatment and the spacing between the quote text and the bar.
>
> > Nested quote
> > with two lines

## Definition-ish and line breaks

Line one with two trailing spaces  
Line two directly after.

A very long unbroken word: Pneumonoultramicroscopicsilicovolcanoconiosis_Pneumonoultramicroscopicsilicovolcanoconiosis_Pneumonoultramicroscopicsilicovolcanoconiosis_Pneumonoultramicroscopicsilicovolcanoconiosis

[^1]: The footnote text, which may itself wrap across lines if it is long enough to need it.
