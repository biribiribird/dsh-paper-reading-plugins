#!/usr/bin/env python3
"""Split a Paper Reader skeleton into translation chunks.

Authoring flow:

1. Write a skeleton JSON with English only (title, headings, sentence pairs,
   figures/tables/equations, optional sourcePdf).
2. Run this script. It assigns missing ids, reuses translations from a previous
   edition when the English is byte-for-byte unchanged, and writes small
   ``chunk-NN.json`` files containing only the remaining items.
3. Translate each chunk (preferably with parallel subagents) into
   ``chunk-NN.zh.json``; each file is one JSON object keyed by item key.
4. Run ``merge_translations.py`` to produce the final paper JSON and publish it.

Only the Python standard library is used.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
from pathlib import Path

from translation_common import (
    TranslationError,
    apply_previous,
    build_previous_en_map,
    build_previous_map,
    chunk_items,
    ensure_ids,
    filled,
    iter_units,
    load_json,
    read_chunk_translations,
    sanitize_paper,
    translated,
    write_json,
)

LIBRARY_ID = re.compile(r"^[a-z0-9][a-z0-9-]{0,79}$")

CHUNK_INSTRUCTIONS = (
    "Read this file. Translate every items[].en into simplified Chinese. "
    "Write one JSON object mapping each items[].key to its Chinese string to outputPath. "
    "Every key needs exactly one non-empty string; do not include the English source, "
    "do not merge or split items, and do not add commentary. Use paperTitle, section, "
    "previous, next, and glossary only as context. Preserve citations, numbers, units, "
    "formulas, code identifiers, names, URLs, and DOIs. Do not publish or edit other files."
)


def resolve_library_paper(paper_id: str) -> Path:
    home = Path(os.environ.get("DSH_HOME", "")).expanduser()
    if not str(home) or str(home) == ".":
        home = Path.home() / ".dsh"
    path = home / "paper-reader" / f"{paper_id}.json"
    if not path.is_file():
        raise TranslationError(f"previous library paper not found: {path}")
    return path


def load_glossary(path: Path | None) -> dict[str, str]:
    if path is None:
        return {}
    value = load_json(path, "glossary")
    if not all(isinstance(key, str) and filled(text) for key, text in value.items()):
        raise TranslationError("glossary must be a JSON object mapping source terms to Chinese strings")
    return {key: text.strip() for key, text in value.items()}


def recover_chunk_translations(out_dir: Path, paper: dict) -> int:
    """Reuse chunk output files from a previous prepare of the same paper.

    A chunk output is safe to recover only when the old base still has the same
    English for that key; otherwise the Chinese is stale.
    """
    base_path = out_dir / "base.json"
    if not base_path.is_file():
        return 0
    try:
        old_base = sanitize_paper(load_json(base_path, "previous base"))
        if old_base.get("id") != paper.get("id"):
            return 0
        ensure_ids(old_base)
        old_units = {unit["key"]: unit for unit in iter_units(old_base)}
        translations = read_chunk_translations(out_dir)
    except TranslationError:
        return 0
    recovered = 0
    for unit in iter_units(paper):
        if translated(unit["node"].get("zh")):
            continue
        previous = old_units.get(unit["key"])
        found = translations.get(unit["key"])
        if previous is not None and found is not None and previous["en"] == unit["en"]:
            unit["node"]["zh"] = found[0]
            recovered += 1
    return recovered


def chunk_payload(paper: dict, units: list[dict], index: int, total: int, out_dir: Path, glossary: dict[str, str]) -> dict:
    items = []
    for unit in units:
        item = {
            "key": unit["key"],
            "kind": unit["kind"],
            "en": unit["en"],
        }
        if unit["kind"] == "sentence":
            item["section"] = unit.get("section", "")
            item["paragraph"] = unit.get("paragraph")
            if unit.get("previous"):
                item["previous"] = unit["previous"]
            if unit.get("next"):
                item["next"] = unit["next"]
        items.append(item)
    output = out_dir / f"chunk-{index:02d}.zh.json"
    return {
        "paperId": paper.get("id"),
        "paperTitle": paper.get("title", {}).get("en", ""),
        "chunk": index,
        "chunkCount": total,
        "itemCount": len(items),
        "instructions": CHUNK_INSTRUCTIONS,
        "outputPath": str(output.resolve()),
        **({"glossary": glossary} if glossary else {}),
        "items": items,
    }


def run(args: argparse.Namespace) -> None:
    paper_path = args.paper.expanduser().resolve()
    raw = load_json(paper_path, "paper skeleton")
    had_generated_pdf = "pdf" in raw
    paper = sanitize_paper(raw)
    ensure_ids(paper)

    out_dir = args.out_dir.expanduser().resolve()
    out_dir.mkdir(parents=True, exist_ok=True)

    warnings: list[str] = []
    if had_generated_pdf:
        warnings.append(
            "The input carried Host-generated pdf/source fields; they were stripped. "
            "Set sourcePdf in the skeleton if this edition should include the original PDF."
        )

    recovered = 0 if args.no_recover else recover_chunk_translations(out_dir, paper)

    previous = None
    previous_by_en = None
    if args.previous is not None or args.previous_id is not None:
        if args.previous is not None and args.previous_id is not None:
            raise TranslationError("use either --previous or --previous-id, not both")
        previous_path = (
            args.previous.expanduser().resolve()
            if args.previous is not None
            else resolve_library_paper(args.previous_id)
        )
        previous_raw = load_json(previous_path, "previous edition")
        previous = build_previous_map(previous_raw)
        previous_by_en = build_previous_en_map(previous_raw)
    stats = apply_previous(paper, previous, previous_by_en, trust_existing=args.trust_existing)

    # Remove only this pipeline's generated files; user-authored files are not touched.
    for pattern in ("chunk-*.json", "chunk-*.zh.json"):
        for path in out_dir.glob(pattern):
            if path.is_file():
                path.unlink()
    base_path = out_dir / "base.json"
    write_json(base_path, paper)

    groups = chunk_items(paper, args.chunk_size)
    glossary = load_glossary(args.glossary.expanduser().resolve() if args.glossary else None)
    chunk_files = []
    manifest_chunks = []
    for index, units in enumerate(groups, start=1):
        payload = chunk_payload(paper, units, index, len(groups), out_dir, glossary)
        chunk_path = out_dir / f"chunk-{index:02d}.json"
        write_json(chunk_path, payload)
        chunk_files.append(str(chunk_path))
        manifest_chunks.append({
            "file": str(chunk_path),
            "output": payload["outputPath"],
            "items": len(units),
        })

    total = sum(1 for _ in iter_units(paper))
    reused = stats["reused"] + stats["reusedByText"] + recovered
    # Recovered chunk translations are already counted as prefilled by
    # apply_previous; report them once, under "reused".
    prefilled = max(0, stats["prefilled"] - recovered)
    missing = sum(1 for unit in iter_units(paper) if not translated(unit["node"].get("zh")))
    manifest = {
        "paperId": paper.get("id"),
        "paperPath": str(paper_path),
        "base": str(base_path),
        "outDir": str(out_dir),
        "total": total,
        "reused": reused,
        "reusedByText": stats["reusedByText"],
        "prefilled": prefilled,
        "staleInvalidated": stats["stale"],
        "recoveredFromChunks": recovered,
        "missing": missing,
        "chunkSize": args.chunk_size,
        "chunkCount": len(groups),
        "chunks": manifest_chunks,
        "warnings": warnings,
    }
    manifest_path = out_dir / "manifest.json"
    write_json(manifest_path, manifest)
    print(json.dumps(manifest, ensure_ascii=False, indent=2))


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Prepare a Paper Reader skeleton for chunked/parallel translation."
    )
    parser.add_argument("--paper", type=Path, required=True, help="English skeleton JSON")
    parser.add_argument("--out-dir", type=Path, required=True, help="directory for base/chunk files")
    parser.add_argument("--chunk-size", type=int, default=80, help="translation items per chunk (default: 80)")
    parser.add_argument("--previous", type=Path, help="previous edition/skeleton JSON for translation reuse")
    parser.add_argument("--previous-id", help="library paper id to reuse from $DSH_HOME/paper-reader")
    parser.add_argument("--glossary", type=Path, help="optional JSON object of source term -> Chinese term")
    parser.add_argument("--trust-existing", action="store_true", help="keep existing zh even when its en changed")
    parser.add_argument("--no-recover", action="store_true", help="ignore existing chunk-*.zh.json outputs")
    args = parser.parse_args()
    if args.chunk_size < 1:
        parser.error("--chunk-size must be >= 1")
    if args.previous_id is not None and not LIBRARY_ID.match(args.previous_id):
        parser.error("--previous-id must be lowercase kebab-case")
    try:
        run(args)
    except TranslationError as error:
        print(f"prepare_translation: {error}", file=sys.stderr)
        raise SystemExit(2)


if __name__ == "__main__":
    main()
