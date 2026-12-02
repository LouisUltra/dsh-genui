import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { registerHttp } from '../../src/http.ts'

interface RegisteredRoute {
  readonly path: string
  readonly methods: readonly string[]
  readonly requestBody?: 'buffered' | 'streaming'
  readonly fetch: (request: Request) => Promise<Response>
}

describe('GenUI HTTP panel routes (/api/genui/*)', () => {
  let workspace: string
  let outside: string
  let routes: Map<string, RegisteredRoute>
  let selectedWorkspaces: Array<{ id: string; path: string }>

  beforeEach(async () => {
    workspace = await mkdtemp(join(tmpdir(), 'genui-http-ws-'))
    outside = await mkdtemp(join(tmpdir(), 'genui-http-out-'))
    routes = new Map()
    selectedWorkspaces = [{ id: 'ws-1', path: workspace }]

    const ok = registerHttp({
      workspaces: () => selectedWorkspaces,
      workspace: (request) => {
        const id = new URL(request.url).searchParams.get('workspace')
        const picked = id ? selectedWorkspaces.find(w => w.id === id) : selectedWorkspaces.length === 1 ? selectedWorkspaces[0] : undefined
        if (!picked) throw new Error('请先选择工作区')
        return picked.path
      },
    }, {
      fetch: {
        register: (route) => { routes.set(route.path, route) },
      },
    })
    expect(ok).toBe(true)
  })

  afterEach(async () => {
    await rm(workspace, { recursive: true, force: true })
    await rm(outside, { recursive: true, force: true })
  })

  async function callRoute(pathWithQuery: string, init?: RequestInit): Promise<{ status: number; body: Record<string, unknown> }> {
    const pathname = pathWithQuery.split('?')[0]!
    const route = routes.get(pathname)
    if (!route) throw new Error(`missing route ${pathname}`)
    const req = new Request(`http://127.0.0.1${pathWithQuery}`, init)
    const res = await route.fetch(req)
    return { status: res.status, body: (await res.json()) as Record<string, unknown> }
  }

  it('registers all 9 buffered /api/genui/* routes', () => {
    const expected = [
      '/api/genui/workspaces',
      '/api/genui/widgets',
      '/api/genui/widget',
      '/api/genui/validate',
      '/api/genui/progress',
      '/api/genui/export',
      '/api/genui/examples',
      '/api/genui/seed-example',
      '/api/genui/skills',
    ]
    for (const path of expected) {
      const route = routes.get(path)
      expect(route, path).toBeDefined()
      expect(route!.requestBody).toBe('buffered')
    }
  })

  it('lists workspaces, bundled examples, and bundled skills', async () => {
    const ws = await callRoute('/api/genui/workspaces')
    expect(ws.status).toBe(200)
    expect((ws.body.workspaces as unknown[]).length).toBe(1)

    const examples = await callRoute('/api/genui/examples')
    expect(examples.status).toBe(200)
    expect((examples.body.examples as unknown[]).length).toBe(4)

    const skills = await callRoute('/api/genui/skills')
    expect(skills.status).toBe(200)
    expect((skills.body.skills as Array<{ name: string }>).map(s => s.name)).toContain('interactive-explainer')
  })

  it('requires explicit workspace selection when multiple workspaces are registered', async () => {
    selectedWorkspaces = [
      { id: 'ws-1', path: workspace },
      { id: 'ws-2', path: outside },
    ]
    const unselected = await callRoute('/api/genui/widgets')
    expect(unselected.status).toBe(400)

    const selected = await callRoute('/api/genui/widgets?workspace=ws-1')
    expect(selected.status).toBe(200)
    expect(selected.body.total).toBe(0)
  })

  it('seeds example, loads widget, records progress, validates, and exports offline HTML', async () => {
    const seeded = await callRoute('/api/genui/seed-example', {
      method: 'POST',
      body: JSON.stringify({ id: 'linear-algebra-quiz' }),
    })
    expect(seeded.status).toBe(200)
    const widgetPath = String(seeded.body.path)
    expect(widgetPath).toBe('genui-examples/linear-algebra-quiz.genui.json')

    const listed = await callRoute('/api/genui/widgets')
    expect(listed.status).toBe(200)
    expect(listed.body.total).toBe(1)

    const loaded = await callRoute(`/api/genui/widget?path=${encodeURIComponent(widgetPath)}`)
    expect(loaded.status).toBe(200)
    expect(loaded.body.valid).toBe(true)

    const prog = await callRoute('/api/genui/progress', {
      method: 'POST',
      body: JSON.stringify({ path: widgetPath, answers: { q1: 'B', q2: ['A', 'B', 'D'], q3: '-2' } }),
    })
    expect(prog.status).toBe(200)
    expect((prog.body.progress as { score: number }).score).toBe(7)

    const val = await callRoute('/api/genui/validate', {
      method: 'POST',
      body: JSON.stringify({ path: widgetPath }),
    })
    expect(val.status).toBe(200)
    expect(val.body.valid).toBe(true)

    const exp = await callRoute('/api/genui/export', {
      method: 'POST',
      body: JSON.stringify({ path: widgetPath }),
    })
    expect(exp.status).toBe(200)
    expect(exp.body.output).toBe('genui-examples/linear-algebra-quiz.html')
    const html = await readFile(join(workspace, 'genui-examples/linear-algebra-quiz.html'), 'utf8')
    expect(html).toContain('特征值与正交矩阵概念自测')
  })

  it('rejects path escapes, symlink escapes, dangling symlinks, and invalid extensions with 400/403', async () => {
    const outsideFile = join(outside, 'secret.genui.json')
    await writeFile(outsideFile, '{}', 'utf8')
    await symlink(outsideFile, join(workspace, 'escape.genui.json'))
    await symlink(join(outside, 'dangling.html'), join(workspace, 'dangling.html'))

    expect((await callRoute('/api/genui/widget?path=../secret.genui.json')).status).toBe(403)
    expect((await callRoute('/api/genui/widget?path=escape.genui.json')).status).toBe(403)
    expect((await callRoute('/api/genui/widget?path=notes.md')).status).toBe(400)

    await callRoute('/api/genui/seed-example', { method: 'POST', body: JSON.stringify({ id: 'harmonic-oscillator' }) })
    const badExport = await callRoute('/api/genui/export', {
      method: 'POST',
      body: JSON.stringify({
        path: 'genui-examples/harmonic-oscillator.genui.json',
        output: 'dangling.html',
      }),
    })
    expect(badExport.status).toBe(403)

    const badProg = await callRoute('/api/genui/progress', {
      method: 'POST',
      body: JSON.stringify({ path: '../escape.genui.json', answers: {} }),
    })
    expect(badProg.status).toBe(403)
  })

  it('validates inline JSON payloads and rejects malformed JSON request bodies with 400', async () => {
    const badBody = await callRoute('/api/genui/validate', {
      method: 'POST',
      body: 'not-json',
    })
    expect(badBody.status).toBe(400)

    const inlineInvalid = await callRoute('/api/genui/validate', {
      method: 'POST',
      body: JSON.stringify({ widget: { id: 'bad', kind: 'plotter', title: 'x', xDomain: [0, 1], sliders: [], curves: [{ id: 'c1', label: 'bad', expression: 'eval(1)' }] } }),
    })
    expect(inlineInvalid.status).toBe(200)
    expect(inlineInvalid.body.valid).toBe(false)
  })

  it('persists walkthrough and plotter progress over /api/genui/progress and returns 404 on missing files', async () => {
    await callRoute('/api/genui/seed-example', { method: 'POST', body: JSON.stringify({ id: 'cauchy-schwarz' }) })
    const wp = await callRoute('/api/genui/progress', {
      method: 'POST',
      body: JSON.stringify({ path: 'genui-examples/cauchy-schwarz.genui.json', revealedCount: 3, completedCheckpoints: ['s2'] }),
    })
    expect(wp.status).toBe(200)
    expect((wp.body.progress as { revealedCount: number }).revealedCount).toBe(3)

    const missing = await callRoute('/api/genui/widget?path=does-not-exist.genui.json')
    expect(missing.status).toBe(404)

    const missingExample = await callRoute('/api/genui/seed-example', { method: 'POST', body: JSON.stringify({ id: 'unknown-ex' }) })
    expect(missingExample.status).toBe(404)
  })

  it('returns content-sensitive revision tokens on /api/genui/widget that change on external edits', async () => {
    await callRoute('/api/genui/seed-example', { method: 'POST', body: JSON.stringify({ id: 'harmonic-oscillator' }) })
    const p = 'genui-examples/harmonic-oscillator.genui.json'
    const r1 = await callRoute(`/api/genui/widget?path=${encodeURIComponent(p)}`)
    expect(r1.status).toBe(200)
    expect(typeof r1.body.revision).toBe('string')
    expect((r1.body.revision as string).length).toBeGreaterThan(8)

    const raw = JSON.parse(await readFile(join(workspace, p), 'utf8')) as Record<string, unknown>
    raw.title = '外部 Agent 修改后的实验台'
    await writeFile(join(workspace, p), `${JSON.stringify(raw, null, 2)}\n`, 'utf8')

    const r2 = await callRoute(`/api/genui/widget?path=${encodeURIComponent(p)}`)
    expect(r2.status).toBe(200)
    expect(r2.body.revision).not.toBe(r1.body.revision)
    expect((r2.body.widget as { title: string }).title).toBe('外部 Agent 修改后的实验台')
  })
})
