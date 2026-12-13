#!/usr/bin/env python3
"""Shared helpers for the chunked Paper Reader translation pipeline.

The paper document is authored with English only (a skeleton). This module
walks that document, assigns deterministic ids when the author omitted them,
finds every node that needs a Chinese string, and knows which Host-generated
fields must be stripped before republishing a library document.
"""

from __future__ import annotations

import copy
import json
import re
import sys
from pathlib import Path
from typing import Iterable, Iterator

PENDING_ZH = "⟪待译⟫"

SECTION_ID = re.compile(r"^[a-z0-9][a-z0-9-]{0,79}$")
SENTENCE_ID = re.compile(r"^[a-z0-9][a-z0-9._-]{0,127}$")

# These fields are computed by the Host and are not accepted by normalizePaper.
GENERATED_ROOT_FIELDS = ("pdf", "createdAt", "updatedAt", "sentenceCount", "blockCount", "translation")


class TranslationError(Exception):
    """A skeleton cannot be turned into a translatable unit list."""


def load_json(path: Path, label: str) -> dict:
    try:
        value = json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        raise TranslationError(f"{label} not found: {path}") from None
    except json.JSONDecodeError as error:
        raise TranslationError(f"{label} is not valid JSON: {error}") from None
    if not isinstance(value, dict):
        raise TranslationError(f"{label} must be a JSON object")
    return value


def write_json(path: Path, value: object) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(
        json.dumps(value, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )


def filled(value: object) -> bool:
    return isinstance(value, str) and value.strip() != ""


def is_pending(value: object) -> bool:
    return value == PENDING_ZH


def translated(value: object) -> bool:
    """A real translation: present, non-empty, and not the draft placeholder."""
    return filled(value) and not is_pending(value)


def sanitize_paper(raw: dict) -> dict:
    """Drop Host-generated fields so a stored paper can be reused as a skeleton."""
    paper = copy.deepcopy(raw)
    for key in GENERATED_ROOT_FIELDS:
        paper.pop(key, None)
    sections = paper.get("sections")
    if not isinstance(sections, list):
        return paper
    for section in sections:
        if not isinstance(section, dict):
            continue
        blocks = section.get("blocks")
        if not isinstance(blocks, list):
            continue
        for block in blocks:
            if not isinstance(block, dict) or block.get("kind") != "paragraph":
                continue
            sentences = block.get("sentences")
            if not isinstance(sentences, list):
                continue
            for sentence in sentences:
                if isinstance(sentence, dict):
                    sentence.pop("source", None)
    return paper


def _require_text(node: dict, path: str) -> str:
    value = node.get("en")
    if not filled(value):
        raise TranslationError(f"{path}.en must be a non-empty string")
    return value


def ensure_ids(paper: dict) -> None:
    """Fill missing section/sentence ids with deterministic, schema-safe ids."""
    sections = paper.get("sections")
    if not isinstance(sections, list) or not sections:
        raise TranslationError("sections must be a non-empty array")
    title = paper.get("title")
    if not isinstance(title, dict):
        raise TranslationError("title must be an {en, zh} object")
    _require_text(title, "title")
    subtitle = paper.get("subtitle")
    if subtitle is not None:
        if not isinstance(subtitle, dict):
            raise TranslationError("subtitle must be an {en, zh} object")
        _require_text(subtitle, "subtitle")

    seen_sections: set[str] = set()
    seen_sentences: set[str] = set()
    for section_index, section in enumerate(sections):
        path = f"sections[{section_index}]"
        if not isinstance(section, dict):
            raise TranslationError(f"{path} must be an object")
        section_id = section.get("id")
        if not filled(section_id):
            section_id = f"section-{section_index + 1}"
            suffix = 2
            while section_id in seen_sections:
                section_id = f"section-{section_index + 1}-{suffix}"
                suffix += 1
            section["id"] = section_id
        if not isinstance(section_id, str) or not SECTION_ID.match(section_id):
            raise TranslationError(f"{path}.id must be lowercase kebab-case")
        if section_id in seen_sections:
            raise TranslationError(f"{path}.id duplicates section id {section_id!r}")
        seen_sections.add(section_id)
        heading = section.get("heading")
        if not isinstance(heading, dict):
            raise TranslationError(f"{path}.heading must be an {{en, zh}} object")
        _require_text(heading, f"{path}.heading")
        blocks = section.get("blocks")
        if not isinstance(blocks, list) or not blocks:
            raise TranslationError(f"{path}.blocks must be a non-empty array")
        for block_index, block in enumerate(blocks):
            block_path = f"{path}.blocks[{block_index}]"
            if not isinstance(block, dict):
                raise TranslationError(f"{block_path} must be an object")
            kind = block.get("kind")
            if kind in ("figure", "table", "equation"):
                if "zh" in block:
                    raise TranslationError(
                        f"{block_path}: figure/table/equation blocks must never carry a zh field"
                    )
                continue
            if kind != "paragraph":
                raise TranslationError(f"{block_path}.kind must be paragraph, figure, table, or equation")
            sentences = block.get("sentences")
            if not isinstance(sentences, list) or not sentences:
                raise TranslationError(f"{block_path}.sentences must be a non-empty array")
            for sentence_index, sentence in enumerate(sentences):
                sentence_path = f"{block_path}.sentences[{sentence_index}]"
                if not isinstance(sentence, dict):
                    raise TranslationError(f"{sentence_path} must be an object")
                sentence_id = sentence.get("id")
                if not filled(sentence_id):
                    sentence_id = f"{section_id}-p{block_index + 1}-s{sentence_index + 1}"
                    suffix = 2
                    while sentence_id in seen_sentences:
                        sentence_id = f"{section_id}-p{block_index + 1}-s{sentence_index + 1}-{suffix}"
                        suffix += 1
                    sentence["id"] = sentence_id
                if not isinstance(sentence_id, str) or not SENTENCE_ID.match(sentence_id):
                    raise TranslationError(
                        f"{sentence_path}.id must use lowercase letters, digits, '.', '_' or '-'"
                    )
                if sentence_id in seen_sentences:
                    raise TranslationError(f"{sentence_path}.id duplicates sentence id {sentence_id!r}")
                seen_sentences.add(sentence_id)
                _require_text(sentence, sentence_path)


def iter_units(paper: dict) -> Iterator[dict]:
    """Yield every node that needs a Chinese string, in document order.

    Each unit is ``{key, kind, node, en, ...context}``. The node is mutated in
    place when a translation is applied, so one traversal serves prepare, merge,
    and reuse.
    """
    title = paper.get("title")
    if isinstance(title, dict):
        yield {
            "key": "@title",
            "kind": "title",
            "node": title,
            "en": _require_text(title, "title"),
        }
    subtitle = paper.get("subtitle")
    if isinstance(subtitle, dict):
        yield {
            "key": "@subtitle",
            "kind": "subtitle",
            "node": subtitle,
            "en": _require_text(subtitle, "subtitle"),
        }
    sections = paper.get("sections")
    if not isinstance(sections, list):
        return
    for section_index, section in enumerate(sections):
        if not isinstance(section, dict):
            continue
        section_id = section.get("id")
        heading = section.get("heading")
        if not isinstance(section_id, str) or not isinstance(heading, dict):
            continue
        heading_en = _require_text(heading, f"sections[{section_index}].heading")
        yield {
            "key": f"@heading:{section_id}",
            "kind": "heading",
            "node": heading,
            "en": heading_en,
            "section": heading_en,
        }
        blocks = section.get("blocks")
        if not isinstance(blocks, list):
            continue
        for block_index, block in enumerate(blocks):
            if not isinstance(block, dict) or block.get("kind") != "paragraph":
                continue
            sentences = block.get("sentences")
            if not isinstance(sentences, list):
                continue
            for sentence_index, sentence in enumerate(sentences):
                if not isinstance(sentence, dict):
                    continue
                sentence_id = sentence.get("id")
                if not isinstance(sentence_id, str):
                    continue
                previous = sentences[sentence_index - 1] if sentence_index > 0 else None
                following = sentences[sentence_index + 1] if sentence_index + 1 < len(sentences) else None
                yield {
                    "key": sentence_id,
                    "kind": "sentence",
                    "node": sentence,
                    "en": _require_text(sentence, f"sections[{section_index}].blocks[{block_index}].sentences[{sentence_index}]"),
                    "section": heading_en,
                    "paragraph": block_index + 1,
                    "previous": previous.get("en") if isinstance(previous, dict) and filled(previous.get("en")) else "",
                    "next": following.get("en") if isinstance(following, dict) and filled(following.get("en")) else "",
                }


def build_previous_map(paper: dict) -> dict[str, dict]:
    """Map item key to its previous {en, zh}, using deterministic ids."""
    previous = sanitize_paper(paper)
    ensure_ids(previous)
    result: dict[str, dict] = {}
    for unit in iter_units(previous):
        if unit["key"] in result:
            raise TranslationError(f"previous edition has duplicate translation key {unit['key']!r}")
        result[unit["key"]] = {
            "en": unit["en"],
            "zh": unit["node"].get("zh") if translated(unit["node"].get("zh")) else "",
        }
    return result


def build_previous_en_map(paper: dict) -> dict[str, str]:
    """Map exact English text to a translation when the previous edition is unambiguous.

    This is a fallback for a refreshed skeleton whose ids were regenerated. If
    the same English appears with different Chinese strings, it is skipped.
    """
    previous = sanitize_paper(paper)
    ensure_ids(previous)
    candidates: dict[str, str | None] = {}
    for unit in iter_units(previous):
        text = unit["node"].get("zh")
        if not filled(text):
            continue
        english = unit["en"]
        if english in candidates and candidates[english] != text:
            candidates[english] = None
        else:
            candidates[english] = text
    return {english: text for english, text in candidates.items() if text is not None}


def collect_missing(paper: dict) -> list[dict]:
    return [unit for unit in iter_units(paper) if not translated(unit["node"].get("zh"))]


def apply_previous(
    paper: dict,
    previous: dict[str, dict] | None,
    previous_by_en: dict[str, str] | None = None,
    *,
    trust_existing: bool = False,
) -> dict[str, int]:
    """Prefill unchanged items and invalidate translations whose English changed."""
    stats = {"reused": 0, "reusedByText": 0, "stale": 0, "prefilled": 0}
    for unit in iter_units(paper):
        node = unit["node"]
        current = node.get("zh")
        if filled(current):
            before = previous.get(unit["key"]) if previous is not None else None
            if before is not None and not trust_existing and before.get("en") != unit["en"]:
                # The English source was edited; the old Chinese no longer
                # corresponds to it. Put it back in the translation queue.
                node.pop("zh", None)
                stats["stale"] += 1
            else:
                stats["prefilled"] += 1
            continue
        before = previous.get(unit["key"]) if previous is not None else None
        if before is not None and before.get("en") == unit["en"] and translated(before.get("zh")):
            node["zh"] = before["zh"]
            stats["reused"] += 1
            continue
        if previous_by_en is not None:
            text = previous_by_en.get(unit["en"])
            if filled(text):
                node["zh"] = text
                stats["reusedByText"] += 1
    return stats


def chunk_items(paper: dict, chunk_size: int) -> list[list[dict]]:
    missing = collect_missing(paper)
    return [missing[index:index + chunk_size] for index in range(0, len(missing), chunk_size)]


def iter_json_files(directory: Path, pattern: str) -> Iterable[Path]:
    if not directory.is_dir():
        return []
    return sorted(directory.glob(pattern))


def die(message: str) -> None:
    print(message, file=sys.stderr)
    raise SystemExit(2)


def read_chunk_translations(directory: Path) -> dict[str, tuple[str, str]]:
    """Read ``*.zh.json`` chunk outputs into key -> (translation, source file)."""
    result: dict[str, tuple[str, str]] = {}
    for path in iter_json_files(directory, "*.zh.json"):
        try:
            value = json.loads(path.read_text(encoding="utf-8"))
        except json.JSONDecodeError as error:
            raise TranslationError(f"{path.name} is not valid JSON: {error}") from None
        pairs: list[tuple[str, object]] = []
        if isinstance(value, dict) and isinstance(value.get("translations"), dict):
            pairs.extend(value["translations"].items())
        elif isinstance(value, dict):
            pairs.extend(value.items())
        elif isinstance(value, list):
            for entry in value:
                if not isinstance(entry, dict):
                    raise TranslationError(f"{path.name}: every list entry must be an object")
                key = entry.get("key") or entry.get("id")
                text = entry.get("zh") if "zh" in entry else entry.get("translation", entry.get("text"))
                pairs.append((key, text))
        else:
            raise TranslationError(f"{path.name}: expected an object or an array")
        for key, text in pairs:
            if not isinstance(key, str) or key == "":
                raise TranslationError(f"{path.name}: every entry needs a non-empty string key")
            if not filled(text):
                raise TranslationError(f"{path.name}: {key!r} has an empty translation")
            if key in result and result[key][0] != text:
                raise TranslationError(
                    f"{path.name}: duplicate key {key!r} (already provided by {result[key][1]})"
                )
            result[key] = (text, path.name)
    return result
