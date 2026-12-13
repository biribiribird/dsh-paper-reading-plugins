# Chunked translation pipeline

The slow part of Paper Reader is producing the Chinese text, not publishing.
This pipeline keeps each model turn focused on a small translation batch, lets
independent batches run in parallel, and reuses translations whose English
source did not change.

```text
English skeleton (.skeleton.json)
        │  prepare_translation.py
        ▼
base.json + chunk-01.json … chunk-NN.json
        │  translate chunk 1
        ▼
chunk-01.zh.json ── partial merge ──▶ paper.draft.json ──▶ publish draft
        │
        │  translate waves 2..N (parallel)
        ▼
chunk-NN.zh.json ── partial merges ──▶ progress drafts (reusePdf)
        │
        │  final merge (strict)
        ▼
complete paper JSON  →  paper_reader_publish
```

Do not rewrite the complete paper JSON after every section. Write the skeleton
once, publish the translated front as soon as chunk 1 is ready, and fill the
rest with progress drafts. Progress drafts reuse the rendered PDF, so they are
cheap. The final strict merge must contain no pending placeholders.

## 1. Write the English skeleton

Put the skeleton at `.dsh-paper-reader/<slug>.skeleton.json`. It has the same
structure as the final document, but only requires the English side:

- `schemaVersion`, `id`, `title.en`, `sections`
- `sections[].id` and `sections[].heading.en`
- `paragraph` blocks with `sentences[].en`
- `figure` / `table` / `equation` blocks (never translated)
- `sourcePdf` when the PDF edition is wanted

`zh` fields are optional in the skeleton. **Do not** add Host-generated fields:
`pdf`, `createdAt`, `updatedAt`, `sentenceCount`, `blockCount`, or a sentence
`source` array. If the input is a stored library document, the prepare script
strips those fields and reports a warning; add `sourcePdf` back to keep the PDF
edition.

IDs can be omitted on a new paper: the script assigns
`<section-id>-p<block>-s<sentence>` and `section-<n>` deterministically. Keep IDs
when refreshing an existing edition, because translation reuse is keyed by
`sentence.id`.

## 2. Prepare chunks

```bash
python3 "<skill-dir>/scripts/prepare_translation.py" \
  --paper ".dsh-paper-reader/<slug>.skeleton.json" \
  --out-dir ".dsh-paper-reader/<slug>.translation" \
  --chunk-size 80 \
  [--previous ".dsh-paper-reader/<slug>.previous.json"] \
  [--previous-id "<paper-id>"] \
  [--glossary ".dsh-paper-reader/<slug>.glossary.json"]
```

- `--previous` reuses a `zh` when the same key has exactly the same `en` as the
  old edition. If ids were regenerated, it falls back to exact-English matching
  and skips English strings that had conflicting translations. It accepts an
  authored final JSON or a stored library document. On refresh, point it at the
  **old** edition, not the already-edited skeleton.
- `--previous-id` resolves `$DSH_HOME/paper-reader/<id>.json` (falling back to
  `~/.dsh/paper-reader/<id>.json`).
- `--glossary` is an optional JSON object such as
  `{"transformer": "Transformer", "distractor": "干扰项"}`. Every chunk receives
  it, which keeps terminology consistent across parallel workers.
- Re-running prepare recovers translations from existing `chunk-*.zh.json`
  files when the base still has the same `en`. It then removes stale chunk files.

The command prints a manifest. The fields that decide the next step are:

- `missing`: number of items that still need translation.
- `chunkCount`: number of `chunk-NN.json` files to translate.
- `reused` / `reusedByText` / `prefilled`: items already carrying `zh` (`reusedByText`
  counts the exact-English fallback when ids changed).
- `staleInvalidated`: old translations dropped because their `en` changed.

If `missing` is `0`, skip directly to merge.

## 3. Chunk format

Each `chunk-NN.json` contains:

```json
{
  "paperId": "example-paper",
  "paperTitle": "A Small Example",
  "chunk": 1,
  "chunkCount": 3,
  "itemCount": 80,
  "outputPath": "/abs/path/chunk-01.zh.json",
  "items": [
    { "key": "@title", "kind": "title", "en": "A Small Example" },
    { "key": "@heading:introduction", "kind": "heading", "en": "1 Introduction" },
    {
      "key": "introduction-p1-s1",
      "kind": "sentence",
      "en": "The opening sentence.",
      "section": "1 Introduction",
      "paragraph": 1,
      "previous": "",
      "next": "The next sentence."
    }
  ]
}
```

A translation worker writes **only** a JSON object to `outputPath`:

```json
{
  "@title": "一个小例子",
  "@heading:introduction": "1 引言",
  "introduction-p1-s1": "开篇句。"
}
```

Rules for workers:

- Exactly one non-empty Chinese string per `items[].key`.
- Do not copy `en` into the output, do not merge or split items, and do not add
  commentary or metadata keys.
- Preserve citations, numbers, units, formulas, code identifiers, names, URLs,
  and DOIs.
- Use `section`, `previous`, `next`, and `glossary` only as context.

## 4. Translate chunks in parallel

When the session exposes a `subagent` tool, start 4–6 workers in the same turn,
one per chunk. Give each worker a self-contained brief:

```text
You are translating part of a paper for Paper Reader.
Read <chunk path>.
Translate every items[].en into simplified Chinese.
Write one JSON object mapping each items[].key to its Chinese string to
<outputPath>. Exactly one non-empty string per key; no English source, no
commentary, no extra keys.
Use paperTitle, section, previous, next, and glossary only as context.
Preserve citations, numbers, formulas, code identifiers, names, URLs, and DOIs.
Do not publish, do not edit the paper, and do not touch other chunk files.
Report the output path and the number of keys you wrote.
```

If the subagent interface supports `reasoning_effort`, use a low/translation-
oriented setting for pure translation. Do not use a high reasoning budget unless
the paper is unusually ambiguous.

Wait for every worker in the current wave before republishing. If a worker
fails, rerun that chunk or translate it directly; the strict merge names the
exact `chunk-NN.zh.json` file for each missing key.

After chunk 1, after each later wave, and before the final merge, the draft
cadence is:

```bash
# partial draft (missing keys become the pending placeholder)
python3 "<skill-dir>/scripts/merge_translations.py"   --base ".dsh-paper-reader/<slug>.translation/base.json"   --chunks-dir ".dsh-paper-reader/<slug>.translation"   --out ".dsh-paper-reader/<slug>.draft.json"   --partial
```

```text
# first draft: render the PDF once
paper_reader_publish({ "path": ".dsh-paper-reader/<slug>.draft.json", "draft": true })

# later drafts: reuse the already rendered pages and rectangles
paper_reader_publish({ "path": ".dsh-paper-reader/<slug>.draft.json", "draft": true, "reusePdf": true })
```

The reader polls the paper document while `translation.status` is `draft`. It
shows the pending placeholder as "翻译中…" and fills it automatically after the
next publish. The final strict merge flips the status to `complete` and removes
all placeholders.

If subagents are unavailable, translate the chunks sequentially, one complete
chunk per pass. Do not fall back to one tool call per sentence.

## 5. Merge

```bash
python3 "<skill-dir>/scripts/merge_translations.py" \
  --base ".dsh-paper-reader/<slug>.translation/base.json" \
  --chunks-dir ".dsh-paper-reader/<slug>.translation" \
  --out ".dsh-paper-reader/<slug>.json"
```

- Without `--partial` it writes a complete edition only. On failure it prints
  `missingKeys` and `missingByChunk`, naming the `chunk-NN.zh.json` files that
  need fixing.
- With `--partial` it writes a readable draft: missing keys become the pending
  placeholder and the root gets `translation: {status, translated, total}`.
  Unknown keys, duplicate keys, and empty translations are still errors.
- On success it prints `ok`, `total`, `prefilled`, and `translated`; partial runs
  also print `partial` and `pending`.

Then publish `.dsh-paper-reader/<slug>.json` with `paper_reader_publish` (or the
draft with `draft: true`).

## 6. Incremental refresh

Changing one sentence or fixing an unmapped `en` should not retranslate the
paper. Keep the old edition available and use it as `--previous`:

```bash
# .dsh-paper-reader/<slug>.previous.json is a copy of the old edition,
# or use --previous-id "<paper-id>" to read the library copy.
python3 "<skill-dir>/scripts/prepare_translation.py" \
  --paper ".dsh-paper-reader/<slug>.skeleton.json" \
  --out-dir ".dsh-paper-reader/<slug>.translation" \
  --previous ".dsh-paper-reader/<slug>.previous.json"

python3 "<skill-dir>/scripts/merge_translations.py" \
  --base ".dsh-paper-reader/<slug>.translation/base.json" \
  --chunks-dir ".dsh-paper-reader/<slug>.translation" \
  --out ".dsh-paper-reader/<slug>.json"
```

Only sentences whose `id` is new or whose `en` changed appear in chunks. If the
English changed, the old `zh` is invalidated automatically. `--trust-existing`
keeps a manually rewritten `zh` even when its `en` changed; use it only when you
are certain the translation is current.

## Troubleshooting

- **All sentences were retranslated on refresh:** `--previous` points at the
  edited file instead of the old edition, or the paper id/title changed enough
  that exact-English reuse found no matches. Point `--previous` at the previous
  edition/library document; preserving `sentence.id` values gives the most
  reliable reuse.
- **`missingByChunk` names a file:** reopen that chunk, fill the listed keys, and
  rerun merge. Do not publish yet.
- **Unknown key:** a worker added metadata or copied a key from another chunk.
  Remove it; the final JSON may contain only the schema fields.
- **Stored library document as input:** generated `pdf`/`source` fields are
  stripped and a warning is printed. Add `sourcePdf` back to keep the PDF
  edition; the Host regenerates pages and rectangles on publish.
