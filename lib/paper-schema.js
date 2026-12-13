/**
 * Paper Reader document contract.
 *
 * `normalizePaper` is the single validation boundary shared by the Host tool,
 * the seed importer, and the HTTP library. It accepts plain JSON only and
 * returns a fresh canonical document: prose is always paired sentence by
 * sentence; figures, tables, and equations never carry translated fields.
 *
 * @module paper-schema
 */

export const PAPER_SCHEMA_VERSION = 1
export const MAX_PAPER_BYTES = 25 * 1024 * 1024

/**
 * The Chinese placeholder used while a draft edition is still translating.
 * The merge script writes it for missing keys, and the reader renders it as a
 * progress placeholder instead of inventing text.
 */
export const PENDING_TRANSLATION = '⟪待译⟫'

/** @param {unknown} value */
export function isPendingTranslation(value) {
  return value === PENDING_TRANSLATION
}
const MAX_SENTENCES = 5000
const MAX_BLOCKS = 2000
const MAX_SECTIONS = 120

const SLUG = /^[a-z0-9][a-z0-9-]{0,79}$/
const SENTENCE_ID = /^[a-z0-9][a-z0-9._-]{0,127}$/
const ASSET_EXT = /\.(png|jpe?g|webp|gif|svg)$/i
const MAX_TEXT = 20000
const MAX_SENTENCE = 8000
const MAX_CAPTION = 4000

/** Raised when a candidate paper cannot be represented without losing alignment. */
export class PaperShapeError extends Error {
  /**
   * @param {string[]} issues - one human-readable line per violated contract.
   */
  constructor(issues) {
    super(`Invalid Paper Reader document:\n- ${issues.slice(0, 24).join('\n- ')}${issues.length > 24 ? `\n- … ${issues.length - 24} more` : ''}`)
    this.name = 'PaperShapeError'
    this.issues = issues
  }
}

/**
 * @param {unknown} value
 * @returns {value is Record<string, any>}
 */
function isObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function normalizeInline(value) {
  return value.replace(/\s+/g, ' ').trim()
}

function expectedKeys(value, allowed, path, issues) {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) issues.push(`${path}.${key}: unknown field`)
  }
}

function stringField(object, key, path, issues, options = {}) {
  const { required = false, max = MAX_TEXT, pattern, patternHint, preserveWhitespace = false } = options
  const raw = object[key]
  if (raw === undefined || raw === null) {
    if (required) issues.push(`${path}.${key}: required non-empty string`)
    return undefined
  }
  if (typeof raw !== 'string') {
    issues.push(`${path}.${key}: must be a string`)
    return undefined
  }
  const value = preserveWhitespace ? raw.replace(/\r\n?/g, '\n').trim() : normalizeInline(raw)
  if (value === '') {
    if (required) issues.push(`${path}.${key}: required non-empty string`)
    return undefined
  }
  if (value.length > max) {
    issues.push(`${path}.${key}: ${value.length} characters exceeds the ${max}-character limit`)
    return undefined
  }
  if (pattern !== undefined && !pattern.test(value)) {
    issues.push(`${path}.${key}: ${patternHint ?? 'has an invalid format'}`)
    return undefined
  }
  return value
}

function localizedText(object, path, issues) {
  if (!isObject(object)) {
    issues.push(`${path}: must be an object with "en" and "zh" strings`)
    return undefined
  }
  expectedKeys(object, ['en', 'zh'], path, issues)
  const en = stringField(object, 'en', path, issues, { required: true, max: 500 })
  const zh = stringField(object, 'zh', path, issues, { required: true, max: 500 })
  return en === undefined || zh === undefined ? undefined : { en, zh }
}

function optionalLocalizedText(object, key, path, issues) {
  if (object[key] === undefined) return undefined
  return localizedText(object[key], `${path}.${key}`, issues)
}

function stringList(raw, path, issues, { required = false, maxItems = 100, max = MAX_TEXT } = {}) {
  if (raw === undefined || raw === null) {
    if (required) issues.push(`${path}: required array of strings`)
    return undefined
  }
  if (!Array.isArray(raw)) {
    issues.push(`${path}: must be an array of strings`)
    return undefined
  }
  if (raw.length > maxItems) issues.push(`${path}: ${raw.length} entries exceeds the ${maxItems}-entry limit`)
  const values = []
  for (let index = 0; index < raw.length; index += 1) {
    const value = raw[index]
    if (typeof value !== 'string') {
      issues.push(`${path}[${index}]: must be a string`)
      continue
    }
    const text = normalizeInline(value)
    if (text === '') {
      issues.push(`${path}[${index}]: must not be empty`)
      continue
    }
    if (text.length > max) issues.push(`${path}[${index}]: exceeds the ${max}-character limit`)
    else values.push(text)
  }
  return values
}

function validateAssetPath(raw, path, issues) {
  if (typeof raw !== 'string') {
    issues.push(`${path}: must be a relative file path`)
    return undefined
  }
  const value = raw.trim().replaceAll('\\', '/')
  if (value === '' || value.startsWith('/') || /^[a-zA-Z]:\//.test(value)) {
    issues.push(`${path}: must be a relative path inside the paper source folder`)
    return undefined
  }
  const segments = value.split('/')
  if (segments.some((segment) => segment === '' || segment === '.' || segment === '..')) {
    issues.push(`${path}: must not contain empty, "." or ".." segments`)
    return undefined
  }
  if (!ASSET_EXT.test(value)) {
    issues.push(`${path}: supported formats are PNG, JPEG, WebP, GIF, and SVG`)
    return undefined
  }
  return value
}

function parseSentence(raw, path, issues, seenIds) {
  if (!isObject(raw)) {
    issues.push(`${path}: must be an object`)
    return undefined
  }
  expectedKeys(raw, ['id', 'en', 'zh'], path, issues)
  const id = stringField(raw, 'id', path, issues, {
    required: true,
    max: 128,
    pattern: SENTENCE_ID,
    patternHint: 'use a lowercase id such as "intro-p1-s1"',
  })
  const en = stringField(raw, 'en', path, issues, { required: true, max: MAX_SENTENCE })
  const zh = stringField(raw, 'zh', path, issues, { required: true, max: MAX_SENTENCE })
  if (id !== undefined) {
    if (seenIds.has(id)) issues.push(`${path}.id: duplicate sentence id "${id}"`)
    else seenIds.add(id)
  }
  return id === undefined || en === undefined || zh === undefined ? undefined : { id, en, zh }
}

function parseParagraph(raw, path, issues, seenIds, counters) {
  expectedKeys(raw, ['kind', 'sentences'], path, issues)
  if (!Array.isArray(raw.sentences) || raw.sentences.length === 0) {
    issues.push(`${path}.sentences: a paragraph needs at least one sentence pair`)
    return undefined
  }
  if (raw.sentences.length > 400) {
    issues.push(`${path}.sentences: ${raw.sentences.length} pairs exceeds the 400-pair paragraph limit`)
    return undefined
  }
  const sentences = []
  for (let index = 0; index < raw.sentences.length; index += 1) {
    const sentence = parseSentence(raw.sentences[index], `${path}.sentences[${index}]`, issues, seenIds)
    if (sentence !== undefined) sentences.push(sentence)
  }
  counters.sentences += sentences.length
  return { kind: 'paragraph', sentences }
}

function parseTable(raw, path, issues) {
  expectedKeys(raw, ['kind', 'label', 'caption', 'header', 'rows', 'text'], path, issues)
  const label = stringField(raw, 'label', path, issues, { required: true, max: 120 })
  const caption = stringField(raw, 'caption', path, issues, { max: MAX_CAPTION })
  const text = stringField(raw, 'text', path, issues, { max: MAX_TEXT, preserveWhitespace: true })
  let header
  let rows
  if (raw.header !== undefined) {
    header = stringList(raw.header, `${path}.header`, issues, { maxItems: 20, max: 500 })
  }
  if (raw.rows !== undefined) {
    if (!Array.isArray(raw.rows)) {
      issues.push(`${path}.rows: must be an array of string arrays`)
    } else {
      if (raw.rows.length > 200) issues.push(`${path}.rows: ${raw.rows.length} rows exceeds the 200-row limit`)
      rows = []
      for (let index = 0; index < raw.rows.length; index += 1) {
        const row = stringList(raw.rows[index], `${path}.rows[${index}]`, issues, { maxItems: 20, max: 500 })
        if (row === undefined) continue
        if (header !== undefined && row.length !== header.length) {
          issues.push(`${path}.rows[${index}]: ${row.length} cells does not match the ${header.length}-column header`)
          continue
        }
        rows.push(row)
      }
    }
  }
  if ((rows === undefined || rows.length === 0) && text === undefined) {
    issues.push(`${path}: a table needs at least one row or a "text" representation`)
  }
  return { kind: 'table', ...(label === undefined ? {} : { label }), ...(caption === undefined ? {} : { caption }), ...(header === undefined ? {} : { header }), ...(rows === undefined ? {} : { rows }), ...(text === undefined ? {} : { text }) }
}

function parseBlock(raw, path, issues, seenIds, counters) {
  if (!isObject(raw)) {
    issues.push(`${path}: must be an object`)
    return undefined
  }
  counters.blocks += 1
  if (raw.kind === 'paragraph') return parseParagraph(raw, path, issues, seenIds, counters)
  if (raw.kind === 'figure') {
    expectedKeys(raw, ['kind', 'label', 'caption', 'asset', 'alt'], path, issues)
    const label = stringField(raw, 'label', path, issues, { required: true, max: 120 })
    const caption = stringField(raw, 'caption', path, issues, { max: MAX_CAPTION })
    const alt = stringField(raw, 'alt', path, issues, { max: 500 })
    const asset = raw.asset === undefined ? undefined : validateAssetPath(raw.asset, `${path}.asset`, issues)
    return { kind: 'figure', ...(label === undefined ? {} : { label }), ...(caption === undefined ? {} : { caption }), ...(alt === undefined ? {} : { alt }), ...(asset === undefined ? {} : { asset }) }
  }
  if (raw.kind === 'table') return parseTable(raw, path, issues)
  if (raw.kind === 'equation') {
    expectedKeys(raw, ['kind', 'label', 'text', 'note'], path, issues)
    const label = stringField(raw, 'label', path, issues, { max: 120 })
    const text = stringField(raw, 'text', path, issues, { required: true, max: 8000, preserveWhitespace: true })
    const note = stringField(raw, 'note', path, issues, { max: MAX_CAPTION })
    if (text === undefined) return undefined
    return { kind: 'equation', text, ...(label === undefined ? {} : { label }), ...(note === undefined ? {} : { note }) }
  }
  issues.push(`${path}.kind: expected "paragraph", "figure", "table", or "equation"`)
  return undefined
}

/**
 * Validate and canonicalize one paper document.
 * @param {unknown} raw - parsed JSON from the authoring skill.
 * @param {{ now?: Date, createdAt?: string }} [options] - clock and preserved creation timestamp.
 * @returns {Record<string, any>} canonical document ready to store.
 */
export function normalizePaper(raw, options = {}) {
  const issues = []
  if (!isObject(raw)) throw new PaperShapeError(['document: root must be a JSON object'])
  expectedKeys(raw, ['schemaVersion', 'id', 'title', 'subtitle', 'authors', 'venue', 'year', 'source', 'sourcePdf', 'demo', 'translation', 'sections'], 'document', issues)

  if (raw.schemaVersion !== PAPER_SCHEMA_VERSION) {
    issues.push(`schemaVersion: must be ${PAPER_SCHEMA_VERSION}`)
  }
  const id = stringField(raw, 'id', 'document', issues, {
    required: true,
    max: 80,
    pattern: SLUG,
    patternHint: 'use lowercase kebab-case such as "attention-is-all-you-need"',
  })
  const title = localizedText(raw.title, 'title', issues)
  const subtitle = optionalLocalizedText(raw, 'subtitle', 'document', issues)
  const authors = raw.authors === undefined ? [] : (stringList(raw.authors, 'authors', issues, { maxItems: 80, max: 300 }) ?? [])
  const venue = stringField(raw, 'venue', 'document', issues, { max: 300 })
  let year
  if (raw.year !== undefined && raw.year !== null) {
    if (!Number.isInteger(raw.year) || raw.year < 1000 || raw.year > 3000) {
      issues.push('year: must be an integer year')
    } else year = raw.year
  }
  let source
  if (raw.source !== undefined) {
    if (!isObject(raw.source)) {
      issues.push('source: must be an object')
    } else {
      expectedKeys(raw.source, ['file', 'url', 'note'], 'source', issues)
      const file = stringField(raw.source, 'file', 'source', issues, { max: 1000 })
      const url = stringField(raw.source, 'url', 'source', issues, { max: 2000 })
      const note = stringField(raw.source, 'note', 'source', issues, { max: 500 })
      if (url !== undefined) {
        try {
          const parsed = new URL(url)
          if (!['http:', 'https:'].includes(parsed.protocol)) issues.push('source.url: must use http or https')
        } catch {
          issues.push('source.url: must be an absolute http(s) URL')
        }
      }
      source = { ...(file === undefined ? {} : { file }), ...(url === undefined ? {} : { url }), ...(note === undefined ? {} : { note }) }
    }
  }
  if (raw.demo !== undefined && typeof raw.demo !== 'boolean') issues.push('demo: must be a boolean')
  let declaredTranslation
  if (raw.translation !== undefined) {
    if (!isObject(raw.translation)) {
      issues.push('translation: must be an object')
    } else {
      expectedKeys(raw.translation, ['status', 'translated', 'total'], 'translation', issues)
      const status = raw.translation.status
      if (status !== 'draft' && status !== 'complete') issues.push('translation.status: must be "draft" or "complete"')
      const translated = raw.translation.translated
      const total = raw.translation.total
      if (!Number.isInteger(translated) || translated < 0) issues.push('translation.translated: must be a non-negative integer')
      if (!Number.isInteger(total) || total < 0) issues.push('translation.total: must be a non-negative integer')
      if (Number.isInteger(translated) && Number.isInteger(total) && translated > total) {
        issues.push('translation.translated: must not exceed translation.total')
      }
      if (status === 'draft' || status === 'complete') declaredTranslation = { status, translated, total }
    }
  }
  const sourcePdf = stringField(raw, 'sourcePdf', 'document', issues, { max: 2000 })
  if (sourcePdf !== undefined && !/\.pdf$/i.test(sourcePdf)) issues.push('sourcePdf: must point to a .pdf file')

  const seenSectionIds = new Set()
  const seenSentenceIds = new Set()
  const counters = { sentences: 0, blocks: 0 }
  const sections = []
  if (!Array.isArray(raw.sections) || raw.sections.length === 0) {
    issues.push('sections: must be a non-empty array')
  } else {
    if (raw.sections.length > MAX_SECTIONS) issues.push(`sections: ${raw.sections.length} sections exceeds the ${MAX_SECTIONS}-section limit`)
    for (let sectionIndex = 0; sectionIndex < raw.sections.length; sectionIndex += 1) {
      const sectionRaw = raw.sections[sectionIndex]
      const path = `sections[${sectionIndex}]`
      if (!isObject(sectionRaw)) {
        issues.push(`${path}: must be an object`)
        continue
      }
      expectedKeys(sectionRaw, ['id', 'heading', 'blocks'], path, issues)
      const sectionId = stringField(sectionRaw, 'id', path, issues, {
        required: true,
        max: 80,
        pattern: SLUG,
        patternHint: 'use a lowercase kebab-case id',
      })
      if (sectionId !== undefined) {
        if (seenSectionIds.has(sectionId)) issues.push(`${path}.id: duplicate section id "${sectionId}"`)
        else seenSectionIds.add(sectionId)
      }
      const heading = localizedText(sectionRaw.heading, `${path}.heading`, issues)
      const blocks = []
      if (!Array.isArray(sectionRaw.blocks) || sectionRaw.blocks.length === 0) {
        issues.push(`${path}.blocks: must be a non-empty array`)
      } else {
        for (let blockIndex = 0; blockIndex < sectionRaw.blocks.length; blockIndex += 1) {
          const block = parseBlock(sectionRaw.blocks[blockIndex], `${path}.blocks[${blockIndex}]`, issues, seenSentenceIds, counters)
          if (block !== undefined) blocks.push(block)
        }
      }
      if (sectionId !== undefined && heading !== undefined && blocks.length > 0) {
        sections.push({ id: sectionId, heading, blocks })
      }
    }
  }

  if (counters.blocks > MAX_BLOCKS) issues.push(`blocks: ${counters.blocks} blocks exceeds the ${MAX_BLOCKS}-block limit`)
  if (counters.sentences > MAX_SENTENCES) issues.push(`sentences: ${counters.sentences} pairs exceeds the ${MAX_SENTENCES}-pair limit`)
  if (counters.sentences === 0) issues.push('sections: at least one prose sentence pair is required')

  // Count translation units: title, subtitle, headings, and every prose
  // sentence. Draft editions may leave any of them at the placeholder.
  let unitTotal = 0
  let unitPending = 0
  const countUnit = (zh) => {
    unitTotal += 1
    if (isPendingTranslation(zh)) unitPending += 1
  }
  if (title !== undefined) countUnit(title.zh)
  if (subtitle !== undefined) countUnit(subtitle.zh)
  for (const section of sections) {
    countUnit(section.heading.zh)
    for (const block of section.blocks) {
      if (block.kind !== 'paragraph') continue
      for (const sentence of block.sentences) countUnit(sentence.zh)
    }
  }
  const draft = options.draft === true
  if (!draft && unitPending > 0) {
    issues.push(`${unitPending} translation unit${unitPending === 1 ? '' : 's'} still use the pending placeholder; merge the remaining chunks or publish with draft: true`)
  }
  if (!draft && declaredTranslation?.status === 'draft') {
    issues.push('translation.status: a final publish cannot be marked as a draft')
  }

  if (issues.length > 0) throw new PaperShapeError(issues)

  const now = options.now instanceof Date ? options.now : new Date()
  const stamp = now.toISOString()
  return {
    schemaVersion: PAPER_SCHEMA_VERSION,
    id,
    title,
    ...(subtitle === undefined ? {} : { subtitle }),
    authors,
    ...(venue === undefined ? {} : { venue }),
    ...(year === undefined ? {} : { year }),
    ...(source === undefined ? {} : { source }),
    ...(raw.demo === true ? { demo: true } : {}),
    ...(sourcePdf === undefined ? {} : { sourcePdf }),
    ...(draft
      ? { translation: { status: unitPending > 0 ? 'draft' : 'complete', translated: unitTotal - unitPending, total: unitTotal } }
      : declaredTranslation === undefined ? {} : { translation: declaredTranslation }),
    createdAt: options.createdAt ?? stamp,
    updatedAt: stamp,
    sentenceCount: counters.sentences,
    blockCount: counters.blocks,
    sections,
  }
}

/**
 * Build the small metadata row the library route sends before a reader opens.
 * @param {Record<string, any>} paper - canonical document.
 */
export function paperLibraryEntry(paper) {
  let firstEn = ''
  let firstZh = ''
  for (const section of paper.sections) {
    for (const block of section.blocks) {
      if (block.kind !== 'paragraph') continue
      const sentence = block.sentences[0]
      if (sentence !== undefined) {
        firstEn = sentence.en.length > 240 ? `${sentence.en.slice(0, 239)}…` : sentence.en
        firstZh = sentence.zh.length > 180 ? `${sentence.zh.slice(0, 179)}…` : sentence.zh
        break
      }
    }
    if (firstEn !== '') break
  }
  return {
    id: paper.id,
    title: paper.title,
    ...(paper.subtitle === undefined ? {} : { subtitle: paper.subtitle }),
    authors: paper.authors,
    ...(paper.venue === undefined ? {} : { venue: paper.venue }),
    ...(paper.year === undefined ? {} : { year: paper.year }),
    ...(paper.demo === true ? { demo: true } : {}),
    ...(paper.pdf === undefined ? {} : { hasPdf: true, pageCount: paper.pdf.pageCount ?? paper.pdf.pages?.length ?? 0 }),
    sentenceCount: paper.sentenceCount,
    blockCount: paper.blockCount,
    sections: paper.sections.length,
    updatedAt: paper.updatedAt,
    ...(paper.translation === undefined ? {} : { translation: paper.translation }),
    preview: { en: firstEn, zh: isPendingTranslation(firstZh) ? '' : firstZh },
  }
}
