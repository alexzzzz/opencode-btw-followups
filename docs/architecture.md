# Architecture and layout

The module map, docs and scripts behind `AGENTS.md`.

## Where things are

- `src/index.ts` is the server entrypoint: it registers the reasoning setting and the transient
  generation hook that applies it to a side question. The side thread itself is shared by both
  entrypoints in `src/thread.ts`.
- `src/thread.ts` owns the thread queue and lifecycle (ask, retry, send, clear, crash, draft and
  reading-place remember, dispose) shared by the terminal and desktop entrypoints, and
  `src/history.ts` owns the recall walk over asked questions, its browse state and the draft it
  keeps on close, and `src/rail.ts` holds the rail glyph drawn as the left rail of questions,
  answers and the composer.
- `src/tui.tsx` is the terminal entrypoint: the command, the badge, the window's lifetime and the
  terminal adapters for the shared thread.
- `src/window.tsx` is the terminal window: thin JSX composition over `src/terminal-controller.ts`
  and the terminal view modules. Reading and scroll state live in `src/reading.ts`.
  `test/tui.test.ts` pins the order of the attributes on the markdown element in
  `src/terminal-turn.tsx`, which is a rule no other test can see.
- `src/terminal-turn.tsx`, `src/terminal-header.tsx`, `src/terminal-footer.tsx`,
  `src/terminal-quick-list.tsx`, `src/terminal-composer.tsx` and `src/terminal-controls.tsx` are
  the terminal view modules: render-only turns and failure notice, header, footer, quick list,
  composer and the shared clickable control.
- `src/dialog-controller.ts` owns the imperative dialog orchestration shared by both windows:
  quick-list open, close and toggle, recall, submit, ask-quick and retry flows, clear
  confirmation, selection-guarded whole-thread copy, thinking-line text, mount focus and draft
  restore, the answer-count effect binding, scroll and frame hooks, deferred work, draft and
  reading-place capture on close, and dispose, with field, scroll and timer adapters injected.
- `src/terminal-controller.ts` adapts the terminal composer field, scroll box, held anchor and
  key events to the shared dialog controller, and owns the terminal key-intent dispatch, modal
  `layer()`, labels and quick-list and panel geometry.
- `src/desktop-controller.ts` adapts the DOM composer, transcript, held anchor, animation-frame
  scheduler and resize observer to the shared dialog controller, and owns the desktop composer,
  root and quick-list keys and labels.
- `src/syntax.ts` is the syntax style a fenced block in an answer is drawn with.
- `src/pointer.ts` turns one top-level block of an answer into the text a click copies, and finds
  the block under the pointer for the rail beside it.
- `src/contract.ts` is the RPC contract both halves import, and the third package export.
- `src/gui/index.tsx` is the desktop entrypoint: commands, the composer pill, the window's
  lifetime and the desktop adapters for the shared thread. `src/gui/dialog.tsx` is the desktop
  window: thin JSX composition over `src/desktop-controller.ts` and `src/gui/view.tsx`.
  `src/gui/view.tsx` holds the render-only turn, transcript, header, quick-list, composer and
  footer views, `src/gui/field.ts` adapts the DOM textarea and measures its rendered visual rows
  for the composer arrow rule, `src/gui/quick-scroll.ts` adapts the DOM quick list and keeps the
  picked row visible, `src/gui/selection.ts` is the desktop DOM selection guard and
  `src/gui/styles.ts` is its stylesheet.
- `src/gui-model.ts` reads the session model and spoken-message count from the session's own
  server client, `src/gui-session.ts` runs its deleted-session event stream and serial model
  refresh, `src/listeners.ts` is the shared handler set both it and the desktop entrypoint use,
  and `src/copy.ts` formats a whole side thread for copying in both halves.
- `src/session-model.ts` adapts the host's session and location catalogue to the pure located-model
  resolver for the terminal entrypoint. The desktop entrypoint uses `src/gui-model.ts` instead.
- `src/dialog.ts` holds the shared dialog helpers (reveal, clear-confirmation timer wiring,
  mode, placeholder and thinking-line wording, clear and retry availability, selection and
  question action flows),
  `src/reading.ts` holds the reading state machine and reading equality, and `src/quick.ts` owns
  the quick-list key decision and its geometry. Both dialogs consume these helpers.
- `src/prompt.ts`, `src/layout.ts`, `src/state.ts`, `src/footer.ts`, `src/header.ts`,
  `src/interaction.ts`, `src/playback.ts`, `src/reasoning.ts`, `src/reasoning-settings.ts` (the
  reasoning setting controller both entrypoints use) and `src/confirm.ts` (the clear-confirmation
  state machine) are pure, and `test/` covers them.
- `README.md` is what a user reads.
- `scripts/config-dir.mjs` resolves the config directory reported by `opencode debug paths config`.
  Deployment and the documented examples use that answer.
- `scripts/release-smoke.mjs` holds the tested host sets and the clean pack, install, import, and
  deployment check.
- `docs/design.md` holds the measurement behind every rule below, plus the install
  evidence and the packaging rules. Read it before you change the dialog, the prompt, the
  install notes or the build.

