---
name: paper-reader
description: Read a paper PDF into Paper Reader — extract its prose, figures, and tables, translate every prose sentence (including all appendix prose) into Chinese, keep the two languages sentence-aligned, and publish the bilingual paper for side-by-side reading. Use when the user asks to read, translate, add, or refresh a paper in Paper Reader.
---

# Paper Reader

Build a bilingual edition of a paper for the **Paper Reader** panel in DSH:
English on the left, Chinese on the right, one pair for every prose sentence.
The Host does not extract or translate anything for you — **you** do both, then
publish the validated document.

## Non-negotiable rules

- **Only prose is translated.** Title, subtitle, section headings, abstract, body
  paragraphs, and appendix prose are prose. Titles, subtitles, and headings are
  paired as a whole; abstract, body, and appendix paragraphs are split into
  sentences and kept as one `en`/`zh` pair per sentence. Translate in batches or
  chunks; never merge English sentences, reorder pairs, or omit a pair across
  languages. The `zh` side is one string per `en` sentence and may contain more
  than one Chinese sentence when that reads more naturally.
- **Figures and tables are never translated.** Their captions, labels, axes,
  headers, cells, and notes stay exactly as published. Do not add `zh` fields to
  `figure`, `table`, or `equation` blocks.
- **Appendices are part of the paper.** Translate the prose of every appendix
  (A, B, C, …) and pair every appendix heading. Algorithm listings, pseudocode,
  display math, figures, tables, and data dumps stay in their original form.
  Skip appendices only when the user explicitly asks to.
- **Do not translate or invent references.** Leave out bibliography entries,
  acknowledgements, author affiliations, running headers, page numbers, and the
  appendix table of contents. Include them only if the user explicitly asks.
- **Publish a readable draft early, then complete it.** After the English
  skeleton and the first translation chunk are ready, publish a draft with
  `paper_reader_publish(..., draft: true)` so the user can start reading at the
  front. Fill the remaining sections with progress drafts, and finish with a
  complete publish that contains no pending translations.
- **Keep the author's formatting in the Chinese.** `zh` strings may contain
  Markdown and LaTeX: `**bold**`, `*italic*`, `` `inline code` ``, `$inline
  math$`, and `$$display math$$`. Render formulas, symbols, and variable names
  as LaTeX instead of leaving a broken glyph run or raw LaTeX command outside
  math. The reader renders this with the Host's Markdown/KaTeX pipeline. Never
  add markup to `en`: the Host matches that plain text against the PDF.
- **Do not add sentence IDs to the visible text.** IDs exist only for alignment.
- Preserve citations, numbers, units, model names, code identifiers, inline
  math, symbols, URLs, and DOIs verbatim. Keep author names in their original
  spelling.

## Speed rules

- **Work in chunks, not sentences.** One chunk of 60–100 items is one model turn.
  Never call a tool or start a new reasoning pass for each sentence.
- **Translate the first chunk before the rest.** It contains the title,
  headings, abstract, and opening section; publish it as a draft so the user can
  start reading while the rest is translated.
- **Parallelize in reading-order waves.** Translate the remaining chunks in
  waves of 2–4 with subagents, then publish a progress draft after each wave.
  Workers must write only their own `chunk-NN.zh.json` and must never publish.
- **Reuse before retranslating.** On refresh, pass the previous edition to
  `prepare_translation.py`. Sentences whose `id` and `en` are unchanged skip
  translation entirely; if ids were regenerated, exact-English reuse is used as
  a fallback.
- **Write the skeleton once; merge drafts from the same base and chunks.** Do
  not rewrite the complete paper JSON after every section. Progress drafts are
  cheap because the Host can reuse the rendered PDF (`reusePdf: true`).

## Workflow

### 1. Locate the source

Find the PDF path from the user's message or workspace. A PDF uploaded through
the Paper Reader panel is announced in `$DSH_HOME/paper-reader/inbox/latest.json`;
read that file and use its `path` when the user says they uploaded a paper
without giving a path. A PDF attached in the chat is also a valid path. The
workspace's `uploads/` folder is an additional hand-off location. If several
PDFs are plausible, ask which one. Do not guess the content from the title.

### 2. Extract the text

Use this skill's extractor. The `<skill_resources>` block in the loaded skill
supplies the base directory; use it as `<skill-dir>`:

```bash
python3 "<skill-dir>/scripts/extract_pdf.py" "<paper.pdf>" \
  --out ".dsh-paper-reader/<slug>.source.txt"
```

The output has page markers and a JSON summary. Read it with the normal file
tool. If the extractor says the PDF is scanned, OCR the pages or use vision
before continuing; never invent text. If Poppler is unavailable, use another
available PDF/text extractor, but preserve page boundaries and layout notes.

### 3. Map the paper and write the English skeleton

Before writing JSON, make a compact outline:

- title, subtitle, authors, venue, year, source URL/file
- section headings in order, followed by each appendix heading and sub-heading
- prose paragraphs in each section, including appendix prose
- figure/table/equation blocks and their original labels/captions
- what to omit (references, acknowledgements, running headers, page numbers, and
  the appendix table of contents)

Split each English paragraph into sentences at real sentence boundaries
(periods, question marks, exclamation marks, and sentence-ending abbreviations).
Keep citations and symbols attached to their sentence.

Write `.dsh-paper-reader/<slug>.skeleton.json` with **English only**. It is not
the final document and is not published:

- `schemaVersion`, `id`, `title.en`, `sections`
- each section's `id` and `heading.en`
- `paragraph` blocks with `sentences[].en`
- `figure`, `table`, and `equation` blocks, untranslated
- `sourcePdf` when the PDF edition is wanted

For a new paper, do not include `zh` yet. When refreshing, start from the
previous final JSON and keep its `zh` and ids; section 11 explains how to make
the old edition available for reuse. IDs are optional for a new paper: the
prepare script assigns deterministic `<section-id>-p<block>-s<sentence>` and
`section-<n>` ids when they are missing. Keep existing section and sentence ids
when refreshing an edition, because translation reuse and PDF anchors depend on
them. Never include the Host-generated `pdf`, `source`, `createdAt`,
`updatedAt`, `sentenceCount`, or `blockCount` fields.

Keep this pass English-only and fast. Do not start translating while mapping.

### 4. Prepare translation chunks

Run the bundled preparation script:

```bash
python3 "<skill-dir>/scripts/prepare_translation.py"   --paper ".dsh-paper-reader/<slug>.skeleton.json"   --out-dir ".dsh-paper-reader/<slug>.translation"   --chunk-size 80
```

On a refresh, add the previous edition so unchanged sentences reuse their
translations:

```bash
python3 "<skill-dir>/scripts/prepare_translation.py"   --paper ".dsh-paper-reader/<slug>.skeleton.json"   --out-dir ".dsh-paper-reader/<slug>.translation"   --chunk-size 80   --previous-id "<paper-id>"
```

`--previous-id "<paper-id>"` reads `$DSH_HOME/paper-reader/<paper-id>.json`
(falling back to `~/.dsh/paper-reader`). You may pass `--previous <path>` for a
saved old edition instead. For a paper with many domain terms, optionally write
a `{"source term": "中文术语"}` glossary and add `--glossary <path>`.

Read the JSON manifest it prints:

- `missing == 0`: every item is already translated (reused or prefilled); skip to
  merge.
- `chunkCount > 0`: translate `chunk-01.json` … `chunk-NN.json`.
- `staleInvalidated > 0`: old translations were dropped because their `en`
  changed; those items are in the chunks.

### 5. Translate chunks (front chunk first, then waves)

**One chunk is the unit of work, not one sentence.** For each chunk, translate
all of its items in one pass.

Translate `chunk-01.json` alone first and write its `chunk-01.zh.json`. Then
run the partial merge and publish the first draft (step 6) before touching the
remaining chunks.

For the remaining chunks, translate in reading-order waves of 2–4. If the
session has a `subagent` tool, start up to four translation workers for the
current wave. Give each a complete, self-contained brief:

```text
You are translating part of a paper for Paper Reader.
Read <chunk path>.
Translate every items[].en into simplified Chinese.
Write one JSON object mapping each items[].key to its Chinese string to
<outputPath>. Every key needs exactly one non-empty string; no English source,
no commentary, no extra keys.
Use paperTitle, section, previous, next, and glossary only as context.
Preserve citations, numbers, units, formulas, code identifiers, names, URLs,
and DOIs. Format the Chinese with Markdown/LaTeX: **bold**, *italic*, `code`,
$inline math$, $$display math$$. Do not add markup to the English keys. Do not
publish, do not edit the paper, and do not touch other chunks.
Report the output path and the number of keys written.
```

If the subagent interface supports `reasoning_effort`, use a low/translation-
oriented setting for pure translation rather than a high reasoning budget.

If subagents are unavailable, translate the chunks sequentially, one complete
chunk per pass. Do not fall back to one tool call per sentence. Wait for every
worker in a wave to finish before republishing; if one fails, translate its
chunk directly or restart that worker. See
[`references/translation-pipeline.md`](references/translation-pipeline.md) for
the exact chunk/output format, worker brief, and draft cadence.

### 6. Publish drafts, then merge and audit

**First draft after chunk 1.** Before publishing, make sure the skeleton and
`base.json` carry the uploaded PDF in `sourcePdf` (step 7); the first draft is
what attaches and maps the original PDF. Merge the base plus whatever
translations exist and write a draft. `--partial` turns every still-missing key
into the pending placeholder and records translation progress:

```bash
python3 "<skill-dir>/scripts/merge_translations.py"   --base ".dsh-paper-reader/<slug>.translation/base.json"   --chunks-dir ".dsh-paper-reader/<slug>.translation"   --out ".dsh-paper-reader/<slug>.draft.json"   --partial
```

```text
paper_reader_publish({ "path": ".dsh-paper-reader/<slug>.draft.json", "draft": true })
```

The first draft renders the PDF pages and maps every English sentence, so the
reader has the original PDF plus the translated front immediately. Tell the user
they can start reading; later chunks fill in automatically.

**Progress drafts after each remaining wave.** Rerun the partial merge to the
same draft path and republish with the existing pages:

```text
paper_reader_publish({ "path": ".dsh-paper-reader/<slug>.draft.json", "draft": true, "reusePdf": true })
```

`reusePdf: true` keeps the rendered pages and sentence rectangles; it does not
re-render the PDF. The open reader polls the library and fills the pending
sentences within a few seconds.

**Final merge.** After every chunk is translated, run the strict merge:

```bash
python3 "<skill-dir>/scripts/merge_translations.py"   --base ".dsh-paper-reader/<slug>.translation/base.json"   --chunks-dir ".dsh-paper-reader/<slug>.translation"   --out ".dsh-paper-reader/<slug>.json"
```

The strict merge writes no placeholders. If it reports missing keys, fix the
named `chunk-NN.zh.json` files and rerun. It also rejects unknown keys, duplicate
keys, empty translations, and a missing title/heading translation. Spot-check
the title, abstract, one body section, and one appendix for terminology
consistency.

Publish the complete edition last:

```text
paper_reader_publish({ "path": ".dsh-paper-reader/<slug>.json", "reusePdf": true })
```

Use `reusePdf: true` when the English skeleton has not changed since the draft.
If you edited English sentences to fix unmapped IDs, omit it so the Host
re-renders and remaps the PDF.

Before publishing, audit:

- every paragraph has at least one sentence pair
- the number of `en` strings equals the number of `zh` strings
- every `id` is unique and every `zh` is non-empty
- every heading has both languages
- no `zh` field appears inside a figure, table, or equation
- no reference list, acknowledgement, running header, or page number was included
  unless the user asked for it
- every appendix that has prose is present and its prose is fully paired

### 7. Attach the original PDF (required for the PDF edition)

Put the uploaded PDF path in the root `sourcePdf` field of the skeleton, relative
to the final JSON file or absolute:

```json
{ "sourcePdf": "uploads/your-paper.pdf" }
```

The merge script preserves it. When `sourcePdf` is present, the Host copies the
PDF, renders its pages, and maps each `en` sentence to normalized PDF rectangles.
The reader then shows the Chinese translation as a natural article on the left
and the original PDF pages in a right-hand sidebar. Keep the English sentence
text exact so the mapping can succeed; do not rewrite it from memory. The Host
writes `pdf` and each sentence's `source`; never author those fields.

If the publish result reports unmapped sentence IDs, compare those `en` strings
with the PDF text (including citations, hyphenation, page breaks, and column
breaks), correct them, and republish. The Host mapper also tries sentence
suffixes and middle token windows. If a sentence is genuinely split by a page or
column boundary, split that English pair into two adjacent pairs at the boundary
and republish; the two parts will map independently. A PDF-backed edition is not
complete until every prose sentence is mapped. Do not report completion with
unmapped IDs, and do not silently drop them.

### 8. Keep figures and tables original

Use one of these untranslated blocks where they belong in the section:

```json
{ "kind": "figure", "label": "Figure 1", "caption": "Original caption.", "alt": "Short source-language description.", "asset": "figure-1.png" }
```

```json
{ "kind": "table", "label": "Table 1", "caption": "Original caption.", "header": ["Model", "BLEU"], "rows": [["Transformer", "28.4"]] }
```

```json
{ "kind": "equation", "label": "Eq. 1", "text": "Attention(Q, K, V) = softmax(QKᵀ / √d_k)V" }
```

- Put the original caption/label on the block; do not translate it.
- In a PDF-backed edition the original pages already show every figure and
  table, so these blocks are optional unless you also need them for a text-only
  edition.
- `asset` must point to an image **beside the JSON file**. Render a full page
  with the supplied extractor's `--render-page` option, or crop it with separate
  image tooling when available; else omit `asset` and keep the caption. Do not
  redraw a chart as translated text.
- If a table is too complex for `header`/`rows`, use its original preformatted
  content in `text`. Do not convert it into translated prose.
- For an `equation` block, put the formula in `text` as LaTeX wrapped in
  `$$...$$` when it can be reconstructed faithfully; otherwise keep the original
  Unicode formula. The reader renders `$...$` and `$$...$$` with KaTeX. Never
  add a `zh` field to the equation block.

### 9. Translate appendices

Appendices are part of the paper, not back matter. Treat each one as ordinary
prose sections:

- Give each appendix or appendix subsection its own section (`appendix-a`,
  `appendix-b2`, `appendix-c1`, …) so the reader's section list mirrors the
  paper, and pair the heading with its original letter/number prefix, e.g.
  `{ "en": "B.2 Invalid Data Criteria", "zh": "B.2 无效数据标准" }`.
- Translate every appendix prose sentence exactly like body prose, and keep
  appendix cross-references such as "Appendix B.2" or "Section C.3" unchanged.
- Keep each `en` string identical to the PDF text; appendix prose often embeds
  symbols, citations, and hyphenated line breaks that break the PDF mapping, so
  check these sentences against the extracted text and republish any unmapped
  ones.
- Algorithm listings and pseudocode are not prose: put them in one `table`
  block with preformatted `text` and the original label ("Algorithm 1"), which
  the reader renders as monospace source; never translate a listing line by
  line. Display equations stay `equation` blocks, and proofs made mostly of
  display math, large tables, and data dumps stay original the same way.
- Skip a standalone appendix table of contents; it only repeats the headings.
- Omit an appendix only when it has no prose at all — its original pages still
  appear in the PDF sidebar — or when the user explicitly asks to skip
  appendices.

### 10. Publish

Call the Host tool with the merged JSON path. Use `draft: true` for the early
and progress publishes, and omit it for the final complete edition:

```text
paper_reader_publish({ "path": ".dsh-paper-reader/<slug>.json" })
```

The final edition must contain no pending placeholders; the Host rejects it if
any remain. If it rejects the document, read the named field and fix the
skeleton or the affected chunk, then rerun prepare/merge. If it reports unmapped
sentences, fix their `en` text and republish. Re-publish with the same `id` to
replace an earlier edition; the Host keeps its creation timestamp. After the
first draft, tell the user the title and that reading can start while the rest
translates. After the complete publish, tell the user the sentence count and the
PDF mapping count, and that **Paper Reader** is in the left sidebar. Do not claim
the page was opened for them.

### 11. Refresh an existing edition

For a new revision, correction, or unmapped-sentence fix, do not translate the
whole paper again:

1. Keep the old edition as the previous source. Either use
   `--previous-id "<paper-id>"` (library copy) or save the old final JSON before
   editing and pass it with `--previous`.
2. Edit only the skeleton's `en` fields and metadata. Keep the same section and
   sentence ids for unchanged content.
3. Run `prepare_translation.py` with the old edition as `--previous`. Unchanged
   sentences are reused; changed or new `en` strings become the only chunks.
4. Translate the new chunks, run `merge_translations.py`, and publish.

Do not point `--previous` at a file you already edited: stale-translation
detection compares the current `en` with the previous `en`, so it needs the old
version. If you refresh directly from a stored library document, the prepare
script strips Host-generated `pdf`/`source` fields and prints a warning; add
`sourcePdf` back to keep the PDF edition.

## Useful option: render one page as a figure

```bash
python3 "<skill-dir>/scripts/extract_pdf.py" "<paper.pdf>" \
  --out ".dsh-paper-reader/<slug>.source.txt" \
  --render-page 4 --render-out ".dsh-paper-reader/figure-1.png"
```

A full-page render is acceptable when a clean crop is unavailable. Put the
render beside the JSON and reference it from a `figure` block.

## Failure handling

- **Text layer is empty/scanned:** use OCR or vision; do not publish guesses.
- **Two-column extraction is scrambled:** use page renders and vision to restore
  reading order; keep page markers in the working file.
- **Figure extraction is unreliable:** omit `asset`; keep the original caption.
  In a PDF-backed edition, the original page image already shows the figure.
- **Unmapped PDF sentences:** do not call the edition finished. Correct the
  affected `en` strings to copy the PDF text exactly, then run the refresh path:
  `prepare_translation.py` with the previous edition, translate only the changed
  chunks, merge, and republish.
- **Translation would need a choice the paper does not settle:** translate the
  source faithfully and keep the ambiguity; do not add an explanatory note in
  the sentence.
- **The user asks for more languages:** do not change this schema; Paper Reader
  is intentionally `en` + `zh`.
