import {
  type Accessor,
  createEffect,
  createMemo,
  For,
  onCleanup,
  onMount,
  Show,
} from "solid-js"
import type { Context } from "@opencode/plugin/gui"
import { createDesktopDialogController } from "../desktop-controller.ts"
import { QUICK_PROMPTS } from "../quick.ts"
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
  const controller = createDesktopDialogController({
    sessionID: props.sessionID,
    state: () => props.state(),
    selecting: props.selecting,
    modelName: () => props.modelName(),
    reasoning: () => props.reasoning(),
    ask: (question) => props.ask(question),
    retry: () => props.retry(),
    clear: () => props.clear(),
    copy: () => props.copy(),
    close: () => props.close(),
    onClosed: (draft, place) => props.onClosed(draft, place),
  })
  const sessionMoved = createMemo(() => movedSinceLast(props.state().turns, props.spoken()))

  createEffect(() => {
    props.state()
    controller.scheduleFrame()
  })

  createEffect(() => {
    controller.onAnswerCount(props.state().turns.length)
  })

  createEffect(() => {
    if (!controller.listed()) return
    const handler = (event: KeyboardEvent) => controller.onListKeyDown(event)
    window.addEventListener("keydown", handler, true)
    onCleanup(() => window.removeEventListener("keydown", handler, true))
  })

  onMount(() => {
    controller.mount()
  })

  onCleanup(() => {
    controller.dispose()
  })

  return (
    <ctx.ui.Dialog title="btw" description="Side questions stay out of the conversation." size="x-large">
      <div class="btw-root" onKeyDown={controller.onRootKeyDown} onKeyUp={controller.onRootKeyUp}>
        <header class="btw-header">
          <span class="btw-title">btw</span>
          <Show when={controller.countText()}>
            <span class="btw-muted">{controller.countText()}</span>
          </Show>
          <span class="btw-spacer" />
          <ctx.ui.Button variant="ghost-muted" size="small" onClick={controller.toggleList}>
            {controller.marker()}
          </ctx.ui.Button>
          <ctx.ui.Button
            variant="ghost-muted"
            size="small"
            class="btw-reasoning"
            disabled={!props.canToggleReasoning()}
            onClick={props.onReasoning}
          >
            {controller.reasoningText()}
          </ctx.ui.Button>
        </header>

        <div class="btw-body">
          <Show when={controller.listed()}>
            <div class="btw-quick" role="listbox" aria-label="Quick prompts">
              <For each={QUICK_PROMPTS}>
                {(prompt, index) => (
                  <button
                    type="button"
                    class="btw-quick-row"
                    classList={{ "btw-quick-picked": controller.chosen() === index() }}
                    role="option"
                    aria-selected={controller.chosen() === index()}
                    onMouseEnter={() => controller.setChosen(index())}
                    onClick={() => {
                      controller.askQuick(prompt)
                    }}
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
              controller.attachScroller(element)
            }}
            onScroll={controller.onScroll}
          >
            <div class="btw-transcript-inner">
              <For each={props.state().turns}>
                {(item, index) => (
                  <TurnView
                    ctx={ctx}
                    question={item.turn.question}
                    answer={() => controller.answerText(index())}
                    carriedOn={() =>
                      gapBelow(props.state().turns, index(), sessionMoved())
                    }
                    anchor={(element) => {
                      if (index() === controller.turnCount() - 1) controller.attachHeld(element)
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
                      <span>{controller.thinkingText()}</span>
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
                    <Show when={controller.retryAvailable()}>
                      <ctx.ui.Button
                        variant="neutral"
                        size="small"
                        icon="outline-rotate-clockwise"
                        onClick={() => {
                          controller.retryFailed()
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
              controller.attachField(element)
            }}
            rows={2}
            aria-label="Side question"
            placeholder={controller.placeholder()}
            onInput={controller.onInput}
            onKeyDown={controller.onFieldKeyDown}
          />
          <div class="btw-composer-bar">
            <span class="btw-hint">Enter sends · Shift+Enter adds a line</span>
            <ctx.ui.Button
              variant="submit"
              size="small"
              icon="arrow-up"
              disabled={!controller.typed()}
              onClick={controller.submit}
            >
              Send
            </ctx.ui.Button>
          </div>
        </div>

        <div class="btw-footer">
          <Show when={controller.turnCount() > 0}>
            <ctx.ui.Button
              variant="ghost-muted"
              size="small"
              icon="copy"
              onClick={controller.copyThread}
            >
              {controller.copyText()}
            </ctx.ui.Button>
          </Show>
          <Show when={controller.canClear()}>
            <ctx.ui.Button
              variant={controller.armed() ? "danger" : "ghost-muted"}
              size="small"
              icon="trash"
              onClick={controller.clearClick}
            >
              {controller.armed() ? controller.clearWarning() : "clear thread"}
            </ctx.ui.Button>
          </Show>
          <Show when={controller.notice()}>
            <ctx.ui.Button
              variant="ghost"
              size="small"
              class={controller.view().newAnswers > 0 ? "btw-accent btw-footer-right" : "btw-footer-right"}
              onClick={controller.scrollToEnd}
            >
              {controller.notice()}
            </ctx.ui.Button>
          </Show>
        </div>
      </div>
    </ctx.ui.Dialog>
  )
}
