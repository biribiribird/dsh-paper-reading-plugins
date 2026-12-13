# Paper Reader

A DeepSeek Harness bundle for reading papers in a **sentence-aligned
Chinese/English** edition. The plugin opens in a focused full-screen page with a
back control to DSH. For PDF-backed editions, the Chinese translation reads as a
continuous article in the left half while the original PDF pages sit in a
reader filling the entire right half, edge to edge and top to bottom. The PDF
reader has page navigation, zoom, a hand/pan tool, and page-fit controls;
clicking a Chinese sentence pairs it with the corresponding region. The Chinese
column follows a blog-style reading measure: system CJK sans, compact 1.8
leading, left alignment, and bold page-section headings. Figures, tables, and equations remain original,
untranslated material, and the translation surfaces a notice and page index for
them. A text-only layout is still used for the seeded sample and for older
library entries.

## Open it

After enabling the bundle, select **Paper Reader** in the left sidebar. A sample
excerpt from *Attention Is All You Need* is seeded on first activation. The
library is global to this DSH profile; it is not part of any Session transcript.

## Read a new paper

Open **Paper Reader** in the left sidebar and use the **Add a paper** strip at
the top of the library:

1. Choose a PDF, or drop it anywhere on the Paper Reader page.
2. DSH creates a dedicated import conversation in the current workspace and is
   prompted automatically to extract, translate, and publish the PDF-backed
   edition. For a long paper, the first translated chunk (title, headings,
   abstract, and opening prose) is published as a readable **draft**; the panel
   opens that draft instead of waiting for the whole paper. The progress screen
   mirrors the import conversation in DSH form: reasoning/thinking text as it
   streams, every tool call with its arguments, status, and result, plus
   approval prompts and failures.
3. The import conversation runs in the background, so you can return to DSH and
   keep working while the paper is processed. While a draft is open, the
   untranslated sentences show (“翻译中…” / “Translating…”) and the reader polls
   the library; each translated wave fills more of the text automatically, and
   the final complete edition replaces the draft without a page reload. Keep the
   Paper Reader panel open to watch progress. If the progress screen reports
   that DSH could not create the import conversation in time, reload the DSH
   page and try the upload again; this is usually a stale page or an exhausted
   browser connection.

In the finished reader, clicking a Chinese sentence or releasing a text
selection inside one moves that sentence to the vertical center of the reading
column (typewriter mode). Selecting a figure or table note lightly outlines the
caption's source rectangle on the original PDF, which locates the item without
covering its artwork or the surrounding prose.

You can also drop the PDF into the workspace upload folder and ask DSH manually:

```text
/home/biribiribird/project/paper-reading-plugins/uploads/
```

or attach it directly in the chat. The bundled `paper-reader` skill is in the
session catalog. It adds the PDF path as `sourcePdf`; the Host renders the
original pages, maps each English sentence to a PDF region, and publishes both
the PDF view and the Chinese translation. If the publish result lists unmapped
sentence IDs, those English strings need to match the PDF text more closely
before republishing.

The skill extracts the text layer with Poppler, reads the paper, writes a
`paper-reader/v1` JSON document with one `en`/`zh` pair per prose sentence, and
publishes it through the `paper_reader_publish` tool. The Paper Reader panel and
the skill are two halves of the same bundle; neither needs a separate server.

Opening the panel after publishing refreshes the library. Existing papers can be
replaced by publishing the same `id`.

## Streaming translation

The `paper-reader` skill front-loads the first chunk and publishes it as a draft
with the original PDF already attached and mapped. The remaining chunks are
translated in reading-order waves; after each wave the Host republishes a
progress draft and reuses the rendered PDF pages, so updates are quick. The
reader shows the translation progress in the top bar and in the library card,
and polls the paper document only while its status is `draft`.

Draft publishing and PDF reuse live in the Host; the reader polling lives in the
Web client. A running DSH Web Host loads plugin Host code and bundled skill text
at startup, so after updating this bundle, restart DSH Web once to enable
streaming imports (the current paper's draft can be opened immediately).

## Rich text and media jumps

Translated sentences may carry Markdown and LaTeX. The reader renders
`**bold**`, `*italic*`, `` `code` ``, links, `$inline math$`, and
`$$display math$$` with the Host's existing Markdown/KaTeX renderer; the English
`en` strings stay plain because the Host matches them against the PDF text.
Equation blocks may put LaTeX in `text`, and figure/table captions render the
same markup. The `paper-reader` skill instructs the translator to keep formulas
as LaTeX and emphasis as Markdown.

Clicking a figure/table's minimum rectangle in the PDF scrolls the Chinese
column to its translated caption note; if a caption note was not placed, the
reader falls back to the section whose page range contains the media.

## What is translated

| Material | Treatment |
| --- | --- |
| Title, subtitle, headings, abstract, body and appendix prose | Sentence-by-sentence English/Chinese pairs |
| Figures, tables, display equations, pseudocode listings | Original, not translated |
| References, acknowledgements, running headers, page numbers, appendix TOC | Omitted by default |

The validation boundary rejects a paper where any prose sentence lacks exactly
one Chinese counterpart, or where a figure/table carries a translated field.
PDF-backed editions additionally render page images and normalized source
rectangles; a sentence that cannot be located still has its translation, but
the PDF pane cannot highlight it until its source text is corrected.

The bundled skill translates in chunks rather than sentence by sentence. It
writes an English skeleton once, splits the remaining work into 60–100-item chunk
files, optionally runs those chunks in parallel with subagents, reuses translations
whose English source did not change, and merges the result before publishing. See
`skills/paper-reader/references/translation-pipeline.md` for the exact workflow.

## Architecture

| File | Responsibility |
| --- | --- |
| `index.js` | Host wiring: HTTP route registration, the `paper_reader_publish` tool, and the bundled skill. |
| `lib/library.js` | Library storage, publish pipeline, mutation queue, parsed-document cache, and the small `.meta.json` sidecars that make library listing cheap. |
| `lib/pdf-layout.js` | Poppler text geometry, page rendering, and sentence-to-region mapping. |
| `lib/paper-schema.js` | The single `paper-reader/v1` validation boundary. |
| `lib/http.js` | Same-origin read-only API, streaming asset responses with range support, and streamed PDF uploads. |
| `client.js` | The single lazy-loaded Web panel module: library, reader, PDF viewer, ask card, and import progress. |

The panel is not a separate build: `client.js` registers one module factory with the
Host's Client loader. The Host never folds paper content into a Session, and the
library route reads metadata sidecars instead of re-parsing every stored paper.

## Data and privacy

- Library files live under `$DSH_HOME/paper-reader/` (default
  `~/.dsh/paper-reader/`), not in the Session log.
- The reader panel fetches its content over a same-origin, read-only route at
  `/paper-reader/api/`. It is not an authenticated multi-user API; keep the Web
  Host on loopback, or protect it the same way you protect the rest of DSH.
- The Host does not upload paper content or call a separate translation
  service. DSH itself performs extraction and translation while following the
  skill; that is ordinary model work, so the text you ask it to translate is
  handled under your configured model provider's data policy.
- Deleting a file from the library folder removes that paper from the panel.
  Uninstalling the bundle leaves the library in place.

## Layout and artwork

The editorial layout is inspired by the article pages at
[`claude.com/resources/articles`](https://claude.com/resources/articles):
serif display headings, generous margins, a contents rail, and restrained
rules. No Claude artwork, typeface, CSS, or other assets are copied. The panel
uses its own warm paper canvas (cream in light mode, deep warm charcoal in dark
mode) with a terracotta accent; controls inside the panel follow that canvas,
while the surrounding DSH chrome keeps the host theme.
The icon is original SVG artwork for this bundle. The sample's Transformer diagram is an original illustrative rendering for the demo, not the paper's published figure; the caption says so.

## Limitations

- The included extractor and PDF view depend on Poppler (`pdftotext`,
  `pdftoppm`). Scanned PDFs require OCR or vision before authoring.
- PDF pages are displayed as images with clickable sentence regions. The
  Chinese text supports normal browser text selection; the PDF image itself
  does not become a selectable text layer.
- PDF-backed editions are capped at 100 pages and 80 MiB for the source PDF.
- The schema is deliberately two-language (`en` + `zh`). Other target languages
  are not configurable.
- In text-only editions, figures are displayed only when the skill attaches a
  render or crop. PDF-backed editions show the original page images instead.
- The reader is a Web UI panel. It requires the Web host and its `/paper-reader`
  route.

## Ask about a passage

Select text in the Chinese column and right-click to open a selection-anchored
warm-paper card directly beside the text. The card offers Copy, a compact question composer, and the answer in the same place. The selected translation,
corresponding English sentences, nearby figure/table references, and cropped
PDF figure/table images are sent to the current DSH conversation; the answer
also remains in that chat. The paper itself is never modified.

## Typeface

Chinese body copy uses the system CJK sans stack (Noto Sans SC / Source Han
Sans / PingFang SC / Microsoft YaHei) at a comfortable size and leading, with
a two-character paragraph indent. This keeps the page fast and fully offline
while remaining clearer for dense academic text.
