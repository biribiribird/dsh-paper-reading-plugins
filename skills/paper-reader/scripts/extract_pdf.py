#!/usr/bin/env python3
"""Extract a text layer in reading order and page boundaries from a PDF for
Paper Reader.

Only the Python standard library and Poppler's `pdftotext`/`pdfinfo` are used.
The output is a plain-text working copy, not a published paper: the agent still
reads it, writes sentence pairs, and publishes through `paper_reader_publish`.

Usage:
  extract_pdf.py paper.pdf --out .dsh-paper-reader/paper.source.txt
  extract_pdf.py paper.pdf --out ... --render-page 4 --render-out figure-1.png
"""

from __future__ import annotations

import argparse
import json
import shutil
import subprocess
import sys
from pathlib import Path


def run(command: list[str]) -> subprocess.CompletedProcess[str]:
    try:
        return subprocess.run(command, capture_output=True, text=True, check=True)
    except FileNotFoundError:
        sys.exit(f"Required command not found: {command[0]}")
    except subprocess.CalledProcessError as error:
        detail = (error.stderr or error.stdout or "").strip()
        sys.exit(f"{command[0]} failed: {detail}")


def pdf_info(pdf: Path) -> dict[str, str]:
    info: dict[str, str] = {}
    result = subprocess.run(["pdfinfo", str(pdf)], capture_output=True, text=True)
    if result.returncode != 0:
        return info
    for line in result.stdout.splitlines():
        key, separator, value = line.partition(":")
        if separator:
            info[key.strip().lower()] = value.strip()
    return info


def main() -> None:
    parser = argparse.ArgumentParser(description="Extract PDF text with page markers.")
    parser.add_argument("pdf", type=Path, help="input PDF")
    parser.add_argument("--out", type=Path, required=True, help="plain-text working copy to write")
    parser.add_argument("--render-page", type=int, help="optional 1-based PDF page to render as a figure asset")
    parser.add_argument("--render-out", type=Path, help="PNG path for --render-page")
    args = parser.parse_args()

    pdf = args.pdf.expanduser().resolve()
    if not pdf.is_file():
        sys.exit(f"PDF not found: {pdf}")
    for command in ("pdftotext",):
        if shutil.which(command) is None:
            sys.exit(
                "pdftotext is not installed. Install Poppler (for example `poppler-utils`), "
                "or use the available Office/PDF tooling to obtain the text layer. "
                "Do not invent paper text from the title alone."
            )

    args.out.parent.mkdir(parents=True, exist_ok=True)
    result = run(["pdftotext", "-raw", "-enc", "UTF-8", str(pdf), "-"])
    text = result.stdout.replace("\r\n", "\n")
    pages = text.split("\f")
    if pages and pages[-1].strip() == "":
        pages.pop()
    if not pages:
        sys.exit("pdftotext returned no pages")

    lines = [
        f"# Source PDF: {pdf}",
        f"# Page count: {len(pages)}",
        "# This working copy exists only for authoring. Publish structured JSON, not this file.",
        "",
    ]
    chars = 0
    for number, page in enumerate(pages, start=1):
        body = page.rstrip()
        chars += len(body)
        lines.extend([f"=== PAGE {number} ===", body, ""])
    if chars < 40 * len(pages):
        sys.exit(
            "The PDF has very little extractable text and is probably scanned. "
            "Use OCR or vision on the page images before creating sentence pairs; do not "
            "translate a guess from the title."
        )

    rendered_png: Path | None = None
    if args.render_page is not None or args.render_out is not None:
        if args.render_page is None or args.render_out is None:
            sys.exit("--render-page and --render-out must be supplied together")
        if args.render_page < 1 or args.render_page > len(pages):
            sys.exit(f"--render-page must be between 1 and {len(pages)}")
        if shutil.which("pdftoppm") is None:
            sys.exit("pdftoppm is not installed; omit --render-page or install Poppler.")
        rendered_png = args.render_out.expanduser().resolve()
        rendered_png.parent.mkdir(parents=True, exist_ok=True)
        run([
            "pdftoppm",
            "-f", str(args.render_page),
            "-l", str(args.render_page),
            "-r", "144",
            "-png",
            "-singlefile",
            str(pdf),
            str(rendered_png.with_suffix("")),
        ])
        if not rendered_png.exists():
            generated = rendered_png.with_suffix("").with_suffix(".png")
            if generated.exists():
                generated.replace(rendered_png)
            else:
                sys.exit("pdftoppm did not produce the expected PNG")

    args.out.write_text("\n".join(lines), encoding="utf-8")
    info = pdf_info(pdf)
    print(json.dumps({
        "out": str(args.out),
        "pages": len(pages),
        "characters": chars,
        "title": info.get("title", ""),
        "author": info.get("author", ""),
        "renderedPage": args.render_page,
        "renderedPng": str(rendered_png) if rendered_png else None,
    }, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
