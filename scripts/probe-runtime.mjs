// Real DSH 0.2.2-rc.3 Runtime probe (synthetic workspace, zero remote model calls, zero network).
// Mounts the real Cordis Context, system-prompt, tool registry, native tool executor,
// local fs service, skill registry, ctx.genui, all 5 model tools, and bare-name genui-client routes.
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const { Context } = await import('@deepseek-ai/cordis')
const { SkillRegistry } = await import('@deepseek-ai/dsh-skill')
const core = await import('../lib/core/index.js')
const tool = await import('../lib/tool/index.js')
const rootEntry = await import('../lib/index.js')

const workspace = await mkdtemp(join(tmpdir(), 'genui-probe-ws-'))
const outside = await mkdtemp(join(tmpdir(), 'genui-probe-out-'))
const report = {
  success: false,
  scope: 'real DSH 0.2.2-rc.3 tools, skill registry, native executor, fs-local, and HTTP panel routes; no remote model',
  checks: [],
}

async function readExample(fileName) {
  return JSON.parse(await readFile(join(core.bundledExamplesDir(), fileName), 'utf8'))
}

try {
  const ctx = new Context()
  const systemPrompt = await import('@deepseek-ai/dsh-system-prompt')
  await ctx.plugin(systemPrompt.default)
  const dshTools = await import('@deepseek-ai/dsh-tools')
  await ctx.plugin(dshTools.default)

  let hasExecutor = false
  try {
    const toolExecutor = await import('@deepseek-ai/dsh-tool-executor-native')
    await ctx.plugin({ apply: toolExecutor.apply, inject: toolExecutor.inject, name: toolExecutor.name })
    hasExecutor = true
  } catch {
    hasExecutor = false
  }

  const fsLocal = await import('@deepseek-ai/dsh-fs-local')
  await ctx.plugin(fsLocal.default, { cwd: workspace })
  new SkillRegistry(ctx)

  // Mount bare-name client entry prerequisites (connection + workspaceRegistry)
  const registeredRoutes = new Map()
  ctx.provide('connection')
  ctx.provide('workspaceRegistry')
  ctx.set('connection', {
    fetch: {
      register: (route) => { registeredRoutes.set(route.path, route) },
    },
  })
  ctx.set('workspaceRegistry', {
    entities: new Map([['probe-ws', { path: workspace }]]),
  })

  await ctx.plugin(core.default)
  await ctx.plugin({ apply: tool.apply, inject: tool.inject, Config: tool.Config, name: tool.name })
  await ctx.plugin({ apply: rootEntry.apply, inject: rootEntry.inject, name: rootEntry.name })

  assert.ok(ctx.genui, 'ctx.genui service mounted')
  assert.ok(ctx.skills, 'ctx.skills registry mounted')
  report.checks.push('1. ctx.genui service, 5 model tools, skill registry, and genui-client mount on DSH 0.2.2-rc.3')

  // 2. Bundled skill discovery and loading
  const skills = await ctx.skills.list()
  const bundled = skills.filter(s => s.provider === 'genui-bundled').map(s => s.name)
  assert.deepEqual(bundled, ['interactive-explainer'])
  const loadedSkill = await ctx.skills.get('interactive-explainer')
  assert.ok(loadedSkill.content.includes('genui_create_widget'))
  assert.equal(loadedSkill.resourceBase.kind, 'directory')
  report.checks.push('2. bundled skill interactive-explainer registers and loads via ctx.skills')

  const parent = {
    id: 'probe-session',
    ctx: new Context(),
    status: 'running',
    session: { header: { cwd: workspace } },
  }

  const execute = async (name, args = {}) => {
    const signal = new AbortController().signal
    if (hasExecutor) {
      const batch = await ctx.tools.execute({
        calls: [{ id: name, name, arguments: JSON.stringify(args) }],
        signal,
        agent: parent,
      })
      const settled = batch.results?.[0]?.result
      if (settled === undefined) throw new Error(`no result for ${name}`)
      return settled
    }
    return ctx.tools.execute({ callId: name, name, arguments: args, signal, agent: parent })
  }

  // 3. Create plotter widget via genui_create_widget
  const oscillator = await readExample('harmonic-oscillator.genui.json')
  const createdPlot = await execute('genui_create_widget', {
    path: 'physics/oscillator.genui.json',
    widget: oscillator,
  })
  assert.equal(createdPlot.isError, false, JSON.stringify(createdPlot))
  assert.equal(createdPlot.value.kind, 'plotter')
  assert.equal(createdPlot.value.itemCount, 3)
  report.checks.push('3. genui_create_widget validates and writes plotter widget atomically via ctx.fs')

  // 4. Create quiz, walkthrough, and flashcards widgets
  const quiz = await readExample('linear-algebra-quiz.genui.json')
  const walkthrough = await readExample('cauchy-schwarz.genui.json')
  const deck = await readExample('probability-deck.genui.json')
  for (const [p, w] of [
    ['math/quiz.genui.json', quiz],
    ['math/proof.genui.json', walkthrough],
    ['stats/deck.genui.json', deck],
  ]) {
    const r = await execute('genui_create_widget', { path: p, widget: w })
    assert.equal(r.isError, false, JSON.stringify(r))
  }
  report.checks.push('4. genui_create_widget creates quiz, walkthrough, and flashcards widgets cleanly')

  // 5. List widgets and filter by kind
  const listedAll = await execute('genui_list_widgets', {})
  assert.equal(listedAll.isError, false)
  assert.equal(listedAll.value.total, 4)
  assert.equal(listedAll.value.validCount, 4)
  const listedQuiz = await execute('genui_list_widgets', { kind: 'quiz' })
  assert.equal(listedQuiz.value.total, 1)
  report.checks.push('5. genui_list_widgets discovers all 4 nested widgets and filters by kind')

  // 6. Validate workspace widget
  const validatedFile = await execute('genui_validate_widget', { path: 'physics/oscillator.genui.json' })
  assert.equal(validatedFile.isError, false)
  assert.equal(validatedFile.value.valid, true)
  report.checks.push('6. genui_validate_widget verifies workspace .genui.json and safe math AST')

  // 7. Reject XSS / unsafe code injection / undeclared variable in inline validation
  const validatedHostile = await execute('genui_validate_widget', {
    widget: {
      schemaVersion: '1.0',
      id: 'hostile',
      kind: 'plotter',
      title: 'Hostile',
      xDomain: [0, 5],
      sliders: [],
      curves: [{ id: 'c1', label: 'bad', expression: 'constructor + alert(1)' }],
      innerHTML: '<img src=x onerror=alert(1)>',
    },
  })
  assert.equal(validatedHostile.isError, false)
  assert.equal(validatedHostile.value.valid, false)
  assert.ok(validatedHostile.value.errors.some(e => e.path === 'innerHTML'))
  assert.ok(validatedHostile.value.errors.some(e => e.path.includes('expression')))
  report.checks.push('7. genui_validate_widget blocks innerHTML field and unsafe expression tokens')

  // 8. Record quiz progress and verify grading persistence
  const quizProgress = await execute('genui_record_progress', {
    path: 'math/quiz.genui.json',
    answers: { q1: 'B', q2: ['A', 'B', 'D'], q3: '-2' },
  })
  assert.equal(quizProgress.isError, false, JSON.stringify(quizProgress))
  assert.equal(quizProgress.value.progress.score, 7)
  assert.equal(quizProgress.value.progress.passed, true)
  const quizOnDisk = JSON.parse(await readFile(join(workspace, 'math/quiz.genui.json'), 'utf8'))
  assert.equal(quizOnDisk.progress.percent, 100)
  report.checks.push('8. genui_record_progress grades single/multi/short quiz and persists state to disk')

  // 9. Record flashcards spaced ratings
  const deckProgress = await execute('genui_record_progress', {
    path: 'stats/deck.genui.json',
    ratings: [
      { cardId: 'c1', rating: 'good' },
      { cardId: 'c2', rating: 'hard' },
      { cardId: 'c3', rating: 'again' },
    ],
  })
  assert.equal(deckProgress.isError, false, JSON.stringify(deckProgress))
  assert.deepEqual(deckProgress.value.progress.summary, { total: 4, reviewed: 3, mastered: 1, dueAgain: 1 })
  report.checks.push('9. genui_record_progress computes and persists spaced flashcard ratings')

  // 10. Record walkthrough & plotter progress
  const walkProgress = await execute('genui_record_progress', {
    path: 'math/proof.genui.json',
    revealedCount: 4,
    completedCheckpoints: ['s2', 's4'],
  })
  assert.equal(walkProgress.isError, false)
  assert.equal(walkProgress.value.progress.completed, true)
  const plotProgress = await execute('genui_record_progress', {
    path: 'physics/oscillator.genui.json',
    sliderValues: { gamma: 0.45, omega: 3.5 },
  })
  assert.equal(plotProgress.isError, false)
  assert.equal(plotProgress.value.progress.sliderValues.gamma, 0.45)
  report.checks.push('10. genui_record_progress persists walkthrough completion and plotter sliders')

  // 11. Export offline self-contained HTML handout and check CSP & zero-eval invariants
  const exported = await execute('genui_export_html', {
    path: 'physics/oscillator.genui.json',
    output: 'handouts/oscillator.html',
  })
  assert.equal(exported.isError, false, JSON.stringify(exported))
  assert.equal(exported.value.selfContained, true)
  assert.equal(exported.value.evalFree, true)
  const html = await readFile(join(workspace, 'handouts/oscillator.html'), 'utf8')
  assert.ok(html.includes("default-src 'none'"))
  assert.ok(!/\beval\s*\(/.test(html))
  assert.ok(!/\binnerHTML\b/.test(html))
  assert.ok(!/https?:\/\/(?!www\.w3\.org\/2000\/svg)/i.test(html))
  report.checks.push('11. genui_export_html compiles zero-dependency CSP-protected offline HTML handout')

  // 12. Verify script-tag breakout escaping in exported HTML
  const xssQuiz = {
    schemaVersion: '1.0',
    id: 'xss-check',
    kind: 'quiz',
    title: 'Safe </script><img src=x onerror=alert(1)> Check',
    questions: [{ id: 'q1', type: 'short', prompt: '</script><!--', answer: 'ok', explanation: 'escaped' }],
  }
  await execute('genui_create_widget', { path: 'xss.genui.json', widget: xssQuiz })
  await execute('genui_export_html', { path: 'xss.genui.json' })
  const xssHtml = await readFile(join(workspace, 'xss.html'), 'utf8')
  assert.ok(!xssHtml.includes('<img src=x'))
  assert.ok(xssHtml.includes('\\u003c/script\\u003e'))
  report.checks.push('12. genui_export_html strictly escapes </script> and HTML injection payloads')

  // 13. Workspace escape rejection (traversal + escaping symlink + dangling symlink)
  const outSecret = join(outside, 'secret.genui.json')
  await writeFile(outSecret, JSON.stringify(quiz), 'utf8')
  await symlink(outSecret, join(workspace, 'escape-link.genui.json'))
  await symlink(join(outside, 'dangling.genui.json'), join(workspace, 'dangling.genui.json'))
  assert.equal((await execute('genui_validate_widget', { path: '../escape.genui.json' })).isError, true)
  assert.equal((await execute('genui_validate_widget', { path: 'escape-link.genui.json' })).isError, true)
  assert.equal((await execute('genui_create_widget', { path: 'dangling.genui.json', widget: quiz })).isError, true)
  report.checks.push('13. tools reject traversal, escaping symlinks, and dangling symlinks')

  // 14. Bare-name genui-client registered buffered /api/genui/* routes
  assert.equal(registeredRoutes.size, 9)
  for (const route of registeredRoutes.values()) {
    assert.equal(route.requestBody, 'buffered')
  }
  const httpWidgets = await registeredRoutes.get('/api/genui/widgets').fetch(
    new Request('http://127.0.0.1/api/genui/widgets?workspace=probe-ws'),
  )
  assert.equal(httpWidgets.status, 200)
  const httpWidgetsJson = await httpWidgets.json()
  assert.equal(httpWidgetsJson.total, 5)
  report.checks.push('14. bare-name genui-client registers 9 buffered /api/genui/* routes reading workspace widgets')

  // 15. HTTP symlink confinement returns 403
  const httpEscape = await registeredRoutes.get('/api/genui/widget').fetch(
    new Request('http://127.0.0.1/api/genui/widget?workspace=probe-ws&path=escape-link.genui.json'),
  )
  assert.equal(httpEscape.status, 403)
  report.checks.push('15. HTTP /api/genui/widget rejects escaping symlinks with HTTP 403')

  report.success = true
  console.log(JSON.stringify(report, null, 2))
} catch (error) {
  report.success = false
  report.error = String(error && error.stack ? error.stack : error)
  console.error(JSON.stringify(report, null, 2))
  process.exitCode = 1
} finally {
  await rm(workspace, { recursive: true, force: true })
  await rm(outside, { recursive: true, force: true })
}
