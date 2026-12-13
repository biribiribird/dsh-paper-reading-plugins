/**
 * PDF-backed editions: render original pages, parse Poppler word boxes, and
 * attach normalized sentence rectangles so the Web panel can highlight the
 * English source while showing the Chinese translation beside it.
 *
 * The sentence locator concatenates every page into one searchable string and
 * keeps page boundaries as hard stops. That turns the previous per-page scan
 * into one `indexOf`, which matters for appendix-heavy papers with thousands
 * of sentence pairs.
 *
 * @module pdf-layout
 */

import { execFile } from 'node:child_process'
import { copyFile, mkdir, readdir, stat } from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)
export const MAX_PDF_BYTES = 80 * 1024 * 1024
const MAX_PDF_PAGES = 100
const MAX_BBOX_BUFFER = 128 * 1024 * 1024
const PAGE_RENDER_DPI = 144
const PAGE_RENDER_QUALITY = 85

function decodeXml(value) {
  return value
    .replace(/&#x([0-9a-f]+);/gi, (_match, hex) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_match, decimal) => String.fromCodePoint(Number.parseInt(decimal, 10)))
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'")
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&amp;', '&')
}

function normalizeMatch(value) {
  return value
    .normalize('NFKC')
    .replace(/[\uFB00-\uFB06]/g, (character) => ({
      'ﬀ': 'ff', 'ﬁ': 'fi', 'ﬂ': 'fl', 'ﬃ': 'ffi', 'ﬄ': 'ffl', 'ﬅ': 'st', 'ﬆ': 'st',
    }[character] ?? character))
    .replace(/[\u2010-\u2015\u2212-]/g, '')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

function parseBBox(html) {
  const pages = []
  const pagePattern = /<page width="([\d.]+)" height="([\d.]+)">([\s\S]*?)<\/page>/g
  let pageMatch
  while ((pageMatch = pagePattern.exec(html)) !== null) {
    const width = Number(pageMatch[1])
    const height = Number(pageMatch[2])
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) continue
    const lines = []
    const blocks = []
    const blockPattern = /<block xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([\s\S]*?)<\/block>/g
    let blockMatch
    while ((blockMatch = blockPattern.exec(pageMatch[3])) !== null) {
      const block = {
        x0: Number(blockMatch[1]),
        y0: Number(blockMatch[2]),
        x1: Number(blockMatch[3]),
        y1: Number(blockMatch[4]),
        lines: [],
      }
      const linePattern = /<line xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([\s\S]*?)<\/line>/g
      let lineMatch
      while ((lineMatch = linePattern.exec(blockMatch[5])) !== null) {
        const words = []
        const wordPattern = /<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([\s\S]*?)<\/word>/g
        let wordMatch
        while ((wordMatch = wordPattern.exec(lineMatch[5])) !== null) {
          const text = decodeXml(wordMatch[5].replace(/<[^>]+>/g, ''))
          if (text === '') continue
          words.push({
            text,
            x: Number(wordMatch[1]),
            y: Number(wordMatch[2]),
            width: Number(wordMatch[3]) - Number(wordMatch[1]),
            height: Number(wordMatch[4]) - Number(wordMatch[2]),
          })
        }
        if (words.length > 0) {
          const line = { words, blockIndex: blocks.length }
          lines.push(line)
          block.lines.push(line)
        }
      }
      if (block.lines.length > 0) blocks.push(block)
    }
    pages.push({ width, height, lines, blocks })
  }
  return pages
}

/**
 * Concatenate normalized page text. Page ranges exclude the newline separator
 * so a match can never span two pages.
 */
function buildSearchIndex(pages) {
  let stream = ''
  const searchPages = []
  for (let pageIndex = 0; pageIndex < pages.length; pageIndex += 1) {
    const page = pages[pageIndex]
    if (pageIndex > 0) stream += '\n'
    const pageStart = stream.length
    let pageStream = ''
    const spans = []
    let previousRawWord = ''
    for (let lineIndex = 0; lineIndex < page.lines.length; lineIndex += 1) {
      let firstWordOfLine = true
      for (const word of page.lines[lineIndex].words) {
        const normalized = normalizeMatch(word.text)
        if (normalized === '') continue
        if (pageStream !== '') {
          // A word split across a line break keeps its pieces together.
          if (!(firstWordOfLine && previousRawWord.endsWith('-'))) pageStream += ' '
        }
        const start = pageStream.length
        pageStream += normalized
        spans.push({
          start,
          end: pageStream.length,
          lineIndex,
          word,
        })
        previousRawWord = word.text.trim()
        firstWordOfLine = false
      }
    }
    stream += pageStream
    searchPages.push({
      ...page,
      pageIndex,
      start: pageStart,
      end: stream.length,
      stream: pageStream,
      spans,
    })
  }
  return { stream, pages: searchPages }
}

function pageAt(searchPages, position) {
  let low = 0
  let high = searchPages.length - 1
  while (low <= high) {
    const middle = (low + high) >> 1
    const page = searchPages[middle]
    if (position < page.start) high = middle - 1
    else if (position >= page.end) low = middle + 1
    else return page
  }
  return undefined
}

function findMatch(index, query, fromOffset) {
  if (query === '') return undefined
  let from = Math.max(0, fromOffset)
  while (from < index.stream.length) {
    const position = index.stream.indexOf(query, from)
    if (position === -1) return undefined
    const page = pageAt(index.pages, position)
    if (page !== undefined && position + query.length <= page.end) {
      const start = position - page.start
      return {
        page,
        position: start,
        end: start + query.length,
        globalEnd: position + query.length,
      }
    }
    // The hit crossed a page boundary or landed in the separator; keep looking.
    from = position + 1
  }
  return undefined
}

function firstSpanAtOrAfter(spans, offset) {
  let low = 0
  let high = spans.length
  while (low < high) {
    const middle = (low + high) >> 1
    if (spans[middle].end <= offset) low = middle + 1
    else high = middle
  }
  return low
}

function rectsForRange(page, start, end) {
  const lines = new Map()
  for (let index = firstSpanAtOrAfter(page.spans, start); index < page.spans.length; index += 1) {
    const span = page.spans[index]
    if (span.start >= end) break
    const word = span.word
    const current = lines.get(span.lineIndex)
    if (current === undefined) {
      lines.set(span.lineIndex, {
        x1: word.x,
        y1: word.y,
        x2: word.x + word.width,
        y2: word.y + word.height,
      })
    } else {
      current.x1 = Math.min(current.x1, word.x)
      current.y1 = Math.min(current.y1, word.y)
      current.x2 = Math.max(current.x2, word.x + word.width)
      current.y2 = Math.max(current.y2, word.y + word.height)
    }
  }
  const rects = []
  for (const line of lines.values()) {
    const x1 = Math.max(0, line.x1 - 1.5)
    const y1 = Math.max(0, line.y1 - 1)
    const x2 = Math.min(page.width, line.x2 + 1.5)
    const y2 = Math.min(page.height, line.y2 + 1)
    const x = Number((x1 / page.width).toFixed(5))
    const y = Number((y1 / page.height).toFixed(5))
    const width = Number(((x2 - x1) / page.width).toFixed(5))
    const height = Number(((y2 - y1) / page.height).toFixed(5))
    if (width > 0 && height > 0) rects.push({ x, y, w: width, h: height })
  }
  return rects.slice(0, 40)
}

function queryFallbacks(query) {
  const tokens = query.split(' ').filter(Boolean)
  if (tokens.length < 6) return []
  const variants = []
  const seen = new Set()
  const add = (value) => {
    if (value === '' || value === query || seen.has(value)) return
    seen.add(value)
    variants.push(value)
  }
  for (const fraction of [0.86, 0.72, 0.58, 0.46, 0.34, 0.24]) {
    const count = Math.min(tokens.length - 1, Math.max(6, Math.floor(tokens.length * fraction)))
    add(tokens.slice(0, count).join(' '))
  }
  for (const fraction of [0.72, 0.56, 0.42, 0.3, 0.2]) {
    const count = Math.min(tokens.length - 1, Math.max(6, Math.floor(tokens.length * fraction)))
    add(tokens.slice(tokens.length - count).join(' '))
  }
  for (const fraction of [0.62, 0.46, 0.32]) {
    const count = Math.min(tokens.length - 1, Math.max(6, Math.floor(tokens.length * fraction)))
    for (const startFraction of [0.28, 0.5, 0.72]) {
      const start = Math.max(0, Math.min(tokens.length - count, Math.floor((tokens.length - count) * startFraction)))
      add(tokens.slice(start, start + count).join(' '))
    }
  }
  return variants
}

function mapSentences(paper, pages) {
  const index = buildSearchIndex(pages)
  let offsetCursor = 0
  let mapped = 0
  const unmapped = []
  for (const section of paper.sections) {
    for (const block of section.blocks) {
      if (block.kind !== 'paragraph') continue
      for (const sentence of block.sentences) {
        delete sentence.source
        const query = normalizeMatch(sentence.en)
        let found = findMatch(index, query, offsetCursor)
        if (found === undefined) found = findMatch(index, query, 0)
        let searchLength = query.length
        if (found === undefined) {
          for (const fallback of queryFallbacks(query)) {
            found = findMatch(index, fallback, offsetCursor) ?? findMatch(index, fallback, 0)
            if (found !== undefined) {
              searchLength = fallback.length
              break
            }
          }
        }
        if (found === undefined) {
          unmapped.push(sentence.id)
          continue
        }
        const end = found.position + searchLength
        const rects = rectsForRange(found.page, found.position, end)
        offsetCursor = found.page.start + end
        if (rects.length === 0) {
          unmapped.push(sentence.id)
          continue
        }
        sentence.source = [{ page: found.page.pageIndex + 1, rects }]
        mapped += 1
      }
    }
  }
  return { mapped, unmapped }
}

function pageNumberFromName(name) {
  const match = /^page-(\d+)\.(?:png|jpe?g)$/i.exec(name)
  return match === null ? Number.NaN : Number(match[1])
}

async function renderPageImages(pdfPath, assetsDir) {
  await execFileAsync('pdftoppm', [
    '-r', String(PAGE_RENDER_DPI),
    '-jpeg',
    '-jpegopt', `quality=${PAGE_RENDER_QUALITY},progressive=y`,
    pdfPath,
    path.join(assetsDir, 'page'),
  ], {
    timeout: 180000,
    maxBuffer: 16 * 1024 * 1024,
  })
  const files = (await readdir(assetsDir))
    .filter((name) => pageNumberFromName(name) > 0)
    .sort((left, right) => pageNumberFromName(left) - pageNumberFromName(right))
  if (files.length === 0) throw new Error('pdftoppm produced no page images')
  return files
}

/**
 * Normalized minimum rectangle for one media caption block. The block is the
 * smallest text geometry Poppler reports for the caption, so the highlight
 * anchors a figure/table without covering surrounding prose or the page image.
 * @param {{ width: number, height: number }} page
 * @param {{ x0: number, y0: number, x1: number, y1: number } | undefined} block
 */
function mediaRegion(page, block) {
  if (block === undefined) return undefined
  const pad = 2
  const x0 = Math.max(0, block.x0 - pad)
  const y0 = Math.max(0, block.y0 - pad)
  const x1 = Math.min(page.width, block.x1 + pad)
  const y1 = Math.min(page.height, block.y1 + pad)
  if (!(x1 > x0) || !(y1 > y0)) return undefined
  return {
    x: Number((x0 / page.width).toFixed(5)),
    y: Number((y0 / page.height).toFixed(5)),
    w: Number(((x1 - x0) / page.width).toFixed(5)),
    h: Number(((y1 - y0) / page.height).toFixed(5)),
  }
}

function collectUntranslated(pages) {
  const found = []
  const seen = new Set()
  for (let pageIndex = 0; pageIndex < pages.length; pageIndex += 1) {
    for (const line of pages[pageIndex].lines) {
      const text = line.words.map((word) => word.text).join(' ').replace(/\s+/g, ' ').trim()
      const match = text.match(/^(Figure|Fig\.?|Table)\s+([A-Za-z]?\d+[A-Za-z]?)\s*[:.]\s*(.+)$/i)
      if (match === null) continue
      const kind = /^table$/i.test(match[1]) ? 'table' : 'figure'
      const label = `${kind === 'table' ? 'Table' : 'Figure'} ${match[2]}`
      const key = `${kind}-${match[2].toLowerCase()}`
      if (seen.has(key)) continue
      seen.add(key)
      const caption = match[3].trim().replace(/\s+/g, ' ').slice(0, 260)
      const region = mediaRegion(pages[pageIndex], pages[pageIndex].blocks?.[line.blockIndex])
      found.push({ kind, label, page: pageIndex + 1, caption, ...(region === undefined ? {} : { region }) })
      if (found.length >= 40) return found
    }
  }
  return found
}

/**
 * Copy a source PDF into the library assets, render its pages, attach normalized
 * source rectangles to each mapped sentence, and return the canonical PDF block.
 *
 * Text geometry is parsed once, page rendering runs as a subprocess while the
 * sentence locator and caption scan use the CPU, and the PDF copy is overlapped
 * with both.
 *
 * @param {Record<string, any>} paper - normalized paper with `sections` and `sourcePdf`.
 * @param {string} pdfPath - resolved PDF path.
 * @param {string} assetsDir - staging directory that will become the paper assets.
 * @returns {Promise<{ pdf: Record<string, any>, mapped: number, unmapped: string[] }>}
 */
export async function attachPdf(paper, pdfPath, assetsDir) {
  let info
  try {
    info = await stat(pdfPath)
  } catch {
    throw new Error(`Source PDF "${pdfPath}" was not found`)
  }
  if (!info.isFile()) throw new Error(`Source PDF "${pdfPath}" is not a regular file`)
  if (info.size > MAX_PDF_BYTES) throw new Error(`Source PDF exceeds the ${MAX_PDF_BYTES} byte limit`)

  let bbox
  try {
    const result = await execFileAsync('pdftotext', ['-bbox-layout', pdfPath, '-'], {
      timeout: 120000,
      maxBuffer: MAX_BBOX_BUFFER,
    })
    bbox = result.stdout
  } catch (error) {
    if (error?.code === 'ENOENT') {
      throw new Error('pdftotext is not installed; PDF-backed editions need Poppler (poppler-utils)')
    }
    throw new Error(`Could not read PDF text geometry: ${error instanceof Error ? error.message : String(error)}`)
  }

  const pages = parseBBox(bbox)
  if (pages.length === 0) {
    throw new Error('The PDF has no extractable text geometry; OCR the PDF before publishing a PDF-backed edition')
  }
  if (pages.length > MAX_PDF_PAGES) {
    throw new Error(`The PDF has ${pages.length} pages; PDF-backed editions support at most ${MAX_PDF_PAGES}`)
  }

  await mkdir(assetsDir, { recursive: true })
  const rendering = renderPageImages(pdfPath, assetsDir)
  const copying = copyFile(pdfPath, path.join(assetsDir, 'paper.pdf'))
  let mapping
  let untranslated
  try {
    mapping = mapSentences(paper, pages)
    untranslated = collectUntranslated(pages)
  } catch (error) {
    rendering.catch(() => {})
    copying.catch(() => {})
    throw error
  }
  let images
  try {
    [images] = await Promise.all([rendering, copying])
  } catch (error) {
    if (error?.code === 'ENOENT') {
      throw new Error('pdftoppm is not installed; PDF-backed editions need Poppler (poppler-utils)')
    }
    throw new Error(`Could not render PDF pages: ${error instanceof Error ? error.message : String(error)}`)
  }
  if (images.length !== pages.length) {
    throw new Error(`PDF page rendering produced ${images.length} images for ${pages.length} pages`)
  }

  const pageRecords = pages.map((page, index) => ({
    page: index + 1,
    image: images[index],
    width: page.width,
    height: page.height,
  }))
  return {
    pdf: {
      file: 'paper.pdf',
      pageCount: pages.length,
      pages: pageRecords,
      untranslated,
      // Stable while the rendered pages are reused by progress drafts. The
      // reader uses this instead of the changing document updatedAt so a
      // translation poll does not reload every page image.
      version: new Date().toISOString(),
    },
    mapped: mapping.mapped,
    unmapped: mapping.unmapped,
  }
}
