# Paper Reader JSON contract (paper-reader/v1)

Write exactly one JSON file per paper. The Host validates it through
`paper_reader_publish`; an invalid file is rejected with a path and reason.

## Alignment invariant

Every **prose sentence** is one object with a stable `id`, one `en` source
sentence, and exactly one `zh` string for that same sentence. The Chinese string
may contain one or more Chinese sentences when that reads more naturally, but the
number of `en`/`zh` pairs must stay identical. Do not merge English sentences or
reorder pairs. Headings are also paired `en`/`zh` objects. Figures, tables, and
equations are untranslated and therefore never contain a `zh` field.

## Authoring pipeline

The skill authors a skeleton first and produces the final document through the
chunked pipeline in [`translation-pipeline.md`](translation-pipeline.md). In the
skeleton, `zh` fields and section/sentence ids may be omitted; the prepare script
assigns deterministic ids, and the merge script writes the complete document.
The document that is passed to `paper_reader_publish` must still satisfy every
rule below: one `en`/`zh` pair per prose sentence, paired headings, and no `zh`
field inside a figure, table, or equation.

## Root

```json
{
  "schemaVersion": 1,
  "id": "lowercase-kebab-id",
  "title": { "en": "Paper title", "zh": "论文标题" },
  "subtitle": { "en": "Optional deck", "zh": "可选的副标题" },
  "authors": ["Author One", "Author Two"],
  "venue": "NeurIPS 2024",
  "year": 2024,
  "source": {
    "file": "paper.pdf",
    "url": "https://arxiv.org/abs/0000.00000",
    "note": "Optional source note"
  },
  "sourcePdf": "paper.pdf",
  "demo": false,
  "sections": [
    {
      "id": "abstract",
      "heading": { "en": "Abstract", "zh": "摘要" },
      "blocks": [
        {
          "kind": "paragraph",
          "sentences": [
            { "id": "abstract-p1-s1", "en": "The opening sentence.", "zh": "开篇句。" }
          ]
        }
      ]
    }
  ]
}
```

Required root fields: `schemaVersion`, `id`, `title`, `sections`. `subtitle`,
`authors`, `venue`, `year`, `source`, `sourcePdf`, and `demo` are optional.
`title`, `subtitle`, and every heading must have both `en` and `zh`. `authors`
is an array of display strings. `source.url` must be an absolute `http(s)` URL.
`sourcePdf` is a `.pdf` path, relative to the JSON file or absolute, and switches
the reader to the original-PDF layout. Field names are fixed: unknown fields are
rejected.

The Host writes the canonical `pdf` block and each sentence's `source` rectangle
list. Do not author those fields; they are generated during publishing. A
PDF-backed edition needs Poppler (`pdftotext` and `pdftoppm`), may use at most
100 pages, and accepts source PDFs up to 80 MiB.

## Sections

```json
{
  "id": "introduction",
  "heading": { "en": "1 Introduction", "zh": "1 引言" },
  "blocks": []
}
```

A section needs a unique lowercase kebab-case `id`, a paired `heading`, and at
least one block. A paper needs at least one prose sentence in total. Use one
section per numbered heading or named division, plus `abstract` and one per
appendix or appendix subsection that has prose.

## Paragraph block

```json
{
  "kind": "paragraph",
  "sentences": [
    {
      "id": "intro-p1-s1",
      "en": "The full source sentence.",
      "zh": "与上一句一一对应的完整中文译文。"
    }
  ]
}
```

- `id` is globally unique in the paper. Use `<section>-p<paragraph>-s<sentence>`
  or an equally stable pattern; lowercase letters, digits, `.`, `_`, and `-`.
- One source sentence per object. Split an English paragraph at real sentence
  boundaries. Do not translate a whole paragraph into one string. Write one `zh`
  string per `en` sentence; the Chinese string may contain more than one Chinese
  sentence, but the pair count must stay identical.
- Preserve citations (`[13]`), numbers, units, model names, code identifiers,
  inline formulas, and symbols. Do not translate author names, LaTeX commands,
  URLs, or DOIs.
- `en` is plain text used for PDF sentence matching; never add Markdown or
  LaTeX markers to it. `zh` may contain Markdown and LaTeX: `**bold**`,
  `*italic*`, `` `inline code` ``, `$inline math$`, and `$$display math$$`.
  Use LaTeX for formulas and symbols instead of a broken glyph sequence. The
  reader renders the Chinese with Markdown and KaTeX.
- Do not include bibliography entries, references, acknowledgements, author
  affiliations, running headers/footers, page numbers, or the appendix table of
  contents as prose unless the user explicitly asks for them. Appendix prose is
  in scope and is paired like body prose; pseudocode, display equations, tables,
  and figures remain untranslated blocks.

## Figure block — never translated

```json
{
  "kind": "figure",
  "label": "Figure 1",
  "caption": "Original caption exactly as it appears.",
  "alt": "Short accessible description in the source language.",
  "asset": "figures/figure-1.png"
}
```

- `label` is required; `caption`, `alt`, and `asset` are optional.
- `asset` is a relative path beside the JSON file. PNG, JPEG, WebP, GIF, and SVG
  are accepted. The asset is copied into the library and the HTML UI displays
  the original artwork. It is never translated.
- If a figure cannot be extracted without distorting it, omit `asset`; the UI
  shows an "original figure" placeholder and the caption. Never replace a
  chart with a translated text table.
- Use `pdftoppm`/`pdftotext` from Poppler if useful. A full-page render is
  acceptable when a clean crop is unavailable; name it by figure number.

## Table block — never translated

```json
{
  "kind": "table",
  "label": "Table 2",
  "caption": "Original table caption.",
  "header": ["Model", "BLEU"],
  "rows": [["Transformer (base)", "27.3"], ["Transformer (big)", "28.4"]]
}
```

- `label` is required. Provide either `header` + `rows`, or a preformatted
  `text` block. Do not translate column names, cell values, captions, or notes.
- `header` is an array of strings. `rows` is an array of string arrays; every row
  must have the same number of cells as the header. All cell values are strings.
- Keep source spelling, punctuation, symbols, and numeric notation.

## Equation block — never translated

```json
{
  "kind": "equation",
  "label": "Eq. 1",
  "text": "Attention(Q, K, V) = softmax(QKᵀ / √d_k)V",
  "note": "Optional source note."
}
```

Use this for display equations instead of putting large formulas into prose.
Author `text` as LaTeX inside `$$...$$` when the formula can be reconstructed
faithfully; otherwise keep the original Unicode formula. The reader renders the
math with KaTeX. Inline formulas may stay inside a sentence pair and should use
`$...$` in `zh`. In PDF-backed editions the original page already contains the
equation; the block is optional.

## Generated PDF fields

For a PDF-backed edition, `sourcePdf` is enough. The Host writes a canonical
`pdf` object with page image names and adds an optional `source` array to each
mapped sentence:

```json
{
  "pdf": { "file": "paper.pdf", "pageCount": 1, "pages": [{ "page": 1, "image": "page-1.png", "width": 612, "height": 792 }] },
  "source": [{ "page": 1, "rects": [{ "x": 0.12, "y": 0.24, "w": 0.7, "h": 0.02 }] }]
}
```

All coordinates are normalized to the page. Unmapped sentences keep their
translation but have no `source`; the UI reports that they cannot be paired to the
PDF until the source text is corrected.

## Complete minimal example

```json
{
  "schemaVersion": 1,
  "id": "example-paper",
  "title": { "en": "A Small Example", "zh": "一个小例子" },
  "authors": ["Ada Example"],
  "venue": "Demo Venue",
  "year": 2026,
  "sections": [
    {
      "id": "abstract",
      "heading": { "en": "Abstract", "zh": "摘要" },
      "blocks": [
        {
          "kind": "paragraph",
          "sentences": [
            {
              "id": "abstract-p1-s1",
              "en": "This paper studies a small example.",
              "zh": "本文研究一个小例子。"
            }
          ]
        },
        {
          "kind": "figure",
          "label": "Figure 1",
          "caption": "A small example.",
          "asset": "figure-1.png"
        }
      ]
    }
  ]
}
```

## Publishing

Place the JSON anywhere readable from the Session working directory, for
example `.dsh-paper-reader/<slug>.json`, then call:

```text
paper_reader_publish({ "path": ".dsh-paper-reader/<slug>.json" })
```

The tool returns the library id and counts. Fix every validation error it names
and call it again. Do not hand-write into `$DSH_HOME/paper-reader`.
