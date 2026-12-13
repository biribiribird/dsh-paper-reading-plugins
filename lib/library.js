/**
 * Paper Reader storage.
 *
 * Owns the on-disk library, its lightweight metadata sidecars, the normalized
 * document cache, and the publish pipeline. HTTP concerns live in `http.js`;
 * this module never assumes a request is in flight.
 *
 * @module library
 */

import { copyFile, mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  MAX_PAPER_BYTES,
  PAPER_SCHEMA_VERSION,
  normalizePaper,
  paperLibraryEntry,
} from './paper-schema.js'
import { attachPdf } from './pdf-layout.js'

const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SEED_FILE = path.join(PACKAGE_ROOT, 'seed', 'attention.json')
const DSH_HOME = process.env.DSH_HOME?.trim() || path.join(os.homedir(), '.dsh')

export const LIBRARY_DIR = path.join(DSH_HOME, 'paper-reader')
export const INBOX_DIR = path.join(LIBRARY_DIR, 'inbox')
export const PAPER_ID = /^[a-z0-9][a-z0-9-]{0,79}$/
export const ASSET_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/
export const MAX_LIBRARY_ENTRIES = 500
export const MAX_ASSET_BYTES = 20 * 1024 * 1024

/** Content types for library assets; the extension is also the allowlist. */
export const ASSET_CONTENT_TYPES = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.pdf': 'application/pdf',
}

const ENTRY_CACHE_LIMIT = MAX_LIBRARY_ENTRIES + 50
const DOCUMENT_CACHE_LIMIT = 4
const DOCUMENT_CACHE_BYTES = 32 * 1024 * 1024

/** @type {Map<string, { mtimeMs: number, size: number, entry: Record<string, any> }>} */
const entryCache = new Map()
/** @type {Map<string, { mtimeMs: number, size: number, text: string, paper: Record<string, any>, bytes: number }>} */
const documentCache = new Map()
let documentCacheBytes = 0

export function paperFile(id) {
  return path.join(LIBRARY_DIR, `${id}.json`)
}

export function paperDirectory(id) {
  return path.join(LIBRARY_DIR, id)
}

export function paperAssetsDir(id) {
  return path.join(paperDirectory(id), 'assets')
}

function paperMetaFile(id) {
  return path.join(LIBRARY_DIR, `.${id}.meta.json`)
}

function temporaryAssetsDir(id) {
  return path.join(LIBRARY_DIR, `.${id}.assets-${randomUUID()}`)
}

function isObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isLibraryEntry(value, id) {
  return isObject(value)
    && value.id === id
    && isObject(value.title)
    && typeof value.title.en === 'string'
    && typeof value.title.zh === 'string'
}

function dropDocumentCache(id) {
  const cached = documentCache.get(id)
  if (cached === undefined) return
  documentCache.delete(id)
  documentCacheBytes -= cached.bytes
}

function rememberDocument(id, record) {
  dropDocumentCache(id)
  documentCache.set(id, record)
  documentCacheBytes += record.bytes
  while (documentCache.size > DOCUMENT_CACHE_LIMIT || documentCacheBytes > DOCUMENT_CACHE_BYTES) {
    const oldest = documentCache.keys().next()
    if (oldest.done) break
    dropDocumentCache(oldest.value)
  }
}

function warn(message, error) {
  console.warn(`[paper-reader] ${message}:`, error instanceof Error ? error.message : error)
}

/**
 * Read and validate one stored paper, reusing the parsed document while its
 * size and modification time are unchanged.
 * @param {string} id
 * @param {{ mtimeMs: number, size: number }} [info]
 */
async function loadPaperDocument(id, info) {
  const fileInfo = info ?? await stat(paperFile(id))
  const cached = documentCache.get(id)
  if (cached !== undefined && cached.mtimeMs === fileInfo.mtimeMs && cached.size === fileInfo.size) {
    return cached
  }
  const text = await readFile(paperFile(id), 'utf8')
  const paper = JSON.parse(text)
  if (paper?.id !== id || paper?.schemaVersion !== PAPER_SCHEMA_VERSION || !Array.isArray(paper.sections)) {
    throw new Error(`Stored paper "${id}" is not a readable Paper Reader document`)
  }
  const record = {
    mtimeMs: fileInfo.mtimeMs,
    size: fileInfo.size,
    text,
    paper,
    bytes: Buffer.byteLength(text),
  }
  rememberDocument(id, record)
  return record
}

async function readEntrySidecar(id, info) {
  try {
    const meta = JSON.parse(await readFile(paperMetaFile(id), 'utf8'))
    if (meta?.schemaVersion === PAPER_SCHEMA_VERSION
      && meta?.mtimeMs === info.mtimeMs
      && meta?.size === info.size
      && isLibraryEntry(meta.entry, id)) {
      return meta.entry
    }
  } catch {
    // No sidecar yet, or it belongs to an older revision of the paper.
  }
  return undefined
}

async function writeEntrySidecar(id, info, entry) {
  const temporary = path.join(LIBRARY_DIR, `.${id}.${randomUUID()}.meta.tmp`)
  try {
    await writeFile(temporary, JSON.stringify({
      schemaVersion: PAPER_SCHEMA_VERSION,
      mtimeMs: info.mtimeMs,
      size: info.size,
      entry,
    }), 'utf8')
    await rename(temporary, paperMetaFile(id))
  } catch (error) {
    await rm(temporary, { force: true }).catch(() => {})
    throw error
  }
}

function rememberEntry(id, info, entry) {
  if (entryCache.size >= ENTRY_CACHE_LIMIT) {
    const oldest = entryCache.keys().next()
    if (!oldest.done) entryCache.delete(oldest.value)
  }
  entryCache.set(id, { mtimeMs: info.mtimeMs, size: info.size, entry })
}

async function loadLibraryEntry(id) {
  try {
    const info = await stat(paperFile(id))
    const cached = entryCache.get(id)
    if (cached !== undefined && cached.mtimeMs === info.mtimeMs && cached.size === info.size) {
      return cached.entry
    }
    const sidecar = await readEntrySidecar(id, info)
    if (sidecar !== undefined) {
      rememberEntry(id, info, sidecar)
      return sidecar
    }
    const record = await loadPaperDocument(id, info)
    const entry = paperLibraryEntry(record.paper)
    rememberEntry(id, info, entry)
    // Older libraries gain a sidecar on their first listing. The write is a
    // cache warm-up: a failure must not break the library route.
    void writeEntrySidecar(id, info, entry).catch((error) => warn(`could not write metadata for ${id}`, error))
    return entry
  } catch (error) {
    warn(`skipping unreadable paper ${id}`, error)
    return undefined
  }
}

async function mapLimit(items, limit, mapper) {
  const results = new Array(items.length)
  let cursor = 0
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor
      cursor += 1
      results[index] = await mapper(items[index])
    }
  })
  await Promise.all(workers)
  return results
}

/**
 * Metadata rows for the library route. Every paper is represented by a small
 * sidecar after its first read, so listing never parses full sentence and PDF
 * geometry again.
 */
export async function listPapers() {
  let names
  try {
    names = await readdir(LIBRARY_DIR)
  } catch (error) {
    if (error?.code === 'ENOENT') return []
    throw error
  }
  const ids = []
  for (const name of names) {
    if (name.startsWith('.') || !name.endsWith('.json')) continue
    const id = name.slice(0, -5)
    if (PAPER_ID.test(id)) ids.push(id)
    if (ids.length >= MAX_LIBRARY_ENTRIES) break
  }
  const entries = await mapLimit(ids, 8, loadLibraryEntry)
  return entries
    .filter((entry) => entry !== undefined)
    .sort((left, right) => String(right.updatedAt).localeCompare(String(left.updatedAt)))
}

/**
 * Full document plus the exact stored JSON text. Returning the text avoids a
 * parse/stringify round trip on the hot reader route.
 * @param {string} id
 */
export async function readPaperDocument(id) {
  const info = await stat(paperFile(id))
  return loadPaperDocument(id, info)
}

export async function readExistingPaper(id) {
  try {
    return (await readPaperDocument(id)).paper
  } catch {
    return undefined
  }
}

async function doRemovePaper(id) {
  dropDocumentCache(id)
  entryCache.delete(id)
  await Promise.all([
    rm(paperFile(id), { force: true }),
    rm(paperDirectory(id), { recursive: true, force: true }),
    rm(paperMetaFile(id), { force: true }),
  ])
}

/**
 * Copy every referenced figure asset into a private staging folder. Asset
 * names are generated so an author-supplied filename can never traverse the
 * library directory.
 * @param {string} sourceDir
 * @param {Record<string, any>} paper
 * @returns {Promise<{ directory: string | undefined, count: number }>}
 */
async function stageAssets(sourceDir, paper) {
  const assets = []
  for (const section of paper.sections) {
    for (const block of section.blocks) {
      if (block.kind === 'figure' && block.asset !== undefined) {
        assets.push({ block, raw: block.asset })
      }
    }
  }
  if (assets.length === 0 && typeof paper.sourcePdf !== 'string') return { directory: undefined, count: 0 }

  const directory = temporaryAssetsDir(paper.id)
  await mkdir(directory, { recursive: true })
  const names = new Map()
  try {
    for (const { block, raw } of assets) {
      const stored = names.get(raw)
      if (stored !== undefined) {
        block.asset = stored
        continue
      }
      const source = path.resolve(sourceDir, raw)
      const relative = path.relative(sourceDir, source)
      if (relative === '' || relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
        throw new Error(`Figure asset "${raw}" must stay inside the paper source folder`)
      }
      let info
      try {
        info = await stat(source)
      } catch {
        throw new Error(`Figure asset "${raw}" was not found beside the paper JSON`)
      }
      if (!info.isFile()) throw new Error(`Figure asset "${raw}" is not a regular file`)
      if (info.size > MAX_ASSET_BYTES) throw new Error(`Figure asset "${raw}" exceeds the ${MAX_ASSET_BYTES / (1024 * 1024)} MiB asset limit`)
      const extension = path.extname(source).toLowerCase()
      if (ASSET_CONTENT_TYPES[extension] === undefined) {
        throw new Error(`Figure asset "${raw}" has an unsupported extension`)
      }
      const name = `asset-${names.size}${extension}`
      await copyFile(source, path.join(directory, name))
      names.set(raw, name)
      block.asset = name
    }
    return { directory, count: names.size }
  } catch (error) {
    await rm(directory, { recursive: true, force: true })
    throw error
  }
}

// Publishing and deleting rewrite the same ids and asset directories. Queue
// them so two imports (or the first-run seed and a user import) cannot swap
// each other's staged folders.
let mutationChain = Promise.resolve()
function enqueueMutation(task) {
  const result = mutationChain.then(task)
  mutationChain = result.catch(() => {})
  return result
}

export function removePaper(id) {
  return enqueueMutation(() => doRemovePaper(id))
}

async function doPublishPaperFile(sourcePath, options = {}) {
  let fileInfo
  try {
    fileInfo = await stat(sourcePath)
  } catch {
    throw new Error(`Paper JSON "${sourcePath}" was not found`)
  }
  if (!fileInfo.isFile()) throw new Error(`Paper JSON "${sourcePath}" is not a regular file`)
  if (fileInfo.size > MAX_PAPER_BYTES) throw new Error(`Paper JSON exceeds the ${MAX_PAPER_BYTES} byte limit`)

  let raw
  try {
    raw = JSON.parse(await readFile(sourcePath, 'utf8'))
  } catch (error) {
    throw new Error(`Paper JSON is not valid JSON: ${error instanceof Error ? error.message : String(error)}`)
  }

  const candidateId = typeof raw?.id === 'string' && PAPER_ID.test(raw.id) ? raw.id : undefined
  const existing = candidateId === undefined ? undefined : await readExistingPaper(candidateId)
  const paper = normalizePaper(raw, {
    createdAt: typeof existing?.createdAt === 'string' ? existing.createdAt : undefined,
    draft: options.draft === true,
  })

  // A streaming draft only changes Chinese text. Reuse the existing PDF
  // pages and sentence rectangles instead of rendering and mapping again.
  const hasFigureAssets = paper.sections.some((section) => section.blocks.some((block) => block.kind === 'figure' && block.asset !== undefined))
  const reusePdf = options.reusePdf === true && existing?.pdf !== undefined && !hasFigureAssets
  const sourceDirectory = path.dirname(sourcePath)
  let staged = { directory: undefined, count: 0 }
  if (!reusePdf) staged = await stageAssets(sourceDirectory, paper)
  let pdfResult
  let temporaryPaper
  try {
    if (reusePdf) {
      if (existing.pdf.version === undefined) {
        existing.pdf.version = new Date().toISOString()
      }
      paper.pdf = existing.pdf
      const previousSources = new Map()
      for (const section of existing.sections) {
        for (const block of section.blocks) {
          if (block.kind !== 'paragraph') continue
          for (const sentence of block.sentences) {
            if (Array.isArray(sentence.source) && sentence.source.length > 0) {
              previousSources.set(sentence.id, { en: sentence.en, source: sentence.source })
            }
          }
        }
      }
      let mapped = 0
      const unmapped = []
      for (const section of paper.sections) {
        for (const block of section.blocks) {
          if (block.kind !== 'paragraph') continue
          for (const sentence of block.sentences) {
            const previous = previousSources.get(sentence.id)
            if (previous !== undefined && previous.en === sentence.en) {
              sentence.source = previous.source
              mapped += 1
            } else {
              unmapped.push(sentence.id)
            }
          }
        }
      }
      pdfResult = { pdf: existing.pdf, mapped, unmapped }
      delete paper.sourcePdf
    } else if (typeof paper.sourcePdf === 'string') {
      if (staged.directory === undefined) throw new Error('PDF staging directory was not created')
      const pdfPath = path.isAbsolute(paper.sourcePdf)
        ? path.normalize(paper.sourcePdf)
        : path.resolve(sourceDirectory, paper.sourcePdf)
      pdfResult = await attachPdf(paper, pdfPath, staged.directory)
      paper.pdf = pdfResult.pdf
      delete paper.sourcePdf
    }

    const targetDirectory = path.dirname(paperFile(paper.id))
    await mkdir(targetDirectory, { recursive: true })
    // Serialize first: a disk-full failure must not leave new assets beside an
    // old document (or the other way around).
    temporaryPaper = path.join(targetDirectory, `.${paper.id}.${randomUUID()}.tmp`)
    await writeFile(temporaryPaper, `${JSON.stringify(paper)}\n`, 'utf8')
    if (reusePdf) {
      // The existing PDF/figure assets are the ones this revision references.
    } else if (staged.directory !== undefined) {
      const assetsTarget = paperAssetsDir(paper.id)
      await mkdir(paperDirectory(paper.id), { recursive: true })
      await rm(assetsTarget, { recursive: true, force: true })
      await rename(staged.directory, assetsTarget)
    } else {
      // Republishing as a text-only edition must also drop old PDF/figure
      // assets, and a text-only paper needs no empty asset directory.
      await rm(paperDirectory(paper.id), { recursive: true, force: true })
    }

    // Compact JSON keeps the library small and makes the reader response
    // cheaper to transfer; nothing consumes the file as pretty-printed text.
    await rename(temporaryPaper, paperFile(paper.id))
    temporaryPaper = undefined

    const info = await stat(paperFile(paper.id))
    dropDocumentCache(paper.id)
    const entry = paperLibraryEntry(paper)
    rememberEntry(paper.id, info, entry)
    await writeEntrySidecar(paper.id, info, entry).catch((error) => {
      warn(`could not write metadata for ${paper.id}`, error)
    })
    return { paper, pdf: pdfResult }
  } catch (error) {
    if (temporaryPaper !== undefined) await rm(temporaryPaper, { force: true }).catch(() => {})
    if (staged.directory !== undefined) await rm(staged.directory, { recursive: true, force: true })
    throw error
  }
}

/**
 * Validate one authored paper JSON, stage its figure assets, and atomically
 * replace its library document.
 * @param {string} sourcePath
 * @param {{ draft?: boolean, reusePdf?: boolean }} [options] - draft permits
 * pending translation placeholders; reusePdf keeps the existing PDF pages and
 * sentence rectangles for progressive draft revisions.
 */
export function publishPaperFile(sourcePath, options = {}) {
  return enqueueMutation(() => doPublishPaperFile(sourcePath, options))
}

/**
 * Remove abandoned staging files from interrupted publishes. Only this
 * plugin's own hidden temporary names are touched.
 */
export async function cleanTemporaryFiles() {
  const entries = await readdir(LIBRARY_DIR, { withFileTypes: true }).catch(() => [])
  const staleBefore = Date.now() - 60 * 60 * 1000
  const candidates = []
  for (const entry of entries) {
    const name = entry.name
    if (entry.isFile()) {
      const isOwnTemp = /^\.[a-z0-9][a-z0-9-]*\.[0-9a-f-]+(?:\.meta)?\.tmp$/.test(name)
      if (isOwnTemp) candidates.push({ target: path.join(LIBRARY_DIR, name), recursive: false })
    } else if (entry.isDirectory() && /^\.[a-z0-9][a-z0-9-]*\.assets-[0-9a-f-]+$/i.test(name)) {
      candidates.push({ target: path.join(LIBRARY_DIR, name), recursive: true })
    }
  }
  const inbox = await readdir(INBOX_DIR, { withFileTypes: true }).catch(() => [])
  for (const entry of inbox) {
    if (entry.isFile() && /^\.[0-9a-f-]+\.(?:upload|latest\.tmp)$/.test(entry.name)) {
      candidates.push({ target: path.join(INBOX_DIR, entry.name), recursive: false })
    }
  }
  await Promise.all(candidates.map(async ({ target, recursive }) => {
    const info = await stat(target).catch(() => undefined)
    if (info === undefined || info.mtimeMs > staleBefore) return
    await rm(target, { recursive, force: true }).catch(() => {})
  }))
}

export async function seedLibraryIfAbsent() {
  try {
    await stat(LIBRARY_DIR)
    return
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error
  }
  try {
    await publishPaperFile(SEED_FILE)
    console.log('[paper-reader] seeded the sample paper library')
  } catch (error) {
    console.error('[paper-reader] failed to seed the sample paper:', error)
  }
}
