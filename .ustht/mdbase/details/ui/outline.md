# UI/UX Outline & Design Invariants

## 2026-12-19
- Strict test invariants (verified by `tests/sleep-ui-constraints.test.ts`):
  - Maximum `15` `[glass]` elements on `/app` (`0` inside modals/drawers).
  - Strictly ZERO CSS color gradients (`linear-gradient`, `radial-gradient`, `conic-gradient`, `bg-gradient-`).
  - Strictly 12-hour AM/PM clock formatting across all UI surfaces; never use `<input type="time">`.
- Two solid-material WCAG-AA themes supported: Refined OLED Obsidian Dark (default) and Warm Alabaster Editorial Light, plus Calm Low-Power Mode (pauses WebGL `NeuralNoise`).
- Mobile Summary prioritizes `SmartLogComposer` above the fold; older meal Digestion Boost tips and already-logged `SleepCard` controls use progressive disclosure to reduce scroll fatigue.
- Power-user flows: `Cmd+K` Command Palette, `/` focus log, `[` / `]` day step, `T` today, `Cmd+Z` Undo Toast, Copy Previous Day's Meals, inline workout editing, persisted Partner Cheers, and CSV/JSON export.
