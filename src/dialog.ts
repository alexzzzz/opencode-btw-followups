import { createMemo, createSignal } from "solid-js"
import {
  createClearConfirm,
  timeoutTimer,
  type ClearConfirm,
  type ClearConfirmOptions,
  type ClearTimer,
} from "./confirm.ts"
import { retryQuestion, type InteractionMode } from "./interaction.ts"
import type { Browse, Recall } from "./history.ts"
import {
  createAnswerPlayback,
  type AnswerPlayback,
  type PlayableTurn,
  type Timer,
} from "./playback.ts"
import type { ReadingView } from "./reading.ts"
import type { SideState } from "./state.ts"

export { canClearThread, unmodifiedDeleteKey } from "./interaction.ts"

export type AnswerReveal = {
  readonly playback: AnswerPlayback
  readonly answerText: (index: number) => string
  readonly answerStreaming: (index: number) => boolean
  readonly playingTurn: () => PlayableTurn | undefined
}

const hostInterval = (): Timer => ({
  every(ms, tick) {
    const id = setInterval(tick, ms)
    return () => clearInterval(id)
  },
})

export const createAnswerReveal = (
  sessionID: string,
  state: () => SideState,
  timer: Timer = hostInterval(),
): AnswerReveal => {
  const [revealed, setRevealed] = createSignal(0)
  const ticker: Timer = {
    every(ms, tick) {
      return timer.every(ms, () => {
        tick()
        setRevealed((n) => n + 1)
      })
    },
  }
  const playableTurns = createMemo(() => state().turns.map((item) => item.turn))
  const playback = createAnswerPlayback(sessionID, () => playableTurns(), ticker)
  const answerText = (index: number) => {
    const turns = playableTurns()
    const answer = turns[index]?.answer ?? ""
    if (index !== turns.length - 1) return answer.trimEnd()
    revealed()
    return playback.text(index)
  }
  const revealingNewest = () => {
    revealed()
    return playback.revealing()
  }
  const answerStreaming = (index: number) => {
    const turns = playableTurns()
    return index === turns.length - 1 && revealingNewest()
  }
  const playingTurn = () => {
    const newest = playableTurns().at(-1)
    return revealingNewest() ? newest : undefined
  }
  return { playback, answerText, answerStreaming, playingTurn }
}

export const createDialogClearConfirm = (
  options: Omit<ClearConfirmOptions, "timer">,
  timer: ClearTimer = timeoutTimer(),
): ClearConfirm => createClearConfirm({ ...options, timer })

export const dialogMode = (
  state: SideState,
  typed: boolean,
  listed: boolean,
  view: ReadingView,
): InteractionMode => ({
  waiting: state.active !== undefined,
  typed,
  listed,
  hasTurns: state.turns.length > 0,
  canRetry: state.paused && state.failure?.question !== undefined,
  canJump: view.above > 0 || view.below > 0,
})

export const dialogPlaceholder = (state: SideState): string =>
  state.active !== undefined
    ? "ask to queue the next"
    : state.paused
      ? "ask to resume the queue"
      : "ask a side question"

export const thinkingLabel = (modelName: string | undefined): string =>
  modelName ? `${modelName} is thinking...` : "thinking..."

export const deferUnlessDisposed = (
  disposing: () => boolean,
  run: () => void,
): void => {
  queueMicrotask(() => {
    if (disposing()) return
    run()
  })
}

export const retryAvailable = (state: SideState, mode: InteractionMode): boolean =>
  Boolean(state.failure?.question) && retryQuestion(mode)

export const selectionActive = (dragging: boolean, text: string): boolean =>
  dragging || text !== ""

export type QuestionFlow = {
  readonly clearField?: () => void
  readonly disarm: () => void
  readonly closeList: () => void
  readonly scrollToEnd: () => void
  readonly ask: (question: string) => void
}

export const askQuickPrompt = (
  flow: QuestionFlow & { readonly selecting: () => boolean },
  question: string,
): boolean => {
  if (flow.selecting()) return false
  flow.disarm()
  flow.closeList()
  flow.scrollToEnd()
  flow.ask(question)
  return true
}

export const submitQuestion = (
  flow: QuestionFlow & { readonly resetBrowse: () => void },
  question: string,
): void => {
  if (question.trim().length === 0) return
  flow.clearField?.()
  flow.disarm()
  flow.resetBrowse()
  flow.closeList()
  flow.scrollToEnd()
  flow.ask(question)
}

export type RetryFlow = {
  readonly fieldText: () => string
  readonly selecting: () => boolean
  readonly state: () => SideState
  readonly mode: () => InteractionMode
  readonly disarm: () => void
  readonly resetBrowse: () => void
  readonly closeList: () => void
  readonly scrollToEnd: () => void
  readonly retry: () => void
}

export type RecallFlow = {
  readonly disarm: () => void
  readonly setBrowse: (browse: Browse) => void
  readonly setText: (text: string) => void
  readonly setCursor: (cursor: number) => void
  readonly setTyped?: (typed: boolean) => void
}

export const recallQuestion = (move: Recall | undefined, flow: RecallFlow): boolean => {
  if (!move) return false
  if (move.text.length > 0) flow.disarm()
  flow.setBrowse(move.browse)
  flow.setText(move.text)
  flow.setCursor(move.cursor)
  flow.setTyped?.(move.text.length > 0)
  return true
}

export const retryFailedQuestion = (flow: RetryFlow): boolean => {
  if (flow.fieldText().length > 0) return false
  if (flow.selecting() || !retryAvailable(flow.state(), flow.mode())) return false
  flow.disarm()
  flow.resetBrowse()
  flow.closeList()
  flow.scrollToEnd()
  flow.retry()
  return true
}
