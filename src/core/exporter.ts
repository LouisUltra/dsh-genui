/**
 * Self-contained, zero-dependency offline HTML handout compiler for GenUI widgets.
 *
 * Security invariants:
 *   - ZERO dynamic code execution and ZERO raw HTML string sinks.
 *   - ZERO external network fetches, fonts, CDNs, or remote scripts (enforced by CSP meta tag).
 *   - Strict HTML text/attribute escaping (`escapeHtml`) on every interpolated metadata field.
 *   - Strict JSON-in-script escaping (`escapeJsonForScriptTag`: `<`, `>`, `&`, `\u2028`, `\u2029`)
 *     so malicious strings such as `</script><img src=x onerror=alert(1)>` can never break out.
 *   - Embedded pure-DOM runtime uses only `createElement`, `createElementNS`, `textContent`,
 *     and a recursive-descent safe math parser so exported handouts remain live and interactive offline.
 *
 * @module @louisultra/dsh-genui/core
 */
import type { GenUiWidget, WidgetKind } from './schema.ts'

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/**
 * Safely serialize JSON for embedding inside `<script type="application/json">`.
 * Escapes `<`, `>`, `&`, and Unicode line/paragraph separators so closing tags
 * (`</script>`) and HTML comment openers (`<!--`) can never break out of the block.
 */
export function escapeJsonForScriptTag(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029')
}

const KIND_LABELS: Readonly<Record<WidgetKind, string>> = {
  quiz: '交互测验卡',
  plotter: '参数函数画板',
  walkthrough: '推导步进卡',
  flashcards: '间隔记忆卡',
}

const HANDOUT_CSS = `
:root {
  color-scheme: light;
  --bg: #f6f8fa;
  --paper: #ffffff;
  --ink: #1f2328;
  --muted: #57606a;
  --border: #d0d7de;
  --accent: #0969da;
  --accent-soft: #ddf4ff;
  --ok: #1a7f37;
  --ok-soft: #dafbe1;
  --warn: #9a6700;
  --warn-soft: #fff8c5;
  --err: #cf222e;
  --err-soft: #ffebe9;
}
* { box-sizing: border-box; }
body {
  margin: 0;
  padding: 28px 16px 48px;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Noto Sans SC", sans-serif;
  background: var(--bg);
  color: var(--ink);
  line-height: 1.6;
}
.sheet {
  max-width: 820px;
  margin: 0 auto;
  background: var(--paper);
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 28px 30px;
  box-shadow: 0 2px 10px rgba(31, 35, 40, 0.05);
}
.header {
  border-bottom: 1px solid var(--border);
  padding-bottom: 16px;
  margin-bottom: 20px;
}
.meta-row {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
  margin-bottom: 8px;
}
.badge {
  display: inline-block;
  padding: 2px 10px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 600;
  background: var(--accent-soft);
  color: var(--accent);
}
.badge-muted {
  background: #eaeef2;
  color: var(--muted);
}
h1 { margin: 0 0 6px; font-size: 22px; line-height: 1.3; }
.desc { margin: 0; color: var(--muted); font-size: 14px; }
.card {
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 16px 18px;
  margin-bottom: 14px;
  background: #fff;
}
.btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  border: 1px solid var(--border);
  background: #f6f8fa;
  color: var(--ink);
  padding: 7px 14px;
  border-radius: 8px;
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
}
.btn:hover { background: #eaeef2; }
.btn-primary { background: var(--accent); border-color: var(--accent); color: #fff; }
.btn-primary:hover { background: #0550ae; }
.btn-ok { background: var(--ok-soft); border-color: #82e596; color: var(--ok); }
.btn-warn { background: var(--warn-soft); border-color: #eed17a; color: var(--warn); }
.btn-err { background: var(--err-soft); border-color: #ffaba8; color: var(--err); }
.controls { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 12px; align-items: center; }
.slider-row {
  display: grid;
  grid-template-columns: 160px 1fr 84px;
  gap: 12px;
  align-items: center;
  margin-bottom: 10px;
  font-size: 13px;
}
.formula {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  background: #f6f8fa;
  border-left: 3px solid var(--accent);
  padding: 10px 12px;
  border-radius: 6px;
  margin: 10px 0;
  white-space: pre-wrap;
  font-size: 13px;
}
.note {
  font-size: 13px;
  color: var(--muted);
  background: #fff8c5;
  padding: 8px 12px;
  border-radius: 6px;
  margin-top: 8px;
}
.option-row {
  display: flex;
  gap: 8px;
  align-items: flex-start;
  padding: 6px 8px;
  border-radius: 6px;
  cursor: pointer;
}
.option-row:hover { background: #f6f8fa; }
.text-input {
  width: 100%;
  max-width: 380px;
  padding: 8px 10px;
  border: 1px solid var(--border);
  border-radius: 8px;
  font-size: 14px;
}
.feedback-ok { margin-top: 10px; padding: 10px 12px; border-radius: 8px; background: var(--ok-soft); color: var(--ok); font-size: 13px; }
.feedback-err { margin-top: 10px; padding: 10px 12px; border-radius: 8px; background: var(--err-soft); color: var(--err); font-size: 13px; }
.flip-stage {
  min-height: 170px;
  display: flex;
  flex-direction: column;
  justify-content: center;
  align-items: center;
  text-align: center;
  padding: 26px;
  border: 1px solid var(--border);
  border-radius: 12px;
  background: #fbfcfd;
  cursor: pointer;
}
.legend { display: flex; flex-wrap: wrap; gap: 14px; margin-top: 10px; font-size: 12px; color: var(--muted); }
.legend-dot { display: inline-block; width: 12px; height: 3px; vertical-align: middle; margin-right: 6px; border-radius: 2px; }
.footer {
  margin-top: 24px;
  padding-top: 14px;
  border-top: 1px solid var(--border);
  font-size: 12px;
  color: var(--muted);
  display: flex;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
}
`.trim()

/**
 * Pure-DOM, zero-eval, zero-innerHTML client script embedded in exported `.html` handouts.
 * Contains a minimal recursive-descent safe math evaluator matching `src/core/expr.ts`.
 */
const HANDOUT_RUNTIME_JS = `
(function () {
  'use strict';
  var SVG_NS = 'http://www.w3.org/2000/svg';
  var dataEl = document.getElementById('genui-data');
  var mount = document.getElementById('genui-app');
  if (!dataEl || !mount) return;
  var widget;
  try {
    widget = JSON.parse(dataEl.textContent || '{}');
  } catch (err) {
    mount.textContent = '无法解析教具数据。';
    return;
  }

  function clearNode(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    if (attrs) {
      var keys = Object.keys(attrs);
      for (var i = 0; i < keys.length; i++) {
        var k = keys[i];
        var v = attrs[k];
        if (v === undefined || v === null) continue;
        if (k === 'className') node.className = String(v);
        else if (k === 'textContent') node.textContent = String(v);
        else if (k.indexOf('on') === 0 && typeof v === 'function') node.addEventListener(k.slice(2).toLowerCase(), v);
        else if (k === 'checked' || k === 'disabled' || k === 'value') node[k] = v;
        else node.setAttribute(k, String(v));
      }
    }
    if (children) {
      for (var j = 0; j < children.length; j++) {
        var c = children[j];
        if (c === null || c === undefined || c === false) continue;
        node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
      }
    }
    return node;
  }

  function svgEl(tag, attrs, children) {
    var node = document.createElementNS(SVG_NS, tag);
    if (attrs) {
      var keys = Object.keys(attrs);
      for (var i = 0; i < keys.length; i++) {
        var k = keys[i];
        var v = attrs[k];
        if (v !== undefined && v !== null) node.setAttribute(k, String(v));
      }
    }
    if (children) {
      for (var j = 0; j < children.length; j++) {
        var c = children[j];
        if (c === null || c === undefined) continue;
        node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
      }
    }
    return node;
  }

  // Recursive-descent safe math parser/evaluator (no dynamic code execution)
  var CONSTS = new Map([['pi', Math.PI], ['e', Math.E], ['tau', Math.PI * 2]]);
  var FUNCS = new Map([
    ['sin', [1, Math.sin]], ['cos', [1, Math.cos]], ['tan', [1, Math.tan]],
    ['asin', [1, Math.asin]], ['acos', [1, Math.acos]], ['atan', [1, Math.atan]],
    ['sinh', [1, Math.sinh]], ['cosh', [1, Math.cosh]], ['tanh', [1, Math.tanh]],
    ['exp', [1, Math.exp]], ['log', [1, Math.log]], ['ln', [1, Math.log]],
    ['log10', [1, Math.log10]], ['sqrt', [1, Math.sqrt]], ['abs', [1, Math.abs]],
    ['floor', [1, Math.floor]], ['ceil', [1, Math.ceil]], ['round', [1, Math.round]],
    ['sign', [1, Math.sign]], ['min', [2, Math.min]], ['max', [2, Math.max]],
    ['pow', [2, Math.pow]], ['atan2', [2, Math.atan2]]
  ]);

  function compileExpr(src) {
    if (typeof src !== 'string' || src.length > 256) return null;
    var tokens = [];
    var i = 0;
    while (i < src.length && tokens.length < 128) {
      var ch = src[i];
      if (ch === ' ' || ch === '\\t' || ch === '\\r' || ch === '\\n') { i++; continue; }
      if ((ch >= '0' && ch <= '9') || ch === '.') {
        var st = i;
        while (i < src.length && ((src[i] >= '0' && src[i] <= '9') || src[i] === '.')) i++;
        if (i < src.length && (src[i] === 'e' || src[i] === 'E')) {
          i++;
          if (i < src.length && (src[i] === '+' || src[i] === '-')) i++;
          while (i < src.length && src[i] >= '0' && src[i] <= '9') i++;
        }
        var num = Number(src.slice(st, i));
        if (!Number.isFinite(num)) return null;
        tokens.push({ t: 'n', v: num });
        continue;
      }
      if ((ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z')) {
        var si = i;
        while (i < src.length && /[A-Za-z0-9_]/.test(src[i])) i++;
        tokens.push({ t: 'id', v: src.slice(si, i) });
        continue;
      }
      if ('+-*/^(),'.indexOf(ch) >= 0) { tokens.push({ t: ch }); i++; continue; }
      return null;
    }
    tokens.push({ t: 'eof' });
    var pos = 0;
    var nodes = 0;
    function peek() { return tokens[pos] || { t: 'eof' }; }
    function next() { var tok = peek(); if (tok.t !== 'eof') pos++; return tok; }
    function pAdd(d) {
      if (d > 24 || ++nodes > 128) return null;
      var l = pMul(d + 1); if (!l) return null;
      while (peek().t === '+' || peek().t === '-') {
        var op = next().t;
        var r = pMul(d + 1); if (!r) return null;
        l = { k: 'b', op: op, l: l, r: r };
      }
      return l;
    }
    function pMul(d) {
      if (d > 24 || ++nodes > 128) return null;
      var l = pUn(d + 1); if (!l) return null;
      while (peek().t === '*' || peek().t === '/') {
        var op = next().t;
        var r = pUn(d + 1); if (!r) return null;
        l = { k: 'b', op: op, l: l, r: r };
      }
      return l;
    }
    function pUn(d) {
      if (d > 24 || ++nodes > 128) return null;
      if (peek().t === '+' || peek().t === '-') {
        var op = next().t;
        var o = pUn(d + 1); if (!o) return null;
        return { k: 'u', op: op, o: o };
      }
      return pPow(d + 1);
    }
    function pPow(d) {
      if (d > 24 || ++nodes > 128) return null;
      var l = pPri(d + 1); if (!l) return null;
      if (peek().t === '^') {
        next();
        var r = pUn(d + 1); if (!r) return null;
        return { k: 'b', op: '^', l: l, r: r };
      }
      return l;
    }
    function pPri(d) {
      if (d > 24 || ++nodes > 128) return null;
      var tok = peek();
      if (tok.t === 'n') { next(); return { k: 'n', v: tok.v }; }
      if (tok.t === 'id') {
        next();
        if (peek().t === '(') {
          var spec = FUNCS.get(tok.v);
          if (!spec) return null;
          next();
          var args = [];
          if (peek().t !== ')') {
            var a0 = pAdd(d + 1); if (!a0) return null;
            args.push(a0);
            while (peek().t === ',') { next(); var ai = pAdd(d + 1); if (!ai) return null; args.push(ai); }
          }
          if (next().t !== ')' || args.length !== spec[0]) return null;
          return { k: 'c', fn: spec[1], args: args };
        }
        if (CONSTS.has(tok.v)) return { k: 'n', v: CONSTS.get(tok.v) };
        return { k: 'v', n: tok.v };
      }
      if (tok.t === '(') {
        next();
        var inner = pAdd(d + 1);
        if (!inner || next().t !== ')') return null;
        return inner;
      }
      return null;
    }
    var ast = pAdd(0);
    if (!ast || peek().t !== 'eof') return null;
    return ast;
  }

  function evalAst(node, vars) {
    if (!node) return NaN;
    if (node.k === 'n') return node.v;
    if (node.k === 'v') return vars.has(node.n) ? vars.get(node.n) : NaN;
    if (node.k === 'u') { var v = evalAst(node.o, vars); return node.op === '-' ? -v : v; }
    if (node.k === 'b') {
      var l = evalAst(node.l, vars), r = evalAst(node.r, vars);
      if (!Number.isFinite(l) || !Number.isFinite(r)) return NaN;
      var out = node.op === '+' ? l + r : node.op === '-' ? l - r : node.op === '*' ? l * r : node.op === '/' ? (r === 0 ? NaN : l / r) : Math.pow(l, r);
      return Number.isFinite(out) ? out : NaN;
    }
    if (node.k === 'c') {
      var vals = [];
      for (var i = 0; i < node.args.length; i++) {
        var av = evalAst(node.args[i], vars);
        if (!Number.isFinite(av)) return NaN;
        vals.push(av);
      }
      var res = node.fn.apply(null, vals);
      return Number.isFinite(res) ? res : NaN;
    }
    return NaN;
  }

  function renderPlotter() {
    var values = {};
    (widget.sliders || []).forEach(function (s) {
      values[s.name] = (widget.progress && widget.progress.sliderValues && typeof widget.progress.sliderValues[s.name] === 'number')
        ? widget.progress.sliderValues[s.name]
        : s.value;
    });
    var compiled = (widget.curves || []).map(function (c) { return { curve: c, ast: compileExpr(c.expression) }; });
    var svgWrap = el('div', { className: 'card' });
    var slidersWrap = el('div', { className: 'card' });

    function draw() {
      clearNode(svgWrap);
      var W = 720, H = 340, pL = 56, pR = 22, pT = 22, pB = 42;
      var pw = W - pL - pR, ph = H - pT - pB;
      var xMin = widget.xDomain[0], xMax = widget.xDomain[1];
      var count = widget.samples || 200;
      var dx = (xMax - xMin) / (count - 1);
      var env = new Map();
      Object.keys(values).forEach(function (k) { env.set(k, values[k]); });
      var series = [];
      var gMin = Infinity, gMax = -Infinity;
      compiled.forEach(function (item) {
        var pts = [];
        for (var i = 0; i < count; i++) {
          var x = i === count - 1 ? xMax : xMin + i * dx;
          env.set('x', x);
          var y = evalAst(item.ast, env);
          pts.push([x, y]);
          if (Number.isFinite(y) && Math.abs(y) < 1e9) {
            if (y < gMin) gMin = y;
            if (y > gMax) gMax = y;
          }
        }
        series.push({ curve: item.curve, pts: pts });
      });
      var yDom = widget.yDomain ? widget.yDomain : (!Number.isFinite(gMin) ? [-1, 1] : Math.abs(gMax - gMin) < 1e-9 ? [gMin - 1, gMax + 1] : [gMin - (gMax - gMin) * 0.1, gMax + (gMax - gMin) * 0.1]);
      var yMin = yDom[0], yMax = yDom[1];
      function mx(x) { return pL + ((x - xMin) / (xMax - xMin)) * pw; }
      function my(y) { return pT + (1 - (y - yMin) / (yMax - yMin)) * ph; }

      var svg = svgEl('svg', { viewBox: '0 0 ' + W + ' ' + H, style: 'width:100%;height:auto;display:block;' });
      svg.appendChild(svgEl('rect', { x: pL, y: pT, width: pw, height: ph, fill: '#fafbfc', stroke: '#d0d7de' }));
      for (var t = 0; t <= 4; t++) {
        var xv = xMin + (xMax - xMin) * (t / 4);
        var yv = yMin + (yMax - yMin) * (t / 4);
        if (widget.showGrid !== false) {
          svg.appendChild(svgEl('line', { x1: mx(xv), y1: pT, x2: mx(xv), y2: pT + ph, stroke: '#eaeef2' }));
          svg.appendChild(svgEl('line', { x1: pL, y1: my(yv), x2: pL + pw, y2: my(yv), stroke: '#eaeef2' }));
        }
        svg.appendChild(svgEl('text', { x: mx(xv), y: pT + ph + 16, 'text-anchor': 'middle', 'font-size': 11, fill: '#57606a' }, [Number(xv.toFixed(2)).toString()]));
        svg.appendChild(svgEl('text', { x: pL - 8, y: my(yv) + 4, 'text-anchor': 'end', 'font-size': 11, fill: '#57606a' }, [Number(yv.toFixed(2)).toString()]));
      }
      if (xMin < 0 && xMax > 0) svg.appendChild(svgEl('line', { x1: mx(0), y1: pT, x2: mx(0), y2: pT + ph, stroke: '#8c959f' }));
      if (yMin < 0 && yMax > 0) svg.appendChild(svgEl('line', { x1: pL, y1: my(0), x2: pL + pw, y2: my(0), stroke: '#8c959f' }));
      var clipId = 'handout-clip';
      var defs = svgEl('defs');
      var cp = svgEl('clipPath', { id: clipId }, [svgEl('rect', { x: pL, y: pT, width: pw, height: ph })]);
      defs.appendChild(cp);
      svg.appendChild(defs);
      var group = svgEl('g', { 'clip-path': 'url(#' + clipId + ')' });
      var jump = Math.max((yMax - yMin) * 1.5, 1e-6);
      series.forEach(function (s) {
        var segs = [], cur = [], prev = null;
        s.pts.forEach(function (pt) {
          var y = pt[1];
          if (!Number.isFinite(y) || y < yMin - (yMax - yMin) * 2 || y > yMax + (yMax - yMin) * 2) {
            if (cur.length > 1) segs.push(cur);
            cur = []; prev = null; return;
          }
          if (prev !== null && Math.abs(y - prev) > jump) {
            if (cur.length > 1) segs.push(cur);
            cur = [];
          }
          cur.push(pt); prev = y;
        });
        if (cur.length > 1) segs.push(cur);
        segs.forEach(function (seg) {
          var d = seg.map(function (pt, idx) { return (idx === 0 ? 'M' : 'L') + mx(pt[0]).toFixed(2) + ',' + my(pt[1]).toFixed(2); }).join(' ');
          group.appendChild(svgEl('path', {
            d: d, fill: 'none', stroke: s.curve.color || '#0072B2', 'stroke-width': 2.2,
            'stroke-dasharray': s.curve.dashed ? '6 4' : null
          }));
        });
      });
      svg.appendChild(group);
      svg.appendChild(svgEl('text', { x: pL + pw / 2, y: H - 8, 'text-anchor': 'middle', 'font-size': 12, 'font-weight': '600', fill: '#1f2328' }, [widget.xLabel || 'x']));
      svgWrap.appendChild(svg);
      var legend = el('div', { className: 'legend' });
      series.forEach(function (s) {
        legend.appendChild(el('span', null, [
          el('span', { className: 'legend-dot', style: 'background:' + (s.curve.color || '#0072B2') }),
          s.curve.label + ' (' + s.curve.expression + ')'
        ]));
      });
      svgWrap.appendChild(legend);
    }

    (widget.sliders || []).forEach(function (s) {
      var valSpan = el('span', { textContent: String(values[s.name]) + (s.unit ? ' ' + s.unit : '') });
      var input = el('input', {
        type: 'range', min: s.min, max: s.max, step: s.step, value: values[s.name],
        onInput: function (ev) {
          values[s.name] = Number(ev.target.value);
          valSpan.textContent = String(values[s.name]) + (s.unit ? ' ' + s.unit : '');
          draw();
        }
      });
      slidersWrap.appendChild(el('div', { className: 'slider-row' }, [
        el('label', { textContent: s.label + ' (' + s.name + ')' }),
        input,
        valSpan
      ]));
    });
    slidersWrap.appendChild(el('div', { className: 'controls' }, [
      el('button', {
        className: 'btn', textContent: '重置默认参数',
        onClick: function () {
          (widget.sliders || []).forEach(function (s) { values[s.name] = s.value; });
          clearNode(mount);
          renderPlotter();
        }
      })
    ]));
    mount.appendChild(svgWrap);
    if ((widget.sliders || []).length > 0) mount.appendChild(slidersWrap);
    draw();
  }

  function renderQuiz() {
    var answers = {};
    var submitted = false;
    var showHints = {};
    function redraw() {
      clearNode(mount);
      var score = 0, maxScore = 0;
      (widget.questions || []).forEach(function (q, idx) {
        maxScore += q.points || 1;
        var card = el('div', { className: 'card' });
        card.appendChild(el('div', { style: 'font-weight:600;margin-bottom:8px;', textContent: (idx + 1) + '. ' + q.prompt }));
        if (q.type === 'single') {
          (q.options || []).forEach(function (opt) {
            var input = el('input', {
              type: 'radio', name: 'q-' + q.id, checked: answers[q.id] === opt.id,
              onChange: function () { answers[q.id] = opt.id; }
            });
            card.appendChild(el('label', { className: 'option-row' }, [input, el('span', { textContent: opt.id + '. ' + opt.text })]));
          });
        } else if (q.type === 'multi') {
          var cur = Array.isArray(answers[q.id]) ? answers[q.id] : [];
          (q.options || []).forEach(function (opt) {
            var input = el('input', {
              type: 'checkbox', checked: cur.indexOf(opt.id) >= 0,
              onChange: function (ev) {
                var set = new Set(Array.isArray(answers[q.id]) ? answers[q.id] : []);
                if (ev.target.checked) set.add(opt.id); else set.delete(opt.id);
                answers[q.id] = Array.from(set);
              }
            });
            card.appendChild(el('label', { className: 'option-row' }, [input, el('span', { textContent: opt.id + '. ' + opt.text })]));
          });
        } else {
          card.appendChild(el('input', {
            className: 'text-input', type: 'text', placeholder: '输入简答内容...',
            value: typeof answers[q.id] === 'string' ? answers[q.id] : '',
            onInput: function (ev) { answers[q.id] = ev.target.value; }
          }));
        }
        if (q.hint) {
          card.appendChild(el('div', { className: 'controls' }, [
            el('button', {
              className: 'btn', textContent: showHints[q.id] ? '隐藏提示' : '查看提示',
              onClick: function () { showHints[q.id] = !showHints[q.id]; redraw(); }
            })
          ]));
          if (showHints[q.id]) card.appendChild(el('div', { className: 'note', textContent: '提示：' + q.hint }));
        }
        if (submitted) {
          var ok = false;
          if (q.type === 'single') ok = answers[q.id] === q.answer;
          else if (q.type === 'multi') {
            var exp = (Array.isArray(q.answer) ? q.answer : []).slice().sort().join(',');
            var got = (Array.isArray(answers[q.id]) ? answers[q.id] : []).slice().sort().join(',');
            ok = exp === got;
          } else {
            var raw = String(answers[q.id] || '').trim().replace(/\\s+/g, ' ');
            var cands = [String(q.answer)].concat(q.acceptableAnswers || []);
            ok = cands.some(function (c) { return q.caseSensitive ? c === raw : c.toLowerCase() === raw.toLowerCase(); });
          }
          if (ok) score += q.points || 1;
          card.appendChild(el('div', {
            className: ok ? 'feedback-ok' : 'feedback-err',
            textContent: (ok ? '回答正确：' : '参考答案 ' + JSON.stringify(q.answer) + '：') + q.explanation
          }));
        }
        mount.appendChild(card);
      });
      var bar = el('div', { className: 'controls' }, [
        el('button', { className: 'btn btn-primary', textContent: '提交判分', onClick: function () { submitted = true; redraw(); } }),
        el('button', { className: 'btn', textContent: '重新作答', onClick: function () { answers = {}; submitted = false; redraw(); } })
      ]);
      if (submitted) {
        var pct = maxScore > 0 ? Math.round((score / maxScore) * 1000) / 10 : 0;
        bar.appendChild(el('span', { className: 'badge', textContent: '得分 ' + score + '/' + maxScore + ' (' + pct + '%)' }));
      }
      mount.appendChild(bar);
    }
    redraw();
  }

  function renderWalkthrough() {
    var revealed = 1;
    var shownCheckpoints = {};
    var steps = widget.steps || [];
    function redraw() {
      clearNode(mount);
      mount.appendChild(el('div', { className: 'card' }, [
        el('div', { style: 'font-weight:600;', textContent: '推导目标：' + widget.goal }),
        widget.prerequisites && widget.prerequisites.length
          ? el('div', { style: 'font-size:13px;color:#57606a;margin-top:6px;', textContent: '前置知识：' + widget.prerequisites.join(' · ') })
          : null
      ]));
      for (var i = 0; i < Math.min(revealed, steps.length); i++) {
        (function (step, idx) {
          var card = el('div', { className: 'card' });
          card.appendChild(el('div', { style: 'font-weight:600;margin-bottom:6px;', textContent: '步骤 ' + (idx + 1) + '：' + step.title }));
          card.appendChild(el('div', { textContent: step.body }));
          if (step.formula) card.appendChild(el('div', { className: 'formula', textContent: step.formula }));
          if (step.note) card.appendChild(el('div', { className: 'note', textContent: '说明：' + step.note }));
          if (step.checkpoint) {
            card.appendChild(el('div', { style: 'margin-top:10px;font-size:13px;font-weight:500;', textContent: '自检问题：' + step.checkpoint.prompt }));
            card.appendChild(el('div', { className: 'controls' }, [
              el('button', {
                className: 'btn', textContent: shownCheckpoints[step.id] ? '收起解答' : '查看自检解答',
                onClick: function () { shownCheckpoints[step.id] = !shownCheckpoints[step.id]; redraw(); }
              })
            ]));
            if (shownCheckpoints[step.id]) {
              card.appendChild(el('div', { className: 'feedback-ok', textContent: step.checkpoint.answer }));
            }
          }
          mount.appendChild(card);
        })(steps[i], i);
      }
      if (revealed >= steps.length && widget.conclusion) {
        mount.appendChild(el('div', { className: 'feedback-ok', textContent: '结论：' + widget.conclusion }));
      }
      mount.appendChild(el('div', { className: 'controls' }, [
        revealed < steps.length ? el('button', { className: 'btn btn-primary', textContent: '展开下一步 (' + revealed + '/' + steps.length + ')', onClick: function () { revealed++; redraw(); } }) : null,
        revealed < steps.length ? el('button', { className: 'btn', textContent: '全部展开', onClick: function () { revealed = steps.length; redraw(); } }) : null,
        revealed > 1 ? el('button', { className: 'btn', textContent: '从头开始', onClick: function () { revealed = 1; shownCheckpoints = {}; redraw(); } }) : null
      ]));
    }
    redraw();
  }

  function renderFlashcards() {
    var cards = widget.cards || [];
    var idx = 0;
    var flipped = false;
    var showHint = false;
    var ratings = {};
    function redraw() {
      clearNode(mount);
      if (cards.length === 0) return;
      var card = cards[idx];
      var mastered = Object.keys(ratings).filter(function (k) { return ratings[k] === 'good'; }).length;
      mount.appendChild(el('div', { className: 'meta-row' }, [
        el('span', { className: 'badge', textContent: '第 ' + (idx + 1) + ' / ' + cards.length + ' 张' }),
        card.tag ? el('span', { className: 'badge badge-muted', textContent: card.tag }) : null,
        el('span', { className: 'badge badge-muted', textContent: '本轮掌握 ' + mastered + '/' + cards.length })
      ]));
      mount.appendChild(el('div', {
        className: 'flip-stage',
        onClick: function () { flipped = !flipped; redraw(); }
      }, [
        el('div', { style: 'font-size:12px;color:#57606a;margin-bottom:8px;', textContent: flipped ? '背面解析（点击翻回正面）' : '正面题面（点击翻转查看答案）' }),
        el('div', { style: 'font-size:17px;font-weight:600;white-space:pre-wrap;', textContent: flipped ? card.back : card.front })
      ]));
      if (card.hint && !flipped) {
        mount.appendChild(el('div', { className: 'controls' }, [
          el('button', { className: 'btn', textContent: showHint ? '隐藏提示' : '提示', onClick: function () { showHint = !showHint; redraw(); } })
        ]));
        if (showHint) mount.appendChild(el('div', { className: 'note', textContent: card.hint }));
      }
      var controls = el('div', { className: 'controls' }, [
        el('button', { className: 'btn', disabled: idx === 0, textContent: '上一张', onClick: function () { idx--; flipped = false; showHint = false; redraw(); } }),
        el('button', { className: 'btn btn-primary', textContent: flipped ? '翻回正面' : '翻转卡片', onClick: function () { flipped = !flipped; redraw(); } }),
        el('button', { className: 'btn', disabled: idx >= cards.length - 1, textContent: '下一张', onClick: function () { idx++; flipped = false; showHint = false; redraw(); } })
      ]);
      mount.appendChild(controls);
      if (flipped) {
        mount.appendChild(el('div', { className: 'controls' }, [
          el('span', { style: 'font-size:13px;color:#57606a;', textContent: '自评熟练度：' }),
          el('button', { className: 'btn btn-err', textContent: '重来 (Again)', onClick: function () { ratings[card.id] = 'again'; if (idx < cards.length - 1) idx++; flipped = false; showHint = false; redraw(); } }),
          el('button', { className: 'btn btn-warn', textContent: '困难 (Hard)', onClick: function () { ratings[card.id] = 'hard'; if (idx < cards.length - 1) idx++; flipped = false; showHint = false; redraw(); } }),
          el('button', { className: 'btn btn-ok', textContent: '掌握 (Good)', onClick: function () { ratings[card.id] = 'good'; if (idx < cards.length - 1) idx++; flipped = false; showHint = false; redraw(); } })
        ]));
      }
    }
    redraw();
  }

  if (widget.kind === 'plotter') renderPlotter();
  else if (widget.kind === 'quiz') renderQuiz();
  else if (widget.kind === 'walkthrough') renderWalkthrough();
  else if (widget.kind === 'flashcards') renderFlashcards();
})();
`.trim()

export interface ExportHtmlOptions {
  readonly titleOverride?: string
}

/** Compile a validated `GenUiWidget` into a zero-dependency, offline interactive HTML handout. */
export function compileWidgetToHtml(widget: GenUiWidget, options: ExportHtmlOptions = {}): string {
  const title = (options.titleOverride?.trim().length ?? 0) > 0 ? options.titleOverride!.trim() : widget.title
  const kindLabel = KIND_LABELS[widget.kind]
  const safeTitle = escapeHtml(title)
  const safeDesc = widget.description !== undefined ? `<p class="desc">${escapeHtml(widget.description)}</p>` : ''
  const subjectBadge = widget.subject !== undefined ? `<span class="badge badge-muted">${escapeHtml(widget.subject)}</span>` : ''
  const tagBadges = (widget.tags ?? [])
    .map(tag => `<span class="badge badge-muted">#${escapeHtml(tag)}</span>`)
    .join('')
  const jsonPayload = escapeJsonForScriptTag(widget)

  return [
    '<!DOCTYPE html>',
    '<html lang="zh-CN">',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; script-src \'unsafe-inline\'; img-src data:;">',
    `<title>${safeTitle} — 活页离线讲义</title>`,
    `<style>\n${HANDOUT_CSS}\n</style>`,
    '</head>',
    '<body>',
    '<main class="sheet">',
    '  <header class="header">',
    `    <div class="meta-row"><span class="badge">${escapeHtml(kindLabel)}</span>${subjectBadge}${tagBadges}</div>`,
    `    <h1>${safeTitle}</h1>`,
    safeDesc ? `    ${safeDesc}` : '',
    '  </header>',
    '  <section id="genui-app" aria-live="polite"><noscript>请启用浏览器本地脚本以交互使用本离线讲义。</noscript></section>',
    '  <footer class="footer">',
    `    <span>活页 GenUI 离线讲义 · Schema v${escapeHtml(widget.schemaVersion)} · ID: ${escapeHtml(widget.id)}</span>`,
    '    <span>零外链 · 无 eval · 纯本地 DOM 渲染</span>',
    '  </footer>',
    '</main>',
    `<script id="genui-data" type="application/json">${jsonPayload}</script>`,
    `<script>\n${HANDOUT_RUNTIME_JS}\n</script>`,
    '</body>',
    '</html>',
    '',
  ]
    .filter(line => line.length > 0)
    .join('\n')
}
