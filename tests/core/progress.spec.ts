import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  bundledExamplesDir,
  parseWidget,
  recordWidgetProgress,
  summarizeWidgetProgress,
  type FlashcardsWidget,
  type PlotterWidget,
  type QuizWidget,
  type WalkthroughWidget,
} from '../../src/core/index.ts'

function loadExample<T>(name: string): T {
  return parseWidget(JSON.parse(readFileSync(join(bundledExamplesDir(), name), 'utf8'))) as T
}

describe('deterministic progress and mastery engine', () => {
  it('grades single, multi (order-independent), and short quiz answers accurately', () => {
    const quiz = loadExample<QuizWidget>('linear-algebra-quiz.genui.json')
    const full = recordWidgetProgress(quiz, {
      answers: { q1: 'B', q2: ['D', 'A', 'B'], q3: '  -2.0 ' },
    }, '2026-12-02T00:00:00.000Z') as QuizWidget

    expect(full.progress?.score).toBe(7)
    expect(full.progress?.maxScore).toBe(7)
    expect(full.progress?.percent).toBe(100)
    expect(full.progress?.passed).toBe(true)
    expect(full.progress?.attempts).toBe(1)
    expect(summarizeWidgetProgress(full)).toContain('7/7')

    const partial = recordWidgetProgress(full, {
      answers: { q1: 'A', q2: ['A', 'B'], q3: '-2' },
    }, '2026-12-02T00:05:00.000Z') as QuizWidget
    expect(partial.progress?.score).toBe(2)
    expect(partial.progress?.passed).toBe(false)
    expect(partial.progress?.attempts).toBe(2)
  })

  it('updates flashcard spaced intervals for good, hard, and again ratings', () => {
    let deck = loadExample<FlashcardsWidget>('probability-deck.genui.json')
    deck = recordWidgetProgress(deck, { cardId: 'c1', rating: 'good' }, '2026-12-02T00:00:00.000Z') as FlashcardsWidget
    expect(deck.progress?.ratings.c1?.streak).toBe(1)
    expect(deck.progress?.ratings.c1?.nextIntervalDays).toBe(1)

    deck = recordWidgetProgress(deck, { cardId: 'c1', rating: 'good' }, '2026-12-03T00:00:00.000Z') as FlashcardsWidget
    expect(deck.progress?.ratings.c1?.streak).toBe(2)
    expect(deck.progress?.ratings.c1?.nextIntervalDays).toBe(3)

    deck = recordWidgetProgress(deck, { cardId: 'c1', rating: 'good' }, '2026-12-06T00:00:00.000Z') as FlashcardsWidget
    expect(deck.progress?.ratings.c1?.streak).toBe(3)
    expect(deck.progress?.ratings.c1?.nextIntervalDays).toBe(6)

    deck = recordWidgetProgress(deck, {
      ratings: [
        { cardId: 'c2', rating: 'hard' },
        { cardId: 'c3', rating: 'again' },
      ],
    }, '2026-12-06T00:10:00.000Z') as FlashcardsWidget
    expect(deck.progress?.ratings.c2?.nextIntervalDays).toBe(1)
    expect(deck.progress?.ratings.c3?.streak).toBe(0)
    expect(deck.progress?.ratings.c3?.nextIntervalDays).toBe(0)
    expect(deck.progress?.summary).toEqual({ total: 4, reviewed: 3, mastered: 1, dueAgain: 1 })
  })

  it('rejects invalid flashcard IDs and invalid ratings', () => {
    const deck = loadExample<FlashcardsWidget>('probability-deck.genui.json')
    expect(() => recordWidgetProgress(deck, { cardId: 'nonexistent', rating: 'good' })).toThrow()
    expect(() => recordWidgetProgress(deck, { cardId: 'c1', rating: 'perfect' })).toThrow()
  })

  it('tracks walkthrough step reveal and checkpoints until completion', () => {
    let walk = loadExample<WalkthroughWidget>('cauchy-schwarz.genui.json')
    walk = recordWidgetProgress(walk, { revealedCount: 2, completedCheckpoints: ['s2'] }) as WalkthroughWidget
    expect(walk.progress?.revealedCount).toBe(2)
    expect(walk.progress?.completed).toBe(false)

    walk = recordWidgetProgress(walk, { revealedCount: 4, completedCheckpoints: ['s4'] }) as WalkthroughWidget
    expect(walk.progress?.completedCheckpoints).toEqual(['s2', 's4'])
    expect(walk.progress?.completed).toBe(true)
    expect(summarizeWidgetProgress(walk)).toContain('已完成')

    expect(() => recordWidgetProgress(walk, { revealedCount: 99 })).toThrow()
    expect(() => recordWidgetProgress(walk, { completedCheckpoints: ['bad-step'] })).toThrow()
  })

  it('persists clamped plotter slider values and rejects unknown sliders', () => {
    const plot = loadExample<PlotterWidget>('harmonic-oscillator.genui.json')
    const updated = recordWidgetProgress(plot, { sliderValues: { A: 50, gamma: -5 } }) as PlotterWidget
    expect(updated.progress?.sliderValues.A).toBe(2.2)
    expect(updated.progress?.sliderValues.gamma).toBe(0)
    expect(updated.progress?.sliderValues.omega).toBe(2.5)

    expect(() => recordWidgetProgress(plot, { sliderValues: { unknown: 1 } })).toThrow()
    expect(() => recordWidgetProgress(plot, { sliderValues: { A: Number.NaN } })).toThrow()
  })
})
