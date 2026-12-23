import { createEffect, createSignal } from "solid-js"
import type { ClearConfirm, ClearPress, ClearTimer } from "./confirm.ts"
import {
  askQuickPrompt,
  createAnswerReveal,
  createDialogClearConfirm,
  deferUnlessDisposed,
  dialogMode,
  dialogPlaceholder,
  recallQuestion,
  retryAvailable,
  retryFailedQuestion,
  submitQuestion,
  thinkingLabel,
  type AnswerReveal,
} from "./dialog.ts"
import { countLabel } from "./footer.ts"
import { NOT_BROWSING, draftOnClose, recalled, type Browse } from "./history.ts"
import type { InteractionMode, ListEffect } from "./interaction.ts"
import type { Timer } from "./playback.ts"
import {
  applyQuickDecision as applyQuick,
  QUICK_PROMPTS,
  type QuickDecision,
} from "./quick.ts"
import { createReading, sameReadingView, type ReadingView, type Scrollbox } from "./reading.ts"
import type { Reading, SideState } from "./state.ts"

export type ComposerField = {
  text(): string
  setText(text: string): void
  cursor(): number
  setCursor(cursor: number): void
  focus(): void
  moveUp?(): void
  moveDown?(): void
}

export type DialogControllerOptions = {
  readonly sessionID: string
  readonly state: () => SideState
  readonly field: () => ComposerField | undefined
  readonly scroll: () => Scrollbox | undefined
  readonly selecting: () => boolean
  readonly modelName: () => string | undefined
  readonly ask: (question: string) => void
  readonly retry: () => void
  readonly clear: () => void
  readonly copy: () => void
  readonly close: () => void
  readonly remember: (draft: string, place: Reading | undefined) => void
  readonly revealTimer?: Timer | undefined
  readonly clearTimer?: ClearTimer | undefined
  readonly recallSetsTyped?: boolean | undefined
  readonly restoreSetsTyped?: boolean | undefined
  readonly clearHeld?: (() => void) | undefined
  readonly releaseRefs?: (() => void) | undefined
  readonly beforeDispose?: (() => void) | undefined
  readonly beforeScrollToEnd?: (() => void) | undefined
  readonly beforeScroll?: (() => void) | undefined
  readonly afterScrollReading?: (() => void) | undefined
  readonly ignoreScroll?: (() => boolean) | undefined
  readonly afterScrollToEnd?: (() => void) | undefined
  readonly afterFrameReading?: (() => void) | undefined
  readonly afterFrame?: (() => void) | undefined
  readonly afterAnswerCount?: (() => void) | undefined
}

export type DialogController = {
  readonly reading: ReturnType<typeof createReading>
  readonly playback: AnswerReveal["playback"]
  readonly answerText: AnswerReveal["answerText"]
  readonly answerStreaming: AnswerReveal["answerStreaming"]
  readonly playingTurn: AnswerReveal["playingTurn"]
  readonly view: () => ReadingView
  readonly sync: () => void
  readonly turnCount: () => number
  readonly mode: () => InteractionMode
  readonly placeholder: () => string
  readonly thinkingText: () => string
  readonly countText: () => string
  readonly retryAvailable: () => boolean
  readonly listed: () => boolean
  readonly chosen: () => number
  readonly setChosen: (index: number) => void
  readonly browse: () => Browse
  readonly typed: () => boolean
  readonly setTyped: (typed: boolean) => void
  readonly armed: () => boolean
  readonly clearing: ClearConfirm
  readonly disposing: () => boolean
  readonly field: () => ComposerField | undefined
  readonly scrollBox: () => Scrollbox | undefined
  readonly openList: () => void
  readonly closeList: () => void
  readonly toggleList: () => void
  readonly applyListEffect: (effect: ListEffect) => void
  readonly applyQuickDecision: (decision: QuickDecision | undefined) => boolean
  readonly recall: (direction: -1 | 1) => boolean
  readonly askQuick: (question: string) => boolean
  readonly submit: (question: string) => void
  readonly retryFailed: () => boolean
  readonly clearClick: () => void
  readonly pressClear: (event?: ClearPress) => void
  readonly releaseClear: () => void
  readonly disarmClear: () => void
  readonly copyThread: () => void
  readonly mountComposer: () => void
  readonly onFieldInput: () => void
  readonly resetBrowse: () => void
  readonly enterTranscript: () => void
  readonly scrollToEnd: () => void
  readonly onScroll: () => void
  readonly holdFrame: (held: boolean) => void
  readonly onAnswerCount: (count: number) => void
  readonly trackAnswerCount: (count: () => number) => void
  readonly defer: (run: () => void) => void
  readonly dispose: () => void
}

export const createDialogController = (options: DialogControllerOptions): DialogController => {
  const state = options.state
  const reading = createReading(state().place, state().turns.length)
  const [readingView, setReadingView] = createSignal(reading.view(), {
    equals: sameReadingView,
  })
  const [listed, setListed] = createSignal(false)
  const [chosen, setChosen] = createSignal(0)
  const [browse, setBrowse] = createSignal<Browse>(NOT_BROWSING)
  const [typed, setTyped] = createSignal(false)
  const [armed, setArmed] = createSignal(false)
  let disposing = false

  const sync = () => setReadingView(reading.view())
  const turnCount = () => state().turns.length
  const mode = (): InteractionMode =>
    dialogMode(state(), typed(), listed(), readingView())
  const resetBrowse = () => setBrowse(NOT_BROWSING)

  const { playback, answerText, answerStreaming, playingTurn } = createAnswerReveal(
    options.sessionID,
    () => state(),
    options.revealTimer,
  )

  const clearing = createDialogClearConfirm(
    {
      count: turnCount,
      clear: () => {
        playback.stop()
        options.clearHeld?.()
        reading.clear()
        options.clear()
        sync()
      },
      onArmed: setArmed,
    },
    options.clearTimer,
  )

  const closeList = () => {
    if (!listed()) return
    setListed(false)
    if (!disposing) options.field()?.focus()
  }

  const openList = () => {
    setChosen(0)
    setListed(true)
    if (!disposing) options.field()?.focus()
  }

  const toggleList = () => {
    if (listed()) closeList()
    else openList()
  }

  const applyListEffect = (effect: ListEffect) => {
    if (effect === "close-window") {
      options.close()
      return
    }
    if (effect === "open") {
      openList()
      return
    }
    closeList()
  }

  const recall = (direction: -1 | 1): boolean => {
    const field = options.field()
    if (!field) return false
    const move = recalled(
      state().asked,
      browse(),
      direction,
      field.text(),
      field.cursor(),
    )
    return recallQuestion(move, {
      disarm: clearing.disarm,
      setBrowse,
      setText: (text) => field.setText(text),
      setCursor: (cursor) => field.setCursor(cursor),
      ...(options.recallSetsTyped === true ? { setTyped } : {}),
    })
  }

  const scrollToEnd = () => {
    const box = options.scroll()
    if (!box) return
    options.beforeScrollToEnd?.()
    box.scrollTo(box.scrollHeight)
    reading.onScroll(box, turnCount())
    options.afterScrollReading?.()
    sync()
    options.afterScrollToEnd?.()
  }

  const onScroll = () => {
    if (options.ignoreScroll?.()) return
    const box = options.scroll()
    if (!box) return
    options.beforeScroll?.()
    reading.onScroll(box, turnCount())
    options.afterScrollReading?.()
    sync()
  }

  const holdFrame = (held: boolean) => {
    const box = options.scroll()
    if (!box) return
    reading.onFrame(box, turnCount(), playingTurn(), held)
    options.afterFrameReading?.()
    sync()
    options.afterFrame?.()
  }

  const enterTranscript = () => {
    reading.entered(options.scroll())
  }

  const onAnswerCount = (count: number) => {
    const apply = () => {
      reading.onAnswer(count, options.scroll())
      sync()
      options.afterAnswerCount?.()
    }
    if (count === 0) {
      apply()
      return
    }
    deferUnlessDisposed(() => disposing, apply)
  }

  const defer = (run: () => void) => {
    deferUnlessDisposed(() => disposing, run)
  }

  const copyThread = () => {
    if (!options.selecting()) options.copy()
  }

  const mountComposer = () => {
    defer(() => {
      const field = options.field()
      if (!field) return
      field.focus()
      const draft = state().draft
      if (!draft) return
      field.setText(draft)
      if (options.restoreSetsTyped === true) setTyped(draft.length > 0)
    })
  }

  const trackAnswerCount = (count: () => number) => {
    createEffect(() => {
      onAnswerCount(count())
    })
  }

  const dispose = () => {
    if (disposing) return
    disposing = true
    options.beforeDispose?.()
    playback.stop()
    clearing.disarm()
    const field = options.field()
    const draft = draftOnClose(browse(), field?.text() ?? "")
    const box = options.scroll()
    const place = box
      ? {
          top: Math.round(box.scrollTop),
          height: box.height,
          scrollHeight: box.scrollHeight,
        }
      : reading.view().place
    options.remember(draft, place)
    options.releaseRefs?.()
  }

  const askQuick = (question: string): boolean =>
    askQuickPrompt(
      {
        selecting: options.selecting,
        disarm: clearing.disarm,
        closeList,
        scrollToEnd,
        ask: options.ask,
      },
      question,
    )

  const applyQuickDecision = (decision: QuickDecision | undefined): boolean =>
    applyQuick(decision, QUICK_PROMPTS, {
      chosen,
      choose: setChosen,
      closeList,
      ask: askQuick,
    })

  const submit = (question: string): void =>
    submitQuestion(
      {
        clearField: () => {
          options.field()?.setText("")
          setTyped(false)
        },
        disarm: clearing.disarm,
        resetBrowse,
        closeList,
        scrollToEnd,
        ask: options.ask,
      },
      question,
    )

  const retryFailed = (): boolean =>
    retryFailedQuestion({
      fieldText: () => options.field()?.text() ?? "",
      selecting: options.selecting,
      state,
      mode,
      disarm: clearing.disarm,
      resetBrowse,
      closeList,
      scrollToEnd,
      retry: options.retry,
    })

  const onFieldInput = () => {
    const text = options.field()?.text() ?? ""
    setTyped(text.length > 0)
    closeList()
    if (text.length === 0) return
    clearing.disarm()
  }

  return {
    reading,
    playback,
    answerText,
    answerStreaming,
    playingTurn,
    view: readingView,
    sync,
    turnCount,
    mode,
    placeholder: () => dialogPlaceholder(state()),
    thinkingText: () => thinkingLabel(options.modelName()),
    countText: () => countLabel(turnCount(), state().pending.length),
    retryAvailable: () => retryAvailable(state(), mode()),
    listed,
    chosen,
    setChosen,
    browse,
    typed,
    setTyped,
    armed,
    clearing,
    disposing: () => disposing,
    field: options.field,
    scrollBox: options.scroll,
    openList,
    closeList,
    toggleList,
    applyListEffect,
    applyQuickDecision,
    recall,
    askQuick,
    submit,
    retryFailed,
    clearClick: () => {
      clearing.press()
      clearing.release()
    },
    pressClear: (event) => clearing.press(event),
    releaseClear: () => clearing.release(),
    disarmClear: () => clearing.disarm(),
    copyThread,
    mountComposer,
    onFieldInput,
    resetBrowse,
    enterTranscript,
    scrollToEnd,
    onScroll,
    holdFrame,
    onAnswerCount,
    trackAnswerCount,
    defer,
    dispose,
  }
}
