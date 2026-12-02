/**
 * Host-side buffered HTTP routes backing the GenUI / 活页 3-tab browser panel.
 *
 * Security invariants:
 *   - Every route sets `requestBody: 'buffered'`.
 *   - Every workspace path passes through `withinWorkspace` (rejecting blank paths,
 *     traversal, symlink escapes, dangling symlinks, and macOS `/var` drift).
 *   - Every write shares `ctx.genui.withFileWrite` and uses atomic temp+rename writes.
 *
 * @module @louisultra/dsh-genui/http
 */
import { createHash } from 'node:crypto'
import { mkdir, readFile, realpath, rename, stat, unlink, writeFile } from 'node:fs/promises'
import { dirname, relative, resolve, sep } from 'node:path'
import {
  compileWidgetToHtml,
  defaultHtmlOutputPath,
  hasGenUiExtension,
  hasHtmlExtension,
  isGenUiError,
  listBundledExamples,
  listBundledSkills,
  parseWidget,
  recordWidgetProgress,
  scanWorkspaceWidgets,
  summarizeWidgetProgress,
  validateWidget,
  widgetItemCount,
  withinWorkspace,
  type WidgetKind,
} from './core/index.ts'

export interface ConnectionLike {
  readonly fetch?: {
    readonly register?: (route: {
      readonly path: string
      readonly methods: readonly string[]
      readonly requestBody?: 'buffered' | 'streaming'
      readonly fetch: (request: Request) => Promise<Response>
    }) => unknown
  }
}

export interface HttpContext {
  /** Workspace root resolved from the explicit request query or single registered workspace. */
  readonly workspace: (request: Request) => string
  readonly workspaces?: () => Array<{ id: string; path: string }>
  readonly log?: (message: string) => void
  readonly withWrite?: <T>(path: string, task: () => Promise<T>) => Promise<T>
  readonly maxWidgetsPerScan?: number
}

const JSON_HEADERS = { 'content-type': 'application/json; charset=utf-8' } as const

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: JSON_HEADERS })
}

function safeUrl(request: Request): URL | undefined {
  try {
    return new URL(request.url)
  } catch {
    return undefined
  }
}

async function readJsonBody(request: Request): Promise<Record<string, unknown> | undefined> {
  try {
    const raw = await request.text()
    if (raw.trim().length === 0) return {}
    const parsed = JSON.parse(raw) as unknown
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return undefined
    return parsed as Record<string, unknown>
  } catch {
    return undefined
  }
}

async function writeTextAtomic(path: string, content: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true })
  const temp = `${path}.genui-tmp-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`
  try {
    await writeFile(temp, content, 'utf8')
    await rename(temp, path)
  } catch (error) {
    await unlink(temp).catch(() => undefined)
    throw error
  }
}

export function registerHttp(ctx: HttpContext, connection: ConnectionLike | undefined): boolean {
  const register = connection?.fetch?.register
  if (typeof register !== 'function') return false

  const withWrite = ctx.withWrite ?? (async <T>(_path: string, task: () => Promise<T>) => task())

  const requireWorkspace = (request: Request): { workspace: string } | { error: Response } => {
    try {
      return { workspace: ctx.workspace(request) }
    } catch (error) {
      return { error: json({ error: error instanceof Error ? error.message : String(error) }, 400) }
    }
  }

  // 1. List registered workspaces
  register({
    path: '/api/genui/workspaces',
    methods: ['GET'],
    requestBody: 'buffered',
    fetch: async () => json({ workspaces: ctx.workspaces?.() ?? [] }),
  })

  // 2. Scan workspace *.genui.json widgets
  register({
    path: '/api/genui/widgets',
    methods: ['GET'],
    requestBody: 'buffered',
    fetch: async (request) => {
      const ws = requireWorkspace(request)
      if ('error' in ws) return ws.error
      const url = safeUrl(request)
      const kindParam = url?.searchParams.get('kind') ?? undefined
      const kind: WidgetKind | undefined =
        kindParam === 'quiz' || kindParam === 'plotter' || kindParam === 'walkthrough' || kindParam === 'flashcards'
          ? kindParam
          : undefined
      const widgets = await scanWorkspaceWidgets(ws.workspace, {
        ...(kind !== undefined ? { kind } : {}),
        ...(ctx.maxWidgetsPerScan !== undefined ? { maxWidgets: ctx.maxWidgetsPerScan } : {}),
      })
      return json({ workspace: ws.workspace, total: widgets.length, widgets })
    },
  })

  // 3. Load single workspace widget
  register({
    path: '/api/genui/widget',
    methods: ['GET'],
    requestBody: 'buffered',
    fetch: async (request) => {
      const ws = requireWorkspace(request)
      if ('error' in ws) return ws.error
      const url = safeUrl(request)
      const rawPath = url?.searchParams.get('path') ?? ''
      if (!hasGenUiExtension(rawPath)) {
        return json({ error: '仅支持读取工作区内的 .genui.json 教具文件。' }, 400)
      }
      const canonical = await withinWorkspace(ws.workspace, rawPath)
      if (canonical === undefined) {
        return json({ error: '请求路径超出当前工作区边界或命中符号链接逃逸。' }, 403)
      }
      const root = await realpath(resolve(ws.workspace)).catch(() => resolve(ws.workspace))
      const display = relative(root, canonical).split(sep).join('/')

      let text: string
      let revision = ''
      try {
        const [content, info] = await Promise.all([readFile(canonical, 'utf8'), stat(canonical)])
        text = content
        const hash = createHash('sha256').update(content, 'utf8').digest('hex').slice(0, 10)
        revision = `${Math.trunc(info.mtimeMs)}:${info.size}:${hash}`
      } catch {
        return json({ error: `未找到教具文件：${display}` }, 404)
      }

      let parsed: unknown
      try {
        parsed = JSON.parse(text) as unknown
      } catch (error) {
        return json({
          path: display,
          valid: false,
          errors: [{ path: '', message: `JSON 解析失败：${error instanceof Error ? error.message : String(error)}` }],
          warnings: [],
        }, 200)
      }

      const validated = validateWidget(parsed)
      if (!validated.valid || validated.widget === undefined) {
        return json({
          path: display,
          valid: false,
          errors: validated.errors,
          warnings: validated.warnings,
        }, 200)
      }
      return json({
        path: display,
        valid: true,
        revision,
        widget: validated.widget,
        itemCount: widgetItemCount(validated.widget),
        progressSummary: summarizeWidgetProgress(validated.widget),
        warnings: validated.warnings,
      })
    },
  })

  // 4. Validate widget (by workspace path or inline JSON payload)
  register({
    path: '/api/genui/validate',
    methods: ['POST'],
    requestBody: 'buffered',
    fetch: async (request) => {
      const body = await readJsonBody(request)
      if (body === undefined) return json({ error: '请求体必须为 JSON 对象。' }, 400)

      if (typeof body.path === 'string' && body.path.trim().length > 0) {
        const ws = requireWorkspace(request)
        if ('error' in ws) return ws.error
        if (!hasGenUiExtension(body.path)) {
          return json({ error: '仅支持校验 .genui.json 文件。' }, 400)
        }
        const canonical = await withinWorkspace(ws.workspace, body.path)
        if (canonical === undefined) {
          return json({ error: '请求路径超出当前工作区边界。' }, 403)
        }
        let text: string
        try {
          text = await readFile(canonical, 'utf8')
        } catch {
          return json({ error: '指定教具文件不存在或不可读。' }, 404)
        }
        try {
          const parsed = JSON.parse(text) as unknown
          const res = validateWidget(parsed)
          return json({
            valid: res.valid,
            errors: res.errors,
            warnings: res.warnings,
            ...(res.widget !== undefined ? { id: res.widget.id, kind: res.widget.kind, title: res.widget.title, itemCount: widgetItemCount(res.widget) } : {}),
          })
        } catch (error) {
          return json({
            valid: false,
            errors: [{ path: '', message: error instanceof Error ? error.message : String(error) }],
            warnings: [],
          })
        }
      }

      if (body.widget !== undefined) {
        let candidate: unknown = body.widget
        if (typeof candidate === 'string') {
          try {
            candidate = JSON.parse(candidate) as unknown
          } catch (error) {
            return json({
              valid: false,
              errors: [{ path: '', message: error instanceof Error ? error.message : String(error) }],
              warnings: [],
            })
          }
        }
        const res = validateWidget(candidate)
        return json({
          valid: res.valid,
          errors: res.errors,
          warnings: res.warnings,
          ...(res.widget !== undefined ? { id: res.widget.id, kind: res.widget.kind, title: res.widget.title, itemCount: widgetItemCount(res.widget) } : {}),
        })
      }

      return json({ error: '请提供 path 或 widget 字段。' }, 400)
    },
  })

  // 5. Record progress (quiz answers, flashcard ratings, walkthrough steps, plotter sliders)
  register({
    path: '/api/genui/progress',
    methods: ['POST'],
    requestBody: 'buffered',
    fetch: async (request) => {
      const ws = requireWorkspace(request)
      if ('error' in ws) return ws.error
      const body = await readJsonBody(request)
      if (body === undefined) return json({ error: '请求体必须为 JSON 对象。' }, 400)
      const rawPath = typeof body.path === 'string' ? body.path : ''
      if (!hasGenUiExtension(rawPath)) {
        return json({ error: '仅支持更新工作区内的 .genui.json 教具进度。' }, 400)
      }
      const canonical = await withinWorkspace(ws.workspace, rawPath)
      if (canonical === undefined) {
        return json({ error: '请求路径超出当前工作区边界。' }, 403)
      }
      const root = await realpath(resolve(ws.workspace)).catch(() => resolve(ws.workspace))
      const display = relative(root, canonical).split(sep).join('/')

      try {
        const updated = await withWrite(canonical, async () => {
          const text = await readFile(canonical, 'utf8')
          const widget = parseWidget(JSON.parse(text) as unknown)
          const next = recordWidgetProgress(widget, body)
          await writeTextAtomic(canonical, `${JSON.stringify(next, null, 2)}\n`)
          return next
        })
        return json({
          path: display,
          widget: updated,
          progress: updated.progress,
          progressSummary: summarizeWidgetProgress(updated),
        })
      } catch (error) {
        if (isGenUiError(error)) {
          return json({ error: error.message, code: error.code }, 400)
        }
        ctx.log?.(`genui progress update failed: ${error instanceof Error ? error.message : String(error)}`)
        return json({ error: '无法保存教具进度，请检查文件是否存在且可写。' }, 500)
      }
    },
  })

  // 6. Export offline self-contained interactive HTML handout
  register({
    path: '/api/genui/export',
    methods: ['POST'],
    requestBody: 'buffered',
    fetch: async (request) => {
      const ws = requireWorkspace(request)
      if ('error' in ws) return ws.error
      const body = await readJsonBody(request)
      if (body === undefined) return json({ error: '请求体必须为 JSON 对象。' }, 400)
      const rawPath = typeof body.path === 'string' ? body.path : ''
      if (!hasGenUiExtension(rawPath)) {
        return json({ error: '源路径必须为工作区内的 .genui.json 文件。' }, 400)
      }
      const canonicalSrc = await withinWorkspace(ws.workspace, rawPath)
      if (canonicalSrc === undefined) {
        return json({ error: '源路径超出当前工作区边界。' }, 403)
      }
      const root = await realpath(resolve(ws.workspace)).catch(() => resolve(ws.workspace))
      const srcDisplay = relative(root, canonicalSrc).split(sep).join('/')

      const desiredOut = typeof body.output === 'string' && body.output.trim().length > 0
        ? body.output.trim()
        : defaultHtmlOutputPath(srcDisplay)
      if (!hasHtmlExtension(desiredOut)) {
        return json({ error: '导出目标必须以 .html 或 .htm 结尾。' }, 400)
      }
      const canonicalOut = await withinWorkspace(ws.workspace, desiredOut)
      if (canonicalOut === undefined) {
        return json({ error: '导出路径超出当前工作区边界。' }, 403)
      }
      const outDisplay = relative(root, canonicalOut).split(sep).join('/')

      try {
        const text = await readFile(canonicalSrc, 'utf8')
        const widget = parseWidget(JSON.parse(text) as unknown)
        const titleOverride = typeof body.title === 'string' && body.title.trim().length > 0 ? body.title.trim() : undefined
        const html = compileWidgetToHtml(widget, {
          ...(titleOverride !== undefined ? { titleOverride } : {}),
        })
        await withWrite(canonicalOut, async () => {
          await writeTextAtomic(canonicalOut, html)
        })
        return json({
          source: srcDisplay,
          output: outDisplay,
          kind: widget.kind,
          title: titleOverride ?? widget.title,
          sizeBytes: Buffer.byteLength(html, 'utf8'),
          selfContained: true,
          evalFree: true,
        })
      } catch (error) {
        if (isGenUiError(error)) {
          return json({ error: error.message, code: error.code }, 400)
        }
        ctx.log?.(`genui export failed: ${error instanceof Error ? error.message : String(error)}`)
        return json({ error: '导出离线 HTML 失败，请检查源文件是否存在。' }, 500)
      }
    },
  })

  // 7. List bundled synthetic examples
  register({
    path: '/api/genui/examples',
    methods: ['GET'],
    requestBody: 'buffered',
    fetch: async () => {
      const examples = await listBundledExamples()
      return json({
        examples: examples.map(ex => ({
          fileName: ex.fileName,
          id: ex.id,
          kind: ex.kind,
          title: ex.title,
          ...(ex.subject !== undefined ? { subject: ex.subject } : {}),
          ...(ex.description !== undefined ? { description: ex.description } : {}),
        })),
      })
    },
  })

  // 8. Copy a bundled synthetic example into workspace `genui-examples/`
  register({
    path: '/api/genui/seed-example',
    methods: ['POST'],
    requestBody: 'buffered',
    fetch: async (request) => {
      const ws = requireWorkspace(request)
      if ('error' in ws) return ws.error
      const body = await readJsonBody(request)
      if (body === undefined) return json({ error: '请求体必须为 JSON 对象。' }, 400)
      const exampleId = typeof body.id === 'string' ? body.id.trim() : ''
      const examples = await listBundledExamples()
      const chosen = exampleId.length > 0 ? examples.find(e => e.id === exampleId) : examples[0]
      if (chosen === undefined) {
        return json({ error: '未找到指定的内置示例教具。' }, 404)
      }
      const targetRel = `genui-examples/${chosen.fileName}`
      const canonical = await withinWorkspace(ws.workspace, targetRel)
      if (canonical === undefined) {
        return json({ error: '目标路径超出当前工作区边界。' }, 403)
      }
      const nowIso = new Date().toISOString()
      const payload = { ...chosen.widget, createdAt: nowIso, updatedAt: nowIso }
      await withWrite(canonical, async () => {
        await writeTextAtomic(canonical, `${JSON.stringify(payload, null, 2)}\n`)
      })
      return json({ path: targetRel, id: chosen.id, kind: chosen.kind, title: chosen.title })
    },
  })

  // 9. List bundled original skills
  register({
    path: '/api/genui/skills',
    methods: ['GET'],
    requestBody: 'buffered',
    fetch: async () => {
      const skills = await listBundledSkills()
      return json({
        skills: skills.map(s => ({
          name: s.name,
          description: s.description,
          ...(s.whenToUse !== undefined ? { whenToUse: s.whenToUse } : {}),
          provider: s.provider,
        })),
      })
    },
  })

  return true
}
