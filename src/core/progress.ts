/**
 * Deterministic progress and mastery state engine for all four GenUI widget kinds.
 *
 *   - `quiz`: grades single-choice, multi-choice, and short-answer responses; tracks score & pass state.
 *   - `flashcards`: updates spaced self-rating (`again` / `hard` / `good`) with deterministic intervals.
 *   - `walkthrough`: tracks revealed step count and completed self-check checkpoints.
 *   - `plotter`: persists explored slider parameter presets clamped within declared bounds.
 *
 * @module @louisultra/dsh-genui/core
 */
import { GenUiError } from './error.ts'
import type {
  FlashcardProgressEntry,
  FlashcardRating,
  FlashcardsProgressState,
  FlashcardsWidget,
  GenUiWidget,
  PlotterProgressState,
  PlotterWidget,
  QuizProgressState,
  QuizQuestion,
  QuizWidget,
  WalkthroughProgressState,
  WalkthroughWidget,
} from './schema.ts'

export interface QuizProgressInput {
  readonly answers: Readonly<Record<string, string | readonly string[]>>
}

export interface FlashcardRatingInput {
  readonly cardId: string
  readonly rating: FlashcardRating
}

export interface FlashcardsProgressInput {
  readonly cardId?: string
  readonly rating?: FlashcardRating
  readonly ratings?: readonly FlashcardRatingInput[]
}

export interface WalkthroughProgressInput {
  readonly revealedCount?: number
  readonly completedCheckpoints?: readonly string[]
}

export interface PlotterProgressInput {
  readonly sliderValues: Readonly<Record<string, number>>
}

export type RecordProgressInput =
  | QuizProgressInput
  | FlashcardsProgressInput
  | WalkthroughProgressInput
  | PlotterProgressInput

function normalizeShortText(text: string, caseSensitive: boolean): string {
  const collapsed = text.trim().replace(/\s+/g, ' ')
  return caseSensitive ? collapsed : collapsed.toLowerCase()
}

export function gradeQuizQuestion(
  question: QuizQuestion,
  submitted: string | readonly string[] | undefined,
): boolean {
  if (submitted === undefined) return false
  if (question.type === 'single') {
    return typeof submitted === 'string' && submitted === question.answer
  }
  if (question.type === 'multi') {
    const expected = Array.isArray(question.answer) ? [...question.answer].sort() : [String(question.answer)]
    const actual = Array.isArray(submitted)
      ? [...new Set(submitted.map(String))].sort()
      : [String(submitted)]
    if (expected.length !== actual.length) return false
    return expected.every((val, idx) => val === actual[idx])
  }
  if (typeof submitted !== 'string') return false
  const cs = question.caseSensitive === true
  const normSubmitted = normalizeShortText(submitted, cs)
  if (normSubmitted.length === 0) return false
  const candidates = [String(question.answer), ...(question.acceptableAnswers ?? [])]
  return candidates.some(expected => normalizeShortText(expected, cs) === normSubmitted)
}

export function applyQuizProgress(
  widget: QuizWidget,
  input: QuizProgressInput,
  nowIso = new Date().toISOString(),
): QuizWidget {
  const questionIds = new Set(widget.questions.map(q => q.id))
  const sanitizedAnswers: Record<string, string | readonly string[]> = {}
  for (const [qid, value] of Object.entries(input.answers)) {
    if (!questionIds.has(qid)) continue
    if (typeof value === 'string') sanitizedAnswers[qid] = value
    else if (Array.isArray(value)) sanitizedAnswers[qid] = value.map(String)
  }

  let score = 0
  let maxScore = 0
  const results: Record<string, boolean> = {}
  for (const question of widget.questions) {
    maxScore += question.points
    const correct = gradeQuizQuestion(question, sanitizedAnswers[question.id])
    results[question.id] = correct
    if (correct) score += question.points
  }

  const percent = maxScore > 0 ? Math.round((score / maxScore) * 1000) / 10 : 0
  const progress: QuizProgressState = {
    kind: 'quiz',
    attempts: (widget.progress?.attempts ?? 0) + 1,
    lastInteractedAt: nowIso,
    score,
    maxScore,
    percent,
    passed: percent >= widget.passingScore,
    answers: sanitizedAnswers,
    results,
  }

  return {
    ...widget,
    updatedAt: nowIso,
    progress,
  }
}

export function computeNextFlashcardEntry(
  previous: FlashcardProgressEntry | undefined,
  rating: FlashcardRating,
  nowIso: string,
): FlashcardProgressEntry {
  const reviews = (previous?.reviews ?? 0) + 1
  if (rating === 'again') {
    return {
      rating,
      reviews,
      streak: 0,
      nextIntervalDays: 0,
      lastReviewedAt: nowIso,
    }
  }
  if (rating === 'hard') {
    const prevInterval = previous?.nextIntervalDays ?? 0
    const nextIntervalDays = prevInterval <= 1 ? 1 : Math.min(30, Math.round(prevInterval * 1.2))
    return {
      rating,
      reviews,
      streak: Math.max(1, previous?.streak ?? 0),
      nextIntervalDays,
      lastReviewedAt: nowIso,
    }
  }
  const streak = (previous?.streak ?? 0) + 1
  const nextIntervalDays = streak === 1 ? 1 : streak === 2 ? 3 : Math.min(60, Math.round((previous?.nextIntervalDays ?? 3) * 2))
  return {
    rating,
    reviews,
    streak,
    nextIntervalDays,
    lastReviewedAt: nowIso,
  }
}

export function applyFlashcardsProgress(
  widget: FlashcardsWidget,
  input: FlashcardsProgressInput,
  nowIso = new Date().toISOString(),
): FlashcardsWidget {
  const updates: FlashcardRatingInput[] = []
  if (input.cardId !== undefined && input.rating !== undefined) {
    updates.push({ cardId: input.cardId, rating: input.rating })
  }
  if (input.ratings !== undefined) {
    updates.push(...input.ratings)
  }
  if (updates.length === 0) {
    throw new GenUiError('flashcards progress requires cardId+rating or non-empty ratings array', 'GENUI_PROGRESS_INVALID')
  }

  const cardIds = new Set(widget.cards.map(c => c.id))
  const nextRatings: Record<string, FlashcardProgressEntry> = { ...(widget.progress?.ratings ?? {}) }

  for (const item of updates) {
    if (!cardIds.has(item.cardId)) {
      throw new GenUiError(`unknown flashcard id ${JSON.stringify(item.cardId)}`, 'GENUI_PROGRESS_INVALID')
    }
    if (item.rating !== 'again' && item.rating !== 'hard' && item.rating !== 'good') {
      throw new GenUiError(`invalid flashcard rating ${JSON.stringify(item.rating)} (expected again, hard, or good)`, 'GENUI_PROGRESS_INVALID')
    }
    nextRatings[item.cardId] = computeNextFlashcardEntry(nextRatings[item.cardId], item.rating, nowIso)
  }

  let reviewed = 0
  let mastered = 0
  let dueAgain = 0
  for (const card of widget.cards) {
    const entry = nextRatings[card.id]
    if (entry === undefined) continue
    reviewed += 1
    if (entry.rating === 'good') mastered += 1
    if (entry.rating === 'again') dueAgain += 1
  }

  const progress: FlashcardsProgressState = {
    kind: 'flashcards',
    attempts: (widget.progress?.attempts ?? 0) + updates.length,
    lastInteractedAt: nowIso,
    ratings: nextRatings,
    summary: {
      total: widget.cards.length,
      reviewed,
      mastered,
      dueAgain,
    },
  }

  return {
    ...widget,
    updatedAt: nowIso,
    progress,
  }
}

export function applyWalkthroughProgress(
  widget: WalkthroughWidget,
  input: WalkthroughProgressInput,
  nowIso = new Date().toISOString(),
): WalkthroughWidget {
  const totalSteps = widget.steps.length
  const stepIds = new Set(widget.steps.map(s => s.id))
  const prevRevealed = widget.progress?.revealedCount ?? 1
  let revealedCount = prevRevealed
  if (input.revealedCount !== undefined) {
    if (!Number.isInteger(input.revealedCount) || input.revealedCount < 1 || input.revealedCount > totalSteps) {
      throw new GenUiError(
        `revealedCount must be an integer between 1 and ${totalSteps}`,
        'GENUI_PROGRESS_INVALID',
      )
    }
    revealedCount = input.revealedCount
  }

  const mergedCheckpoints = new Set<string>(widget.progress?.completedCheckpoints ?? [])
  if (input.completedCheckpoints !== undefined) {
    for (const id of input.completedCheckpoints) {
      if (!stepIds.has(id)) {
        throw new GenUiError(`unknown walkthrough step id ${JSON.stringify(id)}`, 'GENUI_PROGRESS_INVALID')
      }
      mergedCheckpoints.add(id)
    }
  }

  const checkpointStepIds = widget.steps.filter(s => s.checkpoint !== undefined).map(s => s.id)
  const allCheckpointsDone = checkpointStepIds.every(id => mergedCheckpoints.has(id))
  const progress: WalkthroughProgressState = {
    kind: 'walkthrough',
    attempts: (widget.progress?.attempts ?? 0) + 1,
    lastInteractedAt: nowIso,
    revealedCount,
    completedCheckpoints: [...mergedCheckpoints],
    completed: revealedCount >= totalSteps && allCheckpointsDone,
  }

  return {
    ...widget,
    updatedAt: nowIso,
    progress,
  }
}

export function applyPlotterProgress(
  widget: PlotterWidget,
  input: PlotterProgressInput,
  nowIso = new Date().toISOString(),
): PlotterWidget {
  const byName = new Map(widget.sliders.map(s => [s.name, s]))
  const sliderValues: Record<string, number> = { ...(widget.progress?.sliderValues ?? {}) }
  for (const slider of widget.sliders) {
    if (sliderValues[slider.name] === undefined) sliderValues[slider.name] = slider.value
  }
  let applied = 0
  for (const [name, value] of Object.entries(input.sliderValues)) {
    const spec = byName.get(name)
    if (spec === undefined) {
      throw new GenUiError(`unknown plotter slider ${JSON.stringify(name)}`, 'GENUI_PROGRESS_INVALID')
    }
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      throw new GenUiError(`slider ${JSON.stringify(name)} value must be finite`, 'GENUI_PROGRESS_INVALID')
    }
    sliderValues[name] = Math.min(spec.max, Math.max(spec.min, value))
    applied += 1
  }
  if (applied === 0 && widget.sliders.length > 0) {
    throw new GenUiError('plotter progress requires at least one slider value', 'GENUI_PROGRESS_INVALID')
  }

  const progress: PlotterProgressState = {
    kind: 'plotter',
    attempts: (widget.progress?.attempts ?? 0) + 1,
    lastInteractedAt: nowIso,
    sliderValues,
  }

  return {
    ...widget,
    updatedAt: nowIso,
    progress,
  }
}

export function recordWidgetProgress(
  widget: GenUiWidget,
  input: Record<string, unknown>,
  nowIso = new Date().toISOString(),
): GenUiWidget {
  switch (widget.kind) {
    case 'quiz': {
      const rawAnswers = input.answers
      if (typeof rawAnswers !== 'object' || rawAnswers === null || Array.isArray(rawAnswers)) {
        throw new GenUiError('quiz progress requires an answers object mapping questionId -> answer', 'GENUI_PROGRESS_INVALID')
      }
      return applyQuizProgress(widget, { answers: rawAnswers as Record<string, string | readonly string[]> }, nowIso)
    }
    case 'flashcards': {
      const cardId = typeof input.cardId === 'string' ? input.cardId : undefined
      const rating = input.rating === 'again' || input.rating === 'hard' || input.rating === 'good'
        ? input.rating
        : undefined
      const ratings = Array.isArray(input.ratings) ? (input.ratings as FlashcardRatingInput[]) : undefined
      return applyFlashcardsProgress(
        widget,
        {
          ...(cardId !== undefined ? { cardId } : {}),
          ...(rating !== undefined ? { rating } : {}),
          ...(ratings !== undefined ? { ratings } : {}),
        },
        nowIso,
      )
    }
    case 'walkthrough': {
      const revealedCount = typeof input.revealedCount === 'number' ? input.revealedCount : undefined
      const completedCheckpoints = Array.isArray(input.completedCheckpoints)
        ? input.completedCheckpoints.filter((v): v is string => typeof v === 'string')
        : undefined
      if (revealedCount === undefined && completedCheckpoints === undefined) {
        throw new GenUiError('walkthrough progress requires revealedCount and/or completedCheckpoints', 'GENUI_PROGRESS_INVALID')
      }
      return applyWalkthroughProgress(
        widget,
        {
          ...(revealedCount !== undefined ? { revealedCount } : {}),
          ...(completedCheckpoints !== undefined ? { completedCheckpoints } : {}),
        },
        nowIso,
      )
    }
    case 'plotter': {
      const rawSliders = input.sliderValues
      if (typeof rawSliders !== 'object' || rawSliders === null || Array.isArray(rawSliders)) {
        throw new GenUiError('plotter progress requires a sliderValues object mapping sliderName -> number', 'GENUI_PROGRESS_INVALID')
      }
      return applyPlotterProgress(widget, { sliderValues: rawSliders as Record<string, number> }, nowIso)
    }
  }
}

export function summarizeWidgetProgress(widget: GenUiWidget): string {
  const p = widget.progress
  if (p === undefined) return '未作答 / 未记录'
  switch (p.kind) {
    case 'quiz':
      return `${p.score}/${p.maxScore} (${p.percent}%, ${p.passed ? '通过' : '待巩固'}, ${p.attempts}次)`
    case 'flashcards':
      return `掌握 ${p.summary.mastered}/${p.summary.total} · 已复习 ${p.summary.reviewed} · 需重练 ${p.summary.dueAgain}`
    case 'walkthrough':
      return `已展开 ${p.revealedCount}/${widget.kind === 'walkthrough' ? widget.steps.length : p.revealedCount} 步${p.completed ? ' (已完成)' : ''}`
    case 'plotter':
      return `已保存 ${Object.keys(p.sliderValues).length} 项参数 (${p.attempts}次)`
  }
}
