/**
 * Five deterministic model-facing GenUI tools registered over `ctx.genui` & `ctx.fs`:
 *   1. `genui_create_widget`: validates a declarative widget schema and writes `.genui.json` via `ctx.fs`
 *   2. `genui_list_widgets`: scans workspace `*.genui.json` artifacts with schema & mastery status
 *   3. `genui_validate_widget`: validates a workspace `.genui.json` file or inline widget payload
 *   4. `genui_record_progress`: updates quiz/flashcards/walkthrough/plotter mastery state atomically via `ctx.fs`
 *   5. `genui_export_html`: compiles a `.genui.json` widget into an offline self-contained interactive `.html` handout
 *
 * All file writes honor `sandboxPolicy`, workspace confinement (`withinWorkspace` + `fs.contains`),
 * and per-file serialized write locks (`ctx.genui.withFileWrite`).
 *
 * @module @louisultra/dsh-genui/tool
 */
import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type { ContentBlock } from '@deepseek-ai/dsh-llm'
import type { JsonValue } from '@deepseek-ai/dsh-util-values'
import type {} from '@deepseek-ai/dsh-fs'
import type {} from '@deepseek-ai/dsh-sandbox'
import { realpath } from 'node:fs/promises'
import { relative, sep } from 'node:path'
import {
  compileWidgetToHtml,
  defaultHtmlOutputPath,
  GenUiError,
  hasGenUiExtension,
  hasHtmlExtension,
  isGenUiError,
  parseWidget,
  recordWidgetProgress,
  scanWorkspaceWidgets,
  summarizeWidgetProgress,
  validateWidget,
  widgetItemCount,
  withinWorkspace,
  type WidgetKind,
} from '../core/index.ts'

export const name = 'tool-genui'
export const inject = ['tools', 'genui', 'fs']

export interface Config {
  /** Optional default subdirectory when scanning widgets if `directory` is omitted. */
  readonly defaultDirectory?: string
}

export const Config: z<Config> = z.object({
  defaultDirectory: z.string(),
})

function toToolError(error: unknown): Error {
  if (isGenUiError(error)) return error
  if (error instanceof Error) return error
  return new Error(String(error))
}

async function resolveWorkspaceRoot(
  ctx: Context,
  sessionCwd: string | undefined,
  signal: AbortSignal | undefined,
): Promise<string> {
  if (sessionCwd !== undefined && sessionCwd.trim().length > 0) {
    return await realpath(sessionCwd).catch(() => sessionCwd)
  }
  const fs = ctx.fs
  if (fs !== undefined) {
    const dot = await fs.resolve('.', { ...(signal !== undefined ? { signal } : {}) })
    const p = fs.processPath(dot)
    return await realpath(p).catch(() => p)
  }
  return await realpath(process.cwd()).catch(() => process.cwd())
}

async function resolveConfinedWorkspaceFile(
  ctx: Context,
  workspaceRoot: string,
  candidate: string,
  signal: AbortSignal | undefined,
): Promise<{ readonly canonical: string; readonly display: string }> {
  const canonical = await withinWorkspace(workspaceRoot, candidate)
  if (canonical === undefined) {
    throw new GenUiError(
      `path ${JSON.stringify(candidate)} escapes the workspace root`,
      'GENUI_WORKSPACE_ESCAPE',
    )
  }
  const fs = ctx.fs
  if (fs !== undefined) {
    const wsTarget = await fs.resolve(workspaceRoot, { ...(signal !== undefined ? { signal } : {}) })
    const fileTarget = await fs.resolve(canonical, { ...(signal !== undefined ? { signal } : {}) })
    if (!fs.contains(wsTarget, fileTarget)) {
      throw new GenUiError(
        `path ${JSON.stringify(candidate)} is outside the active filesystem root`,
        'GENUI_WORKSPACE_ESCAPE',
      )
    }
  }
  const display = relative(workspaceRoot, canonical).split(sep).join('/')
  return { canonical, display }
}

function parseJsonOrObject(input: unknown, fieldName: string): unknown {
  if (typeof input === 'string') {
    try {
      return JSON.parse(input) as unknown
    } catch (error) {
      throw new GenUiError(
        `${fieldName} is not valid JSON: ${error instanceof Error ? error.message : String(error)}`,
        'GENUI_SCHEMA_INVALID',
      )
    }
  }
  return input
}

export function apply(ctx: Context, config: Config = {}): void {
  const defaultDirectory = config.defaultDirectory

  // 1. genui_create_widget
  ctx.tools.register(defineTool({
    name: 'genui_create_widget',
    description: 'Validate a declarative GenUI widget specification (quiz, plotter, walkthrough, or flashcards — ZERO eval/HTML) and write it atomically as a workspace `.genui.json` artifact via ctx.fs honoring sandboxPolicy.',
    parameters: {
      path: {
        type: 'string',
        required: true,
        description: 'Workspace-relative target path ending in `.genui.json` (e.g. "widgets/oscillator.genui.json")',
      },
      widget: {
        type: 'json',
        required: true,
        description: 'Declarative widget JSON object (or JSON string) matching one of the 4 kinds: quiz, plotter, walkthrough, flashcards',
      },
      overwrite: {
        type: 'boolean',
        description: 'Whether to overwrite an existing `.genui.json` file (default true)',
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          path: { type: 'string' },
          id: { type: 'string' },
          kind: { type: 'string' },
          title: { type: 'string' },
          itemCount: { type: 'number' },
          valid: { type: 'boolean' },
          warnings: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                path: { type: 'string' },
                message: { type: 'string' },
              },
            },
          },
        },
      },
      render: (_args, value): ContentBlock[] => {
        const res = value as {
          path: string
          id: string
          kind: string
          title: string
          itemCount: number
          warnings: Array<{ path: string; message: string }>
        }
        const lines = [
          `Created GenUI widget (${res.kind}): ${res.title} [${res.id}] -> ${res.path} (${res.itemCount} items)`,
          ...res.warnings.map(w => `- warning (${w.path}): ${w.message}`),
        ]
        return [{ type: 'text', text: lines.join('\n') }]
      },
    },
    async execute(args, exec) {
      try {
        const fs = ctx.fs
        if (fs === undefined) throw new GenUiError('genui_create_widget requires the fs service', 'GENUI_IO')
        if (!hasGenUiExtension(args.path)) {
          throw new GenUiError(
            `widget path ${JSON.stringify(args.path)} must end with ".genui.json"`,
            'GENUI_INVALID_PATH',
          )
        }
        const workspaceRoot = await resolveWorkspaceRoot(ctx, exec.agent?.session.header.cwd, exec.signal)
        const { canonical, display } = await resolveConfinedWorkspaceFile(ctx, workspaceRoot, args.path, exec.signal)

        const rawPayload = parseJsonOrObject(args.widget, 'widget')
        const validation = validateWidget(rawPayload)
        if (!validation.valid || validation.widget === undefined) {
          const detail = validation.errors.slice(0, 6).map(e => (e.path ? `${e.path}: ${e.message}` : e.message)).join('; ')
          throw new GenUiError(`invalid GenUI widget schema: ${detail}`, 'GENUI_SCHEMA_INVALID')
        }

        const target = await fs.resolve(canonical, { signal: exec.signal })
        const overwrite = args.overwrite ?? true
        const sandboxPolicy = ctx.get('sandboxPolicy')?.resolve(exec.agent !== undefined ? { session: exec.agent.session } : {})
        const nowIso = new Date().toISOString()

        const normalized = {
          ...validation.widget,
          createdAt: validation.widget.createdAt ?? nowIso,
          updatedAt: nowIso,
        }
        const serialized = `${JSON.stringify(normalized, null, 2)}\n`

        await ctx.genui.withFileWrite(canonical, async () => {
          if (!overwrite) {
            const exists = await fs.readText(target, exec.signal).then(() => true, () => false)
            if (exists) {
              throw new GenUiError(`widget file ${display} already exists and overwrite=false`, 'GENUI_ALREADY_EXISTS')
            }
          }
          await fs.writeText(target, serialized, undefined, exec.signal, sandboxPolicy)
        })

        return {
          path: display,
          id: normalized.id,
          kind: normalized.kind,
          title: normalized.title,
          itemCount: widgetItemCount(normalized),
          valid: true,
          warnings: validation.warnings.map(w => ({ path: w.path, message: w.message })),
        }
      } catch (error) {
        throw toToolError(error)
      }
    },
  }))

  // 2. genui_list_widgets
  ctx.tools.register(defineTool({
    name: 'genui_list_widgets',
    description: 'List `.genui.json` interactive widget artifacts in the active workspace with their kind, schema validation status, item counts, and recorded progress summaries.',
    parameters: {
      directory: {
        type: 'string',
        description: 'Optional workspace-relative subdirectory to scan (defaults to entire workspace)',
      },
      kind: {
        type: 'string',
        enum: ['quiz', 'plotter', 'walkthrough', 'flashcards'],
        description: 'Optional filter by widget kind',
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          total: { type: 'number' },
          validCount: { type: 'number' },
          widgets: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                path: { type: 'string' },
                valid: { type: 'boolean' },
                id: { type: 'string' },
                kind: { type: 'string' },
                title: { type: 'string' },
                subject: { type: 'string' },
                itemCount: { type: 'number' },
                progressSummary: { type: 'string' },
                updatedAt: { type: 'string' },
                sizeBytes: { type: 'number' },
                errorCount: { type: 'number' },
              },
            },
          },
        },
      },
      render: (_args, value): ContentBlock[] => {
        const res = value as {
          total: number
          validCount: number
          widgets: Array<{
            path: string
            valid: boolean
            kind?: string
            title?: string
            itemCount?: number
            progressSummary?: string
            errorCount: number
          }>
        }
        if (res.total === 0) {
          return [{ type: 'text', text: 'No `.genui.json` widgets found in the workspace.' }]
        }
        const lines = [
          `GenUI widgets: ${res.total} found (${res.validCount} valid)`,
          ...res.widgets.map(w =>
            w.valid
              ? `- [${w.kind}] ${w.title} (${w.path}, ${w.itemCount} items | ${w.progressSummary})`
              : `- [invalid] ${w.path} (${w.errorCount} schema error(s))`,
          ),
        ]
        return [{ type: 'text', text: lines.join('\n') }]
      },
    },
    async execute(args, exec) {
      try {
        const workspaceRoot = await resolveWorkspaceRoot(ctx, exec.agent?.session.header.cwd, exec.signal)
        const dir = args.directory ?? defaultDirectory
        if (dir !== undefined && dir.trim().length > 0 && dir.trim() !== '.') {
          const confined = await withinWorkspace(workspaceRoot, dir)
          if (confined === undefined) {
            throw new GenUiError(`directory ${JSON.stringify(dir)} escapes the workspace root`, 'GENUI_WORKSPACE_ESCAPE')
          }
        }
        const kind = args.kind as WidgetKind | undefined
        const rows = await scanWorkspaceWidgets(workspaceRoot, {
          ...(dir !== undefined ? { directory: dir } : {}),
          ...(kind !== undefined ? { kind } : {}),
          maxWidgets: ctx.genui.config.maxWidgetsPerScan,
        })
        return {
          total: rows.length,
          validCount: rows.filter(r => r.valid).length,
          widgets: rows.map(r => ({
            path: r.path,
            valid: r.valid,
            ...(r.id !== undefined ? { id: r.id } : {}),
            ...(r.kind !== undefined ? { kind: r.kind } : {}),
            ...(r.title !== undefined ? { title: r.title } : {}),
            ...(r.subject !== undefined ? { subject: r.subject } : {}),
            ...(r.itemCount !== undefined ? { itemCount: r.itemCount } : {}),
            ...(r.progressSummary !== undefined ? { progressSummary: r.progressSummary } : {}),
            updatedAt: r.updatedAt,
            sizeBytes: r.sizeBytes,
            errorCount: r.errorCount,
          })),
        }
      } catch (error) {
        throw toToolError(error)
      }
    },
  }))

  // 3. genui_validate_widget
  ctx.tools.register(defineTool({
    name: 'genui_validate_widget',
    description: 'Validate a GenUI widget either from a workspace `.genui.json` path or an inline JSON specification. Checks schema fields, disallowed code/HTML keys, and parses every plotter math expression with the zero-eval safe parser.',
    parameters: {
      path: {
        type: 'string',
        description: 'Workspace-relative `.genui.json` file path to validate (provide either path or widget)',
      },
      widget: {
        type: 'json',
        description: 'Inline widget JSON object or JSON string to validate (provide either path or widget)',
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          valid: { type: 'boolean' },
          source: { type: 'string' },
          id: { type: 'string' },
          kind: { type: 'string' },
          title: { type: 'string' },
          itemCount: { type: 'number' },
          errors: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                path: { type: 'string' },
                message: { type: 'string' },
              },
            },
          },
          warnings: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                path: { type: 'string' },
                message: { type: 'string' },
              },
            },
          },
        },
      },
      render: (_args, value): ContentBlock[] => {
        const res = value as {
          valid: boolean
          source: string
          kind?: string
          title?: string
          itemCount?: number
          errors: Array<{ path: string; message: string }>
          warnings: Array<{ path: string; message: string }>
        }
        if (res.valid) {
          const lines = [
            `VALID GenUI widget (${res.kind}): ${res.title} (${res.source}, ${res.itemCount} items)`,
            ...res.warnings.map(w => `- warn (${w.path}): ${w.message}`),
          ]
          return [{ type: 'text', text: lines.join('\n') }]
        }
        const lines = [
          `INVALID GenUI widget (${res.source}): ${res.errors.length} error(s)`,
          ...res.errors.slice(0, 15).map(e => `- ${e.path || '<root>'}: ${e.message}`),
        ]
        return [{ type: 'text', text: lines.join('\n') }]
      },
    },
    async execute(args, exec) {
      try {
        if (args.path === undefined && args.widget === undefined) {
          throw new GenUiError('genui_validate_widget requires either `path` or `widget`', 'GENUI_SCHEMA_INVALID')
        }
        let sourceLabel = 'inline'
        let raw: unknown

        if (args.path !== undefined) {
          const fs = ctx.fs
          if (fs === undefined) throw new GenUiError('genui_validate_widget requires the fs service', 'GENUI_IO')
          const workspaceRoot = await resolveWorkspaceRoot(ctx, exec.agent?.session.header.cwd, exec.signal)
          const { canonical, display } = await resolveConfinedWorkspaceFile(ctx, workspaceRoot, args.path, exec.signal)
          sourceLabel = display
          const target = await fs.resolve(canonical, { signal: exec.signal })
          const content = await fs.readText(target, exec.signal)
          try {
            raw = JSON.parse(content) as unknown
          } catch (error) {
            return {
              valid: false,
              source: sourceLabel,
              errors: [{ path: '', message: `JSON parse error: ${error instanceof Error ? error.message : String(error)}` }],
              warnings: [],
            }
          }
        } else {
          try {
            raw = parseJsonOrObject(args.widget, 'widget')
          } catch (error) {
            return {
              valid: false,
              source: sourceLabel,
              errors: [{ path: '', message: error instanceof Error ? error.message : String(error) }],
              warnings: [],
            }
          }
        }

        const result = validateWidget(raw)
        return {
          valid: result.valid,
          source: sourceLabel,
          ...(result.widget !== undefined ? { id: result.widget.id } : {}),
          ...(result.widget !== undefined ? { kind: result.widget.kind } : {}),
          ...(result.widget !== undefined ? { title: result.widget.title } : {}),
          ...(result.widget !== undefined ? { itemCount: widgetItemCount(result.widget) } : {}),
          errors: result.errors.map(e => ({ path: e.path, message: e.message })),
          warnings: result.warnings.map(w => ({ path: w.path, message: w.message })),
        }
      } catch (error) {
        throw toToolError(error)
      }
    },
  }))

  // 4. genui_record_progress
  ctx.tools.register(defineTool({
    name: 'genui_record_progress',
    description: 'Record quiz answers, flashcard spaced self-ratings (again/hard/good), walkthrough step progress, or plotter slider presets into a workspace `.genui.json` widget via ctx.fs honoring sandboxPolicy and shared per-file write lock.',
    parameters: {
      path: {
        type: 'string',
        required: true,
        description: 'Workspace-relative `.genui.json` widget file path',
      },
      answers: {
        type: 'object',
        additionalProperties: true,
        description: 'For quiz widgets: map of questionId -> selected option id, array of option ids, or short-answer string',
      },
      cardId: {
        type: 'string',
        description: 'For flashcards widgets: single card id being rated',
      },
      rating: {
        type: 'string',
        enum: ['again', 'hard', 'good'],
        description: 'For flashcards widgets: self-rating paired with cardId',
      },
      ratings: {
        type: 'array',
        description: 'For flashcards widgets: batch array of { cardId, rating } entries',
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            cardId: { type: 'string', required: true },
            rating: { type: 'string', enum: ['again', 'hard', 'good'], required: true },
          },
        },
      },
      revealedCount: {
        type: 'integer',
        description: 'For walkthrough widgets: number of steps revealed (>= 1)',
      },
      completedCheckpoints: {
        type: 'array',
        items: { type: 'string' },
        description: 'For walkthrough widgets: step ids whose checkpoints were completed',
      },
      sliderValues: {
        type: 'object',
        additionalProperties: true,
        description: 'For plotter widgets: map of slider name -> numeric value',
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          path: { type: 'string' },
          id: { type: 'string' },
          kind: { type: 'string' },
          summary: { type: 'string' },
          progress: { type: 'json' },
        },
      },
      render: (_args, value): ContentBlock[] => {
        const res = value as { path: string; kind: string; summary: string }
        return [{ type: 'text', text: `Recorded ${res.kind} progress for ${res.path}: ${res.summary}` }]
      },
    },
    async execute(args, exec) {
      try {
        const fs = ctx.fs
        if (fs === undefined) throw new GenUiError('genui_record_progress requires the fs service', 'GENUI_IO')
        if (!hasGenUiExtension(args.path)) {
          throw new GenUiError(
            `widget path ${JSON.stringify(args.path)} must end with ".genui.json"`,
            'GENUI_INVALID_PATH',
          )
        }
        const workspaceRoot = await resolveWorkspaceRoot(ctx, exec.agent?.session.header.cwd, exec.signal)
        const { canonical, display } = await resolveConfinedWorkspaceFile(ctx, workspaceRoot, args.path, exec.signal)
        const target = await fs.resolve(canonical, { signal: exec.signal })
        const sandboxPolicy = ctx.get('sandboxPolicy')?.resolve(exec.agent !== undefined ? { session: exec.agent.session } : {})

        const updated = await ctx.genui.withFileWrite(canonical, async () => {
          const content = await fs.readText(target, exec.signal)
          let parsed: unknown
          try {
            parsed = JSON.parse(content) as unknown
          } catch (error) {
            throw new GenUiError(
              `widget at ${display} is not valid JSON: ${error instanceof Error ? error.message : String(error)}`,
              'GENUI_SCHEMA_INVALID',
            )
          }
          const widget = parseWidget(parsed)
          const next = recordWidgetProgress(widget, {
            ...(args.answers !== undefined ? { answers: args.answers } : {}),
            ...(args.cardId !== undefined ? { cardId: args.cardId } : {}),
            ...(args.rating !== undefined ? { rating: args.rating } : {}),
            ...(args.ratings !== undefined ? { ratings: args.ratings } : {}),
            ...(args.revealedCount !== undefined ? { revealedCount: args.revealedCount } : {}),
            ...(args.completedCheckpoints !== undefined ? { completedCheckpoints: args.completedCheckpoints } : {}),
            ...(args.sliderValues !== undefined ? { sliderValues: args.sliderValues } : {}),
          })
          await fs.writeText(target, `${JSON.stringify(next, null, 2)}\n`, undefined, exec.signal, sandboxPolicy)
          return next
        })

        return {
          path: display,
          id: updated.id,
          kind: updated.kind,
          summary: summarizeWidgetProgress(updated),
          progress: (updated.progress ?? null) as unknown as JsonValue,
        }
      } catch (error) {
        throw toToolError(error)
      }
    },
  }))

  // 5. genui_export_html
  ctx.tools.register(defineTool({
    name: 'genui_export_html',
    description: 'Compile a workspace `.genui.json` widget into a clean, zero-dependency, offline self-contained interactive `.html` handout via ctx.fs with strict HTML/JSON escaping and zero eval/innerHTML.',
    parameters: {
      path: {
        type: 'string',
        required: true,
        description: 'Workspace-relative source `.genui.json` path',
      },
      output: {
        type: 'string',
        description: 'Optional workspace-relative output `.html` path (defaults to replacing `.genui.json` with `.html`)',
      },
      title: {
        type: 'string',
        description: 'Optional handout title override',
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          source: { type: 'string' },
          output: { type: 'string' },
          kind: { type: 'string' },
          title: { type: 'string' },
          sizeBytes: { type: 'number' },
          selfContained: { type: 'boolean' },
          evalFree: { type: 'boolean' },
        },
      },
      render: (_args, value): ContentBlock[] => {
        const res = value as {
          source: string
          output: string
          kind: string
          title: string
          sizeBytes: number
        }
        return [{
          type: 'text',
          text: `Exported offline interactive HTML handout (${res.kind}): ${res.title}\n- source: ${res.source}\n- output: ${res.output} (${res.sizeBytes} bytes, zero external deps, eval-free)`,
        }]
      },
    },
    async execute(args, exec) {
      try {
        const fs = ctx.fs
        if (fs === undefined) throw new GenUiError('genui_export_html requires the fs service', 'GENUI_IO')
        if (!hasGenUiExtension(args.path)) {
          throw new GenUiError(
            `source path ${JSON.stringify(args.path)} must end with ".genui.json"`,
            'GENUI_INVALID_PATH',
          )
        }
        const workspaceRoot = await resolveWorkspaceRoot(ctx, exec.agent?.session.header.cwd, exec.signal)
        const src = await resolveConfinedWorkspaceFile(ctx, workspaceRoot, args.path, exec.signal)
        const desiredOut = args.output ?? defaultHtmlOutputPath(src.display)
        if (!hasHtmlExtension(desiredOut)) {
          throw new GenUiError(
            `output path ${JSON.stringify(desiredOut)} must end with ".html" or ".htm"`,
            'GENUI_INVALID_PATH',
          )
        }
        const out = await resolveConfinedWorkspaceFile(ctx, workspaceRoot, desiredOut, exec.signal)

        const srcTarget = await fs.resolve(src.canonical, { signal: exec.signal })
        const rawText = await fs.readText(srcTarget, exec.signal)
        let parsed: unknown
        try {
          parsed = JSON.parse(rawText) as unknown
        } catch (error) {
          throw new GenUiError(
            `source widget at ${src.display} is not valid JSON: ${error instanceof Error ? error.message : String(error)}`,
            'GENUI_SCHEMA_INVALID',
          )
        }
        const widget = parseWidget(parsed)
        const html = compileWidgetToHtml(widget, {
          ...(args.title !== undefined ? { titleOverride: args.title } : {}),
        })

        const outTarget = await fs.resolve(out.canonical, { signal: exec.signal })
        const sandboxPolicy = ctx.get('sandboxPolicy')?.resolve(exec.agent !== undefined ? { session: exec.agent.session } : {})
        await ctx.genui.withFileWrite(out.canonical, async () => {
          await fs.writeText(outTarget, html, undefined, exec.signal, sandboxPolicy)
        })

        return {
          source: src.display,
          output: out.display,
          kind: widget.kind,
          title: args.title?.trim() ? args.title.trim() : widget.title,
          sizeBytes: Buffer.byteLength(html, 'utf8'),
          selfContained: true,
          evalFree: true,
        }
      } catch (error) {
        throw toToolError(error)
      }
    },
  }))
}
