/**
 * Paper Reader HTTP surface.
 *
 * Two registration styles meet here because the Host exposes both:
 * prefix resources use the Web `Request`/`Response` API, while exact handlers
 * receive Node's `IncomingMessage`/`ServerResponse`. Uploads and assets are
 * streamed so an 80 MiB PDF or a 100-page edition never sits in memory.
 *
 * @module http
 */

import { createReadStream } from 'node:fs'
import { mkdir, open, rename, rm, stat, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import path from 'node:path'
import { Readable } from 'node:stream'
import { MAX_PDF_BYTES } from './pdf-layout.js'
import {
  ASSET_CONTENT_TYPES,
  ASSET_NAME,
  INBOX_DIR,
  PAPER_ID,
  listPapers,
  paperAssetsDir,
  readPaperDocument,
  removePaper,
} from './library.js'

export const API_PREFIX = '/paper-reader/api'
export const MAX_UPLOAD_BYTES = MAX_PDF_BYTES
const MAX_DELETE_BODY_BYTES = 64 * 1024

function jsonHeaders(length) {
  return {
    'content-type': 'application/json; charset=utf-8',
    'content-length': String(length),
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'cross-origin-resource-policy': 'same-origin',
  }
}

function jsonResponse(status, value, { head = false } = {}) {
  const body = JSON.stringify(value)
  return new Response(head ? null : body, { status, headers: jsonHeaders(Buffer.byteLength(body)) })
}

function errorResponse(status, message, head = false) {
  return jsonResponse(status, { error: message }, { head })
}

function textJsonResponse(text, head = false) {
  return new Response(head ? null : text, { status: 200, headers: jsonHeaders(Buffer.byteLength(text)) })
}

function isOwner(peer) {
  return peer === undefined || peer.principal?.kind === 'owner'
}

function parsePaperId(raw) {
  return typeof raw === 'string' && PAPER_ID.test(raw) ? raw : undefined
}

function sendNodeJson(response, status, value) {
  const body = JSON.stringify(value)
  response.writeHead(status, jsonHeaders(Buffer.byteLength(body)))
  response.end(body)
}

async function readRequestBody(request, limit) {
  const chunks = []
  let size = 0
  for await (const chunk of request) {
    size += chunk.length
    if (size > limit) {
      const error = new Error('The request body is too large')
      error.code = 'BODY_TOO_LARGE'
      throw error
    }
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

function safeUploadName(raw) {
  if (typeof raw !== 'string' || raw.trim() === '') return 'paper.pdf'
  let decoded
  try {
    decoded = decodeURIComponent(raw)
  } catch {
    decoded = raw
  }
  const base = path.basename(decoded)
    .replace(/[^\p{L}\p{N}._-]+/gu, '-')
    .replace(/^[.-]+/, '')
    .slice(0, 160)
  if (base === '') return 'paper.pdf'
  return /\.pdf$/i.test(base) ? base : `${base}.pdf`
}

async function uniqueInboxPath(name) {
  const extension = path.extname(name)
  const stem = path.basename(name, extension)
  let candidate = path.join(INBOX_DIR, name)
  let counter = 2
  while (true) {
    try {
      await stat(candidate)
      candidate = path.join(INBOX_DIR, `${stem}-${counter}${extension}`)
      counter += 1
    } catch (error) {
      if (error?.code === 'ENOENT') return candidate
      throw error
    }
  }
}

async function writeLatestUpload(record) {
  const temporary = path.join(INBOX_DIR, `.${randomUUID()}.latest.tmp`)
  try {
    await writeFile(temporary, `${JSON.stringify(record, null, 2)}\n`, 'utf8')
    await rename(temporary, path.join(INBOX_DIR, 'latest.json'))
  } catch (error) {
    await rm(temporary, { force: true }).catch(() => {})
    throw error
  }
}

function hasPdfMagic(head) {
  return head.length >= 5 && head.toString('latin1') === '%PDF-'
}

/**
 * Stream a PDF into the inbox. The first bytes are checked before anything is
 * announced, and the size cap is enforced while writing instead of after
 * buffering the whole body.
 */
async function handleUpload(request, response) {
  if (request.method !== 'POST') {
    sendNodeJson(response, 405, { error: 'Method not allowed' })
    return
  }
  const declaredLength = Number(request.headers['content-length'])
  if (Number.isFinite(declaredLength) && declaredLength > MAX_UPLOAD_BYTES) {
    sendNodeJson(response, 413, { error: 'The uploaded PDF exceeds the 80 MiB limit' })
    return
  }

  const name = safeUploadName(request.headers['x-paper-reader-filename'])
  const temporary = path.join(INBOX_DIR, `.${randomUUID()}.upload`)
  let handle
  let bytes = 0
  let head = Buffer.alloc(0)
  try {
    await mkdir(INBOX_DIR, { recursive: true })
    handle = await open(temporary, 'w')
    for await (const chunk of request) {
      bytes += chunk.length
      if (bytes > MAX_UPLOAD_BYTES) {
        const error = new Error('The uploaded PDF exceeds the 80 MiB limit')
        error.code = 'UPLOAD_TOO_LARGE'
        throw error
      }
      if (head.length < 5) {
        head = Buffer.concat([head, chunk.subarray(0, 5 - head.length)])
        if (head.length === 5 && !hasPdfMagic(head)) {
          const error = new Error('The uploaded file is not a PDF')
          error.code = 'NOT_PDF'
          throw error
        }
      }
      await handle.write(chunk)
    }
    if (bytes === 0 || !hasPdfMagic(head)) {
      const error = new Error('The uploaded file is not a PDF')
      error.code = 'NOT_PDF'
      throw error
    }
    await handle.close()
    handle = undefined
    const target = await uniqueInboxPath(name)
    await rename(temporary, target)
    const record = {
      name: path.basename(target),
      path: target,
      bytes,
      uploadedAt: new Date().toISOString(),
    }
    await writeLatestUpload(record)
    sendNodeJson(response, 200, { ok: true, inboxDir: INBOX_DIR, ...record })
  } catch (error) {
    if (handle !== undefined) await handle.close().catch(() => {})
    await rm(temporary, { force: true }).catch(() => {})
    if (error?.code === 'UPLOAD_TOO_LARGE') {
      sendNodeJson(response, 413, { error: error.message })
      return
    }
    if (error?.code === 'NOT_PDF') {
      sendNodeJson(response, 400, { error: error.message })
      return
    }
    console.error('[paper-reader] upload failed:', error)
    sendNodeJson(response, 500, { error: 'Could not save the uploaded PDF' })
  }
}

async function handleDeletePaper(request, response) {
  if (request.method !== 'POST') {
    sendNodeJson(response, 405, { error: 'Method not allowed' })
    return
  }
  try {
    const bytes = await readRequestBody(request, MAX_DELETE_BODY_BYTES)
    let body
    try {
      body = bytes.length === 0 ? undefined : JSON.parse(bytes.toString('utf8'))
    } catch {
      sendNodeJson(response, 400, { error: 'Malformed JSON body' })
      return
    }
    const paperId = parsePaperId(body?.id)
    if (paperId === undefined) {
      sendNodeJson(response, 400, { error: 'Invalid paper id' })
      return
    }
    await removePaper(paperId)
    sendNodeJson(response, 200, { ok: true, id: paperId })
  } catch (error) {
    if (error?.code === 'BODY_TOO_LARGE') {
      sendNodeJson(response, 413, { error: error.message })
      return
    }
    console.error('[paper-reader] delete failed:', error)
    sendNodeJson(response, 500, { error: 'Could not delete the paper' })
  }
}

function findPaperIdFromPath(pathname) {
  const match = new RegExp(`^${API_PREFIX}/paper/([^/]+)$`).exec(pathname)
  if (match === null) return undefined
  try {
    return parsePaperId(decodeURIComponent(match[1]))
  } catch {
    return undefined
  }
}

function findAssetFromPath(pathname) {
  const match = new RegExp(`^${API_PREFIX}/asset/([^/]+)/([^/]+)$`).exec(pathname)
  if (match === null) return undefined
  try {
    const id = parsePaperId(decodeURIComponent(match[1]))
    const name = decodeURIComponent(match[2])
    if (id === undefined || !ASSET_NAME.test(name)) return undefined
    return { id, name }
  } catch {
    return undefined
  }
}

/**
 * Parse a single `bytes=` range. Multi-range requests fall back to the full
 * representation, which browsers and PDF viewers accept.
 * @param {string | null} header
 * @param {number} size
 */
function parseRange(header, size) {
  if (typeof header !== 'string') return undefined
  const match = /^bytes=(\d*)-(\d*)$/i.exec(header.trim())
  if (match === null) return undefined
  const hasStart = match[1] !== ''
  const hasEnd = match[2] !== ''
  if (!hasStart && !hasEnd) return undefined
  let start
  let end
  if (hasStart) {
    start = Number(match[1])
    end = hasEnd ? Number(match[2]) : size - 1
  } else {
    const suffix = Number(match[2])
    if (!Number.isFinite(suffix) || suffix <= 0) return undefined
    start = Math.max(0, size - suffix)
    end = size - 1
  }
  if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= size) {
    return { invalid: true, size }
  }
  return { start, end: Math.min(end, size - 1) }
}

function assetResponse(request, info, filePath, contentType, versioned) {
  const size = info.size
  const head = request.method === 'HEAD'
  const range = parseRange(request.headers.get('range'), size)
  if (range?.invalid === true) {
    return new Response(null, {
      status: 416,
      headers: {
        'content-range': `bytes */${size}`,
        'accept-ranges': 'bytes',
        'cache-control': 'public, max-age=3600',
      },
    })
  }
  const start = range?.start ?? 0
  const end = range?.end ?? Math.max(0, size - 1)
  const headers = new Headers({
    'content-type': contentType,
    'content-length': String(size === 0 ? 0 : end - start + 1),
    'cache-control': versioned ? 'public, max-age=31536000, immutable' : 'public, max-age=3600',
    'accept-ranges': 'bytes',
    'x-content-type-options': 'nosniff',
    'cross-origin-resource-policy': 'same-origin',
  })
  if (range !== undefined) headers.set('content-range', `bytes ${start}-${end}/${size}`)
  if (contentType.startsWith('image/svg+xml')) {
    headers.set('content-security-policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox")
  }
  if (contentType === 'application/pdf') {
    headers.set('content-disposition', 'inline; filename="paper.pdf"')
  }
  if (head || size === 0) return new Response(null, { status: range === undefined ? 200 : 206, headers })
  const stream = createReadStream(filePath, { start, end })
  return new Response(Readable.toWeb(stream), { status: range === undefined ? 200 : 206, headers })
}

/**
 * Same-origin, read-only API used by the browser panel.
 * @param {Request} request
 * @param {any} peer
 */
export async function servePaperApi(request, peer) {
  const head = request.method === 'HEAD'
  try {
    if (!isOwner(peer)) return errorResponse(403, 'Forbidden', head)
    const url = new URL(request.url)
    const pathname = url.pathname

    // The Host only routes GET/HEAD to a prefix resource; mutations use the
    // exact upload/delete handlers registered in index.js.
    if (pathname === `${API_PREFIX}/library`) {
      return jsonResponse(200, { papers: await listPapers() }, { head })
    }
    const paperId = findPaperIdFromPath(pathname)
    if (paperId !== undefined) {
      try {
        const document = await readPaperDocument(paperId)
        return textJsonResponse(document.text, head)
      } catch (error) {
        if (error?.code === 'ENOENT') return errorResponse(404, 'Paper not found', head)
        throw error
      }
    }
    const asset = findAssetFromPath(pathname)
    if (asset !== undefined) {
      const extension = path.extname(asset.name).toLowerCase()
      const contentType = ASSET_CONTENT_TYPES[extension]
      if (contentType === undefined) return errorResponse(404, 'Asset not found', head)
      const filePath = path.join(paperAssetsDir(asset.id), asset.name)
      let info
      try {
        info = await stat(filePath)
      } catch (error) {
        if (error?.code === 'ENOENT') return errorResponse(404, 'Asset not found', head)
        throw error
      }
      if (!info.isFile()) return errorResponse(404, 'Asset not found', head)
      return assetResponse(request, info, filePath, contentType, url.searchParams.has('v'))
    }
    return errorResponse(404, 'Not found', head)
  } catch (error) {
    console.error('[paper-reader] API failure:', error)
    return errorResponse(500, 'Paper Reader could not read the library', head)
  }
}

export { handleDeletePaper, handleUpload }
