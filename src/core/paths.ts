/**
 * Package-internal resource resolution and workspace path confinement.
 *
 * Shared by both the tool layer and the HTTP panel routes so symlink,
 * dangling-symlink, macOS `/var -> /private/var` realpath, and Windows
 * cross-drive guards stay identical across every surface.
 *
 * @module @louisultra/dsh-genui/core
 */
import { lstat, realpath } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, normalize, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const moduleDir = dirname(fileURLToPath(import.meta.url))

/** Resolve the bundled skills directory shipped inside the plugin package. */
export function bundledSkillsDir(): string {
  return normalize(join(moduleDir, '..', '..', 'skills'))
}

/** Resolve the bundled synthetic examples directory shipped inside the plugin package. */
export function bundledExamplesDir(): string {
  return normalize(join(moduleDir, '..', '..', 'docs', 'examples'))
}

/** Check whether `target` lies strictly inside `root` (not equal to `root` itself). */
export function isStrictlyInsideWorkspace(root: string, target: string): boolean {
  const rel = relative(
    process.platform === 'win32' ? root.toLowerCase() : root,
    process.platform === 'win32' ? target.toLowerCase() : target,
  )
  return rel.length > 0 && rel !== '.' && rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel)
}

/**
 * Resolve a caller-supplied path against `workspace` and refuse anything
 * outside it, including:
 *   - empty / whitespace-only strings or `.` (the workspace root itself),
 *   - `..` lexical traversal or absolute paths outside the workspace,
 *   - symlinks pointing outside the workspace,
 *   - dangling symlinks (whose target does not exist yet),
 *   - new files beneath an existing symlink directory escaping the workspace.
 *
 * Returns the canonical resolved path (with macOS `/private/var` resolved),
 * or `undefined` if confined access is violated.
 */
export async function withinWorkspace(workspace: string, candidate: string): Promise<string | undefined> {
  if (candidate.trim().length === 0) return undefined
  const root = await realpath(resolve(workspace)).catch(() => resolve(workspace))
  const absolute = resolve(root, candidate)
  if (!isStrictlyInsideWorkspace(root, absolute)) return undefined

  const missing: string[] = []
  let probe = absolute
  for (;;) {
    const resolved = await realpath(probe).catch(() => undefined)
    if (resolved !== undefined) {
      const full = missing.length === 0 ? resolved : join(resolved, ...missing.reverse())
      if (!isStrictlyInsideWorkspace(root, full)) return undefined
      return full
    }
    const entry = await lstat(probe).catch(() => undefined)
    if (entry?.isSymbolicLink()) return undefined
    const parent = dirname(probe)
    if (parent === probe) return undefined
    missing.push(basename(probe))
    probe = parent
  }
}

/**
 * Compute a POSIX-normalized relative path inside `workspace` after applying
 * `realpath` to both endpoints (preventing macOS `/var` vs `/private/var` mismatch).
 */
export async function toWorkspaceRelative(workspace: string, target: string): Promise<string | undefined> {
  const root = await realpath(resolve(workspace)).catch(() => resolve(workspace))
  const canonical = await withinWorkspace(root, target)
  if (canonical === undefined) return undefined
  return relative(root, canonical).split(sep).join('/')
}
