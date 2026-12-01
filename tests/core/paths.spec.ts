import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { isStrictlyInsideWorkspace, toWorkspaceRelative, withinWorkspace } from '../../src/core/index.ts'

describe('workspace path confinement (withinWorkspace)', () => {
  let workspace: string
  let outside: string

  beforeEach(async () => {
    workspace = await mkdtemp(join(tmpdir(), 'genui-paths-ws-'))
    outside = await mkdtemp(join(tmpdir(), 'genui-paths-out-'))
  })

  afterEach(async () => {
    await rm(workspace, { recursive: true, force: true })
    await rm(outside, { recursive: true, force: true })
  })

  it('allows valid workspace files and non-existent nested targets', async () => {
    await mkdir(join(workspace, 'sub'), { recursive: true })
    await writeFile(join(workspace, 'sub', 'demo.genui.json'), '{}', 'utf8')
    const existing = await withinWorkspace(workspace, 'sub/demo.genui.json')
    expect(existing).toBeDefined()
    expect(await toWorkspaceRelative(workspace, existing!)).toBe('sub/demo.genui.json')

    const future = await withinWorkspace(workspace, 'nested/new/widget.genui.json')
    expect(future).toBeDefined()
    const canonRoot = await realpath(workspace)
    expect(isStrictlyInsideWorkspace(canonRoot, future!)).toBe(true)
  })

  it('rejects blank strings, workspace root itself, traversal, and outside absolute paths', async () => {
    expect(await withinWorkspace(workspace, '')).toBeUndefined()
    expect(await withinWorkspace(workspace, '   ')).toBeUndefined()
    expect(await withinWorkspace(workspace, '.')).toBeUndefined()
    expect(await withinWorkspace(workspace, '../escape.genui.json')).toBeUndefined()
    expect(await withinWorkspace(workspace, join(outside, 'secret.genui.json'))).toBeUndefined()
  })

  it('rejects direct symlinks, symlinked escaping parent directories, and dangling symlinks', async () => {
    const outsideFile = join(outside, 'secret.genui.json')
    await writeFile(outsideFile, '{}', 'utf8')

    // 1. Direct symlink pointing outside
    await symlink(outsideFile, join(workspace, 'escape-link.genui.json'))
    expect(await withinWorkspace(workspace, 'escape-link.genui.json')).toBeUndefined()

    // 2. Symlinked directory pointing outside + new file inside it
    await symlink(outside, join(workspace, 'escape-dir'))
    expect(await withinWorkspace(workspace, 'escape-dir/new-file.genui.json')).toBeUndefined()

    // 3. Dangling symlink whose target does not exist yet
    await symlink(join(outside, 'not-yet-created.genui.json'), join(workspace, 'dangling.genui.json'))
    expect(await withinWorkspace(workspace, 'dangling.genui.json')).toBeUndefined()
  })
})
