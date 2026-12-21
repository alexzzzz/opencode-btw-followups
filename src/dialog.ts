import { createMemo, createSignal } from "solid-js"
import {
  createClearConfirm,
  timeoutTimer,
  type ClearConfirm,
  type ClearConfirmOptions,
} from "./confirm.ts"
import { retryQuestion, type InteractionMode } from "./interaction.ts"
import {
  createAnswerPlayback,
  type AnswerPlayback,
  type PlayableTurn,
  type Timer,
} from "./playback.ts"
import type { ReadingView } from "./reading.ts"
import type { SideState } from "./state.ts"

export type AnswerReveal = {
  readonly playback: AnswerPlayback
  readonly answerText: (index: number) => string
  readonly playingTurn: () => PlayableTurn | undefined
}

export const createAnswerReveal = (
  sessionID: string,
  state: () => SideState,
): AnswerReveal => {
  const [revealed, setRevealed] = createSignal(0)
  const timer: Timer = {
    every(ms, tick) {
      const id = setInterval(() => {
        tick()
        setRevealed((n) => n + 1)
      }, ms)
      return () => clearInterval(id)
    },
  }
  const playableTurns = createMemo(() => state().turns.map((item) => item.turn))
  const playback = createAnswerPlayback(sessionID, () => playableTurns(), timer)
  const answerText = (index: number) => {
    const turns = playableTurns()
    const answer = turns[index]?.answer ?? ""
    if (index !== turns.length - 1) return answer.trimEnd()
    revealed()
    return playback.text(index)
  }
  const playingTurn = () => {
    const newest = playableTurns().at(-1)
    return playback.revealing() ? newest : undefined
  }
  return { playback, answerText, playingTurn }
}

export const createDialogClearConfirm = (
  options: Omit<ClearConfirmOptions, "timer">,
): ClearConfirm => createClearConfirm({ ...options, timer: timeoutTimer() })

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

export const canClearThread = (mode: InteractionMode): boolean =>
  mode.hasTurns && !mode.waiting && !mode.listed && !mode.typed

export const retryAvailable = (state: SideState, mode: InteractionMode): boolean =>
  Boolean(state.failure?.question) && retryQuestion(mode)
