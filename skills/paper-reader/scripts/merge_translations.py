#!/usr/bin/env python3
"""Merge ``chunk-NN.zh.json`` files back into a complete Paper Reader document.

The base file produced by ``prepare_translation.py`` already contains reused
and prefilled translations. This script fills only missing keys. By default it
verifies that every item received exactly one non-empty Chinese string and
writes a complete edition. ``--partial`` writes a readable draft instead:
missing keys become the pending placeholder and the root carries translation
progress for the reader.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from translation_common import (
    PENDING_ZH,
    TranslationError,
    ensure_ids,
    iter_units,
    load_json,
    read_chunk_translations,
    sanitize_paper,
    translated as is_translated,
    write_json,
)

MISSING_PREVIEW = 20


def missing_by_chunk(out_dir: Path, missing_keys: list[str]) -> list[dict]:
    """Point each missing key at the chunk output that should provide it."""
    wanted = set(missing_keys)
    groups: list[dict] = []
    if not out_dir.is_dir():
        return groups
    for path in sorted(out_dir.glob("chunk-*.json")):
        try:
            chunk = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            continue
        items = chunk.get("items") if isinstance(chunk, dict) else None
        if not isinstance(items, list):
            continue
        keys = [
            item.get("key")
            for item in items
            if isinstance(item, dict) and item.get("key") in wanted
        ]
        if not keys:
            continue
        output = chunk.get("outputPath") or str(path.with_name(path.stem + ".zh.json"))
        groups.append({"output": output, "chunk": str(path), "keys": keys})
    return groups


def run(args: argparse.Namespace) -> int:
    base = sanitize_paper(load_json(args.base.expanduser().resolve(), "translation base"))
    ensure_ids(base)
    units = list(iter_units(base))
    expected = {unit["key"] for unit in units}
    if len(expected) != len(units):
        raise TranslationError("base contains duplicate translation keys")

    chunks_dir = args.chunks_dir.expanduser().resolve()
    translations = read_chunk_translations(chunks_dir)
    if translations:
        unknown = sorted(key for key in translations if key not in expected and not args.allow_extra)
        if unknown:
            raise TranslationError(
                "translation files contain keys that are not in the base: "
                + ", ".join(unknown[:MISSING_PREVIEW])
            )
    prefilled = sum(1 for unit in units if is_translated(unit["node"].get("zh")))
    applied = 0
    used_keys: set[str] = set()
    for unit in units:
        if is_translated(unit["node"].get("zh")):
            continue
        found = translations.get(unit["key"])
        if found is not None and is_translated(found[0]):
            unit["node"]["zh"] = found[0]
            applied += 1
            used_keys.add(unit["key"])

    missing = [unit["key"] for unit in units if not is_translated(unit["node"].get("zh"))]
    output = args.out.expanduser().resolve()
    if args.partial:
        for unit in units:
            if not is_translated(unit["node"].get("zh")):
                unit["node"]["zh"] = PENDING_ZH
        remaining = sum(1 for unit in units if not is_translated(unit["node"].get("zh")))
        base["translation"] = {
            "status": "draft" if remaining > 0 else "complete",
            "translated": len(units) - remaining,
            "total": len(units),
        }
        write_json(output, base)
        report = {
            "ok": True,
            "partial": True,
            "total": len(units),
            "prefilled": prefilled,
            "translated": applied,
            "pending": remaining,
            "ignoredAlreadyPrefilled": max(0, len(translations) - len(used_keys)),
            "output": str(output),
        }
        print(json.dumps(report, ensure_ascii=False, indent=2))
        return 0

    if missing:
        report = {
            "ok": False,
            "total": len(units),
            "missing": len(missing),
            "missingKeys": missing[:MISSING_PREVIEW],
            "missingByChunk": missing_by_chunk(chunks_dir, missing),
            "out": str(output),
        }
        print(json.dumps(report, ensure_ascii=False, indent=2))
        return 1

    base["translation"] = {"status": "complete", "translated": len(units), "total": len(units)}
    write_json(output, base)
    report = {
        "ok": True,
        "total": len(units),
        "prefilled": prefilled,
        "translated": applied,
        "ignoredAlreadyPrefilled": max(0, len(translations) - len(used_keys)),
        "output": str(output),
    }
    print(json.dumps(report, ensure_ascii=False, indent=2))
    return 0


def main() -> None:
    parser = argparse.ArgumentParser(description="Merge Paper Reader translation chunks into the final JSON.")
    parser.add_argument("--base", type=Path, required=True, help="base.json from prepare_translation.py")
    parser.add_argument("--chunks-dir", type=Path, required=True, help="directory containing chunk-NN.zh.json")
    parser.add_argument("--out", type=Path, required=True, help="final paper-reader JSON to write")
    parser.add_argument("--allow-extra", action="store_true", help="ignore unknown keys (default: error)")
    parser.add_argument("--partial", action="store_true", help="write a readable draft with pending placeholders")
    args = parser.parse_args()
    try:
        raise SystemExit(run(args))
    except TranslationError as error:
        print(f"merge_translations: {error}", file=sys.stderr)
        raise SystemExit(2)


if __name__ == "__main__":
    main()
