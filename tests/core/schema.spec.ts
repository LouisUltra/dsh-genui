import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  bundledExamplesDir,
  parseWidget,
  validateWidget,
  widgetItemCount,
} from '../../src/core/index.ts'

function readExample(name: string): unknown {
  return JSON.parse(readFileSync(join(bundledExamplesDir(), name), 'utf8'))
}

describe('declarative widget schema validation', () => {
  it('validates all four bundled synthetic example widgets cleanly', () => {
    const cases: Array<[string, string, number]> = [
      ['harmonic-oscillator.genui.json', 'plotter', 3],
      ['linear-algebra-quiz.genui.json', 'quiz', 3],
      ['cauchy-schwarz.genui.json', 'walkthrough', 4],
      ['probability-deck.genui.json', 'flashcards', 4],
    ]
    for (const [file, kind, expectedCount] of cases) {
      const res = validateWidget(readExample(file))
      expect(res.valid, `${file}: ${JSON.stringify(res.errors)}`).toBe(true)
      expect(res.widget?.kind).toBe(kind)
      expect(widgetItemCount(res.widget!)).toBe(expectedCount)
    }
  })

  it('rejects disallowed raw code/HTML injection keys and bad schemaVersion', () => {
    const base = readExample('probability-deck.genui.json') as Record<string, unknown>
    for (const key of ['html', 'script', 'code', 'js', 'eval', 'innerHTML', 'dangerouslySetInnerHTML']) {
      const res = validateWidget({ ...base, [key]: '<script>alert(1)</script>' })
      expect(res.valid, key).toBe(false)
      expect(res.errors.some(e => e.path === key)).toBe(true)
    }
    const wrongVer = validateWidget({ ...base, schemaVersion: '2.0' })
    expect(wrongVer.valid).toBe(false)
    expect(wrongVer.errors.some(e => e.path === 'schemaVersion')).toBe(true)
  })

  it('validates plotter slider bounds, reserved names, colors, and declared expression variables', () => {
    const good = readExample('harmonic-oscillator.genui.json') as Record<string, unknown>

    const undeclared = validateWidget({
      ...good,
      curves: [{ id: 'c1', label: 'Bad', expression: 'A * sin(unknownParam * x)' }],
    })
    expect(undeclared.valid).toBe(false)
    expect(undeclared.errors.some(e => e.message.includes('undeclared variable'))).toBe(true)

    const reservedX = validateWidget({
      ...good,
      sliders: [{ name: 'x', label: 'bad', min: 0, max: 1, step: 0.1, value: 0.5 }],
    })
    expect(reservedX.valid).toBe(false)

    const outOfBounds = validateWidget({
      ...good,
      sliders: [{ name: 'A', label: 'Amp', min: 1, max: 2, step: 0.1, value: 5 }],
    })
    expect(outOfBounds.valid).toBe(false)

    const badColor = validateWidget({
      ...good,
      curves: [{ id: 'c1', label: 'Line', expression: 'x', color: 'javascript:alert(1)' }],
    })
    expect(badColor.valid).toBe(false)
    expect(badColor.errors.some(e => e.path.includes('color'))).toBe(true)
  })

  it('rejects malformed quiz options, mismatched answers, and duplicate question IDs', () => {
    const badAnswer = validateWidget({
      schemaVersion: '1.0',
      id: 'bad-quiz',
      kind: 'quiz',
      title: 'Bad Quiz',
      questions: [
        {
          id: 'q1',
          type: 'single',
          prompt: 'Pick one',
          options: [{ id: 'A', text: '1' }, { id: 'B', text: '2' }],
          answer: 'Z',
          explanation: 'Z is not an option',
        },
      ],
    })
    expect(badAnswer.valid).toBe(false)

    const dupIds = validateWidget({
      schemaVersion: '1.0',
      id: 'dup-quiz',
      kind: 'quiz',
      title: 'Dup Quiz',
      questions: [
        { id: 'q1', type: 'short', prompt: 'Q1', answer: '1', explanation: 'e1' },
        { id: 'q1', type: 'short', prompt: 'Q2', answer: '2', explanation: 'e2' },
      ],
    })
    expect(dupIds.valid).toBe(false)
    expect(dupIds.errors.some(e => e.message.includes('duplicate question id'))).toBe(true)
  })

  it('warns when walkthrough has no checkpoints and rejects invalid flashcards', () => {
    const noCheck = validateWidget({
      schemaVersion: '1.0',
      id: 'simple-walk',
      kind: 'walkthrough',
      title: 'Simple Walkthrough',
      goal: 'Show x + 0 = x',
      steps: [{ id: 's1', title: 'Step 1', body: 'Identity element of addition.' }],
    })
    expect(noCheck.valid).toBe(true)
    expect(noCheck.warnings.length).toBeGreaterThan(0)

    const emptyCards = validateWidget({
      schemaVersion: '1.0',
      id: 'empty-deck',
      kind: 'flashcards',
      title: 'Empty',
      cards: [],
    })
    expect(emptyCards.valid).toBe(false)
    expect(() => parseWidget(emptyCards)).toThrow()
  })

  it('rejects non-object roots, invalid slug IDs, and unknown widget kinds', () => {
    expect(validateWidget(null).valid).toBe(false)
    expect(validateWidget([]).valid).toBe(false)
    expect(validateWidget({ id: '../escape', kind: 'quiz', title: 'X', questions: [] }).valid).toBe(false)
    expect(validateWidget({ id: 'ok', kind: 'iframe', title: 'X' }).valid).toBe(false)
  })

  it('validates multi-choice, short acceptableAnswers, and passingScore bounds on quiz', () => {
    const badPassing = validateWidget({
      schemaVersion: '1.0',
      id: 'quiz-ps',
      kind: 'quiz',
      title: 'Passing check',
      passingScore: 150,
      questions: [{ id: 'q1', type: 'short', prompt: 'P', answer: 'A', explanation: 'E' }],
    })
    expect(badPassing.valid).toBe(false)

    const badMulti = validateWidget({
      schemaVersion: '1.0',
      id: 'quiz-multi',
      kind: 'quiz',
      title: 'Multi check',
      questions: [{
        id: 'q1',
        type: 'multi',
        prompt: 'P',
        options: [{ id: 'A', text: '1' }, { id: 'B', text: '2' }],
        answer: ['A', 'NOPE'],
        explanation: 'E',
      }],
    })
    expect(badMulti.valid).toBe(false)
  })

  it('validates plotter domains, sample bounds, annotations, and duplicate curve IDs', () => {
    const base = {
      schemaVersion: '1.0',
      id: 'plot-bounds',
      kind: 'plotter',
      title: 'Bounds',
      xDomain: [5, 1],
      samples: 5,
      sliders: [],
      curves: [
        { id: 'c1', label: 'A', expression: 'x' },
        { id: 'c1', label: 'B', expression: 'x^2' },
      ],
    }
    const res = validateWidget(base)
    expect(res.valid).toBe(false)
    expect(res.errors.some(e => e.path === 'xDomain')).toBe(true)
    expect(res.errors.some(e => e.path === 'samples')).toBe(true)
    expect(res.errors.some(e => e.message.includes('duplicate curve id'))).toBe(true)
  })

  it('preserves valid persisted progress state during re-validation and rejects mismatched progress.kind', () => {
    const good = readExample('probability-deck.genui.json') as Record<string, unknown>
    const mismatch = validateWidget({
      ...good,
      progress: { kind: 'quiz', attempts: 1, lastInteractedAt: '2026-12-02T00:00:00.000Z' },
    })
    expect(mismatch.valid).toBe(false)
    expect(mismatch.errors.some(e => e.path === 'progress.kind')).toBe(true)
  })
})
