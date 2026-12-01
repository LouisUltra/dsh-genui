# dsh-genui (GenUI / 活页)

[简体中文](README.md) | English

`@louisultra/dsh-genui` is a declarative interactive teaching-widget plugin for DeepSeek Harness (DSH) and EduWork, addressing ECNU/EduWork #127 for safe education and research UI components. Widgets are stored as strictly validated `.genui.json` workspace artifacts with zero `eval`, zero `Function` constructor, zero `innerHTML`, and zero remote scripts. Licensed under pure MIT.

## Capabilities

The package registers 5 deterministic model tools, 1 bundled original skill, and a 3-tab left-sidebar browser panel:

- `genui_create_widget`: validates four declarative widget schemas (`plotter`, `quiz`, `walkthrough`, `flashcards`) and writes `.genui.json` atomically through `ctx.fs` under a shared per-file write lock honoring `sandboxPolicy`.
- `genui_list_widgets`: scans workspace `.genui.json` artifacts and reports schema status, item counts, and progress summaries with optional kind filtering.
- `genui_validate_widget`: validates a workspace file or inline JSON payload, rejecting unsafe HTML/script keys, undeclared variables, and unsafe math expressions via a pure TypeScript recursive-descent parser.
- `genui_record_progress`: deterministically grades quizzes, updates spaced flashcard ratings (`again` / `hard` / `good`), tracks walkthrough steps/checkpoints, and saves plotter slider presets.
- `genui_export_html`: compiles any `.genui.json` widget into a standalone, zero-dependency offline interactive `.html` handout with strict HTML/JSON escaping and `default-src 'none'` CSP.

The bundled skill `interactive-explainer` guides the agent on choosing the right interactive widget over walls of static text, accompanied by 4 synthetic examples under `docs/examples/`. The browser panel mounts on `sidebar.panellist` (`id: 'genui'`) and `main` with three tabs: Interactive Canvas, Export & Validation, and Skills.

## Development

Requires Node.js `>=24.22.1`. Dev dependencies pin DSH `0.2.2-rc.3` and `@deepseek-ai/cordis` `4.1.0`; peer ranges support `0.2.1-rc.5` and `0.2.2-rc.*`, with zero runtime npm dependencies.

```sh
npm ci
npm run check
npm pack --dry-run --json
```

See [DEVELOPMENT.md](DEVELOPMENT.md) for verification scope and known limitations.
