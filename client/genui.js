window.__ModuleLoader__.load({
  id: '@louisultra/dsh-genui',
  factory: (platformRequire) => {
    const module = { exports: {} }
    const exports = module.exports
    const react = platformRequire('react')
    const h = react.createElement
    const useState = react.useState
    const useEffect = react.useEffect
    const useMemo = react.useMemo
    const useCallback = react.useCallback
    const useContext = react.useContext
    const useRef = react.useRef

    const PANEL_ID = 'genui'

    // =========================================================================
    // Pure-JS recursive-descent safe mathematical expression parser & evaluator
    // Mirrors src/core/expr.ts without dynamic code execution.
    // =========================================================================
    const MATH_CONSTS = new Map([
      ['pi', Math.PI],
      ['e', Math.E],
      ['tau', Math.PI * 2],
    ])

    const MATH_FUNCS = new Map([
      ['sin', [1, Math.sin]],
      ['cos', [1, Math.cos]],
      ['tan', [1, Math.tan]],
      ['asin', [1, Math.asin]],
      ['acos', [1, Math.acos]],
      ['atan', [1, Math.atan]],
      ['sinh', [1, Math.sinh]],
      ['cosh', [1, Math.cosh]],
      ['tanh', [1, Math.tanh]],
      ['exp', [1, Math.exp]],
      ['log', [1, Math.log]],
      ['ln', [1, Math.log]],
      ['log10', [1, Math.log10]],
      ['sqrt', [1, Math.sqrt]],
      ['abs', [1, Math.abs]],
      ['floor', [1, Math.floor]],
      ['ceil', [1, Math.ceil]],
      ['round', [1, Math.round]],
      ['sign', [1, Math.sign]],
      ['min', [2, Math.min]],
      ['max', [2, Math.max]],
      ['pow', [2, Math.pow]],
      ['atan2', [2, Math.atan2]],
    ])

    function compileMathExpr(source) {
      if (typeof source !== 'string' || source.length === 0 || source.length > 256) return null
      const tokens = []
      let i = 0
      while (i < source.length) {
        const ch = source[i]
        if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') {
          i += 1
          continue
        }
        if (tokens.length >= 128) return null
        if ((ch >= '0' && ch <= '9') || ch === '.') {
          const start = i
          let digits = false
          while (i < source.length && source[i] >= '0' && source[i] <= '9') {
            digits = true
            i += 1
          }
          if (i < source.length && source[i] === '.') {
            i += 1
            while (i < source.length && source[i] >= '0' && source[i] <= '9') {
              digits = true
              i += 1
            }
          }
          if (!digits) return null
          if (i < source.length && (source[i] === 'e' || source[i] === 'E')) {
            i += 1
            if (i < source.length && (source[i] === '+' || source[i] === '-')) i += 1
            let expDigits = false
            while (i < source.length && source[i] >= '0' && source[i] <= '9') {
              expDigits = true
              i += 1
            }
            if (!expDigits) return null
          }
          const value = Number(source.slice(start, i))
          if (!Number.isFinite(value)) return null
          tokens.push({ t: 'num', v: value })
          continue
        }
        if ((ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z')) {
          const start = i
          while (i < source.length && /[A-Za-z0-9_]/.test(source[i])) i += 1
          const name = source.slice(start, i)
          if (name.length > 24) return null
          tokens.push({ t: 'id', v: name })
          continue
        }
        if ('+-*/^(),'.indexOf(ch) >= 0) {
          tokens.push({ t: ch })
          i += 1
          continue
        }
        return null
      }
      tokens.push({ t: 'eof' })

      let pos = 0
      let nodes = 0
      const peek = () => tokens[pos] || { t: 'eof' }
      const consume = () => {
        const tok = peek()
        if (tok.t !== 'eof') pos += 1
        return tok
      }
      const guard = (depth) => depth <= 24 && ++nodes <= 128

      function parseAdd(depth) {
        if (!guard(depth)) return null
        let left = parseMul(depth + 1)
        if (!left) return null
        while (peek().t === '+' || peek().t === '-') {
          const op = consume().t
          const right = parseMul(depth + 1)
          if (!right) return null
          left = { k: 'bin', op, left, right }
        }
        return left
      }

      function parseMul(depth) {
        if (!guard(depth)) return null
        let left = parseUnary(depth + 1)
        if (!left) return null
        while (peek().t === '*' || peek().t === '/') {
          const op = consume().t
          const right = parseUnary(depth + 1)
          if (!right) return null
          left = { k: 'bin', op, left, right }
        }
        return left
      }

      function parseUnary(depth) {
        if (!guard(depth)) return null
        if (peek().t === '+' || peek().t === '-') {
          const op = consume().t
          const operand = parseUnary(depth + 1)
          if (!operand) return null
          return { k: 'un', op, operand }
        }
        return parsePow(depth + 1)
      }

      function parsePow(depth) {
        if (!guard(depth)) return null
        const left = parsePrimary(depth + 1)
        if (!left) return null
        if (peek().t === '^') {
          consume()
          const right = parseUnary(depth + 1)
          if (!right) return null
          return { k: 'bin', op: '^', left, right }
        }
        return left
      }

      function parsePrimary(depth) {
        if (!guard(depth)) return null
        const tok = peek()
        if (tok.t === 'num') {
          consume()
          return { k: 'num', v: tok.v }
        }
        if (tok.t === 'id') {
          consume()
          if (peek().t === '(') {
            const spec = MATH_FUNCS.get(tok.v)
            if (!spec) return null
            consume()
            const args = []
            if (peek().t !== ')') {
              const first = parseAdd(depth + 1)
              if (!first) return null
              args.push(first)
              while (peek().t === ',') {
                consume()
                const nextArg = parseAdd(depth + 1)
                if (!nextArg) return null
                args.push(nextArg)
              }
            }
            if (consume().t !== ')' || args.length !== spec[0]) return null
            return { k: 'call', fn: spec[1], args }
          }
          if (MATH_CONSTS.has(tok.v)) return { k: 'num', v: MATH_CONSTS.get(tok.v) }
          if (MATH_FUNCS.has(tok.v)) return null
          return { k: 'var', name: tok.v }
        }
        if (tok.t === '(') {
          consume()
          const inner = parseAdd(depth + 1)
          if (!inner || consume().t !== ')') return null
          return inner
        }
        return null
      }

      const ast = parseAdd(0)
      if (!ast || peek().t !== 'eof') return null
      return ast
    }

    function runMathAst(node, env) {
      if (!node) return Number.NaN
      if (node.k === 'num') return node.v
      if (node.k === 'var') return env.has(node.name) ? env.get(node.name) : Number.NaN
      if (node.k === 'un') {
        const val = runMathAst(node.operand, env)
        return node.op === '-' ? -val : val
      }
      if (node.k === 'bin') {
        const l = runMathAst(node.left, env)
        const r = runMathAst(node.right, env)
        if (!Number.isFinite(l) || !Number.isFinite(r)) return Number.NaN
        let out = Number.NaN
        if (node.op === '+') out = l + r
        else if (node.op === '-') out = l - r
        else if (node.op === '*') out = l * r
        else if (node.op === '/') out = r === 0 ? Number.NaN : l / r
        else if (node.op === '^') out = Math.pow(l, r)
        return Number.isFinite(out) ? out : Number.NaN
      }
      if (node.k === 'call') {
        const evaluated = []
        for (let i = 0; i < node.args.length; i += 1) {
          const val = runMathAst(node.args[i], env)
          if (!Number.isFinite(val)) return Number.NaN
          evaluated.push(val)
        }
        const res = node.fn.apply(null, evaluated)
        return Number.isFinite(res) ? res : Number.NaN
      }
      return Number.NaN
    }

    function computeTicks(min, max, count) {
      const span = max - min
      if (!Number.isFinite(span) || span <= 0) return [min]
      const rawStep = span / Math.max(2, count)
      const mag = Math.pow(10, Math.floor(Math.log10(rawStep)))
      const res = rawStep / mag
      const factor = res <= 1.5 ? 1 : res <= 3 ? 2 : res <= 7 ? 5 : 10
      const step = factor * mag
      const start = Math.ceil(min / step - 1e-9) * step
      const ticks = []
      for (let v = start; v <= max + step * 1e-6 && ticks.length < 14; v += step) {
        ticks.push(Math.abs(v) < step * 1e-9 ? 0 : Number(v.toPrecision(8)))
      }
      return ticks.length > 0 ? ticks : [min, max]
    }

    function fmtTick(v) {
      if (!Number.isFinite(v)) return 'NaN'
      if (Math.abs(v) < 1e-9) return '0'
      const abs = Math.abs(v)
      if (abs >= 1e4 || abs < 1e-3) return v.toExponential(1)
      return Number(v.toFixed(2)).toString()
    }

    function fmtCoord(v) {
      if (!Number.isFinite(v)) return '未定义'
      if (Math.abs(v) < 1e-9) return '0'
      const abs = Math.abs(v)
      if (abs >= 1e4 || abs < 1e-3) return v.toExponential(2)
      return Number(v.toFixed(3)).toString()
    }

    function snapStep(value, min, max, step) {
      const clamped = Math.min(max, Math.max(min, value))
      const decimals = String(step).indexOf('.') >= 0 ? String(step).split('.')[1].length : 0
      return Number(clamped.toFixed(Math.min(6, decimals + 2)))
    }

    const SUPERSCRIPT_MAP = {
      '-': '⁻',
      '+': '⁺',
      '0': '⁰',
      '1': '¹',
      '2': '²',
      '3': '³',
      '4': '⁴',
      '5': '⁵',
      '6': '⁶',
      '7': '⁷',
      '8': '⁸',
      '9': '⁹',
    }

    function formatUnit(unit) {
      if (typeof unit !== 'string' || !unit) return ''
      return unit.replace(/\^([+-]?\d+)/g, (_m, exp) =>
        String(exp).split('').map(ch => SUPERSCRIPT_MAP[ch] || ch).join(''),
      )
    }

    function formatBytes(bytes) {
      const n = Number(bytes)
      if (!Number.isFinite(n) || n < 0) return '0 B'
      if (n < 1024) return `${Math.round(n)} B`
      return `${(n / 1024).toFixed(1)} KB`
    }

    function workspaceBasename(wsPath) {
      if (typeof wsPath !== 'string') return ''
      const trimmed = wsPath.replace(/[\\/]+$/, '')
      const parts = trimmed.split(/[\\/]/)
      return parts[parts.length - 1] || wsPath
    }

    // =========================================================================
    // Scoped Stylesheet Injection (Editorial Academic Workbench / 书院学术工作台)
    // Pure textContent injection — zero unsafe markup sinks.
    // =========================================================================
    const GENUI_CSS = `
.genui-root {
  font-family: var(--dsw-font-family, -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Noto Sans SC", sans-serif);
  background: var(--dsw-alias-bg-base, var(--genui-bg-fallback));
  color: var(--dsw-alias-label-primary, var(--genui-ink-fallback));
}
.genui-tabular {
  font-variant-numeric: tabular-nums;
}
.genui-code {
  font-family: var(--dsw-font-markdown-code-font-family, var(--ds-font-family-code, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace));
}
.genui-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 6px 12px;
  border-radius: var(--dsw-radius-sm, 8px);
  font-size: 12.5px;
  font-weight: 500;
  line-height: 1.25;
  cursor: pointer;
  border: 1px solid var(--dsw-alias-border-l1, var(--genui-border-fallback));
  background: var(--dsw-alias-bg-layer-1, var(--genui-surface-fallback));
  color: var(--dsw-alias-label-primary, var(--genui-ink-fallback));
  transition: background-color 140ms ease, border-color 140ms ease, box-shadow 140ms ease, transform 90ms ease;
}
.genui-btn:hover:not(:disabled) {
  border-color: var(--dsw-alias-border-l2, var(--genui-border-hover-fallback));
  background: var(--dsw-alias-bg-layer-2, var(--genui-subtle-fallback));
}
.genui-btn:active:not(:disabled) {
  transform: translateY(0.5px);
}
.genui-btn:disabled {
  cursor: not-allowed;
  opacity: 0.5;
}
.genui-btn-primary {
  background: var(--dsw-alias-button-primary-fill, var(--dsw-alias-brand-primary, #9b1c31));
  border-color: var(--dsw-alias-button-primary-fill, var(--dsw-alias-brand-primary, #9b1c31));
  color: var(--dsw-alias-label-primary-inverted, #ffffff);
}
.genui-btn-primary:hover:not(:disabled) {
  background: var(--dsw-alias-button-primary-hover, #831628);
  border-color: var(--dsw-alias-button-primary-hover, #831628);
}
.genui-step-btn {
  width: 24px;
  height: 24px;
  padding: 0;
  border-radius: 6px;
  font-size: 14px;
  font-weight: 600;
  line-height: 1;
  flex-shrink: 0;
}
.genui-widget-card {
  width: 100%;
  text-align: left;
  padding: 10px 11px;
  border-radius: var(--dsw-radius-md, 10px);
  border: 1px solid var(--dsw-alias-border-l1, var(--genui-border-fallback));
  background: var(--dsw-alias-bg-layer-1, var(--genui-surface-fallback));
  cursor: pointer;
  transition: border-color 140ms ease, background-color 140ms ease, box-shadow 140ms ease;
}
.genui-widget-card:hover {
  border-color: var(--dsw-alias-border-l2, var(--genui-border-hover-fallback));
  background: var(--dsw-alias-bg-layer-2, var(--genui-subtle-fallback));
}
.genui-widget-card[data-selected="true"] {
  border-color: color-mix(in srgb, var(--dsw-alias-button-primary-fill, var(--dsw-alias-brand-primary, #9b1c31)) 46%, var(--dsw-alias-border-l1, var(--genui-border-fallback)));
  background: color-mix(in srgb, var(--dsw-alias-button-primary-fill, var(--dsw-alias-brand-primary, #9b1c31)) 7%, var(--dsw-alias-bg-layer-1, var(--genui-surface-fallback)));
  box-shadow: 0 0 0 1px color-mix(in srgb, var(--dsw-alias-button-primary-fill, var(--dsw-alias-brand-primary, #9b1c31)) 32%, transparent);
}
.genui-range {
  -webkit-appearance: none;
  appearance: none;
  width: 100%;
  height: 6px;
  border-radius: 999px;
  outline: none;
  cursor: pointer;
  margin: 4px 0;
}
.genui-range::-webkit-slider-thumb {
  -webkit-appearance: none;
  appearance: none;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: var(--dsw-alias-bg-layer-1, #ffffff);
  border: 2.5px solid var(--dsw-alias-button-primary-fill, var(--dsw-alias-brand-primary, #9b1c31));
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.24);
  cursor: grab;
  transition: transform 120ms ease, box-shadow 120ms ease;
}
.genui-range::-webkit-slider-thumb:hover {
  transform: scale(1.1);
  box-shadow: 0 0 0 5px color-mix(in srgb, var(--dsw-alias-brand-primary, #9b1c31) 18%, transparent), 0 1px 4px rgba(0, 0, 0, 0.28);
}
.genui-range:focus-visible::-webkit-slider-thumb {
  transform: scale(1.12);
  box-shadow: 0 0 0 6px color-mix(in srgb, var(--dsw-alias-brand-primary, #9b1c31) 24%, transparent), 0 1px 4px rgba(0, 0, 0, 0.28);
}
.genui-range::-moz-range-thumb {
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: var(--dsw-alias-bg-layer-1, #ffffff);
  border: 2.5px solid var(--dsw-alias-button-primary-fill, var(--dsw-alias-brand-primary, #9b1c31));
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.24);
  cursor: grab;
  transition: transform 120ms ease, box-shadow 120ms ease;
}
.genui-range::-moz-range-track {
  height: 6px;
  border-radius: 999px;
  background: transparent;
}
.genui-reset-dot {
  width: 18px;
  height: 18px;
  padding: 0;
  border-radius: 999px;
  border: none;
  background: transparent;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  color: var(--dsw-alias-brand-primary, #9b1c31);
  transition: transform 120ms ease, background-color 120ms ease;
}
.genui-reset-dot:hover {
  background: color-mix(in srgb, var(--dsw-alias-button-primary-fill, var(--dsw-alias-brand-primary, #9b1c31)) 14%, transparent);
  transform: scale(1.12);
}
.genui-choice-card {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 9px 11px;
  border-radius: var(--dsw-radius-md, 10px);
  border: 1px solid var(--dsw-alias-border-l1, var(--genui-border-fallback));
  background: var(--dsw-alias-bg-layer-1, var(--genui-surface-fallback));
  cursor: pointer;
  transition: border-color 140ms ease, background-color 140ms ease, box-shadow 140ms ease;
}
.genui-choice-card:hover {
  border-color: var(--dsw-alias-border-l2, var(--genui-border-hover-fallback));
  background: var(--dsw-alias-bg-layer-2, var(--genui-subtle-fallback));
}
.genui-choice-card[data-selected="true"] {
  border-color: color-mix(in srgb, var(--dsw-alias-button-primary-fill, var(--dsw-alias-brand-primary, #9b1c31)) 46%, var(--dsw-alias-border-l1, var(--genui-border-fallback)));
  background: color-mix(in srgb, var(--dsw-alias-button-primary-fill, var(--dsw-alias-brand-primary, #9b1c31)) 7%, var(--dsw-alias-bg-layer-1, var(--genui-surface-fallback)));
}
.genui-flip-card {
  transition: border-color 180ms ease, background-color 180ms ease, box-shadow 180ms ease, transform 140ms ease;
}
.genui-flip-card:hover {
  transform: translateY(-1px);
  box-shadow: var(--dsw-elevation-soft, 0 4px 14px rgba(0, 0, 0, 0.08));
}
.genui-kbd {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 18px;
  height: 18px;
  padding: 0 5px;
  border-radius: 4px;
  font-size: 10.5px;
  font-weight: 600;
  line-height: 1;
  border: 1px solid var(--dsw-alias-border-l1, var(--genui-border-fallback));
  background: var(--dsw-alias-bg-layer-2, var(--genui-subtle-fallback));
  color: var(--dsw-alias-label-secondary, var(--genui-muted-fallback));
}
.genui-ws-select {
  height: 30px;
  max-width: 170px;
  padding: 0 10px;
  border-radius: 8px;
  border: 1px solid var(--dsw-alias-border-l1, var(--genui-border-fallback));
  background: var(--dsw-alias-bg-layer-2, var(--genui-subtle-fallback));
  color: var(--dsw-alias-label-primary, var(--genui-ink-fallback));
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  outline: none;
  text-overflow: ellipsis;
  transition: border-color 140ms ease, background-color 140ms ease;
}
.genui-ws-select:hover,
.genui-ws-select:focus-visible {
  border-color: color-mix(in srgb, var(--dsw-alias-button-primary-fill, var(--dsw-alias-brand-primary, #9b1c31)) 52%, var(--dsw-alias-border-l1, var(--genui-border-fallback)));
}
`.trim()

    let styleRefCount = 0
    function useGenUiStyles() {
      useEffect(() => {
        const win = hostWindow()
        const doc = typeof document !== 'undefined' ? document : (win && win.document)
        if (!doc || !doc.head) return undefined
        styleRefCount += 1
        let el = doc.head.querySelector('style[data-genui-styles]')
        if (!el) {
          el = doc.createElement('style')
          el.setAttribute('data-genui-styles', 'true')
          el.textContent = GENUI_CSS
          doc.head.appendChild(el)
        }
        return () => {
          styleRefCount = Math.max(0, styleRefCount - 1)
          if (styleRefCount === 0) {
            const node = doc.head.querySelector('style[data-genui-styles]')
            if (node && node.parentNode) node.parentNode.removeChild(node)
          }
        }
      }, [])
    }

    // =========================================================================
    // Reactive Theme Tokens using EduWork's --dsw-alias-* with warm fallbacks
    // =========================================================================
    const BRAND_PRIMARY = 'var(--dsw-alias-button-primary-fill, var(--dsw-alias-brand-primary, #9b1c31))'
    const BRAND_HOVER = 'var(--dsw-alias-button-primary-hover, #831628)'
    const BRAND_TEXT_INV = 'var(--dsw-alias-label-primary-inverted, #ffffff)'
    const BRAND_LIGHT_BG = 'color-mix(in srgb, var(--dsw-alias-button-primary-fill, var(--dsw-alias-brand-primary, #9b1c31)) 9%, transparent)'
    const BRAND_LIGHT_BORDER = 'color-mix(in srgb, var(--dsw-alias-button-primary-fill, var(--dsw-alias-brand-primary, #9b1c31)) 44%, var(--dsw-alias-border-l1, #e5ddd8))'
    const BRAND_DARK_BG = 'color-mix(in srgb, var(--dsw-alias-button-primary-fill, var(--dsw-alias-brand-primary, #d95b6f)) 18%, transparent)'
    const BRAND_DARK_BORDER = 'color-mix(in srgb, var(--dsw-alias-button-primary-fill, var(--dsw-alias-brand-primary, #d95b6f)) 54%, var(--dsw-alias-border-l1, #3d3337))'
    const BRAND_DARK_TEXT = 'color-mix(in srgb, var(--dsw-alias-button-primary-fill, var(--dsw-alias-brand-primary, #d95b6f)) 45%, #ffffff)'

    const LIGHT_COLORS = {
      isDark: false,
      bgFallback: '#fbf9f7',
      surfaceFallback: '#ffffff',
      subtleFallback: '#f4efec',
      borderFallback: '#e5ddd8',
      borderHoverFallback: '#cfc3bc',
      inkFallback: '#241a18',
      mutedFallback: '#6b5c58',
      activeTintFallback: 'rgba(155, 28, 49, 0.08)',
      bg: 'var(--dsw-alias-bg-base, #fbf9f7)',
      surface: 'var(--dsw-alias-bg-layer-1, #ffffff)',
      hovercard: 'var(--dsw-hovercard-bg, var(--dsw-alias-bg-layer-1, #ffffff))',
      subtle: 'var(--dsw-alias-bg-layer-2, #f4efec)',
      border: 'var(--dsw-alias-border-l1, #e5ddd8)',
      borderHover: 'var(--dsw-alias-border-l2, #cfc3bc)',
      ink: 'var(--dsw-alias-label-primary, #241a18)',
      muted: 'var(--dsw-alias-label-secondary, #6b5c58)',
      tertiary: 'var(--dsw-alias-label-tertiary, #8a7b77)',
      primary: BRAND_PRIMARY,
      primaryText: BRAND_PRIMARY,
      primaryBtn: BRAND_PRIMARY,
      primaryHover: BRAND_HOVER,
      primaryInv: BRAND_TEXT_INV,
      primaryBg: BRAND_LIGHT_BG,
      activeBorder: BRAND_LIGHT_BORDER,
      elevation: 'var(--dsw-elevation-soft, 0 1px 3px rgba(36, 26, 24, 0.06))',
      ok: 'var(--dsw-alias-state-success-primary, #15803d)',
      okBg: 'rgba(21, 128, 61, 0.10)',
      okBorder: 'rgba(21, 128, 61, 0.30)',
      warn: 'var(--dsw-alias-state-warning-primary, #a16207)',
      warnBg: 'rgba(161, 98, 7, 0.10)',
      warnBorder: 'rgba(161, 98, 7, 0.30)',
      err: 'var(--dsw-alias-state-error-primary, #b91c1c)',
      errBg: 'rgba(185, 28, 28, 0.09)',
      errBorder: 'rgba(185, 28, 28, 0.28)',
      purple: '#6d28d9',
      purpleBg: 'rgba(109, 40, 217, 0.09)',
      plotBg: '#fdfcfa',
      plotGrid: '#ece6e2',
      plotZero: '#9b8d89',
      plotAnnotation: '#6b5c58',
      plotInk: '#241a18',
      plotMuted: '#6b5c58',
      trackRest: '#e5ddd8',
      selectedBg: BRAND_LIGHT_BG,
      flipBackBg: 'var(--dsw-alias-bg-layer-2, #f8f3f0)',
    }

    const DARK_COLORS = {
      isDark: true,
      bgFallback: '#171314',
      surfaceFallback: '#221c1e',
      subtleFallback: '#2c2427',
      borderFallback: '#3d3337',
      borderHoverFallback: '#54474c',
      inkFallback: '#f4eded',
      mutedFallback: '#b7a9ac',
      activeTintFallback: 'rgba(214, 72, 92, 0.16)',
      bg: 'var(--dsw-alias-bg-base, #171314)',
      surface: 'var(--dsw-alias-bg-layer-1, #221c1e)',
      hovercard: 'var(--dsw-hovercard-bg, var(--dsw-alias-bg-layer-1, #272023))',
      subtle: 'var(--dsw-alias-bg-layer-2, #2c2427)',
      border: 'var(--dsw-alias-border-l1, #3d3337)',
      borderHover: 'var(--dsw-alias-border-l2, #54474c)',
      ink: 'var(--dsw-alias-label-primary, #f4eded)',
      muted: 'var(--dsw-alias-label-secondary, #b7a9ac)',
      tertiary: 'var(--dsw-alias-label-tertiary, #8f8084)',
      primary: BRAND_PRIMARY,
      primaryText: BRAND_DARK_TEXT,
      primaryBtn: BRAND_PRIMARY,
      primaryHover: BRAND_HOVER,
      primaryInv: BRAND_TEXT_INV,
      primaryBg: BRAND_DARK_BG,
      activeBorder: BRAND_DARK_BORDER,
      elevation: 'var(--dsw-elevation-soft, 0 2px 8px rgba(0, 0, 0, 0.28))',
      ok: 'var(--dsw-alias-state-success-primary, #5cc992)',
      okBg: 'rgba(92, 201, 146, 0.14)',
      okBorder: 'rgba(92, 201, 146, 0.30)',
      warn: 'var(--dsw-alias-state-warning-primary, #fbbf24)',
      warnBg: 'rgba(251, 191, 36, 0.14)',
      warnBorder: 'rgba(251, 191, 36, 0.34)',
      err: 'var(--dsw-alias-state-error-primary, #f87171)',
      errBg: 'rgba(248, 113, 113, 0.14)',
      errBorder: 'rgba(248, 113, 113, 0.34)',
      purple: '#c4b5fd',
      purpleBg: 'rgba(196, 181, 253, 0.14)',
      plotBg: '#1b1618',
      plotGrid: '#31292c',
      plotZero: '#7d7074',
      plotAnnotation: '#b7a9ac',
      plotInk: '#f4eded',
      plotMuted: '#b7a9ac',
      trackRest: '#3d3337',
      selectedBg: BRAND_DARK_BG,
      flipBackBg: 'var(--dsw-alias-bg-layer-2, #2b2226)',
    }

    const ThemeContext = react.createContext(LIGHT_COLORS)

    function hostWindow() {
      if (typeof globalThis !== 'undefined' && globalThis.window) return globalThis.window
      return typeof window !== 'undefined' ? window : undefined
    }

    function detectDarkMode() {
      const win = hostWindow()
      const doc = typeof document !== 'undefined' ? document : (win && win.document)
      if (!doc || !doc.documentElement) return false
      const root = doc.documentElement
      const inlineScheme = root.style && root.style.colorScheme ? root.style.colorScheme.trim() : ''
      if (inlineScheme === 'dark') return true
      if (inlineScheme === 'light') return false
      const dataTheme = (root.getAttribute('data-theme') || root.getAttribute('data-ds-theme') || '').toLowerCase()
      if (dataTheme === 'dark') return true
      if (dataTheme === 'light') return false
      if (root.classList && root.classList.contains('dark')) return true
      if (win && typeof win.getComputedStyle === 'function') {
        const cs = win.getComputedStyle(root)
        if (cs && cs.colorScheme === 'dark') return true
        if (cs && cs.colorScheme === 'light') return false
      }
      return Boolean(win && typeof win.matchMedia === 'function' && win.matchMedia('(prefers-color-scheme: dark)').matches)
    }

    function useDarkMode() {
      const [isDark, setIsDark] = useState(detectDarkMode)
      useEffect(() => {
        const win = hostWindow()
        const doc = typeof document !== 'undefined' ? document : (win && win.document)
        if (!doc || !doc.documentElement) return undefined
        const sync = () => setIsDark(detectDarkMode())
        sync()
        let observer = null
        if (typeof MutationObserver === 'function') {
          observer = new MutationObserver(sync)
          observer.observe(doc.documentElement, {
            attributes: true,
            attributeFilter: ['style', 'class', 'data-theme', 'data-ds-theme', 'data-ds-theme-source'],
          })
        }
        const mql = win && typeof win.matchMedia === 'function' ? win.matchMedia('(prefers-color-scheme: dark)') : null
        if (mql && typeof mql.addEventListener === 'function') {
          mql.addEventListener('change', sync)
        }
        return () => {
          if (observer) observer.disconnect()
          if (mql && typeof mql.removeEventListener === 'function') mql.removeEventListener('change', sync)
        }
      }, [])
      return isDark
    }

    function useCompactLayout() {
      const checkCompact = (win) => Boolean(
        win && (
          (typeof win.innerWidth === 'number' && win.innerWidth > 0 && win.innerWidth <= 1120)
          || (typeof win.innerHeight === 'number' && win.innerHeight > 0 && win.innerHeight <= 700)
        ),
      )
      const [compact, setCompact] = useState(() => checkCompact(hostWindow()))
      useEffect(() => {
        const win = hostWindow()
        if (!win || typeof win.addEventListener !== 'function') return undefined
        const onResize = () => setCompact(checkCompact(win))
        onResize()
        win.addEventListener('resize', onResize)
        return () => {
          if (typeof win.removeEventListener === 'function') win.removeEventListener('resize', onResize)
        }
      }, [])
      return compact
    }

    function kindMeta(COLORS, kind) {
      if (kind === 'plotter') return { label: '函数画板', short: '函数', color: COLORS.primaryText, bg: COLORS.primaryBg }
      if (kind === 'quiz') return { label: '测验卡', short: '测验', color: COLORS.ok, bg: COLORS.okBg }
      if (kind === 'walkthrough') return { label: '推导步进', short: '推导', color: COLORS.purple, bg: COLORS.purpleBg }
      if (kind === 'flashcards') return { label: '记忆卡', short: '记忆卡', color: COLORS.warn, bg: COLORS.warnBg }
      return { label: String(kind || '教具'), short: String(kind || '教具'), color: COLORS.muted, bg: COLORS.subtle }
    }

    // Preserve Okabe-Ito colorblind-safe curve strokes on SVG plot (brightened subtly on dark canvas)
    function curveStrokeColor(hex, isDark) {
      const normalized = typeof hex === 'string' && hex.trim() ? hex.trim() : '#0072B2'
      if (!isDark) return normalized
      const lower = normalized.toLowerCase()
      if (lower === '#0072b2') return '#4ea8de'
      if (lower === '#009e73') return '#34d399'
      if (lower === '#d55e00') return '#fb923c'
      if (lower === '#cc79a7') return '#e895c3'
      return normalized
    }

    function btnStyle(COLORS, variant, disabled) {
      const base = {
        cursor: disabled ? 'not-allowed' : 'pointer',
        opacity: disabled ? 0.5 : 1,
      }
      if (variant === 'ok') {
        return Object.assign(base, { background: COLORS.okBg, borderColor: COLORS.okBorder, color: COLORS.ok })
      }
      if (variant === 'warn') {
        return Object.assign(base, { background: COLORS.warnBg, borderColor: COLORS.warnBorder, color: COLORS.warn })
      }
      if (variant === 'err') {
        return Object.assign(base, { background: COLORS.errBg, borderColor: COLORS.errBorder, color: COLORS.err })
      }
      return base
    }

    function btnClass(variant) {
      return variant === 'primary' ? 'genui-btn genui-btn-primary' : 'genui-btn'
    }

    function badgeStyle(COLORS, kind) {
      const meta = kindMeta(COLORS, kind)
      return {
        display: 'inline-block',
        padding: '2px 8px',
        borderRadius: 999,
        fontSize: 11,
        fontWeight: 600,
        color: meta.color,
        background: meta.bg,
        whiteSpace: 'nowrap',
      }
    }

    // =========================================================================
    // Sidebar icon (clean geometric loose-leaf page + wave icon)
    // =========================================================================
    function GenUiIcon(props) {
      const size = (props && props.size) || 16
      return h('svg', {
        width: size,
        height: size,
        viewBox: '0 0 16 16',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.5,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': 'true',
      },
        h('rect', { x: 2, y: 2, width: 12, height: 12, rx: 2.2 }),
        h('path', { d: 'M4.5 10.2 C6 5.2, 7.6 5.2, 8.8 8.4 S10.8 10.8, 11.8 6.4' }),
        h('circle', { cx: 11.5, cy: 11.2, r: 0.9, fill: 'currentColor' }),
      )
    }

    // =========================================================================
    // Widget 1: Interactive Parameter Plotter with Live SVG Crosshair & Sliders
    // Static curves and slider controls are memoized so pointer hover only
    // updates the lightweight PlotterInteractiveGraph crosshair/tooltip layer.
    // =========================================================================
    const PlotterStaticSvgContent = react.memo(function PlotterStaticSvgContent(props) {
      const COLORS = useContext(ThemeContext)
      const g = props.geometry
      const widget = props.widget
      const clipId = props.clipId
      return h(react.Fragment, null,
        h('defs', null,
          h('clipPath', { id: clipId },
            h('rect', { x: g.pL, y: g.pT, width: g.pw, height: g.ph }),
          ),
        ),
        h('rect', { x: g.pL, y: g.pT, width: g.pw, height: g.ph, fill: COLORS.plotBg, stroke: COLORS.border, strokeWidth: 1 }),
        ...(widget.showGrid !== false ? g.xTicks.map((xt, idx) =>
          h('line', { key: `xg-${idx}`, x1: g.mx(xt), y1: g.pT, x2: g.mx(xt), y2: g.pT + g.ph, stroke: COLORS.plotGrid, strokeWidth: 1 }),
        ) : []),
        ...(widget.showGrid !== false ? g.yTicks.map((yt, idx) =>
          h('line', { key: `yg-${idx}`, x1: g.pL, y1: g.my(yt), x2: g.pL + g.pw, y2: g.my(yt), stroke: COLORS.plotGrid, strokeWidth: 1 }),
        ) : []),
        g.xMin < 0 && g.xMax > 0
          ? h('line', { x1: g.mx(0), y1: g.pT, x2: g.mx(0), y2: g.pT + g.ph, stroke: COLORS.plotZero, strokeWidth: 1.2 })
          : null,
        g.yMin < 0 && g.yMax > 0
          ? h('line', { x1: g.pL, y1: g.my(0), x2: g.pL + g.pw, y2: g.my(0), stroke: COLORS.plotZero, strokeWidth: 1.2 })
          : null,
        // Annotations: place label cleanly at bottom-right inside plot so top hover tooltip never occludes it
        ...((widget.annotations || []).filter(a => a.x >= g.xMin && a.x <= g.xMax).map((ann, idx) => {
          const ax = g.mx(ann.x)
          const nearRight = ax > g.pL + g.pw * 0.72
          const labelX = nearRight ? ax - 6 : ax + 6
          const labelY = g.pT + g.ph - 8 - (idx % 2) * 15
          const approxWidth = Math.max(44, String(ann.label || '').length * 9.5 + 10)
          const pillX = nearRight ? labelX - approxWidth + 4 : labelX - 4
          return h('g', { key: `ann-${idx}`, 'data-testid': `plotter-annotation-${idx}` },
            h('line', { x1: ax, y1: g.pT, x2: ax, y2: g.pT + g.ph, stroke: COLORS.plotZero, strokeDasharray: '4 3', strokeWidth: 1 }),
            h('rect', {
              x: pillX,
              y: labelY - 11,
              width: approxWidth,
              height: 15,
              rx: 3,
              fill: COLORS.plotBg,
              fillOpacity: 0.9,
            }),
            h('text', {
              x: labelX,
              y: labelY,
              textAnchor: nearRight ? 'end' : 'start',
              fontSize: 10.5,
              fontWeight: 500,
              fill: COLORS.plotAnnotation,
            }, ann.label),
          )
        })),
        h('g', { clipPath: `url(#${clipId})` },
          ...g.paths.map(entry =>
            h('g', { key: entry.curve.id, 'data-curve-id': entry.curve.id },
              ...entry.dList.map((d, segIdx) =>
                h('path', {
                  key: `${entry.curve.id}-${segIdx}`,
                  d,
                  fill: 'none',
                  stroke: curveStrokeColor(entry.curve.color, COLORS.isDark),
                  strokeWidth: 2.3,
                  strokeLinejoin: 'round',
                  strokeLinecap: 'round',
                  strokeDasharray: entry.curve.dashed ? '6 4' : undefined,
                }),
              ),
            ),
          ),
        ),
        ...g.xTicks.map((xt, idx) =>
          h('text', { key: `xt-${idx}`, x: g.mx(xt), y: g.pT + g.ph + 14, textAnchor: 'middle', fontSize: 10.5, fill: COLORS.plotMuted, style: { fontVariantNumeric: 'tabular-nums' } }, fmtTick(xt)),
        ),
        ...g.yTicks.map((yt, idx) =>
          h('text', { key: `yt-${idx}`, x: g.pL - 7, y: g.my(yt) + 3.5, textAnchor: 'end', fontSize: 10.5, fill: COLORS.plotMuted, style: { fontVariantNumeric: 'tabular-nums' } }, fmtTick(yt)),
        ),
        h('text', { x: g.pL + g.pw / 2, y: g.H - 5, textAnchor: 'middle', fontSize: 11, fontWeight: 600, fill: COLORS.plotInk }, widget.xLabel || 'x'),
        h('text', {
          x: 14,
          y: g.pT + g.ph / 2,
          textAnchor: 'middle',
          fontSize: 11,
          fontWeight: 600,
          fill: COLORS.plotInk,
          transform: `rotate(-90 14 ${g.pT + g.ph / 2})`,
        }, widget.yLabel || 'y'),
      )
    })

    function PlotterInteractiveGraph(props) {
      const COLORS = useContext(ThemeContext)
      const g = props.geometry
      const widget = props.widget
      const compiledCurves = props.compiledCurves
      const values = props.values
      const clipId = props.clipId
      const svgRef = useRef(null)
      const svgRectRef = useRef(null)
      const rafRef = useRef(0)
      const pendingPtRef = useRef(null)
      const [hoverX, setHoverX] = useState(null)

      const measureRect = useCallback(() => {
        const svg = svgRef.current
        if (!svg || typeof svg.getBoundingClientRect !== 'function') {
          svgRectRef.current = null
          return null
        }
        const rect = svg.getBoundingClientRect()
        svgRectRef.current = rect
        return rect
      }, [])

      useEffect(() => {
        const win = hostWindow()
        const svg = svgRef.current
        let ro = null
        if (svg && typeof ResizeObserver === 'function') {
          ro = new ResizeObserver(() => { measureRect() })
          ro.observe(svg)
        }
        const invalidate = () => { svgRectRef.current = null }
        if (win && typeof win.addEventListener === 'function') {
          win.addEventListener('resize', invalidate)
          win.addEventListener('scroll', invalidate, true)
        }
        return () => {
          if (ro) ro.disconnect()
          if (win && typeof win.removeEventListener === 'function') {
            win.removeEventListener('resize', invalidate)
            win.removeEventListener('scroll', invalidate, true)
          }
          if (rafRef.current && win && typeof win.cancelAnimationFrame === 'function') {
            win.cancelAnimationFrame(rafRef.current)
            rafRef.current = 0
          }
        }
      }, [measureRect])

      const applyHoverCoords = useCallback((clientX, clientY) => {
        const rect = svgRectRef.current || measureRect()
        if (!rect || rect.width <= 0 || rect.height <= 0) return
        const relX = ((clientX - rect.left) / rect.width) * g.W
        const relY = ((clientY - rect.top) / rect.height) * g.H
        if (relX < g.pL || relX > g.pL + g.pw || relY < g.pT || relY > g.pT + g.ph) {
          setHoverX(prev => (prev === null ? prev : null))
          return
        }
        const dataX = g.xMin + ((relX - g.pL) / g.pw) * (g.xMax - g.xMin)
        setHoverX(dataX)
      }, [g, measureRect])

      const scheduleHover = useCallback((event) => {
        pendingPtRef.current = { x: event.clientX, y: event.clientY }
        const win = hostWindow()
        if (!win || typeof win.requestAnimationFrame !== 'function') {
          applyHoverCoords(event.clientX, event.clientY)
          return
        }
        if (rafRef.current) return
        rafRef.current = win.requestAnimationFrame(() => {
          rafRef.current = 0
          const pt = pendingPtRef.current
          if (pt) applyHoverCoords(pt.x, pt.y)
        })
      }, [applyHoverCoords])

      const clearHover = useCallback(() => {
        pendingPtRef.current = null
        const win = hostWindow()
        if (rafRef.current && win && typeof win.cancelAnimationFrame === 'function') {
          win.cancelAnimationFrame(rafRef.current)
          rafRef.current = 0
        }
        setHoverX(prev => (prev === null ? prev : null))
      }, [])

      const hoverReadout = useMemo(() => {
        if (hoverX === null || !Number.isFinite(hoverX)) return null
        const env = new Map()
        Object.keys(values).forEach(k => env.set(k, values[k]))
        env.set('x', hoverX)
        const rows = compiledCurves.map(item => {
          const y = runMathAst(item.ast, env)
          const inView = Number.isFinite(y) && y >= g.yMin && y <= g.yMax
          return {
            id: item.curve.id,
            label: item.curve.label,
            color: curveStrokeColor(item.curve.color, COLORS.isDark),
            y,
            svgY: inView ? g.my(y) : null,
          }
        })
        const svgX = g.mx(hoverX)
        const pctX = (svgX / g.W) * 100
        return { x: hoverX, svgX, pctX, rows }
      }, [hoverX, values, compiledCurves, g, COLORS.isDark])

      return h('div', { style: { position: 'relative' } },
        h('svg', {
          ref: svgRef,
          viewBox: `0 0 ${g.W} ${g.H}`,
          role: 'img',
          'aria-label': `${widget.title} 曲线画布`,
          onPointerEnter: measureRect,
          onMouseEnter: measureRect,
          onPointerMove: scheduleHover,
          onMouseMove: scheduleHover,
          onPointerLeave: clearHover,
          onMouseLeave: clearHover,
          style: { width: '100%', height: 'auto', display: 'block', cursor: 'crosshair', touchAction: 'none' },
        },
          h(PlotterStaticSvgContent, { geometry: g, widget, clipId }),
          hoverReadout
            ? h('g', { 'data-testid': 'plotter-crosshair', pointerEvents: 'none' },
              h('line', {
                x1: hoverReadout.svgX,
                y1: g.pT,
                x2: hoverReadout.svgX,
                y2: g.pT + g.ph,
                stroke: COLORS.primary,
                strokeWidth: 1.25,
                strokeDasharray: '3 3',
                opacity: 0.85,
              }),
              ...hoverReadout.rows.filter(r => r.svgY !== null).map(r =>
                h('circle', {
                  key: `dot-${r.id}`,
                  cx: hoverReadout.svgX,
                  cy: r.svgY,
                  r: 4.3,
                  fill: r.color,
                  stroke: COLORS.plotBg,
                  strokeWidth: 2,
                }),
              ),
            )
            : null,
        ),
        hoverReadout
          ? h('div', {
            'data-testid': 'plotter-hover-tooltip',
            className: 'genui-tabular',
            style: {
              position: 'absolute',
              top: 8,
              left: hoverReadout.pctX > 62 ? undefined : `calc(${Math.min(72, hoverReadout.pctX + 2).toFixed(1)}%)`,
              right: hoverReadout.pctX > 62 ? `calc(${Math.max(4, 100 - hoverReadout.pctX + 2).toFixed(1)}%)` : undefined,
              pointerEvents: 'none',
              background: COLORS.hovercard,
              border: `1px solid ${COLORS.border}`,
              borderRadius: 8,
              padding: '7px 10px',
              boxShadow: COLORS.elevation,
              fontSize: 11.5,
              minWidth: 145,
              zIndex: 2,
            },
          },
            h('div', {
              style: {
                fontWeight: 700,
                color: COLORS.ink,
                paddingBottom: 4,
                marginBottom: 4,
                borderBottom: `1px solid ${COLORS.border}`,
              },
            }, `x = ${fmtCoord(hoverReadout.x)}`),
            ...hoverReadout.rows.map(r =>
              h('div', {
                key: `tip-${r.id}`,
                style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, lineHeight: 1.5 },
              },
                h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: 5, color: COLORS.muted } },
                  h('span', { style: { width: 7, height: 7, borderRadius: '50%', background: r.color, display: 'inline-block' } }),
                  r.label,
                ),
                h('strong', { style: { color: COLORS.ink, fontWeight: 600 } }, fmtCoord(r.y)),
              ),
            ),
          )
          : null,
      )
    }

    const PlotterSliders = react.memo(function PlotterSliders(props) {
      const COLORS = useContext(ThemeContext)
      const widget = props.widget
      const sliders = widget.sliders || []
      const values = props.values
      const isCompact = props.compact
      const saving = props.saving
      const onUpdate = props.onUpdate
      const onReset = props.onReset
      const onSave = props.onSave

      if (sliders.length === 0) return null

      const modifiedCount = sliders.filter(s => {
        const cur = values[s.name] !== undefined ? values[s.name] : s.value
        return Math.abs(cur - s.value) > 1e-9
      }).length

      return h('div', {
        'data-testid': 'plotter-sliders-panel',
        style: {
          border: `1px solid ${COLORS.border}`,
          borderRadius: 'var(--dsw-radius-md, 10px)',
          background: COLORS.surface,
          padding: isCompact ? '9px 11px' : 14,
          boxShadow: COLORS.elevation,
        },
      },
        h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: isCompact ? 7 : 10, gap: 8 } },
          h('div', { style: { display: 'flex', alignItems: 'center', gap: 8 } },
            h('span', { style: { fontSize: isCompact ? 12.5 : 13, fontWeight: 600, color: COLORS.ink } }, '实时参数滑块'),
            modifiedCount > 0
              ? h('span', {
                className: 'genui-tabular',
                style: {
                  fontSize: 11,
                  padding: '1px 7px',
                  borderRadius: 999,
                  background: COLORS.primaryBg,
                  color: COLORS.primaryText,
                  fontWeight: 600,
                },
              }, `已调整 ${modifiedCount} 项`)
              : null,
          ),
          h('div', { style: { display: 'flex', gap: 6 } },
            h('button', { type: 'button', className: btnClass('default'), style: Object.assign(btnStyle(COLORS, 'default', false), isCompact ? { padding: '4px 9px', fontSize: 12 } : {}), onClick: onReset }, '重置默认'),
            h('button', { type: 'button', className: btnClass('primary'), style: Object.assign(btnStyle(COLORS, 'primary', saving), isCompact ? { padding: '4px 10px', fontSize: 12 } : {}), disabled: saving, onClick: onSave }, saving ? '保存中...' : '保存参数'),
          ),
        ),
        h('div', {
          style: {
            display: 'grid',
            gridTemplateColumns: (sliders.length === 2 || sliders.length === 4)
              ? 'repeat(2, minmax(0, 1fr))'
              : isCompact
                ? 'repeat(auto-fit, minmax(185px, 1fr))'
                : 'repeat(auto-fit, minmax(245px, 1fr))',
            gap: isCompact ? 7 : 10,
          },
        },
          ...sliders.map(s => {
            const cur = values[s.name] !== undefined ? values[s.name] : s.value
            const span = s.max - s.min
            const pct = span > 0 ? Math.max(0, Math.min(100, ((cur - s.min) / span) * 100)) : 0
            const isModified = Math.abs(cur - s.value) > 1e-9
            const displayUnit = formatUnit(s.unit)
            return h('div', {
              key: s.name,
              style: {
                background: COLORS.bg,
                border: `1px solid ${isModified ? COLORS.activeBorder : COLORS.border}`,
                borderRadius: 9,
                padding: isCompact ? '6px 9px' : '9px 11px',
              },
            },
              h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, fontSize: isCompact ? 12 : 12.5, marginBottom: isCompact ? 4 : 6 } },
                h('div', { style: { display: 'inline-flex', alignItems: 'center', gap: 4, minWidth: 0 } },
                  h('label', { htmlFor: `slider-${widget.id}-${s.name}`, style: { fontWeight: 600, color: COLORS.ink, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' } }, `${s.label} (${s.name})`),
                  isModified
                    ? h('button', {
                      type: 'button',
                      className: 'genui-reset-dot',
                      'data-testid': `slider-reset-${s.name}`,
                      'aria-label': `重置 ${s.label} 到默认值`,
                      title: `已偏离默认值 ${s.value}，点击恢复`,
                      onClick: () => onUpdate(s, s.value),
                    }, h('span', { style: { width: 7, height: 7, borderRadius: '50%', background: COLORS.primary, display: 'block' } }))
                    : null,
                ),
                h('span', {
                  'data-testid': `slider-val-${s.name}`,
                  className: 'genui-code genui-tabular',
                  style: {
                    fontSize: isCompact ? 11 : 11.5,
                    padding: '2px 7px',
                    borderRadius: 6,
                    background: COLORS.primaryBg,
                    color: COLORS.primaryText,
                    fontWeight: 600,
                    whiteSpace: 'nowrap',
                  },
                }, `${cur}${displayUnit ? ` ${displayUnit}` : ''}`),
              ),
              h('div', { style: { display: 'flex', alignItems: 'center', gap: 6 } },
                h('button', {
                  type: 'button',
                  className: 'genui-btn genui-step-btn',
                  'aria-label': `减小 ${s.label}`,
                  disabled: cur <= s.min + 1e-9,
                  onClick: () => onUpdate(s, cur - s.step),
                }, '−'),
                h('input', {
                  id: `slider-${widget.id}-${s.name}`,
                  className: 'genui-range',
                  type: 'range',
                  'aria-label': `${s.label} (${s.name})`,
                  min: s.min,
                  max: s.max,
                  step: s.step,
                  value: cur,
                  style: {
                    background: `linear-gradient(to right, ${COLORS.primary} 0%, ${COLORS.primary} ${pct.toFixed(1)}%, ${COLORS.trackRest} ${pct.toFixed(1)}%, ${COLORS.trackRest} 100%)`,
                  },
                  onChange: (event) => onUpdate(s, Number(event.target.value)),
                }),
                h('button', {
                  type: 'button',
                  className: 'genui-btn genui-step-btn',
                  'aria-label': `增大 ${s.label}`,
                  disabled: cur >= s.max - 1e-9,
                  onClick: () => onUpdate(s, cur + s.step),
                }, '+'),
              ),
              isCompact
                ? null
                : h('div', { className: 'genui-tabular', style: { display: 'flex', justifyContent: 'space-between', fontSize: 10.5, color: COLORS.tertiary, marginTop: 3 } },
                  h('span', null, String(s.min)),
                  h('span', null, `默认 ${s.value}`),
                  h('span', null, String(s.max)),
                ),
            )
          }),
        ),
      )
    })

    function PlotterView(props) {
      const COLORS = useContext(ThemeContext)
      const widget = props.widget
      const isCompact = Boolean(props.compact)
      const onSaveProgress = props.onSaveProgress

      const initialValues = useMemo(() => {
        const next = {}
        const sliders = Array.isArray(widget.sliders) ? widget.sliders : []
        for (let i = 0; i < sliders.length; i += 1) {
          const s = sliders[i]
          const saved = widget.progress && widget.progress.sliderValues && typeof widget.progress.sliderValues[s.name] === 'number'
            ? widget.progress.sliderValues[s.name]
            : s.value
          next[s.name] = Math.min(s.max, Math.max(s.min, saved))
        }
        return next
      }, [widget])

      const [values, setValues] = useState(initialValues)
      const [saving, setSaving] = useState(false)

      const compiledCurves = useMemo(() => {
        return (widget.curves || []).map(c => ({ curve: c, ast: compileMathExpr(c.expression) }))
      }, [widget.curves])

      const plotGeometry = useMemo(() => {
        const W = 640
        const H = isCompact ? 200 : 300
        const pL = 52
        const pR = 18
        const pT = isCompact ? 14 : 20
        const pB = isCompact ? 30 : 38
        const pw = W - pL - pR
        const ph = H - pT - pB
        const xMin = widget.xDomain[0]
        const xMax = widget.xDomain[1]
        const count = widget.samples || 200
        const dx = (xMax - xMin) / (count - 1)

        const env = new Map()
        Object.keys(values).forEach(k => env.set(k, values[k]))

        let gMin = Number.POSITIVE_INFINITY
        let gMax = Number.NEGATIVE_INFINITY
        const rawSeries = compiledCurves.map(item => {
          const pts = []
          for (let i = 0; i < count; i += 1) {
            const x = i === count - 1 ? xMax : xMin + i * dx
            env.set('x', x)
            const y = runMathAst(item.ast, env)
            pts.push([x, y])
            if (Number.isFinite(y) && Math.abs(y) < 1e9) {
              if (y < gMin) gMin = y
              if (y > gMax) gMax = y
            }
          }
          return { curve: item.curve, pts }
        })

        let yMin
        let yMax
        if (Array.isArray(widget.yDomain) && widget.yDomain.length === 2) {
          yMin = widget.yDomain[0]
          yMax = widget.yDomain[1]
        } else if (!Number.isFinite(gMin) || !Number.isFinite(gMax)) {
          yMin = -1
          yMax = 1
        } else if (Math.abs(gMax - gMin) < 1e-9) {
          yMin = gMin - 1
          yMax = gMax + 1
        } else {
          const pad = (gMax - gMin) * 0.1
          yMin = gMin - pad
          yMax = gMax + pad
        }

        const mx = (x) => pL + ((x - xMin) / (xMax - xMin)) * pw
        const my = (y) => pT + (1 - (y - yMin) / (yMax - yMin)) * ph
        const ySpan = yMax - yMin
        const jump = Math.max(ySpan * 1.5, 1e-6)
        const clipLo = yMin - ySpan * 2
        const clipHi = yMax + ySpan * 2

        const paths = rawSeries.map(series => {
          const segs = []
          let current = []
          let prevY = null
          for (let i = 0; i < series.pts.length; i += 1) {
            const pt = series.pts[i]
            const y = pt[1]
            if (!Number.isFinite(y) || y < clipLo || y > clipHi) {
              if (current.length > 1) segs.push(current)
              current = []
              prevY = null
              continue
            }
            if (prevY !== null && Math.abs(y - prevY) > jump) {
              if (current.length > 1) segs.push(current)
              current = []
            }
            current.push(pt)
            prevY = y
          }
          if (current.length > 1) segs.push(current)
          const dList = segs.map(seg =>
            seg.map((pt, idx) => `${idx === 0 ? 'M' : 'L'}${mx(pt[0]).toFixed(2)},${my(pt[1]).toFixed(2)}`).join(' '),
          )
          return { curve: series.curve, dList }
        })

        return {
          W, H, pL, pR, pT, pB, pw, ph,
          xMin, xMax, yMin, yMax,
          mx, my,
          xTicks: computeTicks(xMin, xMax, 6),
          yTicks: computeTicks(yMin, yMax, isCompact ? 4 : 5),
          paths,
        }
      }, [widget, compiledCurves, values, isCompact])

      const clipId = `genui-panel-clip-${widget.id}`

      const handleSave = useCallback(() => {
        setSaving(true)
        Promise.resolve(onSaveProgress({ sliderValues: values }))
          .finally(() => setSaving(false))
      }, [onSaveProgress, values])

      const handleReset = useCallback(() => {
        const defaults = {}
        ;(widget.sliders || []).forEach(s => { defaults[s.name] = s.value })
        setValues(defaults)
      }, [widget.sliders])

      const updateSlider = useCallback((slider, nextVal) => {
        const snapped = snapStep(nextVal, slider.min, slider.max, slider.step)
        setValues(prev => Object.assign({}, prev, { [slider.name]: snapped }))
      }, [])

      return h('div', null,
        h('div', {
          style: {
            border: `1px solid ${COLORS.border}`,
            borderRadius: 'var(--dsw-radius-md, 10px)',
            background: COLORS.surface,
            padding: isCompact ? 8 : 12,
            marginBottom: isCompact ? 8 : 12,
            boxShadow: COLORS.elevation,
          },
        },
          h(PlotterInteractiveGraph, {
            geometry: plotGeometry,
            widget,
            compiledCurves,
            values,
            clipId,
          }),

          h('div', { style: { display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: isCompact ? 6 : 10, marginTop: isCompact ? 6 : 10, fontSize: isCompact ? 11.5 : 12, color: COLORS.muted } },
            h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: isCompact ? 8 : 12 } },
              ...(widget.curves || []).map(c =>
                h('span', { key: c.id, style: { display: 'inline-flex', alignItems: 'center', gap: 5 } },
                  h('span', {
                    style: {
                      display: 'inline-block',
                      width: 12,
                      height: 0,
                      borderTop: `2.5px ${c.dashed ? 'dashed' : 'solid'} ${curveStrokeColor(c.color, COLORS.isDark)}`,
                    },
                  }),
                  h('strong', { style: { color: COLORS.ink, fontWeight: 600 } }, c.label),
                  isCompact
                    ? null
                    : h('code', { className: 'genui-code', style: { fontSize: 11, background: COLORS.subtle, color: COLORS.ink, padding: '1px 5px', borderRadius: 4 } }, c.expression),
                ),
              ),
            ),
            isCompact ? null : h('span', { style: { fontSize: 11, color: COLORS.tertiary } }, '移动指针查看实时 (x, y) 坐标'),
          ),
        ),

        h(PlotterSliders, {
          widget,
          values,
          compact: isCompact,
          saving,
          onUpdate: updateSlider,
          onReset: handleReset,
          onSave: handleSave,
        }),
      )
    }

    // =========================================================================
    // Widget 2: Interactive Quiz Card (Keycap Choices + Progress Bar + Drawer)
    // =========================================================================
    function gradeQuestionLocal(q, answer) {
      if (answer === undefined) return false
      if (q.type === 'single') return typeof answer === 'string' && answer === q.answer
      if (q.type === 'multi') {
        const exp = (Array.isArray(q.answer) ? q.answer : []).slice().sort().join('\u0000')
        const got = (Array.isArray(answer) ? Array.from(new Set(answer)) : []).sort().join('\u0000')
        return exp === got
      }
      if (typeof answer !== 'string') return false
      const norm = (s) => {
        const t = s.trim().replace(/\s+/g, ' ')
        return q.caseSensitive ? t : t.toLowerCase()
      }
      const submitted = norm(answer)
      if (!submitted) return false
      const accepted = [String(q.answer)].concat(q.acceptableAnswers || [])
      return accepted.some(item => norm(item) === submitted)
    }

    function QuizView(props) {
      const COLORS = useContext(ThemeContext)
      const widget = props.widget
      const [answers, setAnswers] = useState(() => (widget.progress && widget.progress.answers ? Object.assign({}, widget.progress.answers) : {}))
      const [submitted, setSubmitted] = useState(() => Boolean(widget.progress && widget.progress.attempts > 0))
      const [hintsOpen, setHintsOpen] = useState({})
      const [saving, setSaving] = useState(false)

      const questions = widget.questions || []
      const answeredCount = questions.filter(q => {
        const a = answers[q.id]
        if (q.type === 'multi') return Array.isArray(a) && a.length > 0
        return typeof a === 'string' && a.trim().length > 0
      }).length

      const gradeSummary = useMemo(() => {
        let score = 0
        let maxScore = 0
        const results = {}
        for (let i = 0; i < questions.length; i += 1) {
          const q = questions[i]
          maxScore += q.points || 1
          const ok = gradeQuestionLocal(q, answers[q.id])
          results[q.id] = ok
          if (ok) score += q.points || 1
        }
        const percent = maxScore > 0 ? Math.round((score / maxScore) * 1000) / 10 : 0
        const passed = percent >= (widget.passingScore || 60)
        return { score, maxScore, percent, passed, results }
      }, [questions, answers, widget.passingScore])

      const handleSubmit = () => {
        setSubmitted(true)
        setSaving(true)
        Promise.resolve(props.onSaveProgress({ answers }))
          .finally(() => setSaving(false))
      }

      const handleReset = () => {
        setAnswers({})
        setSubmitted(false)
      }

      const completionPct = questions.length > 0 ? Math.round((answeredCount / questions.length) * 100) : 0

      return h('div', null,
        // Quiz completion & grading progress strip
        h('div', {
          style: {
            padding: '10px 12px',
            borderRadius: 'var(--dsw-radius-md, 10px)',
            marginBottom: 12,
            background: submitted ? (gradeSummary.passed ? COLORS.okBg : COLORS.warnBg) : COLORS.subtle,
            border: `1px solid ${submitted ? (gradeSummary.passed ? COLORS.okBorder : COLORS.warnBorder) : COLORS.border}`,
          },
        },
          h('div', { className: 'genui-tabular', style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, fontSize: 12.5, marginBottom: 6 } },
            submitted
              ? h('strong', { style: { color: gradeSummary.passed ? COLORS.ok : COLORS.warn } },
                `当前测验得分：${gradeSummary.score} / ${gradeSummary.maxScore}（${gradeSummary.percent}% · ${gradeSummary.passed ? '已达标' : '待巩固'}）`,
              )
              : h('span', { style: { fontWeight: 600, color: COLORS.ink } }, `答题进度：已作答 ${answeredCount} / ${questions.length} 题`),
            h('span', { style: { fontSize: 11.5, color: COLORS.muted } }, `及格线 ${widget.passingScore || 60}%`),
          ),
          h('div', { style: { height: 5, borderRadius: 999, background: COLORS.border, overflow: 'hidden' } },
            h('div', {
              style: {
                width: `${submitted ? gradeSummary.percent : completionPct}%`,
                height: '100%',
                background: submitted ? (gradeSummary.passed ? COLORS.ok : COLORS.warn) : COLORS.primary,
                transition: 'width 180ms ease',
              },
            }),
          ),
        ),

        ...questions.map((q, idx) => {
          const isCorrect = submitted ? Boolean(gradeSummary.results[q.id]) : null
          return h('div', {
            key: q.id,
            style: {
              border: `1px solid ${submitted ? (isCorrect ? COLORS.okBorder : COLORS.errBorder) : COLORS.border}`,
              borderRadius: 'var(--dsw-radius-md, 10px)',
              background: COLORS.surface,
              padding: 14,
              marginBottom: 12,
              boxShadow: COLORS.elevation,
            },
          },
            h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10, marginBottom: 10 } },
              h('div', { style: { fontSize: 13.5, fontWeight: 600, color: COLORS.ink, lineHeight: 1.5 } }, `${idx + 1}. ${q.prompt}`),
              h('span', {
                className: 'genui-tabular',
                style: {
                  fontSize: 11,
                  padding: '2px 7px',
                  borderRadius: 999,
                  background: COLORS.subtle,
                  color: COLORS.muted,
                  whiteSpace: 'nowrap',
                },
              }, `${q.type === 'single' ? '单选' : q.type === 'multi' ? '多选' : '简答'} · ${q.points || 1} 分`),
            ),

            q.type === 'single'
              ? h('div', { style: { display: 'flex', flexDirection: 'column', gap: 7 } },
                ...(q.options || []).map(opt => {
                  const selected = answers[q.id] === opt.id
                  return h('label', {
                    key: opt.id,
                    className: 'genui-choice-card',
                    'data-selected': selected ? 'true' : 'false',
                  },
                    h('input', {
                      type: 'radio',
                      name: `quiz-${widget.id}-${q.id}`,
                      checked: selected,
                      style: { accentColor: 'var(--dsw-alias-brand-primary, #9b1c31)', marginTop: 3, flexShrink: 0 },
                      onChange: () => setAnswers(prev => Object.assign({}, prev, { [q.id]: opt.id })),
                    }),
                    h('span', {
                      style: {
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        minWidth: 22,
                        height: 22,
                        borderRadius: 6,
                        fontSize: 11.5,
                        fontWeight: 700,
                        flexShrink: 0,
                        background: selected ? COLORS.primaryBtn : COLORS.subtle,
                        color: selected ? COLORS.primaryInv : COLORS.muted,
                        border: `1px solid ${selected ? COLORS.primaryBtn : COLORS.border}`,
                      },
                    }, opt.id),
                    h('span', { style: { fontSize: 13, color: COLORS.ink, lineHeight: 1.45 } },
                      h('span', { style: { position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0,0,0,0)' } }, '. '),
                      opt.text,
                    ),
                  )
                }),
              )
              : q.type === 'multi'
                ? h('div', { style: { display: 'flex', flexDirection: 'column', gap: 7 } },
                  ...(q.options || []).map(opt => {
                    const currentArr = Array.isArray(answers[q.id]) ? answers[q.id] : []
                    const checked = currentArr.indexOf(opt.id) >= 0
                    return h('label', {
                      key: opt.id,
                      className: 'genui-choice-card',
                      'data-selected': checked ? 'true' : 'false',
                    },
                      h('input', {
                        type: 'checkbox',
                        checked,
                        style: { accentColor: 'var(--dsw-alias-brand-primary, #9b1c31)', marginTop: 3, flexShrink: 0 },
                        onChange: (event) => {
                          setAnswers(prev => {
                            const set = new Set(Array.isArray(prev[q.id]) ? prev[q.id] : [])
                            if (event.target.checked) set.add(opt.id)
                            else set.delete(opt.id)
                            return Object.assign({}, prev, { [q.id]: Array.from(set) })
                          })
                        },
                      }),
                      h('span', {
                        style: {
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          minWidth: 22,
                          height: 22,
                          borderRadius: 6,
                          fontSize: 11.5,
                          fontWeight: 700,
                          flexShrink: 0,
                          background: checked ? COLORS.primaryBtn : COLORS.subtle,
                          color: checked ? COLORS.primaryInv : COLORS.muted,
                          border: `1px solid ${checked ? COLORS.primaryBtn : COLORS.border}`,
                        },
                      }, opt.id),
                      h('span', { style: { fontSize: 13, color: COLORS.ink, lineHeight: 1.45 } },
                        h('span', { style: { position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0,0,0,0)' } }, '. '),
                        opt.text,
                      ),
                    )
                  }),
                )
                : h('input', {
                  type: 'text',
                  'aria-label': `简答题 ${idx + 1}`,
                  placeholder: '输入简答答案...',
                  value: typeof answers[q.id] === 'string' ? answers[q.id] : '',
                  onChange: (event) => setAnswers(prev => Object.assign({}, prev, { [q.id]: event.target.value })),
                  style: {
                    width: '100%',
                    maxWidth: 380,
                    padding: '8px 11px',
                    borderRadius: 8,
                    border: `1px solid ${COLORS.border}`,
                    background: COLORS.bg,
                    color: COLORS.ink,
                    fontSize: 13,
                  },
                }),

            q.hint
              ? h('div', { style: { marginTop: 9 } },
                h('button', {
                  type: 'button',
                  className: btnClass('default'),
                  style: Object.assign(btnStyle(COLORS, 'default', false), { padding: '4px 9px', fontSize: 11.5 }),
                  onClick: () => setHintsOpen(prev => Object.assign({}, prev, { [q.id]: !prev[q.id] })),
                }, hintsOpen[q.id] ? '隐藏提示' : '查看提示'),
                hintsOpen[q.id]
                  ? h('div', {
                    style: {
                      marginTop: 7,
                      padding: '8px 11px',
                      borderRadius: 8,
                      background: COLORS.warnBg,
                      borderLeft: `3px solid ${COLORS.warn}`,
                      color: COLORS.warn,
                      fontSize: 12.5,
                    },
                  }, `提示：${q.hint}`)
                  : null,
              )
              : null,

            submitted
              ? h('div', {
                style: {
                  marginTop: 10,
                  padding: '9px 12px',
                  borderRadius: 8,
                  background: isCorrect ? COLORS.okBg : COLORS.errBg,
                  borderLeft: `3.5px solid ${isCorrect ? COLORS.ok : COLORS.err}`,
                  color: isCorrect ? COLORS.ok : COLORS.err,
                  fontSize: 12.5,
                  lineHeight: 1.55,
                },
              },
                h('div', { style: { fontWeight: 700, marginBottom: 2 } },
                  isCorrect ? '✓ 回答正确' : `✕ 参考答案：${Array.isArray(q.answer) ? q.answer.join(', ') : q.answer}`,
                ),
                h('div', { style: { color: COLORS.ink } }, q.explanation),
              )
              : null,
          )
        }),

        h('div', { style: { display: 'flex', gap: 8, marginTop: 4 } },
          h('button', { type: 'button', className: btnClass('primary'), style: btnStyle(COLORS, 'primary', saving), disabled: saving, onClick: handleSubmit }, saving ? '判分并保存中...' : '提交判分并保存'),
          h('button', { type: 'button', className: btnClass('default'), style: btnStyle(COLORS, 'default', false), onClick: handleReset }, '重置作答'),
        ),
      )
    }

    // =========================================================================
    // Widget 3: Step-by-Step Derivation Walkthrough (Vertical Timeline Stepper)
    // =========================================================================
    function WalkthroughView(props) {
      const COLORS = useContext(ThemeContext)
      const widget = props.widget
      const steps = widget.steps || []
      const [revealedRaw, setRevealed] = useState(() => Math.min(steps.length, Math.max(1, (widget.progress && widget.progress.revealedCount) || 1)))
      const revealed = steps.length > 0 ? Math.min(steps.length, Math.max(1, revealedRaw)) : 0
      const [shownCheckpoints, setShownCheckpoints] = useState(() => {
        const init = {}
        const done = (widget.progress && widget.progress.completedCheckpoints) || []
        done.forEach(id => { init[id] = true })
        return init
      })

      const persistStep = (nextRevealed, nextMap) => {
        const completedCheckpoints = Object.keys(nextMap).filter(k => nextMap[k])
        props.onSaveProgress({ revealedCount: nextRevealed, completedCheckpoints })
      }

      return h('div', null,
        h('div', {
          style: {
            border: `1px solid ${COLORS.border}`,
            borderLeft: `3.5px solid ${COLORS.purple}`,
            borderRadius: 'var(--dsw-radius-md, 10px)',
            background: COLORS.purpleBg,
            padding: '11px 14px',
            marginBottom: 14,
          },
        },
          h('div', { style: { fontSize: 13, fontWeight: 600, color: COLORS.ink } }, `推导目标：${widget.goal}`),
          Array.isArray(widget.prerequisites) && widget.prerequisites.length > 0
            ? h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 6 } },
              h('span', { style: { fontSize: 11.5, color: COLORS.muted } }, '前置知识：'),
              ...widget.prerequisites.map((pre, i) =>
                h('span', {
                  key: i,
                  style: {
                    fontSize: 11,
                    padding: '1px 7px',
                    borderRadius: 999,
                    background: COLORS.surface,
                    border: `1px solid ${COLORS.border}`,
                    color: COLORS.muted,
                  },
                }, pre),
              ),
            )
            : null,
        ),

        // Vertical timeline stepper
        h('div', { style: { position: 'relative', paddingLeft: 32 } },
          h('div', {
            'aria-hidden': 'true',
            style: {
              position: 'absolute',
              left: 11,
              top: 14,
              bottom: 14,
              width: 2,
              background: COLORS.border,
            },
          }),

          ...steps.slice(0, revealed).map((step, idx) =>
            h('div', { key: step.id, style: { position: 'relative', marginBottom: 12 } },
              h('div', {
                className: 'genui-tabular',
                style: {
                  position: 'absolute',
                  left: -32,
                  top: 12,
                  width: 24,
                  height: 24,
                  borderRadius: '50%',
                  background: COLORS.primaryBtn,
                  color: COLORS.primaryInv,
                  fontSize: 11.5,
                  fontWeight: 700,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  boxShadow: `0 0 0 3px ${COLORS.surface}`,
                },
              }, String(idx + 1)),
              h('div', {
                style: {
                  border: `1px solid ${COLORS.border}`,
                  borderRadius: 'var(--dsw-radius-md, 10px)',
                  background: COLORS.surface,
                  padding: 14,
                  boxShadow: COLORS.elevation,
                },
              },
                h('div', { style: { fontSize: 13.5, fontWeight: 600, color: COLORS.ink, marginBottom: 6 } }, `步骤 ${idx + 1}：${step.title}`),
                h('div', { style: { fontSize: 13, color: COLORS.ink, lineHeight: 1.65 } }, step.body),
                step.formula
                  ? h('pre', {
                    className: 'genui-code',
                    style: {
                      margin: '9px 0 0',
                      padding: '10px 12px',
                      borderRadius: 8,
                      background: COLORS.subtle,
                      borderLeft: `3px solid ${COLORS.primary}`,
                      color: COLORS.ink,
                      fontSize: 12.5,
                      whiteSpace: 'pre-wrap',
                      overflowX: 'auto',
                    },
                  }, step.formula)
                  : null,
                step.note
                  ? h('div', {
                    style: {
                      marginTop: 8,
                      padding: '7px 10px',
                      borderRadius: 7,
                      background: COLORS.warnBg,
                      color: COLORS.warn,
                      fontSize: 12,
                    },
                  }, `要点说明：${step.note}`)
                  : null,
                step.checkpoint
                  ? h('div', {
                    style: {
                      marginTop: 10,
                      paddingTop: 9,
                      borderTop: `1px dashed ${COLORS.border}`,
                    },
                  },
                    h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 6 } },
                      h('div', { style: { fontSize: 12.5, fontWeight: 600, color: COLORS.ink } }, `自检问题：${step.checkpoint.prompt}`),
                      shownCheckpoints[step.id]
                        ? h('span', { style: { fontSize: 11, fontWeight: 600, color: COLORS.ok, whiteSpace: 'nowrap' } }, '✓ 已自检')
                        : null,
                    ),
                    h('button', {
                      type: 'button',
                      className: btnClass('default'),
                      style: Object.assign(btnStyle(COLORS, 'default', false), { padding: '4px 10px', fontSize: 12 }),
                      onClick: () => {
                        const nextMap = Object.assign({}, shownCheckpoints, { [step.id]: !shownCheckpoints[step.id] })
                        setShownCheckpoints(nextMap)
                        if (nextMap[step.id]) persistStep(revealed, nextMap)
                      },
                    }, shownCheckpoints[step.id] ? '收起自检解答' : '查看自检解答'),
                    shownCheckpoints[step.id]
                      ? h('div', {
                        style: {
                          marginTop: 7,
                          padding: '8px 11px',
                          borderRadius: 7,
                          background: COLORS.okBg,
                          borderLeft: `3px solid ${COLORS.ok}`,
                          color: COLORS.ink,
                          fontSize: 12.5,
                        },
                      }, step.checkpoint.answer)
                      : null,
                  )
                  : null,
              ),
            ),
          ),

          // Preview placeholder for next locked step
          revealed < steps.length
            ? h('div', { style: { position: 'relative', marginBottom: 12 } },
              h('div', {
                className: 'genui-tabular',
                style: {
                  position: 'absolute',
                  left: -32,
                  top: 8,
                  width: 24,
                  height: 24,
                  borderRadius: '50%',
                  background: COLORS.subtle,
                  color: COLORS.muted,
                  border: `1.5px dashed ${COLORS.border}`,
                  fontSize: 11.5,
                  fontWeight: 600,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                },
              }, String(revealed + 1)),
              h('div', {
                style: {
                  padding: '10px 14px',
                  borderRadius: 'var(--dsw-radius-md, 10px)',
                  border: `1px dashed ${COLORS.border}`,
                  background: COLORS.bg,
                  color: COLORS.muted,
                  fontSize: 12.5,
                },
              }, `待展开步骤：还有 ${steps.length - revealed} 步未显示`),
            )
            : null,
        ),

        revealed >= steps.length && widget.conclusion
          ? h('div', {
            style: {
              padding: '11px 14px',
              borderRadius: 'var(--dsw-radius-md, 10px)',
              background: COLORS.okBg,
              color: COLORS.ok,
              border: `1px solid ${COLORS.okBorder}`,
              fontSize: 13,
              fontWeight: 500,
              marginBottom: 12,
            },
          }, `结论：${widget.conclusion}`)
          : null,

        h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 8 } },
          revealed < steps.length
            ? h('button', {
              type: 'button',
              className: btnClass('primary'),
              style: btnStyle(COLORS, 'primary', false),
              onClick: () => {
                const next = Math.min(steps.length, revealed + 1)
                setRevealed(next)
                persistStep(next, shownCheckpoints)
              },
            }, `展开下一步（${revealed}/${steps.length}）`)
            : null,
          revealed < steps.length
            ? h('button', {
              type: 'button',
              className: btnClass('default'),
              style: btnStyle(COLORS, 'default', false),
              onClick: () => {
                setRevealed(steps.length)
                persistStep(steps.length, shownCheckpoints)
              },
            }, '全部展开')
            : null,
          revealed > 1
            ? h('button', {
              type: 'button',
              className: btnClass('default'),
              style: btnStyle(COLORS, 'default', false),
              onClick: () => {
                setRevealed(1)
                persistStep(1, shownCheckpoints)
              },
            }, '收起重练')
            : null,
        ),
      )
    }

    // =========================================================================
    // Widget 4: Tactile Flip-Card Study Deck + Keyboard Shortcuts (Space / 1-3)
    // =========================================================================
    function FlashcardsView(props) {
      const COLORS = useContext(ThemeContext)
      const widget = props.widget
      const cards = widget.cards || []
      const stageRef = useRef(null)
      const [index, setIndex] = useState(0)
      const [flipped, setFlipped] = useState(false)
      const [showHint, setShowHint] = useState(false)
      const [saving, setSaving] = useState(false)

      const safeIdx = cards.length > 0 ? Math.min(index, cards.length - 1) : 0
      const card = cards[safeIdx]
      const ratingsMap = (widget.progress && widget.progress.ratings) || {}
      const masteredCount = cards.filter(c => ratingsMap[c.id] && ratingsMap[c.id].rating === 'good').length
      const hardCount = cards.filter(c => ratingsMap[c.id] && ratingsMap[c.id].rating === 'hard').length
      const againCount = cards.filter(c => ratingsMap[c.id] && ratingsMap[c.id].rating === 'again').length
      const currentEntry = card ? ratingsMap[card.id] : null

      const handleRate = useCallback((rating) => {
        if (!card || saving) return
        setSaving(true)
        Promise.resolve(props.onSaveProgress({ cardId: card.id, rating }))
          .then(() => {
            setFlipped(false)
            setShowHint(false)
            setIndex(prev => (prev < cards.length - 1 ? prev + 1 : prev))
          })
          .finally(() => setSaving(false))
      }, [card, saving, props, cards.length])

      // Keyboard shortcuts scoped strictly to the active GenUI panel:
      // ignores modifier combos, external modal dialogs, inputs, and combobox/menu controls.
      useEffect(() => {
        const win = hostWindow()
        const doc = typeof document !== 'undefined' ? document : (win && win.document)
        if (!win || typeof win.addEventListener !== 'function' || cards.length === 0) return undefined
        const BLOCKED_ROLES = new Set(['combobox', 'listbox', 'menuitem', 'menu', 'option', 'textbox', 'searchbox', 'spinbutton', 'slider', 'dialog', 'alertdialog'])
        const hasBlockedRole = (node) => {
          let cur = node
          while (cur && cur.nodeType === 1) {
            const role = typeof cur.getAttribute === 'function' ? String(cur.getAttribute('role') || '').toLowerCase() : ''
            if (BLOCKED_ROLES.has(role)) return true
            cur = cur.parentElement
          }
          return false
        }
        const onKeyDown = (event) => {
          if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return
          const panelRoot = stageRef.current && typeof stageRef.current.closest === 'function'
            ? stageRef.current.closest('.genui-root')
            : null
          if (doc && typeof doc.querySelector === 'function') {
            const openDialog = doc.querySelector('[role="dialog"], [role="alertdialog"], [aria-modal="true"]')
            if (openDialog && (!panelRoot || !panelRoot.contains(openDialog))) return
          }
          const active = doc ? doc.activeElement : null
          if (active && active !== doc.body && active !== doc.documentElement) {
            if (panelRoot && !panelRoot.contains(active)) return
            if (hasBlockedRole(active)) return
          }
          const target = event.target
          const tag = target && target.tagName ? String(target.tagName).toUpperCase() : ''
          if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (target && target.isContentEditable)) return
          if (hasBlockedRole(target)) return
          if (event.key === ' ' || event.code === 'Space') {
            if (tag === 'BUTTON' || tag === 'A') return
            event.preventDefault()
            setFlipped(f => !f)
          } else if (flipped && event.key === '1') {
            event.preventDefault()
            handleRate('again')
          } else if (flipped && event.key === '2') {
            event.preventDefault()
            handleRate('hard')
          } else if (flipped && event.key === '3') {
            event.preventDefault()
            handleRate('good')
          } else if (event.key === 'ArrowLeft') {
            setIndex(prev => (prev > 0 ? prev - 1 : prev))
            setFlipped(false)
            setShowHint(false)
          } else if (event.key === 'ArrowRight') {
            setIndex(prev => (prev < cards.length - 1 ? prev + 1 : prev))
            setFlipped(false)
            setShowHint(false)
          }
        }
        win.addEventListener('keydown', onKeyDown)
        return () => {
          if (typeof win.removeEventListener === 'function') win.removeEventListener('keydown', onKeyDown)
        }
      }, [cards.length, flipped, handleRate])

      if (!card) {
        return h('div', { style: { color: COLORS.muted, fontSize: 13 } }, '该卡组为空。')
      }

      const summaryPill = (label, color, bg) => h('span', {
        className: 'genui-tabular',
        style: {
          fontSize: 11.5,
          fontWeight: 600,
          padding: '2px 8px',
          borderRadius: 999,
          color,
          background: bg,
        },
      }, label)

      return h('div', { ref: stageRef, className: 'genui-flashcard-stage', tabIndex: -1, style: { outline: 'none' } },
        // Mastery summary pills + progress bar
        h('div', {
          style: {
            display: 'flex',
            flexWrap: 'wrap',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 8,
            marginBottom: 8,
            fontSize: 12.5,
            color: COLORS.muted,
          },
        },
          h('span', { className: 'genui-tabular' }, `卡片 ${safeIdx + 1} / ${cards.length}${card.tag ? ` · ${card.tag}` : ''}`),
          h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 6 } },
            summaryPill(`已掌握 ${masteredCount} / ${cards.length}`, COLORS.ok, COLORS.okBg),
            hardCount > 0 ? summaryPill(`困难 ${hardCount}`, COLORS.warn, COLORS.warnBg) : null,
            againCount > 0 ? summaryPill(`需重练 ${againCount}`, COLORS.err, COLORS.errBg) : null,
          ),
        ),

        h('div', {
          style: {
            height: 6,
            borderRadius: 999,
            background: COLORS.subtle,
            overflow: 'hidden',
            marginBottom: 12,
          },
        },
          h('div', {
            style: {
              width: `${Math.round((masteredCount / cards.length) * 100)}%`,
              height: '100%',
              background: COLORS.ok,
              transition: 'width 180ms ease',
            },
          }),
        ),

        h('div', {
          role: 'button',
          tabIndex: 0,
          className: 'genui-flip-card',
          'data-flipped': flipped ? 'true' : 'false',
          'aria-label': flipped ? '卡片背面，点击翻回正面' : '卡片正面，点击翻转查看背面',
          onClick: () => setFlipped(!flipped),
          onKeyDown: (event) => {
            if (event.metaKey || event.ctrlKey || event.altKey) return
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault()
              setFlipped(!flipped)
            }
          },
          style: {
            position: 'relative',
            minHeight: 185,
            border: `1.5px solid ${flipped ? COLORS.activeBorder : COLORS.border}`,
            borderTop: `3.5px solid ${flipped ? COLORS.primary : COLORS.border}`,
            borderRadius: 'var(--dsw-radius-lg, 14px)',
            background: flipped ? COLORS.flipBackBg : COLORS.surface,
            padding: '28px 22px',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'center',
            alignItems: 'center',
            textAlign: 'center',
            cursor: 'pointer',
            marginBottom: 12,
            boxShadow: COLORS.elevation,
          },
        },
          h('div', {
            style: {
              fontSize: 11,
              fontWeight: 600,
              padding: '2px 8px',
              borderRadius: 999,
              background: flipped ? COLORS.primaryBg : COLORS.subtle,
              color: flipped ? COLORS.primaryText : COLORS.muted,
              marginBottom: 12,
            },
          }, flipped ? '背面解析（点击或按 Space 翻回）' : '正面提问（点击或按 Space 翻转）'),
          h('div', { style: { fontSize: 15.5, fontWeight: 600, color: COLORS.ink, lineHeight: 1.6, whiteSpace: 'pre-wrap', maxWidth: 560 } },
            flipped ? card.back : card.front,
          ),
          currentEntry
            ? h('div', { className: 'genui-tabular', style: { marginTop: 12, fontSize: 11.5, color: COLORS.muted } },
              `上次自评：${currentEntry.rating} · 复习 ${currentEntry.reviews} 次 · 下次间隔 ${currentEntry.nextIntervalDays} 天`,
            )
            : null,
        ),

        card.hint && !flipped
          ? h('div', { style: { marginBottom: 10 } },
            h('button', {
              type: 'button',
              className: btnClass('default'),
              style: Object.assign(btnStyle(COLORS, 'default', false), { padding: '4px 10px', fontSize: 12 }),
              onClick: () => setShowHint(!showHint),
            }, showHint ? '隐藏提示' : '查看提示'),
            showHint
              ? h('div', { style: { marginTop: 6, padding: '7px 10px', borderRadius: 7, background: COLORS.warnBg, color: COLORS.warn, fontSize: 12.5 } }, card.hint)
              : null,
          )
          : null,

        h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', marginBottom: 10 } },
          h('button', {
            type: 'button',
            className: btnClass('default'),
            style: btnStyle(COLORS, 'default', safeIdx === 0),
            disabled: safeIdx === 0,
            onClick: () => { setIndex(safeIdx - 1); setFlipped(false); setShowHint(false) },
          }, '上一张'),
          h('button', {
            type: 'button',
            className: btnClass('primary'),
            'aria-keyshortcuts': 'Space',
            style: btnStyle(COLORS, 'primary', false),
            onClick: () => setFlipped(!flipped),
          }, flipped ? '翻回正面' : '翻转卡片', h('kbd', { className: 'genui-kbd', 'aria-hidden': 'true', style: { background: 'rgba(255,255,255,0.18)', borderColor: 'rgba(255,255,255,0.28)', color: COLORS.primaryInv } }, 'Space')),
          h('button', {
            type: 'button',
            className: btnClass('default'),
            style: btnStyle(COLORS, 'default', safeIdx >= cards.length - 1),
            disabled: safeIdx >= cards.length - 1,
            onClick: () => { setIndex(safeIdx + 1); setFlipped(false); setShowHint(false) },
          }, '下一张'),
        ),

        flipped
          ? h('div', {
            style: {
              display: 'flex',
              flexWrap: 'wrap',
              gap: 8,
              alignItems: 'center',
              padding: '10px 12px',
              borderRadius: 'var(--dsw-radius-md, 10px)',
              background: COLORS.bg,
              border: `1px solid ${COLORS.border}`,
            },
          },
            h('span', { style: { fontSize: 12.5, color: COLORS.muted } }, '记录本卡掌握度：'),
            h('button', { type: 'button', className: btnClass('default'), 'aria-keyshortcuts': '1', style: btnStyle(COLORS, 'err', saving), disabled: saving, onClick: () => handleRate('again') }, '重来 (again)', h('kbd', { className: 'genui-kbd', 'aria-hidden': 'true' }, '1')),
            h('button', { type: 'button', className: btnClass('default'), 'aria-keyshortcuts': '2', style: btnStyle(COLORS, 'warn', saving), disabled: saving, onClick: () => handleRate('hard') }, '困难 (hard)', h('kbd', { className: 'genui-kbd', 'aria-hidden': 'true' }, '2')),
            h('button', { type: 'button', className: btnClass('default'), 'aria-keyshortcuts': '3', style: btnStyle(COLORS, 'ok', saving), disabled: saving, onClick: () => handleRate('good') }, '掌握 (good)', h('kbd', { className: 'genui-kbd', 'aria-hidden': 'true' }, '3')),
          )
          : null,
      )
    }

    // =========================================================================
    // Main 3-Tab GenUI Panel
    // =========================================================================
    function GenUiPanel() {
      useGenUiStyles()
      const isDark = useDarkMode()
      const isCompact = useCompactLayout()
      const COLORS = isDark ? DARK_COLORS : LIGHT_COLORS

      const [workspaces, setWorkspaces] = useState([])
      const [workspaceId, setWorkspaceId] = useState('')
      const [wsLoaded, setWsLoaded] = useState(false)
      const [activeTab, setActiveTab] = useState('canvas')

      const [widgets, setWidgets] = useState([])
      const [kindFilter, setKindFilter] = useState('all')
      const [selectedPath, setSelectedPath] = useState('')
      const selectedPathRef = useRef('')
      selectedPathRef.current = selectedPath
      const [refreshTick, setRefreshTick] = useState(0)
      const [activeRevision, setActiveRevision] = useState('0')
      const widgetsReqSeqRef = useRef(0)
      const widgetsAbortRef = useRef(null)
      const [activeWidget, setActiveWidget] = useState(null)
      const [activeErrors, setActiveErrors] = useState([])
      const [examples, setExamples] = useState([])
      const [skills, setSkills] = useState([])

      const [notice, setNotice] = useState(null)
      const [loadingList, setLoadingList] = useState(false)
      const [exportingPath, setExportingPath] = useState('')
      const [validateInput, setValidateInput] = useState('')
      const [validateReport, setValidateReport] = useState(null)

      const withWs = useCallback((urlPath) => {
        if (!workspaceId) return urlPath
        const sep = urlPath.indexOf('?') >= 0 ? '&' : '?'
        return `${urlPath}${sep}workspace=${encodeURIComponent(workspaceId)}`
      }, [workspaceId])

      useEffect(() => {
        return () => {
          if (widgetsAbortRef.current && typeof widgetsAbortRef.current.abort === 'function') {
            widgetsAbortRef.current.abort()
          }
        }
      }, [])

      useEffect(() => {
        let alive = true
        fetch('/api/genui/workspaces')
          .then(res => (res.ok ? res.json() : { workspaces: [] }))
          .then(data => {
            if (!alive) return
            const list = Array.isArray(data.workspaces) ? data.workspaces : []
            setWorkspaces(list)
            if (list.length === 1) setWorkspaceId(list[0].id)
            setWsLoaded(true)
          })
          .catch(() => { if (alive) setWsLoaded(true) })

        fetch('/api/genui/examples')
          .then(res => (res.ok ? res.json() : { examples: [] }))
          .then(data => { if (alive && Array.isArray(data.examples)) setExamples(data.examples) })
          .catch(() => {})

        fetch('/api/genui/skills')
          .then(res => (res.ok ? res.json() : { skills: [] }))
          .then(data => { if (alive && Array.isArray(data.skills)) setSkills(data.skills) })
          .catch(() => {})

        return () => { alive = false }
      }, [])

      const loadWidgets = useCallback((preferPath, reloadActive) => {
        if (!wsLoaded) return
        if (workspaces.length > 1 && !workspaceId) return
        if (widgetsAbortRef.current && typeof widgetsAbortRef.current.abort === 'function') {
          widgetsAbortRef.current.abort()
        }
        const controller = typeof AbortController === 'function' ? new AbortController() : null
        widgetsAbortRef.current = controller
        const reqSeq = ++widgetsReqSeqRef.current
        setLoadingList(true)
        const fetchOpts = controller ? { signal: controller.signal } : undefined
        fetch(withWs('/api/genui/widgets'), fetchOpts)
          .then(res => res.json())
          .then(data => {
            if (reqSeq !== widgetsReqSeqRef.current) return
            if (data.error) {
              setNotice({ tone: 'err', text: data.error })
              setWidgets([])
              return
            }
            const list = Array.isArray(data.widgets) ? data.widgets : []
            setWidgets(list)
            const curSelected = selectedPathRef.current
            const nextPath = preferPath && list.some(item => item.path === preferPath)
              ? preferPath
              : curSelected && list.some(item => item.path === curSelected)
                ? curSelected
                : list.length > 0
                  ? list[0].path
                  : ''
            setSelectedPath(nextPath)
            if (reloadActive && nextPath) setRefreshTick(t => t + 1)
          })
          .catch(error => {
            if (reqSeq !== widgetsReqSeqRef.current) return
            if (error && error.name === 'AbortError') return
            setNotice({ tone: 'err', text: `加载教具列表失败：${String(error)}` })
          })
          .finally(() => {
            if (reqSeq === widgetsReqSeqRef.current) setLoadingList(false)
          })
      }, [wsLoaded, workspaces.length, workspaceId, withWs])

      useEffect(() => {
        loadWidgets()
      }, [wsLoaded, workspaceId, loadWidgets])

      useEffect(() => {
        if (!selectedPath) {
          setActiveWidget(null)
          setActiveErrors([])
          return undefined
        }
        let alive = true
        const controller = typeof AbortController === 'function' ? new AbortController() : null
        const fetchOpts = controller ? { signal: controller.signal } : undefined
        fetch(withWs(`/api/genui/widget?path=${encodeURIComponent(selectedPath)}`), fetchOpts)
          .then(res => res.json())
          .then(data => {
            if (!alive) return
            if (data.valid && data.widget) {
              const rev = data.revision !== undefined && data.revision !== null
                ? String(data.revision)
                : String(data.widget.updatedAt || refreshTick)
              setActiveRevision(rev)
              setActiveWidget(data.widget)
              setActiveErrors([])
            } else {
              setActiveWidget(null)
              setActiveErrors(Array.isArray(data.errors) ? data.errors : [{ path: '', message: data.error || '教具校验失败' }])
            }
          })
          .catch(error => {
            if (!alive || (error && error.name === 'AbortError')) return
            setActiveWidget(null)
            setActiveErrors([{ path: '', message: String(error) }])
          })
        return () => {
          alive = false
          if (controller && typeof controller.abort === 'function') controller.abort()
        }
      }, [selectedPath, withWs, refreshTick])

      const handleSaveProgress = (payload) => {
        const reqPath = selectedPathRef.current
        if (!reqPath) return Promise.resolve()
        return fetch(withWs('/api/genui/progress'), {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(Object.assign({ path: reqPath }, payload)),
        })
          .then(res => res.json())
          .then(data => {
            if (data.error) {
              setNotice({ tone: 'err', text: data.error })
              return
            }
            if (data.widget && selectedPathRef.current === reqPath) setActiveWidget(data.widget)
            setWidgets(prev => prev.map(row => (
              row.path === reqPath
                ? Object.assign({}, row, { progressSummary: data.progressSummary || row.progressSummary })
                : row
            )))
            setNotice({ tone: 'ok', text: `✓ 已保存学习进度：${data.progressSummary || '完成'}` })
          })
          .catch(error => setNotice({ tone: 'err', text: `保存进度失败：${String(error)}` }))
      }

      const handleExportHtml = (targetPath) => {
        setExportingPath(targetPath)
        fetch(withWs('/api/genui/export'), {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ path: targetPath }),
        })
          .then(res => res.json())
          .then(data => {
            if (data.error) {
              setNotice({ tone: 'err', text: data.error })
            } else {
              setNotice({ tone: 'ok', text: `✓ 已导出离线交互讲义：${data.output}（${formatBytes(data.sizeBytes)}）` })
            }
          })
          .catch(error => setNotice({ tone: 'err', text: `导出失败：${String(error)}` }))
          .finally(() => setExportingPath(''))
      }

      const handleSeedExample = (exampleId) => {
        fetch(withWs('/api/genui/seed-example'), {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ id: exampleId }),
        })
          .then(res => res.json())
          .then(data => {
            if (data.error) {
              setNotice({ tone: 'err', text: data.error })
              return
            }
            setNotice({ tone: 'ok', text: `✓ 已导入示例教具到工作区：${data.path}` })
            loadWidgets(data.path, true)
          })
          .catch(error => setNotice({ tone: 'err', text: `导入示例失败：${String(error)}` }))
      }

      const handleValidateManual = () => {
        if (!validateInput.trim()) {
          setValidateReport({ valid: false, errors: [{ path: '', message: '请先粘贴 .genui.json 内容' }], warnings: [] })
          return
        }
        fetch(withWs('/api/genui/validate'), {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ widget: validateInput }),
        })
          .then(res => res.json())
          .then(data => setValidateReport(data))
          .catch(error => setValidateReport({ valid: false, errors: [{ path: '', message: String(error) }], warnings: [] }))
      }

      const filteredWidgets = useMemo(() => {
        if (kindFilter === 'all') return widgets
        return widgets.filter(w => w.kind === kindFilter)
      }, [widgets, kindFilter])

      const tabButton = (id, label) => {
        const active = activeTab === id
        return h('button', {
          type: 'button',
          role: 'tab',
          'aria-selected': active,
          onClick: () => setActiveTab(id),
          style: {
            padding: isCompact ? '6px 10px' : '6px 13px',
            borderRadius: 7,
            border: 'none',
            cursor: 'pointer',
            fontSize: isCompact ? 12.5 : 13,
            fontWeight: active ? 600 : 500,
            background: active ? COLORS.primaryBtn : 'transparent',
            color: active ? COLORS.primaryInv : COLORS.muted,
            transition: 'background-color 140ms ease, color 140ms ease',
          },
        }, label)
      }

      const needsWorkspaceSelection = workspaces.length > 1 && !workspaceId
      const selectedWorkspace = workspaces.find(ws => ws.id === workspaceId) || null
      const widgetViewKey = activeWidget ? `${selectedPath}::${activeWidget.id}::${activeRevision}` : ''

      return h(ThemeContext.Provider, { value: COLORS },
        h('div', {
          className: 'genui-root',
          'data-genui-theme': COLORS.isDark ? 'dark' : 'light',
          style: {
            height: '100%',
            overflowY: 'auto',
            padding: isCompact ? '8px 10px' : 16,
            boxSizing: 'border-box',
            '--genui-bg-fallback': COLORS.bgFallback,
            '--genui-surface-fallback': COLORS.surfaceFallback,
            '--genui-subtle-fallback': COLORS.subtleFallback,
            '--genui-border-fallback': COLORS.borderFallback,
            '--genui-border-hover-fallback': COLORS.borderHoverFallback,
            '--genui-ink-fallback': COLORS.inkFallback,
            '--genui-muted-fallback': COLORS.mutedFallback,
            '--genui-active-tint-fallback': COLORS.activeTintFallback,
          },
        },
        // Header Bar with inline non-layout-shifting status pill
        h('div', {
          style: {
            display: 'flex',
            flexWrap: 'wrap',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: isCompact ? 6 : 10,
            padding: isCompact ? '7px 11px' : '11px 16px',
            borderRadius: 'var(--dsw-radius-lg, 14px)',
            background: COLORS.surface,
            border: `1px solid ${COLORS.border}`,
            boxShadow: COLORS.elevation,
            marginBottom: isCompact ? 8 : 12,
          },
        },
          h('div', { style: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: isCompact ? 8 : 10, minWidth: 0 } },
            h('div', null,
              h('div', { style: { fontSize: isCompact ? 14.5 : 15.5, fontWeight: 700, color: COLORS.ink, letterSpacing: '-0.01em' } }, '活页 交互教具（GenUI）'),
              isCompact ? null : h('div', { style: { fontSize: 11.5, color: COLORS.muted, marginTop: 2 } }, '声明式 JSON 交互画板 · 零 eval 数学解析 · 离线 HTML 讲义导出'),
            ),
            notice
              ? h('span', {
                role: 'status',
                'data-testid': 'genui-status-pill',
                title: notice.text,
                style: {
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  maxWidth: isCompact ? 220 : 380,
                  padding: '3px 10px',
                  borderRadius: 999,
                  fontSize: 11.5,
                  fontWeight: 600,
                  background: notice.tone === 'ok' ? COLORS.okBg : COLORS.errBg,
                  color: notice.tone === 'ok' ? COLORS.ok : COLORS.err,
                  border: `1px solid ${notice.tone === 'ok' ? COLORS.okBorder : COLORS.errBorder}`,
                },
              },
                h('span', { style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, notice.text),
                h('button', {
                  type: 'button',
                  'aria-label': '关闭提示',
                  onClick: () => setNotice(null),
                  style: {
                    border: 'none',
                    background: 'transparent',
                    color: 'inherit',
                    cursor: 'pointer',
                    padding: 0,
                    fontSize: 12,
                    lineHeight: 1,
                    opacity: 0.75,
                  },
                }, '×'),
              )
              : null,
          ),

          h('div', { style: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 } },
            workspaces.length > 1
              ? h('select', {
                className: 'genui-ws-select',
                'aria-label': '选择工作区',
                title: selectedWorkspace ? selectedWorkspace.path : '请选择工作区',
                value: workspaceId,
                onChange: (event) => setWorkspaceId(event.target.value),
              },
                h('option', { value: '' }, '选择工作区…'),
                ...workspaces.map(ws => h('option', { key: ws.id, value: ws.id, title: ws.path }, workspaceBasename(ws.path))),
              )
              : null,
            h('div', {
              role: 'tablist',
              'aria-label': '活页功能页签',
              style: { display: 'inline-flex', gap: 3, background: COLORS.subtle, padding: 3, borderRadius: 9, border: `1px solid ${COLORS.border}` },
            },
              tabButton('canvas', '交互画板'),
              tabButton('export', '导出与校验'),
              tabButton('skills', '技能'),
            ),
            h('button', {
              type: 'button',
              className: btnClass('default'),
              style: Object.assign(btnStyle(COLORS, 'default', loadingList), isCompact ? { padding: '5px 9px', fontSize: 12 } : {}),
              onClick: () => loadWidgets(undefined, true),
            }, loadingList ? '刷新中' : '刷新'),
          ),
        ),

        needsWorkspaceSelection
          ? h('div', {
            role: 'status',
            style: {
              padding: '9px 12px',
              borderRadius: 'var(--dsw-radius-md, 10px)',
              marginBottom: isCompact ? 8 : 12,
              fontSize: 12.5,
              background: COLORS.warnBg,
              color: COLORS.warn,
              border: `1px solid ${COLORS.warnBorder}`,
            },
          }, '当前已打开多个工作区，请先在右上角选择要浏览的工作区；活页 GenUI 不会默认读写未选中的目录。')
          : null,

        // =====================================================================
        // TAB 1: 交互画板
        // =====================================================================
        activeTab === 'canvas'
          ? h('div', { style: { display: 'grid', gridTemplateColumns: isCompact ? 'minmax(204px, 214px) 1fr' : 'minmax(228px, 248px) 1fr', gap: isCompact ? 8 : 14, alignItems: 'start' } },
            // Left Widget List
            h('div', {
              style: {
                border: `1px solid ${COLORS.border}`,
                borderRadius: 'var(--dsw-radius-lg, 14px)',
                background: COLORS.surface,
                boxShadow: COLORS.elevation,
                padding: isCompact ? '9px 8px' : '11px 10px',
              },
            },
              h('div', { className: 'genui-tabular', style: { fontSize: 12.5, fontWeight: 600, marginBottom: 7, color: COLORS.ink } }, `工作区教具（${widgets.length}）`),
              h('div', { 'data-testid': 'genui-filter-row', style: { display: 'flex', flexWrap: 'nowrap', gap: 3, marginBottom: 9 } },
                ...['all', 'plotter', 'quiz', 'walkthrough', 'flashcards'].map(k => {
                  const active = kindFilter === k
                  const label = k === 'all' ? '全部' : kindMeta(COLORS, k).short
                  return h('button', {
                    key: k,
                    type: 'button',
                    onClick: () => setKindFilter(k),
                    style: {
                      flex: '1 1 auto',
                      padding: isCompact ? '3px 4px' : '3px 5px',
                      borderRadius: 999,
                      border: `1px solid ${active ? COLORS.activeBorder : COLORS.border}`,
                      background: active ? COLORS.primaryBg : COLORS.surface,
                      color: active ? COLORS.primaryText : COLORS.muted,
                      fontSize: 11,
                      fontWeight: active ? 600 : 400,
                      whiteSpace: 'nowrap',
                      textAlign: 'center',
                      cursor: 'pointer',
                    },
                  }, label)
                }),
              ),
              filteredWidgets.length === 0
                ? h('div', { style: { fontSize: 12, color: COLORS.muted, padding: '8px 0' } }, '当前工作区暂无匹配的 .genui.json 教具。')
                : h('div', { style: { display: 'flex', flexDirection: 'column', gap: isCompact ? 5 : 6 } },
                  ...filteredWidgets.map(item => {
                    const selected = item.path === selectedPath
                    return h('button', {
                      key: item.path,
                      type: 'button',
                      className: 'genui-widget-card',
                      'data-selected': selected ? 'true' : 'false',
                      onClick: () => setSelectedPath(item.path),
                    },
                      h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, marginBottom: 4 } },
                        item.valid && item.kind
                          ? h('span', { style: badgeStyle(COLORS, item.kind) }, kindMeta(COLORS, item.kind).label)
                          : h('span', { style: { fontSize: 11, color: COLORS.err, fontWeight: 600 } }, '格式错误'),
                        item.itemCount !== undefined
                          ? h('span', { className: 'genui-tabular', style: { fontSize: 11, color: COLORS.muted } }, `${item.itemCount} 项`)
                          : null,
                      ),
                      h('div', { style: { fontSize: 13, fontWeight: 600, color: COLORS.ink, marginBottom: 2, lineHeight: 1.35 } }, item.title || item.path),
                      h('div', { className: 'genui-tabular', style: { fontSize: 11, color: COLORS.muted, wordBreak: 'break-all' } }, item.progressSummary || item.path),
                    )
                  }),
                ),

              examples.length > 0
                ? h('div', { style: { marginTop: 10, paddingTop: 9, borderTop: `1px solid ${COLORS.border}` } },
                  h('div', { style: { fontSize: 11.5, fontWeight: 600, color: COLORS.muted, marginBottom: 6 } }, '快速导入内置示例'),
                  h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 5 } },
                    ...examples.map(ex =>
                      h('button', {
                        key: ex.id,
                        type: 'button',
                        className: btnClass('default'),
                        onClick: () => handleSeedExample(ex.id),
                        style: Object.assign(btnStyle(COLORS, 'default', false), { padding: '3px 7px', fontSize: 11 }),
                      }, `+ ${kindMeta(COLORS, ex.kind).short}`),
                    ),
                  ),
                )
                : null,
            ),

            // Right Interactive Stage
            h('div', {
              style: {
                border: `1px solid ${COLORS.border}`,
                borderRadius: 'var(--dsw-radius-lg, 14px)',
                background: COLORS.surface,
                boxShadow: COLORS.elevation,
                padding: isCompact ? '9px 11px' : 16,
                minHeight: isCompact ? 320 : 360,
                minWidth: 0,
              },
            },
              activeWidget
                ? h('div', null,
                  h('div', {
                    style: {
                      display: 'flex',
                      flexWrap: 'wrap',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: isCompact ? 6 : 10,
                      paddingBottom: isCompact ? 7 : 12,
                      marginBottom: isCompact ? 8 : 14,
                      borderBottom: `1px solid ${COLORS.border}`,
                    },
                  },
                    h('div', { style: { minWidth: 0, flex: '1 1 240px' } },
                      h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center', marginBottom: isCompact ? 2 : 5 } },
                        h('span', { style: badgeStyle(COLORS, activeWidget.kind) }, kindMeta(COLORS, activeWidget.kind).label),
                        activeWidget.subject ? h('span', { style: { fontSize: 11, color: COLORS.muted, background: COLORS.subtle, padding: '1px 7px', borderRadius: 999 } }, activeWidget.subject) : null,
                        isCompact
                          ? null
                          : h('code', { className: 'genui-code', style: { fontSize: 11, color: COLORS.tertiary } }, selectedPath),
                      ),
                      h('div', { style: { fontSize: isCompact ? 14.5 : 16.5, fontWeight: 700, color: COLORS.ink, letterSpacing: '-0.01em' } }, activeWidget.title),
                      activeWidget.description && !isCompact
                        ? h('div', { style: { fontSize: 12.5, color: COLORS.muted, marginTop: 3 } }, activeWidget.description)
                        : null,
                    ),
                    h('button', {
                      type: 'button',
                      className: btnClass('default'),
                      style: Object.assign(btnStyle(COLORS, 'default', exportingPath === selectedPath), isCompact ? { padding: '4px 9px', fontSize: 12 } : {}),
                      disabled: exportingPath === selectedPath,
                      onClick: () => handleExportHtml(selectedPath),
                    }, exportingPath === selectedPath ? '导出中...' : '导出离线 HTML'),
                  ),
                  activeWidget.kind === 'plotter' ? h(PlotterView, { key: widgetViewKey, widget: activeWidget, compact: isCompact, onSaveProgress: handleSaveProgress }) : null,
                  activeWidget.kind === 'quiz' ? h(QuizView, { key: widgetViewKey, widget: activeWidget, onSaveProgress: handleSaveProgress }) : null,
                  activeWidget.kind === 'walkthrough' ? h(WalkthroughView, { key: widgetViewKey, widget: activeWidget, onSaveProgress: handleSaveProgress }) : null,
                  activeWidget.kind === 'flashcards' ? h(FlashcardsView, { key: widgetViewKey, widget: activeWidget, onSaveProgress: handleSaveProgress }) : null,
                )
                : activeErrors.length > 0
                  ? h('div', { style: { padding: 12, borderRadius: 9, background: COLORS.errBg, color: COLORS.err, border: `1px solid ${COLORS.errBorder}` } },
                    h('div', { style: { fontWeight: 600, marginBottom: 6 } }, `教具 ${selectedPath} 未通过 Schema 校验：`),
                    ...activeErrors.map((err, i) => h('div', { key: i, style: { fontSize: 12.5 } }, `- ${err.path ? `${err.path}: ` : ''}${err.message}`)),
                  )
                  : h('div', { style: { textAlign: 'center', padding: '56px 20px', color: COLORS.muted } },
                    h('div', { style: { fontSize: 14, fontWeight: 600, color: COLORS.ink, marginBottom: 6 } }, '尚未选择教具'),
                    h('div', { style: { fontSize: 12.5 } }, '可在对话中让助手通过 genui_create_widget 生成交互教具，或点击左侧「快速导入内置示例」立即体验。'),
                  ),
            ),
          )
          : null,

        // =====================================================================
        // TAB 2: 导出与校验
        // =====================================================================
        activeTab === 'export'
          ? h('div', { style: { display: 'flex', flexDirection: 'column', gap: 14 } },
            h('div', {
              style: {
                border: `1px solid ${COLORS.border}`,
                borderRadius: 'var(--dsw-radius-lg, 14px)',
                background: COLORS.surface,
                boxShadow: COLORS.elevation,
                padding: 16,
              },
            },
              h('div', { style: { fontSize: 14, fontWeight: 700, marginBottom: 10 } }, '工作区教具清单与一键离线导出'),
              widgets.length === 0
                ? h('div', { style: { fontSize: 13, color: COLORS.muted } }, '工作区暂无 .genui.json 文件。')
                : h('div', { style: { display: 'flex', flexDirection: 'column', gap: 8 } },
                  ...widgets.map(item =>
                    h('div', {
                      key: item.path,
                      style: {
                        display: 'flex',
                        flexWrap: 'wrap',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: 10,
                        padding: '10px 12px',
                        borderRadius: 'var(--dsw-radius-md, 10px)',
                        border: `1px solid ${item.valid ? COLORS.border : COLORS.errBorder}`,
                        background: item.valid ? COLORS.bg : COLORS.errBg,
                      },
                    },
                      h('div', null,
                        h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center', marginBottom: 3 } },
                          item.valid
                            ? h('span', { style: { fontSize: 11, fontWeight: 600, padding: '2px 7px', borderRadius: 999, background: COLORS.okBg, color: COLORS.ok } }, '校验通过')
                            : h('span', { style: { fontSize: 11, fontWeight: 600, padding: '2px 7px', borderRadius: 999, background: COLORS.errBg, color: COLORS.err } }, `错误 ${item.errorCount}`),
                          item.kind ? h('span', { style: badgeStyle(COLORS, item.kind) }, kindMeta(COLORS, item.kind).label) : null,
                          h('strong', { style: { fontSize: 13 } }, item.title || item.path),
                        ),
                        h('div', { className: 'genui-tabular', style: { fontSize: 11.5, color: COLORS.muted } },
                          `${item.path} · ${item.sizeBytes} B · ${item.progressSummary || (item.errors && item.errors[0] ? item.errors[0].message : '')}`,
                        ),
                      ),
                      h('div', { style: { display: 'flex', gap: 6 } },
                        item.valid
                          ? h('button', {
                            type: 'button',
                            className: btnClass('default'),
                            style: btnStyle(COLORS, 'default', false),
                            onClick: () => { setSelectedPath(item.path); setActiveTab('canvas') },
                          }, '打开画板')
                          : null,
                        item.valid
                          ? h('button', {
                            type: 'button',
                            className: btnClass('primary'),
                            style: btnStyle(COLORS, 'primary', exportingPath === item.path),
                            disabled: exportingPath === item.path,
                            onClick: () => handleExportHtml(item.path),
                          }, exportingPath === item.path ? '导出中...' : '导出离线 HTML')
                          : null,
                      ),
                    ),
                  ),
                ),
            ),

            h('div', {
              style: {
                border: `1px solid ${COLORS.border}`,
                borderRadius: 'var(--dsw-radius-lg, 14px)',
                background: COLORS.surface,
                boxShadow: COLORS.elevation,
                padding: 16,
              },
            },
              h('div', { style: { fontSize: 14, fontWeight: 700, marginBottom: 6 } }, 'Schema 与安全表达式离线校验器'),
              h('div', { style: { fontSize: 12, color: COLORS.muted, marginBottom: 8 } }, '粘贴任意 .genui.json 文本，即时验证四类 Schema 约束、禁用代码字段检查及无 eval 数学表达式语法。'),
              h('textarea', {
                'aria-label': '待校验的 GenUI JSON',
                className: 'genui-code',
                rows: 6,
                value: validateInput,
                onChange: (event) => setValidateInput(event.target.value),
                placeholder: '{"schemaVersion":"1.0","id":"demo","kind":"plotter",...}',
                style: {
                  width: '100%',
                  boxSizing: 'border-box',
                  fontSize: 12,
                  padding: 10,
                  borderRadius: 9,
                  border: `1px solid ${COLORS.border}`,
                  background: COLORS.bg,
                  color: COLORS.ink,
                  marginBottom: 8,
                },
              }),
              h('button', { type: 'button', className: btnClass('primary'), style: btnStyle(COLORS, 'primary', false), onClick: handleValidateManual }, '运行 Schema 校验'),
              validateReport
                ? h('div', {
                  style: {
                    marginTop: 10,
                    padding: '10px 12px',
                    borderRadius: 9,
                    background: validateReport.valid ? COLORS.okBg : COLORS.errBg,
                    border: `1px solid ${validateReport.valid ? COLORS.okBorder : COLORS.errBorder}`,
                    color: validateReport.valid ? COLORS.ok : COLORS.err,
                    fontSize: 12.5,
                  },
                },
                  validateReport.valid
                    ? `校验通过：${validateReport.kind}「${validateReport.title}」（${validateReport.itemCount} 项）`
                    : h('div', null,
                      h('div', { style: { fontWeight: 600, marginBottom: 4 } }, `发现 ${(validateReport.errors || []).length} 项校验错误：`),
                      ...(validateReport.errors || []).map((e, i) => h('div', { key: i }, `- ${e.path ? `${e.path}: ` : ''}${e.message}`)),
                    ),
                )
                : null,
            ),
          )
          : null,

        // =====================================================================
        // TAB 3: 技能
        // =====================================================================
        activeTab === 'skills'
          ? h('div', {
            style: {
              border: `1px solid ${COLORS.border}`,
              borderRadius: 'var(--dsw-radius-lg, 14px)',
              background: COLORS.surface,
              boxShadow: COLORS.elevation,
              padding: 16,
            },
          },
            h('div', { style: { fontSize: 14, fontWeight: 700, marginBottom: 10 } }, '随包原创技能（Bundled Skills）'),
            skills.length === 0
              ? h('div', { style: { fontSize: 13, color: COLORS.muted } }, '未读取到随包技能目录。')
              : h('div', { style: { display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 14 } },
                ...skills.map(skill =>
                  h('div', {
                    key: skill.name,
                    style: { padding: 12, borderRadius: 'var(--dsw-radius-md, 10px)', border: `1px solid ${COLORS.border}`, background: COLORS.bg },
                  },
                    h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 } },
                      h('strong', { style: { fontSize: 13.5, color: COLORS.primary } }, skill.name),
                      h('span', { style: { fontSize: 11, color: COLORS.muted, background: COLORS.surface, border: `1px solid ${COLORS.border}`, padding: '1px 7px', borderRadius: 999 } }, skill.provider || 'genui-bundled'),
                    ),
                    h('div', { style: { fontSize: 12.5, color: COLORS.ink, marginBottom: 4 } }, skill.description),
                    skill.whenToUse ? h('div', { style: { fontSize: 12, color: COLORS.muted } }, `适用时机：${skill.whenToUse}`) : null,
                  ),
                ),
              ),
            h('div', { style: { fontSize: 13, fontWeight: 600, marginBottom: 6 } }, '对话触发示例'),
            h('ul', { style: { margin: 0, paddingLeft: 18, fontSize: 12.5, color: COLORS.muted, lineHeight: 1.75 } },
              h('li', null, '「帮我做一个阻尼简谐振动的参数交互画板，带振幅、阻尼与频率滑块，并保存为工作区 .genui.json」'),
              h('li', null, '「把柯西-施瓦茨不等式的证明拆成 4 步可展开推导卡，中间加 2 个自检题」'),
              h('li', null, '「围绕线性代数特征值出 3 道随堂测验卡（单选+多选+简答），再导出成离线 HTML 讲义」'),
            ),
          )
          : null,
        ),
      )
    }

    function apply(ctx) {
      ctx.effect(() => ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
        name: 'sidebar.panellist',
        id: PANEL_ID,
        order: 86,
        label: '活页 交互教具',
      }, GenUiIcon)), 'genui: sidebar entry')

      ctx.effect(() => ctx.slots.inject('main', () => ctx.slots.register({
        name: 'main',
        key: PANEL_ID,
      }, GenUiPanel)), 'genui: main panel')
    }

    exports.apply = apply
    exports.inject = ['slots']
    return module.exports
  },
})
