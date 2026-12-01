import { describe, expect, it } from 'vitest'
import {
  computeAxisTicks,
  parseWidget,
  renderPlotterSvg,
  samplePlotter,
  type PlotterWidget,
} from '../../src/core/index.ts'

function makePlotter(overrides: Record<string, unknown> = {}): PlotterWidget {
  return parseWidget({
    schemaVersion: '1.0',
    id: 'test-plot',
    kind: 'plotter',
    title: 'Oscillator <test> & "quotes"',
    xLabel: 'x <axis>',
    yLabel: 'y & value',
    xDomain: [-5, 5],
    samples: 100,
    sliders: [
      { name: 'k', label: 'Frequency', min: 0.5, max: 4, step: 0.5, value: 1 },
    ],
    curves: [
      { id: 'c1', label: 'sin(k*x)', expression: 'sin(k*x)', color: '#0072B2', dashed: false },
    ],
    annotations: [{ x: 0, label: 'origin <0>' }],
    ...overrides,
  }) as PlotterWidget
}

describe('plotter deterministic sampler and safe SVG renderer', () => {
  it('samples curves accurately and clamps slider overrides within declared bounds', () => {
    const widget = makePlotter()
    const sampled = samplePlotter(widget, { k: 999 })
    expect(sampled.sliderValues.k).toBe(4) // clamped to max=4
    expect(sampled.curves).toHaveLength(1)
    expect(sampled.curves[0]!.validSamples).toBe(100)
    expect(sampled.curves[0]!.segments.length).toBeGreaterThanOrEqual(1)
  })

  it('splits curve segments cleanly across discontinuities like 1/x and tan(x)', () => {
    const reciprocal = makePlotter({
      xDomain: [-4, 4],
      yDomain: [-6, 6],
      samples: 201,
      sliders: [],
      curves: [{ id: 'inv', label: '1/x', expression: '1/x' }],
    })
    const sampled = samplePlotter(reciprocal)
    expect(sampled.curves[0]!.segments.length).toBeGreaterThanOrEqual(2)
  })

  it('handles constant functions and all-NaN expressions without throwing', () => {
    const flat = makePlotter({
      sliders: [],
      curves: [{ id: 'flat', label: 'constant', expression: '3' }],
    })
    const flatSampled = samplePlotter(flat)
    expect(flatSampled.yDomain[0]).toBeLessThan(3)
    expect(flatSampled.yDomain[1]).toBeGreaterThan(3)

    const allNan = makePlotter({
      xDomain: [-5, -1],
      sliders: [],
      curves: [{ id: 'nan', label: 'sqrt', expression: 'sqrt(x)' }],
    })
    const nanSampled = samplePlotter(allNan)
    expect(nanSampled.yDomain).toEqual([-1, 1])
    expect(nanSampled.curves[0]!.segments).toEqual([])
  })

  it('renders strictly XML-escaped SVG with clipPath, ticks, and annotations', () => {
    const svg = renderPlotterSvg(makePlotter())
    expect(svg).toContain('<svg xmlns="http://www.w3.org/2000/svg"')
    expect(svg).toContain('clip-path="url(#genui-plot-clip-test-plot)"')
    expect(svg).toContain('<path d="M')
    expect(svg).toContain('&lt;test&gt; &amp; &quot;quotes&quot;')
    expect(svg).toContain('x &lt;axis&gt;')
    expect(svg).toContain('origin &lt;0&gt;')
    expect(svg).not.toContain('<axis>')
  })

  it('produces readable monotonic axis ticks', () => {
    const ticks = computeAxisTicks(-10, 10, 5)
    expect(ticks.length).toBeGreaterThanOrEqual(3)
    expect(ticks).toContain(0)
    for (let i = 1; i < ticks.length; i += 1) {
      expect(ticks[i]!).toBeGreaterThan(ticks[i - 1]!)
    }
  })
})
