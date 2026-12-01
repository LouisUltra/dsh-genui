/**
 * GenUI / 活页 capability plugin for DSH — bare package-name entry.
 *
 * `cordis.patch.yml` mounts three entries:
 *   - `./core`: `ctx.genui` service + bundled skills
 *   - `./tool`: 5 deterministic model-facing tools
 *   - this bare root entry (`genui-client`) so the host resolves `package.json`,
 *     serves `dsh.client`, and mounts workspace-confined `/api/genui/*` routes
 *     sharing `ctx.genui.withFileWrite`.
 *
 * @module @louisultra/dsh-genui
 */
import type { Context } from '@deepseek-ai/cordis'
import { registerHttp, type ConnectionLike } from './http.ts'

export * as core from './core/index.ts'
export * as tool from './tool/index.ts'

export const name = 'genui-client'
export const inject: string[] = []

interface WorkspaceRegistryLike {
  readonly entities?: Map<string, { readonly path?: unknown }>
}

interface GenUiServiceLike {
  readonly withFileWrite?: <T>(path: string, task: () => Promise<T>) => Promise<T>
  readonly config?: { readonly maxWidgetsPerScan?: number }
}

function optionalService<T>(ctx: Context, service: string): T | undefined {
  return (ctx as unknown as { get: (name: string) => unknown }).get(service) as T | undefined
}

export function registeredWorkspaces(ctx: Context): Array<{ id: string; path: string }> {
  const entities = optionalService<WorkspaceRegistryLike>(ctx, 'workspaceRegistry')?.entities
  if (!(entities instanceof Map)) return []
  return [...entities].flatMap(([id, entity]) => (
    typeof entity.path === 'string' && entity.path.length > 0 ? [{ id, path: entity.path }] : []
  ))
}

export function resolveWorkspace(ctx: Context, request: Request): string {
  const rows = registeredWorkspaces(ctx)
  const id = new URL(request.url).searchParams.get('workspace')
  const selected = id ? rows.find(row => row.id === id) : rows.length === 1 ? rows[0] : undefined
  if (!selected) throw new Error('请先选择已打开的工作区；活页 GenUI 不会默认读写其他目录。')
  return selected.path
}

export const apply = (ctx: Context): void => {
  ctx.inject(['connection', 'genui'], (inner) => {
    const connection = optionalService<ConnectionLike>(inner, 'connection')
    const service = optionalService<GenUiServiceLike>(inner, 'genui')
    registerHttp({
      workspace: request => resolveWorkspace(inner, request),
      workspaces: () => registeredWorkspaces(inner),
      log: (message: string) => inner.logger?.warn?.(message),
      ...(service?.withFileWrite !== undefined ? { withWrite: service.withFileWrite.bind(service) } : {}),
      ...(service?.config?.maxWidgetsPerScan !== undefined ? { maxWidgetsPerScan: service.config.maxWidgetsPerScan } : {}),
    }, connection)
  })
}
