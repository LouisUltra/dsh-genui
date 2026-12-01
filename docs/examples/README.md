# Synthetic GenUI Examples / 合成教具样例

All four `.genui.json` files in this directory are original synthetic fixtures illustrating the four declarative widget kinds supported by `@louisultra/dsh-genui`:

- `harmonic-oscillator.genui.json` (`plotter`): damped harmonic oscillator with 4 sliders and 3 curves (displacement + upper/lower exponential envelopes).
- `linear-algebra-quiz.genui.json` (`quiz`): 3-question self-check covering single-choice, multi-choice, and short-answer questions with hints and explanations.
- `cauchy-schwarz.genui.json` (`walkthrough`): 4-step proof of the inner-product Cauchy-Schwarz inequality with display formulas and self-check checkpoints.
- `probability-deck.genui.json` (`flashcards`): 4-card probability review deck supporting flip and spaced self-rating (`again` / `hard` / `good`).

Copy any file into a workspace (or click **导入示例** in the **活页 交互教具** sidebar panel), or test exporting it via `genui_export_html`.
