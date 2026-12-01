/**
 * Deterministic mathematical curve sampler and safe static SVG renderer for
 * `plotter` widgets.
 *
 * Uses `parseMathExpression` + `evaluateCompiledExpression` (zero `eval`),
 * splits curves cleanly across discontinuities / non-finite points (such as
 * `tan(x)` or `1/x`), computes readable tick marks, and strictly escapes every
 * text label in SVG output.
 *
 * @module @louisultra/dsh-genui/core
 */
import { evaluateCompiledExpression, parseMathExpression } from './expr.ts'
import type { PlotterWidget } from './schema.ts'

export interface PlotPoint {
  readonly x: number
  readonly y: number
}

export interface SampledCurve {
  readonly id: string
  readonly label: string
  readonly expression: string
  readonly color: string
  readonly dashed: boolean
  readonly segments: readonly (readonly PlotPoint[])[]
  readonly minY: number | undefined
  readonly maxY: number | undefined
  readonly validSamples: number
}

export interface SampledPlot {
  readonly xDomain: readonly [number, number]
  readonly yDomain: readonly [number, number]
  readonly sliderValues: Readonly<Record<string, number>>
  readonly curves: readonly SampledCurve[]
}

export function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/** Resolve effective slider values (defaults merged with optional overrides, clamped to slider bounds). */
export function resolveSliderValues(
  widget: PlotterWidget,
  overrides?: Readonly<Record<string, number>>,
): Record<string, number> {
  const result: Record<string, number> = {}
  for (const slider of widget.sliders) {
    const candidate = overrides?.[slider.name] ?? widget.progress?.sliderValues[slider.name] ?? slider.value
    const finite = typeof candidate === 'number' && Number.isFinite(candidate) ? candidate : slider.value
    result[slider.name] = Math.min(slider.max, Math.max(slider.min, finite))
  }
  return result
}

/** Compute clean rounded axis tick values within `[min, max]`. */
export function computeAxisTicks(min: number, max: number, approxCount = 5): number[] {
  const span = max - min
  if (!Number.isFinite(span) || span <= 0) return [min]
  const rawStep = span / Math.max(2, approxCount)
  const magnitude = Math.pow(10, Math.floor(Math.log10(rawStep)))
  const residual = rawStep / magnitude
  const niceFactor = residual <= 1.5 ? 1 : residual <= 3 ? 2 : residual <= 7 ? 5 : 10
  const step = niceFactor * magnitude
  const start = Math.ceil(min / step - 1e-9) * step
  const ticks: number[] = []
  for (let v = start; v <= max + step * 1e-6 && ticks.length < 16; v += step) {
    const cleaned = Math.abs(v) < step * 1e-9 ? 0 : Number(v.toPrecision(10))
    ticks.push(cleaned)
  }
  return ticks.length > 0 ? ticks : [min, max]
}

export function formatTickNumber(value: number): string {
  if (Math.abs(value) < 1e-10) return '0'
  const abs = Math.abs(value)
  if (abs >= 1e4 || abs < 1e-3) return value.toExponential(1)
  return Number(value.toFixed(3)).toString()
}

/** Sample every curve of a `plotter` widget into finite, discontinuity-split polyline segments. */
export function samplePlotter(
  widget: PlotterWidget,
  sliderOverrides?: Readonly<Record<string, number>>,
): SampledPlot {
  const sliderValues = resolveSliderValues(widget, sliderOverrides)
  const [xMin, xMax] = widget.xDomain
  const count = widget.samples
  const dx = (xMax - xMin) / (count - 1)

  const env = new Map<string, number>()
  for (const [k, v] of Object.entries(sliderValues)) {
    env.set(k, v)
  }

  let globalMinY = Number.POSITIVE_INFINITY
  let globalMaxY = Number.NEGATIVE_INFINITY

  const rawCurves = widget.curves.map((curve) => {
    const compiled = parseMathExpression(curve.expression)
    const ys: number[] = []
    const xs: number[] = []
    let minY = Number.POSITIVE_INFINITY
    let maxY = Number.NEGATIVE_INFINITY
    let validSamples = 0

    for (let i = 0; i < count; i += 1) {
      const x = i === count - 1 ? xMax : xMin + i * dx
      env.set('x', x)
      const y = evaluateCompiledExpression(compiled, env)
      xs.push(x)
      ys.push(y)
      if (Number.isFinite(y) && Math.abs(y) < 1e9) {
        validSamples += 1
        if (y < minY) minY = y
        if (y > maxY) maxY = y
      }
    }

    if (widget.yDomain === undefined && validSamples > 0) {
      // Clamp extreme outliers for auto-scaling when functions have asymptotes.
      const finiteSorted = ys.filter(y => Number.isFinite(y) && Math.abs(y) < 1e9).sort((a, b) => a - b)
      const lowIdx = Math.floor(finiteSorted.length * 0.02)
      const highIdx = Math.min(finiteSorted.length - 1, Math.ceil(finiteSorted.length * 0.98) - 1)
      const lo = finiteSorted[lowIdx] ?? minY
      const hi = finiteSorted[highIdx] ?? maxY
      if (lo < globalMinY) globalMinY = lo
      if (hi > globalMaxY) globalMaxY = hi
    }

    return { curve, xs, ys, minY: validSamples > 0 ? minY : undefined, maxY: validSamples > 0 ? maxY : undefined, validSamples }
  })

  let yDomain: readonly [number, number]
  if (widget.yDomain !== undefined) {
    yDomain = widget.yDomain
  } else if (!Number.isFinite(globalMinY) || !Number.isFinite(globalMaxY)) {
    yDomain = [-1, 1]
  } else if (Math.abs(globalMaxY - globalMinY) < 1e-9) {
    const pad = Math.max(1, Math.abs(globalMinY) * 0.25)
    yDomain = [globalMinY - pad, globalMaxY + pad]
  } else {
    const pad = (globalMaxY - globalMinY) * 0.1
    yDomain = [globalMinY - pad, globalMaxY + pad]
  }

  const ySpan = yDomain[1] - yDomain[0]
  const jumpThreshold = Math.max(ySpan * 1.5, 1e-6)
  const clipLo = yDomain[0] - ySpan * 2
  const clipHi = yDomain[1] + ySpan * 2

  const curves: SampledCurve[] = rawCurves.map(({ curve, xs, ys, minY, maxY, validSamples }) => {
    const segments: PlotPoint[][] = []
    let current: PlotPoint[] = []
    let prevY: number | undefined

    for (let i = 0; i < xs.length; i += 1) {
      const x = xs[i]!
      const y = ys[i]!
      const inRange = Number.isFinite(y) && y >= clipLo && y <= clipHi
      if (!inRange) {
        if (current.length > 0) {
          segments.push(current)
          current = []
        }
        prevY = undefined
        continue
      }
      if (prevY !== undefined && Math.abs(y - prevY) > jumpThreshold) {
        if (current.length > 0) {
          segments.push(current)
          current = []
        }
      }
      current.push({ x, y })
      prevY = y
    }
    if (current.length > 0) segments.push(current)

    return {
      id: curve.id,
      label: curve.label,
      expression: curve.expression,
      color: curve.color,
      dashed: curve.dashed,
      segments,
      minY,
      maxY,
      validSamples,
    }
  })

  return { xDomain: widget.xDomain, yDomain, sliderValues, curves }
}

/** Render a standalone, strictly-escaped SVG figure for a `plotter` widget. */
export function renderPlotterSvg(
  widget: PlotterWidget,
  options: {
    readonly sliderValues?: Readonly<Record<string, number>>
    readonly width?: number
    readonly height?: number
  } = {},
): string {
  const width = options.width ?? 640
  const height = options.height ?? 340
  const padLeft = 56
  const padRight = 22
  const padTop = 24
  const padBottom = 42
  const plotW = width - padLeft - padRight
  const plotH = height - padTop - padBottom

  const sampled = samplePlotter(widget, options.sliderValues)
  const [xMin, xMax] = sampled.xDomain
  const [yMin, yMax] = sampled.yDomain

  const mapX = (x: number): number => padLeft + ((x - xMin) / (xMax - xMin)) * plotW
  const mapY = (y: number): number => padTop + (1 - (y - yMin) / (yMax - yMin)) * plotH

  const xTicks = computeAxisTicks(xMin, xMax, 6)
  const yTicks = computeAxisTicks(yMin, yMax, 5)
  const clipId = `genui-plot-clip-${widget.id.replace(/[^a-z0-9_-]/gi, '')}`

  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeXml(widget.title)}">`,
    `<defs><clipPath id="${clipId}"><rect x="${padLeft}" y="${padTop}" width="${plotW}" height="${plotH}"/></clipPath></defs>`,
    `<rect x="0" y="0" width="${width}" height="${height}" fill="#ffffff" rx="8"/>`,
    `<rect x="${padLeft}" y="${padTop}" width="${plotW}" height="${plotH}" fill="#fafbfc" stroke="#d0d7de" stroke-width="1"/>`,
  ]

  if (widget.showGrid) {
    for (const xt of xTicks) {
      const px = mapX(xt).toFixed(2)
      parts.push(`<line x1="${px}" y1="${padTop}" x2="${px}" y2="${padTop + plotH}" stroke="#e6ebf1" stroke-width="1"/>`)
    }
    for (const yt of yTicks) {
      const py = mapY(yt).toFixed(2)
      parts.push(`<line x1="${padLeft}" y1="${py}" x2="${padLeft + plotW}" y2="${py}" stroke="#e6ebf1" stroke-width="1"/>`)
    }
  }

  // Zero reference axes if inside viewport
  if (xMin < 0 && xMax > 0) {
    const zx = mapX(0).toFixed(2)
    parts.push(`<line x1="${zx}" y1="${padTop}" x2="${zx}" y2="${padTop + plotH}" stroke="#8c959f" stroke-width="1.2"/>`)
  }
  if (yMin < 0 && yMax > 0) {
    const zy = mapY(0).toFixed(2)
    parts.push(`<line x1="${padLeft}" y1="${zy}" x2="${padLeft + plotW}" y2="${zy}" stroke="#8c959f" stroke-width="1.2"/>`)
  }

  // Vertical annotations
  if (widget.annotations !== undefined) {
    for (const ann of widget.annotations) {
      if (ann.x < xMin || ann.x > xMax) continue
      const ax = mapX(ann.x).toFixed(2)
      parts.push(`<line x1="${ax}" y1="${padTop}" x2="${ax}" y2="${padTop + plotH}" stroke="#6e7781" stroke-dasharray="4 3" stroke-width="1"/>`)
      parts.push(`<text x="${(Number(ax) + 4).toFixed(2)}" y="${padTop + 13}" font-size="11" fill="#57606a" font-family="system-ui, sans-serif">${escapeXml(ann.label)}</text>`)
    }
  }

  // Curves inside clipPath
  parts.push(`<g clip-path="url(#${clipId})">`)
  for (const curve of sampled.curves) {
    const dashAttr = curve.dashed ? ' stroke-dasharray="6 4"' : ''
    for (const seg of curve.segments) {
      if (seg.length < 2) continue
      const d = seg
        .map((pt, idx) => `${idx === 0 ? 'M' : 'L'}${mapX(pt.x).toFixed(2)},${mapY(pt.y).toFixed(2)}`)
        .join(' ')
      parts.push(`<path d="${d}" fill="none" stroke="${escapeXml(curve.color)}" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"${dashAttr}/>`)
    }
  }
  parts.push('</g>')

  // Tick labels
  for (const xt of xTicks) {
    const px = mapX(xt).toFixed(2)
    parts.push(`<text x="${px}" y="${padTop + plotH + 16}" text-anchor="middle" font-size="11" fill="#57606a" font-family="system-ui, sans-serif">${escapeXml(formatTickNumber(xt))}</text>`)
  }
  for (const yt of yTicks) {
    const py = mapY(yt).toFixed(2)
    parts.push(`<text x="${padLeft - 8}" y="${(Number(py) + 4).toFixed(2)}" text-anchor="end" font-size="11" fill="#57606a" font-family="system-ui, sans-serif">${escapeXml(formatTickNumber(yt))}</text>`)
  }

  // Axis labels
  parts.push(`<text x="${(padLeft + plotW / 2).toFixed(2)}" y="${height - 8}" text-anchor="middle" font-size="12" font-weight="600" fill="#24292f" font-family="system-ui, sans-serif">${escapeXml(widget.xLabel)}</text>`)
  parts.push(`<text x="16" y="${(padTop + plotH / 2).toFixed(2)}" text-anchor="middle" font-size="12" font-weight="600" fill="#24292f" font-family="system-ui, sans-serif" transform="rotate(-90 16 ${(padTop + plotH / 2).toFixed(2)})">${escapeXml(widget.yLabel)}</text>`)

  parts.push('</svg>')
  return parts.join('\n')
}
