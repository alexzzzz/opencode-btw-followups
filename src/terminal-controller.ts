import { createSignal } from "solid-js"
import type { ClearTimer } from "./confirm.ts"
import {
  createDialogController,
  type ComposerField,
  type DialogController,
} from "./dialog-controller.ts"
import {
  belowLabel,
  clearLabel,
  copyLabel,
  footerRow,
  type FooterRow,
} from "./footer.ts"
import { headerRow, type HeaderRow } from "./header.ts"
import { bindings, type Binding, type Intent } from "./interaction.ts"
import { listTranscriptRoom, panelHeights } from "./layout.ts"
import type { Timer } from "./playback.ts"
import { QUICK_PROMPTS, quickCardGeometry, type QuickCardGeometry } from "./quick.ts"
import type { ReasoningState } from "./reasoning.ts"
import type { Scrollbox } from "./reading.ts"
import type { Reading, SideState } from "./state.ts"

export type TerminalComposer = {
  readonly plainText: string
  setText(text: string): void
  cursorOffset: number
  moveCursorUp(): void
  moveCursorDown(): void
  focus(): void
  readonly height: number
}

export type TerminalScroller = {
  readonly scrollTop: number
  readonly height: number
  readonly scrollHeight: number
  stickyScroll: boolean
  scrollTo(top: number): void
  scrollBy(delta: number, unit?: "viewport"): void
  readonly viewport: { readonly screenY: number }
}

export type TerminalAnchor = { readonly screenY: number }

export type TerminalKeyEvent = {
  readonly name?: string
  readonly eventType?: string
  readonly repeated?: boolean
  preventDefault?: () => void
}

export type TerminalDialogOptions = {
  readonly sessionID: string
  readonly state: () => SideState
  readonly rows: () => number
  readonly reasoning: () => ReasoningState
  readonly modelName: () => string | undefined
  readonly selecting: () => boolean
  readonly ask: (question: string) => void
  readonly retry: () => void
  readonly clear: () => void
  readonly close: () => void
  readonly copy: () => void
  readonly remember: (draft: string, place: Reading | undefined) => void
  readonly revealTimer?: Timer | undefined
  readonly clearTimer?: ClearTimer | undefined
}

export type TerminalLayerCommand = Binding & {
  readonly group: "Dialog"
  readonly run: (input?: string, event?: TerminalKeyEvent) => false | void
}

export type TerminalLayer = {
  readonly mode: "modal"
  readonly priority: number
  readonly commands: readonly TerminalLayerCommand[]
}

export type TerminalDialogController = DialogController & {
  readonly attachField: (element: TerminalComposer | undefined) => void
  readonly attachScroller: (element: TerminalScroller | undefined) => void
  readonly attachHeld: (element: TerminalAnchor | undefined) => void
  readonly scroller: () => TerminalScroller | undefined
  readonly held: () => TerminalAnchor | undefined
  readonly width: () => number
  readonly setWidth: (width: number) => void
  readonly composerRows: () => number
  readonly setComposerRows: (rows: number) => void
  readonly mount: () => void
  readonly walk: (direction: -1 | 1) => void
  readonly copyThread: () => void
  readonly onTyped: () => void
  readonly onRelease: (event: TerminalKeyEvent) => void
  readonly frameHold: () => void
  readonly frameTyped: () => void
  readonly runIntent: (
    intent: Intent,
    binding: Binding,
    input: unknown,
    event?: TerminalKeyEvent,
  ) => false | void
  readonly layer: () => TerminalLayer
  readonly footer: () => FooterRow
  readonly confirmText: () => string
  readonly header: () => HeaderRow
  readonly listRoom: () => number
  readonly card: () => QuickCardGeometry
  readonly heights: () => { readonly maxHeight: number; readonly minHeight: number }
  readonly activeQuestion: () => string
  readonly thinkingText: () => string
}

export const createTerminalDialogController = (
  options: TerminalDialogOptions,
): TerminalDialogController => {
  let composer: TerminalComposer | undefined
  let scroller: TerminalScroller | undefined
  let anchor: TerminalAnchor | undefined
  const [width, setWidth] = createSignal(0)
  const [composerRows, setComposerRows] = createSignal(1)

  const fieldAdapter: ComposerField = {
    text: () => composer?.plainText ?? "",
    setText: (text) => {
      composer?.setText(text)
    },
    cursor: () => composer?.cursorOffset ?? 0,
    setCursor: (cursor) => {
      if (composer) composer.cursorOffset = cursor
    },
    focus: () => {
      composer?.focus()
    },
    moveUp: () => {
      composer?.moveCursorUp()
    },
    moveDown: () => {
      composer?.moveCursorDown()
    },
  }

  const scrollAdapter: Scrollbox = {
    get scrollTop() {
      return scroller?.scrollTop ?? 0
    },
    get height() {
      return scroller?.height ?? 0
    },
    get scrollHeight() {
      return scroller?.scrollHeight ?? 0
    },
    get screenY() {
      return anchor?.screenY ?? 0
    },
    get viewport() {
      return { screenY: scroller?.viewport.screenY ?? 0 }
    },
    get stickyScroll() {
      return scroller?.stickyScroll ?? false
    },
    set stickyScroll(value: boolean) {
      if (scroller) scroller.stickyScroll = value
    },
    scrollTo(top: number) {
      scroller?.scrollTo(top)
    },
  }

  const core = createDialogController({
    sessionID: options.sessionID,
    state: options.state,
    field: () => (composer ? fieldAdapter : undefined),
    scroll: () => (scroller ? scrollAdapter : undefined),
    selecting: options.selecting,
    ask: options.ask,
    retry: options.retry,
    clear: options.clear,
    close: options.close,
    remember: options.remember,
    revealTimer: options.revealTimer,
    clearTimer: options.clearTimer,
    clearHeld: () => {
      anchor = undefined
    },
    releaseRefs: () => {
      composer = undefined
      scroller = undefined
      anchor = undefined
    },
  })

  const text = () => composer?.plainText ?? ""

  const walk = (direction: -1 | 1) => {
    const field = core.field()
    if (!field) return
    const before = field.cursor()
    if (direction === -1) field.moveUp?.()
    else field.moveDown?.()
    if (field.cursor() !== before) return
    if (core.recall(direction)) return
    field.setCursor(direction === 1 ? field.text().length : 0)
  }

  const moveScroller = (
    move: (box: TerminalScroller) => void,
    event?: TerminalKeyEvent,
  ) => {
    const active = scroller
    if (!active) return
    move(active)
    event?.preventDefault?.()
    core.onScroll()
  }

  const listRun = (binding: Binding, event?: TerminalKeyEvent) => {
    event?.preventDefault?.()
    const effect = binding.effect()
    if (effect) core.applyListEffect(effect)
  }

  const copyThread = () => {
    if (!options.selecting()) options.copy()
  }

  const runs: Record<
    Intent,
    (binding: Binding, input: unknown, event?: TerminalKeyEvent) => false | void
  > = {
    page_up: (_binding, _input, event) =>
      moveScroller((box) => box.scrollBy(-1, "viewport"), event),
    page_down: (_binding, _input, event) =>
      moveScroller((box) => box.scrollBy(1, "viewport"), event),
    home: (_binding, _input, event) => moveScroller((box) => box.scrollTo(0), event),
    end: (_binding, _input, event) =>
      moveScroller((box) => box.scrollTo(box.scrollHeight), event),
    list: (binding, _input, event) => listRun(binding, event),
    step_down: (binding, _input, event) => listRun(binding, event),
    clear: (_binding, _input, event) => {
      if (text().length > 0) return false
      event?.preventDefault?.()
      core.pressClear(event)
    },
    retry: (_binding, _input, event) => {
      if (text().length > 0) return false
      event?.preventDefault?.()
      core.retryFailed()
    },
    copy_thread: (_binding, _input, event) => {
      event?.preventDefault?.()
      copyThread()
    },
    recall_older: (_binding, _input, event) => {
      event?.preventDefault?.()
      walk(-1)
    },
    recall_newer: (_binding, _input, event) => {
      event?.preventDefault?.()
      walk(1)
    },
    choose_up: (_binding, _input, event) => {
      event?.preventDefault?.()
      core.applyQuickDecision({ action: "move", step: -1 })
    },
    choose_down: (_binding, _input, event) => {
      event?.preventDefault?.()
      core.applyQuickDecision({ action: "move", step: 1 })
    },
    choose: (_binding, _input, event) => {
      event?.preventDefault?.()
      core.applyQuickDecision({
        action: "ask",
        question: QUICK_PROMPTS[core.chosen()],
      })
    },
    close_list: (_binding, _input, event) => {
      event?.preventDefault?.()
      core.applyQuickDecision({ action: "close" })
    },
    queue: () => {},
  }

  const layer = (): TerminalLayer => ({
    mode: "modal",
    priority: 1,
    commands: bindings(() => core.mode()).map((binding) => ({
      ...binding,
      group: "Dialog" as const,
      run: (input?: string, event?: TerminalKeyEvent) =>
        runs[binding.intent](binding, input, event),
    })),
  })

  const mount = () => {
    core.defer(() => {
      const active = composer
      active?.focus()
      if (active && options.state().draft) active.setText(options.state().draft)
    })
    core.defer(() => {
      core.enterTranscript()
      core.sync()
    })
  }

  const frameTyped = () => {
    core.setTyped(text().length > 0)
    setComposerRows(composer?.height ?? 1)
  }

  const footer = () => {
    const view = core.view()
    const right = belowLabel(view.newAnswers, view.below)
    const compact = belowLabel(view.newAnswers, view.below, true)
    return footerRow(core.mode(), width(), copyLabel(core.turnCount()), right, compact)
  }

  const confirmText = () => clearLabel(core.turnCount(), width())

  const header = () =>
    headerRow(
      width(),
      core.countText(),
      core.view().above,
      QUICK_PROMPTS.length,
      core.listed(),
      options.reasoning(),
    )

  const listRoom = () => listTranscriptRoom(options.rows(), composerRows())

  const card = () => quickCardGeometry(QUICK_PROMPTS, width(), listRoom())

  const heights = () =>
    panelHeights({
      rows: options.rows(),
      listed: core.listed(),
      composerRows: composerRows(),
      needed: card().rows,
    })

  const activeQuestion = () => options.state().active ?? ""

  const thinkingText = () =>
    options.modelName() ? `${options.modelName()} is thinking...` : "thinking..."

  return {
    ...core,
    attachField: (element) => {
      composer = element
      if (element) setComposerRows(element.height)
    },
    attachScroller: (element) => {
      scroller = element
    },
    attachHeld: (element) => {
      anchor = element
    },
    scroller: () => scroller,
    held: () => anchor,
    width,
    setWidth,
    composerRows,
    setComposerRows,
    mount,
    walk,
    copyThread,
    onTyped: core.onFieldInput,
    onRelease: (event) => {
      if (event.name === "delete") core.releaseClear()
    },
    frameHold: () => core.holdFrame(anchor !== undefined),
    frameTyped,
    runIntent: (intent, binding, input, event) => runs[intent](binding, input, event),
    layer,
    footer,
    confirmText,
    header,
    listRoom,
    card,
    heights,
    activeQuestion,
    thinkingText,
  }
}
