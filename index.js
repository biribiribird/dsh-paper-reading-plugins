/**
 * Paper Reader — Host half.
 *
 * Owns the sentence-aligned paper library, the same-origin read-only API the
 * browser panel consumes, the `paper_reader_publish` tool the bundled skill
 * calls, and the `paper-reader` skill itself. Documents live under
 * `$DSH_HOME/paper-reader/<paper-id>.json`; no paper content is folded into
 * the Session log or sent to a model by this plugin.
 *
 * Storage and publish logic live in `lib/library.js`, the HTTP surface in
 * `lib/http.js`, and PDF geometry in `lib/pdf-layout.js`; this entry point only
 * wires services and exposes the tool + skill.
 */

import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { API_PREFIX, handleDeletePaper, handleUpload, servePaperApi } from './lib/http.js'
import {
  cleanTemporaryFiles,
  publishPaperFile,
  seedLibraryIfAbsent,
} from './lib/library.js'

const PACKAGE_ROOT = path.dirname(fileURLToPath(import.meta.url))
const SKILL_DIR = path.join(PACKAGE_ROOT, 'skills', 'paper-reader')
const SKILL_FILE = path.join(SKILL_DIR, 'SKILL.md')
const SKILL_DESCRIPTION = 'Read a paper PDF into Paper Reader — extract its prose, figures, and tables, translate every prose sentence (including all appendix prose) into Chinese, keep the two languages sentence-aligned, and publish the bilingual paper for side-by-side reading. Use when the user asks to read, translate, add, or refresh a paper in Paper Reader.'

/** Host services required by the routes, publish tool, and skill registration. */
export const inject = ['webServer', 'tools']

function stripFrontmatter(markdown) {
  return markdown.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '')
}

/**
 * Resolve the skill's relative JSON path against the calling Session's
 * effective working directory.
 * @param {any} ctx
 * @param {any} exec
 * @param {string} rawPath
 */
function resolvePublishPath(ctx, exec, rawPath) {
  if (path.isAbsolute(rawPath)) return path.normalize(rawPath)
  let base
  const workingDirectory = ctx.get('workingDirectory')
  if (workingDirectory !== undefined && exec.agent !== undefined) {
    try {
      base = workingDirectory.get(exec.agent.session)
    } catch {
      base = undefined
    }
  }
  base ??= exec.agent?.session?.header?.cwd
  base ??= process.cwd()
  return path.resolve(base, rawPath)
}

function createPublishTool(ctx) {
  return {
    name: 'paper_reader_publish',
    description:
      'Publish a sentence-aligned bilingual paper into the Paper Reader library. Pass the path to the JSON prepared by the paper-reader skill. The tool validates the document, copies referenced images, and — when the JSON names a sourcePdf — renders the original PDF pages and maps sentence regions onto them. Pass draft:true for an incrementally translated edition whose missing Chinese strings use the pending placeholder; the reader then polls until the final publish. Pass reusePdf:true on a progress draft to keep the existing PDF pages and sentence rectangles instead of rendering them again.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        path: {
          type: 'string',
          description: 'Path to the paper-reader/v1 JSON file, absolute or relative to the current Session working directory.',
        },
        draft: {
          type: 'boolean',
          description: 'Publish a readable draft that still contains pending Chinese placeholders. Omit this on the final complete edition.',
        },
        reusePdf: {
          type: 'boolean',
          description: 'Keep the existing PDF pages and sentence rectangles for a progress draft instead of rendering the source PDF again.',
        },
      },
      required: ['path'],
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          id: { type: 'string' },
          title: { type: 'string' },
          sentences: { type: 'integer' },
          blocks: { type: 'integer' },
          updatedAt: { type: 'string' },
          library: { type: 'string' },
          pages: { type: 'integer' },
          mapped: { type: 'integer' },
          unmapped: { type: 'integer' },
          unmappedIds: { type: 'array', items: { type: 'string' } },
          draft: { type: 'boolean' },
          translated: { type: 'integer' },
          total: { type: 'integer' },
        },
        required: ['id', 'title', 'sentences', 'blocks', 'updatedAt', 'library', 'pages', 'mapped', 'unmapped', 'unmappedIds', 'draft', 'translated', 'total'],
      },
      render(_args, value) {
        const pdfNote = value.pages > 0
          ? ` Mapped ${value.mapped} sentence region${value.mapped === 1 ? '' : 's'} across ${value.pages} original PDF page${value.pages === 1 ? '' : 's'}.`
          : ''
        const draftNote = value.draft
          ? ` Draft: ${value.translated}/${value.total} translation units are ready; the reader updates as more chunks publish.`
          : ''
        const warning = value.unmapped > 0
          ? ` ${value.unmapped} sentence${value.unmapped === 1 ? '' : 's'} could not be located in the PDF: ${value.unmappedIds.join(', ')}. Fix those sentence texts to match the PDF and republish.`
          : ''
        return [{
          type: 'text',
          text: `Published "${value.title}" as ${value.id}: ${value.sentences} sentence pairs in ${value.blocks} blocks.${pdfNote}${draftNote}${warning}`,
        }]
      },
    },
    async execute(args, exec) {
      if (typeof args !== 'object' || args === null || Array.isArray(args)) {
        throw new Error('Arguments must be an object with a "path" string')
      }
      const rawPath = args.path
      if (typeof rawPath !== 'string' || rawPath.trim() === '') {
        throw new Error('"path" must be a non-empty string')
      }
      const sourcePath = resolvePublishPath(ctx, exec, rawPath.trim())
      const published = await publishPaperFile(sourcePath, {
        draft: args.draft === true,
        reusePdf: args.reusePdf === true,
      })
      const paper = published.paper
      return {
        id: paper.id,
        title: paper.title.en,
        sentences: paper.sentenceCount,
        blocks: paper.blockCount,
        updatedAt: paper.updatedAt,
        library: '/paper-reader',
        pages: published.pdf?.pdf.pageCount ?? 0,
        mapped: published.pdf?.mapped ?? 0,
        unmapped: published.pdf?.unmapped.length ?? 0,
        unmappedIds: published.pdf?.unmapped ?? [],
        draft: paper.translation?.status === 'draft',
        translated: paper.translation?.translated ?? paper.sentenceCount,
        total: paper.translation?.total ?? paper.sentenceCount,
      }
    },
  }
}

function parseSkillDescription(markdown) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(markdown)
  if (match === null) return undefined
  const line = /^description:\s*(.+)$/m.exec(match[1])
  if (line === null) return undefined
  return line[1].trim().replace(/^["']|["']$/g, '')
}

/**
 * Register the library API, publish tool, bundled skill, and first-run sample.
 * @param {any} ctx
 */
export function apply(ctx) {
  ctx.effect(
    () => ctx.webServer.register({
      kind: 'prefix',
      path: API_PREFIX,
      resource: servePaperApi,
    }),
    'paper-reader: HTTP library',
  )

  ctx.effect(
    () => ctx.webServer.register({
      kind: 'exact',
      path: `${API_PREFIX}/upload`,
      handler: handleUpload,
    }),
    'paper-reader: PDF upload',
  )

  ctx.effect(
    () => ctx.webServer.register({
      kind: 'exact',
      path: `${API_PREFIX}/delete`,
      handler: handleDeletePaper,
    }),
    'paper-reader: paper delete',
  )

  ctx.effect(
    () => ctx.tools.register(createPublishTool(ctx)),
    'paper-reader: publish tool',
  )

  ctx.inject(['skills'], (scope) => {
    try {
      const skills = scope.get('skills')
      if (skills === undefined) return
      const markdown = readFileSync(SKILL_FILE, 'utf8')
      const content = stripFrontmatter(markdown)
      if (content.trim() === '') throw new Error('skill body is empty')
      const description = parseSkillDescription(markdown) ?? SKILL_DESCRIPTION
      scope.effect(
        () => skills.register({
          name: 'paper-reader',
          description,
          content,
          source: 'bundled',
          resourceBase: { kind: 'directory', path: SKILL_DIR },
        }),
        'paper-reader: skill',
      )
    } catch (error) {
      console.error('[paper-reader] failed to register the paper-reader skill:', error)
    }
  })

  void seedLibraryIfAbsent()
  void cleanTemporaryFiles().catch((error) => {
    console.warn('[paper-reader] temporary file cleanup failed:', error)
  })
}
