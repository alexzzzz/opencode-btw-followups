import type { ClearTimer } from "./confirm.ts"
import {
  createDialogController,
  type ComposerField,
  type DialogController,
} from "./dialog-controller.ts"
import { belowLabel, copyLabel } from "./footer.ts"
import { reasoningLabel } from "./header.ts"
import { canClearThread, unmodifiedDeleteKey } from "./interaction.ts"
import type { Timer } from "./playback.ts"
import { quickListDecision, quickMarker, QUICK_PROMPTS } from "./quick.ts"
import { followDecision, type Scrollbox } from "./reading.ts"
import type { ReasoningState } from "./reasoning.ts"
import type { Reading, SideState } from "./state.ts"

export type DesktopField = {
  value: string
  readonly selectionStart: number
  readonly selectionEnd: number
  focus(): void
  setSelectionRange(start: number, end: number): void
}

export type DesktopScroller = {
  scrollTop: number
  readonly clientHeight: number
  readonly scrollHeight: number
  readonly firstElementChild: unknown
  getBoundingClientRect(): { readonly top: number }
}

export type DesktopHeld = {
  readonly isConnected: boolean
  getBoundingClientRect(): { readonly top: number }
}

export type DesktopKeyEvent = {
  readonly key: string
  readonly isComposing?: boolean
  readonly shiftKey: boolean
  readonly altKey: boolean
  readonly ctrlKey: boolean
  readonly metaKey: boolean
  readonly repeat?: boolean
  preventDefault(): void
  stopPropagation?(): void
  stopImmediatePropagation?(): void
}

export type FrameScheduler = {
  request(run: () => void): number
  cancel(id: number): void
}

export type ResizeWatcher = (
  element: DesktopScroller,
  onResize: () => void,
) => (() => void) | undefined

export type DesktopDialogOptions = {
  readonly sessionID: string
  readonly state: () => SideState
  readonly selecting: () => boolean
  readonly modelName: () => string | undefined
  readonly reasoning: () => ReasoningState
  readonly ask: (question: string) => void
  readonly retry: () => void
  readonly clear: () => void
  readonly copy: () => void
  readonly close: () => void
  readonly onClosed: (draft: string, place: Reading | undefined) => void
  readonly revealTimer?: Timer | undefined
  readonly clearTimer?: ClearTimer | undefined
  readonly frames?: FrameScheduler | undefined
  readonly observeResize?: ResizeWatcher | undefined
}

export type DesktopDialogController = DialogController & {
  readonly attachField: (element: DesktopField | undefined) => void
  readonly attachScroller: (element: DesktopScroller | undefined) => void
  readonly attachHeld: (element: DesktopHeld | undefined) => void
  readonly scroller: () => DesktopScroller | undefined
  readonly held: () => DesktopHeld | undefined
  readonly mount: () => void
  readonly needsFrame: () => boolean
  readonly scheduleFrame: () => void
  readonly submit: () => void
  readonly copyThread: () => void
  readonly onInput: () => void
  readonly onFieldKeyDown: (event: DesktopKeyEvent) => void
  readonly onRootKeyDown: (event: DesktopKeyEvent) => void
  readonly onRootKeyUp: (event: DesktopKeyEvent) => void
  readonly onListKeyDown: (event: DesktopKeyEvent) => void
  readonly thinkingText: () => string
  readonly reasoningText: () => string
  readonly canClear: () => boolean
  readonly clearWarning: () => string
  readonly notice: () => string
  readonly copyText: () => string
  readonly marker: () => string
}

const defaultFrames = (): FrameScheduler => ({
  request(run) {
    const request = (
      globalThis as unknown as {
        requestAnimationFrame?: (callback: () => void) => number
      }
    ).requestAnimationFrame
    return request ? request(run) : 0
  },
  cancel(id) {
    const cancel = (
      globalThis as unknown as {
        cancelAnimationFrame?: (id: number) => void
      }
    ).cancelAnimationFrame
    cancel?.(id)
  },
})

type ObserverLike = {
  observe(target: unknown): void
  disconnect(): void
}

const defaultObserveResize: ResizeWatcher = (element, onResize) => {
  const Observer = (
    globalThis as unknown as {
      ResizeObserver?: new (callback: () => void) => ObserverLike
    }
  ).ResizeObserver
  if (typeof Observer !== "function") return undefined
  const observer = new Observer(onResize)
  observer.observe(element)
  const inner = element.firstElementChild
  if (inner !== null && inner !== undefined) observer.observe(inner)
  return () => observer.disconnect()
}

export const createDesktopDialogController = (
  options: DesktopDialogOptions,
): DesktopDialogController => {
  const frames = options.frames ?? defaultFrames()
  const observe = options.observeResize ?? defaultObserveResize
  let fieldElement: DesktopField | undefined
  let scrollerElement: DesktopScroller | undefined
  let heldElement: DesktopHeld | undefined
  let frame = 0
  let started = false
  let suppressScroll = false
  let sticky = true
  let following = false
  let lastHeight = 0
  let resizeDisconnect: (() => void) | undefined

  const fieldAdapter: ComposerField = {
    text: () => fieldElement?.value ?? "",
    setText: (text) => {
      if (fieldElement) fieldElement.value = text
    },
    cursor: () => fieldElement?.selectionStart ?? 0,
    setCursor: (cursor) => {
      fieldElement?.setSelectionRange(cursor, cursor)
    },
    focus: () => {
      fieldElement?.focus()
    },
  }

  const scrollBoxTo = (element: DesktopScroller, top: number) => {
    const maxScrollTop = Math.max(0, element.scrollHeight - element.clientHeight)
    const target = Math.max(0, Math.min(maxScrollTop, Math.round(top)))
    if (Math.round(element.scrollTop) === target) return
    suppressScroll = true
    element.scrollTop = target
    frames.request(() => {
      suppressScroll = false
    })
  }

  const atEnd = () => {
    const element = scrollerElement
    if (!element) return true
    return element.scrollTop + element.clientHeight >= element.scrollHeight - 2
  }

  const heldConnected = () => heldElement !== undefined && heldElement.isConnected

  const adapter: Scrollbox = {
    get scrollTop() {
      return scrollerElement?.scrollTop ?? 0
    },
    get height() {
      return scrollerElement?.clientHeight ?? 0
    },
    get scrollHeight() {
      return scrollerElement?.scrollHeight ?? 0
    },
    get screenY() {
      if (!heldElement || !heldElement.isConnected) return 0
      return heldElement.getBoundingClientRect().top
    },
    get viewport() {
      return { screenY: scrollerElement?.getBoundingClientRect().top ?? 0 }
    },
    get stickyScroll() {
      return sticky
    },
    set stickyScroll(value: boolean) {
      sticky = value
    },
    scrollTo(top: number) {
      if (scrollerElement) scrollBoxTo(scrollerElement, top)
    },
  }

  const core = createDialogController({
    sessionID: options.sessionID,
    state: options.state,
    field: () => (fieldElement ? fieldAdapter : undefined),
    scroll: () => (scrollerElement ? adapter : undefined),
    selecting: options.selecting,
    ask: options.ask,
    retry: options.retry,
    clear: options.clear,
    close: options.close,
    remember: options.onClosed,
    revealTimer: options.revealTimer,
    clearTimer: options.clearTimer,
    recallSetsTyped: true,
    clearHeld: () => {
      heldElement = undefined
    },
    releaseRefs: () => {
      fieldElement = undefined
      scrollerElement = undefined
      heldElement = undefined
    },
    beforeDispose: () => {
      if (frame !== 0) {
        frames.cancel(frame)
        frame = 0
      }
      resizeDisconnect?.()
      resizeDisconnect = undefined
    },
    beforeScrollToEnd: () => {
      sticky = true
    },
    beforeScroll: () => {
      sticky = atEnd()
    },
    afterScrollReading: () => {
      following = atEnd()
    },
    ignoreScroll: () => suppressScroll,
    afterScrollToEnd: () => {
      scheduleFrame()
    },
    afterFrameReading: () => {
      following = atEnd()
    },
    afterFrame: () => {
      if (needsFrame()) scheduleFrame()
    },
    afterAnswerCount: () => {
      scheduleFrame()
    },
  })

  const needsFrame = () => {
    const view = core.view()
    return core.playingTurn() !== undefined || view.hold || view.place !== undefined
  }

  const scheduleFrame = () => {
    if (core.disposing() || !started || frame !== 0) return
    frame = frames.request(() => tickFrame())
  }

  const tickFrame = () => {
    frame = 0
    if (core.disposing()) return
    const element = scrollerElement
    if (!element) return
    const height = element.scrollHeight
    const grew = height > lastHeight
    lastHeight = height
    const playing = core.playingTurn()
    const view = core.view()
    if (
      followDecision({
        following,
        grew,
        hold: playing !== undefined && view.hold,
        restore: view.place !== undefined,
      })
    ) {
      scrollBoxTo(element, element.scrollHeight)
    }
    core.holdFrame(heldConnected())
  }

  const mount = () => {
    frame = frames.request(() => {
      frame = 0
      if (core.disposing()) return
      core.enterTranscript()
      sticky = atEnd()
      following = atEnd()
      lastHeight = scrollerElement?.scrollHeight ?? 0
      started = true
      core.sync()
      if (scrollerElement) {
        const disconnect = observe(scrollerElement, () => scheduleFrame())
        if (disconnect) resizeDisconnect = disconnect
      }
      if (needsFrame()) scheduleFrame()
    })
    core.defer(() => {
      const field = fieldElement
      if (!field) return
      field.focus()
      if (options.state().draft) {
        field.value = options.state().draft
        core.setTyped(field.value.length > 0)
      }
    })
  }

  const submit = () => {
    const field = core.field()
    if (!field) return
    const question = field.text()
    field.setText("")
    core.setTyped(false)
    core.submit(question)
  }

  const onFieldKeyDown = (event: DesktopKeyEvent) => {
    if (event.isComposing) return
    const element = fieldElement
    if (!element) return
    if (
      event.key === "Enter" &&
      !event.shiftKey &&
      !event.altKey &&
      !event.ctrlKey &&
      !event.metaKey
    ) {
      if (core.listed()) return
      event.preventDefault()
      if (element.value.length === 0 && core.retryFailed()) return
      submit()
      return
    }
    if (
      event.key === "ArrowUp" &&
      !event.shiftKey &&
      !event.altKey &&
      !event.ctrlKey &&
      !event.metaKey
    ) {
      if (core.listed()) return
      const start = element.selectionStart
      if (start !== element.selectionEnd) return
      if (start === 0) {
        if (core.recall(-1)) event.preventDefault()
        return
      }
      if (!element.value.slice(0, start).includes("\n")) {
        event.preventDefault()
        element.setSelectionRange(0, 0)
      }
      return
    }
    if (
      event.key === "ArrowDown" &&
      !event.shiftKey &&
      !event.altKey &&
      !event.ctrlKey &&
      !event.metaKey
    ) {
      if (core.listed()) return
      const end = element.selectionEnd
      if (element.selectionStart !== end) return
      if (end === element.value.length) {
        if (core.recall(1)) event.preventDefault()
        return
      }
      if (!element.value.slice(end).includes("\n")) {
        event.preventDefault()
        element.setSelectionRange(element.value.length, element.value.length)
      }
      return
    }
    if (unmodifiedDeleteKey(event)) {
      if (element.value.length > 0) return
      if (!canClearThread(core.mode())) return
      event.preventDefault()
      core.pressClear({
        ...(event.repeat !== undefined ? { repeated: event.repeat } : {}),
      })
    }
  }

  const onRootKeyDown = (event: DesktopKeyEvent) => {
    if (event.isComposing) return
    if (!event.ctrlKey || event.altKey || event.metaKey) return
    if (event.key === "ArrowUp") {
      event.preventDefault()
      event.stopPropagation?.()
      core.toggleList()
      return
    }
    if (event.key === "ArrowDown") {
      event.preventDefault()
      event.stopPropagation?.()
      if (core.listed()) core.closeList()
      else options.close()
    }
  }

  const onRootKeyUp = (event: DesktopKeyEvent) => {
    if (event.key === "Delete") core.releaseClear()
  }

  const onListKeyDown = (event: DesktopKeyEvent) => {
    if (event.isComposing) return
    const decision = quickListDecision(event, core.chosen(), QUICK_PROMPTS)
    if (decision === undefined) return
    event.preventDefault()
    event.stopImmediatePropagation?.()
    core.applyQuickDecision(decision)
  }

  const thinkingText = () =>
    options.modelName() ? `${options.modelName()} is thinking...` : "thinking..."

  const reasoningText = () => reasoningLabel(options.reasoning(), "full")

  const canClear = () => canClearThread(core.mode())

  const clearWarning = () => {
    const count = core.turnCount()
    return count === 1
      ? "click again to clear 1 question"
      : `click again to clear ${count} questions`
  }

  const notice = () => {
    const view = core.view()
    return belowLabel(view.newAnswers, view.below)
  }

  const copyThread = () => {
    if (!options.selecting()) options.copy()
  }

  return {
    ...core,
    attachField: (element) => {
      fieldElement = element
    },
    attachScroller: (element) => {
      scrollerElement = element
    },
    attachHeld: (element) => {
      heldElement = element
    },
    scroller: () => scrollerElement,
    held: () => heldElement,
    mount,
    needsFrame,
    scheduleFrame,
    submit,
    copyThread,
    onInput: core.onFieldInput,
    onFieldKeyDown,
    onRootKeyDown,
    onRootKeyUp,
    onListKeyDown,
    thinkingText,
    reasoningText,
    canClear,
    clearWarning,
    notice,
    copyText: () => copyLabel(core.turnCount()),
    marker: () => quickMarker(QUICK_PROMPTS.length, core.listed()),
  }
}
