---
name: interactive-explainer
description: Turn static concept explanations, parameter-sensitive formulas, multi-step proofs, and study decks into safe declarative `.genui.json` interactive widgets (plotter, walkthrough, quiz, flashcards) and offline HTML handouts via the `genui_*` tools.
whenToUse: When explaining math/physics/statistics formulas with tunable parameters, walking through multi-step derivations or proofs, checking student understanding with active-recall quizzes, or building spaced-review flashcards instead of emitting a static wall of text.
---

# Interactive Explainer (活页 GenUI 交互教具编写规范)

When a learner or researcher asks for intuition behind a formula, a multi-step proof, a self-test, or a set of review cards, prefer emitting a validated `.genui.json` widget via `genui_create_widget` over dumping a long static paragraph. Every widget renders natively in the left-sidebar **活页 交互教具** panel and can be exported into a zero-dependency offline `.html` handout with `genui_export_html`.

## 1. Choose the Right Widget Kind

| Scenario | Widget `kind` | Why it beats static text |
| --- | --- | --- |
| Parameter sensitivity, curves, differential equations, distributions, activation functions | `plotter` | Learners drag sliders (`A`, `gamma`, `omega`, `mu`, `sigma`) and immediately see SVG curves respond without writing code. |
| Theorem proofs, algebraic derivations, algorithm traces | `walkthrough` | Reveals one logical step at a time with formulas, notes, and self-check checkpoints to prevent passive skimming. |
| Concept checks, problem sets, misconceptions | `quiz` | Supports `single`, `multi`, and `short` questions with hints, explanations, instant grading, and persisted score tracking. |
| Definitions, theorems, formulas, vocabulary, quick recall | `flashcards` | Flip-card study deck with spaced self-rating (`again` / `hard` / `good`) saved cleanly in the `.genui.json` file. |

Do **not** generate a widget when a 2-line factual answer or a quick shell command suffices. Use interactive widgets when exploration, step-by-step pacing, or active recall adds genuine clarity.

## 2. Safety Rules (Strictly Enforced by Schema Validator)

- Widgets are **pure declarative JSON** (`schemaVersion: "1.0"`). Never include raw HTML, `<script>`, `eval`, `Function`, or remote asset URLs.
- All file writes must stay inside the active workspace and use the `.genui.json` suffix (or `.html` for exported handouts).
- For `plotter` expressions, use **explicit multiplication** (`2*x`, `A*exp(-gamma*x)*cos(omega*x + phi)`).
  - Allowed operators: `+`, `-`, `*`, `/`, `^` (right-associative power).
  - Allowed constants: `pi`, `e`, `tau`.
  - Allowed functions: `sin`, `cos`, `tan`, `asin`, `acos`, `atan`, `sinh`, `cosh`, `tanh`, `exp`, `log`, `ln`, `log10`, `sqrt`, `abs`, `floor`, `ceil`, `round`, `sign`, `min`, `max`, `pow`, `atan2`.
  - Allowed variables: `x` plus every declared slider `name` (alphanumeric/underscore identifier, never `x` or reserved constant/function names).
  - Keep expressions under 256 characters and use colorblind-safe hex colors (`#0072B2`, `#D55E00`, `#009E73`, `#CC79A7`, `#E69F00`, `#56B4E9`).

## 3. Recommended Tool Workflow

1. Check existing widgets in the workspace with `genui_list_widgets` so you reuse or update related study artifacts instead of scattering duplicates.
2. Author a clean declarative JSON object matching one of the four schemas below (see concrete synthetic templates under `docs/examples/`).
3. Save it with `genui_create_widget(path, widget)` — the tool strictly validates every field and math expression before writing atomically through `ctx.fs`.
4. If the user edits a `.genui.json` file manually, run `genui_validate_widget(path)` to report exact path-level schema or expression diagnostics.
5. After the user answers a quiz or reviews cards in chat, persist mastery state with `genui_record_progress`.
6. When the user wants to share or archive a standalone teaching handout, run `genui_export_html(path, output)` to generate a self-contained offline `.html` file.

## 4. Minimal Schema Reference

Common top-level fields:
- `schemaVersion`: `"1.0"`
- `id`: lowercase slug matching `/^[a-z0-9][a-z0-9_-]{0,63}$/`
- `kind`: `"plotter" | "quiz" | "walkthrough" | "flashcards"`
- `title`: short descriptive title (`<= 120` chars)
- Optional: `description`, `subject`, `tags` (up to 10 strings)

Kind-specific required fields:
- `plotter`: `xDomain: [min, max]`, `sliders: [{ name, label, min, max, step, value, unit? }]`, `curves: [{ id, label, expression, color?, dashed? }]`, optional `yDomain`, `xLabel`, `yLabel`, `samples` (20–600), `annotations`.
- `quiz`: `questions: [{ id, type: "single"|"multi"|"short", prompt, options?, answer, acceptableAnswers?, hint?, explanation, points? }]`, optional `passingScore` (0–100).
- `walkthrough`: `goal`, `steps: [{ id, title, body, formula?, note?, checkpoint?: { prompt, answer } }]`, optional `prerequisites`, `conclusion`.
- `flashcards`: `cards: [{ id, front, back, hint?, tag? }]`.

## 5. Quality Checklist Before Responding

- Every `quiz` question includes a clear `explanation` and ideally a concise `hint`.
- Every `plotter` sets sensible `xDomain`, initial slider values that show the key phenomenon immediately, and at least one reference/envelope curve when helpful.
- Every `walkthrough` breaks reasoning into 3–7 digestible steps with at least one `checkpoint` for active recall.
- Tell the user the exact workspace path of the created `.genui.json` (and `.html` if exported) and remind them they can interact with it directly in the **活页 交互教具** sidebar panel.
