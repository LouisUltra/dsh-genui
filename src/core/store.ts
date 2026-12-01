/**
 * Shared workspace `.genui.json` scanner and bundled example catalog loader.
 *
 * Used by both `src/tool/index.ts` and `src/http.ts` so widget discovery,
 * validation summaries, and example seeding stay 100% consistent across tools
 * and the browser panel.
 *
 * @module @louisultra/dsh-genui/core
 */
import { readdir, readFile, realpath, stat } from 'node:fs/promises'
import { basename, join, relative, resolve, sep } from 'node:path'
import { bundledExamplesDir, withinWorkspace } from './paths.ts'
import { summarizeWidgetProgress } from './progress.ts'
import { validateWidget, widgetItemCount, type GenUiWidget, type ValidationIssue, type WidgetKind } from './schema.ts'

export const GENUI_EXT = '.genui.json'
const SKIP_DIRS = new Set(['node_modules', '.git', 'lib', 'dist', 'build', '.next', '.venv', 'venv', '__pycache__'])
const MAX_WIDGET_FILE_BYTES = 1024 * 1024 // 1 MiB safety bound

export interface WidgetListEntry {
  readonly path: string
  readonly valid: boolean
  readonly id?: string
  readonly kind?: WidgetKind
  readonly title?: string
  readonly subject?: string
  readonly description?: string
  readonly tags?: readonly string[]
  readonly itemCount?: number
  readonly progressSummary?: string
  readonly updatedAt: string
  readonly sizeBytes: number
  readonly errorCount: number
  readonly errors?: readonly ValidationIssue[]
}

export interface BundledExampleMeta {
  readonly fileName: string
  readonly id: string
  readonly kind: WidgetKind
  readonly title: string
  readonly subject?: string
  readonly description?: string
  readonly widget: GenUiWidget
}

export function hasGenUiExtension(filePath: string): boolean {
  return filePath.toLowerCase().endsWith(GENUI_EXT)
}

export function hasHtmlExtension(filePath: string): boolean {
  const lower = filePath.toLowerCase()
  return lower.endsWith('.html') || lower.endsWith('.htm')
}

export function defaultHtmlOutputPath(widgetPath: string): string {
  if (hasGenUiExtension(widgetPath)) {
    return `${widgetPath.slice(0, -GENUI_EXT.length)}.html`
  }
  return `${widgetPath}.html`
}

/** Scan a workspace (or confined subdirectory) for `*.genui.json` artifacts. */
export async function scanWorkspaceWidgets(
  workspaceRaw: string,
  options: {
    readonly directory?: string
    readonly kind?: WidgetKind
    readonly maxWidgets?: number
    readonly maxDepth?: number
  } = {},
): Promise<WidgetListEntry[]> {
  const root = await realpath(resolve(workspaceRaw)).catch(() => resolve(workspaceRaw))
  let startDir = root
  if (options.directory !== undefined && options.directory.trim().length > 0 && options.directory.trim() !== '.') {
    const confined = await withinWorkspace(root, options.directory)
    if (confined === undefined) return []
    startDir = confined
  }

  const maxWidgets = options.maxWidgets ?? 100
  const maxDepth = options.maxDepth ?? 4
  const found: WidgetListEntry[] = []

  const walk = async (dir: string, depth: number): Promise<void> => {
    if (depth > maxDepth || found.length >= maxWidgets) return
    let entries
    try {
      entries = await readdir(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      if (found.length >= maxWidgets) return
      if (entry.name.startsWith('.') || SKIP_DIRS.has(entry.name)) continue
      const full = join(dir, entry.name)
      if (entry.isDirectory()) {
        await walk(full, depth + 1)
        continue
      }
      if (!entry.isFile()) continue
      if (!hasGenUiExtension(entry.name)) continue

      // Verify canonical target still sits inside workspace (guard symlink files).
      const canonical = await withinWorkspace(root, full)
      if (canonical === undefined) continue

      try {
        const info = await stat(canonical)
        if (info.size > MAX_WIDGET_FILE_BYTES) continue
        const rawText = await readFile(canonical, 'utf8')
        const relPath = relative(root, canonical).split(sep).join('/')
        const mtimeIso = new Date(info.mtimeMs).toISOString().slice(0, 10)

        let parsed: unknown
        try {
          parsed = JSON.parse(rawText)
        } catch (parseErr) {
          if (options.kind !== undefined) continue
          found.push({
            path: relPath,
            valid: false,
            updatedAt: mtimeIso,
            sizeBytes: info.size,
            errorCount: 1,
            errors: [{ path: '', message: `JSON syntax error: ${parseErr instanceof Error ? parseErr.message : String(parseErr)}` }],
          })
          continue
        }

        const validated = validateWidget(parsed)
        if (!validated.valid || validated.widget === undefined) {
          if (options.kind !== undefined) continue
          found.push({
            path: relPath,
            valid: false,
            updatedAt: mtimeIso,
            sizeBytes: info.size,
            errorCount: validated.errors.length,
            errors: validated.errors.slice(0, 10),
          })
          continue
        }

        const w = validated.widget
        if (options.kind !== undefined && w.kind !== options.kind) continue
        found.push({
          path: relPath,
          valid: true,
          id: w.id,
          kind: w.kind,
          title: w.title,
          ...(w.subject !== undefined ? { subject: w.subject } : {}),
          ...(w.description !== undefined ? { description: w.description } : {}),
          ...(w.tags !== undefined ? { tags: w.tags } : {}),
          itemCount: widgetItemCount(w),
          progressSummary: summarizeWidgetProgress(w),
          updatedAt: w.updatedAt !== undefined ? w.updatedAt.slice(0, 10) : mtimeIso,
          sizeBytes: info.size,
          errorCount: 0,
        })
      } catch {
        // Ignore unreadable files during discovery.
      }
    }
  }

  await walk(startDir, 0)
  return found.sort((left, right) => left.path.localeCompare(right.path))
}

/** Load validated synthetic examples bundled under `docs/examples/*.genui.json`. */
export async function listBundledExamples(): Promise<readonly BundledExampleMeta[]> {
  const dir = bundledExamplesDir()
  let entries
  try {
    entries = await readdir(dir, { withFileTypes: true })
  } catch {
    return []
  }
  const examples: BundledExampleMeta[] = []
  for (const entry of [...entries].sort((a, b) => a.name.localeCompare(b.name))) {
    if (!entry.isFile() || !hasGenUiExtension(entry.name)) continue
    try {
      const raw = await readFile(join(dir, entry.name), 'utf8')
      const parsed = JSON.parse(raw) as unknown
      const checked = validateWidget(parsed)
      if (!checked.valid || checked.widget === undefined) continue
      const w = checked.widget
      examples.push({
        fileName: basename(entry.name),
        id: w.id,
        kind: w.kind,
        title: w.title,
        ...(w.subject !== undefined ? { subject: w.subject } : {}),
        ...(w.description !== undefined ? { description: w.description } : {}),
        widget: w,
      })
    } catch {
      continue
    }
  }
  return examples
}
