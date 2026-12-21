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
import {
  askQuickPrompt,
  canClearThread,
  createAnswerReveal,
  createDialogClearConfirm,
  dialogMode,
  dialogPlaceholder,
  recallQuestion,
  retryAvailable,
  retryFailedQuestion,
  submitQuestion,
  unmodifiedDeleteKey,
} from "../dialog.ts"
import { belowLabel, copyLabel, countLabel } from "../footer.ts"
import { reasoningLabel } from "../header.ts"
import { NOT_BROWSING, draftOnClose, recalled, type Browse } from "../history.ts"
import type { InteractionMode } from "../interaction.ts"
import {
  QUICK_PROMPTS,
  applyQuickDecision,
  quickListDecision,
  quickMarker,
} from "../quick.ts"
import {
  createReading,
  followDecision,
  sameReadingView,
  type Scrollbox,
} from "../reading.ts"
import { type ReasoningState } from "../reasoning.ts"
import { gapBelow, movedSinceLast, type Failure, type Reading, type SideState } from "../state.ts"

export type ThreadDialogProps = {
  readonly ctx: Context
  readonly sessionID: string
  readonly state: () => SideState
  readonly spoken: () => number
  readonly selecting: () => boolean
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
  let started = false
  let suppressScroll = false
  let sticky = true
  let following = false
  let lastHeight = 0
  let resizeObserver: ResizeObserver | undefined

  const reading = createReading(props.state().place, props.state().turns.length)
  const [readingView, setReadingView] = createSignal(reading.view(), { equals: sameReadingView })
  const sync = () => setReadingView(reading.view())

  const scrollBoxTo = (element: HTMLDivElement, top: number) => {
    const maxScrollTop = Math.max(0, element.scrollHeight - element.clientHeight)
    const target = Math.max(0, Math.min(maxScrollTop, Math.round(top)))
    if (Math.round(element.scrollTop) === target) return
    suppressScroll = true
    element.scrollTop = target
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

  const { playback, answerText, playingTurn } = createAnswerReveal(
    props.sessionID,
    () => props.state(),
  )
  const sessionMoved = createMemo(() => movedSinceLast(props.state().turns, props.spoken()))

  const [typed, setTyped] = createSignal(false)
  const [listed, setListed] = createSignal(false)
  const [chosen, setChosen] = createSignal(0)
  const [browse, setBrowse] = createSignal<Browse>(NOT_BROWSING)
  const [armed, setArmed] = createSignal(false)

  const clearing = createDialogClearConfirm({
    count: () => props.state().turns.length,
    clear: () => {
      playback.stop()
      held = undefined
      reading.clear()
      props.clear()
      sync()
    },
    onArmed: setArmed,
  })

  const turnCount = () => props.state().turns.length
  const mode = (): InteractionMode =>
    dialogMode(props.state(), typed(), listed(), readingView())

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
    sticky = true
    scrollBoxTo(element, element.scrollHeight)
    reading.onScroll(adapter, turnCount())
    following = atEnd()
    sync()
    scheduleFrame()
  }

  function onScroll() {
    if (suppressScroll) return
    const element = scroller
    if (!element) return
    sticky = atEnd()
    reading.onScroll(adapter, turnCount())
    following = atEnd()
    sync()
  }

  function needsFrame() {
    const view = reading.view()
    return playingTurn() !== undefined || view.hold || view.place !== undefined
  }

  function scheduleFrame() {
    if (disposing || !started || frame !== 0) return
    frame = requestAnimationFrame(tickFrame)
  }

  function tickFrame() {
    frame = 0
    if (disposing) return
    const element = scroller
    if (!element) return
    const height = element.scrollHeight
    const grew = height > lastHeight
    lastHeight = height
    const playing = playingTurn()
    const view = reading.view()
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
    reading.onFrame(adapter, turnCount(), playing, heldConnected())
    following = atEnd()
    sync()
    if (needsFrame()) scheduleFrame()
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
    return recallQuestion(move, {
      disarm: clearing.disarm,
      setBrowse,
      setText: (text) => {
        element.value = text
      },
      setCursor: (cursor) => element.setSelectionRange(cursor, cursor),
      setTyped,
    })
  }

  function askQuick(question: string) {
    askQuickPrompt(
      {
        selecting: props.selecting,
        disarm: clearing.disarm,
        closeList,
        scrollToEnd,
        ask: props.ask,
      },
      question,
    )
  }

  function submit() {
    const element = field
    if (!element) return
    const question = element.value
    element.value = ""
    setTyped(false)
    submitQuestion(
      {
        disarm: clearing.disarm,
        resetBrowse: () => setBrowse(NOT_BROWSING),
        closeList,
        scrollToEnd,
        ask: props.ask,
      },
      question,
    )
  }

  function retryFailed(): boolean {
    return retryFailedQuestion({
      fieldText: () => field?.value ?? "",
      selecting: props.selecting,
      state: () => props.state(),
      mode,
      disarm: clearing.disarm,
      resetBrowse: () => setBrowse(NOT_BROWSING),
      closeList,
      scrollToEnd,
      retry: props.retry,
    })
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
    if (unmodifiedDeleteKey(event)) {
      if (element.value.length > 0) return
      if (!canClearThread(mode())) return
      event.preventDefault()
      clearing.press({ repeated: event.repeat })
    }
  }

  function onRootKeyDown(event: KeyboardEvent) {
    if (event.isComposing) return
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

  const placeholder = () => dialogPlaceholder(props.state())
  const thinkingText = () =>
    props.modelName() ? `${props.modelName()} is thinking...` : "thinking..."
  const countText = () => countLabel(turnCount(), props.state().pending.length)
  const reasoningText = () => reasoningLabel(props.reasoning(), "full")
  const canClear = () => canClearThread(mode())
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
      if (event.isComposing) return
      const decision = quickListDecision(event, chosen(), QUICK_PROMPTS)
      if (decision === undefined) return
      event.preventDefault()
      event.stopImmediatePropagation()
      applyQuickDecision(decision, QUICK_PROMPTS, {
        chosen,
        choose: (index) => setChosen(index),
        closeList,
        ask: askQuick,
      })
    }
    window.addEventListener("keydown", handler, true)
    onCleanup(() => window.removeEventListener("keydown", handler, true))
  })

  createEffect(() => {
    props.state()
    scheduleFrame()
  })

  createEffect(() => {
    const count = turnCount()
    if (count === 0) {
      reading.onAnswer(count, box())
      sync()
      scheduleFrame()
      return
    }
    queueMicrotask(() => {
      if (disposing) return
      reading.onAnswer(count, box())
      sync()
      scheduleFrame()
    })
  })

  onMount(() => {
    frame = requestAnimationFrame(() => {
      frame = 0
      if (disposing) return
      reading.entered(box())
      sticky = atEnd()
      following = atEnd()
      lastHeight = scroller?.scrollHeight ?? 0
      started = true
      sync()
      if (typeof ResizeObserver === "function" && scroller) {
        resizeObserver = new ResizeObserver(() => scheduleFrame())
        resizeObserver.observe(scroller)
        const inner = scroller.firstElementChild
        if (inner) resizeObserver.observe(inner)
      }
      if (needsFrame()) scheduleFrame()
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
    frame = 0
    resizeObserver?.disconnect()
    resizeObserver = undefined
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
                      gapBelow(props.state().turns, index(), sessionMoved())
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
                    <Show when={retryAvailable(props.state(), mode())}>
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
            <ctx.ui.Button
              variant="ghost-muted"
              size="small"
              icon="copy"
              onClick={() => {
                if (!props.selecting()) props.copy()
              }}
            >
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
