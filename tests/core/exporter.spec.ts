// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  bundledExamplesDir,
  compileWidgetToHtml,
  escapeHtml,
  escapeJsonForScriptTag,
  parseWidget,
} from '../../src/core/index.ts'

function loadExample(name: string) {
  return parseWidget(JSON.parse(readFileSync(join(bundledExamplesDir(), name), 'utf8')))
}

describe('offline self-contained HTML handout compiler', () => {
  it('compiles all four widget kinds with CSP, zero external fetches, and zero eval/innerHTML', () => {
    const files = [
      'harmonic-oscillator.genui.json',
      'linear-algebra-quiz.genui.json',
      'cauchy-schwarz.genui.json',
      'probability-deck.genui.json',
    ]
    for (const file of files) {
      const html = compileWidgetToHtml(loadExample(file))
      expect(html).toContain('<!DOCTYPE html>')
      expect(html).toContain('Content-Security-Policy')
      expect(html).toContain("default-src 'none'")
      // Only the standard W3C SVG namespace URI is permitted; zero remote scripts/stylesheets/fetches.
      expect(html).not.toMatch(/https?:\/\/(?!www\.w3\.org\/2000\/svg)/i)
      expect(html).not.toMatch(/<script[^>]+src=/i)
      expect(html).not.toMatch(/<link[^>]+href=/i)
      expect(html).not.toMatch(/\beval\s*\(/)
      expect(html).not.toMatch(/\bnew\s+Function\b/)
      expect(html).not.toMatch(/\binnerHTML\b/)
      expect(html).not.toMatch(/\bdocument\.write\b/)
    }
  })

  it('strictly escapes HTML special characters and script-tag breakout payloads', () => {
    const xssPayload = '</script><img src=x onerror=alert(1)><!-- & "\' \u2028mid\u2029 end'
    const hostileQuiz = parseWidget({
      schemaVersion: '1.0',
      id: 'xss-quiz',
      kind: 'quiz',
      title: `Title ${xssPayload}`,
      description: `Desc ${xssPayload}`,
      subject: `Subj <script>`,
      tags: ['<b>tag</b>'],
      questions: [
        {
          id: 'q1',
          type: 'short',
          prompt: `Prompt ${xssPayload}`,
          answer: 'ok',
          hint: `Hint ${xssPayload}`,
          explanation: `Expl ${xssPayload}`,
        },
      ],
    })

    const html = compileWidgetToHtml(hostileQuiz)
    expect(html).not.toContain('<img src=x')
    expect(html).not.toContain('<b>tag</b>')
    const dataMatch = /<script id="genui-data" type="application\/json">([\s\S]*?)<\/script>/.exec(html)
    expect(dataMatch).not.toBeNull()
    expect(dataMatch![1]).not.toContain('</script>')
    expect(dataMatch![1]).not.toContain('<!--')
    expect(dataMatch![1]).toContain('\\u003c/script\\u003e')
    expect(dataMatch![1]).toContain('\\u2028mid\\u2029')

    const parsedBack = JSON.parse(dataMatch![1]!) as { title: string; questions: Array<{ prompt: string }> }
    expect(parsedBack.title).toBe(`Title ${xssPayload}`)
    expect(parsedBack.questions[0]!.prompt).toBe(`Prompt ${xssPayload}`)
  })

  it('supports titleOverride with full HTML escaping', () => {
    const html = compileWidgetToHtml(loadExample('probability-deck.genui.json'), {
      titleOverride: 'Midterm <Deck> & "Notes"',
    })
    expect(html).toContain('<title>Midterm &lt;Deck&gt; &amp; &quot;Notes&quot; — 活页离线讲义</title>')
    expect(html).toContain('<h1>Midterm &lt;Deck&gt; &amp; &quot;Notes&quot;</h1>')
  })

  it('escapes helper outputs deterministically', () => {
    expect(escapeHtml(`<a href="x">&'test'</a>`)).toBe('&lt;a href=&quot;x&quot;&gt;&amp;&#39;test&#39;&lt;/a&gt;')
    expect(escapeJsonForScriptTag({ a: '</script>&\u2028\u2029' })).toBe('{"a":"\\u003c/script\\u003e\\u0026\\u2028\\u2029"}')
  })

  it('runs exported plotter handout live in jsdom and updates SVG on slider input', () => {
    const html = compileWidgetToHtml(loadExample('harmonic-oscillator.genui.json'))
    document.documentElement.innerHTML = html
    const script = document.querySelector('script:not([type="application/json"])')
    new Function(script!.textContent ?? '')()

    const beforePath = document.querySelector('svg path')?.getAttribute('d')
    expect(beforePath).toBeTruthy()
    const slider = document.querySelector('input[type="range"]') as HTMLInputElement
    slider.value = '0.8'
    slider.dispatchEvent(new Event('input', { bubbles: true }))
    const afterPath = document.querySelector('svg path')?.getAttribute('d')
    expect(afterPath).not.toBe(beforePath)
  })

  it('runs exported quiz, walkthrough, and flashcards handouts live in jsdom', () => {
    // Quiz
    document.documentElement.innerHTML = compileWidgetToHtml(loadExample('linear-algebra-quiz.genui.json'))
    new Function(document.querySelector('script:not([type="application/json"])')!.textContent ?? '')()
    const submitBtn = Array.from(document.querySelectorAll('button')).find(b => b.textContent === '提交判分')
    submitBtn!.click()
    expect(document.body.textContent).toContain('得分 0/7')

    // Walkthrough
    document.documentElement.innerHTML = compileWidgetToHtml(loadExample('cauchy-schwarz.genui.json'))
    new Function(document.querySelector('script:not([type="application/json"])')!.textContent ?? '')()
    const revealAll = Array.from(document.querySelectorAll('button')).find(b => b.textContent === '全部展开')
    revealAll!.click()
    expect(document.body.textContent).toContain('结论：')

    // Flashcards
    document.documentElement.innerHTML = compileWidgetToHtml(loadExample('probability-deck.genui.json'))
    new Function(document.querySelector('script:not([type="application/json"])')!.textContent ?? '')()
    const flipBtn = Array.from(document.querySelectorAll('button')).find(b => b.textContent === '翻转卡片')
    flipBtn!.click()
    expect(document.body.textContent).toContain('自评熟练度')
  })

  it('preserves warm crimson dark/light theme, plotter yLabel, annotations, live crosshair readout, and quiz passingScore', () => {
    const plotHtml = compileWidgetToHtml(loadExample('harmonic-oscillator.genui.json'))
    expect(plotHtml).toContain('#9b1c31')
    expect(plotHtml).toContain('@media (prefers-color-scheme: dark)')
    expect(plotHtml).not.toContain('#0969da')

    document.documentElement.innerHTML = plotHtml
    new Function(document.querySelector('script:not([type="application/json"])')!.textContent ?? '')()
    const svg = document.querySelector('svg')!
    expect(svg.textContent).toContain('位移 x(t) (m)')
    expect(svg.textContent).toContain('衰减参考点 t=5s')
    expect(document.body.textContent).toContain('s⁻¹')

    // Trigger crosshair readout in jsdom
    const origRaf = window.requestAnimationFrame
    window.requestAnimationFrame = ((cb: FrameRequestCallback) => { cb(0); return 1 }) as typeof window.requestAnimationFrame
    svg.getBoundingClientRect = () => ({ left: 0, top: 0, right: 720, bottom: 340, width: 720, height: 340, x: 0, y: 0, toJSON: () => ({}) })
    svg.dispatchEvent(new MouseEvent('mousemove', { clientX: 360, clientY: 170, bubbles: true }))
    const readout = document.querySelector('[data-role="handout-readout"]')
    expect(readout?.textContent).toContain('x =')
    expect(readout?.textContent).toContain('阻尼位移 x(t)')
    window.requestAnimationFrame = origRaf

    // Quiz passingScore threshold badge
    document.documentElement.innerHTML = compileWidgetToHtml(loadExample('linear-algebra-quiz.genui.json'))
    new Function(document.querySelector('script:not([type="application/json"])')!.textContent ?? '')()
    const submitBtn = Array.from(document.querySelectorAll('button')).find(b => b.textContent === '提交判分')
    submitBtn!.click()
    expect(document.body.textContent).toContain('未达标')
    expect(document.body.textContent).toContain('及格线 65%')
  })
})
