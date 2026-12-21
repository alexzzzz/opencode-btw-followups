import type { Reading } from "./state.ts"

export type Scrollbox = {
  scrollTop: number
  height: number
  scrollHeight: number
  screenY: number
  viewport: { screenY: number }
  stickyScroll: boolean
  scrollTo(top: number): void
}

export type ReadingView = {
  readonly above: number
  readonly below: number
  readonly newAnswers: number
  readonly hold: boolean
  readonly place: Reading | undefined
}

export type AnswerIdentity = object | string | number

export const sameReading = (
  left: Reading | undefined,
  right: Reading | undefined,
): boolean =>
  left === right ||
  (left !== undefined &&
    right !== undefined &&
    left.top === right.top &&
    left.height === right.height &&
    left.scrollHeight === right.scrollHeight)

export const sameReadingView = (before: ReadingView, now: ReadingView): boolean =>
  before.above === now.above &&
  before.below === now.below &&
  before.newAnswers === now.newAnswers &&
  before.hold === now.hold &&
  sameReading(before.place, now.place)

export type FollowFrame = {
  readonly following: boolean
  readonly grew: boolean
  readonly hold: boolean
  readonly restore: boolean
}

export const followDecision = (frame: FollowFrame): boolean =>
  frame.following && frame.grew && !frame.hold && !frame.restore

export const createReading = (place: Reading | undefined, turns: number) => {
  let saved = place
  let seen = turns
  let transcriptTurns = turns
  let holding = false
  let lastAnswer: AnswerIdentity | undefined = undefined
  let scrolledByHand = false
  let above = 0
  let below = 0
  let newAnswers = 0
  let measuredHeight: number | undefined = undefined

  const atEnd = (box: Scrollbox) => box.scrollTop + box.height >= box.scrollHeight - 2

  const readToEnd = (count: number) => {
    seen = count
    newAnswers = 0
  }

  const resetTranscript = () => {
    seen = 0
    newAnswers = 0
    saved = undefined
    measuredHeight = undefined
  }

  const measure = (box: Scrollbox) => {
    if (saved) {
      const bottom = saved.top + saved.height >= saved.scrollHeight - 2
      const hidden = Math.max(0, box.scrollHeight - box.height)
      const fits = box.scrollHeight <= box.height
      if (box.scrollHeight >= saved.scrollHeight) {
        const target = bottom ? box.scrollHeight : saved.top
        saved = undefined
        box.scrollTo(target)
      } else if (box.scrollHeight > 0 && (fits || box.scrollHeight === measuredHeight)) {
        const target = bottom ? (fits ? hidden : box.scrollHeight) : Math.min(saved.top, hidden)
        saved = undefined
        box.scrollTo(target)
      } else {
        measuredHeight = box.scrollHeight
      }
    }
    const hidden = Math.max(0, box.scrollHeight - box.height)
    const top = Math.max(0, Math.min(hidden, Math.round(box.scrollTop)))
    above = top
    below = hidden - top
  }

  const settle = (box: Scrollbox, count: number) => {
    if (atEnd(box)) readToEnd(count)
  }

  return {
    entered(box: Scrollbox | undefined) {
      if (box) measure(box)
    },
    onFrame(
      box: Scrollbox | undefined,
      count: number,
      playing: AnswerIdentity | undefined,
      held: boolean,
    ) {
      if (!box) return
      measure(box)
      if (playing === undefined) {
        holding = false
      } else if (playing !== lastAnswer) {
        holding = (atEnd(box) || holding) && held
        scrolledByHand = false
      }
      lastAnswer = playing
      if (playing !== undefined && holding && !scrolledByHand && held) {
        if (box.stickyScroll) box.stickyScroll = false
        const start = Math.round(box.scrollTop + box.screenY - box.viewport.screenY)
        const most = Math.max(0, box.scrollHeight - box.height)
        box.scrollTo(Math.max(0, Math.min(most, start)))
        settle(box, count)
        return
      }
      if (!box.stickyScroll) box.stickyScroll = true
      settle(box, count)
    },
    onScroll(box: Scrollbox | undefined, count: number) {
      if (!box) return
      scrolledByHand = true
      measure(box)
      settle(box, count)
    },
    onAnswer(count: number, box: Scrollbox | undefined) {
      if (count === 0) {
        if (transcriptTurns > 0) resetTranscript()
        transcriptTurns = 0
        return
      }
      transcriptTurns = count
      if (!box || atEnd(box)) {
        readToEnd(count)
        return
      }
      const missed = count - seen
      if (missed > 0) newAnswers = missed
    },
    clear() {
      resetTranscript()
      transcriptTurns = 0
    },
    view(): ReadingView {
      return { above, below, newAnswers, hold: holding && !scrolledByHand, place: saved }
    },
  }
}
