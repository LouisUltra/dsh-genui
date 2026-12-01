import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import { SkillRegistry } from '@deepseek-ai/dsh-skill'
import systemPrompt from '@deepseek-ai/dsh-system-prompt'
import dshTools from '@deepseek-ai/dsh-tools'
import * as toolExecutor from '@deepseek-ai/dsh-tool-executor-native'
import fsLocal from '@deepseek-ai/dsh-fs-local'
import GenUiRuntime, { bundledExamplesDir } from '../../src/core/index.ts'
import * as tool from '../../src/tool/index.ts'

async function readExampleJson(fileName: string): Promise<Record<string, unknown>> {
  return JSON.parse(await readFile(join(bundledExamplesDir(), fileName), 'utf8')) as Record<string, unknown>
}

describe('DSH model tools (genui_*)', () => {
  let workspace: string
  let outside: string
  let ctx: Context
  let execute: (name: string, args?: Record<string, unknown>) => Promise<{ isError: boolean; value: unknown; content?: unknown }>

  beforeEach(async () => {
    workspace = await mkdtemp(join(tmpdir(), 'genui-tools-ws-'))
    outside = await mkdtemp(join(tmpdir(), 'genui-tools-out-'))
    ctx = new Context()
    await ctx.plugin(systemPrompt)
    await ctx.plugin(dshTools)
    await ctx.plugin({ apply: toolExecutor.apply, inject: toolExecutor.inject, name: toolExecutor.name })
    await ctx.plugin(fsLocal, { cwd: workspace })
    new SkillRegistry(ctx)
    await ctx.plugin(GenUiRuntime)
    await ctx.plugin({ apply: tool.apply, inject: tool.inject, Config: tool.Config, name: tool.name })

    const agent = {
      id: 'test-session',
      ctx: new Context(),
      status: 'running',
      session: { header: { cwd: workspace } },
    }
    execute = async (name: string, args: Record<string, unknown> = {}) => {
      const batch = await ctx.tools.execute({
        calls: [{ id: name, name, arguments: JSON.stringify(args) }],
        signal: new AbortController().signal,
        agent: agent as never,
      })
      const settled = batch.results?.[0]?.result
      if (settled === undefined) throw new Error(`no settled result for ${name}`)
      return settled as { isError: boolean; value: unknown; content?: unknown }
    }
  })

  afterEach(async () => {
    await rm(workspace, { recursive: true, force: true })
    await rm(outside, { recursive: true, force: true })
  })

  it('creates, lists, validates, updates progress, and exports a plotter widget end-to-end', async () => {
    const oscillator = await readExampleJson('harmonic-oscillator.genui.json')
    const created = await execute('genui_create_widget', {
      path: 'physics/oscillator.genui.json',
      widget: oscillator,
    })
    expect(created.isError, JSON.stringify(created)).toBe(false)
    expect((created.value as { kind: string; itemCount: number }).kind).toBe('plotter')
    expect((created.value as { itemCount: number }).itemCount).toBe(3)

    const listed = await execute('genui_list_widgets', { kind: 'plotter' })
    expect(listed.isError).toBe(false)
    expect((listed.value as { total: number }).total).toBe(1)

    const validated = await execute('genui_validate_widget', { path: 'physics/oscillator.genui.json' })
    expect(validated.isError).toBe(false)
    expect((validated.value as { valid: boolean }).valid).toBe(true)

    const progressed = await execute('genui_record_progress', {
      path: 'physics/oscillator.genui.json',
      sliderValues: { A: 1.2, gamma: 0.45 },
    })
    expect(progressed.isError, JSON.stringify(progressed)).toBe(false)
    expect((progressed.value as { progress: { sliderValues: Record<string, number> } }).progress.sliderValues.gamma).toBe(0.45)

    const exported = await execute('genui_export_html', {
      path: 'physics/oscillator.genui.json',
    })
    expect(exported.isError, JSON.stringify(exported)).toBe(false)
    const expVal = exported.value as { output: string; selfContained: boolean; evalFree: boolean }
    expect(expVal.output).toBe('physics/oscillator.html')
    expect(expVal.selfContained).toBe(true)
    expect(expVal.evalFree).toBe(true)

    const htmlOnDisk = await readFile(join(workspace, 'physics/oscillator.html'), 'utf8')
    expect(htmlOnDisk).toContain('阻尼简谐振动参数实验台')
    expect(htmlOnDisk).toContain("default-src 'none'")
  })

  it('grades quiz answers and persists flashcard spaced ratings atomically', async () => {
    const quiz = await readExampleJson('linear-algebra-quiz.genui.json')
    await execute('genui_create_widget', { path: 'la.genui.json', widget: quiz })
    const quizProg = await execute('genui_record_progress', {
      path: 'la.genui.json',
      answers: { q1: 'B', q2: ['A', 'B', 'D'], q3: '-2' },
    })
    expect(quizProg.isError).toBe(false)
    expect((quizProg.value as { progress: { passed: boolean; score: number } }).progress).toMatchObject({
      passed: true,
      score: 7,
    })

    const deck = await readExampleJson('probability-deck.genui.json')
    await execute('genui_create_widget', { path: 'prob.genui.json', widget: deck })
    const deckProg = await execute('genui_record_progress', {
      path: 'prob.genui.json',
      ratings: [
        { cardId: 'c1', rating: 'good' },
        { cardId: 'c2', rating: 'again' },
      ],
    })
    expect(deckProg.isError).toBe(false)
    expect((deckProg.value as { progress: { summary: { mastered: number; dueAgain: number } } }).progress.summary).toMatchObject({
      mastered: 1,
      dueAgain: 1,
    })
  })

  it('rejects overwrite=false on existing file, wrong file extensions, and invalid schemas', async () => {
    const walk = await readExampleJson('cauchy-schwarz.genui.json')
    const first = await execute('genui_create_widget', { path: 'proof.genui.json', widget: walk })
    expect(first.isError).toBe(false)

    const dup = await execute('genui_create_widget', { path: 'proof.genui.json', widget: walk, overwrite: false })
    expect(dup.isError).toBe(true)

    const badExt = await execute('genui_create_widget', { path: 'proof.txt', widget: walk })
    expect(badExt.isError).toBe(true)

    const badExportExt = await execute('genui_export_html', { path: 'proof.genui.json', output: 'proof.js' })
    expect(badExportExt.isError).toBe(true)
  })

  it('reports inline schema/XSS errors cleanly in genui_validate_widget without crashing', async () => {
    const res = await execute('genui_validate_widget', {
      widget: {
        schemaVersion: '1.0',
        id: 'evil',
        kind: 'plotter',
        title: 'Evil Plot',
        xDomain: [0, 1],
        sliders: [],
        curves: [{ id: 'c1', label: 'Attack', expression: 'alert(1)' }],
        script: 'alert(1)',
      },
    })
    expect(res.isError).toBe(false)
    const val = res.value as { valid: boolean; errors: Array<{ path: string; message: string }> }
    expect(val.valid).toBe(false)
    expect(val.errors.some(e => e.path === 'script')).toBe(true)
    expect(val.errors.some(e => e.path.includes('expression'))).toBe(true)
  })

  it('blocks workspace traversal, escaping symlinks, and dangling symlinks across all tools', async () => {
    const quiz = await readExampleJson('linear-algebra-quiz.genui.json')
    const outsideTarget = join(outside, 'leak.genui.json')
    await writeFile(outsideTarget, JSON.stringify(quiz), 'utf8')
    await symlink(outsideTarget, join(workspace, 'link.genui.json'))
    await symlink(join(outside, 'dangling.genui.json'), join(workspace, 'dangling.genui.json'))

    expect((await execute('genui_create_widget', { path: '../escape.genui.json', widget: quiz })).isError).toBe(true)
    expect((await execute('genui_create_widget', { path: 'dangling.genui.json', widget: quiz })).isError).toBe(true)
    expect((await execute('genui_validate_widget', { path: 'link.genui.json' })).isError).toBe(true)
    expect((await execute('genui_export_html', { path: 'link.genui.json' })).isError).toBe(true)
    expect((await execute('genui_list_widgets', { directory: '../outside' })).isError).toBe(true)
  })

  it('surfaces malformed .genui.json files safely in genui_list_widgets', async () => {
    await writeFile(join(workspace, 'broken.genui.json'), '{not json', 'utf8')
    const listed = await execute('genui_list_widgets', {})
    expect(listed.isError).toBe(false)
    const val = listed.value as { total: number; validCount: number; widgets: Array<{ path: string; valid: boolean }> }
    expect(val.total).toBe(1)
    expect(val.validCount).toBe(0)
    expect(val.widgets[0]?.valid).toBe(false)
  })

  it('serializes concurrent writes to the same file via ctx.genui.withFileWrite', async () => {
    const order: string[] = []
    const p = join(workspace, 'shared.genui.json')
    await Promise.all([
      ctx.genui.withFileWrite(p, async () => {
        order.push('start-1')
        await new Promise(res => setTimeout(res, 25))
        order.push('end-1')
      }),
      ctx.genui.withFileWrite(p, async () => {
        order.push('start-2')
        order.push('end-2')
      }),
    ])
    expect(order).toEqual(['start-1', 'end-1', 'start-2', 'end-2'])
  })

  it('forwards sandboxPolicy to ctx.fs.writeText when sandboxPolicy service is installed', async () => {
    const resolvedPolicies: unknown[] = []
    const origWrite = ctx.fs.writeText.bind(ctx.fs)
    let seenPolicy: unknown
    ;(ctx.fs as { writeText: typeof ctx.fs.writeText }).writeText = async (target, content, enc, signal, policy) => {
      seenPolicy = policy
      return origWrite(target, content, enc, signal, policy)
    }
    ;(ctx as unknown as { provide: (k: string) => void; set: (k: string, v: unknown) => void }).provide('sandboxPolicy')
    ;(ctx as unknown as { set: (k: string, v: unknown) => void }).set('sandboxPolicy', {
      resolve: (opts: unknown) => {
        resolvedPolicies.push(opts)
        return { mode: 'workspace-write', mocked: true }
      },
    })

    const deck = await readExampleJson('probability-deck.genui.json')
    const res = await execute('genui_create_widget', { path: 'sandboxed.genui.json', widget: deck })
    expect(res.isError).toBe(false)
    expect(resolvedPolicies).toHaveLength(1)
    expect(seenPolicy).toEqual({ mode: 'workspace-write', mocked: true })
  })

  it('accepts stringified JSON widget payload, records walkthrough progress, and supports custom export title', async () => {
    const walk = await readExampleJson('cauchy-schwarz.genui.json')
    const created = await execute('genui_create_widget', {
      path: 'algebra/cs.genui.json',
      widget: JSON.stringify(walk),
    })
    expect(created.isError).toBe(false)

    const prog = await execute('genui_record_progress', {
      path: 'algebra/cs.genui.json',
      revealedCount: 4,
      completedCheckpoints: ['s2', 's4'],
    })
    expect(prog.isError).toBe(false)
    expect((prog.value as { progress: { completed: boolean } }).progress.completed).toBe(true)

    const exp = await execute('genui_export_html', {
      path: 'algebra/cs.genui.json',
      output: 'exports/cauchy-handout.html',
      title: 'Week 4 Handout',
    })
    expect(exp.isError).toBe(false)
    expect((exp.value as { output: string; title: string })).toMatchObject({
      output: 'exports/cauchy-handout.html',
      title: 'Week 4 Handout',
    })
    const html = await readFile(join(workspace, 'exports/cauchy-handout.html'), 'utf8')
    expect(html).toContain('Week 4 Handout')
  })

  it('registers the bundled interactive-explainer skill in ctx.skills', async () => {
    const skills = await ctx.skills.list()
    const ours = skills.find(s => s.name === 'interactive-explainer')
    expect(ours?.provider).toBe('genui-bundled')
    const loaded = await ctx.skills.get('interactive-explainer')
    expect(loaded?.content).toContain('genui_export_html')
  })
})
