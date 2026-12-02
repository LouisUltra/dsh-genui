// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import * as React from 'react'
import { bundledExamplesDir } from '../../src/core/index.ts'

const BUNDLE = join(__dirname, '..', '..', 'client', 'genui.js')

function loadPanel(): (props?: Record<string, unknown>) => React.ReactElement {
  const code = readFileSync(BUNDLE, 'utf8')
  let entry: { id: string; factory: (req: (name: string) => unknown) => Record<string, unknown> } | undefined
  const fakeWindow = { __ModuleLoader__: { load: (loaded: typeof entry) => { entry = loaded } } }
  new Function('window', code)(fakeWindow)
  const mod = entry!.factory((name) => {
    if (name === 'react') return React
    throw new Error(`unexpected require(${name})`)
  })
  let mainPanel: ((props?: Record<string, unknown>) => React.ReactElement) | undefined
  const ctx = {
    slots: {
      inject: (_slot: string, fn: () => unknown) => { fn(); return () => undefined },
      register: (options: Record<string, unknown>, component: (props?: Record<string, unknown>) => React.ReactElement) => {
        if (options.name === 'main') mainPanel = component
        return () => undefined
      },
    },
    effect: (fn: () => unknown) => { fn(); return () => undefined },
  }
  ;(mod.apply as (ctx: unknown) => void)(ctx)
  return mainPanel!
}

const EXAMPLES = {
  plotter: JSON.parse(readFileSync(join(bundledExamplesDir(), 'harmonic-oscillator.genui.json'), 'utf8')) as Record<string, unknown>,
  quiz: JSON.parse(readFileSync(join(bundledExamplesDir(), 'linear-algebra-quiz.genui.json'), 'utf8')) as Record<string, unknown>,
  walkthrough: JSON.parse(readFileSync(join(bundledExamplesDir(), 'cauchy-schwarz.genui.json'), 'utf8')) as Record<string, unknown>,
  flashcards: JSON.parse(readFileSync(join(bundledExamplesDir(), 'probability-deck.genui.json'), 'utf8')) as Record<string, unknown>,
}

const WIDGET_MAP: Record<string, Record<string, unknown>> = {
  'harmonic-oscillator.genui.json': EXAMPLES.plotter,
  'linear-algebra-quiz.genui.json': EXAMPLES.quiz,
  'cauchy-schwarz.genui.json': EXAMPLES.walkthrough,
  'probability-deck.genui.json': EXAMPLES.flashcards,
}

function installFetchMock() {
  const calls: Array<{ url: string; method: string; body?: unknown }> = []
  const fetchMock = vi.fn(async (input: unknown, init?: RequestInit) => {
    const url = String(input)
    const parsed = new URL(url, 'http://127.0.0.1')
    const method = init?.method ?? 'GET'
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined
    calls.push({ url: parsed.pathname, method, body })

    if (parsed.pathname === '/api/genui/workspaces') {
      return new Response(JSON.stringify({ workspaces: [{ id: 'ws1', path: '/tmp/genui-demo' }] }), { status: 200 })
    }
    if (parsed.pathname === '/api/genui/examples') {
      return new Response(JSON.stringify({
        examples: [{ id: 'harmonic-oscillator', kind: 'plotter', title: '阻尼简谐振动参数实验台' }],
      }), { status: 200 })
    }
    if (parsed.pathname === '/api/genui/skills') {
      return new Response(JSON.stringify({
        skills: [{
          name: 'interactive-explainer',
          description: 'Turn static explanations into safe declarative GenUI widgets.',
          whenToUse: 'Math formulas, proofs, quizzes, flashcards',
          provider: 'genui-bundled',
        }],
      }), { status: 200 })
    }
    if (parsed.pathname === '/api/genui/widgets') {
      return new Response(JSON.stringify({
        total: 4,
        widgets: [
          { path: 'harmonic-oscillator.genui.json', valid: true, id: 'harmonic-oscillator', kind: 'plotter', title: '阻尼简谐振动参数实验台', itemCount: 3, progressSummary: '未记录', sizeBytes: 1200, errorCount: 0 },
          { path: 'linear-algebra-quiz.genui.json', valid: true, id: 'linear-algebra-quiz', kind: 'quiz', title: '特征值与正交矩阵概念自测', itemCount: 3, progressSummary: '未作答', sizeBytes: 1400, errorCount: 0 },
          { path: 'cauchy-schwarz.genui.json', valid: true, id: 'cauchy-schwarz', kind: 'walkthrough', title: '柯西-施瓦茨不等式（内积空间版）分步证明', itemCount: 4, progressSummary: '已展开 1/4 步', sizeBytes: 1600, errorCount: 0 },
          { path: 'probability-deck.genui.json', valid: true, id: 'probability-deck', kind: 'flashcards', title: '概率论核心定理速记卡组', itemCount: 4, progressSummary: '未记录', sizeBytes: 1300, errorCount: 0 },
        ],
      }), { status: 200 })
    }
    if (parsed.pathname === '/api/genui/widget') {
      const p = parsed.searchParams.get('path') ?? ''
      const widget = WIDGET_MAP[p]
      return new Response(JSON.stringify({ path: p, valid: true, widget }), { status: 200 })
    }
    if (parsed.pathname === '/api/genui/progress') {
      const b = body as Record<string, unknown>
      const p = String(b.path ?? '')
      const base = WIDGET_MAP[p] ?? {}
      const updated = Object.assign({}, base, {
        progress: p.includes('flashcards') || p.includes('probability')
          ? { kind: 'flashcards', attempts: 1, ratings: { c1: { rating: 'good', reviews: 1, streak: 1, nextIntervalDays: 1 } }, summary: { total: 4, reviewed: 1, mastered: 1, dueAgain: 0 } }
          : p.includes('quiz')
            ? { kind: 'quiz', attempts: 1, score: 7, maxScore: 7, percent: 100, passed: true, answers: b.answers ?? {}, results: { q1: true, q2: true, q3: true } }
            : p.includes('cauchy') || typeof b.revealedCount === 'number'
              ? { kind: 'walkthrough', attempts: 1, revealedCount: Number(b.revealedCount ?? 1), completedCheckpoints: Array.isArray(b.completedCheckpoints) ? b.completedCheckpoints : [] }
              : { kind: 'plotter', attempts: 1, sliderValues: b.sliderValues ?? {} },
      })
      return new Response(JSON.stringify({ path: p, widget: updated, progressSummary: '已保存' }), { status: 200 })
    }
    if (parsed.pathname === '/api/genui/export') {
      const b = body as { path: string }
      return new Response(JSON.stringify({
        source: b.path,
        output: b.path.replace('.genui.json', '.html'),
        sizeBytes: 12345,
        selfContained: true,
        evalFree: true,
      }), { status: 200 })
    }
    if (parsed.pathname === '/api/genui/validate') {
      return new Response(JSON.stringify({ valid: true, kind: 'quiz', title: 'Inline Quiz', itemCount: 1, errors: [], warnings: [] }), { status: 200 })
    }
    return new Response(JSON.stringify({ error: `unhandled ${parsed.pathname}` }), { status: 404 })
  })
  vi.stubGlobal('fetch', fetchMock)
  return { fetchMock, calls }
}

describe('GenUI 3-tab React panel interactions', () => {
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it('renders live plotter SVG, updates curve path on slider drag, and saves slider progress', async () => {
    const { calls } = installFetchMock()
    const Panel = loadPanel()
    const { container } = render(React.createElement(Panel))

    await waitFor(() => expect(screen.getByRole('img', { name: /阻尼简谐振动参数实验台/ })).toBeTruthy())
    const pathEl = container.querySelector('[data-curve-id="displacement"] path')
    expect(pathEl).not.toBeNull()
    const beforeD = pathEl!.getAttribute('d')

    const gammaSlider = screen.getByLabelText(/阻尼系数 \(gamma\)/)
    fireEvent.change(gammaSlider, { target: { value: '0.6' } })
    expect(screen.getByTestId('slider-val-gamma').textContent).toContain('0.6')

    const afterD = container.querySelector('[data-curve-id="displacement"] path')!.getAttribute('d')
    expect(afterD).not.toBe(beforeD)

    fireEvent.click(screen.getByRole('button', { name: '保存参数' }))
    await waitFor(() => expect(calls.some(c => c.url === '/api/genui/progress')).toBe(true))
  })

  it('answers a quiz widget with instant feedback and saves score via /api/genui/progress', async () => {
    const { calls } = installFetchMock()
    const Panel = loadPanel()
    render(React.createElement(Panel))

    await waitFor(() => expect(screen.getByText('特征值与正交矩阵概念自测')).toBeTruthy())
    fireEvent.click(screen.getByText('特征值与正交矩阵概念自测'))
    await waitFor(() => expect(screen.getByText(/对于任意实对称矩阵 A/)).toBeTruthy())

    fireEvent.click(screen.getByLabelText(/B\. 所有特征值均为实数/))
    fireEvent.click(screen.getByLabelText(/A\. det\(Q\)/))
    fireEvent.click(screen.getByLabelText(/B\. Q 保持向量欧氏范数不变/))
    fireEvent.click(screen.getByLabelText(/D\. Q 的逆矩阵等于其转置矩阵/))
    fireEvent.change(screen.getByLabelText('简答题 3'), { target: { value: '-2' } })

    fireEvent.click(screen.getByRole('button', { name: '提交判分并保存' }))
    await waitFor(() => expect(screen.getByText(/7 \/ 7/)).toBeTruthy())
    expect(calls.some(c => c.url === '/api/genui/progress')).toBe(true)
  })

  it('reveals derivation walkthrough steps and flips/rates flashcards', async () => {
    const { calls } = installFetchMock()
    const Panel = loadPanel()
    render(React.createElement(Panel))

    await waitFor(() => expect(screen.getByText(/柯西-施瓦茨不等式/)).toBeTruthy())
    fireEvent.click(screen.getByText(/柯西-施瓦茨不等式/))
    await waitFor(() => expect(screen.getByText(/步骤 1：单独处理退化情形/)).toBeTruthy())
    fireEvent.click(screen.getByRole('button', { name: /展开下一步/ }))
    await waitFor(() => expect(screen.getByText(/步骤 2：构造非负辅助函数/)).toBeTruthy())

    fireEvent.click(screen.getByText('概率论核心定理速记卡组'))
    await waitFor(() => expect(screen.getByText(/贝叶斯公式/)).toBeTruthy())
    fireEvent.click(screen.getByRole('button', { name: '翻转卡片' }))
    await waitFor(() => expect(screen.getByRole('button', { name: '掌握 (good)' })).toBeTruthy())
    fireEvent.click(screen.getByRole('button', { name: '掌握 (good)' }))
    await waitFor(() => expect(calls.some(c => c.url === '/api/genui/progress' && (c.body as { rating?: string })?.rating === 'good')).toBe(true))
  })

  it('exports offline HTML, validates JSON on tab 2, and displays bundled skills on tab 3', async () => {
    const { calls } = installFetchMock()
    const Panel = loadPanel()
    render(React.createElement(Panel))

    await waitFor(() => expect(screen.getByRole('tab', { name: '导出与校验' })).toBeTruthy())
    fireEvent.click(screen.getByRole('tab', { name: '导出与校验' }))
    await waitFor(() => expect(screen.getByText('工作区教具清单与一键离线导出')).toBeTruthy())

    const exportBtns = screen.getAllByRole('button', { name: '导出离线 HTML' })
    fireEvent.click(exportBtns[0]!)
    await waitFor(() => expect(screen.getByText(/已导出离线交互讲义/)).toBeTruthy())
    expect(calls.some(c => c.url === '/api/genui/export')).toBe(true)

    fireEvent.change(screen.getByLabelText('待校验的 GenUI JSON'), { target: { value: '{"id":"demo"}' } })
    fireEvent.click(screen.getByRole('button', { name: '运行 Schema 校验' }))
    await waitFor(() => expect(screen.getByText(/校验通过：quiz/)).toBeTruthy())

    fireEvent.click(screen.getByRole('tab', { name: '技能' }))
    await waitFor(() => expect(screen.getByText('interactive-explainer')).toBeTruthy())
  })

  it('filters workspace widgets by kind chips and resets plotter slider to default', async () => {
    installFetchMock()
    const Panel = loadPanel()
    render(React.createElement(Panel))

    await waitFor(() => expect(screen.getByTestId('slider-val-gamma')).toBeTruthy())
    const gammaSlider = screen.getByLabelText(/阻尼系数 \(gamma\)/)
    fireEvent.change(gammaSlider, { target: { value: '0.65' } })
    expect(screen.getByTestId('slider-val-gamma').textContent).toContain('0.65')
    fireEvent.click(screen.getByRole('button', { name: '重置默认' }))
    expect(screen.getByTestId('slider-val-gamma').textContent).toContain('0.2')

    fireEvent.click(screen.getByRole('button', { name: '测验' }))
    expect(screen.getByText('特征值与正交矩阵概念自测')).toBeTruthy()
    expect(screen.queryByText('概率论核心定理速记卡组')).toBeNull()
  })

  it('toggles hints in quiz and checkpoints in walkthrough without crashing', async () => {
    installFetchMock()
    const Panel = loadPanel()
    render(React.createElement(Panel))

    await waitFor(() => expect(screen.getByText('特征值与正交矩阵概念自测')).toBeTruthy())
    fireEvent.click(screen.getByText('特征值与正交矩阵概念自测'))
    await waitFor(() => expect(screen.getAllByRole('button', { name: '查看提示' }).length).toBeGreaterThan(0))
    fireEvent.click(screen.getAllByRole('button', { name: '查看提示' })[0]!)
    expect(screen.getByText(/零矩阵或负定矩阵/)).toBeTruthy()

    fireEvent.click(screen.getByText(/柯西-施瓦茨不等式/))
    await waitFor(() => expect(screen.getByRole('button', { name: '全部展开' })).toBeTruthy())
    fireEvent.click(screen.getByRole('button', { name: '全部展开' }))
    await waitFor(() => expect(screen.getByText(/结论：/)).toBeTruthy())
    fireEvent.click(screen.getAllByRole('button', { name: '查看自检解答' })[0]!)
    expect(screen.getByText(/实内积满足对称性/)).toBeTruthy()
  })

  it('adapts panel and SVG canvas colors reactively when host toggles dark mode', async () => {
    installFetchMock()
    document.documentElement.style.colorScheme = 'light'
    const Panel = loadPanel()
    const { container } = render(React.createElement(Panel))

    await waitFor(() => expect(container.querySelector('[data-genui-theme="light"]')).not.toBeNull())
    await waitFor(() => expect(container.querySelector('[data-curve-id="displacement"] path')).not.toBeNull())
    expect(container.querySelector('[data-curve-id="displacement"] path')?.getAttribute('stroke')).toBe('#0072B2')

    document.documentElement.style.colorScheme = 'dark'
    await waitFor(() => expect(container.querySelector('[data-genui-theme="dark"]')).not.toBeNull())
    expect(container.querySelector('[data-curve-id="displacement"] path')?.getAttribute('stroke')).toBe('#4ea8de')

    document.documentElement.style.colorScheme = 'light'
    await waitFor(() => expect(container.querySelector('[data-genui-theme="light"]')).not.toBeNull())
  })

  it('prompts for explicit workspace selection when multiple workspaces are open', async () => {
    const fetchMock = vi.fn(async (input: unknown) => {
      const parsed = new URL(String(input), 'http://127.0.0.1')
      if (parsed.pathname === '/api/genui/workspaces') {
        return new Response(JSON.stringify({
          workspaces: [
            { id: 'ws-a', path: '/tmp/ws-a' },
            { id: 'ws-b', path: '/tmp/ws-b' },
          ],
        }), { status: 200 })
      }
      if (parsed.pathname === '/api/genui/widgets') {
        expect(parsed.searchParams.get('workspace')).toBe('ws-b')
        return new Response(JSON.stringify({
          total: 1,
          widgets: [{ path: 'linear-algebra-quiz.genui.json', valid: true, id: 'linear-algebra-quiz', kind: 'quiz', title: '特征值与正交矩阵概念自测', itemCount: 3, sizeBytes: 1400, errorCount: 0 }],
        }), { status: 200 })
      }
      if (parsed.pathname === '/api/genui/widget') {
        return new Response(JSON.stringify({ path: 'linear-algebra-quiz.genui.json', valid: true, widget: EXAMPLES.quiz }), { status: 200 })
      }
      return new Response(JSON.stringify({ examples: [], skills: [] }), { status: 200 })
    })
    vi.stubGlobal('fetch', fetchMock)

    const Panel = loadPanel()
    render(React.createElement(Panel))
    await waitFor(() => expect(screen.getByText(/当前已打开多个工作区/)).toBeTruthy())

    fireEvent.change(screen.getByLabelText('选择工作区'), { target: { value: 'ws-b' } })
    await waitFor(() => expect(screen.getByText('特征值与正交矩阵概念自测')).toBeTruthy())
  })

  it('injects scoped <style data-genui-styles> using --dsw-* tokens without hardcoded blue accents and cleans up on unmount', async () => {
    installFetchMock()
    const code = readFileSync(BUNDLE, 'utf8')
    expect(code).toContain('--dsw-alias-button-primary-fill')
    expect(code).toContain('--dsw-alias-brand-primary')
    expect(code).not.toMatch(/#(?:0f4c81|1d4ed8|2563eb)/i)

    const Panel = loadPanel()
    const { unmount } = render(React.createElement(Panel))
    await waitFor(() => expect(document.querySelector('style[data-genui-styles]')).not.toBeNull())
    const styleEl = document.querySelector('style[data-genui-styles]')!
    expect(styleEl.textContent).toContain('.genui-range::-webkit-slider-thumb')
    expect(styleEl.textContent).toContain('tabular-nums')

    unmount()
    expect(document.querySelector('style[data-genui-styles]')).toBeNull()
  })

  it('supports micro-step slider buttons, per-slider reset dot, and interactive SVG crosshair hover tooltip', async () => {
    installFetchMock()
    const Panel = loadPanel()
    const { container } = render(React.createElement(Panel))

    await waitFor(() => expect(screen.getByTestId('slider-val-gamma')).toBeTruthy())
    expect(screen.queryByTestId('slider-reset-gamma')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: '增大 阻尼系数' }))
    expect(screen.getByTestId('slider-val-gamma').textContent).toContain('0.25')
    expect(screen.getByTestId('slider-reset-gamma')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: '减小 阻尼系数' }))
    expect(screen.getByTestId('slider-val-gamma').textContent).toContain('0.2')
    expect(screen.queryByTestId('slider-reset-gamma')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: '增大 阻尼系数' }))
    fireEvent.click(screen.getByTestId('slider-reset-gamma'))
    expect(screen.getByTestId('slider-val-gamma').textContent).toContain('0.2')

    const svg = container.querySelector('svg[role="img"]')!
    const rectSpy = vi.spyOn(svg, 'getBoundingClientRect').mockReturnValue({
      left: 0, top: 0, right: 640, bottom: 320, width: 640, height: 320, x: 0, y: 0, toJSON: () => ({}),
    })
    expect(screen.getByTestId('slider-val-gamma').textContent).toContain('s⁻¹')
    fireEvent.pointerEnter(svg)
    fireEvent.pointerMove(svg, { clientX: 280, clientY: 160 })
    fireEvent.pointerMove(svg, { clientX: 320, clientY: 160 })
    await waitFor(() => expect(screen.getByTestId('plotter-crosshair')).toBeTruthy())
    expect(rectSpy.mock.calls.length).toBeLessThanOrEqual(2)
    const tooltip = screen.getByTestId('plotter-hover-tooltip')
    expect(tooltip.textContent).toContain('x =')
    expect(tooltip.textContent).toContain('阻尼位移 x(t)')

    fireEvent.pointerLeave(svg)
    expect(screen.queryByTestId('plotter-crosshair')).toBeNull()
    expect(screen.queryByTestId('plotter-hover-tooltip')).toBeNull()
  })

  it('shows a dismissible inline header status pill on save without a full-width top banner', async () => {
    installFetchMock()
    const Panel = loadPanel()
    render(React.createElement(Panel))

    await waitFor(() => expect(screen.getByRole('button', { name: '保存参数' })).toBeTruthy())
    fireEvent.click(screen.getByRole('button', { name: '保存参数' }))
    const pill = await screen.findByTestId('genui-status-pill')
    expect(pill.getAttribute('role')).toBe('status')
    expect(pill.textContent).toContain('已保存')

    fireEvent.click(screen.getByRole('button', { name: '关闭提示' }))
    expect(screen.queryByTestId('genui-status-pill')).toBeNull()
  })

  it('supports Space to flip and 1/2/3 keyboard shortcuts to rate flashcards', async () => {
    const { calls } = installFetchMock()
    const Panel = loadPanel()
    render(React.createElement(Panel))

    await waitFor(() => expect(screen.getByText('概率论核心定理速记卡组')).toBeTruthy())
    fireEvent.click(screen.getByText('概率论核心定理速记卡组'))
    await waitFor(() => expect(screen.getByText(/贝叶斯公式/)).toBeTruthy())

    fireEvent.keyDown(window, { key: ' ', code: 'Space' })
    await waitFor(() => expect(screen.getByRole('button', { name: '掌握 (good)' })).toBeTruthy())

    fireEvent.keyDown(window, { key: '3' })
    await waitFor(() => expect(calls.some(c => c.url === '/api/genui/progress' && (c.body as { rating?: string })?.rating === 'good')).toBe(true))
  })

  it('ignores stale /api/genui/progress responses if the user switched widgets while saving', async () => {
    let resolveStaleSave: ((value: Response) => void) | undefined
    const fetchMock = vi.fn(async (input: unknown, init?: RequestInit) => {
      const parsed = new URL(String(input), 'http://127.0.0.1')
      if (parsed.pathname === '/api/genui/workspaces') {
        return new Response(JSON.stringify({ workspaces: [{ id: 'ws1', path: '/tmp/genui-demo' }] }), { status: 200 })
      }
      if (parsed.pathname === '/api/genui/widgets') {
        return new Response(JSON.stringify({
          total: 2,
          widgets: [
            { path: 'cauchy-schwarz.genui.json', valid: true, id: 'cauchy-schwarz', kind: 'walkthrough', title: '柯西-施瓦茨不等式（内积空间版）分步证明', itemCount: 4, progressSummary: '已展开 1/4 步', sizeBytes: 1600, errorCount: 0 },
            { path: 'probability-deck.genui.json', valid: true, id: 'probability-deck', kind: 'flashcards', title: '概率论核心定理速记卡组', itemCount: 4, progressSummary: '未记录', sizeBytes: 1300, errorCount: 0 },
          ],
        }), { status: 200 })
      }
      if (parsed.pathname === '/api/genui/widget') {
        const p = parsed.searchParams.get('path') ?? ''
        return new Response(JSON.stringify({ path: p, valid: true, widget: WIDGET_MAP[p] }), { status: 200 })
      }
      if (parsed.pathname === '/api/genui/progress' && init?.method === 'POST') {
        return new Promise<Response>((resolve) => { resolveStaleSave = resolve })
      }
      return new Response(JSON.stringify({ examples: [], skills: [] }), { status: 200 })
    })
    vi.stubGlobal('fetch', fetchMock)

    const Panel = loadPanel()
    render(React.createElement(Panel))
    await waitFor(() => expect(screen.getByText(/步骤 1：单独处理退化情形/)).toBeTruthy())

    fireEvent.click(screen.getByRole('button', { name: '全部展开' }))
    fireEvent.click(screen.getByText('概率论核心定理速记卡组'))
    await waitFor(() => expect(screen.getByText(/贝叶斯公式/)).toBeTruthy())

    resolveStaleSave!(new Response(JSON.stringify({
      path: 'cauchy-schwarz.genui.json',
      widget: EXAMPLES.walkthrough,
      progressSummary: '已展开 4/4 步',
    }), { status: 200 }))

    await waitFor(() => expect(screen.getByTestId('genui-status-pill').textContent).toContain('4/4'))
    expect(screen.getByText(/贝叶斯公式/)).toBeTruthy()
  })

  it('scopes flashcard keyboard shortcuts away from modifiers, external dialogs, and combobox controls', async () => {
    installFetchMock()
    const Panel = loadPanel()
    render(React.createElement(Panel))

    await waitFor(() => expect(screen.getByText('概率论核心定理速记卡组')).toBeTruthy())
    fireEvent.click(screen.getByText('概率论核心定理速记卡组'))
    await waitFor(() => expect(screen.getByText(/贝叶斯公式/)).toBeTruthy())

    // Modifier combos must be ignored
    fireEvent.keyDown(window, { key: ' ', code: 'Space', ctrlKey: true })
    fireEvent.keyDown(window, { key: ' ', code: 'Space', metaKey: true })
    fireEvent.keyDown(window, { key: ' ', code: 'Space', altKey: true })
    expect(screen.queryByRole('button', { name: '掌握 (good)' })).toBeNull()

    // External dialog must suppress flashcard shortcuts
    const extDialog = document.createElement('div')
    extDialog.setAttribute('role', 'dialog')
    document.body.appendChild(extDialog)
    fireEvent.keyDown(window, { key: ' ', code: 'Space' })
    expect(screen.queryByRole('button', { name: '掌握 (good)' })).toBeNull()
    document.body.removeChild(extDialog)

    // Focus inside an external combobox must suppress shortcuts
    const extCombo = document.createElement('div')
    extCombo.setAttribute('role', 'combobox')
    extCombo.setAttribute('tabindex', '0')
    document.body.appendChild(extCombo)
    extCombo.focus()
    fireEvent.keyDown(extCombo, { key: ' ', code: 'Space' })
    expect(screen.queryByRole('button', { name: '掌握 (good)' })).toBeNull()
    document.body.removeChild(extCombo)
  })

  it('shows basename workspace labels, formats export size in KB, and reloads revised widget content on refresh', async () => {
    let revCount = 1
    const fetchMock = vi.fn(async (input: unknown) => {
      const parsed = new URL(String(input), 'http://127.0.0.1')
      if (parsed.pathname === '/api/genui/workspaces') {
        return new Response(JSON.stringify({
          workspaces: [
            { id: 'ws-a', path: '/private/tmp/demo-alpha' },
            { id: 'ws-b', path: '/private/tmp/demo-beta' },
          ],
        }), { status: 200 })
      }
      if (parsed.pathname === '/api/genui/widgets') {
        return new Response(JSON.stringify({
          total: 1,
          widgets: [{ path: 'harmonic-oscillator.genui.json', valid: true, id: 'harmonic-oscillator', kind: 'plotter', title: revCount === 1 ? '阻尼简谐振动参数实验台' : '阻尼振动（Agent 更新版）', itemCount: 3, sizeBytes: 1200, errorCount: 0 }],
        }), { status: 200 })
      }
      if (parsed.pathname === '/api/genui/widget') {
        const w = structuredClone(EXAMPLES.plotter) as Record<string, unknown>
        if (revCount > 1) w.title = '阻尼振动（Agent 更新版）'
        return new Response(JSON.stringify({ path: 'harmonic-oscillator.genui.json', valid: true, revision: `rev-${revCount}`, widget: w }), { status: 200 })
      }
      if (parsed.pathname === '/api/genui/export') {
        return new Response(JSON.stringify({ source: 'harmonic-oscillator.genui.json', output: 'harmonic-oscillator.html', sizeBytes: 12345, selfContained: true, evalFree: true }), { status: 200 })
      }
      return new Response(JSON.stringify({ examples: [], skills: [] }), { status: 200 })
    })
    vi.stubGlobal('fetch', fetchMock)

    const Panel = loadPanel()
    render(React.createElement(Panel))
    await waitFor(() => expect(screen.getByLabelText('选择工作区')).toBeTruthy())

    const selectEl = screen.getByLabelText('选择工作区') as HTMLSelectElement
    const optionTexts = Array.from(selectEl.options).map(o => o.textContent)
    expect(optionTexts).toContain('demo-alpha')
    expect(optionTexts).toContain('demo-beta')
    expect(optionTexts.join(' ')).not.toContain('/private/tmp/')

    fireEvent.change(selectEl, { target: { value: 'ws-a' } })
    await waitFor(() => expect(screen.getByRole('button', { name: '导出离线 HTML' })).toBeTruthy())

    fireEvent.click(screen.getByRole('button', { name: '导出离线 HTML' }))
    await waitFor(() => expect(screen.getByTestId('genui-status-pill').textContent).toContain('12.1 KB'))

    revCount = 2
    fireEvent.click(screen.getByRole('button', { name: '刷新' }))
    await waitFor(() => expect(screen.getAllByText('阻尼振动（Agent 更新版）').length).toBeGreaterThan(0))
  })
})
