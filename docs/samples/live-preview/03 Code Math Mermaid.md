# Code, Math, Mermaid

Inline `code` and a block:

```ts
interface Vault { path: string; files: TFile[] }
export async function open(v: Vault): Promise<void> {
  for (const f of v.files) console.log(f.path); // comment
}
```

```python
def fib(n):
    return n if n < 2 else fib(n-1) + fib(n-2)
```

```
no language fence
```

~~~bash
echo "tilde fence"
~~~

    indented code block

## Math

$$
\int_0^\infty e^{-x^2}\,dx = \frac{\sqrt{\pi}}{2}
$$

Inline $\sum_{i=1}^n i = \frac{n(n+1)}{2}$ works.

## Mermaid

```mermaid
graph TD
  A[Start] --> B{Ok?}
  B -- yes --> C[Ship]
  B -- no --> D[Fix]
  D --> B
```

## Table

| Left | Center | Right |
|:-----|:------:|------:|
| a | **b** | `c` |
| long cell text that wraps in the table cell when narrow | [[Welcome]] | 3 |

## Callouts

> [!note] A note
> Body text of the note with **bold**.

> [!warning]- Collapsed warning
> Hidden body.

> [!tip] Tip with list
> - one
> - two long item long item long item long item long item long item long item long item long item long item

> [!quote]
> No title callout.

## Comments and highlights
%%Obsidian comment hidden in preview%%
Text with ==highlight== and %%inline comment%% in it.
