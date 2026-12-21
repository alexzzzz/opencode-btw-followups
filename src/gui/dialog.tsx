import {
  type Accessor,
  createEffect,
  createMemo,
  createSignal,
  For,
  onCleanup,
  onMount,
  Show,
} from "solid-js"
import type { Context } from "@opencode/plugin/gui"
import { createClearConfirm } from "../confirm.ts"
import { belowLabel, copyLabel, countLabel } from "../footer.ts"
import { reasoningLabel } from "../header.ts"
import { NOT_BROWSING, draftOnClose, recalled, type Browse } from "../history.ts"
import { retryQuestion, type InteractionMode } from "../interaction.ts"
import { createAnswerPlayback, type Timer } from "../playback.ts"
import { QUICK_PROMPTS, nextChoice, quickMarker } from "../quick.ts"
import { createReading, type ReadingView, type Scrollbox } from "../reading.ts"
import { type ReasoningState } from "../reasoning.ts"
import { gapBelow, movedSinceLast, type Failure, type Reading, type SideState } from "../state.ts"

export type ThreadDialogProps = {
  readonly ctx: Context
  readonly sessionID: string
  readonly state: () => SideState
  readonly spoken: () => number
  readonly modelName: () => string | undefined
  readonly reasoning: () => ReasoningState
  readonly canToggleReasoning: () => boolean
  readonly onReasoning: () => void
  readonly ask: (question: string) => void
  readonly retry: () => void
  readonly clear: () => void
  readonly copy: () => void
  readonly close: () => void
  readonly onClosed: (draft: string, place: Reading | undefined) => void
}

function TurnView(props: {
  readonly ctx: Context
  readonly question: string
  readonly answer?: () => string
  readonly waiting?: boolean
  readonly carriedOn?: () => boolean
  readonly anchor?: (element: HTMLDivElement) => void
}) {
  const ctx = props.ctx

  return (
    <div class="btw-turn">
      <div
        class="btw-question"
        classList={{ "btw-question-waiting": props.waiting === true }}
        ref={(element) => {
          props.anchor?.(element)
        }}
      >
        {props.question}
      </div>
      <Show when={props.answer}>
        <div class="btw-answer">
          <ctx.ui.Markdown text={props.answer!()} class="btw-markdown" />
        </div>
        <Show when={props.carriedOn?.()}>
          <div class="btw-gap" role="separator">
            the session behind btw carried on
          </div>
        </Show>
      </Show>
    </div>
  )
}

export function ThreadDialog(props: ThreadDialogProps) {
  const ctx = props.ctx
  let field: HTMLTextAreaElement | undefined
  let scroller: HTMLDivElement | undefined
  let held: HTMLDivElement | undefined
  let disposing = false
  let frame = 0
  let suppressScroll = false
  let manualScroll = false
  let sticky = true

  const reading = createReading(props.state().place, props.state().turns.length)
  const sameView = (before: ReadingView, now: ReadingView) =>
    before.above === now.above &&
    before.below === now.below &&
    before.newAnswers === now.newAnswers &&
    before.hold === now.hold &&
    before.place === now.place
  const [readingView, setReadingView] = createSignal(reading.view(), { equals: sameView })
  const sync = () => setReadingView(reading.view())

  const scrollBoxTo = (element: HTMLDivElement, top: number) => {
    suppressScroll = true
    element.scrollTop = top
    requestAnimationFrame(() => {
      suppressScroll = false
    })
  }

  const adapter: Scrollbox = {
    get scrollTop() {
      return scroller?.scrollTop ?? 0
    },
    get height() {
      return scroller?.clientHeight ?? 0
    },
    get scrollHeight() {
      return scroller?.scrollHeight ?? 0
    },
    get screenY() {
      if (!held || !held.isConnected) return 0
      return held.getBoundingClientRect().top
    },
    get viewport() {
      return { screenY: scroller?.getBoundingClientRect().top ?? 0 }
    },
    get stickyScroll() {
      return sticky
    },
    set stickyScroll(value: boolean) {
      sticky = value
    },
    scrollTo(top: number) {
      if (scroller) scrollBoxTo(scroller, top)
    },
  }
  const box = (): Scrollbox | undefined => (scroller ? adapter : undefined)
  const heldConnected = () => held !== undefined && held.isConnected
  const atEnd = () => {
    if (!scroller) return true
    return scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2
  }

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
  const playableTurns = createMemo(() => props.state().turns.map((item) => item.turn))
  const playback = createAnswerPlayback(props.sessionID, () => playableTurns(), timer)
  const answerText = (index: number) => {
    const turns = playableTurns()
    const answer = turns[index]?.answer ?? ""
    if (index !== turns.length - 1) return answer.trimEnd()
    revealed()
    return playback.text(index)
  }

  const [typed, setTyped] = createSignal(false)
  const [listed, setListed] = createSignal(false)
  const [chosen, setChosen] = createSignal(0)
  const [browse, setBrowse] = createSignal<Browse>(NOT_BROWSING)
  const [armed, setArmed] = createSignal(false)

  const clearing = createClearConfirm({
    count: () => props.state().turns.length,
    clear: () => {
      playback.stop()
      held = undefined
      reading.clear()
      props.clear()
      sync()
    },
    timer: {
      now: () => Date.now(),
      after: (ms: number, run: () => void) => {
        const id = setTimeout(run, ms)
        return () => clearTimeout(id)
      },
    },
    onArmed: setArmed,
  })

  const turnCount = () => props.state().turns.length
  const selecting = () => {
    const selection = window.getSelection()
    return selection !== null && selection.toString() !== ""
  }
  const mode = (): InteractionMode => ({
    waiting: props.state().active !== undefined,
    typed: typed(),
    listed: listed(),
    hasTurns: turnCount() > 0,
    canRetry: props.state().paused && props.state().failure?.question !== undefined,
    canJump: readingView().above > 0 || readingView().below > 0,
  })

  function closeList() {
    if (!listed()) return
    setListed(false)
    if (!disposing) field?.focus()
  }

  function openList() {
    setChosen(0)
    setListed(true)
  }

  function toggleList() {
    if (listed()) closeList()
    else openList()
  }

  function scrollToEnd() {
    const element = scroller
    if (!element) return
    manualScroll = false
    sticky = true
    scrollBoxTo(element, element.scrollHeight)
    reading.onScroll(adapter, turnCount())
    sync()
  }

  function onScroll() {
    if (suppressScroll) return
    const element = scroller
    if (!element) return
    manualScroll = !atEnd()
    sticky = !manualScroll
    reading.onScroll(adapter, turnCount())
    sync()
  }

  function playingTurn() {
    const newest = playableTurns().at(-1)
    return playback.revealing() ? newest : undefined
  }

  function tickFrame() {
    if (disposing) return
    const element = scroller
    if (element) {
      if (sticky && !manualScroll) scrollBoxTo(element, element.scrollHeight)
      reading.onFrame(adapter, turnCount(), playingTurn(), heldConnected())
      if (sticky && !manualScroll) scrollBoxTo(element, element.scrollHeight)
      sync()
    }
    frame = requestAnimationFrame(tickFrame)
  }

  function recall(direction: -1 | 1): boolean {
    const element = field
    if (!element) return false
    const move = recalled(
      props.state().asked,
      browse(),
      direction,
      element.value,
      element.selectionStart,
    )
    if (!move) return false
    setBrowse(move.browse)
    element.value = move.text
    element.setSelectionRange(move.cursor, move.cursor)
    setTyped(move.text.length > 0)
    return true
  }

  function askQuick(question: string) {
    if (selecting()) return
    clearing.disarm()
    closeList()
    scrollToEnd()
    props.ask(question)
  }

  function submit() {
    const element = field
    if (!element) return
    const question = element.value
    element.value = ""
    setTyped(false)
    clearing.disarm()
    setBrowse(NOT_BROWSING)
    closeList()
    scrollToEnd()
    props.ask(question)
  }

  function retryFailed(): boolean {
    if ((field?.value.length ?? 0) > 0) return false
    if (selecting() || !props.state().failure?.question || !retryQuestion(mode())) return false
    clearing.disarm()
    setBrowse(NOT_BROWSING)
    closeList()
    scrollToEnd()
    props.retry()
    return true
  }

  function clearClick() {
    clearing.press()
    clearing.release()
  }

  function onInput() {
    const element = field
    if (!element) return
    setTyped(element.value.length > 0)
    closeList()
    if (element.value.length > 0) clearing.disarm()
  }

  function onFieldKeyDown(event: KeyboardEvent) {
    if (event.isComposing) return
    const element = field
    if (!element) return
    if (
      event.key === "Enter" &&
      !event.shiftKey &&
      !event.altKey &&
      !event.ctrlKey &&
      !event.metaKey
    ) {
      if (listed()) return
      event.preventDefault()
      if (element.value.length === 0 && retryFailed()) return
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
      if (listed()) return
      const start = element.selectionStart
      if (start !== element.selectionEnd) return
      if (start === 0) {
        if (recall(-1)) event.preventDefault()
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
      if (listed()) return
      const end = element.selectionEnd
      if (element.selectionStart !== end) return
      if (end === element.value.length) {
        if (recall(1)) event.preventDefault()
        return
      }
      if (!element.value.slice(end).includes("\n")) {
        event.preventDefault()
        element.setSelectionRange(element.value.length, element.value.length)
      }
      return
    }
    if (event.key === "Delete") {
      if (element.value.length > 0) return
      if (listed()) return
      const state = props.state()
      if (state.active !== undefined || state.turns.length === 0) return
      event.preventDefault()
      clearing.press({ repeated: event.repeat })
    }
  }

  function onRootKeyDown(event: KeyboardEvent) {
    if (!event.ctrlKey || event.altKey || event.metaKey) return
    if (event.key === "ArrowUp") {
      event.preventDefault()
      event.stopPropagation()
      toggleList()
      return
    }
    if (event.key === "ArrowDown") {
      event.preventDefault()
      event.stopPropagation()
      if (listed()) closeList()
      else props.close()
    }
  }

  function onRootKeyUp(event: KeyboardEvent) {
    if (event.key === "Delete") clearing.release()
  }

  const placeholder = () =>
    props.state().active !== undefined
      ? "ask to queue the next"
      : props.state().paused
        ? "ask to resume the queue"
        : "ask a side question"
  const thinkingText = () =>
    props.modelName() ? `${props.modelName()} is thinking...` : "thinking..."
  const countText = () => countLabel(turnCount(), props.state().pending.length)
  const reasoningText = () => reasoningLabel(props.reasoning(), "full")
  const canClear = () =>
    turnCount() > 0 && props.state().active === undefined && !listed() && !typed()
  const clearWarning = () => {
    const count = turnCount()
    return count === 1 ? "click again to clear 1 question" : `click again to clear ${count} questions`
  }
  const notice = () => {
    const view = readingView()
    return belowLabel(view.newAnswers, view.below)
  }

  createEffect(() => {
    if (!listed()) return
    const handler = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault()
        event.stopImmediatePropagation()
        closeList()
        return
      }
      if (event.key === "ArrowUp" && !event.ctrlKey && !event.altKey && !event.metaKey) {
        event.preventDefault()
        event.stopImmediatePropagation()
        setChosen((index) => nextChoice(index, -1, QUICK_PROMPTS.length))
        return
      }
      if (event.key === "ArrowDown" && !event.ctrlKey && !event.altKey && !event.metaKey) {
        event.preventDefault()
        event.stopImmediatePropagation()
        setChosen((index) => nextChoice(index, 1, QUICK_PROMPTS.length))
        return
      }
      if (
        event.key === "Enter" &&
        !event.shiftKey &&
        !event.altKey &&
        !event.ctrlKey &&
        !event.metaKey
      ) {
        event.preventDefault()
        event.stopImmediatePropagation()
        const question = QUICK_PROMPTS[chosen()]
        if (question) askQuick(question)
      }
    }
    window.addEventListener("keydown", handler, true)
    onCleanup(() => window.removeEventListener("keydown", handler, true))
  })

  createEffect(() => {
    const count = turnCount()
    if (count === 0) {
      reading.onAnswer(count, box())
      sync()
      return
    }
    queueMicrotask(() => {
      if (disposing) return
      reading.onAnswer(count, box())
      sync()
    })
  })

  onMount(() => {
    frame = requestAnimationFrame(() => {
      if (disposing) return
      reading.entered(box())
      manualScroll = !atEnd()
      sticky = !manualScroll
      sync()
      frame = requestAnimationFrame(tickFrame)
    })
    queueMicrotask(() => {
      if (disposing) return
      field?.focus()
      if (field && props.state().draft) {
        field.value = props.state().draft
        setTyped(field.value.length > 0)
      }
    })
  })

  onCleanup(() => {
    disposing = true
    if (frame) cancelAnimationFrame(frame)
    playback.stop()
    clearing.disarm()
    const draft = draftOnClose(browse(), field?.value ?? "")
    const place = scroller
      ? {
          top: Math.round(scroller.scrollTop),
          height: scroller.clientHeight,
          scrollHeight: scroller.scrollHeight,
        }
      : reading.view().place
    props.onClosed(draft, place)
  })

  return (
    <ctx.ui.Dialog title="btw" description="Side questions stay out of the conversation." size="x-large">
      <div class="btw-root" onKeyDown={onRootKeyDown} onKeyUp={onRootKeyUp}>
        <header class="btw-header">
          <span class="btw-title">btw</span>
          <Show when={countText()}>
            <span class="btw-muted">{countText()}</span>
          </Show>
          <span class="btw-spacer" />
          <ctx.ui.Button variant="ghost-muted" size="small" onClick={toggleList}>
            {quickMarker(QUICK_PROMPTS.length, listed())}
          </ctx.ui.Button>
          <ctx.ui.Button
            variant="ghost-muted"
            size="small"
            class="btw-reasoning"
            disabled={!props.canToggleReasoning()}
            onClick={props.onReasoning}
          >
            {reasoningText()}
          </ctx.ui.Button>
        </header>

        <div class="btw-body">
          <Show when={listed()}>
            <div class="btw-quick" role="listbox" aria-label="Quick prompts">
              <For each={QUICK_PROMPTS}>
                {(prompt, index) => (
                  <button
                    type="button"
                    class="btw-quick-row"
                    classList={{ "btw-quick-picked": chosen() === index() }}
                    role="option"
                    aria-selected={chosen() === index()}
                    onMouseEnter={() => setChosen(index())}
                    onClick={() => askQuick(prompt)}
                  >
                    <span class="btw-quick-number">{`${index() + 1}.`}</span>
                    <span>{prompt}</span>
                  </button>
                )}
              </For>
            </div>
          </Show>

          <div
            class="btw-transcript"
            ref={(element) => {
              scroller = element
            }}
            onScroll={onScroll}
          >
            <div class="btw-transcript-inner">
              <For each={props.state().turns}>
                {(item, index) => (
                  <TurnView
                    ctx={ctx}
                    question={item.turn.question}
                    answer={() => answerText(index())}
                    carriedOn={() =>
                      gapBelow(
                        props.state().turns,
                        index(),
                        movedSinceLast(props.state().turns, props.spoken()),
                      )
                    }
                    anchor={(element) => {
                      if (index() === turnCount() - 1) held = element
                    }}
                  />
                )}
              </For>

              <Show when={props.state().active}>
                {(active: Accessor<string>) => (
                  <div class="btw-turn">
                    <TurnView ctx={ctx} question={active()} />
                    <div class="btw-thinking">
                      <ctx.ui.Loader size="small" />
                      <span>{thinkingText()}</span>
                    </div>
                  </div>
                )}
              </Show>

              <For each={props.state().pending}>
                {(question) => <TurnView ctx={ctx} question={question} waiting />}
              </For>

              <Show when={props.state().failure}>
                {(failure: Accessor<Failure>) => (
                  <div class="btw-failure">
                    <Show when={failure().title}>
                      <span class="btw-error btw-bold">{failure().title}</span>
                    </Show>
                    <span class="btw-error">{failure().message}</span>
                    <Show when={failure().question}>
                      <span class="btw-muted">{`Asked: ${failure().question}`}</span>
                    </Show>
                    <Show when={failure().question && retryQuestion(mode())}>
                      <ctx.ui.Button
                        variant="neutral"
                        size="small"
                        icon="outline-rotate-clockwise"
                        onClick={() => {
                          retryFailed()
                        }}
                      >
                        Retry question
                      </ctx.ui.Button>
                    </Show>
                  </div>
                )}
              </Show>
            </div>
          </div>
        </div>

        <div class="btw-composer">
          <textarea
            ref={(element) => {
              field = element
            }}
            rows={2}
            aria-label="Side question"
            placeholder={placeholder()}
            onInput={onInput}
            onKeyDown={onFieldKeyDown}
          />
          <div class="btw-composer-bar">
            <span class="btw-hint">Enter sends · Shift+Enter adds a line</span>
            <ctx.ui.Button
              variant="submit"
              size="small"
              icon="arrow-up"
              disabled={!typed()}
              onClick={submit}
            >
              Send
            </ctx.ui.Button>
          </div>
        </div>

        <div class="btw-footer">
          <Show when={turnCount() > 0}>
            <ctx.ui.Button variant="ghost-muted" size="small" icon="copy" onClick={props.copy}>
              {copyLabel(turnCount())}
            </ctx.ui.Button>
          </Show>
          <Show when={canClear()}>
            <ctx.ui.Button
              variant={armed() ? "danger" : "ghost-muted"}
              size="small"
              icon="trash"
              onClick={clearClick}
            >
              {armed() ? clearWarning() : "clear thread"}
            </ctx.ui.Button>
          </Show>
          <Show when={notice()}>
            <ctx.ui.Button
              variant="ghost"
              size="small"
              class={readingView().newAnswers > 0 ? "btw-accent btw-footer-right" : "btw-footer-right"}
              onClick={scrollToEnd}
            >
              {notice()}
            </ctx.ui.Button>
          </Show>
        </div>
      </div>
    </ctx.ui.Dialog>
  )
}
